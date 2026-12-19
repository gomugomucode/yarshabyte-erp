"""Warehouse-level moving-average inventory. Item locks precede every stock mutation."""

import re

from django.db.models import Sum

from .common import check, event, location, number, text
from .ledger import post
from .models import Item, Line, Movement, Transfer, Warehouse


def lock_items(ids):
    # All warehouses share the same item mutex. Only non-service rows need a hold.
    return {
        i.pk: i
        for i in Item.objects.select_for_update().filter(pk__in=ids, service=False).order_by("pk")
    }


def positions(site, ids):
    result = {item: dict(onHand=0, reserved=0, value=0) for item in ids}
    rows = (
        Movement.objects.filter(warehouse=site, item_id__in=ids)
        .values("item_id")
        .annotate(qty=Sum("delta"), valuation=Sum("value"))
    )
    for row in rows:
        result[row["item_id"]].update(onHand=row["qty"], value=row["valuation"])
    holds = (
        Line.objects.filter(sale__warehouse=site, sale__status="Confirmed", item_id__in=ids)
        .values("item_id")
        .annotate(units=Sum("qty"))
    )
    for row in holds:
        result[row["item_id"]]["reserved"] = row["units"]
    for pos in result.values():
        pos["available"] = pos["onHand"] - pos["reserved"]
    return result


def issue_value(position, qty):
    # Round the whole issue once, half up. The last unit takes any residual paisa.
    units = position["onHand"]
    check(0 < qty <= units and position["value"] >= 0, "Insufficient on-hand stock.", 409)
    return (2 * position["value"] * qty + units) // (2 * units)


def add_item(data):
    sku = text(data.get("sku"), label="SKU").upper()
    check(
        re.fullmatch(r"[A-Z0-9._-]{1,24}", sku),
        "Use letters, numbers, dots, underscores or hyphens in the SKU.",
    )
    service = data.get("service", False)
    check(type(service) is bool, "Service must be a boolean.")
    qty = number(data.get("opening", 0), 10**6, 0, "Opening quantity")
    cost = number(data.get("cost", 0), 10**8, 0, "Unit cost")
    minimum = number(data.get("minimum", 0 if service else 5), 10**6, 0, "Reorder level")
    check(
        not service or not (qty or cost or minimum), "Services cannot have stock or reorder levels."
    )
    item = Item.objects.create(
        name=text(data.get("name"), label="Name"),
        sku=sku,
        service=service,
        price=number(data.get("price"), 10**8, label="Selling price"),
        minimum=minimum,
    )
    if qty:
        move = Movement.objects.create(
            item=item, warehouse=location(data), kind="Opening", delta=qty, value=qty * cost
        )
        if move.value:
            post("Opening", move.pk, "Inventory", "Opening equity", move.value)
    return event("Added service" if service else f"Added item with {qty} units", "item", item.pk)


def move_stock(kind, data):
    site = location(data)
    item = Item.objects.select_for_update().get(pk=number(data.get("item")))
    check(not item.service, "Services have no stock movements.")
    qty = number(data.get("qty"), 10**6, label="Quantity")
    if kind == "receipts":
        cost = number(data.get("cost", 0), 10**8, 0, "Unit cost")
        move = Movement.objects.create(
            item=item,
            warehouse=site,
            delta=qty,
            value=qty * cost,
            note=text(data.get("note", ""), True),
        )
        if move.value:
            post("Receipt", move.pk, "Inventory", "Stock adjustment", move.value)
        return event(f"Received {qty} units", "movement", move.pk)

    pos = positions(site, [item.pk])[item.pk]
    check(qty <= pos["available"], f"Only {pos['available']} available at {site.name}.", 409)
    value = issue_value(pos, qty)
    if kind == "adjustments":
        move = Movement.objects.create(
            item=item,
            warehouse=site,
            delta=-qty,
            value=-value,
            kind="Adjustment",
            note=text(data.get("reason"), label="Reason"),
        )
        if value:
            post("Adjustment", move.pk, "Stock adjustment", "Inventory", value)
        return event(f"Wrote off {qty} units", "movement", move.pk)

    dest = Warehouse.objects.get(pk=number(data.get("destination")))
    check(site.pk != dest.pk, "Choose two different warehouses.")
    transfer = Transfer.objects.create(origin=site, destination=dest)
    Movement.objects.bulk_create(
        [
            Movement(
                item=item,
                warehouse=site,
                transfer=transfer,
                kind="Transfer",
                delta=-qty,
                value=-value,
            ),
            Movement(
                item=item,
                warehouse=dest,
                transfer=transfer,
                kind="Transfer",
                delta=qty,
                value=value,
            ),
        ]
    )
    return event(f"Transferred {qty} units", "transfer", transfer.pk)


def ship_or_reserve(order, shipping):
    lines = list(order.lines.all())
    items = lock_items([line.item_id for line in lines])
    balances = positions(order.warehouse_id, list(items))
    moves = []
    for line in lines:
        if line.item_id not in items:
            continue
        pos = balances[line.item_id]
        sku = items[line.item_id].sku
        if shipping:
            check(pos["onHand"] >= pos["reserved"] >= line.qty, "Check stock reservations.", 409)
            value = issue_value(pos, line.qty)
            moves.append(
                Movement(
                    warehouse_id=order.warehouse_id,
                    item_id=line.item_id,
                    sale=order,
                    delta=-line.qty,
                    value=-value,
                    kind="Shipment",
                )
            )
        else:
            check(
                pos["available"] >= line.qty,
                f"Only {pos['available']} available for {sku} at this warehouse.",
                409,
            )
    if moves:
        Movement.objects.bulk_create(moves)
        cost = -sum(move.value for move in moves)
        if cost:
            post("Shipment", order.pk, "Cost of sales", "Inventory", cost)


def restore_stock(returned):
    original = list(Movement.objects.filter(sale_id=returned.pk))
    lock_items([m.item_id for m in original])
    Movement.objects.bulk_create(
        [
            Movement(
                warehouse_id=m.warehouse_id,
                item_id=m.item_id,
                returned=returned,
                kind="Return",
                delta=-m.delta,
                value=-m.value,
            )
            for m in original
        ]
    )
    amount = -sum(m.value for m in original)
    if amount:
        post("Stock return", returned.pk, "Inventory", "Cost of sales", amount)

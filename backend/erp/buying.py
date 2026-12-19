"""Commitments are separate from actual receipts and supplier invoices."""

from django.db.models import Sum

from .common import check, event, location, number, text, validated_lines
from .ledger import post
from .models import Movement, Purchase, PurchaseLine, Receipt, Supplier
from .stock import lock_items


def create_purchase(data):
    supplier = Supplier.objects.get(pk=number(data.get("supplier")))
    lines = validated_lines(data, purchasing=True)
    purchase = Purchase.objects.create(supplier=supplier, warehouse=location(data))
    PurchaseLine.objects.bulk_create([PurchaseLine(purchase=purchase, **line) for line in lines])
    return event("Created purchase order", "purchase", purchase.pk)


def receive(purchase, data):
    lines = data.get("lines")
    check(isinstance(lines, list) and 1 <= len(lines) <= 50, "Include at least one receipt line.")
    ordered = {line.item_id: line for line in purchase.lines.all()}
    received = dict(
        Movement.objects.filter(receipt__purchase=purchase)
        .values("item_id")
        .annotate(total=Sum("delta"))
        .values_list("item_id", "total")
    )
    pending = {i: line.qty - received.get(i, 0) for i, line in ordered.items()}
    lock_items(list(ordered))
    receipt = Receipt.objects.create(
        purchase=purchase, reference=text(data.get("reference"), label="Delivery reference")
    )
    moves = {}
    for line in lines:
        check(isinstance(line, dict), "Invalid receipt line.")
        item = number(line.get("item"))
        qty = number(line.get("qty"), 10000, label="Quantity")
        check(item in ordered and item not in moves, "Include each ordered item at most once.")
        check(qty <= pending[item], f"Only {pending[item]} units remain on this line.", 409)
        pending[item] -= qty
        moves[item] = Movement(
            item_id=item,
            warehouse_id=purchase.warehouse_id,
            kind="Purchase",
            receipt=receipt,
            delta=qty,
            value=qty * ordered[item].cost,
        )
    Movement.objects.bulk_create(list(moves.values()))
    post(
        "Goods receipt",
        receipt.pk,
        "Inventory",
        "Goods received",
        sum(m.value for m in moves.values()),
    )
    return "Partial" if any(pending.values()) else "Received"


def purchase_action(pk, action, data):
    purchase = Purchase.objects.select_for_update().get(pk=pk)
    target = {
        "Draft": {"order": "Ordered", "cancel": "Cancelled"},
        "Ordered": {"receive": "Receive", "cancel": "Cancelled"},
        "Partial": {"receive": "Receive", "close": "Closed"},
    }.get(purchase.status, {}).get(action)
    check(target, f"Cannot {action} this purchase order.", 409)
    if action == "receive":
        target = receive(purchase, data)
    purchase.status = target
    purchase.save(update_fields=["status"])
    label = {
        "Ordered": "Placed purchase order",
        "Received": "Received in full",
        "Partial": "Received part shipment",
        "Closed": "Closed with partial delivery",
        "Cancelled": "Cancelled purchase order",
    }[target]
    return event(label, "purchase", purchase.pk)

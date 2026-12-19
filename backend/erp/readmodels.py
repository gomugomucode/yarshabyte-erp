"""One consistent small-business read model built without per-document queries."""

from django.conf import settings
from django.contrib.auth.models import User
from django.db import connection, transaction
from django.utils import timezone

from .access import person
from .ledger import ACCOUNTS, EXPENSES
from .models import (
    Bill,
    CashEntry,
    Company,
    Customer,
    Event,
    Invoice,
    Item,
    Line,
    Movement,
    Order,
    Payment,
    Posting,
    Project,
    Purchase,
    PurchaseLine,
    Quote,
    QuoteLine,
    Receipt,
    SalesReturn,
    Supplier,
    Task,
    Warehouse,
)


def named(model):
    return {row["id"]: row for row in model.objects.order_by("name", "id").values()}


def sales(customers):
    quotes = {
        q.id: dict(
            id=q.id,
            customer=q.customer_id,
            buyer=customers[q.customer_id]["name"],
            created=q.created,
            warehouse=q.warehouse_id,
            project=q.project_id,
            validUntil=q.valid_until,
            status=q.status,
            lines=[],
            total=0,
            order=None,
        )
        for q in Quote.objects.order_by("-pk")
    }
    for line in QuoteLine.objects.order_by("pk"):
        quote = quotes[line.quote_id]
        quote["lines"].append(dict(item=line.item_id, qty=line.qty, price=line.price))
        quote["total"] += line.qty * line.price
    orders = {}
    for o in Order.objects.order_by("-pk"):
        orders[o.id] = dict(
            id=o.id,
            customer=o.customer_id,
            buyer=customers[o.customer_id]["name"],
            created=o.created,
            warehouse=o.warehouse_id,
            project=o.project_id,
            quote=o.quote_id,
            status=o.status,
            lines=[],
            total=0,
            returned=None,
        )
        if o.quote_id:
            quotes[o.quote_id]["order"] = o.id
    for line in Line.objects.order_by("pk"):
        doc = orders[line.sale_id]
        doc["lines"].append(
            dict(sale=line.sale_id, item=line.item_id, qty=line.qty, price=line.price)
        )
        doc["total"] += line.qty * line.price
    for r in SalesReturn.objects.all():
        orders[r.pk]["returned"] = dict(occurred=r.occurred, reason=r.reason, refund=r.refund)
    return list(quotes.values()), list(orders.values())


def logistics(warehouses, orders, suppliers):
    items = named(Item)
    positions = {}
    fields = ("onHand", "reserved", "available", "value", "incoming")
    for item in items.values():
        item.update({f: 0 for f in fields})
        item["locations"] = []
        if item["service"]:
            continue
        for warehouse in warehouses:
            row = dict(warehouse=warehouse, **{f: 0 for f in fields})
            item["locations"].append(row)
            positions[item["id"], warehouse] = row
    for doc in orders:
        if doc["status"] == "Confirmed":
            for line in doc["lines"]:
                if not items[line["item"]]["service"]:
                    positions[line["item"], doc["warehouse"]]["reserved"] += line["qty"]
    purchases = {
        p.id: dict(
            id=p.id,
            supplier=p.supplier_id,
            vendor=suppliers[p.supplier_id]["name"],
            warehouse=p.warehouse_id,
            status=p.status,
            created=p.created,
            total=0,
            received=0,
            lines=[],
            receipts=[],
        )
        for p in Purchase.objects.order_by("-pk")
    }
    po_lines = {}
    for line in PurchaseLine.objects.order_by("pk"):
        doc = purchases[line.purchase_id]
        entry = dict(item=line.item_id, qty=line.qty, cost=line.cost, received=0)
        po_lines[line.purchase_id, line.item_id] = entry
        doc["lines"].append(entry)
        doc["total"] += line.qty * line.cost
    receipts = {}
    for r in Receipt.objects.order_by("-pk"):
        receipt = dict(
            id=r.pk,
            purchase=r.purchase_id,
            reference=r.reference,
            occurred=r.occurred,
            total=0,
            lines=[],
        )
        receipts[r.pk] = receipt
        purchases[r.purchase_id]["receipts"].append(receipt)
    movements = []
    for m in Movement.objects.order_by("-pk"):
        pos = positions[m.item_id, m.warehouse_id]
        pos["onHand"] += m.delta
        pos["value"] += m.value
        po = None
        if m.receipt_id:
            receipt = receipts[m.receipt_id]
            po = receipt["purchase"]
            receipt["total"] += m.value
            receipt["lines"].append(dict(item=m.item_id, qty=m.delta))
            purchases[po]["received"] += m.value
            po_lines[po, m.item_id]["received"] += m.delta
        movements.append(
            dict(
                id=m.id,
                item=m.item_id,
                warehouse=m.warehouse_id,
                kind=m.kind,
                sale=m.sale_id or m.returned_id,
                purchase=po,
                receipt=m.receipt_id,
                transfer=m.transfer_id,
                note=m.note,
                delta=m.delta,
                value=m.value,
                occurred=m.occurred,
            )
        )
    for doc in purchases.values():
        if doc["status"] in ("Ordered", "Partial"):
            for line in doc["lines"]:
                positions[line["item"], doc["warehouse"]]["incoming"] += (
                    line["qty"] - line["received"]
                )
    for (item_id, _), pos in positions.items():
        pos["available"] = pos["onHand"] - pos["reserved"]
        for f in fields:
            items[item_id][f] += pos[f]
    return list(items.values()), movements, list(purchases.values())


def finance(orders):
    returned = {o["id"] for o in orders if o["returned"]}
    invoices = {
        i.pk: dict(
            sale=i.pk,
            amount=i.amount,
            due=0 if i.pk in returned else i.amount,
            credited=i.pk in returned,
            issued=i.issued,
            dueDate=i.due_date,
        )
        for i in Invoice.objects.order_by("-issued")
    }
    bills = {
        b.pk: dict(
            purchase=b.pk,
            amount=b.amount,
            due=b.amount,
            issued=b.issued,
            dueDate=b.due_date,
            reference=b.reference,
        )
        for b in Bill.objects.order_by("-issued")
    }
    payments = []
    for p in Payment.objects.order_by("-pk"):
        if not p.voided:
            if p.bill_id:
                bills[p.bill_id]["due"] -= p.amount
            elif p.invoice_id not in returned:
                invoices[p.invoice_id]["due"] -= p.amount
        payments.append(
            dict(
                id=p.pk,
                sale=p.invoice_id,
                purchase=p.bill_id,
                reference=p.reference,
                received=p.received,
                amount=p.amount,
                voided=p.voided,
            )
        )
    cash = [
        dict(
            id=c.id,
            category=c.category,
            project=c.project_id,
            occurred=c.occurred,
            note=c.note,
            reference=c.reference,
            amount=c.amount,
            voided=c.voided,
        )
        for c in CashEntry.objects.order_by("-pk")
    ]
    journal = [
        dict(
            id=j.id,
            occurred=j.occurred,
            source=j.source,
            voucher=j.voucher,
            debit=j.debit,
            credit=j.credit,
            amount=j.amount,
            reverses=j.reverses_id,
            reason=j.reason,
        )
        for j in Posting.objects.order_by("-occurred", "-pk")
    ]
    return dict(
        invoices=list(invoices.values()),
        bills=list(bills.values()),
        payments=payments,
        cash=cash,
        journal=journal,
        accounts=ACCOUNTS,
        expenses=EXPENSES,
    )


def projects(customers):
    docs = {
        p.id: dict(
            id=p.id,
            customer=p.customer_id,
            buyer=customers[p.customer_id]["name"],
            name=p.name,
            budget=p.budget,
            created=p.created,
            due=p.due,
            completed=p.completed,
            tasks=[],
        )
        for p in Project.objects.order_by("-pk")
    }
    for task in Task.objects.order_by("due", "id"):
        docs[task.project_id]["tasks"].append(
            dict(
                id=task.id,
                title=task.title,
                assignee=task.assignee_id,
                due=task.due,
                status=task.status,
            )
        )
    return list(docs.values())


def reconcile(data):
    # Recompute control balances from independent document and ledger projections.
    balances = {name: 0 for name in ACCOUNTS}
    for row in data["journal"]:
        balances[row["debit"]] += row["amount"]
        balances[row["credit"]] -= row["amount"]
    billed = {b["purchase"] for b in data["bills"]}
    return {
        "Inventory": balances["Inventory"] - sum(i["value"] for i in data["items"]),
        "Receivables": balances["Receivables"] - sum(i["due"] for i in data["invoices"]),
        "Payables": -balances["Payables"] - sum(b["due"] for b in data["bills"]),
        "Goods received": -balances["Goods received"]
        - sum(p["received"] for p in data["purchases"] if p["id"] not in billed),
    }


@transaction.atomic
def snapshot():
    if connection.vendor == "postgresql":
        with connection.cursor() as cursor:
            cursor.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
    customers, suppliers, warehouses = named(Customer), named(Supplier), named(Warehouse)
    quotes, orders = sales(customers)
    items, movements, purchases = logistics(warehouses, orders, suppliers)
    data = dict(
        company=Company.objects.values().get(pk=1),
        demo=settings.DEMO,
        today=timezone.localdate(),
        customers=list(customers.values()),
        suppliers=list(suppliers.values()),
        warehouses=list(warehouses.values()),
        members=[person(u) for u in User.objects.prefetch_related("groups").order_by("username")],
        projects=projects(customers),
        quotes=quotes,
        orders=orders,
        purchases=purchases,
        items=items,
        movements=movements,
        events=list(Event.objects.order_by("-pk").values()),
        **finance(orders),
    )
    data["differences"] = reconcile(data)
    return data

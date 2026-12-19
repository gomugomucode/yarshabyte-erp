"""Quotes, sales, fulfillment and complete returns."""

from django.db.models import Sum
from django.utils import timezone

from .common import check, day, event, location, number, project_for, text, validated_lines
from .ledger import post
from .models import Customer, Invoice, Line, Order, Quote, QuoteLine, SalesReturn
from .stock import lock_items, restore_stock, ship_or_reserve


def create_sale(data, *, quote=False):
    customer = Customer.objects.get(pk=number(data.get("customer")))
    details = dict(customer=customer, warehouse=location(data), project=project_for(data, customer))
    lines = validated_lines(data)
    if quote:
        doc = Quote.objects.create(**details, valid_until=day(data.get("validUntil"), future=True))
        QuoteLine.objects.bulk_create([QuoteLine(quote=doc, **line) for line in lines])
        return event("Created quotation", "quote", doc.pk)
    doc = Order.objects.create(**details)
    Line.objects.bulk_create([Line(sale=doc, **line) for line in lines])
    return event("Created draft", "order", doc.pk)


def quote_action(pk, action):
    quote = Quote.objects.select_for_update().get(pk=pk)
    next_state = {
        "Draft": {"send": "Sent", "decline": "Declined"},
        "Sent": {"convert": "Converted", "decline": "Declined"},
    }.get(quote.status, {}).get(action)
    check(next_state, f"Cannot {action} this quotation.", 409)
    if action != "decline":
        check(quote.valid_until >= timezone.localdate(), "This quotation has expired.", 409)
    quote.status = next_state
    quote.save(update_fields=["status"])
    if action == "convert":
        project_for({"project": quote.project_id})
        order = Order.objects.create(
            customer_id=quote.customer_id,
            warehouse_id=quote.warehouse_id,
            project_id=quote.project_id,
            quote=quote,
        )
        Line.objects.bulk_create(
            [
                Line(sale=order, item_id=line.item_id, price=line.price, qty=line.qty)
                for line in quote.lines.all()
            ]
        )
        return event(f"Converted QT-{pk:04} to sales order", "order", order.pk)
    return event(next_state + " quotation", "quote", pk)


def order_action(pk, action, data):
    order = Order.objects.select_for_update().get(pk=pk)
    target = {
        "Draft": {"confirm": "Confirmed", "cancel": "Cancelled"},
        "Confirmed": {"ship": "Shipped", "cancel": "Cancelled"},
        "Shipped": {"return": "Returned"},
    }.get(order.status, {}).get(action)
    check(target, f"Cannot {action} a {order.status} order.", 409)
    if action in ("confirm", "ship"):
        ship_or_reserve(order, action == "ship")
    elif action == "cancel" and order.status == "Confirmed":
        lock_items(list(order.lines.values_list("item_id", flat=True)))
    elif action == "return":
        invoice = Invoice.objects.select_for_update().filter(sale=order).first()
        refund = 0
        if invoice:
            refund = invoice.payments.filter(voided=None).aggregate(n=Sum("amount"))["n"] or 0
            post("Credit note", pk, "Sales", "Receivables", invoice.amount)
            if refund:
                post("Refund", pk, "Receivables", "Cash", refund)
        returned = SalesReturn.objects.create(
            sale=order, reason=text(data.get("reason"), label="Reason"), refund=refund
        )
        restore_stock(returned)
    order.status = target
    order.save(update_fields=["status"])
    return event(target, "order", pk)

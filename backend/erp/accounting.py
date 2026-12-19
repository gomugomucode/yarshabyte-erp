"""Billing, collection, settlement and compensating entries."""

from django.db.models import Sum
from django.utils import timezone

from .common import check, due_date, event, number, project_for, text
from .ledger import EXPENSES, post, reverse
from .models import Bill, CashEntry, Invoice, Movement, Order, Payment, Purchase


def invoice(data):
    order = Order.objects.select_for_update().get(pk=number(data.get("sale")))
    check(order.status == "Shipped", "Fulfill the order before invoicing.", 409)
    amount = sum(line.price * line.qty for line in order.lines.all())
    Invoice.objects.create(sale=order, amount=amount, due_date=due_date(data))
    post("Invoice", order.pk, "Receivables", "Sales", amount)
    return event("Issued invoice", "order", order.pk)


def bill(data):
    purchase = Purchase.objects.select_for_update().get(pk=number(data.get("purchase")))
    check(
        purchase.status in ("Received", "Closed"), "Receive or close the purchase order first.", 409
    )
    amount = Movement.objects.filter(receipt__purchase=purchase).aggregate(n=Sum("value"))["n"]
    check(amount, "There is no received stock to bill.", 409)
    Bill.objects.create(
        purchase=purchase,
        supplier_id=purchase.supplier_id,
        amount=amount,
        reference=text(data.get("reference"), label="Bill reference"),
        due_date=due_date(data),
    )
    post("Bill", purchase.pk, "Goods received", "Payables", amount)
    return event("Recorded supplier bill", "purchase", purchase.pk)


def lock_target(sale, purchase):
    check((sale is None) != (purchase is None), "Select one invoice or supplier bill.")
    if sale is not None:
        doc = Invoice.objects.select_for_update().get(pk=number(sale))
        check(doc.sale.status == "Shipped", "Returned orders cannot be paid or reversed.", 409)
        return doc
    return Bill.objects.select_for_update().get(pk=number(purchase))


def payment(data):
    sale, purchase = data.get("sale"), data.get("purchase")
    doc = lock_target(sale, purchase)
    received = doc.payments.filter(voided=None).aggregate(n=Sum("amount"))["n"] or 0
    amount = number(data.get("amount"), label="Amount")
    check(amount <= doc.amount - received, "Payment exceeds outstanding balance.", 409)
    entry = Payment.objects.create(
        invoice_id=sale,
        bill_id=purchase,
        amount=amount,
        reference=text(data.get("reference"), label="Payment reference"),
    )
    if sale:
        post("Payment", entry.pk, "Cash", "Receivables", amount)
        return event("Recorded customer payment", "order", sale)
    post("Payment", entry.pk, "Payables", "Cash", amount)
    return event("Paid supplier", "purchase", purchase)


def cash_entry(data):
    category = data.get("category")
    check(category in (*EXPENSES, "Capital", "Drawings"), "Choose an expense or equity category.")
    project = project_for(data)
    check(not project or category in EXPENSES, "Only expenses can be linked to a project.")
    entry = CashEntry.objects.create(
        category=category,
        project=project,
        amount=number(data.get("amount"), 10**12),
        note=text(data.get("note"), label="Description"),
        reference=text(data.get("reference"), label="Reference"),
    )
    debit, credit = ("Cash", category) if category == "Capital" else (category, "Cash")
    post("Cash entry", entry.pk, debit, credit, entry.amount)
    return event("Posted " + category.lower(), "cash", entry.pk)


def void_payment(pk, data):
    target = Payment.objects.get(pk=pk)
    # Take the same invoice lock as collection and return before touching the payment.
    lock_target(target.invoice_id, target.bill_id)
    payment = Payment.objects.select_for_update().get(pk=pk)
    check(not payment.voided, "Payment was already reversed.", 409)
    reverse("Payment", pk, text(data.get("reason"), label="Reason"))
    payment.voided = timezone.now()
    payment.save(update_fields=["voided"])
    if payment.invoice_id:
        return event("Reversed customer payment", "order", payment.invoice_id)
    return event("Reversed supplier payment", "purchase", payment.bill_id)


def void_cash(pk, data):
    entry = CashEntry.objects.select_for_update().get(pk=pk)
    check(not entry.voided, "Cash entry was already reversed.", 409)
    reverse("Cash entry", pk, text(data.get("reason"), label="Reason"))
    entry.voided = timezone.now()
    entry.save(update_fields=["voided"])
    return event("Reversed cash entry", "cash", entry.pk)

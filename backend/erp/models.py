"""Relational documents and append-only posting facts for one company."""

from django.conf import settings
from django.db import models as m
from django.db.models.functions import Lower


class Company(m.Model):
    name = m.CharField(max_length=100, default="YarshaByte")
    address = m.CharField(max_length=100, blank=True)
    contact = m.CharField(max_length=100, blank=True)

    class Meta:
        constraints = [m.CheckConstraint(condition=m.Q(id=1), name="one_company")]


class Customer(m.Model):
    name = m.CharField(max_length=100)
    contact = m.CharField(max_length=100, blank=True)

    class Meta:
        constraints = [m.UniqueConstraint(Lower("name"), name="customer_name_ci")]


class Supplier(m.Model):
    name = m.CharField(max_length=100)
    contact = m.CharField(max_length=100, blank=True)

    class Meta:
        constraints = [m.UniqueConstraint(Lower("name"), name="supplier_name_ci")]


class Warehouse(m.Model):
    name = m.CharField(max_length=100)

    class Meta:
        constraints = [m.UniqueConstraint(Lower("name"), name="warehouse_name_ci")]


class Item(m.Model):
    sku = m.CharField(max_length=24, unique=True)
    name = m.CharField(max_length=100)
    price = m.PositiveIntegerField()
    minimum = m.PositiveIntegerField(default=5)
    service = m.BooleanField(default=False)

    class Meta:
        constraints = [m.CheckConstraint(condition=m.Q(price__gt=0), name="positive_rate")]


class Project(m.Model):
    name = m.CharField(max_length=100)
    customer = m.ForeignKey(Customer, m.PROTECT)
    budget = m.PositiveBigIntegerField(default=0)
    due = m.DateField()
    created = m.DateTimeField(auto_now_add=True)
    completed = m.DateTimeField(null=True)


class Task(m.Model):
    project = m.ForeignKey(Project, m.PROTECT)
    title = m.CharField(max_length=100)
    assignee = m.ForeignKey(settings.AUTH_USER_MODEL, m.PROTECT, null=True)
    due = m.DateField()
    status = m.CharField(max_length=16, default="To do")

    class Meta:
        constraints = [
            m.CheckConstraint(
                condition=m.Q(status__in=["To do", "In progress", "Done"]), name="task_state"
            )
        ]


class Quote(m.Model):
    customer = m.ForeignKey(Customer, m.PROTECT)
    warehouse = m.ForeignKey(Warehouse, m.PROTECT)
    project = m.ForeignKey(Project, m.PROTECT, null=True)
    created = m.DateTimeField(auto_now_add=True)
    valid_until = m.DateField()
    status = m.CharField(max_length=12, default="Draft")

    class Meta:
        constraints = [
            m.CheckConstraint(
                condition=m.Q(status__in=["Draft", "Sent", "Converted", "Declined"]),
                name="quote_state",
            )
        ]


class QuoteLine(m.Model):
    quote = m.ForeignKey(Quote, m.PROTECT, related_name="lines")
    item = m.ForeignKey(Item, m.PROTECT)
    qty = m.PositiveIntegerField()
    price = m.PositiveIntegerField()

    class Meta:
        constraints = [
            m.UniqueConstraint(fields=["quote", "item"], name="single_quote_item"),
            m.CheckConstraint(
                condition=m.Q(qty__range=(1, 10000), price__gt=0), name="valid_quote_line"
            ),
        ]


class Order(m.Model):
    customer = m.ForeignKey(Customer, m.PROTECT)
    warehouse = m.ForeignKey(Warehouse, m.PROTECT, default=1)
    project = m.ForeignKey(Project, m.PROTECT, null=True)
    quote = m.OneToOneField(Quote, m.PROTECT, null=True)
    created = m.DateTimeField(auto_now_add=True)
    status = m.CharField(max_length=12, default="Draft")

    class Meta:
        constraints = [
            m.CheckConstraint(
                condition=m.Q(
                    status__in=["Draft", "Confirmed", "Cancelled", "Shipped", "Returned"]
                ),
                name="order_state",
            )
        ]


class Line(m.Model):
    sale = m.ForeignKey(Order, m.PROTECT, related_name="lines")
    item = m.ForeignKey(Item, m.PROTECT)
    price = m.PositiveIntegerField()
    qty = m.PositiveIntegerField()

    class Meta:
        constraints = [
            m.UniqueConstraint(fields=["sale", "item"], name="single_order_item"),
            m.CheckConstraint(condition=m.Q(qty__range=(1, 10000), price__gt=0), name="valid_line"),
        ]


class SalesReturn(m.Model):
    sale = m.OneToOneField(Order, m.PROTECT, primary_key=True)
    reason = m.CharField(max_length=100)
    occurred = m.DateTimeField(auto_now_add=True)
    refund = m.PositiveBigIntegerField(default=0)


class Purchase(m.Model):
    supplier = m.ForeignKey(Supplier, m.PROTECT)
    warehouse = m.ForeignKey(Warehouse, m.PROTECT)
    created = m.DateTimeField(auto_now_add=True)
    status = m.CharField(max_length=12, default="Draft")

    class Meta:
        constraints = [
            m.CheckConstraint(
                condition=m.Q(
                    status__in=["Draft", "Ordered", "Partial", "Received", "Closed", "Cancelled"]
                ),
                name="purchase_state",
            )
        ]


class PurchaseLine(m.Model):
    purchase = m.ForeignKey(Purchase, m.PROTECT, related_name="lines")
    item = m.ForeignKey(Item, m.PROTECT)
    qty = m.PositiveIntegerField()
    cost = m.PositiveIntegerField()

    class Meta:
        constraints = [
            m.UniqueConstraint(fields=["purchase", "item"], name="single_purchase_item"),
            m.CheckConstraint(
                condition=m.Q(qty__range=(1, 10000), cost__gt=0), name="valid_purchase_line"
            ),
        ]


class Receipt(m.Model):
    purchase = m.ForeignKey(Purchase, m.PROTECT, related_name="receipts")
    reference = m.CharField(max_length=100)
    occurred = m.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            m.UniqueConstraint("purchase", Lower("reference"), name="single_delivery_ref")
        ]


class Transfer(m.Model):
    origin = m.ForeignKey(Warehouse, m.PROTECT, related_name="outbound")
    destination = m.ForeignKey(Warehouse, m.PROTECT, related_name="inbound")
    occurred = m.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            m.CheckConstraint(condition=~m.Q(origin=m.F("destination")), name="distinct_sites")
        ]


class Movement(m.Model):
    item = m.ForeignKey(Item, m.PROTECT)
    warehouse = m.ForeignKey(Warehouse, m.PROTECT, default=1)
    sale = m.ForeignKey(Order, m.PROTECT, null=True)
    receipt = m.ForeignKey(Receipt, m.PROTECT, null=True)
    transfer = m.ForeignKey(Transfer, m.PROTECT, null=True)
    returned = m.ForeignKey(SalesReturn, m.PROTECT, null=True)
    kind = m.CharField(max_length=16, default="Receipt")
    note = m.CharField(max_length=100, blank=True)
    delta = m.IntegerField()
    value = m.BigIntegerField(default=0)
    occurred = m.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [m.Index(fields=["warehouse", "item"], name="balance_site_item")]
        constraints = [
            m.UniqueConstraint(fields=["sale", "item"], name="single_shipment"),
            m.UniqueConstraint(fields=["receipt", "item"], name="single_receipt_line"),
            m.UniqueConstraint(fields=["returned", "item"], name="single_return_line"),
            m.UniqueConstraint(fields=["transfer", "warehouse"], name="single_transfer_leg"),
            m.CheckConstraint(
                condition=m.Q(delta__gt=0, value__gte=0) | m.Q(delta__lt=0, value__lte=0),
                name="movement_sign",
            ),
            m.CheckConstraint(
                condition=(
                    m.Q(
                        kind="Shipment",
                        sale__isnull=False,
                        receipt=None,
                        transfer=None,
                        returned=None,
                        delta__lt=0,
                    )
                    | m.Q(
                        kind="Return",
                        sale=None,
                        receipt=None,
                        transfer=None,
                        returned__isnull=False,
                        delta__gt=0,
                    )
                    | m.Q(
                        kind="Purchase",
                        sale=None,
                        receipt__isnull=False,
                        transfer=None,
                        returned=None,
                        delta__gt=0,
                    )
                    | m.Q(
                        kind="Transfer",
                        sale=None,
                        receipt=None,
                        transfer__isnull=False,
                        returned=None,
                    )
                    | m.Q(
                        kind__in=["Opening", "Receipt"],
                        sale=None,
                        receipt=None,
                        transfer=None,
                        returned=None,
                        delta__gt=0,
                    )
                    | m.Q(
                        kind="Adjustment",
                        sale=None,
                        receipt=None,
                        transfer=None,
                        returned=None,
                        delta__lt=0,
                    )
                ),
                name="movement_origin",
            ),
        ]


class Invoice(m.Model):
    sale = m.OneToOneField(Order, m.PROTECT, primary_key=True)
    issued = m.DateTimeField(auto_now_add=True)
    due_date = m.DateField(null=True)
    amount = m.PositiveBigIntegerField()

    class Meta:
        constraints = [m.CheckConstraint(condition=m.Q(amount__gt=0), name="positive_invoice")]


class Bill(m.Model):
    purchase = m.OneToOneField(Purchase, m.PROTECT, primary_key=True)
    supplier = m.ForeignKey(Supplier, m.PROTECT)
    reference = m.CharField(max_length=100)
    issued = m.DateTimeField(auto_now_add=True)
    due_date = m.DateField()
    amount = m.PositiveBigIntegerField()

    class Meta:
        constraints = [
            m.UniqueConstraint("supplier", Lower("reference"), name="unique_supplier_bill"),
            m.CheckConstraint(condition=m.Q(amount__gt=0), name="positive_bill"),
        ]


class Payment(m.Model):
    invoice = m.ForeignKey(Invoice, m.PROTECT, related_name="payments", null=True)
    bill = m.ForeignKey(Bill, m.PROTECT, related_name="payments", null=True)
    reference = m.CharField(max_length=100)
    received = m.DateTimeField(auto_now_add=True)
    amount = m.PositiveBigIntegerField()
    voided = m.DateTimeField(null=True)

    class Meta:
        constraints = [
            m.UniqueConstraint(Lower("reference"), name="unique_receipt_ci"),
            m.CheckConstraint(condition=m.Q(amount__gt=0), name="positive_payment"),
            m.CheckConstraint(
                condition=m.Q(invoice=None, bill__isnull=False)
                | m.Q(bill=None, invoice__isnull=False),
                name="one_payment_target",
            ),
        ]


class CashEntry(m.Model):
    category = m.CharField(max_length=32)
    project = m.ForeignKey(Project, m.PROTECT, null=True)
    note = m.CharField(max_length=100)
    reference = m.CharField(max_length=100)
    amount = m.PositiveBigIntegerField()
    occurred = m.DateTimeField(auto_now_add=True)
    voided = m.DateTimeField(null=True)

    class Meta:
        constraints = [
            m.UniqueConstraint(Lower("reference"), name="unique_cash_ref"),
            m.CheckConstraint(condition=m.Q(amount__gt=0), name="positive_cash_entry"),
        ]


class Posting(m.Model):
    """Each row posts the same positive amount to one debit and one credit."""

    source = m.CharField(max_length=32)
    voucher = m.PositiveBigIntegerField()
    occurred = m.DateTimeField()
    debit = m.CharField(max_length=40)
    credit = m.CharField(max_length=40)
    amount = m.PositiveBigIntegerField()
    reverses = m.OneToOneField("self", m.PROTECT, null=True, related_name="reversal")
    reason = m.CharField(max_length=100, blank=True)

    class Meta:
        constraints = [
            m.UniqueConstraint(fields=["source", "voucher"], name="unique_posting"),
            m.CheckConstraint(
                condition=m.Q(amount__gt=0) & ~m.Q(debit=m.F("credit")), name="balanced_pair"
            ),
        ]
        indexes = [m.Index(fields=["occurred"], name="posting_date")]


class Event(m.Model):
    occurred = m.DateTimeField(auto_now_add=True)
    action = m.CharField(max_length=100)
    subject = m.CharField(max_length=20)
    ref = m.PositiveBigIntegerField()
    actor = m.CharField(max_length=150, default="System")


class RequestKey(m.Model):
    """One committed result per operator and submission UUID."""

    user = m.ForeignKey(settings.AUTH_USER_MODEL, m.PROTECT)
    key = m.UUIDField()
    fingerprint = m.CharField(max_length=64)
    result = m.JSONField(null=True)

    class Meta:
        constraints = [m.UniqueConstraint(fields=["user", "key"], name="one_result_per_key")]

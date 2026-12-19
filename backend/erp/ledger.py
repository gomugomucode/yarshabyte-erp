"""The account list and single write path for balanced posting pairs."""

from django.utils import timezone

from .common import check, number
from .models import Posting

EXPENSES = (
    "Rent",
    "Utilities",
    "Transport",
    "Marketing",
    "Office",
    "Professional fees",
    "Other expense",
)
ACCOUNTS = {
    "Cash": "Asset",
    "Receivables": "Asset",
    "Inventory": "Asset",
    "Goods received": "Liability",
    "Payables": "Liability",
    "Opening equity": "Equity",
    "Capital": "Equity",
    "Drawings": "Equity",
    "Sales": "Income",
    "Cost of sales": "Expense",
    "Stock adjustment": "Expense",
    **{account: "Expense" for account in EXPENSES},
}


def post(source, voucher, debit, credit, amount, *, reverses=None, reason=""):
    check(debit in ACCOUNTS and credit in ACCOUNTS and debit != credit, "Invalid posting pair.")
    return Posting.objects.create(
        source=source,
        voucher=voucher,
        debit=debit,
        credit=credit,
        amount=number(amount),
        occurred=timezone.now(),
        reverses=reverses,
        reason=reason,
    )


def reverse(source, voucher, reason):
    original = Posting.objects.get(source=source, voucher=voucher)
    return post(
        "Reversal",
        original.pk,
        original.credit,
        original.debit,
        original.amount,
        reverses=original,
        reason=reason,
    )

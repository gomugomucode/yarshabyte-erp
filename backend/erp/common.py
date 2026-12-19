"""Shared validation and document conventions. Amounts are integer paisa."""

import re
from datetime import date, timedelta

from django.utils import timezone

from .models import Item, Project, Warehouse

MAX_SAFE = 9007199254740991


class Problem(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def check(ok, message, status=400):
    if not ok:
        raise Problem(message, status)


def number(value, maximum=MAX_SAFE, minimum=1, label="Value"):
    check(
        type(value) is int and minimum <= value <= maximum,
        f"{label} must be a whole number between {minimum} and {maximum}.",
    )
    return value


def text(value, optional=False, label="Text"):
    check(
        isinstance(value, str)
        and (optional or value.strip())
        and len(value.strip()) <= 100
        and value.strip().isprintable(),
        f"{label} must contain up to 100 printable characters.",
    )
    return value.strip()


def day(value, future=False):
    check(
        isinstance(value, str) and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value),
        "Choose a date in YYYY-MM-DD format.",
    )
    try:
        result = date.fromisoformat(value)
    except ValueError:
        raise Problem("Choose a valid date.") from None
    check(not future or result >= timezone.localdate(), "Choose today or a later date.")
    return result


def due_date(data):
    if "dueDate" in data:
        return day(data["dueDate"], future=True)
    return timezone.localdate() + timedelta(days=30)


def location(data):
    return Warehouse.objects.get(pk=number(data.get("warehouse", 1)))


def project_for(data, customer=None):
    if data.get("project") is None:
        return None
    project = Project.objects.select_for_update().get(pk=number(data["project"]))
    check(not project.completed, "Reopen the project before adding work.", 409)
    check(
        not customer or customer.pk == project.customer_id,
        "The project belongs to another customer.",
    )
    return project


def validated_lines(data, *, purchasing=False):
    lines = data.get("lines")
    check(isinstance(lines, list) and 1 <= len(lines) <= 50, "Include 1 to 50 items.")
    check(all(isinstance(line, dict) for line in lines), "Invalid line.")
    ids = [number(line.get("item")) for line in lines]
    check(len(set(ids)) == len(ids), "Combine duplicate items into one row.")
    items = Item.objects.in_bulk(ids)
    check(len(items) == len(ids), "Item not found.", 404)
    result = []
    for item_id, line in zip(ids, lines, strict=True):
        item = items[item_id]
        qty = number(line.get("qty"), 10000, label="Quantity")
        if purchasing:
            check(not item.service, "Only stocked items can be purchased.")
            cost = number(line.get("cost"), 10**8, label="Unit cost")
            result.append(dict(item=item, qty=qty, cost=cost))
        else:
            # Both new orders and quotes take their price from the server.
            result.append(dict(item=item, qty=qty, price=item.price))
    return result


def event(action, subject, pk):
    return {"action": action, "subject": subject, "id": pk}

"""Command routing, authorization, audit and idempotency in a single transaction."""

import hashlib
import json
import re
from uuid import UUID

from django.db import transaction

from . import accounting, buying, projects, selling, stock
from .access import RIGHTS, edit_team, role_of
from .common import Problem, check, event, number, text
from .models import Company, Customer, Event, RequestKey, Supplier, Warehouse
from .readmodels import snapshot as snapshot


def party(path, data):
    model, kind = (Customer, "customer") if path == "customers" else (Supplier, "supplier")
    obj = model.objects.create(
        name=text(data.get("name"), label="Name"), contact=text(data.get("contact", ""), True)
    )
    return event("Added " + kind, kind, obj.pk)


def company(data):
    obj = Company.objects.select_for_update().get(pk=1)
    obj.name = text(data.get("name"), label="Company")
    obj.contact = text(data.get("contact", ""), True)
    obj.address = text(data.get("address", ""), True)
    obj.save()
    return event("Updated company profile", "company", 1)


def route(path, data):
    # Each route binds one required capability before any business code executes.
    handlers = {
        "customers": lambda: party(path, data),
        "suppliers": lambda: party(path, data),
        "items": lambda: stock.add_item(data),
        "warehouses": lambda: event(
            "Added warehouse",
            "warehouse",
            Warehouse.objects.create(name=text(data.get("name"), label="Warehouse")).pk,
        ),
        "orders": lambda: selling.create_sale(data),
        "quotes": lambda: selling.create_sale(data, quote=True),
        "purchases": lambda: buying.create_purchase(data),
        "projects": lambda: projects.new_project(data),
        "tasks": lambda: projects.new_task(data),
    }
    finance = {
        "invoices": accounting.invoice,
        "bills": accounting.bill,
        "payments": accounting.payment,
        "cash": accounting.cash_entry,
    }
    if path in handlers:
        return "operations", handlers[path]
    if path in finance:
        return "finance", lambda: finance[path](data)
    if path in ("receipts", "adjustments", "transfers"):
        return "operations", lambda: stock.move_stock(path, data)
    if path == "team":
        return "admin", lambda: edit_team(data)
    if path == "company":
        return "admin", lambda: company(data)
    match = re.fullmatch(r"([a-z]+)/([1-9][0-9]{0,15})/([a-z]+)", path)
    if not match:
        raise Problem("Unknown command.", 404)
    section, raw, action = match.groups()
    pk = number(int(raw))
    if section == "orders" and action in ("confirm", "ship", "cancel", "return"):
        return ("finance" if action == "return" else "operations"), lambda: selling.order_action(
            pk, action, data
        )
    if section == "quotes" and action in ("send", "decline", "convert"):
        return "operations", lambda: selling.quote_action(pk, action)
    if section == "purchases" and action in ("order", "cancel", "close", "receive"):
        return "operations", lambda: buying.purchase_action(pk, action, data)
    if section == "payments" and action == "void":
        return "finance", lambda: accounting.void_payment(pk, data)
    if section == "cash" and action == "void":
        return "finance", lambda: accounting.void_cash(pk, data)
    if section == "projects" and action in ("complete", "reopen"):
        return "operations", lambda: projects.set_project(pk, action)
    if section == "tasks" and action == "status":
        return "operations", lambda: projects.set_task(pk, data)
    if section == "team" and action == "edit":
        return "admin", lambda: edit_team(data, pk)
    raise Problem("Unknown command.", 404)


@transaction.atomic
def command(path, data, *, user=None, key=None):
    """Only management commands and tests use the trusted, userless entry point."""
    check(isinstance(data, dict), "Expected a JSON object.")
    right, run = route(path, data)
    ticket = None
    if user is not None:
        check(
            user.is_active and right in RIGHTS[role_of(user)],
            "Your role cannot perform this action.",
            403,
        )
        if key is not None and right != "admin":
            try:
                token = UUID(key)
            except (ValueError, AttributeError):
                raise Problem("Use a UUID as Idempotency-Key.") from None
            encoded = json.dumps([path, data], sort_keys=True, separators=(",", ":")).encode()
            fingerprint = hashlib.sha256(encoded).hexdigest()
            ticket, created = RequestKey.objects.get_or_create(
                user=user, key=token, defaults={"fingerprint": fingerprint}
            )
            if not created:
                check(
                    ticket.fingerprint == fingerprint,
                    "Submission ID already used for different data.",
                    409,
                )
                return ticket.result
    result = run()
    Event.objects.create(
        action=result["action"],
        subject=result["subject"],
        ref=result["id"],
        actor=user.username if user is not None else "System",
    )
    if ticket:
        ticket.result = result
        ticket.save(update_fields=["result"])
    return result

from datetime import timedelta
from uuid import uuid4

from django.contrib.auth.models import User
from django.core.cache import cache
from django.db import IntegrityError
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from .access import assign_role
from .models import Event, Item, Payment, Posting, Quote
from .services import Problem, command, snapshot


def future(days=1):
    return (timezone.localdate() + timedelta(days=days)).isoformat()


class Flows(TestCase):
    def setUp(self):
        self.buyer = command("customers", {"name": "Company"})["id"]
        self.supplier = command("suppliers", {"name": "Supplier"})["id"]
        self.item = command(
            "items", {"name": "Hub", "sku": "H", "opening": 3, "cost": 100, "price": 350}
        )["id"]
        self.service = command(
            "items", {"name": "Install", "sku": "I", "service": True, "price": 900}
        )["id"]
        self.branch = command("warehouses", {"name": "Outlet"})["id"]
        self.sale = {
            "customer": self.buyer,
            "lines": [{"item": self.item, "qty": 2}, {"item": self.service, "qty": 1}],
        }

    def assertBalanced(self):
        data = snapshot()
        self.assertEqual(set(data["differences"].values()), {0})
        for item in data["items"]:
            for pos in item["locations"]:
                self.assertGreaterEqual(pos["available"], 0)
                self.assertGreaterEqual(pos["value"], 0)
                if not pos["onHand"]:
                    self.assertEqual(pos["value"], 0)

    def purchase(self):
        pk = command(
            "purchases",
            {"supplier": self.supplier, "lines": [{"item": self.item, "qty": 5, "cost": 201}]},
        )["id"]
        command(f"purchases/{pk}/order", {})
        return pk

    def receive(self, pk, qty, ref):
        return command(
            f"purchases/{pk}/receive",
            {"reference": ref, "lines": [{"item": self.item, "qty": qty, "cost": 1}]},
        )

    def test_partial_receipts_and_settlement(self):
        pk = self.purchase()
        self.assertEqual(snapshot()["items"][0]["incoming"], 5)
        self.receive(pk, 3, "GR-1")
        before = snapshot()
        self.assertEqual(before["purchases"][0]["status"], "Partial")
        self.assertEqual(before["items"][0]["incoming"], 2)
        with self.assertRaises(Problem):
            self.receive(pk, 3, "GR-2")
        with self.assertRaises(IntegrityError):
            self.receive(pk, 1, "gr-1")
        with self.assertRaises(Problem):
            command("bills", {"purchase": pk, "reference": "A"})
        with self.assertRaises(Problem):
            command(f"purchases/{pk}/cancel", {})
        self.assertEqual(snapshot(), before)
        self.receive(pk, 2, "GR-2")
        self.assertBalanced()
        command("bills", {"purchase": pk, "reference": "A", "amount": 1})
        self.assertEqual(snapshot()["bills"][0]["amount"], 1005)
        command("payments", {"purchase": pk, "reference": "R", "amount": 500})
        with self.assertRaises(Problem):
            command("payments", {"purchase": pk, "reference": "S", "amount": 506})
        self.assertEqual(snapshot()["bills"][0]["due"], 505)
        command("payments/1/void", {"reason": "Wrong amount"})
        self.assertEqual(snapshot()["bills"][0]["due"], 1005)
        command("payments", {"purchase": pk, "reference": "S", "amount": 1005})
        self.assertBalanced()

    def test_close_short_limits_bill(self):
        pk = self.purchase()
        self.receive(pk, 1, "ABC")
        command(f"purchases/{pk}/close", {})
        self.assertEqual(snapshot()["items"][0]["incoming"], 0)
        with self.assertRaises(Problem):
            self.receive(pk, 1, "ABC2")
        command("bills", {"purchase": pk, "reference": "Invoice-1"})
        self.assertEqual(snapshot()["bills"][0]["amount"], 201)
        self.assertBalanced()

    def test_weighted_issue_and_transfer(self):
        po = self.purchase()
        self.receive(po, 1, "ABC")
        # 501 paisa over 4 units. Half of the total rounds to 251.
        command("transfers", {"item": self.item, "qty": 2, "destination": self.branch})
        pos = snapshot()["items"][0]["locations"]
        self.assertEqual([p["value"] for p in pos], [250, 251])
        command(
            "adjustments",
            {"item": self.item, "qty": 2, "warehouse": self.branch, "reason": "Damaged"},
        )
        self.assertEqual(snapshot()["items"][0]["value"], 250)
        with self.assertRaises(Problem):
            command("transfers", {"item": self.item, "qty": 1, "destination": 1})
        self.assertBalanced()

    def test_reservation_by_site_and_service_exclusion(self):
        command("orders", self.sale)
        command("orders/1/confirm", {})
        self.assertEqual(snapshot()["items"][0]["reserved"], 2)
        for path in ("adjustments", "transfers"):
            with self.assertRaises(Problem):
                command(
                    path,
                    {"item": self.item, "qty": 2, "destination": self.branch, "reason": "Damage"},
                )
        command("orders", {**self.sale, "warehouse": self.branch})
        with self.assertRaises(Problem):
            command("orders/2/confirm", {})
        command("orders/1/ship", {})
        self.assertEqual(len(snapshot()["movements"]), 2)
        self.assertEqual(snapshot()["items"][0]["value"], 100)
        for path in ("receipts", "adjustments", "transfers"):
            with self.assertRaises(Problem):
                command(path, {"item": self.service, "qty": 1})
        self.assertBalanced()

    def test_return_reverses_cost_sales_and_net_cash(self):
        command("orders", self.sale)
        command("orders/1/confirm", {})
        command("orders/1/ship", {})
        command("invoices", {"sale": 1})
        for ref in ("R1", "R2"):
            command("payments", {"sale": 1, "reference": ref, "amount": 400})
        command("payments/1/void", {"reason": "Mistake"})
        with self.assertRaises(Problem):
            command("payments/1/void", {"reason": "Repeat"})
        with self.assertRaises(Problem):
            command("orders/1/return", {})
        self.assertEqual(snapshot()["invoices"][0]["due"], 1200)
        command("orders/1/return", {"reason": "Not required"})
        data = snapshot()
        self.assertEqual(data["orders"][0]["returned"]["refund"], 400)
        self.assertEqual(data["invoices"][0]["due"], 0)
        self.assertEqual(data["items"][0]["value"], 300)
        with self.assertRaises(Problem):
            command("orders/1/return", {"reason": "Repeat"})
        with self.assertRaises(Problem):
            command("payments/2/void", {"reason": "After return"})
        self.assertEqual(Payment.objects.count(), 2)
        self.assertBalanced()

    def test_quote_price_snapshot_expiry_and_conversion(self):
        command("quotes", {**self.sale, "validUntil": future()})
        command("quotes/1/send", {})
        Item.objects.filter(pk=self.item).update(price=999)
        command("quotes/1/convert", {})
        self.assertEqual(snapshot()["orders"][0]["total"], 1600)
        with self.assertRaises(Problem):
            command("quotes/1/convert", {})
        command("quotes", {**self.sale, "validUntil": future()})
        command("quotes/2/send", {})
        Quote.objects.filter(pk=2).update(valid_until=timezone.localdate() - timedelta(days=1))
        with self.assertRaises(Problem):
            command("quotes/2/convert", {})
        with self.assertRaises(Problem):
            command("quotes", {**self.sale, "validUntil": "2026-13-46"})

    def test_projects_and_cash_posting(self):
        command(
            "projects", {"customer": self.buyer, "name": "Suite", "budget": 5000, "due": future()}
        )
        command("tasks", {"project": 1, "title": "Deploy", "due": future()})
        with self.assertRaises(Problem):
            command("projects/1/complete", {})
        command(
            "cash",
            {
                "category": "Transport",
                "project": 1,
                "note": "Mileage",
                "reference": "T",
                "amount": 400,
            },
        )
        command("cash/1/void", {"reason": "Wrong amount"})
        self.assertEqual(Posting.objects.get(source="Reversal").credit, "Transport")
        with self.assertRaises(Problem):
            command("cash/1/void", {"reason": "Again"})
        other = command("customers", {"name": "Other"})["id"]
        with self.assertRaises(Problem):
            command("orders", {**self.sale, "customer": other, "project": 1})
        command("tasks/1/status", {"status": "Done"})
        command("projects/1/complete", {})
        with self.assertRaises(Problem):
            command("tasks", {"title": "More", "project": 1, "due": future()})
        command("projects/1/reopen", {})
        command("orders", {**self.sale, "project": 1})
        self.assertBalanced()

    def test_zero_negative_and_malformed(self):
        for value in (0, -1, True, 1.5, "1", None, 2**60):
            with self.assertRaises(Problem):
                command("receipts", {"item": self.item, "qty": value})
        with self.assertRaises(Problem):
            command("payments", {"sale": 1, "purchase": 1})
        with self.assertRaises(Problem):
            command(
                "purchases",
                {"supplier": self.supplier, "lines": [{"item": self.service, "qty": 1, "cost": 1}]},
            )
        with self.assertRaises(Problem):
            command("cash", {"category": "Sales", "amount": 1, "note": "Test", "reference": "X"})
        with self.assertRaises(Problem):
            command("customers", {"name": "\ud800"})


@override_settings(SETUP_CODE="local-setup", DEMO=False)
class AccessTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client(enforce_csrf_checks=True)
        self.token = self.client.get("/api/session").json()["csrf"]

    def send(self, path, data, **kw):
        r = self.client.post(
            "/api/" + path, data, content_type="application/json", HTTP_X_CSRFTOKEN=self.token, **kw
        )
        if "csrf" in r.json():
            self.token = r.json()["csrf"]
        return r

    def test_first_owner_password_and_logout(self):
        details = {"username": "first", "password": "Strong-test-pass-123", "name": "First User"}
        self.assertEqual(self.send("session/setup", details).status_code, 403)
        details["code"] = "local-setup"
        self.assertEqual(self.send("session/setup", details).status_code, 200)
        self.assertEqual(self.client.get("/api/workspace").json()["user"]["role"], "Owner")
        self.assertEqual(self.send("session/setup", details).status_code, 409)
        self.assertEqual(
            self.send(
                "session/password",
                {"current": details["password"], "password": "Another-test-pass-654"},
            ).status_code,
            200,
        )
        self.assertEqual(self.send("session/logout", {}).status_code, 200)
        self.assertEqual(self.client.get("/api/workspace").status_code, 401)
        self.assertEqual(self.send("session/login", details).status_code, 401)
        self.assertEqual(
            self.send(
                "session/login", {**details, "password": "Another-test-pass-654"}
            ).status_code,
            200,
        )

    def test_role_boundaries_and_replay(self):
        user = User.objects.create(username="seller")
        assign_role(user, "Operations")
        self.client.force_login(user)
        self.token = self.client.get("/api/session").json()["csrf"]
        self.assertEqual(self.send("cash", {}).status_code, 403)
        self.assertEqual(self.send("team", {}).status_code, 403)
        self.assertEqual(self.send("orders/1/return", {}).status_code, 403)
        key = {"HTTP_IDEMPOTENCY_KEY": str(uuid4())}
        payload = {"name": "Partner"}
        first = self.send("customers", payload, **key)
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.json(), self.send("customers", payload, **key).json())
        self.assertEqual(self.send("customers", {"name": "Different"}, **key).status_code, 409)
        self.assertEqual(Event.objects.count(), 1)
        self.assertEqual(Event.objects.get().actor, "seller")
        assign_role(user, "Viewer")
        self.assertEqual(self.send("orders", {}).status_code, 403)
        assign_role(user, "Accountant")
        self.assertEqual(self.send("items", {}).status_code, 403)
        self.assertEqual(
            self.send(
                "cash", {"amount": 20, "category": "Rent", "reference": "X", "note": "Office"}
            ).status_code,
            200,
        )

    def test_team_revocation(self):
        owner = User.objects.create(username="owner", is_superuser=True)
        self.client.force_login(owner)
        self.token = self.client.get("/api/session").json()["csrf"]
        info = {
            "name": "Reader",
            "username": "reader",
            "role": "Viewer",
            "password": "Safe-testing-321!",
        }
        self.assertEqual(self.send("team", {**info, "role": "Owner"}).status_code, 400)
        pk = self.send("team", info).json()["id"]
        other = Client()
        other.force_login(User.objects.get(pk=pk))
        self.assertEqual(other.get("/api/workspace").status_code, 200)
        self.assertEqual(self.send(f"team/{pk}/edit", {"active": False}).status_code, 200)
        self.assertEqual(other.get("/api/workspace").status_code, 401)
        self.assertEqual(self.send(f"team/{pk}/edit", info).status_code, 200)
        self.assertEqual(other.get("/api/workspace").status_code, 401)
        self.assertEqual(self.send(f"team/{owner.pk}/edit", {"active": False}).status_code, 403)

    def test_malformed_requests(self):
        self.assertEqual(self.send("session/demo", {"role": "Owner"}).status_code, 404)
        self.assertEqual(self.send("session/login", []).status_code, 400)
        self.assertEqual(self.send("session/login", "bad json").status_code, 400)
        self.assertEqual(self.send("session/login", {"big": "x" * 34000}).status_code, 413)

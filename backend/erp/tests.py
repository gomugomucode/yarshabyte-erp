from django.contrib.auth.models import User
from django.db import IntegrityError
from django.test import Client, TestCase

from .services import Problem, command, snapshot


class SalesTests(TestCase):
    def setUp(self):
        command("customers", {"name": "Test"})
        command("items", {"name": "Pack", "sku": "pk", "price": 1234, "opening": 5})
        self.draft()

    def draft(self):
        return command("orders", {"customer": 1, "lines": [{"item": 1, "qty": 4, "price": 1}]})

    def test_invalid_order(self):
        before = snapshot()
        with self.assertRaises(Problem):
            command("orders", {"customer": 1, "lines": [{"item": 1, "qty": 0}]})
        with self.assertRaises(Problem):
            command("orders", {"customer": 1, "lines": [{"item": 1, "qty": 2}] * 2})
        self.assertEqual(before, snapshot())

    def test_stock(self):
        self.draft()
        command("orders/1/confirm", {})
        self.assertEqual(snapshot()["items"][0]["available"], 1)
        with self.assertRaises(Problem):
            command("orders/2/confirm", {})
        command("orders/1/cancel", {})
        command("orders/2/confirm", {})
        command("orders/2/ship", {})
        with self.assertRaises(Problem):
            command("orders/2/ship", {})
        command("receipts", {"item": 1, "qty": 3})
        self.assertEqual(snapshot()["items"][0]["available"], 4)

    def test_posting(self):
        with self.assertRaises(Problem):
            command("invoices", {"sale": 1})
        command("orders/1/confirm", {})
        command("orders/1/ship", {})
        command("invoices", {"sale": 1, "amount": 1})
        with self.assertRaises(IntegrityError):
            command("invoices", {"sale": 1})

        def pay(ref, amount):
            command("payments", {"sale": 1, "amount": amount, "reference": ref})

        pay("A", 1000)
        self.assertEqual(snapshot()["invoices"][0]["due"], 3936)
        with self.assertRaises(IntegrityError):
            pay("a", 1)
        with self.assertRaises(Problem):
            pay("B", 3937)
        pay("B", 3936)
        self.assertEqual(snapshot()["invoices"][0]["due"], 0)
        self.assertEqual(
            sum(
                j["amount"] * (1 if j["debit"] == "Receivables" else -1)
                for j in snapshot()["journal"]
            ),
            0,
        )

    def test_http(self):
        client = Client(enforce_csrf_checks=True)
        options = dict(content_type="application/json", HTTP_ORIGIN="http://127.0.0.1:4310")
        path = "/api/customers"
        self.assertEqual(client.post(path, {}, **options).status_code, 403)
        self.assertEqual(client.get("/api/workspace").status_code, 401)
        client.force_login(User.objects.create(username="operator", is_superuser=True))
        options["HTTP_X_CSRFTOKEN"] = client.get("/api/workspace").json()["csrf"]
        self.assertEqual(client.post(path, {"name": "New"}, **options).status_code, 200)
        self.assertEqual(client.post(path, {"name": "new"}, **options).status_code, 409)
        self.assertEqual(client.post(path, {}, **options).status_code, 400)
        options["HTTP_ORIGIN"] = "https://example.org"
        self.assertEqual(client.post(path, {"name": "Other"}, **options).status_code, 403)

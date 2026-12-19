"""Generate a self-contained example of trading and services, using real commands."""

from datetime import timedelta
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth.models import User
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from erp.access import assign_role
from erp.models import Customer, Invoice, Item, Purchase, Task
from erp.services import command


class Command(BaseCommand):
    @transaction.atomic
    def handle(self, *args, **kwargs):
        if not settings.DEMO:
            raise CommandError("Demo mode required.")
        actors = []
        for name, role in [
            ("Asha Rai", "Owner"),
            ("Kiran Shah", "Operations"),
            ("Mina Lama", "Accountant"),
            ("Ravi Gurung", "Viewer"),
        ]:
            user, new = User.objects.get_or_create(
                username="demo." + role.lower(),
                defaults={"first_name": name, "is_superuser": role == "Owner"},
            )
            if new:
                user.set_unusable_password()
                user.save()
                if role != "Owner":
                    assign_role(user, role)
            actors.append(user)
        if Customer.objects.exists() or Item.objects.exists():
            return
        now = timezone.now()

        def run(path, actor=1, **data):
            return command(path, data, user=actors[actor])["id"]

        def future(days):
            return (timezone.localdate() + timedelta(days=days)).isoformat()

        # Only this short-lived demo process uses a controlled clock. No post-hoc ledger edits.
        with patch("django.utils.timezone.now", return_value=now - timedelta(days=65)):
            customers = [
                run("customers", name=name, contact=f"hello@client{i}.example")
                for i, name in enumerate(
                    [
                        "Kora Studio",
                        "Patan Collective",
                        "Everest Systems",
                        "Lalitpur Labs",
                        "Summit Supply",
                        "Himal Ventures",
                        "Juniper House",
                        "Kantipur Works",
                        "Lakeside Goods",
                        "Peak Design",
                    ]
                )
            ]
            vendors = [
                run("suppliers", name=name, contact=f"orders@vendor{i}.example")
                for i, name in enumerate(
                    ["Bagmati Electronics", "Annapurna Tech", "Himalayan Networks"]
                )
            ]
            site = run("warehouses", name="Patan branch")
            catalog = [
                ("KB-84", "Mechanical keyboard", 6850, 3650, 102),
                ("USB-C", "USB-C hub", 3250, 1500, 130),
                ("SSD-1T", "1 TB portable SSD", 12400, 7950, 110),
                ("MS-03", "Wireless mouse", 1450, 780, 120),
                ("AP-06", "Wi-Fi 6 access point", 9200, 4850, 100),
                ("MON-24", "24-inch monitor", 19850, 12800, 110),
                ("HDMI-2", "HDMI cable", 650, 290, 4),
                ("ETH-05", "Ethernet adapter", 1850, 920, 2),
                ("DOCK-7", "Laptop dock", 8400, 5200, 0),
                ("CAM-HD", "HD webcam", 4600, 2350, 3),
            ]
            items = [
                run("items", sku=sku, name=name, price=rate * 100, cost=cost * 100, opening=qty)
                for sku, name, rate, cost, qty in catalog
            ]
            for sku, name, price in [
                ("SVC-01", "Network installation", 19500),
                ("SVC-02", "Support retainer", 25000),
            ]:
                items.append(run("items", sku=sku, name=name, price=price * 100, service=True))
            run("transfers", item=items[1], destination=site, qty=14)
            run(
                "cash",
                actor=2,
                category="Capital",
                reference="CAP-01",
                amount=65000000,
                note="Initial working capital",
            )
            projects = []
            for i, name in enumerate(
                ["Office network rollout", "Studio fit-out", "Managed IT support"]
            ):
                pid = run(
                    "projects",
                    name=name,
                    customer=customers[i],
                    budget=(i + 2) * 7500000,
                    due=future(74 + i * 6),
                )
                projects.append(pid)
                for j, title in enumerate(
                    [
                        "Confirm requirements",
                        "Allocate equipment",
                        "On-site installation",
                        "Client handover",
                    ]
                ):
                    run(
                        "tasks",
                        project=pid,
                        title=title,
                        assignee=actors[j % 2].pk,
                        due=future(56 + j * 6 + i * 3),
                    )

        for i in range(60):
            with patch(
                "django.utils.timezone.now", return_value=now - timedelta(days=59 - i, minutes=30)
            ):
                if i in [3, 12, 21, 35, 45, 51, 56, 58]:
                    item = (i // 3) % 6
                    po = run(
                        "purchases",
                        supplier=vendors[i % 3],
                        lines=[
                            {"item": items[item], "cost": catalog[item][3] * 100, "qty": 8 + i % 4},
                            {"item": items[6], "cost": 29000, "qty": 12},
                        ],
                    )
                    run(f"purchases/{po}/order")
                    if i < 58:
                        run(
                            f"purchases/{po}/receive",
                            reference=f"DN-{i}",
                            lines=[{"item": items[item], "qty": 8 + i % 4 if i < 56 else 4}],
                        )
                    if i < 56:
                        run(f"purchases/{po}/close")
                        run("bills", actor=2, purchase=po, reference=f"SUP-{i}", dueDate=future(15))
                        if i < 51:
                            amount = Purchase.objects.get(pk=po).bill.amount
                            run(
                                "payments",
                                actor=2,
                                purchase=po,
                                amount=amount if i < 35 else amount // 2,
                                reference=f"OUT-{i}",
                            )
                if i % 10 == 3:
                    run(
                        "cash",
                        actor=2,
                        category="Transport",
                        reference=f"TX-{i}",
                        amount=180000 + i * 1000,
                        project=projects[i % 3],
                        note="Installation and delivery travel",
                    )
                if i % 30 == 0:
                    run(
                        "cash",
                        actor=2,
                        category="Rent",
                        reference=f"RENT-{i}",
                        amount=3550000,
                        note="Office rent",
                    )
                client = (i * 7) % 10
                sale = run(
                    "orders",
                    customer=customers[client],
                    project=projects[client] if client < 3 else None,
                    lines=[
                        {"item": items[(i * 5) % 6], "qty": 1 + (i * 7) % 4},
                        {
                            "item": items[10 + i % 2] if i % 3 == 0 else items[(i * 5 + 2) % 6],
                            "qty": 1,
                        },
                    ],
                )
                run(f"orders/{sale}/confirm")
                run(f"orders/{sale}/ship")
                run("invoices", actor=2, sale=sale, dueDate=future(14))
                amount = Invoice.objects.get(pk=sale).amount
                if i % 7 or i < 28:
                    run(
                        "payments",
                        actor=2,
                        sale=sale,
                        amount=amount // 2 if i % 5 == 1 and i > 32 else amount,
                        reference=f"RC-{i + 1:03}",
                    )
        for project in projects:
            for step, task in enumerate(
                Task.objects.filter(project_id=project).order_by("pk").values_list("pk", flat=True)
            ):
                if step < 3:
                    run(f"tasks/{task}/status", status="Done" if step < 2 else "In progress")
        for i in range(4):
            quote = run(
                "quotes",
                customer=customers[i],
                validUntil=future(10 + i),
                lines=[{"item": items[i], "qty": 3}],
            )
            if i < 3:
                run(f"quotes/{quote}/send")
        for i in range(6):
            order = run(
                "orders", customer=customers[9 - i], lines=[{"item": items[i], "qty": 2 + i % 3}]
            )
            if i != 4:
                run(f"orders/{order}/confirm")
            if i in (0, 3):
                run(f"orders/{order}/ship")
            elif i == 1:
                run(f"orders/{order}/cancel")
        self.stdout.write("Seeded local YarshaByte demo.")

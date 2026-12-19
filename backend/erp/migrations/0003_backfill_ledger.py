from datetime import timedelta
from zoneinfo import ZoneInfo
from django.db import migrations


def backfill(apps, schema_editor):
    # v0.3 had sales and payments but no valuation data or due dates.
    Movement = apps.get_model("erp", "Movement")
    Invoice = apps.get_model("erp", "Invoice")
    Payment = apps.get_model("erp", "Payment")
    Posting = apps.get_model("erp", "Posting")
    Movement.objects.filter(sale__isnull=False).update(kind="Shipment")
    for invoice in Invoice.objects.iterator():
        invoice.due_date = invoice.issued.astimezone(ZoneInfo("Asia/Kathmandu")).date() + timedelta(days=30)
        invoice.save(update_fields=["due_date"])
        Posting.objects.create(source="Invoice",voucher=invoice.pk,occurred=invoice.issued,
                               debit="Receivables",credit="Sales",amount=invoice.amount)
    for payment in Payment.objects.iterator():
        Posting.objects.create(source="Payment",voucher=payment.pk,occurred=payment.received,
                               debit="Cash",credit="Receivables",amount=payment.amount)


class Migration(migrations.Migration):
    dependencies = [("erp", "0002_documents_and_postings")]
    operations = [migrations.RunPython(backfill)]

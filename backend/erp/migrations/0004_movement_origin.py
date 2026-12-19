from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("erp", "0003_backfill_ledger")]
    operations = [
        migrations.AddConstraint(
            model_name='movement',
            constraint=models.CheckConstraint(condition=models.Q(models.Q(('delta__lt', 0), ('kind', 'Shipment'), ('receipt', None), ('returned', None), ('sale__isnull', False), ('transfer', None)), models.Q(('delta__gt', 0), ('kind', 'Return'), ('receipt', None), ('returned__isnull', False), ('sale', None), ('transfer', None)), models.Q(('delta__gt', 0), ('kind', 'Purchase'), ('receipt__isnull', False), ('returned', None), ('sale', None), ('transfer', None)), models.Q(('kind', 'Transfer'), ('receipt', None), ('returned', None), ('sale', None), ('transfer__isnull', False)), models.Q(('delta__gt', 0), ('kind__in', ['Opening', 'Receipt']), ('receipt', None), ('returned', None), ('sale', None), ('transfer', None)), models.Q(('delta__lt', 0), ('kind', 'Adjustment'), ('receipt', None), ('returned', None), ('sale', None), ('transfer', None)), _connector='OR'), name='movement_origin'),
        ),
    ]

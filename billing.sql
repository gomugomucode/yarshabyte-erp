CREATE TABLE invoices (
  sale INTEGER PRIMARY KEY REFERENCES orders(id),
  issued TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount > 0)
) STRICT;

CREATE TABLE payments (
  id INTEGER PRIMARY KEY,
  sale INTEGER NOT NULL REFERENCES invoices(sale),
  reference TEXT NOT NULL UNIQUE COLLATE NOCASE,
  received TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount > 0)
) STRICT;
CREATE INDEX payments_by_sale ON payments(sale);

CREATE VIEW balances AS
  SELECT i.*, i.amount - coalesce(sum(p.amount),0) AS due
  FROM invoices i LEFT JOIN payments p ON p.sale=i.sale GROUP BY i.sale;

CREATE VIEW journal AS
  SELECT issued AS occurred, sale, 'Invoice' AS source, sale AS voucher,
    'Receivables' AS debit, 'Sales' AS credit, amount FROM invoices
  UNION ALL
  SELECT received, sale, 'Payment', id, 'Cash', 'Receivables', amount FROM payments;

PRAGMA user_version=2;

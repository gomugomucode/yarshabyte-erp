CREATE TABLE customers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  contact TEXT NOT NULL
) STRICT;

CREATE TABLE items (
  id INTEGER PRIMARY KEY,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  price INTEGER NOT NULL CHECK(price BETWEEN 1 AND 100000000),
  minimum INTEGER NOT NULL CHECK(minimum >= 0)
) STRICT;

CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  customer INTEGER NOT NULL REFERENCES customers(id),
  created TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('Draft','Confirmed','Shipped','Cancelled'))
) STRICT;

CREATE TABLE lines (
  sale INTEGER NOT NULL REFERENCES orders(id),
  item INTEGER NOT NULL REFERENCES items(id),
  qty INTEGER NOT NULL CHECK(qty BETWEEN 1 AND 10000),
  price INTEGER NOT NULL CHECK(price > 0),
  PRIMARY KEY(sale,item)
) STRICT;

CREATE TABLE movements (
  id INTEGER PRIMARY KEY,
  item INTEGER NOT NULL REFERENCES items(id),
  sale INTEGER REFERENCES orders(id),
  delta INTEGER NOT NULL,
  occurred TEXT NOT NULL,
  CHECK((sale IS NULL AND delta > 0) OR (sale IS NOT NULL AND delta < 0)),
  UNIQUE(sale,item),
  FOREIGN KEY(sale,item) REFERENCES lines(sale,item)
) STRICT;
CREATE INDEX stock_by_item ON movements(item);

CREATE TABLE events (
  id INTEGER PRIMARY KEY,
  occurred TEXT NOT NULL,
  action TEXT NOT NULL,
  subject TEXT NOT NULL,
  ref INTEGER NOT NULL
) STRICT;

CREATE VIEW inventory AS
  WITH balances AS (
    SELECT item, sum(delta) AS units FROM movements GROUP BY item
  ), holds AS (
    SELECT item, sum(qty) AS units FROM lines JOIN orders ON orders.id=lines.sale
    WHERE status='Confirmed' GROUP BY item
  )
  SELECT i.*, coalesce(b.units,0) AS onHand, coalesce(h.units,0) AS reserved,
    coalesce(b.units,0)-coalesce(h.units,0) AS available
  FROM items i LEFT JOIN balances b ON i.id=b.item LEFT JOIN holds h ON i.id=h.item;

PRAGMA user_version=1;

# YarshaByte ERP

Version 0.3.0 runs a Next.js and React frontend, a Python Django backend and a Neon PostgreSQL database. It supports one operator, one business, one stock location, NPR and whole units. The application runs on your computer. The live workspace stores business records in Singapore and requires internet access.

## Start and verify

On this configured Windows machine, run **Start.cmd** for Neon or **Demo.cmd** for local sample records. Open http://127.0.0.1:4310 after both services start. Check the workspace label before entering data. Stop with Ctrl+C before switching modes. Both modes use the same ports.

### Fresh installation

Use Python 3.12 or newer with a compatible Django release and Node.js 24 or newer with npm. Tested with Python 3.15, Django 6.1, Next.js 16.5 and React 19.3. From the repository root in PowerShell, run the following.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
npm.cmd ci --prefix frontend
npm.cmd run build
.\.venv\Scripts\python.exe run.py --demo
```

On macOS or Linux replace the Windows interpreter path with .venv/bin/python and npm.cmd with npm. The launcher migrates the selected database, seeds only a fresh demo, builds missing frontend assets and starts both servers on loopback. Rebuild after changing frontend code.

For live use on a new machine, copy [backend/.env.example](backend/.env.example) to backend/.env **only if the file does not exist**. In the [YarshaByte Neon project](https://console.neon.tech/app/projects/super-resonance-15918859), select the intended branch and database. Supply its pooled URL as DATABASE_URL and its direct URL as DIRECT_DATABASE_URL. Generate a random DJANGO_SECRET_KEY with Python secrets.token_urlsafe(64). Keep these values out of the frontend, Git and shared files. Protect the local folder, including any OneDrive copies. Environment variables override the file. Run `python run.py` from the activated virtual environment for live mode.

### Development and checks

With the virtual environment active, use these commands from the root.

```sh
python backend/manage.py test erp
python backend/manage.py makemigrations --check --dry-run
npm run build
python backend/smoke.py
```

Tests use an in-memory SQLite database. The migration check uses the configured direct connection. The smoke check requires free ports 8000 and 4310, uses the local demo and checks billing in Edge when installed. For hot reload, run `python backend/manage.py migrate` and `python backend/manage.py runserver 127.0.0.1:8000`, then `npm --prefix frontend run dev` in another terminal.

Try a complete sale in the demo or a disposable workspace.

1. Add a customer under Customers. Create an item priced at NPR 125.50 with five opening units in Inventory.
2. Create a sales order for two units. Save the draft and confirm. Inventory should show five on hand, two reserved and three available.
3. Reopen the order and ship. Three units remain with no reservation. Stock ledger shows a movement of -2.
4. In Billing, filter by Unbilled and open the order number. Issue the invoice for NPR 251. Record NPR 100 with a new receipt reference. The balance becomes NPR 151.
5. Record the remainder with a second reference. Check Paid, print from the order dialog and inspect the three postings in Journal.

## Architecture study

The design follows selected workflows in [ERPNext](https://github.com/frappe/erpnext) on Frappe. These links track the upstream develop branch and can change. The comparison covers the sales cycle. YarshaByte runs independently and does not require a Frappe installation.

| Upstream mechanism | YarshaByte decision |
| --- | --- |
| [Sales Order metadata](https://github.com/frappe/erpnext/blob/develop/erpnext/selling/doctype/sales_order/sales_order.json) defines a submittable DocType with Sales Order Item children. | Explicit SQL tables and a purpose-built order form replace runtime metadata. Each SKU appears once per order. |
| [Sales Order controller](https://github.com/frappe/erpnext/blob/develop/erpnext/selling/doctype/sales_order/sales_order.py) inherits selling logic and updates reserved quantities on submission. | A command validates all lines together. Confirmed lines constitute the reservation, so cancelling releases it automatically. |
| [Stock ledger](https://github.com/frappe/erpnext/blob/develop/erpnext/stock/stock_ledger.py) processes ordered stock entries and supports reposting. | Receipt and shipment deltas drive a quantity-only view. Shipping the complete order replaces a separate delivery document. |
| [Sales Invoice controller](https://github.com/frappe/erpnext/blob/develop/erpnext/accounts/doctype/sales_invoice/sales_invoice.py) posts general ledger entries. [Payment Entry](https://github.com/frappe/erpnext/blob/develop/erpnext/accounts/doctype/payment_entry/payment_entry.py) handles settlements. | A shipped sale can have one invoice and many receipts. A read-only journal derives one balanced pair per document. |

## UI and UX

The Next.js App Router serves frontend/app/layout.jsx and page.jsx. The React workspace owns navigation, snapshot state, mutations and alerts. Dashboard, Records and Dialog components share formatting and tables in ui.jsx and styles in globals.css. Hash routes support browser history. A sidebar becomes a horizontal navigation strip on small screens. Wide tables scroll within their panel. Native dialogs support keyboard entry and Escape. Text labels accompany status colors. Forms show server errors inline and disable submission during writes.

Overview links metrics to filtered records. The chart groups shipment events by browser-local day over 7 or 14 days. Shipped value measures fulfillment, independent of invoicing or cash collection. The reorder list compares available stock with the minimum, including equality. Customers opens order history. Sales orders, Billing, Journal, Stock ledger and Activity link back to the same order detail. Billing shows total outstanding across all invoices even when the list is filtered. Print invoice uses the browser print dialog.


## Backend and API

```text
Browser -> Next.js on 127.0.0.1:4310
              /api/* -> Django on 127.0.0.1:8000
                           -> erp.urls (HTTP validation and CSRF)
                           -> erp.services (commands and snapshots)
                           -> erp.models (Django ORM)
                           -> psycopg over TLS -> Neon PostgreSQL
```

Next.js rewrites API requests to Django, keeping cookies same-origin. The client reads a complete snapshot on load, on Refresh and after writes. Refresh to see changes from another tab. This approach suits small datasets. PostgreSQL reads use a read-only repeatable-read transaction to keep the snapshot consistent.

GET /api/workspace returns demo, customers, items, orders with lines and totals, movements, events, invoices with due balances, payments and journal. Retain the CSRF cookie and send the returned csrf token in X-CSRFToken. POST requests below require application/json, up to 32 KiB. IDs are integers. Money uses integer paisa. Successful writes return an id, which is the order ID for billing commands.

| POST path | Example body |
| --- | --- |
| /api/customers | {"name":"Sample","contact":"Office"} |
| /api/items | {"sku":"A1","name":"Cable","price":12550,"opening":5,"minimum":2} |
| /api/receipts | {"item":1,"qty":3} |
| /api/orders | {"customer":1,"lines":[{"item":1,"qty":2}]} |
| /api/orders/1/confirm, /api/orders/1/ship or /api/orders/1/cancel | {} |
| /api/invoices | {"sale":1} |
| /api/payments | {"sale":1,"reference":"R-001","amount":10000} |

Each command runs in transaction.atomic, checks current data, writes related records and an event, then commits or rolls back as a unit. Order transitions lock the order and affected items in ID order before checking stock. Payments lock the invoice before summing receipts. Domain errors return an error string. Invalid input yields 400, missing records 404 and state conflicts 409. Check Activity before retrying uncertain writes, especially stock receipts.

Draft -> Confirmed -> Shipped. Draft and Confirmed may also become Cancelled. Shipped and Cancelled are final. The server copies prices from items at draft creation, checks stock at confirmation and deducts it once at shipment. Issuing an invoice debits Receivables and credits Sales. A receipt debits Cash and credits Receivables. References must be unique across the workspace. Payments cannot exceed the current balance.


## Database and operations

[Models](backend/erp/models.py) and [Django migrations](backend/erp/migrations/) define the database. The application uses the pooled URL with server-side cursors and automatic statement preparation disabled. Schema changes use the direct URL when provided. Live mode fails if PostgreSQL configuration is absent.

| Django model | Relationships and invariants |
| --- | --- |
| Customer, Item | Unique case-insensitive customer names and normalized SKUs. Prices use integer paisa. |
| Order, Line | One customer per sale, 1 to 50 lines per order, one line per item. Each line retains its unit price. |
| Movement | Opening and receipt deltas are positive. Shipments reference orders and are negative, unique per order and item. Available stock equals summed deltas less confirmed quantities. |
| Invoice, Payment | Order ID is the invoice primary key. Receipt references are unique ignoring case. The service subtracts receipts from invoice totals and derives balanced journal pairs. |
| Event | Timestamp, action, subject and record ID. No operator identity or tamper protection. |

The local demo persists in backend/demo.sqlite3 and uses the same ORM and commands. The previous Node/SQLite implementation is archived in legacy/. Its files under %LOCALAPPDATA%\YarshaByte\data remain independent. There is no automatic import or synchronization. The original live database contained zero customers, items and orders when checked.

Before schema upgrades, take a verified database backup and test migrations on an isolated Neon branch. Review `python backend/manage.py migrate --plan` before applying them. The launchers apply pending migrations automatically. For recovery, restore to a separate database, validate balances and stock, then update both connection URLs together while the services are stopped.

## Operating limits

Use on a trusted private computer. There is no login, role separation or application-level encryption. Local processes can access business records. Keep the listener private. Issuance, shipments and payments have no reversal workflow. Printed invoices are internal records. Tax calculation, statutory invoicing, inventory valuation, cost of goods sold, purchasing, payroll, multiple currencies and a full general ledger are outside this release. Review these gaps before using the system for live accounting.

See [CHANGELOG.md](CHANGELOG.md) for changes and design decisions.

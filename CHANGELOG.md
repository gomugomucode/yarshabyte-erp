# YarshaByte ERP changelog

## 0.3.0 - 2026-12-19

### Decisions

- Adopted the requested Django, Next.js and Neon stack. Created a separate yarshabyte-erp project in Singapore. Existing Neon projects were left untouched.
- Kept the local single-operator deployment and NPR order lifecycle. Preserved the old client and server in legacy/ and left the original SQLite files in place. No live records needed copying.
- Selected the pooled connection for requests and direct access for schema changes. Stored credentials in the ignored backend/.env file. Reserved SQLite for demo and automated tests.

### Changes

- Rebuilt the dashboard, chart, record lists, search, status filters, dialogs and invoice printing as React components under the Next.js App Router. Added same-origin API rewrites.
- Replaced Node HTTP and SQL commands with Django views, CSRF validation, atomic services, ORM models and an initial migration. Applied the migration to Neon.
- Added ordered row locking for stock and invoice locking for payments. Replaced SQLite views with ORM aggregation and derived balances and journal entries. Added repeatable-read snapshots on PostgreSQL.
- Added dependency manifests, frontend lockfile, configuration example, demo seed command, Python process launcher and Windows launcher changes. The demo now uses port 4310 and its own backend/demo.sqlite3 file.
- Added four Django tests and an integration smoke check. Verified the production build, browser billing view, CSRF-protected duplicate handling and a rolled-back Neon sale through payment.
- Updated README with setup, architecture, testing and migration instructions. Removed stray encoding artifacts from the previous README.

## 0.2.0 - 2026-12-19

### Decisions

- Studied ERPNext order metadata, submission, stock postings, invoicing and payments. Kept the existing Node and SQLite application to support offline use without a framework deployment.
- Retained the single-operator, single-location NPR model. Limited billing to complete shipments and one invoice per sale so the order lines remain the invoice detail.
- Kept shipping and invoicing separate to avoid creating financial records for historical shipments during upgrade.
- Chose immutable application postings with unique payment references. Derived balances and journal pairs from source documents to avoid maintaining duplicate totals. Reversals and tax accounting remain open requirements.

### Changes

- Extended the existing browser client with Billing, status filters, workspace outstanding balance, payment history, printable invoices and a searchable Journal. Added status and print styles.
- Added invoice and payment commands, server-side totals, duplicate and overpayment checks, activity records and snapshot fields.
- Added billing.sql migration to schema version 2 with invoices, payments, a payment index and balance and journal views. Seeded new demos with partial payments and open invoices.
- Added tests for rollback, stock reservation, cancellation, shipment, billing, payment reconciliation, migration, persistence, HTTP assets and origin checks.
- Replaced the placeholder README with setup, source analysis, UI flows, API contracts, database design, backup guidance and limits. Updated package version.

## 0.1.0 - inherited workspace

- Initial commit 1912417 supplied the local HTTP server, SQLite schema, order and inventory commands, demo seed, launchers, HTML shell and styles.
- The working directory also contained an untracked public/app.js with dashboard, customer, order, inventory, stock ledger and activity screens. This release builds on that client.

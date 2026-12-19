# YarshaByte ERP changelog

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

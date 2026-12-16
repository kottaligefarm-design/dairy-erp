# Dairy Farm ERP: setup (Stage 1)

## 1. Supabase project
1. Create a project at supabase.com (choose the Mumbai region).
2. Apply the migrations in `supabase/migrations` in order (0001 to 0010):
   - With the CLI: `supabase link --project-ref <ref>` then `supabase db push`.
   - Or paste each file into the SQL editor, in order.
3. In Authentication > Users, add 4 users (owner, manager, worker, accountant) with email and password.
4. Edit the emails in `supabase/seed_farm.sql` and run it once in the SQL editor.
5. Authentication > Providers: disable public sign-ups (users are added by you).

## 2. Web dashboard
```
cd web
cp .env.example .env.local     # put your project URL and anon key
npm install
npm run dev                    # http://localhost:3000
```
Deploy: push to GitHub, import `web/` in Vercel, set the same two environment variables.

## 3. Check the database rules locally
```
cd tools && npm install && node test-schema.mjs
```
This applies all migrations to an in-memory PostgreSQL and runs the business-rule and access tests.

## Accounting rules built into the database
- Buying feed adds stock at landed cost (price + shipping + loading + other + GST - discount). It is not an expense.
- Feed consumption posts a ledger row at average cost. That is the feed expense in profit reports.
- Manual expenses in "Feed and fodder" categories are listed but excluded from operating profit (no double counting).
- Machinery purchase category is capital and excluded from operating profit.
- Stock ledger and audit log cannot be edited or deleted. Corrections are new rows.

## Order of one-time SQL
1. Migrations 0001 to 0010.
2. `supabase/seed_farm.sql` (farm, user profiles, the two buyers).
3. `supabase/import_cows.sql` (first batch of 12 cows).

## Stage 2 workflow (web)
1. Low stock opens an alert (Orders page, and the dashboard).
2. Manager or accountant clicks "Create order" on the alert. It is prefilled with the suggested quantity.
3. Only the owner can approve the order.
4. "Record purchase" creates a draft purchase from the order. Edit quantities and prices for a partial delivery, enter shipping, loading, GST and discount.
5. "Receive goods" adds stock at landed cost and updates the order (partial or received).
6. "Pay" on the purchase records supplier payments. Status moves pending, partial, paid. Overpayment is rejected.
7. Milk buyers: "Receive payment" on a sale does the same for customer money.
8. Reports page: monthly profit and loss (accrual) and monthly cash flow side by side.

## Breeding, machinery, files, exports
- Breeding page: recording an insemination creates a pending pregnancy check (due in 45 days, calving expected in 283 days). Confirm or reject the check, then record calving; ticking "Create calf record" adds the calf linked to its mother.
- Machinery page: logging a service updates last/next service dates and posts the cost as a "Machine servicing" expense automatically. Do not enter that cost again on the Expenses page.
- Receipt and invoice photos and cow photos go to private Supabase Storage buckets (`receipts`, `cow-photos`, created by migration 0010) under the farm's folder. Viewing uses 5-minute signed links.
- Excel export is on cows, inventory, sales, expenses, purchases, breeding and reports. PDF: use "PDF / Print" on Reports and choose "Save as PDF" in the browser (this keeps Kannada text correct).

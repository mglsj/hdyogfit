# Historical migration

Use a one-time import of Yoga Ledger 2026-27.xlsx. Preserve the original privately and fingerprint it. Stage source sheet, row, original values and import ID. Inventory every tab before mapping.

Map Fee_JNR and Fee_SNR to category and monthly coverage evidence. Map Receipts to payment date, fee month, session, payer, amount and method. Keep joining dates distinct from payment dates. Treat Break as a lapse. Blank status is unknown. Never create a second payment from a Paid flag.

Resolve names, spelling variants, family relationships and combined receipts with the owners. Do not merge on name alone. Quarantine uncertain matches, missing dates and conflicting amounts. Import supported expenses and capital separately if present. Never invent attendance or historical rates.

Dry-run in staging. Compare monthly totals by cash and UPI, annual totals, paid flags, opening balances and outstanding amounts. Reimport to prove idempotence. Record exceptions and owner decisions. Snapshot before cutover, run Excel in parallel and retain rollback instructions. No live data has been imported.

## How the import works

It is a one-time job, not a screen in the app: `bun scripts/import-ledger.ts "Yoga Ledger 2026-27.xlsx"` imports into the database in `DATABASE_URL` and asks the owners' questions in the terminal. The workbook is read by `src/lib/import/xlsx-read.ts`, turned into records (`ledger.ts`), planned against what the app holds (`plan.ts`) and applied by `src/lib/server/services/imports.ts`. Run `bun scripts/migrate.ts` and `bun scripts/seed.ts --studio` first, and sign in once as an owner.

- **Staging.** Each upload is an `import_run` with the file's SHA-256 fingerprint. Every non-empty row of every sheet is kept in `import_row` (sheet, row, values) for tracing. Uploading the same file again is flagged.
- **Members.** Juniors come from Mem_Juniors, with the father and mother as guardian contacts when a name and valid phone are given; the member's number is the father's, else the mother's. Juniors sharing that number are siblings in one family named by surname. Seniors come from Member List. A name that appears twice in one list, a missing phone or a junior without a usable parent is held back as a row to fix in Excel.
- **Matching.** An app member with the same name and number is the same person. Anything less (same name, or a similar name on the same number) is a question for the owners. Names in Receipts and the fee sheets match a member only exactly (case, dots and spacing aside); otherwise the owners pick from suggestions or leave the row out.
- **Plans.** Consecutive Paid months become one monthly plan anchored on the first month's start date, with one paid period per month. Break, N/a and LEFT end a run; a blank month is unknown and only ends a run if a later month is filled in. LEFT also marks the member inactive. The package is the plain Junior or Senior package.
- **Amounts.** A month is billed at the package price when that month's receipts equal it. Otherwise the owners choose: bill what was paid (a special rate), bill the price (part payment), or leave it out. A Paid month with no receipt is billed as still owed or left out. A Paid flag never becomes a payment.
- **Money.** Each receipt becomes a payment on the member's payer (their family, if any), allocated oldest bill first; each Payments row becomes an `expense:other` expense paid by bank.
- **Idempotence.** Every record has a stable key (for example `receipt:2026-05-11:ASHA VERMA:50000:upi#1`). `import_link` maps each key to what it became, and payments and expenses use an id derived from the key, so applying again, or uploading a later copy, never makes anything twice. Later months added to the workbook extend the same plan. Owners' answers (`import_decision`) carry over between uploads.
- **Applying.** Records go in a few at a time. A question can be put off by pressing Enter; its rows are left out until the script is run again. A record that fails is listed with its reason and tried again on the next run.
- **Checking.** At the end the script compares each month's cash, UPI and expenses in the Ledger sheet with the app, and counts Paid months in Excel against those imported.

The real workbook never enters source control (`*.xlsx` is ignored). Tests use a synthetic workbook in the same layout (`src/lib/import/testing.ts`).

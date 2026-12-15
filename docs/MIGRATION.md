# Historical migration

Use a one-time import of Yoga Ledger 2026-27.xlsx. Preserve the original privately and fingerprint it. Stage source sheet, row, original values and import ID. Inventory every tab before mapping.

Map Fee_JNR and Fee_SNR to category and monthly coverage evidence. Map Receipts to payment date, fee month, session, payer, amount and method. Keep joining dates distinct from payment dates. Treat Break as a lapse. Blank status is unknown. Never create a second payment from a Paid flag.

Resolve names, spelling variants, family relationships and combined receipts with the owners. Do not merge on name alone. Quarantine uncertain matches, missing dates and conflicting amounts. Import supported expenses and capital separately if present. Never invent attendance or historical rates.

Dry-run in staging. Compare monthly totals by cash and UPI, annual totals, paid flags, opening balances and outstanding amounts. Reimport to prove idempotence. Record exceptions and owner decisions. Snapshot before cutover, run Excel in parallel and retain rollback instructions. No live data has been imported.

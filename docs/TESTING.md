# Tests

## Running them side by side

`bun x playwright test` builds the app once, then runs four journeys at a time. Each worker has its own server (ports 4181 up, built and served from a temporary folder, so `bun run dev` can stay open) and database (`hdyogfit_e2e_1` up). A journey may land on any worker, so it must not rely on what another one left behind. `E2E_WORKERS=1` runs them one at a time. Tests sign in by picking a person on the local sign-in page (`scripts/local-sign-in.ts`).

`bun x vitest run --project integration` runs six test files at a time, each worker on its own database (`hdyogfit_test_1` up). `TEST_WORKERS=1` runs one file at a time.

# Acceptance tests

Use Vitest for rules, PostgreSQL integration tests for constraints and Playwright for user journeys. Use synthetic fixtures.

- 31 January renews on the last February day and returns to 31 March. A skipped month creates no dues.
- Parent pays ₹50, child attends later, ₹20 remains. Undo child attendance after full payment creates ₹20 credit.
- Two devices submit the same attendance. Exactly one mark and one charge survive. Test offline reload, revoked access and a locked month.
- ₹1,200 against ₹500 and ₹1,000 leaves ₹300 due. A forced failure rolls back the receipt, allocations and journal together.
- A ₹3,000 cash deposit changes balances without affecting revenue. Reject unbalanced journals and locked edits.
- One sibling bill appears against both members but counts once in totals. Verify March/April boundaries.
- Reject unrelated family document requests. Test both languages on phone and tablet, Google onboarding, keyboard access and large text.
- Reconcile a repeated import and restore an encrypted backup in isolation. Verify attachment hashes and ledger totals.

- Verify both batches exclude Sundays by default. Check April receipt rollover and unique concurrent issuance.
- Reject instructor payment and renewal requests, including sync retries. Retain attendance pending owner review.
- Unpaired relatives receive individual rates until explicitly paired by an owner.

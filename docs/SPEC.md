# Heeradhan YogFit studio management PWA

## Problem Statement

Two owners and one instructor manage around 50 members across two batches. The owners must reconcile monthly fee sheets with receipts, remember family rates and distinguish missed months from unpaid fees. A parent may attend in the morning, pay immediately and qualify for a discount when their child attends that evening. A single paid flag cannot explain what the family owes. Staff also need a fast roster during class and families need access to their own records.

## Solution

Deliver one bilingual, mobile-first studio app. Staff capture attendance even offline. Owners control renewals and finances, with a daily studio dashboard and a spreadsheet-style financial view. Clients receive a read-only portal. Keep Excel in parallel until the historical import and live totals reconcile.

## User Stories

1. As an owner, I want to register a member without a login, so that everyone can attend.
2. As an owner, I want to link adults and children in one family, so that one payer can settle shared bills.
3. As a guardian, I want to access each authorised child, so that I can monitor siblings together.
4. As an owner, I want to grant a second guardian access, so that both parents can independently check attendance.
5. As an adult member, I want to control who can see my records through explicit grants, so that family grouping preserves my privacy.
6. As a client, I want to sign in with my registered Google address, so that I need no studio password.
7. As a user, I want to choose English or Hindi on onboarding and change it later, so that I can use my preferred language.
8. As a staff member, I want to install the app on a phone or tablet, so that I can open the roster quickly.
9. As an owner, I want to assign kid or adult status manually, so that birthdays never unexpectedly change fees.
10. As an owner, I want to edit package prices and negotiated rates, so that existing bills remain accurate.
11. As an owner, I want to choose combo partners explicitly, so that larger families receive the intended rate.
12. As an owner, I want to schedule a package change at renewal, so that current coverage remains intact.
13. As an owner, I want to restart a lapsed membership, so that time away generates no automatic dues.
14. As an owner, I want to review attendance after expiry, so that I can choose the correct billing treatment.
15. As an owner, I want to configure batch schedules, capacity and eligibility, so that the roster reflects actual classes.
16. As an owner, I want to cancel or reschedule sessions and add holidays, so that closures never count as absences.
17. As an instructor, I want to mark attendance in one tap or confirm a bulk mark, so that class starts on time.
18. As an instructor, I want to find a member visiting another batch, so that their attendance counts once.
19. As an instructor, I want to undo an incorrect mark today, so that the roster stays accurate.
20. As an instructor, I want to record attendance offline and see pending edits, so that poor connectivity does not interrupt class.
21. As an instructor, I want to see validity without financial details, so that I can refer expired memberships to the owners.
22. As an owner, I want to resolve competing attendance edits, so that a stale device cannot overwrite a correction.
23. As an owner, I want to correct historical attendance in an open period, so that daily charges follow actual attendance.
24. As an owner, I want to see birthdays, returning members and repeated absences, so that I can follow up personally.
25. As an owner, I want to choose my default dashboard, so that I see the studio or financial overview first.
26. As an owner, I want to send bilingual WhatsApp templates manually, so that I can review messages before sending.
27. As a client, I want to see announcements and reminders, so that I know about closures and renewals.
28. As a client, I want to review attendance by date, so that I can verify my visits.
29. As a client, I want to download bills, receipts and statements, so that I can reconcile family payments.
30. As a client, I want to scan the studio UPI QR, so that I can pay outside the app.
31. As an owner, I want to record cash and UPI portions separately, so that I can reconcile collections.
32. As an owner, I want to accept instalments and advance payments, so that families can pay when convenient.
33. As an owner, I want to allocate a payment across bills, so that one transfer can settle several months.
34. As an owner, I want to record a reasoned reversal or refund, so that the original record remains traceable.
35. As an owner, I want to record expenses with private attachments and recurring reminders, so that I can track operating costs.
36. As an owner, I want to record investments and withdrawals by owner, so that capital stays separate from income.
37. As an owner, I want to transfer cash to a bank account, so that deposits do not inflate collections.
38. As an owner, I want to lock months and log reopening reasons, so that closed accounts stay stable.
39. As an owner, I want to review an annual fee matrix, so that I can retain my Excel workflow.
40. As an owner, I want to filter and export registers, so that I can investigate discrepancies.
41. As an owner, I want to compare trends and pending dues, so that I can plan collections.
42. As an owner, I want to import and reconcile historical receipts, so that the studio can retire its workbook safely.
43. As an owner, I want to download and restore encrypted backups, so that records survive provider loss.

## Implementation Decisions

### Identity and daily operations

- Extend the existing SvelteKit scaffold. Replace password sign-in with Better Auth Google sign-in. Match one verified email to a staff-created invitation, or to an email saved on an adult or on a kid's guardian, on first use, then bind the provider identifier. Reject ambiguous or uninvited accounts. Enforce access server-side on every read, mutation and download.
- Separate accounts, members, families, payers and explicit guardian grants. Require name, contact, joining date, category, default batch and a guardian for kids. Kids have no phone or email of their own; each guardian has theirs. Allow birthday, photo, emergency contacts (for adults, kept like guardians) and restricted health notes. Suggest category review around 15–16. Keep sensitive notes off rosters and exports.
- Owners manage access, schedules, pairings, historical corrections and all financial decisions. Instructors register members and mark assigned sessions today, including eligible visitors. They cannot view balances, confirm renewals or record payments. Clients can only read authorised records.
- Schedule Monday–Saturday, 05:45–06:45 and 17:00–18:00 Asia/Kolkata. Version schedule edits. Start unmarked, close online to mark remaining scheduled members absent and suppress false absences across batches. Enforce one visit per member per studio date. Closures retain expiry unless an owner extends it.
- Offer owner dashboards for today's classes, birthdays over seven days, new and returning members, seven consecutive scheduled absences, renewals, collections by method, expenses, capital, operating cash surplus and trends. Use phone bottom navigation and tablet sidebar. Provide in-app notices and manual WhatsApp previews.

### Pricing and renewals

| Package          | Per class | Monthly |
| ---------------- | --------: | ------: |
| Adult            |       ₹50 |  ₹1,000 |
| Kid              |       ₹30 |    ₹800 |
| Kid siblings     |       ₹60 |  ₹1,400 |
| Couple           |       ₹80 |  ₹1,800 |
| Parent and child |       ₹70 |  ₹1,600 |

- Version rates, individual overrides and discounts. Prevent overlapping pairs. Recalculate an assigned daily pair across batches on the same date. Bill the individual rate until both attend, then post only the difference. Preserve receipts and credit overpayments. Flag daily members inactive after 30 days without attendance.
- Monthly pairs share one bill and validity regardless of attendance. Include the start date and exclude the next anniversary. Clamp short months while retaining the original anchor. Apply changes only at renewal, suggesting an individual plan if a sibling leaves.
- Expiry creates no debt. Retain the next visit for owner review. Allow renewal from expiry, restart today with a new anchor, one class or a documented waiver. Flag renewals within seven days.

### Money and reporting

- Use integer paise, balanced double-entry journals, immutable issued snapshots and reasoned reversals. In one transaction check locks, reserve an operation ID, serialize affected billing groups, post adjustments, allocations, document numbers and audit history. Retries return the prior outcome. Reject unbalanced entries and over-allocation.
- Debit receivables and credit fee income when billing. Record cash or bank against receivables when paid. Allocate oldest first unless overridden. Carry excess as advances. Support refunds, split tenders, opening balances, separate owner capital and drawings, transfers and categorised expenses with private attachments.
- Start receipts at HYF/2026-27/0001. Reset each April without reusing voided numbers. Keep separate bill numbering. Include static UPI QR on unpaid bills. GST remains off pending effective-dated configuration and accountant review. Require logged owner reopening before changing locked months.
- Provide April–March matrix with frozen names, kid/adult filters, bill drill-down and paid, partial, due, upcoming and inactive states. Count shared bills once. Export XLSX and PDF for collections, dues, expenses, cash, UPI, capital, operating results, packages, membership, attendance and statements. Filter by period, batch, category, package and method.

### Architecture and recovery

- Use strict TypeScript, Svelte 5, stock shadcn-svelte, Tailwind, Paraglide and Bun development tooling. Target Cloudflare Workers, Neon PostgreSQL through Drizzle and private R2 storage. Benchmark authentication, CPU, transactional rollback and export workloads against ₹0–500 monthly excluding domain. Use an interactive transaction connection for ledger operations alongside the scaffold's HTTP query client.
- Keep identity, scheduling, membership, billing and reporting in one application. Validate remote function inputs and permissions. Use endpoints for auth, sync, downloads and backups. Model effective subscription terms, participants, attendance, charge sources, payment allocations, journals, period locks and import provenance separately.
- Cache only today's authorised roster in IndexedDB via Dexie. Queue operation ID, member, session, date, base version and intended state. Revalidate on reconnect, acknowledge individually, merge identical marks and retain conflicts for review. Show pending count and last sync. Warn before clearing unsent data on logout. All financial posting occurs online.
- Stage every available ledger tab privately. Match junior and senior fee rows against receipts, distinguishing payment dates from coverage. Break means lapse. Blank means unknown. Never duplicate payments from paid flags or infer identity by name alone. Quarantine ambiguous rows, fingerprint imports and reconcile by month, method and outstanding balance.
- Schedule encrypted daily database dumps and weekly independent snapshots including attachments and checksums to a dedicated studio Google Drive account. Separate backup consent from client login. Hold recovery keys separately, alert on failure and rehearse isolated restores.

## Testing Decisions

Use synthetic records and assert observable results, permissions and persistent balances. Avoid coupling tests to component internals or SQL call order. Extend the existing Playwright preview-server smoke test and Vitest examples. The scaffold has no studio-specific regression suite.

1. Playwright covers invited and rejected logins, guardian isolation, owner and instructor permissions, bilingual phone and tablet journeys, offline reload and reconnect, expired-member review, receipt downloads and annual exports.
2. Vitest covers 31 January to 28 or 29 February and back to 31 March, skipped months, shared monthly validity, Sunday exclusions and April numbering rollover.
3. Exercise billing through its public operations against isolated real PostgreSQL. A parent pays ₹50 and the child's later visit leaves ₹20. After full settlement, undoing that visit creates ₹20 credit. Unpaired relatives pay individual prices.
4. Race two devices and retry a lost acknowledgement. Expect one visit and one charge. Reject instructor payment and renewal attempts, including sync replay. Force a posting failure and verify no partial receipt, allocation or journal remains.
5. Pay ₹1,200 against ₹500 and ₹1,000. Expect ₹300 outstanding. Verify a bank deposit leaves revenue unchanged, a shared bill counts once and locked edits fail.
6. Run the import twice without duplicating balances. Compare reports against approved totals and verify restored attachments, journal balance and statements.

## Out of Scope

Multi-tenancy, online payment processing, automated WhatsApp delivery, client self-registration or edits, offline finances, daily closing, automatic freezes, mid-term package changes, trial programmes, structured progress tracking, active GST calculation and bespoke visual design.

## Further Notes

Deliver in stages covering infrastructure, studio records, attendance, accounting, reports, portal and migration. Before replacing Excel, obtain owner sign-off on parallel totals and demonstrate rollback. Keep real member records and credentials outside the issue and source control.

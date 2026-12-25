# Financial operations

Use INR integer paise. Record service period, posting date and payment date independently. A bill establishes a charge, a receipt records payment and a statement reconciles both. Allocate oldest outstanding bills first with manual selection available. Split tender into cash and UPI legs. Support payments spanning family bills, instalments and advances.

## Proposed posting map

| Event                | Debit             | Credit            |
| -------------------- | ----------------- | ----------------- |
| Fee billed           | Receivables       | Fee income        |
| Payment against dues | Cash or bank      | Receivables       |
| Excess received      | Cash or bank      | Customer advances |
| Credit applied       | Customer advances | Receivables       |
| Expense paid         | Expense category  | Cash or bank      |
| Owner investment     | Cash or bank      | Owner capital     |
| Owner withdrawal     | Drawings          | Cash or bank      |
| Cash deposited       | Bank              | Cash              |
| Refund of credit     | Customer advances | Cash or bank      |

When payment comes before service, credit the reserved part to customer advances on receipt. Apply it to receivables on the bill's service date, moving forward to the first open day if locked. The allocation links the receipt to that application, so the bill shows as settled immediately. A dated `creditOf` includes the reservation until application. Without a date, `creditOf` includes future applications and returns only unused money. This keeps reserved money out of later refunds and other bills.

Reverse each application no earlier than both its posting and the cancellation. Check each day's closing advance after corrections, voids and refunds. A negative day rolls back the whole change.

Statements show payments before refunds, each refund on its own date and the amount kept after refunds. Cancelled receipts do not count.

Reverse original entries for errors and post replacements with reason, actor and timestamp. Move paid amounts released by a bill reduction into customer credit. Keep each journal balanced and linked to its source. Separate fee income from cash collected. Exclude capital, drawings and internal transfers from operating performance. Track individual owners and opening balances.

Maintain configurable expense categories, recurring reminders and private bill photos. No daily closing workflow. Owners may lock a calendar month. Reject backdated changes into locked periods until an owner explicitly reopens with a logged reason. Locking a month waits for anything still being saved in it, and whatever starts later is refused (`holdMonth` in `ledger.ts`). In a locked month no plan can start or end, and its timetable, holidays and class changes stay as they were: they decide absences and teachers' days.

Start receipt numbering at HYF/2026-27/0001. Reset the counter each April and never reuse voided numbers. Generate separate numbered bill and receipt PDFs from immutable snapshots. Include a static UPI QR on unpaid bills. Payment confirmation remains manual. Keep GST disabled and version future tax settings by effective date. Review tax treatment before enabling it.

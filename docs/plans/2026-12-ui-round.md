# UI round, December 2026

Requested 18 Dec 2026. Nothing here goes to production until every part is done, reviewed
and agreed. Work happens against a local copy of the live database (sign-in secrets left out).

## Decisions already made

- Notifications (bell with unread count, owners): fees due or overdue, renewals (a monthly
  plan ending soon, or a visit after it ended), attendance problems (marks the server could
  not save or that need review). Not other owners' actions: those go to the activity log.
- Activity log: owners only. Every change, who made it and when, in plain words.
- Settings: one grouped hub under More (see part 6). Finance keeps only money screens.
- Member filters: batch, junior/senior, gender, fees due. Inactive members are hidden by
  default (an "Inactive" chip turns them on).

## Parts

Each part is test-first where it has logic (Vitest for domain and services, Playwright for
flows). Codex works in its own git worktree per part, so two writers never touch one file.

### 1. Layout: shadcn sidebar, fixed header, back and scroll (Claude)

- Replace the hand-built desktop sidebar with shadcn-svelte `Sidebar` (collapsible to icons).
  Phones keep the bottom bar (shadcn has none; it stays a plain nav).
- `PageHeader` sticks to the top of the viewport (title, back, actions); only the content
  scrolls. The window keeps scrolling, so the browser's own scroll restoration still works.
- Back button returns to the page you came from: an in-app history stack (sessionStorage).
  If the previous page is in the app, it goes `history.back()`; otherwise it falls back to
  the page's parent (today's `back` href). Member → bill → Back lands on the member.
- Scroll memory: each list page remembers where you were, also when you come back through
  the bottom bar rather than Back (saved per URL in sessionStorage, restored after load).

Files: `src/routes/(app)/+layout.svelte`, `src/lib/components/app/PageHeader.svelte`,
`src/lib/components/app/nav.ts`, new `src/lib/navigation/*`, `src/lib/components/ui/sidebar`.

### 2. Attendance: no lag, no flicker (Codex, worktree `codex/attendance`)

Cause found: after the server answers, the mark leaves the device queue, so the screen falls
back to the roster it loaded earlier (old state: the tick disappears) until the roster is
fetched again (the tick comes back). Every answer also refetches the whole roster, and every
tap re-reads and re-writes the queue in localStorage several times.

- Apply each answer's status and version to the roster on screen straight away, then drop
  the mark. No unticking in between. Refetch the roster only when an answer says something
  unexpected (review, rejected) or on a slow timer, not after every tap.
- Send taps in small batches (a short pause after the last tap) instead of one request each.
- Keep the queue in memory and write it to localStorage once per change.
- Cheaper rendering: one map of latest queued mark per person, not a search per row.
- Server: check how long a mark takes (billing runs per mark) and make it cheaper if needed.

Files: `src/routes/(app)/attendance/[batchId]/+page.svelte`, `.../sync.svelte.ts`,
`src/lib/attendance/queue.ts` (+ spec), `src/lib/server/services/attendance.ts`.

### 3. Members: filters and gender (Codex, worktree `codex/members`)

- Filter chips above the list (shadcn `ToggleGroup`/`Badge` in a `Sheet` on phones):
  Active/Inactive (Active on), Morning/Evening, Junior/Senior, Female/Male/Other, Fees due.
  Filters live in the URL, so Back and sharing keep them.
- Member card shows gender next to junior/senior when it is known.
- Member edit form keeps (or gains) a gender choice.

Files: `src/routes/(app)/members/+page.svelte`, `members.remote.ts`,
`src/lib/server/services/members.ts` (`listMembers`), `MemberRow.svelte`.

### 4. Activity log (Claude)

- `audit_event` already records most changes. First check every command that changes data
  writes one; add the missing ones (test: each service mutation leaves an audit row).
- Owners' page "Activity" under More → Data: newest first, filters by person, kind and day,
  each row a plain sentence ("Purnima recorded ₹1,000 from Rekha Upreti").

### 5. Notifications (Claude)

- Worked out from current data each time (no copies that drift): bills due/overdue,
  renewals ending within 5 days or visited after expiry, open attendance reviews.
- A small `notification_seen` table keeps what each owner has opened or dismissed.
- Bell in the header with the unread count; a page listing them, each linking to the fix.

### 6. Settings hub (Claude)

More becomes grouped sections:

- Studio: studio details & UPI (moved from Finance), batches & timings, holidays &
  closures, packages & prices (moved from Finance)
- People: staff & access, notices to parents
- Money: expense reminders (moved from Finance)
- Data: activity log, backup
- Me: language, start page, sign out

Old links keep working (redirect to the new place).

### 7. shadcn sweep (Codex, after parts 1–3 merge)

Audit every hand-built control against shadcn-svelte and swap where a component exists
(radio cards, sections as cards, filter chips, empty states). Report anything kept and why.

### 8. Review and decide

- Codex astra (medium) reviews the whole round; Codex writes the fixes in a worktree.
- Full checks: `bun run check`, unit + integration, full Playwright, layout e2e at every width.
- Owners try it locally. Only then, with your go-ahead: back up the live database, migrate,
  deploy.

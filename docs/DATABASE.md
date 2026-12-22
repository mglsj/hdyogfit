# Logical data model

Each entity has a stable ID. Use foreign keys for relationships, dates for studio days, UTC timestamps for events and integer paise for money.

| Area       | Relations and constraints                                                                                                                                        |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity   | Better Auth users, sessions and provider accounts. Staff roles, invitations, member grants unique per user and member                                            |
| People     | Families, members, contacts (kids' guardians and adults' emergency contacts), protected notes and attachment references. Member records can exist without logins |
| Products   | Packages, effective price versions, subscription terms and term members. Prevent overlapping coverage and enforce package composition                            |
| Scheduling | Batches, recurring schedules, exceptions, sessions and roster entries. Unique present attendance per member and local date                                       |
| Charges    | Day-rate groups, daily calculations and adjustments. Unique source per group and day or subscription term                                                        |
| Billing    | Bills, lines, payments, tender legs, allocations, credits and receipts. Many payments per bill and many bills per payment                                        |
| Accounting | Accounts, journals, journal lines, expenses, recurring reminders, owners, period locks and document sequences                                                    |
| Operations | Audit events, sync operation IDs, announcements, preferences, import runs and source-row mappings                                                                |

Index member/date, batch/session, payer/open bill, posting date and renewal date. Make document numbers unique by type and financial year. Keep price, participant and identity snapshots on issue.

Within a transaction reserve the operation ID, check locks, lock affected billing groups in stable order, recompute deltas, persist allocations and balanced journals, record the audit event and commit. Return prior results on retry. Reject over-allocation or an unbalanced posting.

# Access and privacy

Admin registration only. Match a verified Google email to one invited account on first login, then bind the provider identifier. A verified email saved on an adult, or on a kid's guardian, also signs in without an invitation, as a client who sees the people it is saved for, for as long as it stays saved; cancelling an invitation or turning access off still keeps the person out. Being an adult's emergency contact never gives access to that adult. Reject ambiguous or unregistered logins. Support multiple guardians through explicit grants. Family grouping never grants automatic access to another adult.

| Operation                            | Owner           | Instructor                           | Client             |
| ------------------------------------ | --------------- | ------------------------------------ | ------------------ |
| Register member                      | Yes             | No                                   | No                 |
| View member records                  | Yes             | Assigned batches, part of the record | Own profile        |
| Read health notes                    | Yes             | Assigned batches                     | No                 |
| View roster and birthdays            | Yes             | Assigned batches                     | No                 |
| Mark attendance                      | Any open period | Today; earlier days view only        | No                 |
| Teachers' own attendance and pay     | Mark and record | Own, view                            | No                 |
| Attendance calendar                  | View and fix    | Assigned batches, view               | Own family, view   |
| Confirm renewal, record payment      | Yes             | No                                   | No                 |
| Discounts, refunds, corrections      | Yes             | No                                   | No                 |
| Financial reports, expenses, exports | Yes             | No                                   | Own documents only |
| Manage access, settings and locks    | Yes             | No                                   | No                 |
| Add, switch off or remove owners     | Superadmin      | No                                   | No                 |
| Backups and the activity log         | Superadmin      | No                                   | No                 |
| Make and switch off API keys         | Superadmin      | No                                   | No                 |

A superadmin is an owner with these extra powers. The mark is set and removed only from the studio's computer (`scripts/superadmin.ts`); the app can't give it, and can't switch off or remove a superadmin. The last one always stays.

Instructors work with their own batches only: they take today's attendance, see the roster (with membership validity, never balances), look back at earlier classes, and open the records of members whose usual batch is theirs. On a record they see the name, age, gender, batch, joining date, guardian and emergency contacts, attendance and health notes, but never the person's own mobile, email, address, exact birth date, family or fees, and they cannot add or change anyone. Owners mark a teacher's own attendance class by class (no mark means not marked, never absent), can plan leave ahead, and choose who takes the class instead. A teacher standing in can take that one class's attendance on that day, and look back at it, but gets no access to the batch's member records. Owners and record their pay as an expense for a month; a teacher sees only their own. Their home page also names the active members of their batches who have a birthday, are new or are back after a break. Only owners can assign combo partners. Enforce these permissions on the server. Restrict health notes to authorised staff and exclude them from routine exports. Check document and attachment scope independently. Log changes with actor and reason. Use separate authorisation for the studio Drive account.

When another family pays for a plan that includes a client's child, the client sees that bill, its total and what is still due, with their own child as the payer's name. The paying family's people, account, receipts and payments stay out of it.

The member edit form carries a fingerprint of the record it was opened with. If anything it saves has changed since, nothing is saved, so an old form can't give a removed guardian their access back.

## API keys

A superadmin can make keys that let Claude work for them at `/mcp` (More → API keys). Each key looks things up; making changes through the app's own rules, and changing the database directly, are chosen for each key and off unless picked. A key is shown once and stored only scrambled, can end by itself, and stops at once when it is switched off, removed, or its maker is no longer a superadmin. It is never a sign-in to the app.

Closed to every key: health notes, sign-ins, invitations and access, owners, other keys, and backups. Saved emails and a kid's linked guardians let people in, so a key can't add, change or remove those either. Through the app's rules it can still name a stand-in teacher for one class or change someone's usual batch, as an owner does. Everything a key changes is in the activity log under its maker's name and the key's; a key reading that log sees that another key was used, not its name.

Direct questions and changes use a separate database login that only reaches the tables listed in `src/lib/server/db/claude-login.ts`; Postgres itself refuses the rest. It can't write the columns that decide who sees whom (emails, guardian links, Kids or Adults, a batch's teacher or stand-in, a member's usual batch or family), or delete members, contacts, families or batches. Plans, bills and payments can be repaired there, and one moved to another payer then shows to whoever may see that payer. An answer stops at 500 rows and is refused above 500 KB. Set it up, or give it a new password, with `bun --env-file=.env.production scripts/claude-login.ts .env.production`, then deploy. Without it, keys simply don't offer SQL.

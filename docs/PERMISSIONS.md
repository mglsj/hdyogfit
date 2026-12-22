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

A superadmin is an owner with these extra powers. The mark is set and removed only from the studio's computer (`scripts/superadmin.ts`); the app can't give it, and can't switch off or remove a superadmin. The last one always stays.

Instructors work with their own batches only: they take today's attendance, see the roster (with membership validity, never balances), look back at earlier classes, and open the records of members whose usual batch is theirs. On a record they see the name, age, gender, batch, joining date, guardian and emergency contacts, attendance and health notes, but never the person's own mobile, email, address, exact birth date, family or fees, and they cannot add or change anyone. Owners mark a teacher's own attendance class by class (no mark means not marked, never absent), can plan leave ahead, and choose who takes the class instead. A teacher standing in can take that one class's attendance on that day, and look back at it, but gets no access to the batch's member records. Owners and record their pay as an expense for a month; a teacher sees only their own. Their home page also names the active members of their batches who have a birthday, are new or are back after a break. Only owners can assign combo partners. Enforce these permissions on the server. Restrict health notes to authorised staff and exclude them from routine exports. Check document and attachment scope independently. Log changes with actor and reason. Use separate authorisation for the studio Drive account.

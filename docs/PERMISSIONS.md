# Access and privacy

Admin registration only. Match a verified Google email to one invited account on first login, then bind the provider identifier. Reject ambiguous or unregistered logins. Support multiple guardians through explicit grants. Family grouping never grants automatic access to another adult.

| Operation                            | Owner           | Instructor       | Client             |
| ------------------------------------ | --------------- | ---------------- | ------------------ |
| Register member                      | Yes             | No               | No                 |
| View member records                  | Yes             | No               | Own profile        |
| View roster and birthdays            | Yes             | Assigned batches | No                 |
| Mark attendance                      | Any open period | Today            | No                 |
| Attendance calendar                  | View and fix    | No               | Own family, view   |
| Confirm renewal, record payment      | Yes             | No               | No                 |
| Discounts, refunds, corrections      | Yes             | No               | No                 |
| Financial reports, expenses, exports | Yes             | No               | Own documents only |
| Manage access, settings and locks    | Yes             | No               | No                 |

Instructors only take attendance: they see the roster of their batches (with membership validity, never balances) and cannot open or add member records. Only owners can assign combo partners. Enforce these permissions on the server. Restrict health notes to authorised staff and exclude them from routine exports. Check document and attachment scope independently. Log changes with actor and reason. Use separate authorisation for the studio Drive account.

# Offline attendance

## Opening the app without signal

The service worker keeps the attendance list and each class page opened on this phone, without member data. The page keeps the roster itself, for that account. Page copies belong to one version of the app (`pages-<version>`), because a page only works with the files it names. A page from a newer version goes to `pages-next`, so the old copy keeps working until the phone gets the new version, which takes over all copies when it installs.

Without signal, the home page opens attendance if it is kept. Any other page says there is no internet, with **Try again** and a link to attendance. Changing accounts removes every page copy.

A list left open past midnight moves to the new day and says so, a minute late in case the phone's clock is ahead. Ticks made before that keep their own date.

## Sending marks

Cache today's authorised roster and session versions while online. Show last sync time, offline status and pending count. Exclude finances, private notes and documents. Clear user-scoped data on logout with a warning for unsent edits.

Queue each mark or undo with a UUID, session, member, intended state, base version and studio date. Show pending marks separately from confirmed ones. Retry on reconnect or manual sync. Preserve queued events across reloads.

Send the queue owner's `userId` with `syncMarks` and with `closeClass({ sessionId, userId })`. If the signed-in account differs, both commands refuse with 409 before writing anything. Keep the queue for its owner. Older apps may omit `userId` or send just the session UUID to close a class.

Retry the same operation ID with its original base version. Display the returned `status`, `sessionId` and `version`, which describe the current record. For a waiting edit on the same person and day, use `followUp ?? version` as its base. On first delivery, `followUp` is the recorded version (0 if unmarked). On replay, only an applied mark advances the original base by one. All other recorded outcomes keep the original base so an undo cannot silently replace a later correction.

A refused mark says why, and nothing about what is recorded for that person. A retry gets the saved answer only when the same account sends the same mark and may still take that class.

Recheck identity, permission, original date, session status, version and period lock. Deduplicate by operation ID and enforce the daily attendance constraint. Merge identical marks. Route contradictory edits or late submissions to review. Never silently overwrite another device's changes.

Show the owner the current mark and batch alongside each review. Applying requires the version shown (`seenVersion`, or 0 if unmarked). A missing or stale version leaves the review open and refreshes the record for another decision. Dismissing needs no version.

Only the server posts charges. Keep attendance for expired memberships and queue the billing decision for an online owner. Instructor sync cannot renew or record payment. Finalise session closure online after reviewing unsynced edits. Acknowledge each result independently and retain failures for resolution.

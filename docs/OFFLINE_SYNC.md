# Offline attendance

Cache today's authorised roster and session versions while online. Show last sync time, offline status and pending count. Exclude finances, private notes and documents. Clear user-scoped data on logout with a warning for unsent edits.

Queue each mark or undo with a UUID, session, member, intended state, base version and studio date. Show pending marks separately from confirmed ones. Retry on reconnect or manual sync. Preserve queued events across reloads.

Recheck identity, permission, original date, session status, version and period lock. Deduplicate by operation ID and enforce the daily attendance constraint. Merge identical marks. Route contradictory edits or late submissions to review. Never silently overwrite another device's changes.

Only the server posts charges. Keep attendance for expired memberships and queue the billing decision for an online owner. Instructor sync cannot renew or record payment. Finalise session closure online after reviewing unsynced edits. Acknowledge each result independently and retain failures for resolution.

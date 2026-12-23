# Studio recovery

## Set up once

From the project root on a trusted computer, choose a new file in a protected folder outside the project.

```sh
bun scripts/backup-keys.ts /secure/offline/studio-private.jwk
```

Save the one line printed on screen as the app's BACKUP_PUBLIC_KEY value. Keep the private file offline with a second protected copy held separately. Never upload it to the app or store it beside the backups. Keep older keys for older files. A lost key cannot be replaced for an existing backup.

## Save a copy

Sign in as a superadmin. Open **More → Backup → Download backup**. Save the .hyfbak file somewhere safe, separate from the studio computer. The filename uses UTC. Keep several dated copies and record which key goes with them. Only use files from a trusted source. Anyone with the public key can create a file.

This is a manual snapshot of all studio and login tables. Treat it as sensitive, including sessions and health notes. There are no attachments yet. Automatic scheduling and Google Drive storage are pending deployment.

## Rehearse on a separate database

1. Create a new empty PostgreSQL database with restricted access. Keep it disconnected from the live app and outbound services. Copy its direct connection URL and double-check the host and database name.
2. Use the app release that made the backup. From its project root, set RESTORE_URL in your shell to the new URL. Never use the live URL. Run this on the trusted computer holding the key.

```sh
bun scripts/restore.ts ./copy.hyfbak --key /secure/offline/studio-private.jwk --into "$RESTORE_URL"
```

3. Check for PASS on checksums, each table count, balanced journals, payer dues and credit, and the final commit. On FAIL stop. The insert transaction rolls back, but migrations can remain. Start again with a fresh database after investigating.
4. Compare a known receipt, attendance mark and family balance in the isolated copy. Record the backup date and result. Remove the rehearsal database and any temporary copies securely when finished.

## Cut over and roll back

1. Stop writes and background jobs. Keep the old database intact and record its connection settings. Take a final backup if possible. Identify and reconcile any changes since the chosen snapshot.
2. Restore into a fresh database as above. Keep writes paused until all checks pass. Revoke restored sessions before opening access. Switch DATABASE_URL to the verified database, run `bun --env-file=.env.production scripts/claude-login.ts .env.production` so Claude's limited login points there too (until then API keys offer no SQL), redeploy and check owner sign-in, attendance and balances. Restoring switches every API key off, as one removed after the backup was made is back too. In More → API keys, switch on only the ones still wanted and remove the rest.
3. If checks fail, keep writes paused, switch back to the original URL, run the same script again, redeploy and verify the original records. If writes already resumed, preserve both databases and reconcile new receipts and attendance before switching back. Never overwrite either copy.
4. Resume writes and jobs only after the owner confirms the records.

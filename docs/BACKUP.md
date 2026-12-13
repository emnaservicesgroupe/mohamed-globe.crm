# Backup and recovery

## Make a backup

```bash
npm run backup
```

For the practice copy:

```bash
npm run backup -- --practice
```

This creates a new folder in `backups/` with the whole database, every uploaded file and a fingerprint of each one. It only reads, and it never removes older backups. The database update script also makes a backup by itself before it changes anything.

A backup contains passports and other private data and is **not encrypted**. Copy it to an encrypted disk, and keep one copy away from this computer.

Keep a copy of the file `.env` in a separate safe place. Its `APP_SECRET` opens the saved API keys and e-mail password. Without it you must enter those again.

## Restore a backup

```bash
npm run restore -- backups/NAME-OF-THE-FOLDER
```

The restore goes into a **new** database and a **new** folder, so your present data is not touched. It then compares every row count and every file fingerprint. If something differs, it stops and says so.

At the end it prints the two lines to change in `.env` to work with the restored copy. Keep the old lines: putting them back returns you to where you were.

## When to do it

- Every working day, and before every update.
- Once a month, restore one backup to be sure that it works.
- Backups are not scheduled automatically on this Mac.

# Putting it online later

Nothing here has been done. It needs the owner's approval first: the server, the domain, DNS and the import of real candidates. These steps were written from the code and have **not been rehearsed on a server**, so do staging first.

## You need

- A Linux server (VPS) with Node.js 22.12 or newer and PostgreSQL 18, the version used in the tests. Shared PHP hosting is not enough.
- A web server in front (nginx or Caddy) with HTTPS.
- Private disk space for passports, photos and videos, outside any public folder.
- Recommended: ClamAV for virus checks, and daily backups that leave the server.

## Staging, then production

Use two separate servers or two separate databases, file folders, secrets and addresses. Staging gets TEST data only.

1. Copy the code and run `npm ci`.
2. Create an empty database and its own database user.
3. Copy `.env.example` to `.env` and fill it in. Make a new `APP_SECRET` for each environment: `openssl rand -base64 48`. Set `APP_URL` to the `https://` address, which also switches on secure cookies. Give the file mode 600.
4. Run `npm run db:migrate`. If the database already has data, it makes a backup first.
5. Run `npm run db:seed` once. It creates the lists and the Super Admin, and writes `LOCAL_LOGINS.txt`. Sign in, change the password, switch on two-step sign-in, then delete that file.
6. Run `npm run build`, then run `npx next start -p 3200 -H 127.0.0.1` as a service (systemd) under its own user.
7. Send the domain to `127.0.0.1:3200` in the web server:
   - **Overwrite** `X-Real-IP` with the visitor's address. The sign-in limit relies on it.
   - Allow uploads as large as the biggest video you accept.
   - Never expose the database port or the file folder.
8. In the CRM, enter the company details, e-mail server and AI key.

Do not run `npm run db:demo` on a server. It creates invented people.

## Before real people use it

- [ ] All tests pass on the exact version that goes online.
- [ ] Every role signs in on staging and sees only its own work.
- [ ] A backup was restored on staging. The restore needs a database administrator, because it puts rows back without running the rules again.
- [ ] A test e-mail arrives, with SPF, DKIM and DMARC set for the domain.
- [ ] An employer link opens on a phone outside the office, and stops after it is cancelled.
- [ ] The privacy notice and consent text have been checked by a lawyer (passports and personal data).
- [ ] The old CRM is backed up and its data was imported into staging first.

## Update and go back

1. Run `npm run backup`.
2. Install the new version, then run `npm ci`, `npm run db:migrate`, `npm run build`, and restart.
3. If it fails, start the previous version again. If the database was changed, restore the backup (see [BACKUP.md](BACKUP.md)) and point `.env` to the restored copy.

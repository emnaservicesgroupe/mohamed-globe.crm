# Globe Bridge CRM

Recruitment and visa management for Globe Bridge Solutions SHPK. It runs on this Mac. Nothing is on the internet.

## Open it

There are two separate copies. They never share data.

| Copy | For | Double-click | Address | Logins |
|---|---|---|---|---|
| **Practice** | Trying everything, with invented people marked TEST | `Start PRACTICE copy.command` | http://localhost:3201 | `PRACTICE_LOGINS.txt` (one for each role) |
| **Your own** | Your real work, starts empty | `Start CRM.command` | http://localhost:3200 | `LOCAL_LOGINS.txt` (the Super Admin) |

The first start takes one or two minutes. Keep the window open while you work. Press Ctrl+C in it to stop.

Use one copy at a time. They share one database program, and closing the copy that was opened first also stops it for the other.

On another computer: install Node.js 22.12 or newer, then run `npm install` once in this folder.

## Roles

| Role | Can do |
|---|---|
| Super Admin | Everything. The only role that sets prices and changes staff and settings |
| Admin manager | Everything except prices, staff and settings |
| Accounting | Payments, confirmation, invoices, expenses, payroll, profit |
| Commercial | Candidates, partners, jobs, employer links, campaigns. No private documents and no purchase prices |
| HR | Candidates, private documents, jobs, payroll |
| Recruiter | Only the candidates assigned to them. Enters money received, which waits for confirmation |
| Reception | Adds candidates, opens their applications, enters money received |
| Agency, Employer, Candidate | Their own portal only |

The Super Admin can change the permissions of one person in **Staff**. The server checks every permission again, so hiding a button is never the only protection.

## Money rules

- One ledger. The candidate, application, invoice, dashboard and report all read the same amounts.
- EUR, ALL, TND, USD and CAD are never added together.
- An entered payment waits until it is confirmed. Until then it does not reduce the balance.
- A new price applies to new applications only.
- Without a price the screen says "Price not set – needs manager". It never shows zero or free.
- A confirmed payment or an issued invoice cannot be edited or deleted. Use a reversal, refund or credit note.

## Guides

- [Backup and recovery](docs/BACKUP.md)
- [AI assistant and MCP](docs/AI-AND-MCP.md)
- [Putting it online later](docs/DEPLOY.md)
- [Test results and limits](docs/REPORT.md)
- [Change log](CHANGELOG.md)

## For developers

Next.js, React, TypeScript, PostgreSQL, Drizzle. Screens, actions, the assistant and MCP all call the same functions in `src/server`.

| Command | What it does |
|---|---|
| `npm run local` | Own copy: database, migrations, lists, build, website |
| `npm run local:practice` | The same for the practice copy |
| `npm test` | Money, security, translation and backup tests, on a throwaway database |
| `npm run test:e2e` | Browser tests. The practice copy must be running, and Google Chrome installed |
| `npm run typecheck` | TypeScript check |
| `npm run db:generate` | New migration after a change in `src/db/schema.ts` |

Texts: the English sentence is the key in `src/i18n/dict.ts` (English, Arabic, French, Albanian). A missing translation fails `npm test`.

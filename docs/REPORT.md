# Results and limits

Checked on 13 December 2026 on this Mac, with the practice copy and invented TEST data. Nothing was deployed, and no real candidate data was used.

## Built

- Candidates: one permanent file with many applications, documents, photos, videos, notes and history
- Applications: a timeline of recruitment stages, with reasons for going back or stopping
- Three separate registers: employers, agencies, recruitment companies
- Jobs and matching, with the reasons and the gaps
- Employer links: private, with an end date, optional password or e-mail code, and the employer's decision on each candidate
- Finance: price list, payments with confirmation, invoices, credit notes, refunds, expenses, payroll, reports, PDF, Excel and CSV
- Advances (general or for one candidate) and installments, connected with the dashboard and three new reports
- E-mail and campaigns, including the New Year greeting in four languages
- AI assistant and MCP server with a limited tool list
- Portals for agencies, employers and candidates
- Seven staff roles, and English, Arabic (right to left), French and Albanian
- Backup and restore

## Tested and passed

| Check | Result |
|---|---|
| Program tests: money, security, AI and MCP, translations, backup | 73 of 73, on a clean database for each file, in four different orders |
| Browser tests | 28 of 28 |
| Pages opened without an error | Super Admin 524, Admin manager 512, Accounting 469, Commercial 178, HR 164, Recruiter 134, Reception 101, Agency 10, Employer 6, Candidate 1 |
| Your six acceptance tests (fee 1,800, advance 300, then 200 and 1,300) | All pass, in the program tests and in Chrome |
| Advances and installments: 14 cases with exact amounts | The ledger balances after the money cases |
| "Accounts of everyone", "Advances" and "Installments" compared with the database | Same totals |
| Pressing Save twice on a payment | One payment |
| Employer link on a phone, then stopped | Works, then refuses |
| Passport numbers searched in candidate pages and the export | Found only for the roles allowed to see them |
| Excel and CSV exports opened and compared with the database | Payments and expenses: same rows and totals. Candidates, invoices and jobs: same rows |
| PDFs looked at by eye | Invoice in Arabic, receipt in Arabic and Albanian, one report |
| Backup and restore of the practice copy | 2,226 rows and 59 files, all identical |
| Your own copy | Starts empty and asks for a new password first |
| MCP with a real client, over stdio and HTTP | Works. A recruiter is refused company finance |

## Not tested or not connected

- **AI provider**: needs your API key. It was tested with a stand-in, never with a real provider.
- **E-mail**: needs your mail server details. No real e-mail has been sent.
- **Virus check**: ClamAV is not installed, so files are marked "not scanned".
- **Server, domain, HTTPS**: nothing has been done. The guide has not been rehearsed.
- **Real candidates** from the old CRM: not imported.
- **Many people at the same time**: no load test was made.
- **Translations**: not checked by a native speaker. The Albanian finance words need your accountant's look.
- **Tax and legal content** of the invoices: must be checked by your accountant.

## Known limits

- The public application form for the website is not built.
- Passport expiry dates are never calculated. An older document asked for "+5 years", but the newest one forbids it, so the newest was followed.
- A late installment is shown in red, but no reminder is sent by itself.
- Two-step sign-in is available but not forced.
- Backups are started by hand and are not encrypted.
- Arabic PDFs have correct Arabic text, but the page layout stays left to right.
- `npm audit` lists 12 warnings (10 moderate, 2 high). They are in a developer tool and in the parts of the Excel library that read files. The CRM only writes Excel files. No compatible update exists today, so check again before going online.

## Needs your approval

1. Server, domain and DNS.
2. The AI key and e-mail account.
3. Import of real candidates, after a backup of the old CRM.
4. Uploading versions 0.2.0 and 0.3.0 to GitHub. Version 0.1.0 is already there.

# Change log

## 0.3.0 – 16 December 2026 (local only)

**Added**
- Add Candidate form: a "Candidate financial information" section. It opens the first application with its fee and records the money received now, all saved together or not at all. The fee comes from the price list; only the manager can write a different total and advance.
- A payment can be marked as the advance. It is only a label: the money is counted once.
- Candidate page: the "Money" tab is now "Financial history", with a summary (agreed, paid, of which advance, further payments, remaining, status), the type of each payment, its reference, note and who recorded it, and "+ Add new payment".
- Edit candidate: the financial summary is shown, but saving the form never changes money.
- Advance invoices: they ask for a part of the agreed amount; the full invoice can still follow. Together they can never be more than the agreed amount.
- Payments list: filters for method, employee, candidate and advances.
- Finance overview: "Of which advances" and links to the revenue reports.
- Company logos: an "Add the logo" button at the top of each employer, agency and recruitment company page. The logo shows next to the name on the candidate page (agency, recruitment company, employers) and in the candidate list.
- Ask the candidate: a personal upload link (24 hours, a new link stops the old one, only the documents asked for, files wait for review) sent by e-mail or prepared in WhatsApp, in the candidate's language, with an optional note. The history keeps the message without the link. Public page /u/…; database update 0004 adds the upload_requests table only.
- Procedure documents on the candidate page: employment contract, work permit, visa application (new), embassy appointment, visa, travel ticket (new); each one missing / waiting for review / accepted / refused with the reason, with Upload, Open, Accept and Refuse.
- Videos box with players for the introduction and work videos; every document name opens the file; document counts open the Documents tab; the Money box shows agreed, paid, of which advance, waiting and balance, and opens the Financial history.
- Candidate page rebuilt: header with photo (change it there), reference copy, Call / WhatsApp / E-mail / Print, progress and profile-completeness bars; numbered stage steps you click to move the application; required documents checklist with Upload; assignment box (source, agency, recruitment company, responsible, department) that saves on its own; next best action; details as boxes; profile completeness, document counts, latest activity, consent and privacy.
- Candidate list: change the stage straight from the table or the card (same rules as inside: a reason to go back, hold, reject or cancel; only for staff who may move applications). Cards rebuilt so the employer and the balance no longer overlap. Company logos bigger.
- Reports: Revenue by month, Revenue by year, Money received per employee, Profit by service. "Owed to us" shows Unpaid or Partially paid.

**Fixed**
- Staff without a money right (Commercial and HR managers) could open a candidate's money tab. Now they see no money.

**Database:** one update, `0003`. It only adds. A backup is made by itself first.

## 0.2.0 – 13 December 2026 (local only)

**Added**
- Advances from a candidate, employer, agency or recruitment company, and advances we pay to a recruitment company: general, or for one named candidate
- Giving back the unused part of an advance
- Installments with dates for every open amount, with late and coming parts
- Dashboard and finance overview: advances not used, installments late, installments in the next 30 days
- Reports with Excel, CSV and PDF: Accounts of everyone, Advances not used yet, Installments to collect and pay

**Fixed**
- An unused advance was in the cash but was not shown on the dashboard, the finance overview or the outstanding report.
- A company could not pay for a named candidate, and a recruitment company could not pay us.
- A refund always went to the candidate or company that owed the amount, even when somebody else had paid it.
- A company's receipt no longer shows what the candidate still owes.

**Database:** one update, `0002`. It only adds. A backup is made by itself first.

## 0.1.0 – 13 December 2026 (local only)

First complete version.

**Added**
- Database with a protected money ledger, all staff screens, the three portals, employer links, campaigns, assistant, MCP server
- English, Arabic, French and Albanian
- Practice copy with TEST data, backup and restore, program and browser tests, guides

**Fixed during testing**
- The edit form showed the full passport number to the Commercial role. It is now hidden there too, and saving keeps the stored number.
- Commercial and HR saw payment links that they could not open.
- Reception can now open the applications of the candidates it may see. No money is shown there.
- Some pages scrolled sideways on phones.
- PDFs: Arabic word order, the report title over the logo, and the Albanian word for receipt. New invoices show the country name, not its code.
- The database commands now read `.env`, which matters on a server.

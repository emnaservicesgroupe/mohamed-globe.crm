# Change log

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

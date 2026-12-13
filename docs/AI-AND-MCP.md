# AI assistant and MCP

Both use the same short list of tools. A tool works with the rights of the signed-in person, so the AI never sees or does more than that person. There is no SQL tool and no database password for the AI.

## Turn on the assistant

**Settings > AI and MCP**: choose the provider, enter your API key and the model. The key is encrypted and is never shown in full again. Until a key is saved, the assistant says that it is not connected.

Questions and the records needed to answer them go to the provider you choose. Check that this fits your privacy duties first. The tools never send passport numbers. Reading a passport or CV with AI is different: it sends that document to the provider.

With Anthropic, a request that the chosen model declines for safety reasons may be answered by another Claude model. This is switched on in `src/server/ai.ts` (`fallbacks: "default"`).

## Tools

| Kind | Tools |
|---|---|
| Read | `search_candidates` `get_candidate` `candidate_money` `list_stages` `search_companies` `list_jobs` `match_job` `recruitment_summary` `finance_summary` `who_owes_us` `my_tasks` `employer_answers` |
| Safe: adds a draft, task or note | `create_task` `add_note` `draft_candidate` |
| Needs your confirmation | `move_stage` `assign_candidate` `create_application` `share_with_employer` `record_payment` `send_email` |

A tool in the last group only prepares the action. Nothing happens until the person opens the CRM and presses **Confirm**. This is also true when the request comes through MCP.

These do not exist as tools: confirming payments, issuing invoices, sending campaigns, approving videos, changing prices, deleting, SQL.

Every call is written to the log with the person, tool and result.

## Connect an AI program through MCP

1. **My account** (click your name) **> Access keys for other AI programs**: create a key and choose its tools. It is shown once. You can stop it at any time.
2. Keep the key in the AI program's own settings, never in a chat or a shared file.

**Over HTTP** (the CRM must be running):

- Address: `http://localhost:3200/api/mcp`
- Header: `Authorization: Bearer YOUR_KEY`

**Over stdio** (a program on this Mac; the database must be running):

```json
{
  "mcpServers": {
    "globe-bridge": {
      "command": "npm",
      "args": ["run", "mcp", "--silent", "--prefix", "/Users/mohamed/mohaned albania crm"],
      "env": { "GB_TOKEN": "YOUR_KEY" }
    }
  }
}
```

A missing, expired or revoked key gets no access. Each person may make 600 calls in 10 minutes.

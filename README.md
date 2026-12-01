# ApplySpace

ApplySpace is a private job application workspace. Each record connects a role and its original posting to a résumé version, a submitted packet, interview rounds and preparation notes. Accounts start empty.

[Hosted application](https://applyspace-demo.sunsetz.chatgpt.site) · [Team repository](https://github.com/eileenyhz/applyspace) · [Continuity design in Figma](https://www.figma.com/design/voc9ZipphFTPIiZNM5AyG3/Team8_IDSN523_Final-Project?node-id=119-3208)

## Run locally

Use Node.js 22.16 or newer.

```sh
git clone https://github.com/eileenyhz/applyspace.git
cd applyspace
npm ci
npm test
npm run build
npm start
```

Open the URL printed by the server. Choose **Open local account**, enter a username and password, and select **Create account**. Sign back into that account to retrieve its records. Rebuild and restart after making changes. The default local URL is `http://127.0.0.1:4173/`.

The local server binds to loopback. It stores account verifiers, hashed sessions and application data in SQLite, and uploaded PDFs in a private directory. Both survive a server restart. Set `APPLYSPACE_DATA_DIR` to choose the storage directory and `PORT` to change the port. The default `.applyspace-data/` is ignored by Git.

## Use the workspace

1. Capture the original job posting. Review the company, role and work arrangement against the saved text.
2. Upload a PDF, enter résumé text, or supply both. Give each version its own name. Compare versions and choose one for the role.
3. After applying with the employer, confirm the submitted date and lock the packet. Quick Recall opens its original documents and note. Later edits stay in the working draft.
4. Use the stage filters, company or role search, sort options and pagination to manage your applications. Record multiple interview rounds, an awaiting-decision stage and the final outcome.
5. Paste an invitation into the interview inbox and match it to a submitted role. Schedule preparation, verify a source excerpt and edit the talking points. Export events as an iCalendar file to import into a calendar app.

## Server and hosting

The browser calls same-origin JSON and file endpoints. The hosted Worker uses the site's verified ChatGPT identity, Cloudflare D1 for relational data, and a private R2 bucket for PDFs. The server derives record ownership from the authenticated identity on every request. Record creation, immutable submissions and optimistic revisions are enforced in the API.

| Path | Responsibility |
| --- | --- |
| `src/` | Workspace, application file, résumé library, calendar and interview brief |
| `server/` | Authenticated HTTP API, file handling and domain rules |
| `db/schema.mjs`, `drizzle/` | Data schema and versioned migrations |
| `scripts/` | Build, local account handling and SQLite/file adapters |
| `tests/` | Integration tests against a real temporary SQLite database |
| `docs/api.md` | API and integration contract |
| `docs/user-test-plan.md` | Three-participant testing guide |

The production deployment uses the existing Sites project and its sharing settings. Its environment binds `DB` and `BUCKET`. The build emits `dist/server/index.js`. Sites applies the packaged migrations before serving the Worker. The local account routes are excluded from the hosted build. Only deploy the hosted entry point behind the Sites gateway that verifies identity headers.

A GitHub push updates source control. Publishing a new hosted version additionally requires a Sites deployment of the built artifact. Keep uploaded files, account databases, environment files and provider secrets outside Git. CI runs the tests and build on pushes and pull requests. The font licenses are included in `assets/fonts/`.

## Optional model drafting

The core workspace, source citations and manual preparation run without a model key. The optional server-side generation endpoint uses a hosted secret named `OPENAI_API_KEY` and optionally `OPENAI_MODEL`. The UI offers AI drafting only when configured. An explicit action sends the selected packet’s saved text for inference. Users can inspect exact source excerpts, edit a suggestion, add it to their brief or dismiss it.

The inbox accepts user-entered invitations. Calendar export produces a downloadable `.ics` file. The API contract documents these integration points for future provider connections.

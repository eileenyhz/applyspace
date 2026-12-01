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

## Access

Use the account button to return to a persistent personal workspace, or choose **Continue as a guest** for an individual testing session. Guest access lasts up to seven days in that browser. Exiting removes the guest workspace. ApplySpace uses the hosted ChatGPT sign-in flow and local accounts when running on loopback. The site's sharing settings determine who can reach the sign-in page.

## Use the workspace

1. Paste a public job link in Capture opportunity to import its description and available fields. Supported boards include Greenhouse, Lever, Ashby, SmartRecruiters and compatible Workday listings. Selected employer pages can supply structured job data. Review the employer, title, location and work arrangement before saving. If a listing is unavailable or unsupported, keep the source link and paste its text.
2. For an application you already sent, record the employer, role, date and stage. You can add the missing posting and confirm the actual résumé later. A repeated source link lets you open the earlier application or record a separate submission.
3. Attach a résumé or a supporting document to the role. Preview PDFs and compare résumé versions from across the library. Review the document text before using it as evidence in the interview brief.
4. After applying, lock the version you sent and your reason for choosing it. Quick Recall retrieves that snapshot. Search and filter the workspace to find a role or the next interview on desktop or mobile.
5. Match an invitation to a role as soon as it arrives and schedule it when the time is known. Rescheduling preserves the invitation and interview round. On recording an outcome, review upcoming interviews and practice sessions. Export events as an iCalendar file.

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
| `docs/design-foundations.md` | Coverage of the Final, FP1 and Continuity designs, including features still open |
| `docs/user-test-plan.md` | Three-participant testing guide |

The production deployment uses the existing Sites project and its sharing settings. Its environment binds `DB` and `BUCKET`. The build emits `dist/server/index.js`. Sites applies the packaged migrations before serving the Worker. The local account routes are excluded from the hosted build. Only deploy the hosted entry point behind the Sites gateway that verifies identity headers.

A GitHub push updates source control. Publishing a new hosted version additionally requires a Sites deployment of the built artifact. Keep uploaded files, account databases, environment files and provider secrets outside Git. CI runs the tests and build on pushes and pull requests. The font licenses are included in `assets/fonts/`.

## Optional model drafting

The core workspace, source citations and manual preparation run without a model key. The optional server-side generation endpoint uses a hosted secret named `OPENAI_API_KEY` and optionally `OPENAI_MODEL`. The UI offers AI drafting only when configured. An explicit action sends the selected packet’s saved text for inference. Users can inspect exact source excerpts, edit a suggestion, add it to their brief or dismiss it.

The inbox accepts user-entered invitations. Calendar export produces a downloadable `.ics` file. The API contract documents these integration points for future provider connections.

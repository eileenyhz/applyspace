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

Open the URL printed by the server (by default `http://127.0.0.1:4173/`). Choose **Create account** and enter a username and password. If you used the older local login, choose **Open local account** to return to your existing records. Rebuild and restart after making code changes.

The local server binds to loopback. It stores account verifiers, hashed sessions and application data in SQLite, and uploaded PDFs and Word documents in a private directory. Both survive a server restart. Set `APPLYSPACE_DATA_DIR` to choose the storage directory and `PORT` to change the port. The default `.applyspace-data/` is ignored by Git.

## Access

Open the [ApplySpace account page](https://applyspace-demo.sunsetz.chatgpt.site/#account) to create an account or sign in. Use the same sign-in method each time to retrieve your applications and résumés. A username and password work on both the hosted and local versions. Each installation stores its own accounts and records. The Google button appears when the team has configured its web client.

If you previously used ChatGPT sign-in, return to that hosted workspace through the ChatGPT option or the existing signed-in workspace link. **Continue as a guest** opens a separate workspace in the current browser for up to seven days. Exiting the guest session removes its records. Signing into a personal account opens that account’s workspace.

Site sharing controls who can reach the account page. For a restricted deployment, the owner must grant each remote tester site access before sending the link. On a public deployment, each visitor can reach registration and each signed-in user sees their own records.

### Enable Google sign-in

1. In the team’s Google Cloud project, set up Google Auth Platform branding and choose an audience. Choose **External** if participants use Google accounts outside your organization. Google’s basic sign-in flow qualifies for the testing exception and can be used without individual entries in Google's test-user list. [Google audience settings](https://support.google.com/cloud/answer/15549945)
2. Under **Clients**, create a **Web application** client. Add `https://applyspace-demo.sunsetz.chatgpt.site` to **Authorized JavaScript origins**. For local testing, add both `http://localhost` and `http://localhost:4173`, then open ApplySpace using the latter address. The button sends its ID token through a JavaScript callback, so leave **Authorized redirect URIs** empty for this integration. [Google setup guide](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)
3. In the site's environment settings, set `GOOGLE_CLIENT_ID` to the public web client ID ending in `.apps.googleusercontent.com` and deploy with that environment. For a local run, set the same variable before `npm start`. ApplySpace needs only the client ID. Open the account page, sign in with Google, sign out and sign back in with the same Google account to verify access to the same workspace.

## Use the workspace

1. In **Applications**, choose **Save a job for later** to import a public job link and review its details. Supported boards include Greenhouse, Lever, Ashby, SmartRecruiters and compatible Workday listings. Selected employer pages can supply structured job data. Review the employer, title, location and work arrangement before saving. If a listing is unavailable or unsupported, keep the source link and paste its text.
2. Choose **Log a submitted application** to record the employer, role, date and stage of an application you already sent. You can add the missing posting and confirm the actual résumé later. Select the stage in its list row to update it. A repeated source link lets you open the earlier application or record a separate submission.
3. Upload a résumé through the résumé picker and add cover letters or work samples through the separate supporting-documents picker. Each section accepts PDF and DOCX files. Compare résumé versions, including Word text previews, and confirm the version you sent. Adding another version to the library preserves the selection.
4. After applying with the employer, choose **Confirm résumé sent** to save the version you used and your reason for choosing it. Later uploads keep the submitted version on file. Quick Recall displays the current company and role alongside the original submitted materials. Search and filter the workspace to find a role or the next interview on desktop or mobile.
5. Match an invitation to a role as soon as it arrives and schedule it when the time is known. Rescheduling preserves the invitation and interview round. Prep can go after the last booked round. When an interview overlaps another calendar entry, review the conflict and choose whether to keep both. On recording an outcome, review upcoming interviews and practice sessions. Export events as an iCalendar file.
6. Open the interview prep pack from a matched invitation or submitted role. Copy the one-sentence prompt and download the combined PDF for your preferred AI assistant. By default the pack contains the saved role details, the confirmed résumé if available, and the supporting files attached to this role. DOCX attachments contribute their body text to the PDF. Review the filenames, deselect any you want to leave out, or opt in to the invitation message before downloading. Supporting materials are labeled as on file; the confirmed résumé retains its submission history.

## Server and hosting

The browser calls same-origin JSON and file endpoints. The hosted Worker resolves the active ApplySpace session, a verified Sites identity or a guest session and derives record ownership on every request. Cloudflare D1 stores accounts and application records. A private R2 bucket holds uploaded PDFs and DOCX files. Record creation, immutable submissions and optimistic revisions are enforced in the API.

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

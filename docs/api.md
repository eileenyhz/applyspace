# ApplySpace API

All routes share the application’s origin. An ApplySpace account session uses an HTTP-only cookie. Without that session, the server checks the verified Sites identity (or the existing local login on loopback), followed by a guest session. Site access rules apply before the hosted API receives the request. Send `X-ApplySpace-Request: 1` on all mutations, including registration and login. JSON bodies require `Content-Type: application/json`. File uploads use multipart form data. The server assigns ownership from the active session or verified identity.

| Method and path | Request / result |
| --- | --- |
| `GET /api/session` | Safe when signed out. Returns `signedIn`, `workspaceKey`, `profile`, `accountProvider` (password, google, chatgpt, local, guest or null), `googleAvailable`, guest and AI availability, and platform account URLs. |
| `POST /api/auth/register` | Send `username`, `password` and optionally `displayName`. Creates an ApplySpace account and starts a session in this browser. |
| `POST /api/auth/login` | Send `username` and `password` to start an ApplySpace session for an existing account. |
| `POST /api/auth/logout` | Revokes this browser’s ApplySpace session and clears its cookie. Existing native and guest sessions have separate sign-out controls. |
| `POST /api/auth/google/challenge` | When Google is configured, returns `clientId` and a one-time `nonce` for Google Identity Services. Keep the challenge cookie in the same browser. |
| `POST /api/auth/google` | Send the Google button callback's `credential` (ID token). The server validates it against the challenge and starts a session for the Google subject. A first sign-in creates that subject’s workspace. |
| `POST /api/guest`, `DELETE /api/guest` | Start an isolated guest workspace in this browser or exit it and remove guest records. Guest access does not enable model drafting. |
| `GET /api/applications` | `q`, `stage`, `sort=updated/company/applied/next`, `locked=1`, `submitted=1`, `active=1`, `due=1`, `page`, `limit`. Returns rows, stage counts, total and page information. |
| `POST /api/import-job` | Submit `{url}` for a single supported public listing. Returns `source, company, role, location, workMode, posting` for editable review. A true `companyInferred` flags an employer name suggested from the board identifier. A separate application save confirms the capture. |
| `GET /api/capture-matches?source=…` | Find the visitor’s existing applications for the same posting URL. |
| `POST /api/applications` | `company, role, posting, source, location, workMode`. For an edited import, `originalPosting` keeps the original source text alongside the reviewed job description. An optional UUID v4 `requestId` makes a retried capture idempotent. Use `alreadyApplied: true` with the recorded `applied` date to log a previously submitted role with incomplete materials. A duplicate source returns existing matches unless the user explicitly chooses a separate application. |
| `POST /api/applications/:id/posting` | Add missing posting text to a previously logged role. |
| `GET /api/applications/:id` | Full application, locked packet, role files, interview and prep events, and talking points. |
| `PATCH /api/applications/:id` | Send `revision, company, role, location, workMode, source, posting` to correct a record. Saved submission materials retain their original content. |
| `GET /api/applications/:id/interview-pack` | Uses the current company and role for the prompt, filename and title. Changed names at submission appear separately in the evidence. Returns the prompt, evidence, `resumeFile` for the confirmed résumé and `supportingFiles` for this role. Optional `invitationId` selects a linked invitation; `includeInvitation=1` includes its saved message. The browser retrieves selected originals from the authenticated file endpoint and builds a single PDF. |
| `POST /api/applications/:id/files` | Multipart PDF or DOCX `file` (up to 8 MiB), `kind=resume` or `kind=support`, and optional `label`. To select a résumé for an unlocked draft, include `selectDraft=1` and its current `revision`. Uploading the same file again with the same kind returns the existing version. |
| `DELETE /api/applications/:id/files/:resumeId` | Unlinks the file from this role. The library version and any locked submission keep their originals. |
| `POST /api/applications/:id/draft` | `revision, resumeId, note`. Selects an owned résumé and saves the working note. |
| `POST /api/applications/:id/lock` | `revision, confirm: true, applied: YYYY-MM-DD`. Takes the snapshot server-side and marks the role submitted. |
| `POST /api/applications/:id/stage` | `revision, stage, outcome`. Stages after draft are submitted, screening, interviewing, decision and result. A result needs offer, rejected or withdrawn. When future events remain, submit `eventPolicy` of `keep`, `cancel` or `custom`. For `custom`, `keepEventIds` is the selected subset. |
| `DELETE /api/applications/:id` | `revision, code`. Removes the confirmed record and associated events, linked invitations and notes. The résumé library remains. |
| `GET /api/resumes` | Page of saved version records. Supports `q, page, limit, kind`. The default list contains résumé candidates. |
| `GET /api/resumes/:id` | One owned version with its saved text and file metadata. |
| `POST /api/resumes` | Multipart `label, content, file`. Include résumé text, a PDF or DOCX of up to 8 MiB, or a file and text together. |
| `PATCH /api/resumes/:id` | Rename a version using `label` and `previousLabel`. |
| `GET /api/resumes/:id/file` | Authenticated original file download with the original filename. The object storage key stays server-side. |
| `GET /api/resumes/:id/file?preview=1` | Returns a PDF inline or a DOCX as a download. |
| `GET /api/resumes/:id/preview-text` | Reads DOCX text for an owned résumé or supporting file. Viewing it leaves verified text and submitted materials unchanged. |
| `POST /api/resumes/:id/extract` | Returns text from the uploaded résumé file for verification. |
| `PATCH /api/resumes/:id/transcript` | Confirm reviewed document text with `content` and `confirmed: true`. |
| `PATCH /api/resumes/:id/kind` | Set an eligible document to résumé (`resume`) or supporting material (`support`). |
| `DELETE /api/resumes/:id` | Removes a version and its file when no draft, locked packet or role file references it. |
| `GET /api/invitations`, `POST /api/invitations` | List messages or capture `sender, subject, body`. Pending messages can be matched to a submitted role. |
| `PATCH /api/invitations/:id` | `applicationId` links an invitation to a submitted application without creating an event. |
| `DELETE /api/invitations/:id` | Removes a saved message. Its previously scheduled event remains on the calendar. |
| `POST /api/applications/:id/events` | `kind, title, starts, minutes, contact, note, finalRound, inviteId`. `starts` is epoch milliseconds. Future prep can be scheduled independently of interview rounds. When an interview overlaps scheduled entries, a 409 names them. Send the returned `overlapIds` on retry after the user confirms. A linked invitation and new event are saved in the same transaction. |
| `PATCH /api/events/:id` | Use `status` to complete an ended event, cancel a scheduled one, or undo completion with `scheduled`. Completing the last scheduled final interview can advance the application to awaiting decision. Move a scheduled event using `starts, minutes, previousStarts, previousEnds` so that the round and linked invitation keep their IDs. |
| `DELETE /api/events/:id` | Delete the event using its last seen `status, starts, ends`. A linked invitation stays available for scheduling. |
| `GET /api/events?from=…&to=…` | Calendar window in epoch milliseconds, up to 100 days. |
| `GET /api/calendar.ics` | Downloadable calendar of upcoming and recent events in UTC. Use with calendar clients that support iCalendar import. |
| `POST /api/applications/:id/points` | `text, source, quote`. Sources are personal, resume, posting or note. A cited quote must exactly match the immutable source. |
| `PATCH /api/points/:id` | `revision, text, status`. Status is draft, added or dismissed. Source attribution is retained. |
| `POST /api/applications/:id/generate` | `consent: true`. Optional OpenAI-backed drafting. It requires the site secret and a locked record. The server checks quotes before saving. |

Clients can send the current session’s `workspaceKey` in the optional `X-ApplySpace-Workspace` header on workspace data requests. If another tab signs in to a different account, the server rejects a stale tab’s request with HTTP 409 and `code: "workspace_changed"`. Fetch the current session and reload that workspace before submitting further changes.

A 401 response asks the visitor to sign in. Inaccessible records return 404. A 409 response signals a stale revision, locked packet, time conflict or another domain conflict. Keep form input visible and reload the current record before retrying a stale edit. A 503 from generation means the provider is not configured. Data endpoints return private, noncached responses.

Résumé upload, invitation capture and calendar export work directly with the server. A user-initiated import reads a single supported public listing. Captured roles keep the source URL alongside the reviewed fields and description. The site does not request access to an email inbox, send applications to employers, or write to external calendars.

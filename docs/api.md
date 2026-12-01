# ApplySpace API

All routes share the application’s origin. Hosted requests use the identity verified by Sites. Local requests use an HTTP-only account session. API consumers operating within an authenticated browser session must send `X-ApplySpace-Request: 1` on mutations. JSON bodies require `Content-Type: application/json`. File uploads use multipart form data. The server assigns ownership. Never send a user ID as an authorization mechanism.

| Method and path | Request / result |
| --- | --- |
| `GET /api/session` | Sign-in state, display profile, account URLs and AI availability. Safe when signed out. |
| `GET /api/applications` | `q`, `stage`, `sort=updated/company/applied/next`, `locked=1`, `due=1`, `page`, `limit`. Returns rows, stage counts, total and page information. |
| `POST /api/import-job` | Submit `{url}` for a single supported public listing. Returns `source, company, role, location, workMode, posting` for editable review. A true `companyInferred` flags an employer name suggested from the board identifier. A separate application save confirms the capture. |
| `POST /api/applications` | `company, role, posting, source, location, workMode`. For an edited import, `originalPosting` keeps the original source text alongside the reviewed job description. An optional UUID v4 `requestId` makes a retried capture idempotent. Creates a draft and a unique application code. |
| `GET /api/applications/:id` | Full application, locked packet, role files, interview and prep events, and talking points. |
| `POST /api/applications/:id/files` | Multipart PDF `file` (up to 8 MiB) and optional `label`. To also select it for an unlocked draft, include `selectDraft=1` and its current `revision`. Repeating the same bytes for that role returns the existing version. |
| `DELETE /api/applications/:id/files/:resumeId` | Unlinks the file from this role. The library version and any locked submission keep their originals. |
| `POST /api/applications/:id/draft` | `revision, resumeId, note`. Selects an owned résumé and saves the working note. |
| `POST /api/applications/:id/lock` | `revision, confirm: true, applied: YYYY-MM-DD`. Takes the snapshot server-side and marks the role submitted. |
| `POST /api/applications/:id/stage` | `revision, stage, outcome`. Stages after draft are submitted, screening, interviewing, decision and result. A result needs offer, rejected or withdrawn. |
| `DELETE /api/applications/:id` | `revision, code`. Removes the confirmed record and associated events, linked invitations and notes. The résumé library remains. |
| `GET /api/resumes` | Page of immutable version records. Supports `q, page, limit`. |
| `GET /api/resumes/:id` | One owned version with its saved text and file metadata. |
| `POST /api/resumes` | Multipart `label, content, file`. Include résumé text, a PDF of up to 8 MiB, or both. |
| `GET /api/resumes/:id/file` | Authenticated PDF download with the original filename. The object storage key stays server-side. |
| `DELETE /api/resumes/:id` | Removes a version and its file when no draft, locked packet or role file references it. |
| `GET /api/invitations`, `POST /api/invitations` | List messages or capture `sender, subject, body`. Pending messages can be matched to a submitted role. |
| `DELETE /api/invitations/:id` | Removes a saved message. Its previously scheduled event remains on the calendar. |
| `POST /api/applications/:id/events` | `kind, title, starts, minutes, contact, note, finalRound, inviteId`. Times are epoch milliseconds. `kind` is interview or prep. A linked invitation and new event are saved in the same transaction. |
| `PATCH /api/events/:id` | `status` is completed or cancelled. Completing the last scheduled final interview can advance the application to awaiting decision. |
| `GET /api/events?from=…&to=…` | Calendar window in epoch milliseconds, up to 100 days. |
| `GET /api/calendar.ics` | Downloadable calendar of upcoming and recent events in UTC. Use with calendar clients that support iCalendar import. |
| `POST /api/applications/:id/points` | `text, source, quote`. Sources are personal, resume, posting or note. A cited quote must exactly match the immutable source. |
| `PATCH /api/points/:id` | `revision, text, status`. Status is draft, added or dismissed. Source attribution is retained. |
| `POST /api/applications/:id/generate` | `consent: true`. Optional OpenAI-backed drafting. It requires the site secret and a locked record. The server checks quotes before saving. |

A 401 response asks the visitor to sign in. Inaccessible records return 404. A 409 response signals a stale revision, locked packet, time conflict or another domain conflict. Keep form input visible and reload the current record before retrying a stale edit. A 503 from generation means the provider is not configured. Data endpoints return private, noncached responses.

Résumé upload, invitation capture and calendar export work directly with the server. A user-initiated import reads a single supported public listing. Captured roles keep the source URL alongside the reviewed fields and description. The site does not request access to an email inbox, send applications to employers, or write to external calendars.

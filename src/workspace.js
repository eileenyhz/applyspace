import {
  e,
  icon,
  heading,
  stages,
  outcomes,
  link,
  button,
  submit,
  badge,
  options,
  empty,
  formatDay,
  formatTime,
  idAttr,
  paper,
  versionTools,
  versionUsage,
  versionSavedAt,
  addToResumeLibraryLabel,
  intakeLabels,
} from "./ui.js";

import { inboxInvitationActions, eventEditButton } from "./interview.js";

export function shell(content, view, session) {
  const nav = [
    ["applications", "Applications", "workspace"],
    ["recall", "Quick Recall", "recall"],
    ["resumes", "Résumé library", "resumes"],
    ["inbox", "Interview inbox", "inbox"],
    ["calendar", "Prep calendar", "calendar"],
  ];
  const active = ["record", "brief"].includes(view)
    ? "recall"
    : nav.some((n) => n[0] === view)
      ? view
      : "applications";
  const profile = session.profile,
    initials = profile.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase();
  const accountAction = (mobile = false) => {
    const style = mobile ? "mobile-account quiet" : "quiet";
    const switchAccount = `<a href="#account" class="${style}">Switch account</a>`;
    const leave = session.guest
      ? `<button type="button" class="guest-exit ${style}" data-act="guest-leave">Exit guest</button>`
      : ["google", "password"].includes(session.accountProvider)
      ? `<button type="button" class="${style}" data-act="account-logout">Sign out</button>`
      : `<a href="${e(session.signOut)}" target="_top" class="${style}">Sign out</a>`;
    return switchAccount + leave;
  };
  return `<div class="layout"><aside class="rail"><a class="brand" href="#applications">ApplySpace</a><nav aria-label="Main navigation"><span class="eyebrow">My workspace</span>${nav.map(([route, label, g]) => `<a href="#${route}" class="nav-item ${route === active ? "active" : ""}" ${route === active ? 'aria-current="page"' : ""}>${icon(g)}${label}</a>`).join("")}</nav><div class="rail-bottom"><div class="avatar">${e(initials)}</div><div class="profile-name">${e(profile.name)}</div>${accountAction()}<div class="project-links"><a href="https://www.figma.com/design/voc9ZipphFTPIiZNM5AyG3/Team8_IDSN523_Final-Project?node-id=119-3208" target="_blank" rel="noreferrer">Design</a><a href="https://github.com/eileenyhz/applyspace" target="_blank" rel="noreferrer">GitHub</a></div></div></aside>
    <main id="main" tabindex="-1"><div class="top"><span class="eyebrow ${session.guest ? "guest-badge" : ""}">${session.guest ? "Guest workspace" : "Personal workspace"}</span><div>${accountAction(true)}<span class="today">${e(new Date().toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }))}</span><a class="top-inbox" href="#inbox" aria-label="Interview inbox">${icon("inbox")}<span>Inbox</span></a></div></div>${content}</main></div>`;
}
export function accountPage(session, registering) {
  const mode = registering ? "register" : "login";
  const title = registering ? "Create your account" : "Sign in to ApplySpace";
  const currentWorkspace = session.signedIn
    ? `<a class="account-back" href="#applications" title="${session.guest ? "Guest workspace" : e(session.profile.name) + "’s workspace"}">${icon("back")}Return to Applications</a>`
    : "";
  const platformLink = session.signIn && !session.signedIn
    ? `<a class="quiet" href="${e(session.signIn)}" target="_top">${session.local ? "Open local account" : "Sign in with ChatGPT"}</a>`
    : "";
  return `<main class="welcome" id="main" tabindex="-1">
    <header class="welcome-header"><span class="welcome-mark" aria-hidden="true">${icon("workspace")}</span><span class="brand">ApplySpace</span>${currentWorkspace}</header>
    <div class="welcome-layout"><section class="welcome-intro" aria-labelledby="welcome-title">
      <h1 id="welcome-title" tabindex="-1">${title}</h1>
      <p>${session.guest ? "Your guest files stay in a separate, temporary workspace." : registering ? "Keep your postings, submitted résumés and interview notes together." : "Open your applications and pick up where you left off."}</p>
      <div class="welcome-actions">
        <form class="form account-form" data-form="account-${mode}" method="post" action="/api/auth/${mode}">
          <div><label for="account-username">Username</label><input id="account-username" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="40" ${registering ? 'minlength="3" pattern="[A-Za-z0-9_.\\-]{3,40}" aria-describedby="username-hint"' : ""}>
          ${registering ? '<small id="username-hint">3–40 letters, numbers, dots, dashes or underscores.</small>' : ""}</div>
          <div><label for="account-password">Password</label><input id="account-password" name="password" type="password" autocomplete="${registering ? "new-password" : "current-password"}" required maxlength="256" ${registering ? 'minlength="15" aria-describedby="password-hint"' : ""}>
          ${registering ? '<small id="password-hint">Use at least 15 characters. A few words work well.</small>' : ""}</div>
          ${submit(registering ? "Create account" : "Sign in")}
        </form>
        <p class="account-alternate">${registering ? 'Already have an account? <a href="#account">Sign in</a>' : 'New to ApplySpace? <a href="#account/register">Create an account</a>'}</p>
        ${session.googleAvailable ? '<div class="google-entry" data-google-entry><div data-google-button></div><p role="status">Loading Google sign-in…</p></div>' : ""}
        ${platformLink || (!session.signedIn && session.guestAvailable) ? `<div class="account-options">${platformLink}${!session.signedIn && session.guestAvailable ? '<button class="quiet" type="button" data-act="guest-enter">Continue as guest</button>' : ""}</div>` : ""}
        ${!session.signedIn && session.guestAvailable ? '<small>Guest access lasts up to 7 days on this browser.</small>' : ""}
      </div>
    </section>
    <div class="welcome-art" aria-hidden="true"><div class="welcome-art-canvas">
      <div class="welcome-paper-back"></div>
      <article class="welcome-file"><div class="welcome-file-head"><span class="eyebrow">Example application file</span>${icon("workspace")}</div>
        <h2>Product Manager</h2><p>Northline Studio</p>
        <div class="welcome-file-row"><span class="welcome-icon">${icon("resumes")}</span><div><small>Submitted résumé</small><b>Product · Version 4</b></div></div>
        <div class="welcome-file-row"><span class="welcome-icon">${icon("calendar")}</span><div><small>Next interview</small><b>Portfolio conversation</b></div></div>
      </article><div class="welcome-slip">${icon("lock")}<span>As submitted</span></div>
    </div></div></div>
  </main>`;
}
function pager(result) {
  if (!result.total) return "";
  return `<div class="pager"><span>${(result.page - 1) * result.limit + 1}–${Math.min(result.page * result.limit, result.total)} of ${result.total}</span><div>${button("Previous", "page", "", 'id="list-prev" data-page="' + (result.page - 1) + '" ' + (result.page === 1 ? "disabled" : ""))}<span>${result.page} / ${result.pages}</span>${button("Next", "page", "", 'id="list-next" data-page="' + (result.page + 1) + '" ' + (result.page === result.pages ? "disabled" : ""))}</div></div>`;
}
function stageControl(app) {
  if (!app.submitted) return badge(app);
  const label = outcomes[app.outcome] || stages[app.stage];
  return `<button type="button" class="stage-edit" id="edit-stage-${e(app.id)}" data-act="change-stage" ${idAttr(app.id)} aria-haspopup="dialog" aria-label="${e(label)}: update hiring stage for ${e(app.company)}, ${e(app.role)} (#${e(app.code)})">${badge(app)}</button>`;
}

function applicationFilters(result, filter) {
  const activeCount = Number(filter.stage !== "all") + Number(filter.due) + Number(Boolean(filter.sent));
  const all = Object.values(result.counts).reduce((sum, count) => sum + count, 0);
  const stageButtons = Object.entries({ all: "All stages", ...stages }).map(([key, label]) =>
    `<button type="button" id="stage-${key}" class="tab ${filter.stage === key ? "selected" : ""}" data-act="filter-stage" data-stage="${key}" aria-pressed="${filter.stage === key}">${e(label)} <small>${key === "all" ? all : result.counts[key] || 0}</small></button>`,
  ).join("");
  return `<details class="list-filters"><summary class="btn" id="list-filters-trigger">${icon("filter")}Filters${activeCount ? `<span class="filter-count" aria-label="${activeCount} active">${activeCount}</span>` : ""}</summary>
    <div class="filter-options"><fieldset><legend>Hiring stage</legend><div class="filter-stages">${stageButtons}</div></fieldset>
    <label class="field-label">Résumé sent<select id="sent-filter">${options({ "": "All applications", recorded: "Version recorded", missing: "Submitted without a version" }, filter.sent || "")}</select></label>
    <label class="check"><input id="due" type="checkbox" ${filter.due ? "checked" : ""}>Scheduled in the next 4 days</label></div></details>`;
}

function applicationToolbar(result, filter, recall) {
  return `<div class="toolbar ${recall ? "" : "applications-tools"}"><label class="search">${icon("recall")}<input id="workspace-search" maxlength="180" type="search" aria-label="Search company, role or ID" value="${e(filter.q)}" placeholder="Search company, role or ID"></label>
    ${recall ? "" : applicationFilters(result, filter)}
    <select id="sort" aria-label="Sort applications">${options({ updated: "Recently updated", company: "Company A-Z", applied: "Date submitted", next: "Next scheduled" }, filter.sort)}</select></div>`;
}

function upcomingEvents(events = []) {
  const today = new Date().toDateString();
  const cards = events.map(event => {
    const start = new Date(Number(event.starts));
    const day = start.toLocaleDateString(undefined, { weekday: "short" });
    const when = start.toDateString() === today ? "Today" : start.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
    return `<a class="upcoming-card ${event.kind === "prep" ? "prep" : "interview"}" href="#application/${e(event.application_id)}">
      <span class="upcoming-date" aria-hidden="true"><span>${e(day)}</span><b>${start.getDate()}</b></span>
      <span class="upcoming-copy"><time datetime="${start.toISOString()}">${e(when)} · ${e(formatTime(event.starts))}</time><strong>${e(event.title)}</strong><span>${e(event.company)} · ${e(event.role)}</span></span></a>`;
  }).join("");
  return `<section class="applications-upcoming" aria-labelledby="upcoming-heading"><div class="section-head"><h2 id="upcoming-heading">Upcoming</h2><a class="calendar-shortcut" href="#calendar">${icon("calendar")}Prep calendar</a></div>
    ${cards ? `<div class="upcoming-cards">${cards}</div>` : '<p class="muted agenda-empty">No upcoming interviews or prep sessions.</p>'}</section>`;
}

function sentVersion(app) {
  if (!app.submitted) return '<span class="muted">Not sent</span>';
  const hasVersion = Boolean(app.version);
  const label = hasVersion ? `View résumé sent to ${app.company}: ${app.version}` : `Record résumé version sent to ${app.company}`;
  return `<button type="button" class="sent-version ${hasVersion ? "" : "version-missing"}" id="sent-version-${e(app.id)}" data-act="${hasVersion ? "submitted-resume" : "record-sent-version"}" ${idAttr(app.id)} aria-label="${e(label)}">${icon(hasVersion ? "resumes" : "plus")}<span>${e(hasVersion ? app.version : "Record version")}</span></button>`;
}

function applicationTable(items) {
  const rows = items.map(a => `<tr data-route="application/${e(a.id)}">
    <td><a class="company-cell" href="#application/${e(a.id)}" aria-label="${e(a.company)}, ${e(a.role)}"><span class="company-mark" aria-hidden="true">${e(Array.from(a.company)[0])}</span><strong>${e(a.company)}</strong></a></td>
    <td class="role-cell">${e(a.role)}</td><td class="stage-cell">${stageControl(a)}</td>
    <td class="sent-cell"><span class="mobile-sent-label" aria-hidden="true">Résumé sent</span>${sentVersion(a)}</td>
    <td class="application-actions"><button type="button" class="row-delete" data-act="delete-app" ${idAttr(a.id)} aria-haspopup="dialog" aria-label="Delete application for ${e(a.role)} at ${e(a.company)} (#${e(a.code)})" title="Delete application">${icon("trash")}</button></td></tr>`).join("");
  return `<div class="table-wrap applications-ledger"><table role="table" aria-label="All applications"><thead><tr><th scope="col">Company</th><th scope="col">Role</th><th scope="col">Stage</th><th scope="col">Résumé sent</th><th scope="col" class="application-actions">Actions</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

export function applications(result, filter, recall = false) {
  const filtered = Boolean(filter.q || filter.stage !== "all" || filter.due || filter.sent);
  const actions = link(intakeLabels.save, "capture", "primary", "plus") + link(intakeLabels.log, "log-applied");
  if (!recall && !filtered && !result.items.length) {
    return heading("Applications") + empty("Start your application list", "Keep each posting together with its résumé and notes.", actions);
  }
  const toolbar = applicationToolbar(result, filter, recall);
  if (recall) {
    const content = result.items.length
      ? `<div class="results">${result.items.map((a) => `<a class="result" href="#${a.version ? "record" : "application"}/${e(a.id)}"><span class="company-mark">${e(a.company[0])}</span><div><strong>${e(a.role)}</strong><p>${e(a.company)} · #${e(a.code)}</p></div><div class="result-end"><b>${e(a.version || "Résumé pending")}</b><p>Submitted ${formatDay(a.submitted)}</p></div></a>`).join("")}</div>${pager(result)}`
      : filtered
        ? empty("No matching applications", "Try another company, role or stage.", button("Clear filters", "clear"), "recall")
        : empty("No submitted records yet", "Confirm a submission to make its original files available here.", link("Open Applications", "applications", "primary"), "recall");
    return heading("Quick Recall", "Find the original file while the recruiter is on the line.") + toolbar + content;
  }
  const count = filtered ? "" : `<span class="overview-count">${result.total} ${result.total === 1 ? "role" : "roles"}</span>`;
  const filterLabels = [filter.stage !== "all" && stages[filter.stage], filter.due && "Next 4 days", filter.sent === "missing" && "Version missing", filter.sent === "recorded" && "Version recorded"].filter(Boolean);
  const summary = filtered ? `<div class="list-summary" role="status">${result.total} ${result.total === 1 ? "match" : "matches"}${filterLabels.length ? ` · ${e(filterLabels.join(" · "))}` : ""}</div>` : "";
  const list = result.items.length
    ? applicationTable(result.items) + (result.pages > 1 ? pager(result) : "")
    : empty("No matching applications", "Try another company, role or filter.", button("Clear filters", "clear"));
  return `<header class="page-head overview-heading"><div><h1>Applications</h1>${count}</div><div class="actions">${actions}</div></header>
    ${upcomingEvents(result.upcoming)}
    <section class="application-list" aria-labelledby="applications-heading"><h2 id="applications-heading">All applications</h2>${toolbar}${summary}${list}</section>`;
}
function libraryCard(v) {
  const kind = v.kind === "support" ? "Supporting document" : v.filename ? (v.format === "docx" ? "DOCX version" : "PDF version") : "Text version";
  const deleteControl = v.usage?.total > 0
    ? '<span class="version-protected">' + icon("lock") + 'Deletion protected</span>'
    : button("Delete", "delete-resume", "quiet", idAttr(v.id));
  return `<section class="panel version">
    <div class="version-top"><span class="eyebrow">${kind}</span>${icon("resumes")}</div>
    ${paper(v.label, v.content, v.filename)}
    <div class="version-foot">${versionSavedAt(v.created)}${versionUsage(v)}
    <div class="actions">${button("View version", "resume", "", idAttr(v.id))}${deleteControl}</div></div></section>`;
}
export function library(versions, data, query, kind = "resume") {
  return (
    heading(
      "Résumé library",
      `${data.total} ${kind === "support" ? "supporting document" : kind === "all" ? "file" : "résumé version"}${data.total === 1 ? "" : "s"}`,
      kind !== "support" && (data.total || query)
        ? button(addToResumeLibraryLabel, "upload", "primary")
        : "",
    ) +
    `<label class="library-kind">File type <select id="library-kind">${options({ resume: "Résumés", support: "Supporting documents", all: "All files" }, kind)}</select></label>` +
    versionTools(data, query) +
    (versions.length
      ? `<div class="version-grid">${versions.map(libraryCard).join("")}</div>`
      : empty(
          query
            ? "No matching files"
            : kind === "support"
              ? "No supporting documents"
              : "Add your first résumé version",
          query
            ? "Try another name."
            : kind === "support"
              ? "Attach a supporting document to a role to find it here."
              : "Upload a PDF or DOCX, or save the résumé text. Give each version a name you’ll recognize.",
          query || kind === "support"
            ? ""
            : button(addToResumeLibraryLabel, "upload", "primary"),
          "resumes",
        ))
  );
}
export function inbox(items) {
  return (
    heading(
      "Interview inbox",
      "Save an invitation and match it to the right submitted file.",
      items.length ? button("Add invitation", "invite", "primary") : "",
    ) +
    (items.length
      ? `<div class="stack">${items.map((i) => `<section class="panel invitation"><div><span class="badge ${i.application_id ? "submitted" : "decision"}">${!i.application_id ? "Needs a match" : !i.event_id ? "Linked · time pending" : i.event_status === "cancelled" ? "Linked · cancelled" : i.event_status === "completed" ? "Linked · completed" : "Linked · scheduled"}</span><h2>${e(i.subject)}</h2><p class="muted">${e(i.sender)} · ${formatDay(i.created)}</p><details><summary>Read invitation</summary><p class="source-text">${e(i.body)}</p></details></div><div class="actions">${inboxInvitationActions(i)}${button("Remove", "remove-invite", "quiet", idAttr(i.id))}</div></section>`).join("")}</div>`
      : empty(
          "No invitations yet",
          "Paste a recruiter’s message here to link the interview to the exact role.",
          button("Add invitation", "invite", "primary"),
          "inbox",
        ))
  );
}
export function monday(ms = Date.now()) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return +d;
}
export function shiftDays(ms, n) {
  const d = new Date(ms);
  d.setDate(d.getDate() + n);
  return +d;
}
export function calendar(events, week) {
  const days = Array.from({ length: 7 }, (_, i) => shiftDays(week, i)),
    active = events.filter((i) => i.status === "scheduled");
  const actions =
    `<a class="btn" href="/api/calendar.ics" download data-act="export-calendar">Export .ics</a>` +
    button("Schedule prep", "calendar-add", "primary");
  return (
    heading(
      "Prep calendar",
      Intl.DateTimeFormat().resolvedOptions().timeZone,
      actions,
    ) +
    `<div class="calendar-nav"><h2>${formatDay(week)} – ${new Date(days[6]).getDate()}</h2><div class="actions">${button("Previous week", "week", "", 'data-delta="-1"')}${button("Today", "week-today")}${button("Next week", "week", "", 'data-delta="1"')}</div></div><div class="calendar-grid">${days
      .map((day, i) => {
        const end = shiftDays(day, 1);
        return `<section class="day ${Date.now() >= day && Date.now() < end ? "today" : ""}"><span class="eyebrow">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][i]}</span><strong>${new Date(day).getDate()}</strong>${active
          .filter((ev) => ev.starts < end && ev.ends > day)
          .map(
            (ev) =>
              `<a class="slot ${ev.kind}" href="#${ev.kind === "prep" && ev.has_packet ? "brief" : "application"}/${e(ev.application_id)}"><small>${formatTime(ev.starts)}</small><b>${e(ev.company)}</b><small>${e(ev.title)}</small></a>`,
          )
          .join("")}</section>`;
      })
      .join("")}</div>` +
    (active.length
      ? `<div class="panel"><h2>This week</h2>${active.map((ev) => `<div class="line"><div><b>${e(ev.title)}</b><small>${e(ev.company)} · ${formatDay(ev.starts)} · ${formatTime(ev.starts)}</small></div><div class="actions">${link("Open file", "application/" + ev.application_id)}${eventEditButton(ev, ev.application_id)}${button("Cancel event", "cancel-event", "quiet", idAttr(ev.id))}</div></div>`).join("")}</div>`
      : `<p class="notice">No interviews or preparation sessions scheduled this week.</p>`)
  );
}

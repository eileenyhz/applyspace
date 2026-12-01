import {
  e,
  icon,
  heading,
  stages,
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
} from "./ui.js";

export function shell(content, view, session) {
  const nav = [
    ["applications", "Workspace", "workspace"],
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
  return `<div class="layout"><aside class="rail"><a class="brand" href="#applications">ApplySpace</a><nav aria-label="Main navigation"><span class="eyebrow">My workspace</span>${nav.map(([route, label, g]) => `<a href="#${route}" class="nav-item ${route === active ? "active" : ""}" ${route === active ? 'aria-current="page"' : ""}>${icon(g)}${label}</a>`).join("")}</nav><div class="rail-bottom"><div class="avatar">${e(initials)}</div><div class="profile-name">${e(profile.name)}</div><a href="${e(session.signOut)}" target="_top" class="quiet">Sign out</a><div class="project-links"><a href="https://www.figma.com/design/voc9ZipphFTPIiZNM5AyG3/Team8_IDSN523_Final-Project?node-id=119-3208" target="_blank" rel="noreferrer">Design</a><a href="https://github.com/eileenyhz/applyspace" target="_blank" rel="noreferrer">GitHub</a></div></div></aside>
    <main id="main" tabindex="-1"><div class="top"><span class="eyebrow">Personal workspace</span><div><a class="mobile-account quiet" href="${e(session.signOut)}" target="_top">Sign out</a><span class="today">${e(new Date().toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }))}</span><a class="top-inbox" href="#inbox" aria-label="Interview inbox">${icon("inbox")}<span>Inbox</span></a></div></div>${content}</main></div>`;
}
export function signedOut(session) {
  return `<main class="auth-wrap"><div class="brand">ApplySpace</div><section class="panel"><div class="empty-mark">${icon("workspace")}</div><h1>Your applications</h1><p class="muted">Sign in to keep each role, submitted résumé and interview in one place.</p><div class="actions"><a class="btn primary" href="${e(session.signIn)}" target="_top">${session.local ? "Open local account" : "Sign in with ChatGPT"}</a></div></section></main>`;
}
function pager(result) {
  if (!result.total) return "";
  return `<div class="pager"><span>${(result.page - 1) * result.limit + 1}–${Math.min(result.page * result.limit, result.total)} of ${result.total}</span><div>${button("Previous", "page", "", 'data-page="' + (result.page - 1) + '" ' + (result.page === 1 ? "disabled" : ""))}<span>${result.page} / ${result.pages}</span>${button("Next", "page", "", 'data-page="' + (result.page + 1) + '" ' + (result.page === result.pages ? "disabled" : ""))}</div></div>`;
}
export function applications(result, filter, recall = false) {
  const total = Object.values(result.counts).reduce((x, n) => x + n, 0);
  const title = recall ? "Quick Recall" : "Applications";
  const html = heading(
    title,
    recall
      ? "Find the original file while the recruiter is on the line."
      : `${total} application${total === 1 ? "" : "s"} in your workspace`,
    recall || !total
      ? ""
      : link("Capture opportunity", "capture", "primary", "plus"),
  );
  let controls = recall
    ? ""
    : `<div class="stage-tabs" aria-label="Hiring stages">${Object.entries({
        all: "All applications",
        ...stages,
      })
        .map(
          ([s, l]) =>
            `<button class="tab ${filter.stage === s ? "selected" : ""}" data-act="filter-stage" data-stage="${s}" aria-pressed="${filter.stage === s}">${e(l)} <small>${s === "all" ? total : result.counts[s] || 0}</small></button>`,
        )
        .join("")}</div>`;
  controls += `<div class="toolbar"><label class="search">${icon("recall")}<input id="workspace-search" type="search" aria-label="Search company, role or ID" value="${e(filter.q)}" placeholder="Search company, role or application ID"></label>${recall ? "" : `<label class="check"><input id="due" type="checkbox" ${filter.due ? "checked" : ""}>Next 4 days</label>`}<select id="sort" aria-label="Sort applications">${options({ updated: "Recently updated", company: "Company A–Z", applied: "Date submitted", next: "Next scheduled" }, filter.sort)}</select></div>`;
  if (!result.items.length) {
    const filtered = filter.q || filter.stage !== "all" || filter.due;
    const explanation = filtered
      ? "Try another company, role or stage."
      : recall
        ? "Confirm a submission to make its original files available here."
        : "Save a posting, choose a résumé version and keep a record of what you sent.";
    return (
      html +
      controls +
      empty(
        filtered
          ? "No matching applications"
          : recall
            ? "No submitted records yet"
            : "Capture your first opportunity",
        explanation,
        filtered
          ? button("Clear filters", "clear")
          : link(
              recall ? "Open workspace" : "Capture opportunity",
              recall ? "applications" : "capture",
              "primary",
            ),
        recall ? "recall" : "workspace",
      )
    );
  }
  const body = recall
    ? `<div class="results">${result.items.map((a) => `<a class="result" href="#record/${e(a.id)}"><span class="company-mark">${e(a.company[0])}</span><div><strong>${e(a.role)}</strong><p>${e(a.company)} · #${e(a.code)}</p></div><div class="result-end"><b>${e(a.version)}</b><p>Submitted ${formatDay(a.submitted)}</p></div></a>`).join("")}</div>`
    : `<div class="table-wrap"><table><thead><tr><th>Company / role</th><th>Stage</th><th>Submitted résumé</th><th>Next action</th><th>Updated</th></tr></thead><tbody>${result.items.map((a) => `<tr data-route="application/${e(a.id)}"><td><a class="company-cell" href="#application/${e(a.id)}"><span class="company-mark">${e(a.company[0])}</span><div><strong>${e(a.company)}</strong><small>${e(a.role)}</small></div></a></td><td>${badge(a)}</td><td>${e(a.version || "—")}<small>#${e(a.code)}</small></td><td>${e(a.next_title || { draft: "Prepare materials", submitted: "Await response", screening: "Await screening update", interviewing: "Await next round", decision: "Await decision", result: "View outcome" }[a.stage])}${a.next_starts ? "<small>" + formatDay(a.next_starts) + " · " + formatTime(a.next_starts) + "</small>" : ""}</td><td>${formatDay(a.updated)}</td></tr>`).join("")}</tbody></table></div>`;
  return html + controls + body + pager(result);
}
export function library(versions, data, query) {
  return (
    heading(
      "Résumé library",
      `${data.total} saved version${data.total === 1 ? "" : "s"}`,
      data.total || query
        ? button("Add résumé version", "upload", "primary")
        : "",
    ) +
    versionTools(data, query) +
    (versions.length
      ? `<div class="version-grid">${versions.map((v) => `<section class="panel version"><div class="version-top"><span class="eyebrow">${v.filename ? "PDF version" : "Text version"}</span>${icon("resumes")}</div>${paper(v.label, v.content, v.filename)}<div class="version-foot"><small>Saved ${formatDay(v.created)}</small><div class="actions">${button("View version", "resume", "", idAttr(v.id))}${button("Delete", "delete-resume", "quiet", idAttr(v.id))}</div></div></section>`).join("")}</div>`
      : empty(
          query ? "No matching versions" : "Add your first résumé version",
          query
            ? "Try another name."
            : "Upload a PDF or save the résumé text. Give each version a name you’ll recognize.",
          query ? "" : button("Add résumé version", "upload", "primary"),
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
      ? `<div class="stack">${items.map((i) => `<section class="panel invitation"><div><span class="badge ${i.application_id ? "submitted" : "decision"}">${i.application_id ? "Linked" : "Needs a match"}</span><h2>${e(i.subject)}</h2><p class="muted">${e(i.sender)} · ${formatDay(i.created)}</p><details><summary>Read invitation</summary><p class="source-text">${e(i.body)}</p></details></div><div class="actions">${i.application_id ? link("Open #" + i.code, "application/" + i.application_id) : button("Match application", "match", "primary", idAttr(i.id))}${button("Remove", "remove-invite", "quiet", idAttr(i.id))}</div></section>`).join("")}</div>`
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
    `<a class="btn" href="/api/calendar.ics" download>Export .ics</a>` +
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
              `<a class="slot ${ev.kind}" href="#brief/${e(ev.application_id)}"><small>${formatTime(ev.starts)}</small><b>${e(ev.company)}</b><small>${e(ev.title)}</small></a>`,
          )
          .join("")}</section>`;
      })
      .join("")}</div>` +
    (active.length
      ? `<div class="panel"><h2>This week</h2>${active.map((ev) => `<div class="line"><div><b>${e(ev.title)}</b><small>${e(ev.company)} · ${formatDay(ev.starts)} · ${formatTime(ev.starts)}</small></div><div class="actions">${link("Open file", "application/" + ev.application_id)}${button("Cancel event", "cancel-event", "quiet", idAttr(ev.id))}</div></div>`).join("")}</div>`
      : `<p class="notice">No interviews or preparation sessions scheduled this week.</p>`)
  );
}

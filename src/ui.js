export const stages = {
  draft: "Draft",
  submitted: "Submitted",
  screening: "Résumé screening",
  interviewing: "Interviewing",
  decision: "Awaiting decision",
  result: "Result",
};
export const outcomes = {
  offer: "Offer received",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};
export const confirmResumeSentLabel = "Confirm résumé sent";
export const addToResumeLibraryLabel = "Add to résumé library";
export const intakeLabels = {
  save: "Save a job for later",
  log: "Log a submitted application",
};
export const modes = ["Unspecified", "Hybrid", "Remote", "On-site"];
export const e = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        ch
      ],
  );
const glyphs = {
  workspace: "M3 7V5h6l2 2h10v13H3z",
  recall: "M20 20l-5-5 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0",
  resumes: "M5 2h9l5 5v15H5z M14 2v6h5 M8 13h8 M8 17h5",
  inbox: "M3 5h18v14H3z M3 5l9 7 9-7",
  calendar: "M3 6h18v15H3z M7 3v6 M17 3v6 M3 11h18",
  plus: "M12 5v14 M5 12h14",
  trash: "M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7",
  lock: "M5 11h14v10H5z M8 11V8a4 4 0 0 1 8 0v3",
  source:
    "M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2 M14 11a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2",
  time: "M12 7v6l4 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0",
  close: "m6 6 12 12 M18 6 6 18",
  check: "m4 12 5 5 11-11",
  brief: "M3 7h18v13H3z M8 7V4h8v3 M3 12l9 3 9-3",
  filter: "M3 6h18 M6 12h12 M9 18h6",
  log: "M10 4H4v16h6 M14 8l4 4-4 4 M8 12h10",
  upload: "M12 16V3 M7 8l5-5 5 5 M4 15v5h16v-5",
  back: "m14 6-6 6 6 6",
  flag: "M5 21V3 M5 4c5-3 9 3 14 0v10c-5 3-9-3-14 0",
  download: "M12 3v12 M7 10l5 5 5-5 M4 16v5h16v-5",
  layers: "m3 8 9-5 9 5-9 5z M3 12l9 5 9-5 M3 16l9 5 9-5",
};
export function icon(key) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true" class="ico"><path d="${glyphs[key] || glyphs.resumes}"/></svg>`;
}
export function link(label, route, kind = "", glyph = "") {
  return `<a class="btn ${kind}" href="#${e(route)}">${glyph ? icon(glyph) : ""}${e(label)}</a>`;
}
export function button(label, action, kind = "", extra = "", glyph = "") {
  return `<button type="button" class="btn ${kind}" data-act="${action}" ${extra}>${glyph ? icon(glyph) : ""}${e(label)}</button>`;
}
export function submit(label) {
  return `<button class="btn primary" type="submit">${e(label)}</button>`;
}
export function idAttr(id) {
  return `data-id="${e(id)}"`;
}
export function versionUsage(version, full = false) {
  const usage = version.usage;
  if (!usage) return "";
  if (!usage.total) return '<p class="version-usage muted">No application references</p>';
  const applications = full ? usage.applications : usage.applications.slice(0, 2);
  const count = usage.total + (usage.total === 1 ? " application" : " applications");
  const items = applications.map((app) => {
    const reasons = [];
    if (app.submitted) reasons.push("Submitted");
    if (app.draft) reasons.push("Draft selection");
    if (app.attachment) reasons.push("Attached file");
    const names = e(app.company) + " · " + e(app.role);
    const code = full && app.code ? " · #" + e(app.code) : "";
    return `<li><a href="#application/${e(encodeURIComponent(app.id))}">${names}</a><small>${full ? reasons.join(" · ") : reasons[0]}${code}</small></li>`;
  });
  const more = !full && applications.length < usage.total
    ? button("View all " + count, "view-version-usage", "quiet", idAttr(version.id))
    : "";
  return `<div class="version-usage"><strong>Used in ${count}</strong><ul>${items.join("")}</ul>${more}</div>`;
}
export function versionSavedAt(created) {
  if (!created) return "";
  const when = created.length === 10 ? formatDay(created)
    : formatDay(created) + " · " + formatTime(new Date(created).getTime());
  return "<small>Saved " + e(when) + "</small>";
}
export function badge(row) {
  const stage = Object.hasOwn(stages, row.stage) ? row.stage : "draft";
  return `<span class="badge ${stage} ${e(row.outcome)}">${e(outcomes[row.outcome] || stages[stage])}</span>`;
}
export function heading(title, meta = "", actions = "") {
  return `<header class="page-head"><div><h1>${e(title)}</h1>${meta ? "<p>" + e(meta) + "</p>" : ""}</div><div class="actions">${actions}</div></header>`;
}
export function back(href, label) {
  return `<a class="back" href="#${e(href)}">${icon("back")}${e(label)}</a>`;
}
export function options(obj, selected) {
  return Object.entries(obj)
    .map(
      ([v, l]) =>
        `<option value="${e(v)}" ${v === selected ? "selected" : ""}>${e(l)}</option>`,
    )
    .join("");
}
export function formatDay(x) {
  if (!x) return "-";
  const onlyDay = typeof x === "string" && x.length === 10;
  const d = new Date(onlyDay ? x + "T12:00:00" : x);
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
export function formatTime(ms) {
  return new Date(Number(ms)).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}
export function localDay(date = new Date()) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}
export function dateTimeLocal(ms) {
  const d = new Date(ms);
  return (
    localDay(d) +
    "T" +
    String(d.getHours()).padStart(2, "0") +
    ":" +
    String(d.getMinutes()).padStart(2, "0")
  );
}
export function safeURL(value) {
  try {
    const u = new URL(value);
    return ["http:", "https:"].includes(u.protocol) ? u.href : "";
  } catch {
    return "";
  }
}
export function empty(title, body, action = "", glyph = "workspace") {
  return `<div class="empty"><div class="empty-mark">${icon(glyph)}</div><h2>${e(title)}</h2><p>${e(body)}</p><div class="actions">${action}</div></div>`;
}
export function sourceButton(a) {
  return button("Saved posting", "posting", "", idAttr(a.id));
}
export function paper(label, content, filename) {
  return `<article class="paper"><span class="paper-line"></span><span class="eyebrow">Résumé</span><h2>${e(label)}</h2>${filename ? '<p class="file-name">' + e(filename) + "</p>" : ""}<div class="paper-body">${e(content || "Open the attached file to read this version.")}</div></article>`;
}
export function packetStep(a, current) {
  const l = [
    ["Capture", "application"],
    ["Materials", "materials"],
    ["Your angle", "angle"],
    [a.packet ? "Review draft" : confirmResumeSentLabel, "review"],
  ];
  return `<nav class="stepper" aria-label="Application steps">${l.map(([name, route], i) => `<a class="${i === current ? "active" : i < current ? "done" : ""}" href="#${route}/${e(a.id)}" ${i === current ? 'aria-current="step"' : ""}><span>${i < current ? icon("check") : i + 1}</span>${name}</a>`).join("")}</nav>`;
}
export function versionTools(data, query = "") {
  if (!data || (!data.total && !query)) return "";
  const pages =
    data.pages > 1
      ? button(
          "Previous",
          "version-page",
          "",
          'data-page="' +
            (data.page - 1) +
            '" ' +
            (data.page === 1 ? "disabled" : ""),
        ) +
        "<span>" +
        data.page +
        " / " +
        data.pages +
        "</span>" +
        button(
          "Next",
          "version-page",
          "",
          'data-page="' +
            (data.page + 1) +
            '" ' +
            (data.page === data.pages ? "disabled" : ""),
        )
      : "";
  return `<div class="toolbar"><label class="search">${icon("recall")}<input id="version-search" type="search" aria-label="Search résumé versions" placeholder="Find a résumé version" value="${e(query)}"></label>${pages}</div>`;
}
export function apiPath(route, params = {}) {
  const u = new URL("/api/" + route, location.origin);
  Object.entries(params).forEach(([k, v]) => {
    if (v !== "" && v != null) u.searchParams.set(k, v);
  });
  return u.pathname + u.search;
}
export class HttpError extends Error {
  constructor(status, message, overlapIds = []) {
    super(message);
    this.status = status;
    this.overlapIds = overlapIds;
  }
}
let pageWorkspace;
export function bindWorkspace(key) {
  if (pageWorkspace !== undefined && pageWorkspace !== (key ?? null)) {
    window.dispatchEvent(new Event("applyspace-workspace-changed"));
    return false;
  }
  pageWorkspace = key ?? null;
  return true;
}
async function checkedFetch(route, init, params) {
  const isAccountEntry = route === "session" ||
    (route.startsWith("auth/") && route !== "auth/logout") ||
    (route === "guest" && init.method !== "DELETE");
  if (!isAccountEntry && pageWorkspace)
    init.headers["x-applyspace-workspace"] = pageWorkspace;
  const response = await fetch(apiPath(route, params), init);
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    if (error?.code === "workspace_changed")
      window.dispatchEvent(new Event("applyspace-workspace-changed"));
    throw new HttpError(
      response.status,
      error?.error || "Session unavailable. Reload and sign in to ApplySpace.",
      error?.overlapIds,
    );
  }
  return response;
}
export async function resumePdf(id) {
  const response = await checkedFetch("resumes/" + encodeURIComponent(id) + "/file", {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: { accept: "*/*" },
  });
  return response.blob();
}
export function saveDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export async function downloadCalendar() {
  const response = await checkedFetch("calendar.ics", {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: { accept: "text/calendar" },
  });
  saveDownload(await response.blob(), "ApplySpace.ics");
}
export async function api(
  route,
  { method = "GET", data = null, params = {} } = {},
) {
  const headers = { accept: "application/json" };
  const init = {
    method,
    headers,
    credentials: "same-origin",
    cache: "no-store",
  };
  if (method !== "GET") {
    headers["x-applyspace-request"] = "1";
    if (data instanceof FormData) init.body = data;
    else if (data) {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(data);
    }
  }
  const response = await checkedFetch(route, init, params);
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new HttpError(
      response.status,
      "Session unavailable. Reload and sign in to ApplySpace.",
    );
  }
  return payload;
}

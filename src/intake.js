import {
  api,
  back,
  button,
  e,
  formatDay,
  heading,
  intakeLabels,
  link,
  localDay,
  options,
  outcomes,
  stages,
  submit,
} from "./ui.js";

// Scoped by the authenticated account and by flow. sessionStorage survives refresh
// and back navigation without leaving job information behind when the tab closes.
const memory = new Map();
function key(account, view) {
  return (
    account &&
    "applyspace:intake:" +
      account +
      ":" +
      (view === "log-applied" ? "applied" : "capture")
  );
}
export function readIntake(account, view) {
  const k = key(account, view);
  if (!k) return null;
  if (memory.has(k)) return memory.get(k);
  try {
    return JSON.parse(sessionStorage.getItem(k));
  } catch {
    return null;
  }
}
export function writeIntake(account, view, draft) {
  const k = key(account, view);
  if (!k) return;
  if (draft) memory.set(k, draft);
  else memory.delete(k);
  try {
    if (draft) sessionStorage.setItem(k, JSON.stringify(draft));
    else sessionStorage.removeItem(k);
  } catch {
    /* The in-memory draft is still available within this tab. */
  }
}
export function appliedForm(draft = {}) {
  const selected = draft.stage || "submitted";
  const stageChoices = Object.fromEntries(
    Object.entries(stages).filter(([value]) => value !== "draft"),
  );
  return (
    back("applications", "Applications") +
    heading(
      intakeLabels.log,
      "Record an application and add its submitted materials whenever you have them.",
    ) +
    `<form class="panel form" data-form="log-applied"><div class="form-pair">
      <label>Company<input name="company" value="${e(draft.company)}" required maxlength="100"></label>
      <label>Role<input name="role" value="${e(draft.role)}" required maxlength="150"></label></div>
      <div class="form-pair"><label>Date submitted<input type="date" name="applied" value="${e(draft.applied ?? localDay())}" max="${localDay()}" required></label>
      <label>Hiring stage<select name="stage" id="intake-stage">${options(stageChoices, selected)}</select></label></div>
      <label id="intake-outcome" ${selected === "result" ? "" : "hidden"}>Outcome<select name="outcome" required ${selected === "result" ? "" : "disabled"}>${options({ "": "Choose an outcome", ...outcomes }, draft.outcome || "")}</select></label>
      <label>Job posting link <span class="muted">Optional</span><input name="source" inputmode="url" value="${e(draft.source)}" maxlength="1200"></label>
      <div data-intake-matches></div><div class="actions">${submit("Save application")}${button("Clear draft", "discard-intake", "quiet")}</div></form>`
  );
}

export function showCaptureMatches(form, matches) {
  const host = form?.querySelector("[data-intake-matches]");
  if (!host) return;
  host.innerHTML = matches.length
    ? `<section class="notice" role="status"><h3>This link is already in your workspace</h3>
    ${matches.map((row) => `<div>${link(row.company + " · " + row.role, "application/" + row.id)} <small>${e(outcomes[row.outcome] || stages[row.stage])}${row.submitted ? " · " + formatDay(row.submitted) : ""} · #${e(row.code)}</small></div>`).join("")}
    <label class="check"><input type="checkbox" name="allowDuplicate" value="1"> Save a separate application</label></section>`
    : "";
}

export async function checkCaptureMatches(form, source) {
  if (!form?.isConnected) return;
  const host = form.querySelector("[data-intake-matches]");
  if (!host) return;
  const url = String(source || "").trim();
  host.dataset.source = url;
  showCaptureMatches(form, []);
  if (!url) return;
  try {
    const result = await api("capture-matches", { params: { source: url } });
    if (form.isConnected && host.dataset.source === url)
      showCaptureMatches(form, result.matches);
  } catch {
    // The creation endpoint checks the same source atomically before saving.
  }
}

export const postingSupplementForm = (app) =>
  `<form class="form" data-form="supplement-posting"><label>Job description<textarea name="posting" maxlength="24000" rows="10" required></textarea></label>
    <label>Source link or name<input name="source" maxlength="1200" value="${e(app.source)}" ${app.source ? "readonly" : ""}></label>
    ${app.packet ? '<p class="muted">This copy will be marked as added after you confirmed the résumé you sent.</p>' : ""}
    ${submit("Save posting")}</form>`;

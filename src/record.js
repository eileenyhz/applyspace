import {
  e,
  icon,
  heading,
  link,
  button,
  submit,
  back,
  badge,
  options,
  modes,
  stages,
  outcomes,
  empty,
  paper,
  packetStep,
  formatDay,
  formatTime,
  idAttr,
  safeURL,
  localDay,
  versionTools,
  versionUsage,
  versionSavedAt,
  addToResumeLibraryLabel,
  intakeLabels,
  confirmResumeSentLabel,
} from "./ui.js";
import { interviewPackButton } from "./interview-pack.js";
import { submissionNameChanges } from "../shared/submission-names.js";

export function capture(draft, review) {
  if (review && draft) {
    return (
      back("capture", "Edit posting") +
      heading(
        "Review the captured role",
        "Confirm the details before saving this role.",
      ) +
      `<div class="split"><form class="panel form" id="capture-confirm" data-form="capture-confirm"><div class="eyebrow">Application file</div><label>Company<input name="company" required maxlength="100" value="${e(draft.company)}" ${draft.companyInferred ? 'aria-describedby="company-hint"' : ""}></label>${draft.companyInferred ? '<small id="company-hint">Company name comes from the job board. Check the spelling against the posting.</small>' : ""}<label>Role<input name="role" required maxlength="150" value="${e(draft.role)}"></label><label>Location<input name="location" maxlength="180" value="${e(draft.location)}"></label><label>Work arrangement<select name="workMode">${options(Object.fromEntries(modes.map((m) => [m, m])), draft.workMode)}</select></label><p class="notice check-note">Choose “Unspecified” if the posting leaves the work arrangement open.</p><div data-intake-matches></div>${submit("Save opportunity")}</form><section class="panel original"><span class="eyebrow">${draft.originalPosting ? "Imported posting" : "Saved posting"}</span><h2>Job description</h2><p class="file-name">${safeURL(draft.source) ? '<a class="source-link" target="_blank" rel="noreferrer" href="' + e(safeURL(draft.source)) + '">Open original source</a>' : e(draft.source || "Pasted posting")}</p><label class="field-label">Posting text<textarea name="posting" form="capture-confirm" required maxlength="24000" rows="14">${e(draft.posting)}</textarea></label>${draft.originalPosting ? '<details><summary>Original imported posting</summary><p class="source-text">' + e(draft.originalPosting) + "</p></details>" : ""}</section></div>`
    );
  }
  const v = draft || {};
  return (
    back("applications", "Applications") +
    heading(
      intakeLabels.save,
      "Save the posting as it reads today.",
      link(intakeLabels.log, "log-applied"),
    ) +
    `<div class="split"><div class="stack"><form class="panel form import-panel" data-form="import-job"><label>Job posting URL<input name="url" type="text" inputmode="url" autocomplete="url" spellcheck="false" required maxlength="1200" placeholder="https://…" value="${e(v.importUrl ?? safeURL(v.source))}"></label><div class="actions">${submit("Import from link")}<span role="status" class="muted"></span></div></form><form class="panel form" data-form="capture"><h2>Enter manually</h2><label>Job posting<textarea name="posting" rows="8" required maxlength="24000" placeholder="Paste the job description">${e(v.posting)}</textarea></label><label>Source link or name<input name="source" ${v.originalPosting ? "readonly" : ""} maxlength="1200" value="${e(v.source)}" placeholder="Company careers page"></label><div class="form-pair"><label>Company<input name="company" maxlength="100" value="${e(v.company)}"></label><label>Role<input name="role" maxlength="150" value="${e(v.role)}"></label></div><div class="actions">${submit("Review details")}${button("Clear draft", "discard-intake", "quiet")}</div></form></div><aside class="panel soft"><span class="eyebrow">Application folder</span><div class="folder-art" aria-hidden="true"><span></span><i></i></div><h2>What you’ll keep</h2><ul class="clean-list"><li>${icon("source")}The original posting</li><li>${icon("resumes")}The résumé you send</li><li>${icon("flag")}Your reason for choosing it</li></ul></aside></div>`
  );
}
export function extractCapture(data) {
  const lines = data.posting
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const labeled = (re) =>
    lines
      .find((s) => re.test(s))
      ?.replace(re, "")
      .trim() || "";
  return {
    ...data,
    requestId: data.requestId || crypto.randomUUID(),
    company: data.company || labeled(/^company\s*:\s*/i),
    role: data.role || labeled(/^(?:role|job title|title|position)\s*:\s*/i),
    location: data.location || labeled(/^location\s*:\s*/i),
    workMode: modes.includes(data.workMode) ? data.workMode : "Unspecified",
  };
}
const fileHeader = (a, title, step) =>
  back("application/" + a.id, "Application file") +
  heading(title, a.company + " · " + a.role + " · #" + a.code) +
  packetStep(a, step);
const fileDownload = (v) =>
  v?.filename
    ? `<a class="btn" href="/api/resumes/${encodeURIComponent(v.id)}/file" download>Download ${v.format === "docx" ? "DOCX" : "PDF"}</a>`
    : "";
export { fileDownload };
import { eventEditButton, pendingRoleInvitations } from "./interview.js";

export function eventList(a) {
  const pending = pendingRoleInvitations(a);
  return (
    pending +
    (a.events.length
      ? a.events
          .map(
            (ev) =>
              `<div class="event-line"><span class="event-glyph ${ev.kind}">${icon(ev.kind === "prep" ? "calendar" : "inbox")}</span><div><b>${e(ev.title)}</b><small>${formatDay(ev.starts)} · ${formatTime(ev.starts)} · ${e(ev.status)}</small>${ev.contact ? "<small>" + e(ev.contact) + "</small>" : ""}${ev.note ? '<details><summary>Notes</summary><p class="source-text">' + e(ev.note) + "</p></details>" : ""}</div>${eventActions(ev, a)}</div>`,
          )
          .join("")
      : pending
        ? ""
        : '<p class="muted">No rounds or prep sessions scheduled.</p>')
  );
}
function eventActions(ev, app) {
  const actions = [];
  if (ev.status !== "cancelled" || app.stage !== "result") actions.push(eventEditButton(ev, app.id));
  if (ev.status === "scheduled") {
    if (ev.ends <= Date.now()) actions.push(button("Complete", "complete-event", "quiet", idAttr(ev.id)));
    actions.push(button("Cancel", "cancel-event", "quiet", idAttr(ev.id)));
  } else if (ev.status === "completed" && app.stage !== "result") {
    actions.push(button("Undo completion", "undo-event", "quiet", idAttr(ev.id)));
  }
  actions.push(button("Delete", "delete-event", "quiet danger", idAttr(ev.id)));
  return '<div class="actions">' + actions.join("") + '</div>';
}
function roleFileRow(a, file) {
  const download = "/api/resumes/" + encodeURIComponent(file.id) + "/file";
  const current = file.id === a.packet?.resume?.id
    ? "Submitted résumé"
    : file.id === a.draft_resume ? "Selected résumé" : "";
  const canSelect = file.kind !== "support" && !a.packet && a.draft_resume !== file.id;
  return `<li><div class="role-document">${icon("resumes")}<div><a href="${download}" download>${e(file.label || file.filename)}</a><small>${e(file.filename)} · ${current ? current + " · " : ""}${formatDay(file.created)} · ${Math.max(1, Math.round(file.bytes / 1024))} KB</small></div></div>
    <div class="actions">${button("Preview", "resume", "quiet", idAttr(file.id))}${canSelect ? button("Use in draft", "choose-resume", "quiet", idAttr(file.id)) : ""}${button("Remove", "unlink-file", "quiet", idAttr(file.id))}</div></li>`;
}

function savedDraftResume(a, files, note) {
  const file = files.find((item) => item.id === a.draft_resume);
  const label = a.draftResumeLabel || file?.label || file?.filename || "Selected résumé";
  const nextRoute = note ? "review/" : "angle/";
  return `<div class="saved-draft-resume"><span class="eyebrow">Saved to this draft</span>
    <h3>${e(label)}</h3>
    <div class="actions"><a id="draft-resume-next" class="btn primary" href="#${nextRoute}${e(a.id)}">${note ? "Review application" : "Continue to your angle"}</a>
    ${button("Preview résumé", "resume", "quiet", idAttr(a.draft_resume))}</div>
    ${note ? '<details class="draft-angle"><summary>Your angle</summary><p class="source-text">' + e(note) + "</p></details>" : ""}</div>`;
}

function roleFilePanel(a, kind, draftOverview = false) {
  const support = kind === "support";
  const title = support ? "Supporting documents" : "Résumé";
  const picker = support ? "Choose supporting files" : "Choose résumé file";
  const files = (a.files || []).filter((file) => (file.kind || "resume") === kind);
  const selection = !support && !a.packet && !a.draft_resume
    ? '<label class="check"><input type="checkbox" name="select-draft-file" checked> Use this résumé in my draft</label>'
    : "";
  const hint = !support && a.packet
    ? '<p class="muted">Uploading a new version keeps the submitted résumé on file.</p>'
    : "";
  const dropLabel = support ? "Attach supporting files to this role"
    : draftOverview && a.draft_resume ? "Attach another résumé" : "Attach a résumé to this role";
  const drop = `<label class="pdf-drop">${icon("upload")}<span><strong>${dropLabel}</strong><small>${support ? "PDF or DOCX · 8 MB each" : "PDF or DOCX · Up to 8 MB"}</small></span>
    <span class="btn">${picker}</span><input id="role-upload-${kind}" class="drop-input" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" ${support ? "multiple " : ""}aria-label="${picker}" data-role-file="${kind}"></label>
    ${selection}<p role="status" aria-live="polite" class="file-progress"></p>`;
  const list = files.length ? '<ul class="role-file-list">' + files.map((file) => roleFileRow(a, file)).join("") + "</ul>" : "";
  let content = drop + list;
  if (draftOverview) {
    const library = link("Choose from résumé library", "materials/" + a.id + "?pick=library", "", "resumes");
    const options = drop + '<div class="draft-library-choice">' + library + "</div>" + list;
    const note = a.draft_note?.trim() || "";
    content = a.draft_resume
      ? savedDraftResume(a, files, note) + '<details class="draft-resume-options"><summary id="draft-resume-options">Manage résumé files</summary>' + options + "</details>"
      : options + (note ? '<p class="source-text">' + e(note) + "</p>" : "");
  }
  return `<section class="panel role-file-group" data-file-kind="${kind}" aria-labelledby="role-files-${kind}">
    <h2 id="role-files-${kind}">${title}</h2>${hint}${content}</section>`;
}

function roleFiles(a, draftOverview = false) {
  return `<div class="stack role-files" data-files-for="${e(a.id)}">${roleFilePanel(a, "resume", draftOverview)}${roleFilePanel(a, "support")}</div>`;
}

export function overview(a) {
  const draft = !a.submitted && !a.packet;
  const packAction = draft ? "" : interviewPackButton(a.id);
  const recorded = Boolean(a.packet?.resume);
  let recordAction = "";
  if (recorded) recordAction = link("Quick Recall", "record/" + a.id, "", "recall");
  else if (!draft) {
    recordAction = a.packet || !a.draft_resume
      ? button("Record résumé sent", "record-sent-version", "", idAttr(a.id))
      : link(confirmResumeSentLabel, "materials/" + a.id, "", "resumes");
  }
  const submissionPanel = draft ? "" : `<section class="panel ${a.packet ? "archive" : "draft"}">
    <span class="eyebrow">${recorded ? "Confirmed submission" : "Submission logged · résumé pending"}</span>
    <h2>${e(a.packet?.resume?.label || "Submitted résumé unconfirmed")}</h2>
    <p>${e(a.packet?.note || a.draft_note || "No application note saved.")}</p>
    <div class="actions">${recorded ? link("Open submission", "record/" + a.id) : button("Record version", "record-sent-version", "", idAttr(a.id))}</div>
    </section>`;
  return (
    back("applications", "Applications") +
    heading(a.role, a.company + " · #" + a.code, packAction + recordAction) +
    `<div class="split"><div class="stack"><section class="panel"><div class="panel-title"><h2>Application file</h2>${badge(a)}</div><dl class="facts"><div><dt>Captured</dt><dd>${formatDay(a.created)}</dd></div><div><dt>Work arrangement</dt><dd>${e(a.work_mode)}</dd></div>${a.location ? "<div><dt>Location</dt><dd>" + e(a.location) + "</dd></div>" : ""}${a.submitted ? "<div><dt>Submitted</dt><dd>" + formatDay(a.submitted) + "</dd></div>" : ""}</dl><div class="actions">${a.posting ? (a.packet && !a.packet.posting ? button("View added posting", "read-supplemental") : button("View posting", "current-posting")) : button("Add saved posting", "supplement-posting")}${a.packet ? link("Edit working draft", "materials/" + a.id) : ""}</div></section>
 ${roleFiles(a, draft)}<section class="panel"><div class="panel-title"><h2>Interview rounds & prep</h2>${a.submitted && a.stage !== "result" ? button("Add round", "add-interview") + (!a.packet ? button("Schedule prep", "add-prep") : "") : ""}</div>${eventList(a)}</section></div>
 <aside class="stack">${submissionPanel}
 <div class="panel"><h2>Manage application</h2><div class="actions">${button("Edit application details", "edit-application")}${a.submitted ? button("Update stage", "change-stage") : ""}${button("Delete application", "delete-app", "quiet danger", idAttr(a.id), "trash")}</div></div></aside></div>`
  );
}
function versionCard(v, selectedId, canDrag) {
  const chosen = v.id === selectedId;
  const kind = v.filename ? (v.format === "docx" ? "DOCX" : "PDF") : "Text";
  return `<article class="version panel ${chosen ? "chosen" : ""}" ${canDrag ? 'draggable="true" data-drag-version="' + e(v.id) + '"' : ""}>
    <div class="version-top"><span class="eyebrow">${kind} version</span>${icon("resumes")}</div>
    <h3>${e(v.label)}</h3><p class="excerpt">${e(v.content || v.filename)}</p>
    ${versionSavedAt(v.created)}${versionUsage(v)}
    <div class="actions">${button("Preview", "resume", "", idAttr(v.id))}${button(chosen ? "Selected" : "Use version", "choose-resume", chosen ? "soft" : "", idAttr(v.id))}</div></article>`;
}

export function materials(a, versions, data = null, query = "", pickLibrary = false) {
  const libraryOnly = pickLibrary && !a.packet && !a.submitted;
  const selected = versions.find((v) => v.id === a.draft_resume);
  const cards = versions.length
    ? '<div class="version-grid compact">' + versions.map((v) => versionCard(v, a.draft_resume, !libraryOnly)).join("") + "</div>"
    : query ? empty("No matching versions", "Try another version name.", "", "resumes")
    : libraryOnly ? empty("Your résumé library is empty", "You can upload a file from the application.", "", "resumes")
    : empty("Choose a résumé to send", "Add a PDF, DOCX or text version to your library.", "", "resumes");
  if (libraryOnly) {
    return back("application/" + a.id, "Application file") +
      heading("Choose from résumé library", a.company + " · " + a.role) +
      versionTools(data, query) + cards;
  }
  let selectionHint = "Select a version or drop it here.";
  if (selected) {
    selectionHint = a.packet
      ? "Selected for this working draft. The submitted copy is on file."
      : "Selected for this application.";
  }
  return (
    fileHeader(a, "Application materials", 1) +
    versionTools(data, query) +
    `<div class="split"><section><div class="section-head"><h2>Résumé library</h2>${button(addToResumeLibraryLabel, "upload")}</div>${cards}</section><div class="stack"><aside class="panel draft" id="drop-resume"><span class="eyebrow">Application folder · #${e(a.code)}</span><h2>${e(selected?.label || "Choose a version")}</h2><p class="muted">${selectionHint}</p><div class="actions">${data?.total > 1 || query || versions.length > 1 ? link("Compare versions", "compare/" + a.id) : ""}${selected ? link("Continue to your angle", "angle/" + a.id, "primary") : ""}</div></aside>${roleFiles(a)}</div></div>`
  );
}

export function angle(a, versions) {
  const v = versions.find((x) => x.id === a.draft_resume);
  if (!v) return materials(a, versions);
  return (
    fileHeader(a, "Your angle", 2) +
    `<div class="split"><form class="panel form" data-form="angle" data-angle-id="${e(a.id)}"><label>Why this version for this role? <span class="muted">Optional</span><textarea name="note" maxlength="3500" rows="6" placeholder="Write a sentence you’ll want to remember when they call.">${e(a.draft_note)}</textarea></label>${submit("Save & review")}</form><aside class="panel draft"><span class="eyebrow">In your folder</span><h2>${e(v.label)}</h2>${button("Preview version", "resume", "", idAttr(v.id))}</aside></div>`
  );
}
export function review(a, versions) {
  const v = versions.find((x) => x.id === a.draft_resume);
  if (!v) return materials(a, versions);
  const url = safeURL(a.source);
  const exit = button("Save & exit", "save-exit-review");
  const confirmation = a.packet?.resume
    ? `<h2>Résumé sent</h2><p>${e(a.packet.resume.label)} was submitted on ${formatDay(a.submitted)}.</p><div class="actions">${link("View submitted résumé record", "record/" + a.id, "primary")}${exit}</div>`
    : `<h2>Record what you sent</h2><p class="muted">After you apply with the employer, confirm the résumé you sent. ApplySpace keeps this version even if you upload a newer one.</p>${url ? '<a class="source-link" target="_blank" rel="noreferrer" href="' + e(url) + '">Open original posting</a>' : ""}<form class="form" data-form="lock"><label>Date submitted<input type="date" name="applied" value="${e(a.submitted ?? a.draft_review_date ?? localDay())}" ${a.submitted ? "readonly" : ""} max="${localDay()}" required></label><label class="check"><input type="checkbox" name="confirm" required> I submitted this résumé for this role.</label><div class="actions">${submit(confirmResumeSentLabel)}${exit}</div></form>`;
  return (
    fileHeader(a, a.packet ? "Review working draft" : "Review résumé", 3) +
    `<div class="split"><section class="panel"><span class="eyebrow">${a.packet ? "Working résumé" : "Selected résumé"}</span>${paper(v.label, v.content, v.filename)}<div class="actions">${button("Preview résumé", "resume", "", idAttr(v.id))}${fileDownload(v)}${a.posting ? button("Saved posting", "posting") : ""}</div><hr><span class="eyebrow">Your note</span><p class="quote">${e(a.draft_note || "No note saved.")}</p></section><aside class="panel">${confirmation}</aside></div>`
  );
}
export function recallRecord(a) {
  if (!a.packet) return overview(a);
  const previousNames = submissionNameChanges(a)
    .map((line) => `<p class="faint">${e(line)}</p>`)
    .join("");
  const p = a.packet,
    next =
      a.stage !== "result" &&
      a.events.find((x) => x.status === "scheduled" && x.ends >= Date.now());
  const resumeSummary = p.resume
    ? `<span class="lock-label">${icon("lock")} As submitted</span><h2>${e(p.resume.label)}</h2><p>${e((p.resume.content || "").split("\n").find(Boolean)?.slice(0, 220) || p.resume.filename)}</p>${a.draft_resume !== p.resume.id ? '<p class="faint">Your working draft uses a different version.</p>' : ""}`
    : '<p class="muted">No résumé version recorded for this submission.</p>';
  const resumeAction = p.resume
    ? button("View submitted résumé", "submitted-resume", "primary")
    : button("Record version", "record-sent-version", "primary", idAttr(a.id));
  return (
    back("recall", "Quick Recall") +
    `<div class="record-bar"><div>${icon("recall")} <strong>${e(a.role)}</strong><span>${e(a.company)} · #${e(a.code)}</span></div><div class="actions">${interviewPackButton(a.id)}${link("Switch role", "recall")}</div></div><div class="recall-layout"><section class="panel archive reading"><div class="archive-row"><span class="eyebrow">The role</span><div><h2>${e(a.role)}</h2><p>${e(a.company)} · #${e(a.code)} · Submitted ${formatDay(p.applied)}</p>${previousNames}</div></div><div class="archive-row"><span class="eyebrow">What you sent</span><div>${resumeSummary}</div></div><div class="archive-row"><span class="eyebrow">Why, in your words</span><blockquote>${e(p.note || "No note saved for this application.")}</blockquote></div></section><aside class="panel soft"><span class="eyebrow">Next step</span>${badge(a)}<h2>${e(next?.title || "Application status")}</h2><p>${next ? formatDay(next.starts) + " · " + formatTime(next.starts) : e(outcomes[a.outcome] || stages[a.stage])}</p><div class="actions">${link("Interview brief", "brief/" + a.id)}</div></aside></div><section class="posting"><span class="eyebrow">${p.originalPosting ? "From your reviewed posting" : "From the saved posting"} · ${formatDay(p.captured)}</span><p>${e((p.posting || "").slice(0, 320) || "No job description was on file when you confirmed the résumé you sent.")}${p.posting?.length > 320 ? "…" : ""}</p></section><div class="actions">${resumeAction}${p.posting ? button("View saved posting", "posting") : a.posting ? button("View added posting", "read-supplemental") : button("Add saved posting", "supplement-posting")}${link("Application file", "application/" + a.id)}</div>${roleFiles(a)}`
  );
}
const sourceLabels = {
  resume: "Submitted résumé",
  posting: "Saved job posting",
  note: "Original note",
  transcript: "Verified PDF text",
  personal: "Your observation",
};
export function brief(a, session) {
  if (!a.packet?.resume) return overview(a);
  const postingLabel = a.packet.originalPosting
    ? "Reviewed posting"
    : "Saved posting";
  function card(p) {
    const sourceLabel =
      p.source === "posting"
        ? postingLabel
        : sourceLabels[p.source] || "Your point";
    return `<article class="point"><div class="point-meta"><span class="tag">${e(p.origin === "ai" ? "AI draft" : sourceLabel)}</span><small>${e(p.status)}</small></div><p>${e(p.text)}</p><div class="actions">${p.quote ? button("Check source", "point-source", "quiet", idAttr(p.id)) : ""}${button("Edit", "edit-point", "quiet", idAttr(p.id))}${p.status !== "added" ? button("Add to brief", "accept-point", "", idAttr(p.id)) : ""}${p.status !== "dismissed" ? button(p.status === "added" ? "Remove from brief" : "Dismiss", "dismiss-point", "quiet", idAttr(p.id)) : ""}</div></article>`;
  }
  const included = a.points.filter((p) => p.status === "added"),
    rest = a.points.filter((p) => p.status !== "added");
  return (
    back("record/" + a.id, "Submitted record") +
    heading(
      "Interview brief",
      a.company + " · " + a.role + " · #" + a.code,
      interviewPackButton(a.id) + (a.stage !== "result"
        ? button("Schedule prep", "add-prep")
        : ""),
    ) +
    `<div class="split"><div class="stack"><section class="panel"><div class="panel-title"><h2>My talking points</h2>${button("Add talking point", "add-point")}</div>${included.map(card).join("") || '<p class="muted">Choose a line from the posting or résumé to build your first talking point.</p>'}</section>${session.aiEnabled || rest.length ? `<section class="panel draft"><h2>Draft points</h2>${session.aiEnabled ? button("Draft from submitted sources", "generate") : ""}${rest.map(card).join("")}</section>` : ""}</div><aside class="stack"><div class="panel archive"><span class="eyebrow">Note at submission</span><p class="quote">${e(a.packet.note || "No note saved.")}</p></div><div class="panel"><h2>Source materials</h2><div class="actions">${button("Submitted résumé", "submitted-resume")}${button(postingLabel, "posting")}</div></div></aside></div>`
  );
}

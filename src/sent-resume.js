import { api, button, e, formatDay, submit } from "./ui.js";
import { documentView } from "./documents.js";

export function submissionContext(app) {
  return `<p><strong>${e(app.company)}</strong> · ${e(app.role)}${app.submitted ? " · Submitted " + e(formatDay(app.submitted)) : ""}</p>`;
}

export function sentDocument(app) {
  const resume = app.packet.resume;
  const content = resume.content || app.resumeTranscript || "";
  const canOpenFile = Boolean(resume.id && resume.filename);
  const preview = documentView(
    { ...resume, content, filename: canOpenFile ? resume.filename : "",
      format: resume.format || (/\.docx$/i.test(resume.filename) ? "docx" : "pdf") },
    { locked: true, transcribedLater: Boolean(!resume.content && app.resumeTranscript) },
  );
  const download = !canOpenFile && content ? button("Download résumé text", "download-sent-text") : "";
  return submissionContext(app) + preview + download;
}

export function downloadSentText(modal) {
  const doc = modal.querySelector(".document-reader");
  const text = doc?.querySelector(".source-text")?.textContent;
  if (!text) return;
  const url = URL.createObjectURL(new Blob([text], {type:"text/plain;charset=utf-8"}));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = (doc.dataset.label || "Résumé").replace(/[<>:"/\\|?*\x00-\x1f]/g, "-") + ".txt";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function findVersions(q = "", page = 1) {
  return api("resumes", { params: { kind: "resume", q, page, limit: 24 } });
}

function choiceLabel(version) {
  const filename = version.filename && version.filename !== version.label ? " · " + version.filename : "";
  return version.label + filename + (version.created ? " · " + formatDay(version.created) : "");
}

function versionOptions(results, selected) {
  const versions = [...results.items];
  if (selected && !versions.some(v => v.id === selected.id)) versions.unshift(selected);
  return '<option value="">Choose the version you sent</option>' + versions.map(v =>
    `<option value="${e(v.id)}"${v.id === selected?.id ? " selected" : ""}>${e(choiceLabel(v))}</option>`).join("");
}

function pages(results) {
  if (results.pages < 2) return "";
  const control = (label, page, disabled) => `<button type="button" class="btn" data-version-page="${page}"${disabled ? " disabled" : ""}>${label}</button>`;
  return control("Previous", results.page - 1, results.page === 1) +
    `<span>${results.page} / ${results.pages}</span>` +
    control("Next", results.page + 1, results.page === results.pages);
}

export function recordSentForm(app, results, selected) {
  const add = button("Add a résumé version", "add-sent-version", "", 'data-id="' + e(app.id) + '"');
  if (!results.total) return submissionContext(app) +
    `<p>Your résumé library is empty. Add the file or text you sent to ${e(app.company)}.</p><div class="actions">${add}</div>`;
  const search = results.pages > 1
    ? '<label>Find a version<input type="search" data-version-search maxlength="180" placeholder="Search by version or filename"></label>' : "";
  return `<form class="form" data-form="record-sent-version" data-id="${e(app.id)}" data-revision="${e(app.revision)}">
    ${submissionContext(app)}${search}
    <label>Submitted version<select name="resumeId" required>${versionOptions(results, selected)}</select></label>
    <div class="actions" data-version-pages>${pages(results)}</div><span class="muted" role="status" data-version-status></span>
    <small>This version will stay with the application after you confirm.</small>
    <div class="actions">${submit("Confirm version")}${add}</div></form>`;
}

export function mountSentSearch(form, onError) {
  const input = form?.querySelector("[data-version-search]");
  if (!input) return;
  const select = form.elements.resumeId;
  const status = form.querySelector("[data-version-status]");
  const pager = form.querySelector("[data-version-pages]");
  let request = 0, timer;
  async function refresh(page, ticket) {
    try {
      const results = await findVersions(input.value, page);
      if (ticket !== request || !form.isConnected) return;
      const choice = select.selectedOptions[0];
      const selected = choice?.value ? { id: choice.value, label: choice.textContent } : null;
      select.innerHTML = versionOptions(results, selected);
      const previousControl = document.activeElement;
      pager.innerHTML = pages(results);
      if (previousControl?.hasAttribute("data-version-page"))
        (pager.querySelector("button:not(:disabled)") || select).focus();
      status.textContent = results.total ? "" : "No matching versions.";
    } catch (err) {
      if (ticket === request && form.isConnected) onError(err, form);
    }
  }
  input.addEventListener("input", () => {
    const ticket = ++request;
    clearTimeout(timer);
    timer = setTimeout(() => refresh(1, ticket), 180);
  });
  pager.addEventListener("click", event => {
    const target = event.target.closest("[data-version-page]");
    if (!target) return;
    clearTimeout(timer);
    void refresh(Number(target.dataset.versionPage), ++request);
  });
}

import { api, back, e, heading } from "./ui.js";

const base = (id) => "resumes/" + encodeURIComponent(id);
const fileUrl = (id) => "/api/" + base(id) + "/file";

function wordPreview(v) {
  return `<h3>Word text preview</h3>
    <div data-word-preview="pending">
      <p class="muted" role="status" data-word-status>Loading preview…</p>
      <p class="source-text" data-word-text hidden></p>
      <button class="btn" type="button" data-word-retry hidden>Retry preview</button>
    </div>
    <div class="actions"><a class="btn" href="${fileUrl(v.id)}" download>Download DOCX</a><span class="muted">${e(v.filename)}</span></div>`;
}

async function loadWordPreview(panel) {
  const doc = panel.closest("[data-document]");
  const status = panel.querySelector("[data-word-status]");
  const retry = panel.querySelector("[data-word-retry]");
  panel.dataset.wordPreview = "loading";
  retry.hidden = true;
  status.textContent = "Loading preview…";
  try {
    const result = await api(base(doc.dataset.document) + "/preview-text");
    if (!panel.isConnected) return;
    const text = panel.querySelector("[data-word-text]");
    text.textContent = result.content;
    text.hidden = !result.content;
    const input = doc.querySelector("[data-doc-text]");
    // defaultValue leaves any edits made while the preview was loading intact.
    if (input) input.defaultValue = result.content;
    if (!result.content) {
      status.textContent = "No readable body text. Download the original to view images and layout.";
    } else if (result.truncated) {
      status.textContent = "Preview shows the first 24,000 characters. Download the original for the full document.";
    } else {
      status.textContent = "Text from the original DOCX.";
    }
    panel.dataset.wordPreview = "ready";
  } catch {
    if (!panel.isConnected) return;
    status.textContent = "Preview unavailable. Retry or download the original.";
    retry.hidden = false;
    panel.dataset.wordPreview = "failed";
  }
}

export function loadWordPreviews(container) {
  for (const panel of container.querySelectorAll('[data-word-preview="pending"]'))
    void loadWordPreview(panel);
}

export function documentView(
  v,
  { locked = false, transcribedLater = false, showType = true } = {},
) {
  if (!v) return '<p class="notice">No résumé recorded.</p>';
  const kind = v.kind || "resume";
  const title = e(v.label || v.filename);
  const word = v.format === "docx";
  const preview = word ? wordPreview(v) : v.filename
    ? `<iframe width="100%" height="380" title="PDF preview: ${title}" src="${fileUrl(v.id)}?preview=1"></iframe>
    <div class="actions"><a class="btn" href="${fileUrl(v.id)}?preview=1" target="_blank" rel="noopener">Open PDF</a><a class="btn" href="${fileUrl(v.id)}" download>Download PDF</a></div>`
    : "";
  const verifiedText = v.content ? `<p class="source-text">${e(v.content)}</p>` : "";
  const content = verifiedText
    ? word && !locked
      ? `<details><summary>Verified text for interview quotes</summary>${verifiedText}</details>`
      : `<h3>${transcribedLater ? "Document text verified after submission" : v.filename ? "Verified résumé text" : "Résumé text"}</h3>${verifiedText}`
    : v.filename && kind === "resume"
      ? `<details data-doc-text-panel><summary>${word ? "Verify text for interview quotes" : "Add verified document text"}</summary><p>Check the wording against the original file before confirming it for interview quotes.</p>${word ? "" : '<button class="btn" type="button" data-doc-extract>Read text from file</button>'}<label class="field-label">Document text<textarea data-doc-text maxlength="24000" rows="6" placeholder="Read or paste text from the file"></textarea></label><label class="check"><input type="checkbox" data-doc-verified> I checked this wording against the file.</label><button type="button" class="btn primary" data-doc-confirm>Confirm text</button></details>`
      : "";
  const typeAction =
    !locked && showType && v.filename
      ? `<details><summary>File type</summary><p>${kind === "support" ? "Supporting document" : "Résumé"}</p><button class="btn" type="button" data-doc-kind="${kind === "support" ? "resume" : "support"}">${kind === "support" ? "Move to résumés" : "Move to supporting documents"}</button></details>`
      : "";
  return `<section class="stack document-reader" data-document="${e(v.id)}" data-locked="${locked ? 1 : 0}" data-label="${title}" data-filename="${e(v.filename || "")}" data-format="${word ? "docx" : "pdf"}" data-kind="${e(kind)}" data-show-type="${showType ? 1 : 0}"><h2>${title}</h2>${preview}${content}${typeAction}${!locked && showType ? `<details><summary>Rename version</summary><label>Version name<input data-doc-name maxlength="120" value="${title}"></label><button class="btn" type="button" data-doc-rename>Save name</button></details>` : ""}<p class="muted file-progress" role="status" data-doc-status></p></section>`;
}

function choices(side) {
  return `<label class="field-label">Search ${side} résumé<input type="search" data-doc-search></label>
    <label class="field-label">${side === "left" ? "First résumé" : "Second résumé"}<select data-doc-options></select></label>
    <div class="actions" data-doc-pages></div><span role="status" class="muted" data-doc-search-status></span>`;
}

function sideHtml(side, v) {
  return `<section class="panel stack" data-doc-side="${side}" data-version="${e(v.id)}" data-current-label="${e(v.label)}">${choices(side)}<div data-doc-read>${documentView(v, { showType: false })}</div><button type="button" class="btn primary" data-doc-use>Use this version</button></section>`;
}

function showOptions(side, data, otherId) {
  const select = side.querySelector("[data-doc-options]"),
    results = data.items.filter((v) => v.id !== otherId);
  const opts = new Map([
    [side.dataset.version, side.dataset.currentLabel],
    ...results.map((v) => [v.id, v.label]),
  ]);
  select.innerHTML = Array.from(
    opts,
    ([id, label]) => `<option value="${e(id)}">${e(label)}</option>`,
  ).join("");
  select.value = side.dataset.version;
  const pages = side.querySelector("[data-doc-pages]");
  pages.innerHTML =
    data.pages > 1
      ? `<button type="button" class="btn" data-doc-page="${data.page - 1}" ${data.page <= 1 ? "disabled" : ""}>Previous</button><span>${data.page} / ${data.pages}</span><button type="button" class="btn" data-doc-page="${data.page + 1}" ${data.page >= data.pages ? "disabled" : ""}>Next</button>`
      : "";
  side.querySelector("[data-doc-search-status]").textContent =
    data.total === 0 ? "No matching versions." : "";
  side.dataset.page = String(data.page);
}

export async function documentCompare(a, initialVersions = []) {
  const firstPage = await api("resumes", {
    params: { limit: 12, kind: "resume" },
  });
  const available = new Map(
    [...initialVersions, ...firstPage.items]
      .filter((v) => v.kind !== "support")
      .map((v) => [v.id, v]),
  );
  const first = available.get(a.draft_resume) || firstPage.items[0];
  const second =
    firstPage.items.find((v) => v.id !== first?.id) ||
    Array.from(available.values()).find((v) => v.id !== first?.id);
  const header =
    back("materials/" + a.id, "Application materials") +
    heading("Compare résumés", a.company + " · " + a.role);
  if (!first || !second)
    return (
      header + '<p class="notice">Add two résumé versions to compare them.</p>'
    );
  const holder = document.createElement("div");
  holder.className = "columns";
  holder.setAttribute("data-doc-compare", a.id);
  holder.innerHTML = sideHtml("left", first) + sideHtml("right", second);
  for (const side of holder.children) {
    showOptions(
      side,
      firstPage,
      side.dataset.version === first.id ? second.id : first.id,
    );
    // The returned markup is assigned to innerHTML by the route renderer.
    for (const opt of side.querySelectorAll("option"))
      opt.toggleAttribute("selected", opt.value === side.dataset.version);
  }
  return header + holder.outerHTML;
}

export function mountDocumentTools({ onChoose, onChanged, onError }) {
  const requestSequence = new WeakMap(),
    timers = new WeakMap();
  const counterpart = (s) =>
    Array.from(s.parentElement.querySelectorAll("[data-doc-side]")).find(
      (v) => v !== s,
    );
  async function refreshOptions(side, page = 1) {
    const token = Symbol();
    requestSequence.set(side, token);
    const data = await api("resumes", {
      params: {
        q: side.querySelector("[data-doc-search]").value,
        kind: "resume",
        page,
        limit: 12,
      },
    });
    if (side.isConnected && requestSequence.get(side) === token)
      showOptions(side, data, counterpart(side).dataset.version);
  }
  document.addEventListener("input", (ev) => {
    if (!ev.target.matches("[data-doc-search]")) return;
    const side = ev.target.closest("[data-doc-side]");
    requestSequence.set(side, Symbol());
    clearTimeout(timers.get(side));
    timers.set(
      side,
      setTimeout(
        () => refreshOptions(side).catch((err) => onError(err, side)),
        180,
      ),
    );
  });
  document.addEventListener("change", async (ev) => {
    if (!ev.target.matches("[data-doc-options]")) return;
    const side = ev.target.closest("[data-doc-side]"),
      selected = ev.target.value,
      other = counterpart(side);
    try {
      const v = await api(base(selected));
      if (!side.isConnected || ev.target.value !== selected) return;
      side.dataset.version = v.id;
      side.dataset.currentLabel = v.label;
      side.querySelector("[data-doc-read]").innerHTML = documentView(v, {
        showType: false,
      });
      loadWordPreviews(side);
      if (other) await refreshOptions(other, Number(other.dataset.page) || 1);
    } catch (err) {
      onError(err, side);
    }
  });
  document.addEventListener("click", async (ev) => {
    const retry = ev.target.closest("[data-word-retry]");
    if (retry) {
      void loadWordPreview(retry.closest("[data-word-preview]"));
      return;
    }
    const control = ev.target.closest(
      "[data-doc-use],[data-doc-page],[data-doc-extract],[data-doc-confirm],[data-doc-kind],[data-doc-rename]",
    );
    if (!control || control.disabled) return;
    const side = control.closest("[data-doc-side]"),
      doc = control.closest("[data-document]"),
      host = doc || side;
    host.querySelector(".inline-error")?.remove();
    control.disabled = true;
    try {
      if (control.hasAttribute("data-doc-use")) {
        await onChoose(side.dataset.version);
        return;
      }
      if (control.hasAttribute("data-doc-page")) {
        await refreshOptions(side, Number(control.dataset.docPage));
        return;
      }
      const id = doc.dataset.document,
        status = doc.querySelector("[data-doc-status]");
      if (control.hasAttribute("data-doc-rename")) {
        await api(base(id), {method:"PATCH",data:{label:doc.querySelector("[data-doc-name]").value, previousLabel:doc.dataset.label}});
        await onChanged("rename");
      } else if (control.hasAttribute("data-doc-extract")) {
        const input = doc.querySelector("[data-doc-text]");
        if (input.value.trim()) {
          status.textContent =
            "Clear the existing text before reading from the file again.";
          return;
        }
        status.textContent = "Reading document…";
        const result = await api(base(id) + "/extract", {
          method: "POST",
          data: {},
        });
        if (!input.value.trim()) input.value = result.content;
        input.focus();
        status.textContent = result.content
          ? result.truncated
            ? "The available text exceeds the size limit. Check the included excerpt."
            : "Check the extracted wording before confirming."
          : "No selectable text was found. Paste the text from your original document.";
      } else if (control.hasAttribute("data-doc-confirm")) {
        const input = doc.querySelector("[data-doc-text]");
        if (
          !input.value.trim() ||
          !doc.querySelector("[data-doc-verified]").checked
        ) {
          status.textContent =
            "Enter the text and confirm you checked it against the file.";
          return;
        }
        const result = await api(base(id) + "/transcript", {
          method: "PATCH",
          data: { content: input.value, confirmed: true },
        });
        const locked = doc.dataset.locked === "1";
        const container = doc.parentElement;
        doc.outerHTML = documentView(
          {
            id,
            label: doc.dataset.label,
            filename: doc.dataset.filename, format: doc.dataset.format,
            kind: doc.dataset.kind,
            content: result.content,
          },
          {
            locked,
            transcribedLater: locked,
            showType: doc.dataset.showType === "1",
          },
        );
        loadWordPreviews(container);
        await onChanged("transcript");
      } else {
        await api(base(id) + "/kind", {
          method: "PATCH",
          data: { kind: control.dataset.docKind },
        });
        await onChanged("kind");
      }
    } catch (err) {
      if (host.isConnected) onError(err, host);
    } finally {
      control.disabled = false;
    }
  });
}

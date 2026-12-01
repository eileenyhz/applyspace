import { api, button, e, HttpError, resumePdf, safeURL, saveDownload } from "./ui.js";

export function interviewPackButton(applicationId, invitationId = "") {
  return button("Interview prep pack", "interview-pack", "",
    'data-app="' + e(applicationId) + '" data-invite="' + e(invitationId) + '"');
}

function sourcesMarkup(sections) {
  return sections.map((section) => {
    const url = section.id === "LINK" && section.availability === "available" && safeURL(section.text);
    const source = url
      ? `<p class="source-text"><a href="${e(url)}" target="_blank" rel="noreferrer">Open saved job posting</a><br>${e(url)}</p>`
      : `<p class="source-text">${e(section.text)}</p>`;
    return `<details><summary>${e(section.title)}</summary>${source}</details>`;
  }).join("");
}
function packContents(pack, invitationId) {
  const missing = pack.sections.filter((section) => section.availability === "missing");
  return `<p class="pack-role"><strong>${e(pack.company)}</strong> · ${e(pack.role)} · #${e(pack.code)}</p>
    <p>Attach this PDF to your chosen AI chat, then paste the prompt. The PDF also includes a copy of the prompt.</p>
    ${missing.length ? `<p class="notice"><strong>Missing from this record</strong><br>${e(missing.map((section) => section.title).join(", "))}</p>` : ""}
    <div class="pack-controls">
      ${pack.resumeFile ? `<label class="check"><input type="checkbox" name="includeResume" checked><span>Append original résumé pages <strong>${e(pack.resumeFile.filename)}</strong><small>Uncheck to omit these pages. Any saved résumé text stays in the pack.</small></span></label>` : ""}
      ${invitationId ? '<label class="check"><input type="checkbox" name="includeInvitation"><span>Include full invitation message<small>May include contact details or meeting links.</small></span></label>' : ""}
    </div>
    <details class="pack-sources"><summary>Review sources and prompt</summary>
      <div data-pack-sources>${sourcesMarkup(pack.sections)}</div>
      <label>AI prompt<textarea readonly rows="6" data-pack-prompt>${e(pack.prompt)}</textarea></label>
    </details>
    <div class="actions">${button("Download PDF", "pack-download", "primary")}${button("Copy prompt", "pack-copy")}</div>
    <p class="pack-status" role="status" aria-live="polite"></p>`;
}

export async function openInterviewPack(openModal, modal, applicationId, invitationId = "") {
  const path = "applications/" + encodeURIComponent(applicationId) + "/interview-pack";
  openModal("Interview prep pack",
    '<section class="export-pack"><p role="status">Loading your submission record…</p></section>');
  const panel = modal.querySelector(".export-pack");
  const visible = () => panel.isConnected && modal.open;
  const load = (full = false) => api(path, {
    params: { invitationId, includeInvitation: full ? "1" : "" },
  });
  let pack;
  try {
    pack = await load();
  } catch (error) {
    if (!visible()) return;
    const message = error instanceof HttpError ? error.message : "Could not load your submission record.";
    panel.innerHTML = '<p role="alert">' + e(message) + '</p><div class="actions">' +
      interviewPackButton(applicationId, invitationId) + "</div>";
    panel.querySelector("button").textContent = "Try again";
    return;
  }
  if (!visible()) return;
  panel.innerHTML = packContents(pack, invitationId);
  const status = panel.querySelector(".pack-status");
  const controls = Array.from(panel.querySelectorAll("input, button"));
  const includeResume = panel.querySelector('[name="includeResume"]');
  const includeInvitation = panel.querySelector('[name="includeInvitation"]');
  const prompt = panel.querySelector("[data-pack-prompt]");
  const download = panel.querySelector('[data-act="pack-download"]');
  const copy = panel.querySelector('[data-act="pack-copy"]');
  function busy(value) {
    for (const control of controls) control.disabled = value;
    panel.setAttribute("aria-busy", String(value));
  }
  function setStatus(message, isError = false) {
    status.classList.toggle("inline-error", isError);
    status.textContent = message;
  }
  includeInvitation?.addEventListener("change", async () => {
    busy(true);
    setStatus("Updating invitation details…");
    try {
      const updated = await load(includeInvitation.checked);
      if (!visible()) return;
      pack = updated;
      const sourceList = panel.querySelector("[data-pack-sources]");
      sourceList.innerHTML = sourcesMarkup(pack.sections);
      prompt.value = pack.prompt;
      setStatus(includeInvitation.checked ? "Full invitation included." : "Invitation summary included.");
    } catch (error) {
      if (!visible()) return;
      includeInvitation.checked = !includeInvitation.checked;
      setStatus(error instanceof HttpError ? error.message : "Could not update invitation details. Try again.", true);
    } finally {
      busy(false);
    }
  });
  copy.addEventListener("click", async (event) => {
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(pack.prompt);
      if (visible()) setStatus("Prompt copied. Attach the downloaded PDF in your AI chat.");
    } catch {
      if (!visible()) return;
      panel.querySelector(".pack-sources").open = true;
      prompt.focus();
      prompt.select();
      setStatus("Prompt selected. Use your device’s Copy command.");
    }
  });
  download.addEventListener("click", async (event) => {
    event.stopPropagation();
    busy(true);
    setStatus("Preparing your PDF…");
    try {
      const [{ renderInterviewPack }, original] = await Promise.all([
        import("/pack-pdf.js"),
        includeResume?.checked ? resumePdf(pack.resumeFile.id) : null,
      ]);
      if (!visible()) return;
      const bytes = await renderInterviewPack(pack, original ? new Uint8Array(await original.arrayBuffer()) : undefined);
      if (!visible()) return;
      saveDownload(new Blob([bytes], { type: "application/pdf" }), pack.filename);
      setStatus("Download started. You can now attach the PDF to your AI chat.");
    } catch (error) {
      if (!visible()) return;
      setStatus(error instanceof Error && error.message ? error.message : "Could not build the PDF. Try again.", true);
      if (includeResume?.checked) {
        status.append(" ");
        const separate = document.createElement("button");
        separate.type = "button";
        separate.className = "text-link";
        separate.textContent = "Download résumé separately";
        separate.addEventListener("click", async () => {
          separate.disabled = true;
          try {
            const file = await resumePdf(pack.resumeFile.id);
            if (visible()) saveDownload(file, pack.resumeFile.filename);
          } catch (problem) {
            if (visible()) setStatus(problem instanceof HttpError ? problem.message : "Could not download the original résumé.", true);
          } finally {
            separate.disabled = false;
          }
        });
        status.append(separate);
      }
    } finally {
      busy(false);
    }
  });
}

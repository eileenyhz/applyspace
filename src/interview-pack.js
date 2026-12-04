import { api, button, e, HttpError, resumePdf, safeURL, saveDownload } from "./ui.js";

export function interviewPackButton(applicationId, invitationId = "") {
  return button(
    "Interview prep pack",
    "interview-pack",
    "primary prep-pack",
    'aria-haspopup="dialog" data-app="' + e(applicationId) + '" data-invite="' + e(invitationId) + '"',
    "download",
  );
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
function packDocuments(pack) {
  const resume = pack.resumeFile
    ? [{ ...pack.resumeFile, kind: "resume", sourceId: "RESUME" }] : [];
  return resume.concat((pack.supportingFiles || []).map(file => ({ ...file, kind: "support" })));
}

function documentChoices(files) {
  const supporting = files.filter(file => file.kind === "support");
  const resume = files.find(file => file.kind === "resume");
  return `${resume ? `<label class="check"><input type="checkbox" name="includeResume" data-pack-file value="${e(resume.id)}" checked><span>Submitted résumé <strong>${e(resume.filename)}</strong><small>Saved résumé text is always included.</small></span></label>` : ""}
    ${supporting.length ? `<fieldset><legend>Supporting documents</legend>
      <p>These files are attached to this role. Their submission status is unconfirmed.</p>
      ${supporting.map(file => `<label class="check"><input type="checkbox" name="includeSupport" data-pack-file value="${e(file.id)}" checked><span>${e(file.filename)}</span></label>`).join("")}</fieldset>` : ""}`;
}

function packContents(pack, invitationId, files) {
  const missing = pack.sections.filter((section) => section.availability === "missing");
  return `<p class="pack-role"><strong>${e(pack.company)}</strong> · ${e(pack.role)} · #${e(pack.code)}</p>
    <p>Download one PDF, attach it to your AI chat, and paste the interview prompt.</p>
    <label>Interview prompt<textarea readonly rows="3" data-pack-prompt>${e(pack.prompt)}</textarea></label>
    ${missing.length ? `<p class="notice"><strong>Missing from this record</strong><br>${e(missing.map((section) => section.title).join(", "))}</p>` : ""}
    <div class="pack-controls">
      ${files.some(f=>f.format==="docx") ? "<small>Word files are included as document text. Download the original for images and formatting.</small>" : ""}
      ${documentChoices(files)}
      ${invitationId ? '<label class="check"><input type="checkbox" name="includeInvitation"><span>Include full invitation message<small>May include contact details or meeting links.</small></span></label>' : ""}
    </div>
    <details class="pack-sources"><summary>Review saved evidence</summary>
      <div data-pack-sources>${sourcesMarkup(pack.sections)}</div>
    </details>
    <div class="actions">${button("Download PDF", "pack-download", "primary", "", "download")}${button("Copy prompt", "pack-copy")}</div>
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
  const files = packDocuments(pack);
  panel.innerHTML = packContents(pack, invitationId, files);
  const status = panel.querySelector(".pack-status");
  const controls = Array.from(panel.querySelectorAll("input, button"));
  const fileChoices = Array.from(panel.querySelectorAll("[data-pack-file]"));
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
      pack.sections = updated.sections;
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
      const { renderInterviewPack } = await import("/pack-pdf.js");
      if (!visible()) return;
      const selected = new Set(fileChoices.filter(choice => choice.checked).map(choice => choice.value));
      async function* selectedPages() {
        for (const file of files) {
          if (!visible()) return;
          if (!selected.has(file.id)) continue;
          setStatus("Adding " + file.filename + "…");
          try {
            const blob = await resumePdf(file.id);
            yield { ...file, bytes: new Uint8Array(await blob.arrayBuffer()) };
          } catch (error) {
            const failure = new Error("Could not read " + file.filename + ". " +
              (error instanceof HttpError ? error.message : "Try again or leave this file out."));
            failure.fileId = file.id;
            throw failure;
          }
        }
      }
      const bytes = await renderInterviewPack(pack, selectedPages());
      if (!visible()) return;
      saveDownload(new Blob([bytes], { type: "application/pdf" }), pack.filename);
      setStatus("Download started. You can now attach the PDF to your AI chat.");
    } catch (error) {
      if (!visible()) return;
      setStatus(error instanceof Error && error.message ? error.message : "Could not build the PDF. Try again.", true);
      const failedFile = files.find(file => file.id === error?.fileId);
      if (failedFile) {
        status.append(" ");
        const skip = document.createElement("button");
        skip.type = "button";
        skip.className = "text-link";
        skip.textContent = "Retry without this file";
        skip.addEventListener("click", () => {
          fileChoices.find(choice => choice.value === failedFile.id).checked = false;
          download.click();
        });
        status.append(skip, " ");
        const separate = document.createElement("button");
        separate.type = "button";
        separate.className = "text-link";
        separate.textContent = "Download original separately";
        separate.addEventListener("click", async () => {
          separate.disabled = true;
          try {
            const file = await resumePdf(failedFile.id);
            if (visible()) saveDownload(file, failedFile.filename);
          } catch (problem) {
            if (visible()) setStatus(problem instanceof HttpError ? problem.message : "Could not download the original file.", true);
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

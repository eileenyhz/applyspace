import {
  api,
  apiPath,
  HttpError,
  e,
  icon,
  heading,
  link,
  button,
  submit,
  back,
  stages,
  outcomes,
  options,
  paper,
  formatDay,
  formatTime,
  localDay,
  dateTimeLocal,
  safeURL,
} from "./ui.js";
import {
  shell,
  signedOut,
  applications,
  library,
  inbox,
  calendar,
  monday,
  shiftDays,
} from "./workspace.js";
import {
  capture,
  extractCapture,
  overview,
  materials,
  compare,
  angle,
  review,
  recallRecord,
  brief,
  fileDownload,
} from "./record.js";

const root = document.querySelector("#app"),
  modal = document.querySelector("#modal"),
  toast = document.querySelector("#toast");
const filterDefaults = () => ({
  q: "",
  stage: "all",
  due: false,
  sort: "updated",
  page: 1,
});
const filters = { applications: filterDefaults(), recall: filterDefaults() };
let session,
  active,
  versions = [],
  invitations = [],
  captureDraft = null,
  week = monday();
let sequence = 0,
  searchTimer,
  toastTimer,
  pickerSequence = 0,
  compareLeft = "",
  compareRight = "";
let pendingEvent = null;
const versionFilter = { q: "", page: 1 };
const route = () => {
  const [view, id] = location.hash.slice(1).split("/");
  return { view: view || "applications", id: id || "" };
};
const go = (path) => {
  if (location.hash === "#" + path) render();
  else location.hash = path;
};
function notify(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3800);
}
function openModal(title, html) {
  if (modal.open) modal.close();
  modal.innerHTML = `<header><h2 id="dialog-title">${e(title)}</h2><button type="button" class="icon-btn" data-act="close" aria-label="Close dialog">${icon("close")}</button></header><div class="dialog-body">${html}</div>`;
  modal.showModal();
}
function showError(err, form) {
  const message =
    err instanceof HttpError
      ? err.message
      : "Connection interrupted. Check your connection and try again.";
  const host =
    form || (modal.open ? modal.querySelector(".dialog-body") : null);
  if (host) {
    let node = host.querySelector(".inline-error");
    if (!node) {
      node = document.createElement("div");
      node.className = "inline-error";
      node.setAttribute("role", "alert");
      host.prepend(node);
    }
    node.textContent = message;
    if (err.status === 409) {
      const reload = document.createElement("button");
      reload.type = "button";
      reload.className = "text-link";
      reload.dataset.act = "reload";
      reload.textContent = "Reload record";
      node.append(" ", reload);
    }
  } else notify(message);
}
function setTitle(view) {
  const names = {
    applications: "Applications",
    record: "Quick Recall",
    recall: "Quick Recall",
    inbox: "Interview inbox",
    resumes: "Résumé library",
    calendar: "Prep calendar",
    brief: "Interview brief",
    capture: "Capture opportunity",
  };
  document.title = (names[view] || "Application file") + " · ApplySpace";
}
async function render({ preserveSearch = false } = {}) {
  const ticket = ++sequence,
    { view, id } = route();
  const focusId = preserveSearch ? document.activeElement?.id : null;
  const hadSearch = ["workspace-search", "version-search"].includes(focusId),
    cursor = hadSearch ? document.activeElement.selectionStart : 0;
  try {
    session = await api("session");
    if (ticket !== sequence) return;
    if (!session.signedIn) {
      root.innerHTML = signedOut(session);
      document.title = "Sign in · ApplySpace";
      return;
    }
    let html;
    if (view === "applications" || view === "recall") {
      const f = filters[view],
        r = await api("applications", {
          params: {
            ...f,
            due: f.due ? "1" : "",
            locked: view === "recall" ? "1" : "",
          },
        });
      if (ticket !== sequence) return;
      f.page = r.page;
      html = applications(r, f, view === "recall");
    } else if (view === "capture" || view === "capture-review")
      html = capture(captureDraft, view === "capture-review");
    else if (view === "resumes") {
      const data = await api("resumes", { params: versionFilter });
      if (ticket !== sequence) return;
      versions = data.items;
      html = library(versions, data, versionFilter.q);
    } else if (view === "inbox") {
      const data = await api("invitations");
      if (ticket !== sequence) return;
      invitations = data.items;
      html = inbox(invitations);
    } else if (view === "calendar") {
      const data = await api("events", {
        params: { from: week, to: shiftDays(week, 7) },
      });
      if (ticket !== sequence) return;
      html = calendar(data.items, week);
    } else if (
      id &&
      [
        "application",
        "materials",
        "angle",
        "compare",
        "review",
        "record",
        "brief",
      ].includes(view)
    ) {
      const needsVersions = [
        "materials",
        "angle",
        "compare",
        "review",
      ].includes(view);
      const [a, v] = await Promise.all([
        api("applications/" + encodeURIComponent(id)),
        needsVersions ? api("resumes", { params: versionFilter }) : null,
      ]);
      if (ticket !== sequence) return;
      if (v && a.draft_resume && !v.items.some((r) => r.id === a.draft_resume))
        v.items.push(await api("resumes/" + a.draft_resume));
      if (ticket !== sequence) return;
      active = a;
      if (v) versions = v.items;
      const views = {
        application: () => overview(a),
        materials: () => materials(a, versions, v, versionFilter.q),
        angle: () => angle(a, versions),
        compare: () => compare(a, versions, compareLeft, compareRight),
        review: () => review(a, versions),
        record: () => recallRecord(a),
        brief: () => brief(a, session),
      };
      html = views[view]();
    } else
      html = heading(
        "Page not found",
        "Choose a workspace section to continue.",
        link("Workspace", "applications"),
      );
    if (ticket !== sequence) return;
    root.innerHTML = shell(html, view, session);
    setTitle(view);
    if (hadSearch) {
      const input = document.getElementById(focusId);
      if (input) {
        input.focus();
        input.setSelectionRange(cursor, cursor);
      }
    }
  } catch (err) {
    if (ticket !== sequence) return;
    const message =
      err instanceof HttpError
        ? err.message
        : "Could not reach your workspace.";
    root.innerHTML = (
      session?.signedIn
        ? (content) => shell(content, view, session)
        : (content) => '<main class="auth-wrap">' + content + "</main>"
    )(
      heading(
        "Unable to open workspace",
        message,
        button("Retry", "reload") + link("Workspace", "applications"),
      ),
    );
  }
}
async function saveDraft(resumeId, note) {
  active = await api("applications/" + active.id + "/draft", {
    method: "POST",
    data: { resumeId, note, revision: active.revision },
  });
}
function uploadModal() {
  openModal(
    "Add résumé version",
    `<form class="form" data-form="upload"><label>Version name<input name="label" required maxlength="120" placeholder="e.g. Product résumé · v2"></label><label>PDF file <span class="muted">Up to 8 MB</span><input type="file" name="file" accept=".pdf,application/pdf"></label><label>Résumé text<textarea name="content" maxlength="24000" rows="6" placeholder="Paste your résumé or its key project descriptions"></textarea></label><p class="muted">Save a PDF, text, or both. Text lets you compare versions and cite project details.</p>${submit("Save version")}</form>`,
  );
}
async function attachRoleFile(zone, files) {
  const section = zone.closest("[data-files-for]");
  const app = active;
  if (
    !app ||
    section.dataset.filesFor !== app.id ||
    route().id !== app.id ||
    section.hasAttribute("aria-busy")
  )
    return;
  section.querySelector(".inline-error")?.remove();
  const input = zone.querySelector("[data-role-file]");
  const status = section.querySelector(".file-progress");
  const file = files[0];
  if (!file) return;
  section.setAttribute("aria-busy", "true");
  input.disabled = true;
  try {
    if (files.length !== 1)
      throw new HttpError(400, "Choose one PDF at a time.");
    if (!file.size || file.size > 8 * 1024 * 1024)
      throw new HttpError(400, "Choose a nonempty PDF up to 8 MB.");
    const body = new FormData();
    body.set("file", file);
    if (
      !app.packet &&
      !app.draft_resume &&
      section.querySelector('[name="select-draft-file"]')?.checked
    ) {
      body.set("selectDraft", "1");
      body.set("revision", String(app.revision));
    }
    status.textContent = "Attaching " + file.name + "…";
    await api("applications/" + encodeURIComponent(app.id) + "/files", {
      method: "POST",
      data: body,
    });
    if (route().id === app.id) {
      await render();
      notify(file.name + " attached");
    }
  } catch (error) {
    if (section.isConnected) showError(error, section);
  } finally {
    section.removeAttribute("aria-busy");
    status.textContent = "";
    input.disabled = false;
    input.value = "";
  }
}
function stageModal() {
  openModal(
    "Update hiring stage",
    `<form class="form" data-form="stage"><label>Stage<select name="stage" id="stage-select">${options(Object.fromEntries(Object.entries(stages).filter(([s]) => s !== "draft")), active.stage)}</select></label><label id="outcome" ${active.stage === "result" ? "" : "hidden"}>Outcome<select name="outcome">${options(outcomes, active.outcome)}</select></label>${submit("Save stage")}</form>`,
  );
}
function pointModal(p) {
  const sources = {
    personal: "Personal observation",
    posting: active.packet.originalPosting
      ? "Reviewed posting"
      : "Saved posting",
    ...(active.packet.resume.content ? { resume: "Submitted résumé" } : {}),
    ...(active.packet.note ? { note: "Original note" } : {}),
  };
  openModal(
    p ? "Edit talking point" : "Add talking point",
    `<form class="form" data-form="point" data-id="${e(p?.id || "")}">${p ? "" : `<label>Source<select name="source" id="point-origin">${options(sources, "personal")}</select></label><div id="point-reference" hidden><label>Exact source excerpt<textarea name="quote" maxlength="2500" rows="3"></textarea></label><details><summary>Read source</summary><p id="source-original" class="source-text"></p></details></div>`}<label>Your talking point<textarea name="text" rows="5" required maxlength="2500">${e(p?.text || "")}</textarea></label>${submit("Save talking point")}</form>`,
  );
}
function eventModal(app, kind, invite) {
  pendingEvent = { app, kind, invite };
  const soon = app.events?.find(
    (ev) =>
      ev.kind === "interview" &&
      ev.status === "scheduled" &&
      ev.starts > Date.now() + 3600000,
  );
  let start = Date.now() + 86400000;
  if (kind === "prep" && soon)
    start = Math.max(
      Date.now() + 900000,
      Math.min(start, soon.starts - 3600000),
    );
  openModal(
    kind === "prep" ? "Schedule prep" : "Add interview round",
    `<form class="form" data-form="event"><p class="context">${e(app.company)} · ${e(app.role)} · #${e(app.code)}</p><label>${kind === "prep" ? "Session title" : "Interview round"}<input name="title" required maxlength="160" value="${e(invite?.subject || (kind === "prep" ? "Interview preparation" : ""))}" placeholder="e.g. Round 2 – Hiring manager"></label><div class="form-pair"><label>Start time<input type="datetime-local" required name="starts" value="${dateTimeLocal(start)}"></label><label>Minutes<input type="number" name="minutes" min="5" max="480" step="1" required value="30"></label></div><p class="muted">${e(Intl.DateTimeFormat().resolvedOptions().timeZone)}</p>${kind === "interview" ? `<label>Contact<input name="contact" maxlength="160" value="${e(invite?.sender || "")}"></label><label class="check"><input type="checkbox" name="finalRound"> Final interview round</label>` : ""}<label>Notes <span class="muted">Optional</span><textarea name="note" maxlength="5000" rows="3"></textarea></label>${submit(kind === "prep" ? "Save prep session" : invite ? "Link invitation & save round" : "Save interview")}</form>`,
  );
}
let pickerKind = "prep",
  pickerInvite = null;
async function pickerResults(query) {
  const version = ++pickerSequence;
  const data = await api("applications", {
    params: { q: query, locked: "1", limit: 25 },
  });
  const node = document.querySelector("#pick-results");
  if (!node || version !== pickerSequence) return;
  const choices = data.items.filter((x) => x.stage !== "result");
  node.innerHTML = choices.length
    ? choices
        .map(
          (x) =>
            `<button type="button" class="pick" data-act="picked" data-id="${e(x.id)}"><strong>${e(x.company)} · ${e(x.role)}</strong><small>#${e(x.code)} · ${e(x.version)}</small></button>`,
        )
        .join("")
    : '<p class="notice">No matching active submissions. Lock an application first, or search for another role.</p>';
}
async function picker(kind, invite = null) {
  pickerKind = kind;
  pickerInvite = invite;
  openModal(
    "Choose the submitted application",
    `${invite ? '<div class="notice"><b>' + e(invite.subject) + "</b><p>" + e(invite.body) + "</p></div>" : ""}<label class="field-label">Company, role or ID<input id="app-picker" type="search" autocomplete="off"></label><div id="pick-results" class="pick-results"></div>`,
  );
  await pickerResults("");
}
function pointBy(id) {
  return active.points.find((p) => p.id === id);
}
async function changePoint(p, status, text = p.text) {
  await api("points/" + p.id, {
    method: "PATCH",
    data: { status, text, revision: p.revision },
  });
}
function inviteModal() {
  openModal(
    "Save an interview invitation",
    `<form class="form" data-form="invite"><label>Sender<input name="sender" required maxlength="180"></label><label>Subject<input name="subject" required maxlength="240"></label><label>Original message<textarea name="body" required maxlength="16000" rows="7"></textarea></label>${submit("Save invitation")}</form>`,
  );
}
async function act(target) {
  const name = target.dataset.act,
    id = target.dataset.id,
    { view } = route();
  switch (name) {
    case "close":
      modal.close();
      return;
    case "reload":
      if (modal.open) modal.close();
      await render();
      return;
    case "filter-stage":
      filters.applications.stage = target.dataset.stage;
      filters.applications.page = 1;
      await render();
      return;
    case "clear":
      filters[view] = filterDefaults();
      await render();
      return;
    case "page":
      filters[view].page = Number(target.dataset.page);
      await render();
      return;
    case "version-page":
      versionFilter.page = Number(target.dataset.page);
      await render();
      return;
    case "upload":
      uploadModal();
      return;
    case "unlink-file": {
      const file = active.files.find((item) => item.id === id);
      if (!file) return;
      openModal(
        "Remove role attachment?",
        "<p>" +
          e(file.filename) +
          ' will remain in your résumé library.</p><div class="actions">' +
          button(
            "Remove attachment",
            "unlink-confirm",
            "danger",
            'data-id="' + e(id) + '"',
          ) +
          button("Keep attachment", "close") +
          "</div>",
      );
      return;
    }
    case "unlink-confirm":
      await api(
        "applications/" +
          encodeURIComponent(active.id) +
          "/files/" +
          encodeURIComponent(id),
        { method: "DELETE" },
      );
      modal.close();
      await render();
      return;
    case "resume": {
      const v = versions.find((x) => x.id === id);
      if (v)
        openModal(
          "Résumé version",
          paper(v.label, v.content, v.filename) + fileDownload(v),
        );
      return;
    }
    case "submitted-resume": {
      const v = active.packet.resume;
      openModal(
        "Submitted résumé",
        paper(v.label, v.content, v.filename) + fileDownload(v),
      );
      return;
    }
    case "delete-resume":
      openModal(
        "Delete this résumé version?",
        `<p>Versions referenced by an application must stay in the library.</p><div class="actions">${button("Delete version", "delete-resume-confirm", "danger", 'data-id="' + e(id) + '"')}${button("Keep version", "close")}</div>`,
      );
      return;
    case "delete-resume-confirm":
      await api("resumes/" + id, { method: "DELETE" });
      modal.close();
      await render();
      return;
    case "choose-resume":
    case "compare-use":
      await saveDraft(id, active.draft_note);
      notify("Version selected");
      if (name === "compare-use") go("angle/" + active.id);
      else await render();
      return;
    case "posting": {
      const p = active.packet || active;
      const url = safeURL(p.source);
      const original = p.originalPosting || p.original_posting;
      const edited = original && original !== p.posting;
      openModal(
        "Saved job posting",
        `<span class="eyebrow">#${e(active.code)} · ${formatDay(p.captured || active.created)}</span><h3>${e(p.company)} · ${e(p.role)}</h3>${edited ? "<h3>Reviewed posting</h3>" : ""}<p class="source-text">${e(p.posting)}</p>${edited ? '<details><summary>Original imported posting</summary><p class="source-text">' + e(original) + "</p></details>" : ""}<hr><p>${e(p.workMode || active.work_mode)} · ${e(p.location || "Location unspecified")}</p>${url ? '<a class="source-link" target="_blank" rel="noreferrer" href="' + e(url) + '">Open original source</a>' : '<p class="muted">' + e(p.source) + "</p>"}`,
      );
      return;
    }
    case "change-stage":
      stageModal();
      return;
    case "delete-app":
      openModal(
        "Delete application file?",
        `<form class="form" data-form="delete-app"><p>This removes this role's packet, interviews and brief. Your résumé library is kept.</p><label>Type ${e(active.code)} to confirm<input required name="code" autocomplete="off"></label>${submit("Delete application")}</form>`,
      );
      return;
    case "add-interview":
    case "add-prep":
      eventModal(active, name === "add-prep" ? "prep" : "interview");
      return;
    case "calendar-add":
      await picker("prep");
      return;
    case "invite":
      inviteModal();
      return;
    case "match":
      await picker(
        "interview",
        invitations.find((i) => i.id === id),
      );
      return;
    case "picked":
      eventModal(await api("applications/" + id), pickerKind, pickerInvite);
      return;
    case "remove-invite":
      openModal(
        "Remove invitation?",
        `<p>The original message will be removed from your inbox.</p><div class="actions">${button("Remove message", "remove-invite-confirm", "danger", 'data-id="' + e(id) + '"')}${button("Keep message", "close")}</div>`,
      );
      return;
    case "remove-invite-confirm":
      await api("invitations/" + id, { method: "DELETE" });
      modal.close();
      await render();
      return;
    case "cancel-event":
      openModal(
        "Cancel this event?",
        `<p>The event will be marked cancelled in the application file.</p><div class="actions">${button("Cancel event", "cancel-confirm", "danger", 'data-id="' + e(id) + '"')}${button("Keep event", "close")}</div>`,
      );
      return;
    case "cancel-confirm":
    case "complete-event":
      await api("events/" + id, {
        method: "PATCH",
        data: { status: name === "cancel-confirm" ? "cancelled" : "completed" },
      });
      if (modal.open) modal.close();
      await render();
      return;
    case "week":
      week = shiftDays(week, Number(target.dataset.delta) * 7);
      await render();
      return;
    case "week-today":
      week = monday();
      await render();
      return;
    case "add-point":
      pointModal(null);
      return;
    case "edit-point":
      pointModal(pointBy(id));
      return;
    case "point-source": {
      const p = pointBy(id);
      openModal(
        "Source excerpt",
        `<span class="eyebrow">#${e(active.code)} · ${e(p.source === "posting" && active.packet.originalPosting ? "Reviewed posting" : p.source)}</span><p class="quote">${e(p.quote)}</p><div class="actions">${p.source === "resume" ? button("Open submitted résumé", "submitted-resume") : p.source === "posting" ? button(active.packet.originalPosting ? "Read reviewed posting" : "Read saved posting", "posting") : ""}</div>`,
      );
      return;
    }
    case "accept-point":
    case "dismiss-point":
      await changePoint(
        pointBy(id),
        name === "accept-point" ? "added" : "dismissed",
      );
      await render();
      return;
    case "generate":
      openModal(
        "Draft from this submission?",
        `<p>Send the saved résumé text, posting and application note to OpenAI to generate cited interview prompts.</p><div class="actions">${button("Generate draft", "generate-confirm", "primary")}${button("Cancel", "close")}</div>`,
      );
      return;
    case "generate-confirm":
      await api("applications/" + active.id + "/generate", {
        method: "POST",
        data: { consent: true },
      });
      modal.close();
      await render();
      return;
  }
}
const busyForms = new WeakSet();
async function submitted(form) {
  const fd = new FormData(form),
    data = Object.fromEntries(fd);
  switch (form.dataset.form) {
    case "import-job": {
      const progress = form.querySelector('[role="status"]');
      const raw = data.url.trim();
      const url = /^[a-z][a-z\d+.\x2d]*:/i.test(raw) ? raw : "https://" + raw;
      progress.textContent = "Reading posting…";
      try {
        const imported = await api("import-job", {
          method: "POST",
          data: { url },
        });
        if (!form.isConnected || route().view !== "capture") return;
        captureDraft = extractCapture({
          ...imported,
          originalPosting: imported.posting,
        });
        go("capture-review");
      } catch (error) {
        const manual = document.querySelector('form[data-form="capture"]');
        if (form.isConnected && manual && !manual.elements.source.value)
          manual.elements.source.value = url;
        throw error;
      } finally {
        progress.textContent = "";
      }
      return;
    }
    case "capture":
      captureDraft = extractCapture({ ...captureDraft, ...data });
      go("capture-review");
      return;
    case "capture-confirm": {
      const a = await api("applications", {
        method: "POST",
        data: { ...captureDraft, ...data },
      });
      captureDraft = null;
      go("materials/" + a.id);
      return;
    }
    case "upload": {
      const origin = route();
      const v = await api("resumes", { method: "POST", data: fd });
      Object.assign(versionFilter, { q: "", page: 1 });
      modal.close();
      if (
        origin.view === "materials" &&
        origin.id === route().id &&
        route().view === "materials" &&
        active.id === origin.id
      )
        await saveDraft(v.id, active.draft_note);
      notify("Résumé version saved");
      await render();
      return;
    }
    case "angle":
      await saveDraft(active.draft_resume, data.note);
      go("review/" + active.id);
      return;
    case "lock":
      await api("applications/" + active.id + "/lock", {
        method: "POST",
        data: {
          confirm: fd.has("confirm"),
          applied: data.applied,
          revision: active.revision,
        },
      });
      notify("Submitted packet locked");
      go("record/" + active.id);
      return;
    case "stage":
      await api("applications/" + active.id + "/stage", {
        method: "POST",
        data: { ...data, revision: active.revision },
      });
      modal.close();
      await render();
      return;
    case "delete-app":
      await api("applications/" + active.id, {
        method: "DELETE",
        data: { code: data.code, revision: active.revision },
      });
      modal.close();
      go("applications");
      return;
    case "invite":
      await api("invitations", { method: "POST", data });
      modal.close();
      await render();
      return;
    case "event": {
      const { app, kind, invite } = pendingEvent;
      const starts = +new Date(data.starts);
      await api("applications/" + app.id + "/events", {
        method: "POST",
        data: {
          ...data,
          kind,
          starts,
          minutes: Number(data.minutes),
          finalRound: fd.has("finalRound"),
          inviteId: invite?.id,
        },
      });
      modal.close();
      notify(
        kind === "prep"
          ? "Prep session saved"
          : "Interview linked to " + app.company,
      );
      if (kind === "prep") {
        week = monday(starts);
        go("calendar");
      } else go("application/" + app.id);
      return;
    }
    case "point": {
      if (form.dataset.id) {
        const p = pointBy(form.dataset.id);
        await changePoint(p, p.status, data.text);
      } else
        await api("applications/" + active.id + "/points", {
          method: "POST",
          data,
        });
      modal.close();
      await render();
      return;
    }
  }
}
document.addEventListener("click", async (ev) => {
  const linkEl = ev.target.closest("a");
  if (linkEl?.classList.contains("skip")) {
    ev.preventDefault();
    document.querySelector("#main")?.focus();
    return;
  }
  if (
    linkEl?.getAttribute("href") === "#capture" &&
    route().view !== "capture-review"
  )
    captureDraft = null;
  const target = ev.target.closest("[data-act]");
  if (!target) {
    const row = ev.target.closest("tr[data-route]");
    if (row && !linkEl) go(row.dataset.route);
    return;
  }
  if (target.disabled) return;
  target.disabled = true;
  try {
    await act(target);
  } catch (error) {
    showError(error);
  } finally {
    target.disabled = false;
  }
});
document.addEventListener("submit", async (ev) => {
  const form = ev.target.closest("[data-form]");
  if (!form) return;
  ev.preventDefault();
  if (busyForms.has(form)) return;
  form.querySelector(".inline-error")?.remove();
  busyForms.add(form);
  const control = form.querySelector('[type="submit"]');
  if (control) control.disabled = true;
  try {
    await submitted(form);
  } catch (error) {
    showError(error, form);
  } finally {
    busyForms.delete(form);
    if (control) control.disabled = false;
  }
});
document.addEventListener("input", (ev) => {
  const field = ev.target;
  if (captureDraft && field.form?.dataset.form === "capture-confirm")
    captureDraft[field.name] = field.value;
  if (ev.target.id === "workspace-search") {
    const f = filters[route().view];
    if (!f) return;
    f.q = ev.target.value;
    f.page = 1;
    sequence++;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => render({ preserveSearch: true }), 180);
  }
  if (ev.target.id === "version-search") {
    versionFilter.q = ev.target.value;
    versionFilter.page = 1;
    sequence++;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => render({ preserveSearch: true }), 180);
  }
  if (ev.target.id === "app-picker")
    pickerResults(ev.target.value).catch(showError);
});
document.addEventListener("change", (ev) => {
  const el = ev.target,
    { view } = route();
  if (el.matches("[data-role-file]")) {
    attachRoleFile(el.closest(".pdf-drop"), Array.from(el.files));
    return;
  }
  if (el.id === "sort" || el.id === "due") {
    const f = filters[view];
    if (el.id === "sort") f.sort = el.value;
    else f.due = el.checked;
    f.page = 1;
    render();
  }
  if (el.dataset.compare) {
    const sels = [...document.querySelectorAll("[data-compare]")];
    compareLeft = sels[0].value;
    compareRight = sels[1].value;
    if (compareLeft === compareRight) {
      const other = versions.find((x) => x.id !== el.value)?.id;
      if (el.dataset.compare === "left") compareRight = other;
      else compareLeft = other;
    }
    render();
  }
  if (el.id === "stage-select")
    document.querySelector("#outcome").hidden = el.value !== "result";
  if (el.id === "point-origin") {
    const area = document.querySelector("#point-reference");
    area.hidden = el.value === "personal";
    area.querySelector("textarea").required = !area.hidden;
    document.querySelector("#source-original").textContent =
      {
        resume: active.packet.resume.content,
        posting: active.packet.posting,
        note: active.packet.note,
      }[el.value] || "";
  }
});
document.addEventListener("dragstart", (ev) => {
  const el = ev.target.closest("[data-drag-version]");
  if (el) ev.dataTransfer.setData("text/plain", el.dataset.dragVersion);
});
document.addEventListener("dragover", (ev) => {
  const zone = ev.target.closest(".pdf-drop");
  if (zone && ev.dataTransfer.types.includes("Files")) {
    ev.preventDefault();
    ev.dataTransfer.dropEffect = "copy";
    zone.classList.add("drag-over");
    return;
  }
  if (ev.target.closest("#drop-resume")) ev.preventDefault();
});
document.addEventListener("dragleave", (ev) => {
  const zone = ev.target.closest(".pdf-drop");
  if (zone && !zone.contains(ev.relatedTarget))
    zone.classList.remove("drag-over");
});
document.addEventListener("drop", async (ev) => {
  const folder = ev.target.closest("#drop-resume");
  const zone =
    ev.target.closest(".pdf-drop") ||
    folder?.parentElement.querySelector(".pdf-drop");
  if (zone && ev.dataTransfer.files.length) {
    ev.preventDefault();
    zone.classList.remove("drag-over");
    await attachRoleFile(zone, Array.from(ev.dataTransfer.files));
    return;
  }
  if (!folder) return;
  ev.preventDefault();
  const id = ev.dataTransfer.getData("text/plain");
  if (versions.some((v) => v.id === id)) {
    try {
      await saveDraft(id, active.draft_note);
      await render();
    } catch (error) {
      showError(error);
    }
  }
});
window.addEventListener("hashchange", () => {
  if (modal.open) modal.close();
  clearTimeout(searchTimer);
  window.scrollTo(0, 0);
  render();
});
render();

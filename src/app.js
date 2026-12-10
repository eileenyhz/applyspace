import {
  appliedForm,
  checkCaptureMatches,
  postingSupplementForm,
  readIntake,
  showCaptureMatches,
  writeIntake,
} from "./intake.js";
import {
  api,
  bindWorkspace,
  intakeLabels,
  addToResumeLibraryLabel,
  versionUsage,
  downloadCalendar,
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
  modes,
  options,
  formatDay,
  formatTime,
  localDay,
  safeURL,
} from "./ui.js";
import { eventForm, eventPolicyField } from "./interview.js";
import { openInterviewPack } from "./interview-pack.js";
import {
  shell,
  accountPage,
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
  angle,
  review,
  recallRecord,
  brief,
} from "./record.js";
import {
  documentCompare,
  documentView,
  loadWordPreviews,
  mountDocumentTools,
} from "./documents.js";
import { persistAngle } from "./angle-note.js";
import { listFilter, listHash } from "./list-state.js";
import { mountGoogleSignIn } from "./account.js";
import { downloadSentText, findVersions, mountSentSearch, recordSentForm, sentDocument } from "./sent-resume.js";

const root = document.querySelector("#app"),
  modal = document.querySelector("#modal"),
  discardDialog = document.querySelector("#discard-dialog"),
  toast = document.querySelector("#toast");
const filters = {
  applications: listFilter("applications"),
  recall: listFilter("recall"),
};
let session,
  active,
  versions = [],
  invitations = [],
  captureDraft = null,
  week = monday();
let sequence = 0,
  searchTimer,
  toastTimer,
  pickerSequence = 0;
let pendingEvent = null;
let conflictRecord = null;
let accountDestination = "";
let accountPending = false;
let switchingWorkspace = false;
const identitySignal = "applyspace:identity-change";
let accountChannel;
try {
  accountChannel = new BroadcastChannel(identitySignal);
  accountChannel.onmessage = ({ data }) => reloadWorkspace(data === "signed-out" ? "#account" : "#applications");
} catch {
  window.addEventListener("storage", (event) => {
    if (event.key === identitySignal && event.newValue)
      reloadWorkspace(event.newValue.startsWith("signed-out/") ? "#account" : "#applications");
  });
}
window.addEventListener("applyspace-workspace-changed", () => reloadWorkspace("#account"));
function reloadWorkspace(hash, signal) {
  if (switchingWorkspace) return;
  switchingWorkspace = true;
  if (signal) {
    try {
      if (accountChannel) accountChannel.postMessage(signal);
      else {
        localStorage.setItem(identitySignal, signal + "/" + Date.now());
        localStorage.removeItem(identitySignal);
      }
    } catch {
      // Workspace checks still apply when browser storage is unavailable.
    }
  }
  sequence++;
  clearTimeout(searchTimer);
  if (modal.open) modal.close();
  root.replaceChildren();
  history.replaceState(null, "", hash);
  location.reload();
}
const libraryFilter = { q: "", page: 1, kind: "resume" };
const versionFilter = { q: "", page: 1 };
const route = () => {
  const [path, query = ""] = location.hash.slice(1).split("?");
  const [view, id] = path.split("/");
  return { view: view || "applications", id: id || "", query };
};
function rememberList(view) {
  const hash = listHash(view, filters[view]);
  if (location.hash !== hash) history.replaceState(history.state, "", hash);
}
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
let initialModalValues = "";
let modalOpener, discardOpener;
function modalValues() {
  const form = modal.querySelector("form");
  return form ? JSON.stringify(Array.from(new FormData(form), ([key,value]) =>
    [key, typeof value === "string" ? value : value.name ? [value.name,value.size,value.lastModified] : null])) : "";
}
function dismissModal(trigger = document.activeElement) {
  if (modal.querySelector('form[data-form="delete-app"]') || modalValues() === initialModalValues) {
    modal.close();
    return;
  }
  discardOpener = trigger;
  discardDialog.showModal();
}
modal.addEventListener("cancel", ev => { ev.preventDefault(); dismissModal(); });
discardDialog.addEventListener("submit", ev => {
  ev.preventDefault();
  discardDialog.close();
  if (ev.submitter?.value === "discard") modal.close();
});
discardDialog.addEventListener("close", () => {
  if (discardDialog.open) return;
  if (modal.open && modal.contains(discardOpener)) discardOpener.focus();
  discardOpener = null;
});
modal.addEventListener("close", () => {
  if (modal.open) return;
  if (discardDialog.open) discardDialog.close();
  if (document.activeElement === document.body && modalOpener?.isConnected)
    modalOpener.focus();
  modalOpener = null;
});
function openModal(title, html) {
  if (discardDialog.open) discardDialog.close();
  if (modal.open) modal.close();
  modal.innerHTML = `<header><h2 id="dialog-title">${e(title)}</h2><button type="button" class="icon-btn" data-act="close" aria-label="Close dialog">${icon("close")}</button></header><div class="dialog-body">${html}</div>`;
  initialModalValues = modalValues();
  modal.showModal();
  loadWordPreviews(modal);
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
    if (err.status === 409 && !host.dataset.form?.startsWith("account-")) {
      const reload = document.createElement("button");
      reload.type = "button";
      reload.className = "text-link";
      const isNote = host.dataset.form === "angle";
      reload.dataset.act = isNote ? "resolve-note" : "reload";
      reload.textContent = isNote ? "Review saved note" : "Reload record";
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
    capture: intakeLabels.save,
    "log-applied": intakeLabels.log,
  };
  document.title = (names[view] || "Application file") + " · ApplySpace";
}
async function render({ preserveSearch = false, focusControl = "" } = {}) {
  const ticket = ++sequence,
    { view, id, query } = route();
  const focusId = preserveSearch ? document.activeElement?.id : null;
  const hadSearch = ["workspace-search", "version-search"].includes(focusId),
    cursor = hadSearch ? document.activeElement.selectionStart : 0;
  try {
    const noteForm = root.querySelector('form[data-form="angle"]');
    if (noteForm) {
      noteForm.elements.note.readOnly = true;
      try {
        await flushAngle(noteForm);
      } catch (error) {
        if (ticket !== sequence) return;
        noteForm.elements.note.readOnly = false;
        history.replaceState(
          history.state,
          "",
          "#angle/" + encodeURIComponent(noteForm.dataset.angleId),
        );
        showError(error, noteForm);
        return;
      }
    }
    const nextSession = await api("session");
    if (ticket !== sequence) return;
    if (!bindWorkspace(nextSession.workspaceKey)) return;
    session = nextSession;
    if (!session.signedIn || view === "account") {
      if (view !== "account") accountDestination = location.hash;
      if (session.signedIn) accountDestination = "";
      const registering = view === "account" && id === "register";
      const switchingForm = Boolean(root.querySelector(".account-form"));
      root.innerHTML = accountPage(session, registering);
      document.title = (registering ? "Create account" : "Sign in") + " · ApplySpace";
      if (switchingForm) document.querySelector("#welcome-title").focus();
      if (session.googleAvailable)
        void mountGoogleSignIn(root.querySelector("[data-google-entry]"), (credential) =>
          signInToWorkspace("google", { credential }),
        );
      return;
    }
    let html;
    if (view === "applications" || view === "recall") {
      const f = (filters[view] = listFilter(view, query)),
        r = await api("applications", {
          params: {
            ...f,
            due: f.due ? "1" : "",
            submitted: view === "recall" ? "1" : "",
          },
        });
      if (ticket !== sequence) return;
      if (f.page !== r.page) {
        f.page = r.page;
        rememberList(view);
      }
      html = applications(r, f, view === "recall");
    } else if (["capture", "capture-review", "log-applied"].includes(view)) {
      captureDraft = readIntake(session.workspaceKey, view);
      html =
        view === "log-applied"
          ? appliedForm(captureDraft || {})
          : capture(captureDraft, view === "capture-review");
    } else if (view === "resumes") {
      const data = await api("resumes", { params: libraryFilter });
      if (ticket !== sequence) return;
      versions = data.items;
      html = library(versions, data, libraryFilter.q, libraryFilter.kind);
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
      const pickLibrary = view === "materials" && !a.submitted && !a.packet &&
        new URLSearchParams(query).get("pick") === "library";
      if (v && !pickLibrary && a.draft_resume && !v.items.some((r) => r.id === a.draft_resume))
        v.items.push(await api("resumes/" + a.draft_resume));
      if (ticket !== sequence) return;
      active = a;
      if (v) versions = v.items;
      const views = {
        application: () => overview(a),
        materials: () => materials(a, versions, v, versionFilter.q, pickLibrary),
        angle: () => angle(a, versions),
        compare: () => documentCompare(a, versions),
        review: () => review(a, versions),
        record: () => recallRecord(a),
        brief: () => brief(a, session),
      };
      html = await views[view]();
    } else
      html = heading(
        "Page not found",
        "Choose a workspace section to continue.",
        link("Applications", "applications"),
      );
    if (ticket !== sequence) return;
    root.innerHTML = shell(html, view, session);
    loadWordPreviews(root);
    if (view === "capture-review" || view === "log-applied")
      void checkCaptureMatches(
        root.querySelector(
          'form[data-form="capture-confirm"],form[data-form="log-applied"]',
        ),
        captureDraft?.source,
      );
    for (const a of root.querySelectorAll(
      'a[href="#applications"], a[href="#recall"]',
    )) {
      const targetView = a.hash.slice(1);
      a.hash = listHash(targetView, filters[targetView]);
    }
    setTitle(view);
    if (hadSearch) {
      const input = document.getElementById(focusId);
      if (input) {
        input.focus();
        input.setSelectionRange(cursor, cursor);
      }
    } else if (focusControl) {
      const control = document.getElementById(focusControl);
      const fallback =
        (focusControl.startsWith("sent-version-") && document.getElementById("list-filters-trigger")) ||
        root.querySelector(".pager button:not(:disabled)") || document.getElementById("workspace-search") || document.getElementById("main");
      (control && !control.disabled ? control : fallback)?.focus({
        preventScroll: true,
      });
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
        button("Retry", "reload") + link("Applications", "applications"),
      ),
    );
  }
}
async function saveDraft(resumeId, note, reviewDate) {
  const app = active;
  const saved = await api("applications/" + encodeURIComponent(app.id) + "/draft", {
    method: "POST",
    data: { resumeId, note, reviewDate, revision: app.revision },
  });
  if (active?.id === app.id) active = { ...active, ...saved };
}
function flushAngle(form) {
  return persistAngle(
    form,
    active,
    (app, note) =>
      api("applications/" + encodeURIComponent(app.id) + "/draft", {
        method: "POST",
        data: { resumeId: app.draft_resume, note, revision: app.revision },
      }),
    (updated) => {
      if (active?.id === updated.id) active = { ...active, ...updated };
    },
  );
}
function uploadModal(sentFor = "") {
  openModal(
    addToResumeLibraryLabel,
    `<form class="form" data-form="upload" data-sent-for="${e(sentFor)}"><label>Version name<input name="label" required maxlength="120" placeholder="e.g. Product résumé · v2"></label><label>PDF or DOCX <span class="muted">Up to 8 MB</span><input type="file" name="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"></label><label>Résumé text<textarea name="content" maxlength="24000" rows="6" placeholder="Paste your résumé or its key project descriptions"></textarea></label><p class="muted">${sentFor ? "Save this version, then confirm it for the application." : 'Save a reusable version to your library. Choose "Use version" in Materials to select it for this application.'}</p>${submit("Save version")}</form>`,
  );
}
async function openSentResume(app, stillCurrent, selected = null) {
  if (!stillCurrent()) return;
  if (app.packet?.resume) {
    openModal("Résumé sent", sentDocument(app));
    return;
  }
  if (!app.submitted) {
    notify("This application has not been submitted.");
    return;
  }
  const results = await findVersions();
  if (!stillCurrent()) return;
  openModal("Record résumé sent", recordSentForm(app, results, selected));
  mountSentSearch(modal.querySelector("form"), showError);
}
async function attachRoleFile(zone, files) {
  const section = zone.closest("[data-files-for]");
  const group = zone.closest("[data-file-kind]");
  const kind = group.dataset.fileKind;
  const app = active;
  if (!files.length || !app || section.dataset.filesFor !== app.id || route().id !== app.id)
    return;
  if (section.hasAttribute("aria-busy")) {
    notify("An upload is in progress. Try again when it finishes.");
    return;
  }
  group.querySelector(".inline-error")?.remove();
  const status = group.querySelector(".file-progress");
  const inputs = section.querySelectorAll("[data-role-file]");
  const selectDraft = kind === "resume" && !app.packet && !app.draft_resume &&
    group.querySelector('[name="select-draft-file"]')?.checked;
  let attached = 0;
  let failure;
  section.setAttribute("aria-busy", "true");
  for (const input of inputs) input.disabled = true;
  try {
    if (kind === "resume" && files.length !== 1)
      throw new HttpError(400, "Choose one résumé file at a time.");
    for (const file of files) {
      if (!file.size || file.size > 8 * 1024 * 1024)
        throw new HttpError(400, file.name + " must be a nonempty PDF or DOCX up to 8 MB.");
      const body = new FormData();
      body.set("file", file);
      body.set("kind", kind);
      if (selectDraft) {
        body.set("selectDraft", "1");
        body.set("revision", String(app.revision));
      }
      status.textContent = `Attaching ${file.name} (${attached + 1}/${files.length}).`;
      await api("applications/" + encodeURIComponent(app.id) + "/files", {
        method: "POST",
        data: body,
      });
      attached++;
    }
  } catch (error) {
    failure = error;
  } finally {
    section.removeAttribute("aria-busy");
    status.textContent = "";
    for (const input of inputs) {
      input.disabled = false;
      input.value = "";
    }
  }
  if (!section.isConnected || route().id !== app.id) return;
  if (attached) {
    const draftOverview = route().view === "application" && kind === "resume" && !app.submitted && !app.packet;
    let focusControl = "role-upload-" + kind;
    if (draftOverview && selectDraft) focusControl = "draft-resume-next";
    else if (draftOverview && app.draft_resume) focusControl = "draft-resume-options";
    await render({ focusControl });
    if (focusControl === "draft-resume-options")
      document.getElementById(focusControl)?.closest("details")?.setAttribute("open", "");
    const message = selectDraft ? "Résumé saved to this draft"
      : attached === 1 ? files[0].name + " attached" : attached + " documents attached";
    notify(message);
  }
  if (failure && route().id === app.id) {
    const host = root.querySelector('[data-file-kind="' + kind + '"]');
    if (kind === "support" && files.length > 1) {
      const reason = failure instanceof HttpError ? failure.message : "Check the connection and try again.";
      failure = new HttpError(failure.status || 500,
        `${attached} of ${files.length} attached. Upload stopped at ${files[attached].name}. ${reason}`);
    }
    showError(failure, host);
  }
}
function stageModal(app) {
  openModal(
    "Update hiring stage",
    `<form class="form" data-form="stage" data-application-id="${e(app.id)}" data-revision="${app.revision}"><p class="context">${e(app.company)} · ${e(app.role)} · #${e(app.code)}</p><label>Stage<select name="stage" id="stage-select">${options(Object.fromEntries(Object.entries(stages).filter(([s]) => s !== "draft")), app.stage)}</select></label><div id="outcome" ${app.stage === "result" ? "" : "hidden"}><label>Outcome<select name="outcome">${options(outcomes, app.outcome)}</select></label>${eventPolicyField(app)}</div>${submit("Save stage")}</form>`,
  );
}
function pointModal(p) {
  const sources = {
    personal: "Personal observation",
    ...(!active.packet.resume.content && active.resumeTranscript
      ? { transcript: "Verified PDF text" }
      : {}),
    ...(active.packet.posting
      ? {
          posting: active.packet.originalPosting
            ? "Reviewed posting"
            : "Saved posting",
        }
      : {}),
    ...(active.packet.resume.content ? { resume: "Submitted résumé" } : {}),
    ...(active.packet.note ? { note: "Original note" } : {}),
  };
  openModal(
    p ? "Edit talking point" : "Add talking point",
    `<form class="form" data-form="point" data-id="${e(p?.id || "")}">${p ? "" : `<label>Source<select name="source" id="point-origin">${options(sources, "personal")}</select></label><div id="point-reference" hidden><label>Exact source excerpt<textarea name="quote" maxlength="2500" rows="3"></textarea></label><details><summary>Read source</summary><p id="source-original" class="source-text"></p></details></div>`}<label>Your talking point<textarea name="text" rows="5" required maxlength="2500">${e(p?.text || "")}</textarea></label>${submit("Save talking point")}</form>`,
  );
}
function eventModal(app, kind, invite = null, event = null) {
  pendingEvent = { app, kind, invite, event };
  openModal(
    event
      ? event.status === "cancelled" ? "Schedule interview again" : "Edit event"
      : kind === "prep"
        ? "Schedule prep"
        : "Add interview round",
    eventForm(app, kind, invite, event),
  );
}
let pickerKind = "prep",
  pickerInvite = null;
async function pickerResults(query, page = 1, focusControl = "") {
  const version = ++pickerSequence;
  const data = await api("applications", {
    params: { q: query, active: "1", page, limit: 10 },
  });
  const node = document.querySelector("#pick-results");
  if (!node || version !== pickerSequence) return;
  const choices = data.items;
  node.innerHTML = choices.length
    ? choices
        .map(
          (x) =>
            `<button type="button" class="pick" data-act="picked" data-id="${e(x.id)}"><strong>${e(x.company)} · ${e(x.role)}</strong><small>#${e(x.code)} · ${e(x.version || "Résumé pending")}</small></button>`,
        )
        .join("")
    : '<p class="notice">No matching active submissions. Search for another role or record an application first.</p>';
  if (data.pages > 1) {
    node.insertAdjacentHTML(
      "beforeend",
      `<div class="pager"><span>Page ${data.page} of ${data.pages}</span><div>${button("Previous", "pick-page", "", 'id="pick-prev" data-page="' + (data.page - 1) + '" ' + (data.page === 1 ? "disabled" : ""))}${button("Next", "pick-page", "", 'id="pick-next" data-page="' + (data.page + 1) + '" ' + (data.page === data.pages ? "disabled" : ""))}</div></div>`,
    );
  }
  if (focusControl) {
    const control = document.getElementById(focusControl);
    (control && !control.disabled
      ? control
      : node.querySelector(".pager button:not(:disabled)")
    )?.focus();
  }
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
    case "account-logout":
      await api("auth/logout", { method: "POST" });
      reloadWorkspace("#account", "signed-out");
      return;
    case "export-calendar":
      await downloadCalendar();
      return;
    case "interview-pack":
      await openInterviewPack(openModal, modal, target.dataset.app, target.dataset.invite);
      return;
    case "google-retry":
      location.reload();
      return;
    case "guest-enter":
      await api("guest", { method: "POST" });
      reloadWorkspace("#applications", "signed-in");
      return;
    case "guest-leave":
      openModal(
        "Exit your guest workspace?",
        '<p>You’ll lose access to this temporary workspace and its files when you exit.</p><div class="actions">' +
          button("Keep working", "close", "primary") +
          button("Exit guest workspace", "guest-exit-confirm") +
          "</div>",
      );
      return;
    case "guest-exit-confirm":
      await api("guest", { method: "DELETE" });
      writeIntake(session.workspaceKey, "capture", null);
      writeIntake(session.workspaceKey, "log-applied", null);
      reloadWorkspace("#account", "signed-out");
      return;
    case "discard-intake":
      writeIntake(session.workspaceKey, view, null);
      captureDraft = null;
      await render();
      return;
    case "supplement-posting":
      openModal("Add saved posting", postingSupplementForm(active));
      return;
    case "edit-application":
      openModal("Edit application details", `<form class="form" data-form="edit-application">
        <label>Company<input required name="company" maxlength="100" value="${e(active.company)}"></label>
        <label>Role<input required name="role" maxlength="150" value="${e(active.role)}"></label>
        <label>Location<input name="location" maxlength="180" value="${e(active.location)}"></label>
        <label>Work arrangement<select name="workMode">${options(Object.fromEntries(modes.map(m=>[m,m])),active.work_mode)}</select></label>
        <label>Posting source<input name="source" maxlength="1200" value="${e(active.source)}"></label>
        <label>Job description<textarea name="posting" maxlength="24000" rows="6" ${active.submitted ? "" : "required"}>${e(active.posting)}</textarea></label>
        ${active.packet ? '<small>Company and role corrections appear in Quick Recall and interview prep. The submitted résumé and job description stay on file.</small>' : ""}${submit("Save changes")}</form>`);
      return;
    case "read-supplemental":
      openModal(
        "Job description added after confirmation",
        `<p class="source-text">${e(active.posting)}</p>${safeURL(active.source) ? '<a class="btn" target="_blank" rel="noreferrer" href="' + e(safeURL(active.source)) + '">Open source</a>' : "<p>" + e(active.source) + "</p>"}`,
      );
      return;
    case "close":
      dismissModal(target);
      return;
    case "reload":
      if (modal.open) modal.close();
      await render();
      return;
    case "filter-stage":
      filters.applications.stage = target.dataset.stage;
      filters.applications.page = 1;
      rememberList(view);
      await render({ focusControl: "list-filters-trigger" });
      return;
    case "clear":
      filters[view] = listFilter(view);
      rememberList(view);
      await render({ focusControl: "workspace-search" });
      return;
    case "page":
      filters[view].page = Number(target.dataset.page);
      rememberList(view);
      await render({ focusControl: target.id });
      return;
    case "pick-page":
      await pickerResults(
        document.getElementById("app-picker").value,
        Number(target.dataset.page),
        target.id,
      );
      return;
    case "version-page":
      (view === "resumes" ? libraryFilter : versionFilter).page = Number(
        target.dataset.page,
      );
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
    case "view-version-usage": {
      const version = await api("resumes/" + encodeURIComponent(id));
      if (target.isConnected)
        openModal("Applications using this version", "<h3>" + e(version.label) + "</h3>" + versionUsage(version, true));
      return;
    }
    case "resume": {
      const v = await api("resumes/" + encodeURIComponent(id));
      openModal(
        v.kind === "support" ? "Supporting document" : "Résumé version",
        documentView(v),
      );
      return;
    }
    case "record-sent-version":
    case "submitted-resume": {
      const app = id ? await api("applications/" + encodeURIComponent(id)) : active;
      await openSentResume(app, () => target.isConnected &&
        (!id || (modalOpener === target && route().view === view)));
      return;
    }
    case "add-sent-version":
      uploadModal(id);
      return;
    case "download-sent-text":
      downloadSentText(modal);
      return;
    case "resolve-note": {
      const current = await api(
        "applications/" + encodeURIComponent(active.id),
      );
      const form = root.querySelector('form[data-form="angle"]');
      if (!form || form.dataset.angleId !== current.id) return;
      const oldNote = form.elements.note.value;
      conflictRecord = current;
      openModal(
        "Review the saved note",
        '<div class="stack"><section><h3>Your unsaved note</h3><p class="source-text">' +
          e(oldNote) +
          '</p></section><section><h3>Latest saved note</h3><p class="source-text">' +
          e(current.draft_note || "No note") +
          '</p></section><div class="actions">' +
          button("Save my note", "keep-note", "primary") +
          button("Use saved note", "discard-note") +
          "</div></div>",
      );
      return;
    }
    case "keep-note":
      if (!conflictRecord || conflictRecord.id !== active.id) return;
      active = conflictRecord;
      await flushAngle(root.querySelector('form[data-form="angle"]'));
      modal.close();
      await render();
      return;
    case "discard-note":
      if (!conflictRecord || conflictRecord.id !== active.id) return;
      active = conflictRecord;
      root.querySelector('form[data-form="angle"]').elements.note.value =
        active.draft_note || "";
      modal.close();
      await render();
      return;
    case "delete-resume": {
      const version = await api("resumes/" + encodeURIComponent(id));
      if (!target.isConnected) return;
      if (version.usage.total) {
        openModal("This version is in use", "<h3>" + e(version.label) + "</h3>" + versionUsage(version, true));
      } else {
        openModal("Delete this version?", "<h3>" + e(version.label) + "</h3>" + versionUsage(version, true) +
          `<div class="actions">${button("Delete version", "delete-resume-confirm", "danger", 'data-id="' + e(id) + '"')}${button("Keep version", "close")}</div>`);
      }
      return;
    }
    case "delete-resume-confirm":
      await api("resumes/" + id, { method: "DELETE" });
      modal.close();
      await render();
      return;
    case "save-exit-review": {
      const form = target.form;
      if (form && busyForms.has(form)) return;
      if (form) busyForms.add(form);
      try {
        const date = form?.elements.applied;
        if (date && !date.readOnly && date.value !== date.defaultValue)
          await saveDraft(active.draft_resume, active.draft_note, date.value);
        if (target.isConnected && view === route().view && active?.id === route().id) {
          go(listHash("applications", filters.applications).slice(1));
          notify("Draft saved");
        }
      } finally {
        if (form) busyForms.delete(form);
      }
      return;
    }
    case "choose-resume":
    case "compare-use": {
      const origin = location.hash;
      const selectingForDraft = view === "materials" && !active.packet && !active.submitted &&
        new URLSearchParams(route().query).get("pick") === "library";
      await saveDraft(id, active.draft_note);
      if (location.hash !== origin) return;
      notify(selectingForDraft || (view === "application" && !active.submitted) ? "Résumé saved to this draft" : "Version selected");
      if (selectingForDraft) {
        history.replaceState(history.state, "", "#application/" + encodeURIComponent(active.id));
        await render({ focusControl: "draft-resume-next" });
      } else if (name === "compare-use") go("angle/" + active.id);
      else if (view === "application" && !active.submitted) await render({ focusControl: "draft-resume-next" });
      else await render();
      return;
    }
    case "current-posting":
    case "posting": {
      const p = name === "current-posting" ? active : active.packet || active;
      const url = safeURL(p.source);
      const original = p.originalPosting || p.original_posting;
      const edited = original && original !== p.posting;
      openModal(
        p === active.packet ? "Job posting at submission" : "Saved job posting",
        `<span class="eyebrow">#${e(active.code)} · ${formatDay(p.captured || active.created)}</span><h3>${e(p.company)} · ${e(p.role)}</h3>${edited ? "<h3>Reviewed posting</h3>" : ""}<p class="source-text">${e(p.posting)}</p>${edited ? '<details><summary>Original imported posting</summary><p class="source-text">' + e(original) + "</p></details>" : ""}<hr><p>${e(p.workMode || active.work_mode)} · ${e(p.location || "Location unspecified")}</p>${url ? '<a class="source-link" target="_blank" rel="noreferrer" href="' + e(url) + '">Open original source</a>' : '<p class="muted">' + e(p.source) + "</p>"}`,
      );
      return;
    }
    case "change-stage": {
      const app = id ? await api("applications/" + encodeURIComponent(id)) : active;
      if (id && (!target.isConnected || modalOpener !== target || route().view !== view)) return;
      stageModal(app);
      return;
    }
    case "delete-app": {
      const origin = location.hash;
      const app = await api("applications/" + encodeURIComponent(id));
      if (!target.isConnected || modalOpener !== target || location.hash !== origin) return;
      openModal(
        "Delete application?",
        `<form class="form" data-form="delete-app" data-id="${e(app.id)}" data-revision="${e(app.revision)}">
          <p><strong>${e(app.role)}</strong> at <strong>${e(app.company)}</strong></p>
          <p>This permanently deletes the posting, submission record, linked invitations, interviews, prep sessions and interview brief for this role. Your résumé library keeps its files.</p>
          <label>Type <strong>${e(app.code)}</strong> to confirm<input required name="code" autocomplete="off" spellcheck="false"></label>
          <div class="actions">${button("Keep application", "close")}<button class="btn danger" type="submit">Delete application</button></div></form>`,
      );
      return;
    }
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
    case "link-invite-only": {
      const { app, invite } = pendingEvent;
      await api("invitations/" + invite.id, {
        method: "PATCH",
        data: { applicationId: app.id },
      });
      modal.close();
      await render();
      notify("Invitation linked · time pending");
      return;
    }
    case "schedule-invite": {
      const appId =
        target.dataset.app ||
        invitations.find((i) => i.id === id)?.application_id;
      if (!appId) {
        await render();
        return;
      }
      const app = await api("applications/" + encodeURIComponent(appId));
      const invite = app.invitations.find((i) => i.id === id);
      if (!invite || invite.event_id) {
        await render();
        notify("This invitation has changed.");
        return;
      }
      eventModal(app, "interview", invite);
      return;
    }
    case "reschedule": {
      const app = await api(
        "applications/" + encodeURIComponent(target.dataset.app),
      );
      const event = app.events.find((ev) => ev.id === id);
      if (!event || (event.status === "cancelled" && app.stage === "result")) {
        await render();
        notify("This event is no longer scheduled.");
        return;
      }
      const invite = app.invitations.find((i) => i.event_id === id);
      eventModal(app, event.kind, invite, event);
      return;
    }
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
    case "complete-event":
    case "delete-event": {
      const event = active.events.find(ev => ev.id === id);
      if (!event) return;
      const removing = name === "delete-event";
      openModal(removing ? "Delete this event?" : "Mark event complete?",
        "<p>" + e(event.title) + " · " + e(formatDay(event.starts)) + "</p><div class='actions'>" +
        button(removing ? "Delete event" : "Confirm completion", removing ? "delete-event-confirm" : "complete-confirm",
          removing ? "danger" : "primary", 'data-id="' + e(id) + '"') + button("Go back","close") + "</div>");
      return;
    }
    case "delete-event-confirm": {
      const {starts,ends,status} = active.events.find(ev=>ev.id===id);
      await api("events/"+id,{method:"DELETE",data:{starts,ends,status}});
      modal.close();
      await render();
      return;
    }
    case "undo-event":
    case "cancel-confirm":
    case "complete-confirm":
      await api("events/" + id, {
        method: "PATCH",
        data: { status: name === "undo-event" ? "scheduled" : name === "cancel-confirm" ? "cancelled" : "completed" },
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
        `<span class="eyebrow">#${e(active.code)} · ${e(p.source === "posting" && active.packet.originalPosting ? "Reviewed posting" : p.source === "transcript" ? "Verified PDF text" : p.source)}</span><p class="quote">${e(p.quote)}</p><div class="actions">${["resume", "transcript"].includes(p.source) ? button("Open submitted résumé", "submitted-resume") : p.source === "posting" ? button(active.packet.originalPosting ? "Read reviewed posting" : "Read saved posting", "posting") : ""}</div>`,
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
async function signInToWorkspace(method, data) {
  if (accountPending) return;
  accountPending = true;
  const actions = root.querySelector(".welcome-actions");
  actions.inert = true;
  actions.setAttribute("aria-busy", "true");
  try {
    await api("auth/" + method, { method: "POST", data });
    reloadWorkspace(accountDestination || "#applications", "signed-in");
  } catch (error) {
    accountPending = false;
    actions.inert = false;
    actions.removeAttribute("aria-busy");
    throw error;
  }
}
async function submitted(form) {
  const fd = new FormData(form),
    data = Object.fromEntries(fd);
  switch (form.dataset.form) {
    case "account-login":
    case "account-register":
      await signInToWorkspace(form.dataset.form.slice("account-".length), data);
      return;
    case "edit-application":
      await api("applications/" + active.id,{method:"PATCH",data:{...data,revision:active.revision}});
      modal.close();
      await render();
      notify("Application details updated");
      return;
    case "supplement-posting":
      await api("applications/" + active.id + "/posting", {
        method: "POST",
        data: { ...data, revision: active.revision },
      });
      modal.close();
      await render();
      return;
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
        writeIntake(session.workspaceKey, "capture", captureDraft);
        go("capture-review");
      } catch (error) {
        const manual = document.querySelector('form[data-form="capture"]');
        if (form.isConnected && manual && !manual.elements.source.value) {
          manual.elements.source.value = url;
          captureDraft = { ...captureDraft, source: url, importUrl: url };
          writeIntake(session.workspaceKey, "capture", captureDraft);
        }
        throw error;
      } finally {
        progress.textContent = "";
      }
      return;
    }
    case "capture":
      captureDraft = extractCapture({ ...captureDraft, ...data });
      writeIntake(session.workspaceKey, "capture", captureDraft);
      go("capture-review");
      return;
    case "capture-confirm":
    case "log-applied": {
      const logged = form.dataset.form === "log-applied";
      const captureView = logged ? "log-applied" : "capture";
      const choice = form.elements.allowDuplicate;
      if (choice && !choice.checked) {
        choice.focus();
        notify("Open the existing role or confirm a separate application.");
        return;
      }
      const account = session.workspaceKey;
      const pending = {
        ...captureDraft,
        ...data,
        requestId: captureDraft?.requestId || crypto.randomUUID(),
        alreadyApplied: logged,
      };
      delete pending.allowDuplicate;
      writeIntake(account, captureView, pending);
      captureDraft = pending;
      const a = await api("applications", {
        method: "POST",
        data: { ...pending, allowDuplicate: choice?.checked === true },
      });
      if (a.duplicate) {
        if (form.isConnected) {
          showCaptureMatches(form, a.matches);
          form.elements.allowDuplicate?.focus();
        }
        return;
      }
      writeIntake(account, captureView, null);
      if (!form.isConnected || account !== session.workspaceKey) return;
      captureDraft = null;
      go((logged ? "application/" : "materials/") + a.id);
      return;
    }
    case "upload": {
      const origin = route();
      const saved = await api("resumes", { method: "POST", data: fd });
      if (form.dataset.sentFor) {
        if (!form.isConnected || !modal.open) return;
        const app = await api("applications/" + encodeURIComponent(form.dataset.sentFor));
        await openSentResume(app, () => form.isConnected && modal.open, saved);
        return;
      }
      Object.assign(origin.view === "resumes" ? libraryFilter : versionFilter, {
        q: "",
        page: 1,
      });
      modal.close();
      notify("Version saved to the résumé library");
      await render();
      return;
    }
    case "record-sent-version": {
      const appId = form.dataset.id;
      await api("applications/" + encodeURIComponent(appId) + "/lock", {
        method: "POST",
        data: { confirm: true, resumeId: data.resumeId, revision: Number(form.dataset.revision) },
      });
      if (modal.contains(form)) modal.close();
      await render({ focusControl: "sent-version-" + appId });
      notify("Submitted résumé recorded");
      return;
    }
    case "angle":
      await flushAngle(form);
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
      notify("Submitted résumé confirmed");
      go("record/" + active.id);
      return;
    case "stage": {
      const appId = form.dataset.applicationId;
      if (data.eventPolicy === "custom")
        data.keepEventIds = fd.getAll("keepEventIds");
      else delete data.keepEventIds;
      await api("applications/" + encodeURIComponent(appId) + "/stage", {
        method: "POST",
        data: { ...data, revision: Number(form.dataset.revision) },
      });
      if (modal.contains(form)) modal.close();
      notify("Hiring stage updated");
      await render({ focusControl: route().view === "applications" ? "edit-stage-" + appId : "" });
      return;
    }
    case "delete-app": {
      const appId = form.dataset.id;
      await api("applications/" + encodeURIComponent(appId), {
        method: "DELETE",
        data: { code: data.code.trim(), revision: Number(form.dataset.revision) },
      });
      if (modal.contains(form)) modal.close();
      notify("Application deleted");
      const current = route();
      if (current.view === "applications") await render({ focusControl: "workspace-search" });
      else if (current.id === appId) go(listHash("applications", filters.applications).slice(1));
      return;
    }
    case "invite":
      await api("invitations", { method: "POST", data });
      modal.close();
      await render();
      return;
    case "event": {
      const { app, kind, invite, event } = pendingEvent;
      const starts = +new Date(data.starts),
        minutes = Number(data.minutes);
      if (event) {
        await api("events/" + event.id, {
          method: "PATCH",
          data: {
            ...data, starts, minutes, finalRound: fd.has("finalRound"),
            overlapIds: fd.has("confirmOverlap") ? pendingEvent.overlapIds : [],
            revision: app.revision, previousStatus: event.status,
            previousStarts: event.starts,
            previousEnds: event.ends,
          },
        });
      } else {
        await api("applications/" + app.id + "/events", {
          method: "POST",
          data: {
            ...data,
            kind,
            starts,
            minutes,
            finalRound: fd.has("finalRound"),
            overlapIds: fd.has("confirmOverlap") ? pendingEvent.overlapIds : [],
            inviteId: invite?.id,
          },
        });
      }
      modal.close();
      notify(
        event
          ? "Event rescheduled"
          : kind === "interview" && starts + minutes * 60000 <= Date.now() ? "Past interview saved as completed"
          : kind === "prep"
            ? "Prep session saved"
            : "Interview linked to " + app.company,
      );
      if (
        (event && route().view === "calendar") ||
        (!event && kind === "prep")
      ) {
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
  const target = ev.target.closest("[data-act]");
  if (!target) {
    const row = ev.target.closest("tr[data-route]");
    if (row && !linkEl) go(row.dataset.route);
    return;
  }
  if (target.tagName === "A") ev.preventDefault();
  if (target.disabled) return;
  if (!modal.open && root.contains(target)) modalOpener = target;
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
    form.querySelector("[data-overlap]")?.remove();
    if (form.dataset.form === "event" && error.overlapIds?.length) {
      pendingEvent.overlapIds = error.overlapIds;
      form.querySelector(".actions").insertAdjacentHTML("beforebegin", '<label class="check" data-overlap><input type="checkbox" name="confirmOverlap"> Keep the existing calendar entries and save this interview at this time</label>');
    }
    showError(error, form);
  } finally {
    busyForms.delete(form);
    if (control) control.disabled = false;
  }
});
document.addEventListener("input", (ev) => {
  const field = ev.target;
  if (field.form?.dataset.form === "event" && ["starts","minutes"].includes(field.name)) field.form.querySelector("[data-overlap]")?.remove();
  const intakeForm = field.form?.dataset.form;
  if (
    ["capture", "capture-confirm", "import-job", "log-applied"].includes(
      intakeForm,
    ) &&
    field.name &&
    field.name !== "allowDuplicate"
  ) {
    captureDraft = {
      ...captureDraft,
      [intakeForm === "import-job" ? "importUrl" : field.name]: field.value,
    };
    writeIntake(session.workspaceKey, route().view, captureDraft);
    if (intakeForm === "log-applied" && field.name === "source") {
      const host = field.form.querySelector("[data-intake-matches]");
      host.dataset.source = "";
      showCaptureMatches(field.form, []);
    }
  }
  if (ev.target.id === "workspace-search") {
    const f = filters[route().view];
    if (!f) return;
    f.q = ev.target.value;
    f.page = 1;
    rememberList(route().view);
    sequence++;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => render({ preserveSearch: true }), 180);
  }
  if (ev.target.id === "version-search") {
    const filter = route().view === "resumes" ? libraryFilter : versionFilter;
    filter.q = ev.target.value;
    filter.page = 1;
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
  if (el.form?.dataset.form === "log-applied" && el.name === "source")
    void checkCaptureMatches(el.form, el.value);
  if (el.id === "intake-stage") {
    const outcome = document.getElementById("intake-outcome");
    outcome.hidden = el.value !== "result";
    outcome.querySelector("select").disabled = outcome.hidden;
  }
  if (el.matches("[data-role-file]")) {
    attachRoleFile(el.closest(".pdf-drop"), Array.from(el.files));
    return;
  }
  if (el.id === "sort" || el.id === "due" || el.id === "sent-filter") {
    const f = filters[view];
    if (el.id === "sort") f.sort = el.value;
    else if (el.id === "due") f.due = el.checked;
    else f.sent = el.value;
    f.page = 1;
    rememberList(view);
    render({ focusControl: el.id === "sort" ? el.id : "list-filters-trigger" });
  }
  if (el.id === "library-kind") {
    Object.assign(libraryFilter, { kind: el.value, q: "", page: 1 });
    render({ focusControl: el.id });
    return;
  }
  if (el.name === "eventPolicy")
    document.querySelector("#event-policy-details").hidden =
      el.value !== "custom";
  if (el.id === "stage-select")
    document.querySelector("#outcome").hidden = el.value !== "result";
  if (el.id === "point-origin") {
    const area = document.querySelector("#point-reference");
    area.hidden = el.value === "personal";
    area.querySelector("textarea").required = !area.hidden;
    document.querySelector("#source-original").textContent =
      {
        resume: active.packet.resume.content,
        transcript: active.resumeTranscript || "",
        posting: active.packet.posting,
        note: active.packet.note,
      }[el.value] || "";
  }
});
mountDocumentTools({
  onChoose: async (id) => {
    await saveDraft(id, active.draft_note);
    go("angle/" + active.id);
  },
  onChanged: async (kind) => {
    if (kind === "transcript" && route().view === "compare") return;
    if (["kind","rename"].includes(kind) && modal.open) modal.close();
    await render();
  },
  onError: showError,
});
window.addEventListener("beforeunload", (event) => {
  const form = root.querySelector('form[data-form="angle"]');
  if (form && form.elements.note.value.trim() !== (active?.draft_note || "")) {
    event.preventDefault();
    event.returnValue = "";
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
    folder?.parentElement.querySelector('[data-file-kind="resume"] .pdf-drop');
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
async function checkWorkspace() {
  if (!session || switchingWorkspace || accountPending) return;
  try {
    const current = await api("session");
    bindWorkspace(current.workspaceKey);
  } catch {
    // A disconnected tab will retry when the user returns or makes a request.
  }
}
window.addEventListener("pageshow", (event) => {
  if (event.persisted) void checkWorkspace();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") void checkWorkspace();
});
render();

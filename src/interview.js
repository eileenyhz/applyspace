import {
  e,
  button,
  link,
  submit,
  idAttr,
  dateTimeLocal,
  formatDay,
  formatTime,
} from "./ui.js";
import { interviewPackButton } from "./interview-pack.js";

export function eventEditButton(ev, appId) {
  return button(
    ev.status === "cancelled" ? "Schedule again" : ev.status === "completed" ? "Edit details" : "Edit / reschedule",
    "reschedule",
    "quiet",
    idAttr(ev.id) + ' data-app="' + e(appId) + '"',
  );
}

export function inboxInvitationActions(invite) {
  if (!invite.application_id)
    return button("Match application", "match", "primary", idAttr(invite.id));
  const schedule = !invite.event_id && invite.application_stage !== "result"
    ? button("Schedule interview", "schedule-invite", "", idAttr(invite.id))
    : "";
  return (
    interviewPackButton(invite.application_id, invite.id) +
    (invite.event_status === "cancelled" && invite.application_stage !== "result"
      ? eventEditButton({id: invite.event_id, status: "cancelled"}, invite.application_id) : schedule) +
    link("Open #" + invite.code, "application/" + invite.application_id)
  );
}

export function pendingRoleInvitations(app) {
  const pending = (app.invitations || []).filter((invite) => !invite.event_id);
  return pending
    .map(
      (invite) =>
        '<div class="line"><div><b>' +
        e(invite.subject) +
        "</b><small>" +
        e(invite.sender) +
        ' · Time pending</small><details><summary>Read invitation</summary><p class="source-text">' +
        e(invite.body) +
        "</p></details></div>" +
        (app.stage === "result"
          ? ""
          : button(
              "Schedule interview",
              "schedule-invite",
              "",
              idAttr(invite.id) + ' data-app="' + e(app.id) + '"',
            )) +
        "</div>",
    )
    .join("");
}
export function eventPolicyField(app) {
  const events = (app.events || []).filter(
    (ev) => ev.status === "scheduled" && ev.ends > Date.now(),
  );
  if (!events.length || app.stage === "result") return "";
  return (
    '<label>Upcoming events<select name="eventPolicy"><option value="">Choose what happens to ' +
    events.length +
    " upcoming event" +
    (events.length === 1 ? "" : "s") +
    '</option><option value="cancel">Cancel upcoming events</option><option value="keep">Keep upcoming events</option><option value="custom">Choose for each event</option></select></label><div class="stack" id="event-policy-details" hidden>' +
    events
      .map(
        (ev) =>
          '<label class="check"><input type="checkbox" name="keepEventIds" value="' +
          e(ev.id) +
          '" checked> Keep ' +
          e(ev.title) +
          " · " +
          e(formatDay(ev.starts)) +
          " · " +
          e(formatTime(ev.starts)) +
          "</label>",
      )
      .join("") +
    "</div>"
  );
}

export function eventForm(app, kind, invite = null, event = null) {
  const editing = !!event,
    interview = kind === "interview";
  const next = (app.events || []).find(
    (ev) =>
      ev.kind === "interview" &&
      ev.status === "scheduled" &&
      ev.starts > Date.now(),
  );
  let start = event?.starts;
  if (!editing && !interview) {
    const earliest = Date.now() + 60000;
    start = next
      ? Math.min(Date.now() + 86400000, next.starts - 31 * 60000)
      : Date.now() + 86400000;
    if (start < earliest) start = next.ends;
  }
  const context =
    '<p class="context">' +
    e(app.company) +
    " · " +
    e(app.role) +
    " · #" +
    e(app.code) +
    "</p>";
  const source = invite
    ? '<section class="notice"><b>Original invitation · ' +
      e(invite.sender) +
      "</b><p>" +
      e(invite.subject) +
      '</p><p class="source-text">' +
      e(invite.body) +
      "</p></section>"
    : "";
  const title = "<label>" +
      (interview ? "Interview round" : "Session title") +
      '<input name="title" required maxlength="160" value="' +
      e(
        (event?.title || invite?.subject || (interview ? "" : "Interview preparation")).slice(
          0,
          160,
        ),
      ) +
      '"></label>';
  const limits =
    '<div class="form-pair"><label>Start time<input type="datetime-local" name="starts" required value="' +
    (start ? dateTimeLocal(start) : "") +
    '"></label><label>Minutes<input type="number" name="minutes" min="5" max="480" step="1" required value="' +
    (editing ? (event.ends - event.starts) / 60000 : 30) +
    '"></label></div><p class="muted">' +
    e(Intl.DateTimeFormat().resolvedOptions().timeZone) +
    "</p>";
  const extra = (interview
        ? '<label>Contact<input name="contact" maxlength="160" value="' +
          e((event?.contact ?? invite?.sender ?? "").slice(0, 160)) +
          '"></label><label class="check"><input type="checkbox" name="finalRound"' + (event?.final_round ? " checked" : "") + '> Final interview round</label>'
        : "") +
      '<label>Notes <span class="muted">Optional</span><textarea name="note" maxlength="5000" rows="3">' + e(event?.note || "") + '</textarea></label>';
  const later =
    invite && !editing && !invite.application_id
      ? button("Link now, schedule later", "link-invite-only")
      : "";
  const save = editing
    ? "Save changes"
    : !interview
      ? "Save prep session"
      : later
        ? "Link invitation & save round"
        : "Save interview";
  const before =
    !interview && next
      ? '<p class="muted">Next scheduled interview · ' +
        e(formatDay(next.starts)) +
        " · " +
        e(formatTime(next.starts)) +
        ". You can also schedule prep for a later round.</p>"
      : "";
  return (
    '<form class="form" data-form="event">' +
    context +
    source +
    title +
    before +
    (interview && !editing ? '<small>Past interviews are saved as completed once their end time has passed.</small>' : '') +
    limits +
    extra +
    '<div class="actions">' +
    submit(save) +
    later +
    "</div></form>"
  );
}

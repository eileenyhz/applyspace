import {
  field,
  choice,
  getApp,
  first,
  rows,
  statement,
  json,
  newId,
  timestamp,
  reject,
  missing,
  conflict,
} from "./common.js";

export async function listEvents(ctx, params) {
  const from = Number(params.get("from")),
    to = Number(params.get("to"));
  if (
    !Number.isSafeInteger(from) ||
    !Number.isSafeInteger(to) ||
    to <= from ||
    to - from > 100 * 86400000
  )
    reject(400, "Choose a calendar range of up to 100 days.");
  return json({
    items: await rows(
      ctx,
      `SELECT e.id,e.application_id,e.kind,e.title,e.starts,e.ends,e.status,e.contact,e.note,
    e.final_round,a.code,a.company,a.role,(a.packet IS NOT NULL) AS has_packet FROM events e JOIN applications a ON a.owner=e.owner AND a.id=e.application_id
    WHERE e.owner=? AND e.starts<? AND e.ends>? ORDER BY e.starts,e.id`,
      ctx.owner,
      to,
      from,
    ),
  });
}
export async function addEvent(ctx, id, data) {
  const app = await getApp(ctx, id);
  if (!app.submitted)
    reject(409, "Record the submission before scheduling an event.");
  if (app.stage === "result")
    reject(409, "Reopen the application before adding another event.");
  const kind = choice(data.kind, ["interview", "prep"], "event type");
  const title = field(data.title, "an event title", 160, true);
  const { start, duration } = slotTime(data);
  const end = start + duration * 60000,
    eventId = newId(),
    now = timestamp();
  const inviteId = field(data.inviteId, "invitation", 80) || null;
  if (inviteId && kind !== "interview")
    reject(400, "Link invitations to an interview round.");
  const insert = statement(
    ctx,
    `INSERT INTO events(owner,id,application_id,kind,title,starts,ends,contact,note,status,final_round,created)
    SELECT ?,?,?,?,?,?,?,?,?,'scheduled',?,? WHERE EXISTS(SELECT 1 FROM applications WHERE owner=? AND id=? AND submitted IS NOT NULL AND stage!='result')
    AND (? IS NULL OR EXISTS(SELECT 1 FROM invitations WHERE owner=? AND id=? AND event_id IS NULL AND (application_id IS NULL OR application_id=?)))
    AND NOT EXISTS(SELECT 1 FROM events WHERE owner=? AND status='scheduled' AND starts<? AND ends>?)
    AND (?!='prep' OR NOT EXISTS(SELECT 1 FROM events WHERE owner=? AND application_id=? AND kind='interview'
      AND status='scheduled' AND starts>=? AND starts<?))`,
    ctx.owner,
    eventId,
    id,
    kind,
    title,
    start,
    end,
    field(data.contact, "contact", 160),
    field(data.note, "invitation or notes", 5000),
    Number(kind === "interview" && data.finalRound === true),
    now,
    ctx.owner,
    id,
    inviteId,
    ctx.owner,
    inviteId,
    id,
    ctx.owner,
    end,
    start,
    kind,
    ctx.owner,
    id,
    Date.now(),
    end,
  );
  const update = statement(
    ctx,
    `UPDATE applications SET stage=CASE WHEN ?='interview' THEN 'interviewing' ELSE stage END,
    updated=?, revision=revision+1 WHERE owner=? AND id=? AND EXISTS(SELECT 1 FROM events WHERE owner=? AND id=?)`,
    kind,
    now,
    ctx.owner,
    id,
    ctx.owner,
    eventId,
  );
  const batch = [insert, update];
  if (inviteId)
    batch.push(
      statement(
        ctx,
        "UPDATE invitations SET application_id=?,event_id=? WHERE owner=? AND id=? AND EXISTS(SELECT 1 FROM events WHERE owner=? AND id=?)",
        id,
        eventId,
        ctx.owner,
        inviteId,
        ctx.owner,
        eventId,
      ),
    );
  const [saved] = await ctx.db.batch(batch);
  if (!saved.meta.changes && inviteId) {
    const prior = await first(
      ctx,
      `SELECT i.event_id,i.application_id,e.title,e.starts,e.ends,e.status,e.contact,e.note,e.final_round
      FROM invitations i LEFT JOIN events e ON e.owner=i.owner AND e.id=i.event_id WHERE i.owner=? AND i.id=?`,
      ctx.owner,
      inviteId,
    );
    if (!prior || (prior.application_id && prior.application_id !== id))
      reject(
        409,
        "This invitation is no longer available for this role. Check the inbox.",
      );
    if (prior.event_id) {
      if (
        prior.status === "scheduled" &&
        prior.title === title &&
        prior.starts === start &&
        prior.ends === end &&
        prior.contact === (data.contact || "").trim() &&
        prior.note === (data.note || "").trim() &&
        prior.final_round === Number(data.finalRound === true)
      )
        return json({ id: prior.event_id });
      reject(
        409,
        "This invitation already has an event. Open the role to view or reschedule it.",
      );
    }
  }
  if (!saved.meta.changes)
    reject(
      409,
      "Time unavailable. Check for overlap and finish preparation before the next interview.",
    );
  return json({ id: eventId }, 201);
}
function slotTime(data) {
  const start = Number(data.starts),
    duration = Number(data.minutes);
  if (
    !Number.isSafeInteger(start) ||
    start < Date.now() - 60000 ||
    start > Date.now() + 5 * 366 * 86400000 ||
    !Number.isInteger(duration) ||
    duration < 5 ||
    duration > 480
  )
    reject(400, "Choose a future time and a duration from 5 to 480 minutes.");
  return { start, duration };
}
async function reschedule(ctx, id, data) {
  const event = await first(
    ctx,
    "SELECT application_id,kind,starts,ends,status FROM events WHERE owner=? AND id=?",
    ctx.owner,
    id,
  );
  if (!event) missing();
  if (event.status !== "scheduled")
    reject(409, "This event is no longer scheduled.");
  const { start, duration } = slotTime(data),
    end = start + duration * 60000;
  if (event.starts === start && event.ends === end)
    return json({ id, starts: start, ends: end });
  if (event.starts !== data.previousStarts || event.ends !== data.previousEnds)
    conflict();
  const result = await ctx.db.batch([
    statement(
      ctx,
      `UPDATE events SET starts=?,ends=? WHERE owner=? AND id=? AND status='scheduled' AND starts=? AND ends=?
      AND NOT EXISTS (SELECT 1 FROM events WHERE owner=? AND id!=? AND status='scheduled' AND starts<? AND ends>?)
      AND (?!='prep' OR NOT EXISTS (SELECT 1 FROM events WHERE owner=? AND application_id=? AND kind='interview'
        AND status='scheduled' AND starts>=? AND starts<?))`,
      start,
      end,
      ctx.owner,
      id,
      event.starts,
      event.ends,
      ctx.owner,
      id,
      end,
      start,
      event.kind,
      ctx.owner,
      event.application_id,
      Date.now(),
      end,
    ),
    statement(
      ctx,
      "UPDATE applications SET updated=?,revision=revision+1 WHERE owner=? AND id=? AND changes()=1",
      timestamp(),
      ctx.owner,
      event.application_id,
    ),
  ]);
  if (!result[0].meta.changes)
    reject(
      409,
      "Time unavailable or event changed. Check the calendar and try another time.",
    );
  return json({ id, starts: start, ends: end });
}
export async function changeEvent(ctx, id, data) {
  if (Object.hasOwn(data, "starts")) return reschedule(ctx, id, data);
  const status = choice(
    data.status,
    ["completed", "cancelled"],
    "event status",
  );
  const event = await first(
    ctx,
    "SELECT id,application_id,status,kind,final_round FROM events WHERE owner=? AND id=?",
    ctx.owner,
    id,
  );
  if (!event) missing();
  if (event.status === status) return json({ id, status });
  if (event.status !== "scheduled") conflict();
  const updateEvent = statement(
    ctx,
    "UPDATE events SET status=? WHERE owner=? AND id=? AND status='scheduled'",
    status,
    ctx.owner,
    id,
  );
  const final =
    event.kind === "interview" &&
    event.final_round === 1 &&
    status === "completed";
  const updateApp = statement(
    ctx,
    `UPDATE applications SET updated=?,revision=revision+1,stage=CASE WHEN ?=1 AND stage='interviewing'
    AND NOT EXISTS(SELECT 1 FROM events WHERE owner=? AND application_id=? AND kind='interview' AND status='scheduled' AND ends>?)
    THEN 'decision' ELSE stage END WHERE owner=? AND id=? AND changes()=1`,
    timestamp(),
    Number(final),
    ctx.owner,
    event.application_id,
    Date.now(),
    ctx.owner,
    event.application_id,
  );
  const [changed] = await ctx.db.batch([updateEvent, updateApp]);
  if (!changed.meta.changes) conflict();
  return json({ id, status });
}

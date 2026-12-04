import {
  ApiError,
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
// Compare against scheduled events inside the write so concurrent sessions cannot bypass a warning.
function calendarSlot(
  ctx,
  appId,
  kind,
  data,
  eventId = "",
  historical = false,
) {
  const start = Number(data.starts),
    minutes = Number(data.minutes);
  const now = Date.now(),
    end = start + minutes * 60000;
  if (
    !Number.isSafeInteger(start) ||
    start <= 0 ||
    start > now + 5 * 366 * 86400000 ||
    !Number.isInteger(minutes) ||
    minutes < 5 ||
    minutes > 480
  )
    reject(400, "Choose a valid date and 5 to 480 minutes.");
  if (kind === "prep" && !historical && start < now - 60000)
    reject(400, "Choose a future time for preparation.");
  if (historical && end > now)
    reject(400, "A completed event must end in the past.");
  const ids = data.overlapIds ?? [];
  if (
    !Array.isArray(ids) ||
    ids.length > 100 ||
    ids.some((id) => typeof id !== "string" || id.length > 80)
  )
    reject(400, "Review the calendar conflicts again.");
  const overlaps = `e.owner=? AND e.id<>? AND e.status='scheduled' AND e.starts<? AND e.ends>?
    AND NOT (?='interview' AND e.kind='interview' AND e.id IN (SELECT value FROM json_each(?)))`;
  const overlapArgs = [
    ctx.owner,
    eventId,
    end,
    start,
    kind,
    JSON.stringify(ids),
  ];
  // Prep may fall between rounds. If future rounds exist, one must still follow the prep.
  const rounds =
    "SELECT 1 FROM events WHERE owner=? AND application_id=? AND kind='interview' AND status='scheduled' AND starts>=?";
  const guard = `NOT EXISTS(SELECT 1 FROM events e WHERE ${overlaps})
    AND (?<>'prep' OR NOT EXISTS(${rounds}) OR EXISTS(${rounds}))`;
  return {
    start,
    end,
    now,
    guard,
    args: [...overlapArgs, kind, ctx.owner, appId, now, ctx.owner, appId, end],
    async explain() {
      const hits = await rows(
        ctx,
        `SELECT e.id,e.kind,e.title,a.company,a.role FROM events e JOIN applications a
        ON a.owner=e.owner AND a.id=e.application_id WHERE ${overlaps} ORDER BY e.starts,e.id LIMIT 101`,
        ...overlapArgs,
      );
      if (hits.length) {
        const message =
          "Time overlaps " +
          hits
            .slice(0, 5)
            .map((h) => h.company + " · " + h.role + " · " + h.title)
            .join(", ") +
          ".";
        const error = new ApiError(409, message);
        if (
          kind === "interview" &&
          hits.length <= 100 &&
          hits.every((h) => h.kind === "interview")
        )
          error.overlapIds = [
            ...new Set([...ids, ...hits.map((h) => h.id)]),
          ].slice(0, 100);
        throw error;
      }
      if (kind === "prep")
        reject(
          409,
          "Choose a preparation time that ends before an upcoming interview for this role.",
        );
      conflict();
    },
  };
}
function eventText(data) {
  return [
    field(data.title, "an event title", 160, true),
    field(data.contact, "contact", 160),
    field(data.note, "notes", 5000),
  ];
}
export async function addEvent(ctx, id, data) {
  const app = await getApp(ctx, id);
  if (!app.submitted || app.stage === "result")
    reject(409, "Choose an active submitted application.");
  const kind = choice(data.kind, ["interview", "prep"], "event type");
  const slot = calendarSlot(ctx, id, kind, data);
  const status =
    kind === "interview" && slot.end <= slot.now ? "completed" : "scheduled";
  const [title, contact, note] = eventText(data);
  const invite = field(data.inviteId, "invitation", 80) || null;
  if (invite && kind !== "interview")
    reject(400, "Only interviews can be linked to an invitation.");
  const eventId = newId(),
    final = Number(kind === "interview" && data.finalRound === true);
  const batch = [
    statement(
      ctx,
      `INSERT INTO events(owner,id,application_id,kind,title,starts,ends,contact,note,status,final_round,created)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM applications WHERE owner=? AND id=? AND submitted IS NOT NULL AND stage<>'result')
    AND (? IS NULL OR EXISTS(SELECT 1 FROM invitations WHERE owner=? AND id=? AND event_id IS NULL AND (application_id IS NULL OR application_id=?)))
    AND ${slot.guard}`,
      ctx.owner,
      eventId,
      id,
      kind,
      title,
      slot.start,
      slot.end,
      contact,
      note,
      status,
      final,
      timestamp(),
      ctx.owner,
      id,
      invite,
      ctx.owner,
      invite,
      id,
      ...slot.args,
    ),
    statement(
      ctx,
      `UPDATE applications SET stage=CASE WHEN ?=1 AND ?='completed' AND NOT EXISTS(SELECT 1 FROM events WHERE owner=? AND application_id=? AND kind='interview' AND status='scheduled' AND ends>?) THEN 'decision'
      WHEN ?='interview' AND (stage IN ('submitted','screening') OR ?='scheduled') THEN 'interviewing' ELSE stage END,
      updated=?,revision=revision+1 WHERE owner=? AND id=? AND EXISTS(SELECT 1 FROM events WHERE owner=? AND id=?)`,
      final,
      status,
      ctx.owner,
      id,
      slot.now,
      kind,
      status,
      timestamp(),
      ctx.owner,
      id,
      ctx.owner,
      eventId,
    ),
  ];
  if (invite)
    batch.push(
      statement(
        ctx,
        `UPDATE invitations SET application_id=?,event_id=? WHERE owner=? AND id=?
    AND EXISTS(SELECT 1 FROM events WHERE owner=? AND id=?)`,
        id,
        eventId,
        ctx.owner,
        invite,
        ctx.owner,
        eventId,
      ),
    );
  const [saved] = await ctx.db.batch(batch);
  if (!saved.meta.changes) {
    if (invite) {
      const prior = await first(
        ctx,
        `SELECT i.application_id,i.event_id,e.starts,e.ends,e.title,e.contact,e.note,e.final_round,e.status FROM invitations i LEFT JOIN events e
        ON e.owner=i.owner AND e.id=i.event_id WHERE i.owner=? AND i.id=?`,
        ctx.owner,
        invite,
      );
      if (!prior || (prior.application_id && prior.application_id !== id))
        reject(409, "Invitation unavailable for this role.");
      if (prior.event_id) {
        if (
          prior.starts === slot.start &&
          prior.ends === slot.end &&
          prior.title === title &&
          prior.contact === contact &&
          prior.note === note &&
          prior.final_round === final &&
          prior.status === status
        )
          return json({ id: prior.event_id, status });
        reject(
          409,
          "This invitation is already linked. Edit its existing round.",
        );
      }
    }
    await slot.explain();
  }
  return json({ id: eventId, status }, 201);
}
async function ownedEvent(ctx, id) {
  const event = await first(
    ctx,
    "SELECT * FROM events WHERE owner=? AND id=?",
    ctx.owner,
    id,
  );
  if (!event) missing();
  return event;
}
function touchApp(ctx, event, stageAction = "") {
  return statement(
    ctx,
    `UPDATE applications SET updated=?,revision=revision+1,stage=CASE
    WHEN ?='restore' AND stage='decision' THEN 'interviewing'
    WHEN ?='finish' AND stage='interviewing' AND NOT EXISTS(SELECT 1 FROM events WHERE owner=? AND application_id=?
      AND kind='interview' AND status='scheduled' AND ends>?) THEN 'decision' ELSE stage END
    WHERE owner=? AND id=? AND changes()=1`,
    timestamp(),
    stageAction,
    stageAction,
    ctx.owner,
    event.application_id,
    Date.now(),
    ctx.owner,
    event.application_id,
  );
}
export async function changeEvent(ctx, id, data) {
  const ev = await ownedEvent(ctx, id);
  if (Object.hasOwn(data, "starts")) {
    const slot = calendarSlot(
      ctx,
      ev.application_id,
      ev.kind,
      data,
      id,
      ev.status === "completed",
    );
    const [title, contact, note] = eventText({ ...ev, ...data });
    const final =
      data.finalRound === undefined
        ? ev.final_round
        : Number(ev.kind === "interview" && data.finalRound === true);
    const status =
      ev.status === "completed" ||
      (ev.kind === "interview" && slot.end <= slot.now)
        ? "completed"
        : "scheduled";
    if (
      ev.starts === slot.start &&
      ev.ends === slot.end &&
      ev.status === status &&
      ev.title === title &&
      ev.contact === contact &&
      ev.note === note &&
      ev.final_round === final
    )
      return json({ id, status });
    if (
      ev.starts !== data.previousStarts ||
      ev.ends !== data.previousEnds ||
      (data.previousStatus && data.previousStatus !== ev.status)
    )
      conflict();
    const [saved] = await ctx.db.batch([
      statement(
        ctx,
        `UPDATE events SET starts=?,ends=?,status=?,title=?,contact=?,note=?,final_round=?
      WHERE owner=? AND id=? AND starts=? AND ends=? AND status=? AND title=? AND note=? AND contact=? AND final_round=?
      AND (? IS NULL OR EXISTS(SELECT 1 FROM applications WHERE owner=? AND id=? AND revision=?))
      AND (status<>'cancelled' OR EXISTS(SELECT 1 FROM applications WHERE owner=? AND id=? AND stage<>'result'))
      AND ${slot.guard}`,
        slot.start,
        slot.end,
        status,
        title,
        contact,
        note,
        final,
        ctx.owner,
        id,
        ev.starts,
        ev.ends,
        ev.status,
        ev.title,
        ev.note,
        ev.contact,
        ev.final_round,
        data.revision ?? null,
        ctx.owner,
        ev.application_id,
        data.revision ?? null,
        ctx.owner,
        ev.application_id,
        ...slot.args,
      ),
      touchApp(
        ctx,
        ev,
        final && status === "completed"
          ? "finish"
          : ev.status === "cancelled" &&
              ev.kind === "interview" &&
              status === "scheduled"
            ? "restore"
            : "",
      ),
    ]);
    if (!saved.meta.changes) await slot.explain();
    return json({ id, status });
  }
  const status = choice(
    data.status,
    ["scheduled", "completed", "cancelled"],
    "event status",
  );
  if (ev.status === status) return json({ id, status });
  if (status === "completed" && ev.ends > Date.now())
    reject(409, "Complete this event after its end time.");
  if (
    status === "scheduled"
      ? ev.status !== "completed"
      : ev.status !== "scheduled"
  )
    conflict();
  const [saved] = await ctx.db.batch([
    statement(
      ctx,
      `UPDATE events SET status=? WHERE owner=? AND id=? AND status=?
    AND (?<>'scheduled' OR EXISTS(SELECT 1 FROM applications WHERE owner=? AND id=? AND stage<>'result'))`,
      status,
      ctx.owner,
      id,
      ev.status,
      status,
      ctx.owner,
      ev.application_id,
    ),
    touchApp(
      ctx,
      ev,
      ev.final_round && status === "completed"
        ? "finish"
        : ev.final_round && status === "scheduled"
          ? "restore"
          : "",
    ),
  ]);
  if (!saved.meta.changes) conflict();
  return json({ id, status });
}
export async function deleteEvent(ctx, id, data) {
  const ev = await ownedEvent(ctx, id);
  if (
    data.status !== ev.status ||
    data.starts !== ev.starts ||
    data.ends !== ev.ends
  )
    conflict();
  const [removed] = await ctx.db.batch([
    statement(
      ctx,
      "DELETE FROM events WHERE owner=? AND id=? AND status=? AND starts=? AND ends=?",
      ctx.owner,
      id,
      ev.status,
      ev.starts,
      ev.ends,
    ),
    touchApp(ctx, ev),
    statement(
      ctx,
      "UPDATE invitations SET event_id=NULL WHERE owner=? AND event_id=? AND NOT EXISTS(SELECT 1 FROM events WHERE owner=? AND id=?)",
      ctx.owner,
      id,
      ctx.owner,
      id,
    ),
  ]);
  if (!removed.meta.changes) conflict();
  return json({ deleted: true });
}

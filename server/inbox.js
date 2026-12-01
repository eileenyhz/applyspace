import { rows, run, field, json, newId, timestamp, missing } from "./common.js";

export async function listInvites(ctx) {
  return json({
    items: await rows(
      ctx,
      `SELECT i.id,i.sender,i.subject,i.body,i.application_id,i.event_id,i.created,
    a.company,a.role,a.code FROM invitations i LEFT JOIN applications a ON a.owner=i.owner AND a.id=i.application_id
    WHERE i.owner=? ORDER BY i.application_id IS NOT NULL,i.created DESC`,
      ctx.owner,
    ),
  });
}
export async function addInvite(ctx, data) {
  const id = newId();
  await run(
    ctx,
    `INSERT INTO invitations(owner,id,sender,subject,body,created) VALUES(?,?,?,?,?,?)`,
    ctx.owner,
    id,
    field(data.sender, "sender", 180, true),
    field(data.subject, "subject", 240, true),
    field(data.body, "invitation text", 16000, true),
    timestamp(),
  );
  return json({ id }, 201);
}
export async function removeInvite(ctx, id) {
  const res = await run(
    ctx,
    "DELETE FROM invitations WHERE owner=? AND id=?",
    ctx.owner,
    id,
  );
  if (!res.meta.changes) missing();
  return json({ deleted: true });
}
export async function calendarFile(ctx, params) {
  const start = Date.now() - 31 * 86400000;
  const events = await rows(
    ctx,
    `SELECT e.id,e.starts,e.ends,e.title,e.contact,e.note,a.company FROM events e JOIN applications a
    ON a.owner=e.owner AND a.id=e.application_id WHERE e.owner=? AND e.status!='cancelled' AND e.ends>=? ORDER BY e.starts`,
    ctx.owner,
    start,
  );
  const date = (ms) =>
    new Date(ms)
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, "");
  const esc = (text) =>
    String(text)
      .replace(/\\/g, "\\\\")
      .replace(/\r\n|\n|\r/g, "\\n")
      .replace(/,/g, "\\,")
      .replace(/;/g, "\\;");
  const stamp = date(Date.now()),
    lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//ApplySpace//Application calendar//EN",
      "CALSCALE:GREGORIAN",
    ];
  for (const e of events)
    lines.push(
      "BEGIN:VEVENT",
      "UID:" + e.id + "@applyspace",
      "DTSTAMP:" + stamp,
      "DTSTART:" + date(e.starts),
      "DTEND:" + date(e.ends),
      "SUMMARY:" + esc(e.company + " · " + e.title),
      "DESCRIPTION:" + esc([e.contact, e.note].filter(Boolean).join("\n")),
      "END:VEVENT",
    );
  lines.push("END:VCALENDAR");
  const enc = new TextEncoder();
  function fold(line) {
    let result = "",
      width = 0;
    for (const c of line) {
      const n = enc.encode(c).length;
      if (width + n > 75) {
        result += "\r\n ";
        width = 1;
      }
      result += c;
      width += n;
    }
    return result;
  }
  return new Response(lines.map(fold).join("\r\n") + "\r\n", {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": 'attachment; filename="ApplySpace.ics"',
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

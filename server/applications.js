import {
  choice,
  field,
  first,
  rows,
  run,
  getApp,
  json,
  newId,
  timestamp,
  missing,
  reject,
  conflict,
  plainPacket,
  positiveRevision,
  requireChange,
} from "./common.js";
import { listRoleFiles } from "./role-files.js";

export const MODES = ["Unspecified", "Hybrid", "Remote", "On-site"];
export const STAGES = [
  "draft",
  "submitted",
  "screening",
  "interviewing",
  "decision",
  "result",
];
export async function createApp(ctx, data) {
  const company = field(data.company, "company", 100, true);
  const role = field(data.role, "role", 150, true);
  field(data.posting, "the saved posting", 24000, true);
  const posting = data.posting;
  let originalPosting = null;
  if (data.originalPosting != null && data.originalPosting !== posting) {
    field(data.originalPosting, "the imported posting", 24000, true);
    originalPosting = data.originalPosting;
  }
  const mode = choice(
    data.workMode ?? "Unspecified",
    MODES,
    "work arrangement",
  );
  const id = data.requestId || newId(),
    now = timestamp();
  if (
    typeof id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      id,
    )
  )
    reject(400, "Invalid capture reference.");
  const prefix =
    company
      .normalize("NFKD")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 2) || "AP";
  const code = prefix + "-" + id.slice(0, 8).toUpperCase();
  await run(
    ctx,
    `INSERT INTO applications (owner,id,code,company,role,location,work_mode,source,posting,original_posting,
    stage,outcome,draft_resume,draft_note,packet,submitted,created,updated,revision)
    VALUES(?,?,?,?,?,?,?,?,?,?,'draft','',NULL,'',NULL,NULL,?,?,1) ON CONFLICT(owner,id) DO NOTHING`,
    ctx.owner,
    id,
    code,
    company,
    role,
    field(data.location, "location", 180),
    mode,
    field(data.source, "source", 1200),
    posting,
    originalPosting,
    now,
    now,
  );
  return json(await getApp(ctx, id), 201);
}
const SORTS = {
  updated: "a.updated DESC",
  company: "a.company COLLATE NOCASE, a.role COLLATE NOCASE",
  applied: "a.submitted IS NULL, a.submitted DESC",
  next: "next_starts IS NULL, next_starts",
};
export async function listApps(ctx, p) {
  const q = field(p.get("q"), "search", 180).toLowerCase();
  const stage = p.get("stage") || "all",
    onlyLocked = p.get("locked") === "1";
  if (stage !== "all") choice(stage, STAGES, "stage");
  const limit = Math.min(
    50,
    Math.max(1, Math.trunc(Number(p.get("limit")) || 10)),
  );
  const wantedPage = Math.max(1, Math.trunc(Number(p.get("page")) || 1));
  const now = Date.now(),
    terms = ["a.owner=?"],
    args = [ctx.owner];
  if (q) {
    terms.push(
      "instr(lower(a.company || ' ' || a.role || ' ' || '#' || a.code), ?) > 0",
    );
    args.push(q);
  }
  if (onlyLocked) terms.push("a.packet IS NOT NULL");
  if (stage !== "all") {
    terms.push("a.stage=?");
    args.push(stage);
  }
  if (p.get("due") === "1") {
    terms.push(`EXISTS(SELECT 1 FROM events e WHERE e.owner=a.owner AND e.application_id=a.id
      AND e.status='scheduled' AND e.starts BETWEEN ? AND ?)`);
    args.push(now, now + 4 * 86400000);
  }
  const where = terms.join(" AND ");
  const [count, groups] = await Promise.all([
    first(
      ctx,
      `SELECT count(*) AS n FROM applications a WHERE ${where}`,
      ...args,
    ),
    rows(
      ctx,
      "SELECT stage,count(*) AS n FROM applications WHERE owner=? GROUP BY stage",
      ctx.owner,
    ),
  ]);
  const pages = Math.max(1, Math.ceil(count.n / limit)),
    page = Math.min(pages, wantedPage);
  const fields = `a.id,a.code,a.company,a.role,a.stage,a.outcome,a.updated,a.submitted,
    json_extract(a.packet,'$.resume.label') AS version,
    (SELECT e.starts FROM events e WHERE e.owner=a.owner AND e.application_id=a.id AND e.status='scheduled' AND e.starts>=? ORDER BY e.starts LIMIT 1) AS next_starts,
    (SELECT e.title FROM events e WHERE e.owner=a.owner AND e.application_id=a.id AND e.status='scheduled' AND e.starts>=? ORDER BY e.starts LIMIT 1) AS next_title`;
  const sort = Object.hasOwn(SORTS, p.get("sort"))
    ? SORTS[p.get("sort")]
    : SORTS.updated;
  const items = await rows(
    ctx,
    `SELECT ${fields} FROM applications a WHERE ${where} ORDER BY ${sort},a.id LIMIT ? OFFSET ?`,
    now,
    now,
    ...args,
    limit,
    (page - 1) * limit,
  );
  return json({
    items,
    counts: Object.fromEntries(groups.map((g) => [g.stage, g.n])),
    total: count.n,
    page,
    pages,
    limit,
  });
}
export async function details(ctx, id) {
  const [app, events, points, files] = await Promise.all([
    getApp(ctx, id),
    rows(
      ctx,
      "SELECT id,kind,title,starts,ends,status,contact,note,final_round FROM events WHERE owner=? AND application_id=? ORDER BY starts",
      ctx.owner,
      id,
    ),
    rows(
      ctx,
      "SELECT id,text,source,quote,origin,status,revision FROM brief_points WHERE owner=? AND application_id=? ORDER BY created,id",
      ctx.owner,
      id,
    ),
    listRoleFiles(ctx, id),
  ]);
  return json({ ...app, events, points, files });
}
export async function saveDraft(ctx, id, data) {
  const app = await getApp(ctx, id);
  const resumeId = field(data.resumeId, "résumé version", 80) || null;
  if (
    resumeId &&
    !(await first(
      ctx,
      "SELECT id FROM resume_versions WHERE owner=? AND id=?",
      ctx.owner,
      resumeId,
    ))
  )
    missing();
  requireChange(
    await run(
      ctx,
      `UPDATE applications SET draft_resume=?,draft_note=?,updated=?,revision=revision+1
    WHERE owner=? AND id=? AND revision=?`,
      resumeId,
      field(data.note, "your angle", 3500),
      timestamp(),
      ctx.owner,
      app.id,
      positiveRevision(data.revision),
    ),
  );
  return json(await getApp(ctx, id));
}
export async function lockSubmission(ctx, id, data) {
  const app = await getApp(ctx, id);
  if (app.packet) reject(409, "This submission is already locked.");
  if (!app.draft_resume || data.confirm !== true)
    reject(400, "Choose a résumé, then confirm that you sent it.");
  const resume = await first(
    ctx,
    "SELECT id,label,content,filename,bytes FROM resume_versions WHERE owner=? AND id=?",
    ctx.owner,
    app.draft_resume,
  );
  if (!resume) missing();
  const now = timestamp();
  const applied = data.applied || now.slice(0, 10);
  if (
    typeof applied !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(applied) ||
    !Number.isFinite(Date.parse(applied)) ||
    new Date(applied).toISOString().slice(0, 10) !== applied ||
    applied > new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  )
    reject(400, "Check the submission date.");
  const packet = {
    resume,
    note: app.draft_note,
    posting: app.posting,
    ...(app.original_posting != null
      ? { originalPosting: app.original_posting }
      : {}),
    source: app.source,
    workMode: app.work_mode,
    location: app.location,
    company: app.company,
    role: app.role,
    captured: app.created,
    applied,
    lockedAt: now,
  };
  requireChange(
    await run(
      ctx,
      `UPDATE applications SET packet=?,stage='submitted',submitted=?,updated=?,revision=revision+1
    WHERE owner=? AND id=? AND packet IS NULL AND revision=?`,
      JSON.stringify(packet),
      applied,
      now,
      ctx.owner,
      id,
      positiveRevision(data.revision),
    ),
  );
  return json(await getApp(ctx, id));
}
export async function changeStage(ctx, id, data) {
  const app = await getApp(ctx, id);
  if (!app.packet)
    reject(
      409,
      "Confirm your submitted packet before updating its hiring stage.",
    );
  const stage = choice(data.stage, STAGES.slice(1), "hiring stage");
  const outcome =
    stage === "result"
      ? choice(data.outcome, ["offer", "rejected", "withdrawn"], "outcome")
      : "";
  requireChange(
    await run(
      ctx,
      "UPDATE applications SET stage=?,outcome=?,updated=?,revision=revision+1 WHERE owner=? AND id=? AND revision=?",
      stage,
      outcome,
      timestamp(),
      ctx.owner,
      id,
      positiveRevision(data.revision),
    ),
  );
  return json(await getApp(ctx, id));
}
export async function deleteApp(ctx, id, data) {
  const app = await getApp(ctx, id);
  if (data.code !== app.code)
    reject(400, "Enter the application ID to delete this file.");
  requireChange(
    await run(
      ctx,
      "DELETE FROM applications WHERE owner=? AND id=? AND revision=?",
      ctx.owner,
      id,
      positiveRevision(data.revision),
    ),
  );
  return json({ deleted: true });
}

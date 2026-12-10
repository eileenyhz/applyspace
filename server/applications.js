import {
  choice,
  field,
  first,
  rows,
  run,
  statement,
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
import {
  appliedDate,
  indexLegacySources,
  matchesForKey,
  sourceKeyOf,
} from "./intake.js";
import { listRoleFiles } from "./role-files.js";
import { listRoleInvites } from "./inbox.js";
import { supplementalTranscript } from "./documents.js";

export const MODES = ["Unspecified", "Hybrid", "Remote", "On-site"];
export const STAGES = [
  "draft",
  "submitted",
  "screening",
  "interviewing",
  "decision",
  "result",
];
function foldSearch(text) {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}
function searchable(company, role, code) {
  return foldSearch(company + " " + role + " #" + code);
}

// SQLite's built-in lower() only folds ASCII. Populate legacy records in bounded batches.
async function indexLegacyApplications(ctx) {
  for (;;) {
    const old = await rows(ctx, "SELECT id,company,role,code FROM applications WHERE owner=? AND search_text IS NULL LIMIT 100", ctx.owner);
    if (!old.length) return;
    const keys = old.map(a => ({ id: a.id, value: searchable(a.company, a.role, a.code) }));
    await run(ctx, `WITH keys AS (SELECT json_extract(value,'$.id') AS id, json_extract(value,'$.value') AS folded FROM json_each(?))
      UPDATE applications SET search_text=keys.folded FROM keys
      WHERE applications.id=keys.id AND applications.owner=? AND applications.search_text IS NULL`, JSON.stringify(keys), ctx.owner);
  }
}
export async function editApplication(ctx, id, data) {
  const app = await getApp(ctx, id);
  const company = field(data.company, "company", 100, true);
  const role = field(data.role, "role", 150, true);
  const source = field(data.source, "source", 1200);
  field(data.posting, "job description", 24000, !app.submitted);
  const posting = data.posting?.trim() ? data.posting : "";
  requireChange(await run(ctx, `UPDATE applications SET company=?,role=?,location=?,work_mode=?,source=?,source_key=?,
    original_posting=CASE WHEN original_posting IS NULL AND posting<>'' AND posting<>? THEN posting ELSE original_posting END,
    posting=?,search_text=?,updated=?,revision=revision+1 WHERE owner=? AND id=? AND revision=?`,
    company, role, field(data.location, "location", 180), choice(data.workMode, MODES, "work arrangement"),
    source, sourceKeyOf(source), posting, posting, searchable(company, role, app.code), timestamp(), ctx.owner, id, positiveRevision(data.revision)));
  return json(await getApp(ctx, id));
}
export async function createApp(ctx, data) {
  const company = field(data.company, "company", 100, true);
  const role = field(data.role, "role", 150, true);
  const alreadyApplied = data.alreadyApplied === true;
  field(data.posting, "the saved posting", 24000, !alreadyApplied);
  const posting = data.posting?.trim() ? data.posting : "";
  const applied = alreadyApplied ? appliedDate(data.applied) : null;
  const stage = alreadyApplied
    ? choice(data.stage || "submitted", STAGES.slice(1), "hiring stage")
    : "draft";
  const outcome =
    stage === "result"
      ? choice(data.outcome, ["offer", "rejected", "withdrawn"], "outcome")
      : "";
  const source = field(data.source, "source", 1200);
  const key = sourceKeyOf(source);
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
  if (key) await indexLegacySources(ctx);
  const result = await run(
    ctx,
    `INSERT INTO applications (owner,id,code,company,role,location,work_mode,source,source_key,posting,original_posting,
    stage,outcome,draft_resume,draft_note,packet,submitted,created,updated,revision,search_text)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?, ?,NULL,'',NULL,?,?,?,1,?
    WHERE ?=1 OR NOT EXISTS (SELECT 1 FROM applications WHERE owner=? AND source_key=?)
    ON CONFLICT(owner,id) DO NOTHING`,
    ctx.owner,
    id,
    code,
    company,
    role,
    field(data.location, "location", 180),
    mode,
    source,
    key,
    posting,
    originalPosting,
    stage,
    outcome,
    applied,
    now,
    now,
    searchable(company, role, code),
    Number(!key || data.allowDuplicate === true),
    ctx.owner,
    key,
  );
  if (
    !result.meta.changes &&
    !(await first(
      ctx,
      "SELECT id FROM applications WHERE owner=? AND id=?",
      ctx.owner,
      id,
    ))
  ) {
    return json({ duplicate: true, matches: await matchesForKey(ctx, key) });
  }
  return json(await getApp(ctx, id), 201);
}
const SORTS = {
  updated: "a.updated DESC",
  company: "a.company COLLATE NOCASE, a.role COLLATE NOCASE",
  applied: "a.submitted IS NULL, a.submitted DESC",
  next: "next_starts IS NULL, next_starts",
};
export async function listApps(ctx, p) {
  const q = foldSearch(field(p.get("q"), "search", 180));
  const stage = p.get("stage") || "all";
  if (stage !== "all") choice(stage, STAGES, "stage");
  const sent = p.get("sent");
  if (sent) choice(sent, ["recorded", "missing"], "résumé status");
  const limit = Math.min(
    50,
    Math.max(1, Math.trunc(Number(p.get("limit")) || 10)),
  );
  const wantedPage = Math.max(1, Math.trunc(Number(p.get("page")) || 1));
  const now = Date.now(),
    terms = ["a.owner=?"],
    args = [ctx.owner];
  if (q.trim()) await indexLegacyApplications(ctx);
  for (const term of new Set(q.split(/\s+/).filter(Boolean))) {
    terms.push(
      "instr(a.search_text, ?) > 0",
    );
    args.push(term);
  }
  if (p.get("locked") === "1") terms.push("a.packet IS NOT NULL");
  if (sent) {
    terms.push("a.submitted IS NOT NULL");
    terms.push(sent === "recorded"
      ? "json_extract(a.packet,'$.resume') IS NOT NULL"
      : "json_extract(a.packet,'$.resume') IS NULL");
  }
  if (p.get("submitted") === "1" || p.get("active") === "1")
    terms.push("a.submitted IS NOT NULL");
  if (p.get("active") === "1") terms.push("a.stage<>'result'");
  if (p.get("due") === "1") {
    terms.push(`EXISTS(SELECT 1 FROM events e WHERE e.owner=a.owner AND e.application_id=a.id
      AND e.status='scheduled' AND e.starts BETWEEN ? AND ?)`);
    args.push(now, now + 4 * 86400000);
  }
  const groups = await rows(
    ctx,
    `SELECT a.stage,count(*) AS n FROM applications a WHERE ${terms.join(" AND ")} GROUP BY a.stage`,
    ...args,
  );
  const counts = Object.fromEntries(groups.map((g) => [g.stage, g.n]));
  const total =
    stage === "all"
      ? groups.reduce((sum, group) => sum + group.n, 0)
      : counts[stage] || 0;
  if (stage !== "all") {
    terms.push("a.stage=?");
    args.push(stage);
  }
  const where = terms.join(" AND ");
  const pages = Math.max(1, Math.ceil(total / limit)),
    page = Math.min(pages, wantedPage);
  const fields = `a.id,a.code,a.company,a.role,a.stage,a.outcome,a.updated,a.submitted,a.revision,
    json_extract(a.packet,'$.resume.label') AS version,
    (SELECT e.starts FROM events e WHERE e.owner=a.owner AND e.application_id=a.id AND e.status='scheduled' AND e.starts>=? ORDER BY e.starts,e.id LIMIT 1) AS next_starts,
    (SELECT e.title FROM events e WHERE e.owner=a.owner AND e.application_id=a.id AND e.status='scheduled' AND e.starts>=? ORDER BY e.starts,e.id LIMIT 1) AS next_title`;
  const sort = Object.hasOwn(SORTS, p.get("sort"))
    ? SORTS[p.get("sort")]
    : SORTS.updated;
  const [items, upcoming] = await Promise.all([
    rows(ctx,
      `SELECT ${fields} FROM applications a WHERE ${where} ORDER BY ${sort},a.id LIMIT ? OFFSET ?`,
      now, now, ...args, limit, (page - 1) * limit,
    ),
    rows(ctx,
      `SELECT e.id,e.application_id,e.kind,e.title,e.starts,e.ends,a.company,a.role,a.code
       FROM events e JOIN applications a ON a.owner=e.owner AND a.id=e.application_id
       WHERE e.owner=? AND e.status='scheduled' AND e.starts>=?
       ORDER BY e.starts,e.id LIMIT 2`,
      ctx.owner, now,
    ),
  ]);
  return json({
    items,
    upcoming,
    counts,
    total,
    page,
    pages,
    limit,
  });
}
export async function details(ctx, id) {
  const [row, events, points, files, invitations] = await Promise.all([
    first(ctx, `SELECT a.*, r.label AS draftResumeLabel
      FROM applications a LEFT JOIN resume_versions r
        ON r.owner=a.owner AND r.id=a.draft_resume
      WHERE a.owner=? AND a.id=?`, ctx.owner, id),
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
    listRoleInvites(ctx, id),
  ]);
  const app = plainPacket(row);
  return json({
    ...app,
    events,
    points,
    files,
    invitations,
    resumeTranscript: await supplementalTranscript(ctx, app.packet),
  });
}
export async function saveDraft(ctx, id, data) {
  const app = await getApp(ctx, id);
  const reviewDate = data.reviewDate === undefined ? app.draft_review_date
    : data.reviewDate === "" ? "" : appliedDate(data.reviewDate);
  const resumeId = field(data.resumeId, "résumé version", 80) || null;
  if (
    resumeId &&
    !(await first(
      ctx,
      "SELECT id FROM resume_versions WHERE owner=? AND id=? AND kind='resume'",
      ctx.owner,
      resumeId,
    ))
  )
    missing();
  requireChange(
    await run(
      ctx,
      `UPDATE applications SET draft_resume=?,draft_note=?,draft_review_date=?,updated=?,revision=revision+1
    WHERE owner=? AND id=? AND revision=?
      AND (? IS NULL OR EXISTS (SELECT 1 FROM resume_versions AS r
        WHERE r.owner=applications.owner AND r.id=? AND r.kind='resume'))`,
      resumeId,
      field(data.note, "your angle", 3500),
      reviewDate,
      timestamp(),
      ctx.owner,
      app.id,
      positiveRevision(data.revision),
      resumeId,
      resumeId,
    ),
  );
  return json(await getApp(ctx, id));
}
export async function lockSubmission(ctx, id, data) {
  const app = await getApp(ctx, id);
  if (app.packet?.resume) reject(409, "You already confirmed the résumé sent for this application.");
  const direct = data.resumeId !== undefined;
  if (direct && !app.submitted)
    reject(409, "Record the application as submitted before adding its sent résumé.");
  const resumeId = direct ? field(data.resumeId, "résumé version", 80, true) : app.draft_resume;
  if (!resumeId || data.confirm !== true)
    reject(400, "Choose a résumé, then confirm that you sent it.");
  const resume = await first(
    ctx,
    "SELECT id,label,content,filename,bytes,CASE WHEN storage_key LIKE 'docx/%' THEN 'docx' ELSE 'pdf' END AS format FROM resume_versions WHERE owner=? AND id=? AND kind='resume'",
    ctx.owner,
    resumeId,
  );
  if (!resume) missing();
  const now = timestamp();
  const applied =
    app.submitted || appliedDate(data.applied || now.slice(0, 10));
  const packet = app.packet ? { ...app.packet, resume } : {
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
      `UPDATE applications SET packet=?,draft_resume=coalesce(draft_resume,?),stage=CASE WHEN stage='draft' THEN 'submitted' ELSE stage END,submitted=?,updated=?,revision=revision+1
    WHERE owner=? AND id=? AND json_extract(packet,'$.resume') IS NULL AND revision=?
      AND EXISTS (SELECT 1 FROM resume_versions r WHERE r.owner=applications.owner
        AND r.id=? AND r.kind='resume' AND r.label=? AND r.content=?)`,
      JSON.stringify(packet),
      resumeId,
      applied,
      now,
      ctx.owner,
      id,
      positiveRevision(data.revision),
      resumeId,
      resume.label,
      resume.content,
    ),
  );
  return json(await getApp(ctx, id));
}
export async function changeStage(ctx, id, data) {
  const app = await getApp(ctx, id);
  if (!app.submitted)
    reject(409, "Record the submission before updating the hiring stage.");
  const stage = choice(data.stage, STAGES.slice(1), "hiring stage");
  const outcome =
    stage === "result"
      ? choice(data.outcome, ["offer", "rejected", "withdrawn"], "outcome")
      : "";
  const closing = stage === "result" && app.stage !== "result";
  const policy = data.eventPolicy || "";
  if (closing && policy && !["cancel", "keep", "custom"].includes(policy))
    reject(400, "Choose what to do with upcoming events.");
  const kept = policy === "custom" ? data.keepEventIds : [];
  if (
    policy === "custom" &&
    (!Array.isArray(kept) ||
      kept.some((id) => typeof id !== "string" || id.length > 80))
  )
    reject(400, "Choose the events to keep.");
  const revision = positiveRevision(data.revision),
    now = Date.now();
  const updates = [
    statement(
      ctx,
      `UPDATE applications SET stage=?,outcome=?,updated=?,revision=revision+1
    WHERE owner=? AND id=? AND revision=? AND (?=0 OR ?!='' OR NOT EXISTS (
      SELECT 1 FROM events WHERE owner=? AND application_id=? AND status='scheduled' AND ends>?))`,
      stage,
      outcome,
      timestamp(),
      ctx.owner,
      id,
      revision,
      Number(closing),
      closing ? policy : "",
      ctx.owner,
      id,
      now,
    ),
  ];
  if (closing && (policy === "cancel" || policy === "custom"))
    updates.push(
      statement(
        ctx,
        `UPDATE events SET status='cancelled' WHERE owner=? AND application_id=?
      AND status='scheduled' AND ends>? AND changes()=1 AND id NOT IN (SELECT value FROM json_each(?))`,
        ctx.owner,
        id,
        now,
        JSON.stringify(kept),
      ),
    );
  const [changed] = await ctx.db.batch(updates);
  if (!changed.meta.changes) {
    const latest = await getApp(ctx, id);
    if (latest.revision !== revision) conflict();
    reject(
      409,
      "Choose whether to cancel or keep the upcoming calendar events.",
    );
  }
  return json(await getApp(ctx, id));
}
export async function deleteApp(ctx, id, data) {
  const app = await getApp(ctx, id);
  if (data.code !== app.code)
    reject(400, "Enter the application ID shown to confirm deletion.");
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

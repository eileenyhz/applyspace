import {
  field,
  getApp,
  json,
  positiveRevision,
  reject,
  requireChange,
  rows,
  run,
  statement,
  timestamp,
} from "./common.js";

// Keep identifiers in the query string: many career sites use them as the job ID.
export function sourceKeyOf(source) {
  if (!source || /\s/.test(source)) return "";
  let url;
  try {
    url = new URL(source.includes("://") ? source : "https://" + source);
  } catch {
    return "";
  }
  if (
    !["https:", "http:"].includes(url.protocol) ||
    !url.hostname.includes(".") ||
    url.username ||
    url.password
  )
    return "";
  for (const name of [...url.searchParams.keys()]) {
    if (/^(utm_.+|gclid|fbclid|gh_src)$/i.test(name))
      url.searchParams.delete(name);
  }
  url.searchParams.sort();
  let path = url.pathname.replace(/\/+$/, "");
  if (url.hostname === "jobs.lever.co") path = path.replace(/\/apply$/, "");
  if (url.hostname === "jobs.ashbyhq.com")
    path = path.replace(/\/application$/, "");
  return url.host + path + url.search;
}

export function appliedDate(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value ||
    value > new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  )
    reject(400, "Check the submission date.");
  return value;
}

// Older releases stored only the URL. Index those rows once on the first new capture.
export async function indexLegacySources(ctx) {
  for (;;) {
    const legacy = await rows(
      ctx,
      "SELECT id,source FROM applications WHERE owner=? AND source_key IS NULL LIMIT 50",
      ctx.owner,
    );
    if (!legacy.length) return;
    await ctx.db.batch(
      legacy.map((row) =>
        statement(
          ctx,
          "UPDATE applications SET source_key=? WHERE owner=? AND id=? AND source_key IS NULL",
          sourceKeyOf(row.source),
          ctx.owner,
          row.id,
        ),
      ),
    );
  }
}

const matchFields = "id,code,company,role,submitted,stage,outcome";
export async function matchesForKey(ctx, key) {
  if (!key) return [];
  return rows(
    ctx,
    `SELECT ${matchFields} FROM applications WHERE owner=? AND source_key=? ORDER BY updated DESC,id LIMIT 10`,
    ctx.owner,
    key,
  );
}

export async function findCaptureMatches(ctx, params) {
  const key = sourceKeyOf(field(params.get("source"), "source", 1200));
  if (!key) return json({ matches: [] });
  const indexed = await matchesForKey(ctx, key);
  if (indexed.length >= 10) return json({ matches: indexed });
  const legacy = await rows(
    ctx,
    `SELECT ${matchFields},source FROM applications WHERE owner=? AND source_key IS NULL AND source<>'' ORDER BY updated DESC,id`,
    ctx.owner,
  );
  const matches = legacy
    .filter((row) => sourceKeyOf(row.source) === key)
    .slice(0, 10 - indexed.length)
    .map(({ source, ...row }) => row);
  return json({ matches: indexed.concat(matches) });
}

export async function supplementPosting(ctx, id, data) {
  const app = await getApp(ctx, id);
  if (!app.submitted || app.posting)
    reject(409, "This application already has a posting or is still a draft.");
  field(data.posting, "the job description", 24000, true);
  const source = app.source || field(data.source, "source", 1200);
  requireChange(
    await run(
      ctx,
      `UPDATE applications SET posting=?,source=?,source_key=?,updated=?,revision=revision+1
    WHERE owner=? AND id=? AND submitted IS NOT NULL AND posting='' AND revision=?`,
      data.posting,
      source,
      sourceKeyOf(source),
      timestamp(),
      ctx.owner,
      id,
      positiveRevision(data.revision),
    ),
  );
  return json(await getApp(ctx, id));
}

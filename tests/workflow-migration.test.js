import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

const migrations = new URL("../drizzle/", import.meta.url);
const read = (name) => readFileSync(new URL(name, migrations), "utf8");

test("upgrading an existing workspace preserves locked packets, file links and posting URLs", (t) => {
  const sql = new DatabaseSync(":memory:");
  t.after(() => sql.close());
  sql.exec("PRAGMA foreign_keys = ON");
  const entries = JSON.parse(read("meta/_journal.json")).entries;
  for (const { tag } of entries.filter(({ idx }) => idx < 4))
    sql.exec(read(tag + ".sql"));

  const packet = JSON.stringify({
    resume: { id: "v1", content: "", filename: "submitted.pdf" },
    note: "Led with research.",
  });
  const url = "https://jobs.example.org/research?utm_medium=email";
  sql
    .prepare("INSERT INTO resume_versions VALUES (?,?,?,?,?,?,?,?)")
    .run(
      "alex",
      "v1",
      "Research",
      "",
      "submitted.pdf",
      "resumes/file",
      62,
      "2026-11-01",
    );
  sql
    .prepare(
      `INSERT INTO applications(owner,id,code,company,role,location,work_mode,source,posting,stage,outcome,
      draft_resume,draft_note,packet,submitted,created,updated,revision) VALUES
      ('alex','r1','AS-001','Atlas','Researcher','','Unspecified',?,'Run studies','screening','','v1','',?,
       '2026-11-01','2026-11-01','2026-11-02',4)`,
    )
    .run(url, packet);
  sql
    .prepare(
      "INSERT INTO application_files VALUES('alex','r1','v1','checksum')",
    )
    .run();

  for (const { tag } of entries.filter(({ idx }) => idx >= 4))
    sql.exec(read(tag + ".sql"));
  const after = sql
    .prepare(
      `SELECT a.source,a.packet,a.revision,a.draft_review_date,r.kind,r.storage_key
     FROM applications a JOIN application_files f ON a.owner=f.owner AND a.id=f.application_id
     JOIN resume_versions r ON f.owner=r.owner AND f.resume_id=r.id WHERE a.owner='alex'`,
    )
    .get();
  assert.deepEqual(
    { ...after },
    {
      source: url,
      packet,
      revision: 4,
      draft_review_date: null,
      kind: "resume",
      storage_key: "resumes/file",
    },
  );
  assert.deepEqual(sql.prepare("PRAGMA foreign_key_check").all(), []);
});

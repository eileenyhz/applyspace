import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";

// The same prepared SQL and atomic batches run on local SQLite and hosted D1.
export function openLocalStorage(dir) {
  mkdirSync(dir, { recursive: true });
  const sql = new DatabaseSync(join(dir, "applyspace.sqlite"));
  sql.exec(
    "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;",
  );
  sql.exec("CREATE TABLE IF NOT EXISTS __migrations(tag TEXT PRIMARY KEY)");
  const migrationDir = resolve(import.meta.dirname, "../drizzle");
  const journal = JSON.parse(
    readFileSync(join(migrationDir, "meta/_journal.json"), "utf8"),
  );
  for (const { tag } of journal.entries) {
    if (sql.prepare("SELECT tag FROM __migrations WHERE tag=?").get(tag))
      continue;
    sql.exec("BEGIN IMMEDIATE");
    try {
      sql.exec(readFileSync(join(migrationDir, tag + ".sql"), "utf8"));
      sql.prepare("INSERT INTO __migrations VALUES(?)").run(tag);
      sql.exec("COMMIT");
    } catch (error) {
      sql.exec("ROLLBACK");
      throw error;
    }
  }
  class Prepared {
    constructor(query, args = []) {
      this.query = query;
      this.args = args;
    }
    bind(...args) {
      return new Prepared(this.query, args);
    }
    first() {
      return sql.prepare(this.query).get(...this.args) || null;
    }
    all() {
      return { results: sql.prepare(this.query).all(...this.args) };
    }
    run() {
      return {
        meta: {
          changes: Number(sql.prepare(this.query).run(...this.args).changes),
        },
      };
    }
  }
  const DB = {
    prepare: (q) => new Prepared(q),
    batch(statements) {
      sql.exec("BEGIN IMMEDIATE");
      try {
        const result = statements.map((s) => s.run());
        sql.exec("COMMIT");
        return result;
      } catch (error) {
        sql.exec("ROLLBACK");
        throw error;
      }
    },
  };
  const blobDir = join(dir, "files");
  mkdirSync(blobDir, { recursive: true });
  function filename(key) {
    if (!/^(?:resumes|docx)\/[0-9a-f-]{36}$/.test(key))
      throw new Error("Invalid document reference");
    const [format, id] = key.split("/");
    return join(blobDir, format === "docx" ? id + ".docx" : id);
  }
  const BUCKET = {
    put: (key, bytes) => writeFile(filename(key), bytes, { flag: "wx" }),
    async get(key) {
      try {
        return { body: await readFile(filename(key)) };
      } catch (e) {
        if (e.code === "ENOENT") return null;
        throw e;
      }
    },
    async delete(key) {
      try {
        await unlink(filename(key));
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
      }
    },
  };
  return { sql, DB, BUCKET, close: () => sql.close() };
}

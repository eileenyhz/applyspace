import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, realpathSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { ZipWriter, Uint8ArrayWriter, TextReader } from "@zip.js/zip.js/index-native.js";
import { readDocx, docxMime } from "../shared/docx.js";
import { overview, recallRecord } from "../src/record.js";
import { renderInterviewPack } from "../src/pack-pdf.js";
import { PDFDocument } from "pdf-lib";
import { handleApi } from "../server/api.js";
import { openLocalStorage } from "../scripts/local-storage.mjs";

function setup(t) {
  const temp = realpathSync(tmpdir()),
    dir = mkdtempSync(join(temp, "applyspace-test-"));
  let storage = openLocalStorage(dir);
  t.after(() => {
    storage.close();
    const target = realpathSync(dir);
    if (dirname(target) === temp)
      rmSync(target, { recursive: true, force: true });
  });
  async function call(
    route,
    method = "GET",
    data,
    owner = "one",
    extraHeaders = {},
  ) {
    const headers =
      method === "GET"
        ? {}
        : { "x-applyspace-request": "1", origin: "https://office.example" };
    const options = { method, headers: { ...headers, ...extraHeaders } };
    if (data instanceof FormData) options.body = data;
    else if (data !== undefined) {
      options.headers["content-type"] = "application/json";
      options.body = JSON.stringify(data);
    }
    const req = new Request("https://office.example/api/" + route, options);
    const res = await handleApi(
      req,
      storage,
      owner ? { id: owner, name: owner, email: "" } : null,
    );
    const payload = res.headers
      .get("content-type")
      ?.includes("application/json")
      ? await res.json()
      : await res.text();
    return { status: res.status, data: payload };
  }
  async function record(owner = "one", suffix = "") {
    const r = await call(
      "applications",
      "POST",
      {
        company: "Atlas",
        role: "Product designer" + suffix,
        source: "Careers page",
        posting: "  Build accessible tools.\nUse feedback from interviews.\n",
        workMode: "Hybrid",
      },
      owner,
    );
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return r.data;
  }
  async function version(label = "Product v2", owner = "one", pdf = false) {
    const form = new FormData();
    form.set("label", label);
    form.set("content", "Tested keyboard navigation with participants.");
    if (pdf)
      form.set(
        "file",
        new Blob(["%PDF-1.5\nTest bytes\n%%EOF"], { type: "application/pdf" }),
        "Résumé.pdf",
      );
    const r = await call("resumes", "POST", form, owner);
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return r.data;
  }
  async function locked(owner = "one") {
    let a = await record(owner);
    const v = await version("Product v2", owner, true);
    a = (
      await call(
        "applications/" + a.id + "/draft",
        "POST",
        {
          resumeId: v.id,
          note: "I led with accessible design.",
          revision: a.revision,
        },
        owner,
      )
    ).data;
    const result = await call(
      "applications/" + a.id + "/lock",
      "POST",
      { confirm: true, revision: a.revision },
      owner,
    );
    assert.equal(result.status, 200, JSON.stringify(result.data));
    return result.data;
  }
  return {
    call,
    record,
    version,
    locked,
    get sql() { return storage.sql; },
    restart() {
      storage.close();
      storage = openLocalStorage(dir);
    },
  };
}

test("reopening a draft shows its library-only résumé and continues from its saved note", async (t) => {
  const s = setup(t);
  const app = await s.record();
  const version = await s.version("Product & research v3");
  const note = "I chose the version with the interview research project.";
  const path = "applications/" + app.id;
  const { data: empty } = await s.call(path);
  assert.deepEqual(empty.files, []);
  const emptyPage = overview(empty);
  assert.equal(emptyPage.match(/data-role-file="resume"/g)?.length, 1);
  assert.ok(emptyPage.includes(`href="#materials/${app.id}?pick=library"`));
  assert.doesNotMatch(emptyPage, /Saved to this draft|Choose materials|>Choose résumé</);
  const write = await s.call(path + "/draft", "POST", {
    revision: app.revision, resumeId: version.id, note,
  });
  assert.equal(write.status, 200);
  s.restart();
  const { data: saved } = await s.call(path);
  assert.deepEqual(saved.files, []);
  assert.equal(saved.draftResumeLabel, version.label);
  const page = overview(saved);
  assert.match(page, /Product &amp; research v3/);
  assert.match(page, /Saved to this draft/);
  assert.ok(page.includes(note));
  assert.equal(page.split(`href="#review/${app.id}"`).length - 1, 1);
  assert.ok(!page.includes(`href="#angle/${app.id}"`));
});

test("a submitted role can record its missing résumé once without rewriting the application history", async (t) => {
  const s = setup(t);
  const app = (await s.call("applications", "POST", {
    company: "Atlas", role: "Designer", alreadyApplied: true, applied: "2025-01-01", stage: "interviewing",
  })).data;
  const draft = await s.record();
  const v = await s.version(), other = await s.version("Private", "two");
  const route = "applications/" + app.id + "/lock";
  const payload = {resumeId:v.id, revision:app.revision, confirm:true};
  assert.equal((await s.call("applications/" + draft.id + "/lock","POST",{...payload, revision:draft.revision})).status,409);
  assert.equal((await s.call(route,"POST",{...payload, resumeId:other.id})).status,404);
  assert.equal((await s.call(route,"POST",{...payload, revision:app.revision+1})).status,409);
  assert.deepEqual((await s.call("applications?sent=missing")).data.items.map(a=>a.id), [app.id]);
  const locked = (await s.call(route,"POST",payload)).data;
  assert.equal(locked.stage, app.stage);
  assert.equal(locked.submitted, app.submitted);
  assert.equal(locked.packet.resume.id, v.id);
  assert.equal(locked.packet.applied, app.submitted);
  assert.equal((await s.call("applications?sent=missing")).data.total, 0);
  assert.equal((await s.call(route,"POST",{...payload, revision:locked.revision})).status,409);
  s.sql.prepare("UPDATE resume_versions SET label='Renamed' WHERE id=?").run(v.id);
  const list = (await s.call("applications?sent=recorded&stage=interviewing")).data;
  assert.deepEqual(list.items.map(a=>[a.id,a.version,a.revision]), [[app.id,v.label,locked.revision]]);
  assert.equal((await s.call("applications/" + app.id + "/interview-pack")).data.sections.find(x=>x.id==="RESUME").text.includes(v.label),true);

  // A historical packet with a missing résumé still owns its original posting, note and dates.
  const oldPacket = {...locked.packet, posting:"Original posting", note:"Original note", resume:null};
  s.sql.prepare("UPDATE applications SET packet=? WHERE id=?").run(JSON.stringify(oldPacket), app.id);
  const recovered = await s.call(route,"POST",{...payload, revision:locked.revision});
  assert.equal(recovered.status,200);
  const {resume,...rest} = recovered.data.packet;
  assert.deepEqual({...rest,resume:null},oldPacket);
  assert.equal(resume.id,v.id);
});

test("review dates survive saving and exiting without confirming a submission", async (t) => {
  const s = setup(t);
  const app = await s.record(), version = await s.version();
  const path = "applications/" + app.id;
  const date = "2025-02-17";
  const body = { resumeId: version.id, note: "Accessibility case study", revision: app.revision };
  const save = (data) => s.call(path + "/draft", "POST", data);
  assert.equal((await save({ ...body, reviewDate: date })).status, 200);
  s.restart();
  const reopened = (await s.call(path)).data;
  assert.equal(reopened.stage, "draft");
  assert.ok(!reopened.submitted);
  assert.equal(reopened.packet, null);
  assert.equal(reopened.draft_resume, version.id);
  assert.equal(reopened.draft_note, body.note);
  assert.equal(reopened.draft_review_date, date);
  assert.equal((await save({ ...body, reviewDate: "" })).status, 409);
  const savedAgain = await save({ ...body, note: "Edited later", revision: reopened.revision });
  assert.equal(savedAgain.status, 200);
  assert.equal((await s.call(path)).data.draft_review_date, date);
  assert.equal((await save({ ...body, reviewDate: "", revision: savedAgain.data.revision })).status, 200);
  assert.ok(!(await s.call(path)).data.draft_review_date);
});

test("same-named versions show their own draft, submission and attachment references", async (t) => {
  const s = setup(t);
  const app = await s.record();
  const path = "applications/" + app.id;
  const form = new FormData();
  form.set("file", new Blob(["%PDF-1.5\nPortfolio"], { type: "application/pdf" }), "Portfolio.pdf");
  form.set("selectDraft", "1");
  form.set("revision", String(app.revision));
  const uploaded = await s.call(path + "/files", "POST", form);
  assert.equal(uploaded.status, 201);
  const original = uploaded.data, other = await s.version(original.label);
  assert.notEqual(original.id, other.id);
  const current = (await s.call(path)).data;
  const lock = await s.call(path + "/lock", "POST", { confirm: true, revision: current.revision });
  assert.equal(lock.status, 200);
  const versions = (await s.call("resumes?q=Portfolio")).data.items;
  const match = versions.find((item) => item.id === original.id);
  const reference = { id: app.id, company: app.company, role: app.role, code: app.code,
    draft: true, submitted: true, attachment: true };
  assert.deepEqual(match.usage, { total: 1, applications: [reference] });
  assert.deepEqual(versions.find((item) => item.id === other.id).usage, { total: 0, applications: [] });

  assert.equal((await s.call(path + "/draft", "POST", {
    resumeId: other.id, note: "New working version", revision: lock.data.revision,
  })).status, 200);
  assert.equal((await s.call(path + "/files/" + original.id, "DELETE")).status, 200);
  const originalUrl = "resumes/" + original.id, otherUrl = "resumes/" + other.id;
  const originalReference = (await s.call(originalUrl)).data.usage.applications[0];
  assert.deepEqual(originalReference, { ...reference, draft: false, attachment: false });
  assert.deepEqual((await s.call(otherUrl)).data.usage.applications,
    [{ ...reference, submitted: false, attachment: false }]);
  assert.equal((await s.call(originalUrl, "DELETE")).status, 409);
  assert.equal((await s.call(otherUrl, "DELETE")).status, 409);
  assert.equal((await s.call(originalUrl + "/file")).status, 200);
  assert.deepEqual((await s.call(path)).data.packet, lock.data.packet);
  assert.equal((await s.call(originalUrl, "GET", undefined, "two")).status, 404);
});

test("usage previews are bounded per version and scoped to the workspace even for matching IDs", async (t) => {
  const s = setup(t);
  const shared = await s.version("Portfolio"), otherOwner = await s.version("Private", "two");
  s.sql.prepare("UPDATE resume_versions SET id=? WHERE owner=? AND id=?").run(shared.id, "two", otherOwner.id);
  const jobs = [];
  const use = async (app, owner) => {
    const response = await s.call("applications/" + app.id + "/draft", "POST", {
      resumeId: shared.id, revision: app.revision, note: "",
    }, owner);
    assert.equal(response.status, 200);
  };
  for (const suffix of [" A", " B", " C", " D"]) {
    const app = await s.record("one", suffix);
    await use(app, "one");
    jobs.push(app.id);
  }
  const privateJob = await s.record("two", " private");
  await use(privateJob, "two");
  const { usage } = (await s.call("resumes?limit=1")).data.items[0];
  assert.equal(usage.total, jobs.length);
  assert.equal(usage.applications.length, 3);
  assert.equal(new Set(usage.applications.map((a) => a.id)).size, 3);
  assert.ok(usage.applications.every((a) => jobs.includes(a.id)));
  const full = (await s.call("resumes/" + shared.id)).data.usage;
  assert.deepEqual(full.applications.map((a) => a.id).sort(), jobs.sort());
  const foreign = (await s.call("resumes/" + shared.id, "GET", undefined, "two")).data.usage;
  assert.deepEqual(foreign.applications.map((a) => a.id), [privateJob.id]);
  const fresh = await s.version("Unused");
  assert.equal((await s.call("resumes/" + fresh.id, "DELETE")).status, 200);
  assert.equal((await s.call("resumes/" + shared.id, "DELETE")).status, 409);
});

test("upcoming shows the next two scheduled events across roles independently of the list filters", async t => {
  const s = setup(t);
  const a=await s.record(), b=await s.record("one"," B"), other=await s.record("two");
  const insert = s.sql.prepare(`INSERT INTO events(owner,id,application_id,kind,title,starts,ends,contact,note,status,final_round,created)
    VALUES(?,?,?,?,?,?,?,'','',?,0,'2025-01-01')`);
  const now=Date.now();
  for(const [id,app,kind,minutes,status,owner] of [
    ["before",a,"interview",-30,"scheduled","one"],["closed",a,"prep",1,"completed","one"],
    ["cancel",a,"interview",2,"cancelled","one"],["foreign",other,"prep",3,"scheduled","two"],
    ["soon",b,"prep",4,"scheduled","one"],["later",a,"interview",5,"scheduled","one"],
    ["last",b,"interview",6,"scheduled","one"],
  ]) {
    const start=now+minutes*60000;
    insert.run(owner,id,app.id,kind,id,start,start+60000,status);
  }
  const {data} = await s.call("applications?q=no-match&page=2&sent=missing");
  assert.equal(data.total,0);
  assert.deepEqual(data.upcoming.map(e=>[e.id,e.application_id,e.kind,e.role]), [
    ["soon",b.id,"prep",b.role],["later",a.id,"interview",a.role],
  ]);
  s.sql.prepare("UPDATE applications SET stage='result' WHERE owner=? AND id=?").run("one", b.id);
  const kept = (await s.call("applications?due=1&sort=next")).data;
  assert.deepEqual(kept.items.map(row => row.id), [b.id, a.id]);
  assert.equal(kept.upcoming[0].id, "soon");
});

test("correcting a role updates accent-insensitive search while preserving its submitted snapshot", async (t) => {
  const s = setup(t);
  const app = await s.locked();
  const path = "applications/" + app.id;
  const before = (await s.call(path)).data;
  assert.doesNotMatch(recallRecord(before), /Company at submission:|Role at submission:/);
  const edited = await s.call(path, "PATCH", {
    company: "Über Labs", role: "UX researcher", location: "Berlin", workMode: "Remote",
    posting: "  Revised listing.\n", source: "https://example.org/jobs/123", revision: before.revision,
  });
  assert.equal(edited.status, 200);
  const current = (await s.call(path)).data;
  assert.equal(current.posting, "  Revised listing.\n");
  assert.deepEqual(current.packet, before.packet);
  const recall = recallRecord(current);
  assert.match(recall, /<strong>UX researcher<\/strong><span>Über Labs/);
  assert.match(recall, /Company at submission: Atlas/);
  assert.match(recall, /Role at submission: Product designer/);
  const pack = (await s.call(path + "/interview-pack")).data;
  assert.equal(pack.company, "Über Labs");
  assert.equal(pack.role, "UX researcher");
  assert.match(pack.prompt, /prepare me for UX researcher at Über Labs/);
  assert.match(pack.filename, /Über Labs - UX researcher/);
  const roleEvidence = pack.sections.find(section => section.id === "ROLE").text;
  assert.match(roleEvidence, /^Company: Über Labs\nRole: UX researcher\n/);
  assert.match(roleEvidence, /Company at submission: Atlas\nRole at submission: Product designer/);
  assert.equal(pack.sections.find(section => section.id === "JD").text, before.packet.posting);
  assert.equal(pack.resumeFile.id, before.packet.resume.id);
  const pdf = await PDFDocument.load(await renderInterviewPack(pack));
  assert.equal(pdf.getTitle(), "Über Labs — UX researcher | ApplySpace interview prep");
  assert.equal((await s.call(path, "PATCH", {
    ...current, workMode: "Remote", revision: before.revision,
  })).status, 409);

  s.sql.prepare("UPDATE applications SET search_text=NULL WHERE id=?").run(app.id);
  for (const query of ["Über", "über", "UBER", "u\u0308ber", "labs researcher"]) {
    const list = await s.call("applications?q=" + encodeURIComponent(query));
    assert.deepEqual(list.data.items.map(row => row.id), [app.id], query);
  }
  assert.equal((await s.call("applications?q=Atlas")).data.total, 0);
  assert.equal((await s.call("applications?q=UBER", "GET", undefined, "other")).data.total, 0);
});

test("interview conflicts list specific rounds, prep can fit between rounds, and past entries support undo", async (t) => {
  const s = setup(t);
  const app = async company => (await s.call("applications", "POST", {
    company, role: "Designer", alreadyApplied: true, applied: "2025-01-01",
  })).data.id;
  const a = await app("West Studio"), b = await app("East Studio");
  const event = (id, kind, title, starts, extra = {}) => s.call("applications/" + id + "/events", "POST", {
    kind, title, starts, minutes: 30, ...extra,
  });
  const day = 86400000;
  const start = Date.now() + day;
  const first = await event(a, "interview", "Screen", start);
  assert.equal(first.status, 201);
  assert.equal((await event(a, "interview", "Panel", start + 2 * day)).status, 201);
  assert.equal((await event(a, "prep", "Practice", start + day)).status, 201);
  const clash = await event(b, "interview", "Meet the team", start);
  assert.equal(clash.status, 409);
  assert.match(clash.data.error, /West Studio.*Screen/);
  assert.deepEqual(clash.data.overlapIds, [first.data.id]);
  assert.equal((await event(b, "interview", "Meet the team", start, {
    overlapIds: clash.data.overlapIds,
  })).status, 201);
  assert.equal((await s.call("events/" + first.data.id, "PATCH", {status:"completed"})).status, 409);

  const invite = (await s.call("invitations", "POST", {sender: "East Studio", subject: "Interview", body: "Bring your portfolio."})).data;
  const earlier = start - 3 * day;
  const past = await event(b, "interview", "Earlier round", earlier, {inviteId:invite.id});
  assert.equal(past.data.status, "completed");
  const path = "events/" + past.data.id;
  const times = {starts:earlier, minutes:30, previousStarts:earlier, previousEnds:earlier + 1800000};
  assert.equal((await s.call(path, "PATCH", {...times, title:"Portfolio review", note:"Discussed work"})).status, 200);
  assert.equal((await s.call(path, "PATCH", {status:"scheduled"})).status, 200);
  assert.equal((await s.call(path, "PATCH", {status:"cancelled"})).status, 200);
  assert.equal((await s.call(path, "PATCH", {...times, starts:start + 4 * day})).data.status, "scheduled");
  const updated = (await s.call("applications/" + b)).data;
  assert.equal(updated.invitations[0].event_id, past.data.id);
  assert.equal(updated.events.find(x => x.id === past.data.id).note, "Discussed work");
  assert.equal((await s.call(path, "DELETE", {status:"scheduled", starts:start + 4 * day, ends:start + 4 * day + 1800000})).status, 200);
  const after = (await s.call("applications/" + b)).data;
  assert.equal(after.invitations[0].event_id, null);
  assert.equal(after.invitations[0].body, "Bring your portfolio.");
});

test("Word files keep their original download, extracted text, and independently editable version name", async (t) => {
  const s = setup(t);
  const zip = new ZipWriter(new Uint8ArrayWriter(), {useWebWorkers:false});
  await zip.add("[Content_Types].xml", new TextReader('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="' + docxMime + '.main+xml"/></Types>'));
  await zip.add("word/document.xml", new TextReader('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Alex designed accessible tools.</w:t></w:r></w:p></w:body></w:document>'));
  const bytes = await zip.close();
  assert.equal(await readDocx(bytes), "Alex designed accessible tools.");
  const file = new Blob([bytes], {type:docxMime});
  const form = new FormData();
  form.set("file", file, "Alex.docx");
  form.set("label", "Design v1");
  const uploaded = await s.call("resumes", "POST", form);
  assert.equal(uploaded.status, 201, JSON.stringify(uploaded.data));
  const path = "resumes/" + uploaded.data.id;
  assert.equal((await s.call(path)).data.format, "docx");
  const expectedPreview = {content: "Alex designed accessible tools.", truncated: false};
  assert.deepEqual((await s.call(path + "/preview-text")).data, expectedPreview);
  assert.equal((await s.call(path + "/preview-text", "GET", undefined, "another-user")).status, 404);
  assert.equal((await s.call(path)).data.content, "");
  assert.equal((await s.call(path + "/file")).data, new TextDecoder().decode(bytes));
  assert.equal((await s.call(path, "PATCH", {previousLabel:"Design v1",label:"Portfolio version"})).status, 200);
  assert.equal((await s.call(path, "PATCH", {previousLabel:"Design v1",label:"Stale edit"})).status, 409);
  assert.equal((await s.call(path)).data.label, "Portfolio version");
  const app = await s.record();
  form.set("kind", "support");
  const linked = await s.call("applications/" + app.id + "/files", "POST", form);
  assert.equal(linked.status, 201);
  assert.equal(linked.data.format, "docx");
  assert.deepEqual((await s.call("resumes/" + linked.data.id + "/preview-text")).data, expectedPreview);
  const pdfVersion = await s.version("PDF only", "one", true);
  assert.equal((await s.call("resumes/" + pdfVersion.id + "/preview-text")).status, 404);
  form.set("file", new Blob(["Not a Word file"]), "pretend.docx");
  assert.equal((await s.call("resumes", "POST", form)).status, 400);
});

test("interview export uses the locked packet and only the selected linked invitation", async (t) => {
  const s = setup(t);
  const source = "https://jobs.example.org/opening?job=178";
  const app = (await s.call("applications", "POST", {
    company: "Northline Studio", role: "Product manager", source,
    posting: "Reviewed posting for this role.", originalPosting: "Original wording before review.",
  })).data;
  const form = new FormData();
  form.set("label", "PM submitted v4");
  form.set("file", new Blob(["%PDF-1.4\nfixture"]), "application.pdf");
  const resume = (await s.call("resumes", "POST", form)).data;
  const draft = (await s.call("applications/" + app.id + "/draft", "POST", {
    resumeId: resume.id, revision: app.revision, note: "Led with usability findings.",
  })).data;
  const endpoint = "applications/" + app.id + "/interview-pack";
  assert.equal((await s.call(endpoint)).status, 409);
  const locked = (await s.call("applications/" + app.id + "/lock", "POST", {
    revision: draft.revision, confirm: true,
  })).data;
  await s.call("resumes/" + resume.id + "/transcript", "PATCH", {
    confirmed: true, content: "Confirmed later against the submitted PDF.",
  });
  const replacement = await s.version("Working v5");
  await s.call("applications/" + app.id + "/draft", "POST", {
    resumeId: replacement.id, revision: locked.revision, note: "Private later draft.",
  });
  const invitation = (await s.call("invitations", "POST", {
    sender: "do-not-export@example.org", subject: "Round two", body: "Full private meeting details.",
  })).data;
  await s.call("invitations/" + invitation.id, "PATCH", { applicationId: app.id });
  const specific = endpoint + "?invitationId=" + invitation.id;
  const result = await s.call(specific);
  assert.equal(result.status, 200);
  const { sections, resumeFile, prompt, submissionStatus } = result.data;
  const section = (id) => sections.find((item) => item.id === id).text;
  assert.equal(submissionStatus, "locked");
  assert.deepEqual(resumeFile, { id: resume.id, filename: "application.pdf" });
  assert.equal(section("JD"), app.posting);
  assert.equal(section("ORIGINAL-JD"), app.original_posting);
  assert.equal(section("LINK"), source);
  assert.equal(section("ANGLE"), "Led with usability findings.");
  assert.match(section("RESUME"), /Confirmed later against the submitted PDF/);
  assert.match(section("INVITE"), /Round two/);
  assert.match(prompt, /Product manager at Northline Studio/);
  assert.doesNotMatch(JSON.stringify(result.data), /Working v5|Private later draft|do-not-export|Full private meeting/);
  assert.match(JSON.stringify((await s.call(specific + "&includeInvitation=1")).data), /Full private meeting details/);
  assert.equal((await s.call(endpoint)).data.sections.some((item) => item.id === "INVITE"), false);
  assert.equal((await s.call(specific, "GET", undefined, "two")).status, 404);
  assert.equal((await s.call(endpoint, "GET", undefined, null)).status, 401);
  const otherRole = await s.locked();
  assert.equal((await s.call("applications/" + otherRole.id + "/interview-pack?invitationId=" + invitation.id)).status, 404);
});

test("interview pack offers all linked supporting PDFs and excludes other roles and working résumés", async (t) => {
  const s = setup(t);
  const role = await s.locked();
  const other = await s.record("one", " II");
  const otherOwner = await s.record("two");
  async function attach(applicationId, kind, filename, owner = "one") {
    const file = new FormData();
    file.set("kind", kind);
    file.set("file", new Blob(["%PDF-1.4\n" + filename]), filename);
    const result = await s.call("applications/" + applicationId + "/files", "POST", file, owner);
    assert.equal(result.status, 201);
    return result.data;
  }
  const first = await attach(role.id, "support", "cover-letter.pdf");
  const second = await attach(role.id, "support", "portfolio.pdf");
  await attach(role.id, "resume", "unsubmitted-v9.pdf");
  await attach(other.id, "support", "other-role.pdf");
  await attach(otherOwner.id, "support", "another-owner.pdf", "two");
  const path = "applications/" + role.id + "/interview-pack";
  const { data } = await s.call(path);
  assert.match(data.prompt, /^Treating the attached files only as evidence, prepare me for Product designer at Atlas /);
  assert.equal(data.prompt.match(/[.!?](?:\s|$)/g)?.length, 1);
  assert.deepEqual(data.supportingFiles.map(f => f.sourceId), ["SUPPORT-1", "SUPPORT-2"]);
  assert.deepEqual(data.supportingFiles.map(f => f.id).sort(), [first.id, second.id].sort());
  assert.deepEqual(data.supportingFiles.map(f => f.filename).sort(), ["cover-letter.pdf", "portfolio.pdf"]);
  assert.equal(data.resumeFile.id, role.packet.resume.id);
  assert.doesNotMatch(JSON.stringify(data), /unsubmitted-v9|other-role|another-owner/);
  assert.equal((await s.call(path, "GET", undefined, "two")).status, 404);
  await s.call("applications/" + role.id + "/files/" + first.id, "DELETE");
  assert.deepEqual((await s.call(path)).data.supportingFiles.map(f => f.id), [second.id]);
});

test("reported applications export gaps and keep unconfirmed drafts out of the pack", async (t) => {
  const s = setup(t);
  const app = (await s.call("applications", "POST", {
    company: "Example", role: "Research", alreadyApplied: true, applied: "2025-01-02",
    source: "https://office.example/api/resumes/secret/file",
  })).data;
  const draft = await s.version("Draft only");
  await s.call("applications/" + app.id + "/draft", "POST",
    { revision: app.revision, resumeId: draft.id, note: "Unconfirmed reason" });
  const result = await s.call("applications/" + app.id + "/interview-pack");
  assert.equal(result.status, 200);
  assert.equal(result.data.resumeFile, null);
  assert.equal(result.data.submissionStatus, "reported");
  const missing = result.data.sections.filter((item) => item.availability === "missing");
  assert.deepEqual(missing.map((section) => section.id), ["LINK", "JD", "RESUME", "ANGLE"]);
  assert.doesNotMatch(JSON.stringify(result.data), /Draft only|Unconfirmed reason|secret\/file/);
});

test("late source evidence keeps its provenance and credential-bearing posting URLs stay out", async (t) => {
  const s = setup(t);
  const report = { company: "Example", role: "PM", alreadyApplied: true, applied: "2025-01-02" };
  const app = (await s.call("applications", "POST", report)).data;
  const resume = await s.version("Submitted v1");
  const draft = (await s.call("applications/" + app.id + "/draft", "POST",
    { revision: app.revision, resumeId: resume.id })).data;
  const locked = (await s.call("applications/" + app.id + "/lock", "POST",
    { revision: draft.revision, confirm: true })).data;
  const source = "https://job-boards.greenhouse.io/embed/job_app?for=example&token=54321";
  await s.call("applications/" + app.id + "/posting", "POST",
    { revision: locked.revision, posting: "Recovered posting", source });
  const { sections } = (await s.call("applications/" + app.id + "/interview-pack")).data;
  assert.equal(sections.find((item) => item.id === "LINK").text, source);
  assert.match(sections.find((item) => item.id === "LINK").title, /after locking/);
  assert.match(sections.find((item) => item.id === "JD").title, /after locking/);
  const privateRole = (await s.call("applications", "POST", {
    ...report, source: "https://example.org/career#access_token=private",
  })).data;
  const exported = (await s.call("applications/" + privateRole.id + "/interview-pack")).data;
  assert.equal(exported.sections.find((item) => item.id === "LINK").availability, "missing");
  assert.doesNotMatch(JSON.stringify(exported), /access_token/);
});
test("anonymous and cross-site writes are rejected; new accounts have empty real workspaces", async (t) => {
  const s = setup(t);
  assert.equal(
    (await s.call("applications", "GET", undefined, null)).status,
    401,
  );
  assert.equal(
    (
      await s.call("applications", "POST", {}, "one", {
        origin: "https://elsewhere.example",
      })
    ).status,
    403,
  );
  assert.equal((await s.call("applications")).data.total, 0);
  assert.equal((await s.call("resumes")).data.items.length, 0);
});
test("owner filters protect role, résumé PDF, event access and mutation", async (t) => {
  const s = setup(t),
    a = await s.locked(),
    v = a.packet.resume;
  assert.equal(
    (await s.call("applications", "GET", undefined, "two")).data.total,
    0,
  );
  for (const path of ["applications/" + a.id, "resumes/" + v.id + "/file"]) {
    assert.equal((await s.call(path, "GET", undefined, "two")).status, 404);
  }
  const b = await s.record("two");
  assert.equal(
    (
      await s.call(
        "applications/" + b.id + "/draft",
        "POST",
        { revision: 1, resumeId: v.id },
        "two",
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await s.call(
        "applications/" + a.id + "/stage",
        "POST",
        { revision: a.revision, stage: "decision" },
        "two",
      )
    ).status,
    404,
  );
  assert.match((await s.call("resumes/" + v.id + "/file")).data, /%PDF-1.5/);
});
test("same capture retried on two requests yields exactly one application", async (t) => {
  const s = setup(t),
    inbound = {
      requestId: crypto.randomUUID(),
      company: "A",
      role: "PM",
      posting: "Plan a roadmap.",
    };
  const responses = await Promise.all([
    s.call("applications", "POST", inbound),
    s.call("applications", "POST", inbound),
  ]);
  assert.equal(responses[0].data.id, responses[1].data.id);
  assert.equal((await s.call("applications")).data.total, 1);
});
test("reviewed and originally imported posting survive capture, submission and reopen", async (t) => {
  const s = setup(t);
  const originalPosting = "Original wording\n" + "职".repeat(23000);
  const posting = "Reviewed wording\n" + "位".repeat(23000);
  const input = {
    company: "Atlas",
    role: "Designer",
    originalPosting,
    posting,
  };
  const captured = await s.call("applications", "POST", input);
  assert.equal(captured.status, 201);
  assert.equal(captured.data.original_posting, originalPosting);
  const path = "applications/" + captured.data.id;
  const v = await s.version();
  const draft = await s.call(path + "/draft", "POST", {
    resumeId: v.id,
    revision: captured.data.revision,
  });
  const locked = await s.call(path + "/lock", "POST", {
    confirm: true,
    revision: draft.data.revision,
  });
  assert.equal(locked.status, 200);
  s.restart();
  const { data } = await s.call(path);
  assert.equal(data.original_posting, originalPosting);
  assert.equal(data.packet.posting, posting);
  assert.equal(data.packet.originalPosting, originalPosting);
  const unchanged = await s.call("applications", "POST", {
    ...input,
    originalPosting: posting,
  });
  assert.equal(unchanged.data.original_posting, null);
  assert.equal((await s.record()).original_posting, null);
});
test("a locked packet survives working edits, stale requests and a full database reopen", async (t) => {
  const s = setup(t),
    a = await s.locked(),
    v = await s.version("Working draft v3");
  const updated = await s.call("applications/" + a.id + "/draft", "POST", {
    resumeId: v.id,
    revision: a.revision,
    note: "Revised",
  });
  assert.equal(updated.status, 200);
  assert.deepEqual(updated.data.packet, a.packet);
  assert.equal(
    (
      await s.call("applications/" + a.id + "/draft", "POST", {
        resumeId: v.id,
        revision: a.revision,
        note: "Stale",
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await s.call("applications/" + a.id + "/lock", "POST", {
        confirm: true,
        revision: updated.data.revision,
      })
    ).status,
    409,
  );
  assert.equal(
    (await s.call("resumes/" + a.packet.resume.id, "DELETE")).status,
    409,
  );
  s.restart();
  const stored = (await s.call("applications/" + a.id)).data;
  assert.equal(
    stored.packet.posting,
    "  Build accessible tools.\nUse feedback from interviews.\n",
  );
  assert.equal(stored.packet.note, "I led with accessible design.");
  assert.equal(stored.draft_note, "Revised");
  assert.equal(stored.packet.resume.label, "Product v2");
  assert.equal(stored.draft_resume, v.id);
  assert.match(
    (await s.call("resumes/" + a.packet.resume.id + "/file")).data,
    /Test bytes/,
  );
});
test("quick recall, ID search, sort, and pagination keep same-company applications distinct", async (t) => {
  const s = setup(t),
    a = await s.locked();
  await s.record("one", " II");
  assert.equal((await s.call("applications?q=Atlas")).data.total, 2);
  assert.equal(
    (await s.call("applications?q=atlas&locked=1")).data.items[0].id,
    a.id,
  );
  assert.equal(
    (await s.call("applications?stage=draft&locked=1")).data.total,
    0,
  );
  assert.equal(
    (await s.call("applications?q=" + encodeURIComponent("#" + a.code))).data
      .items[0].id,
    a.id,
  );
  assert.equal(
    (await s.call("applications?limit=1&page=2&sort=company")).data.items[0]
      .role,
    "Product designer II",
  );
});
test("invitation matching is atomic, respects account boundaries and cannot double-link a message", async (t) => {
  const s = setup(t),
    a = await s.locked();
  const inv = (
    await s.call("invitations", "POST", {
      sender: "Recruiting",
      subject: "Design interview",
      body: "Meet the team.",
    })
  ).data;
  const b = await s.locked("two"),
    slot = {
      kind: "interview",
      title: "Team interview",
      starts: Date.now() + 2 * 86400000,
      minutes: 30,
      inviteId: inv.id,
    };
  assert.equal(
    (await s.call("applications/" + b.id + "/events", "POST", slot, "two"))
      .status,
    409,
  );
  const r = await s.call("applications/" + a.id + "/events", "POST", slot);
  assert.equal(r.status, 201, JSON.stringify(r));
  assert.equal(
    (
      await s.call("applications/" + a.id + "/events", "POST", {
        ...slot,
        starts: slot.starts + 86400000,
      })
    ).status,
    409,
  );
  assert.equal(
    (await s.call("invitations")).data.items[0].application_id,
    a.id,
  );
  assert.equal(
    (await s.call("applications/" + a.id)).data.stage,
    "interviewing",
  );
});
test("prep blocks can follow the last booked round, prevent overlapping prep writes and export in UTC", async (t) => {
  const s = setup(t),
    a = await s.locked(),
    base = Date.now() + 86400000;
  const endpoint = "applications/" + a.id + "/events",
    slot = { kind: "prep", title: "Review, notes", starts: base, minutes: 30 };
  assert.equal(
    (
      await s.call(endpoint, "POST", {
        ...slot,
        title: "Hiring interview",
        kind: "interview",
        starts: base + 3600000,
      })
    ).status,
    201,
  );
  const pair = await Promise.all([
    s.call(endpoint, "POST", slot),
    s.call(endpoint, "POST", slot),
  ]);
  assert.deepEqual(pair.map((r) => r.status).sort(), [201, 409]);
  assert.equal(
    (await s.call(endpoint, "POST", { ...slot, title: "Practice for unbooked final", starts: base + 7200000 }))
      .status,
    201,
  );
  assert.match((await s.call("calendar.ics")).data, /DTSTART:\d{8}T\d{6}Z/);
  assert.match((await s.call("calendar.ics")).data, /Review\\, notes/);
  const event = pair.find((r) => r.status === 201).data.id;
  assert.equal(
    (await s.call("events/" + event, "PATCH", { status: "cancelled" }, "two"))
      .status,
    404,
  );
  assert.equal(
    (await s.call("events/" + event, "PATCH", { status: "cancelled" })).status,
    200,
  );
  assert.doesNotMatch((await s.call("calendar.ics")).data, /Review\\, notes/);
});
test("completing an ordinary round preserves interviewing; the last final round moves to awaiting decision", async (t) => {
  const s = setup(t),
    a = await s.locked(),
    path = "applications/" + a.id + "/events";
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  for (const [i, finalRound] of [false, true].entries()) {
    const starts = Date.now() + (i + 1) * 86400000;
    const ev = await s.call(path, "POST", {
      kind: "interview",
      title: "Round " + (i + 1),
      starts,
      minutes: 30,
      finalRound,
    });
    assert.equal(ev.status, 201);
    assert.equal((await s.call("events/" + ev.data.id, "PATCH", { status: "completed" })).status, 409);
    t.mock.timers.setTime(starts + 31 * 60000);
    assert.equal(
      (await s.call("events/" + ev.data.id, "PATCH", { status: "completed" }))
        .status,
      200,
    );
    assert.equal(
      (await s.call("applications/" + a.id)).data.stage,
      finalRound ? "decision" : "interviewing",
    );
  }
  const latest = (await s.call("applications/" + a.id)).data;
  assert.equal(
    (
      await s.call("applications/" + a.id + "/stage", "POST", {
        stage: "result",
        outcome: "offer",
        revision: latest.revision,
      })
    ).data.outcome,
    "offer",
  );
});
test("source citations are verified and editing or dismissing prep does not alter original wording", async (t) => {
  const s = setup(t),
    a = await s.locked(),
    path = "applications/" + a.id + "/points";
  const input = {
    source: "posting",
    text: "How do users inform decisions?",
    quote: "Use feedback from interviews.",
  };
  assert.equal(
    (await s.call(path, "POST", { ...input, quote: "Unauthored claim" }))
      .status,
    400,
  );
  assert.equal((await s.call(path, "POST", input)).status, 201);
  let details = (await s.call("applications/" + a.id)).data;
  const p = details.points[0];
  assert.equal(p.quote, input.quote);
  assert.equal(
    (
      await s.call("points/" + p.id, "PATCH", {
        revision: p.revision,
        text: "My wording",
        status: "dismissed",
      })
    ).status,
    200,
  );
  details = (await s.call("applications/" + a.id)).data;
  assert.equal(details.points[0].text, "My wording");
  assert.equal(details.points[0].quote, input.quote);
  assert.deepEqual(details.packet, a.packet);
});
test("deleting an application requires its owner's code and current revision and preserves library files", async (t) => {
  const s = setup(t),
    a = await s.locked(),
    other = await s.record("one", " II"),
    path = "applications/" + a.id;
  const invitation = await s.call("invitations", "POST", {
    sender: "Atlas", subject: "Portfolio interview", body: "Please bring your portfolio.",
  });
  assert.equal(invitation.status, 201);
  assert.equal((await s.call("invitations/" + invitation.data.id, "PATCH", { applicationId: a.id })).status, 200);
  const attachment = new FormData();
  attachment.set("kind", "support");
  attachment.set("file", new Blob(["%PDF-1.4\nPortfolio fixture"]), "portfolio.pdf");
  const uploaded = await s.call(path + "/files", "POST", attachment);
  assert.equal(uploaded.status, 201);
  const prep = await s.call(path + "/events", "POST", {
    kind: "prep",
    title: "Read",
    starts: Date.now() + 86400000,
    minutes: 30,
  });
  assert.equal(prep.status, 201);
  assert.equal((await s.call(path + "/points", "POST", { text: "Introduce the project" })).status, 201);
  const latest = (await s.call(path)).data;
  const confirmation = { code: latest.code, revision: latest.revision };
  assert.equal((await s.call(path, "DELETE", confirmation, "two")).status, 404);
  assert.equal((await s.call(path, "DELETE", { ...confirmation, code: other.code })).status, 400);
  assert.equal((await s.call(path, "DELETE", { ...confirmation, revision: latest.revision - 1 })).status, 409);
  assert.equal((await s.call(path)).data.points.length, 1);
  assert.equal((await s.call(path, "DELETE", confirmation)).status, 200);
  assert.equal((await s.call(path)).status, 404);
  assert.deepEqual((await s.call("applications")).data.items.map(app => app.id), [other.id]);
  assert.equal((await s.call("invitations")).data.items.length, 0);
  assert.equal(s.sql.prepare("SELECT count(*) AS n FROM brief_points WHERE application_id = ?").get(a.id).n, 0);
  assert.equal(s.sql.prepare("SELECT count(*) AS n FROM application_files WHERE application_id = ?").get(a.id).n, 0);
  assert.equal((await s.call("resumes/" + uploaded.data.id + "/file")).data, "%PDF-1.4\nPortfolio fixture");
  assert.equal(
    (
      await s.call(
        "events?from=" + Date.now() + "&to=" + (Date.now() + 86400000 * 3),
      )
    ).data.items.length,
    0,
  );
  assert.equal(
    (await s.call("resumes/" + a.packet.resume.id + "/file")).status,
    200,
  );
  assert.equal(
    (await s.call("resumes/" + a.packet.resume.id, "DELETE")).status,
    200,
  );
});

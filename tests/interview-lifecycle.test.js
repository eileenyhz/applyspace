import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { openLocalStorage } from "../scripts/local-storage.mjs";
import { createApp, details, changeStage } from "../server/applications.js";
import { addEvent, changeEvent } from "../server/events.js";
import { addInvite, linkInvite, listInvites } from "../server/inbox.js";
import { eventForm } from "../src/interview.js";

const day = 86400000;
function setup(t) {
  const root = realpathSync(tmpdir()),
    dir = mkdtempSync(join(root, "applyspace-interviews-"));
  const store = openLocalStorage(dir),
    ctx = { db: store.DB, bucket: store.BUCKET, owner: "test-owner" };
  t.after(() => {
    store.close();
    if (dirname(realpathSync(dir)) === root)
      rmSync(dir, { recursive: true, force: true });
  });
  const app = async (name) => {
    const a = await (
      await createApp(ctx, {
        company: name,
        role: "Design",
        posting: "Product design",
      })
    ).json();
    // Persist an already-reported submission with no résumé attached.
    store.sql
      .prepare(
        "UPDATE applications SET submitted=?,stage='submitted' WHERE owner=? AND id=?",
      )
      .run(new Date().toISOString().slice(0, 10), ctx.owner, a.id);
    return (await details(ctx, a.id)).json();
  };
  const invite = async () =>
    (
      await addInvite(ctx, {
        subject: "Portfolio review",
        sender: "Talent",
        body: "Thursday at 3pm Pacific",
      })
    ).json();
  return { ctx, app, invite, store };
}
test("an invitation can be linked with the time pending, then scheduled once for the matched role", async (t) => {
  const s = setup(t),
    a = await s.app("Orbit"),
    b = await s.app("Coast"),
    inv = await s.invite();
  await linkInvite(s.ctx, inv.id, { applicationId: a.id });
  await linkInvite(s.ctx, inv.id, { applicationId: a.id });
  let view = await (await details(s.ctx, a.id)).json();
  assert.equal(view.stage, "submitted");
  assert.equal(view.events.length, 0);
  assert.equal(view.invitations[0].body, "Thursday at 3pm Pacific");
  const form = eventForm(view, "interview", view.invitations[0]);
  assert.match(form, /Thursday at 3pm Pacific/);
  assert.match(form, /name="starts" required value=""/);
  await assert.rejects(linkInvite(s.ctx, inv.id, { applicationId: b.id }), {
    status: 409,
  });
  await assert.rejects(
    linkInvite({ ...s.ctx, owner: "other" }, inv.id, { applicationId: a.id }),
    { status: 404 },
  );
  const slot = {
    kind: "interview",
    title: "Portfolio",
    minutes: 30,
    starts: Date.now() + 3 * day,
    inviteId: inv.id,
  };
  await assert.rejects(addEvent(s.ctx, b.id, slot), { status: 409 });
  const ev = await (await addEvent(s.ctx, a.id, slot)).json();
  view = await (await details(s.ctx, a.id)).json();
  assert.equal(view.invitations[0].event_id, ev.id);
  assert.equal(view.stage, "interviewing");
  assert.equal(view.events.length, 1);
  assert.equal((await (await addEvent(s.ctx, a.id, slot)).json()).id, ev.id);
  await assert.rejects(
    addEvent(s.ctx, a.id, { ...slot, starts: slot.starts + day }),
    { status: 409 },
  );
});
test("rescheduling preserves invitation, original notes, event ID, and calendar conflict checks", async (t) => {
  const s = setup(t),
    a = await s.app("Orbit"),
    b = await s.app("Coast"),
    inv = await s.invite(),
    start = Date.now() + 3 * day;
  const event = (
    await (
      await addEvent(s.ctx, a.id, {
        kind: "interview",
        title: "Portfolio review",
        starts: start,
        minutes: 30,
        inviteId: inv.id,
        note: "Bring portfolio",
      })
    ).json()
  ).id;
  const block = start + day;
  await addEvent(s.ctx, b.id, {
    kind: "interview",
    title: "Hiring manager",
    starts: block,
    minutes: 60,
  });
  const move = {
    starts: block,
    minutes: 45,
    previousStarts: start,
    previousEnds: start + 30 * 60000,
  };
  await assert.rejects(changeEvent(s.ctx, event, move), { status: 409 });
  const newTime = { ...move, starts: block + day };
  await changeEvent(s.ctx, event, newTime);
  await changeEvent(s.ctx, event, newTime);
  await assert.rejects(
    changeEvent(s.ctx, event, { ...move, starts: block + 2 * day }),
    { status: 409 },
  );
  const view = await (await details(s.ctx, a.id)).json();
  assert.equal(view.events.length, 1);
  assert.equal(view.events[0].id, event);
  assert.equal(view.events[0].starts, newTime.starts);
  assert.equal(view.events[0].ends, newTime.starts + 45 * 60000);
  assert.equal(view.events[0].note, "Bring portfolio");
  assert.equal(view.invitations[0].event_id, event);
});
test("an incoming interview can keep reviewed prep conflicts without moving prep or losing its invitation", async (t) => {
  const s = setup(t);
  const prepRole = await s.app("Studio One");
  const interviewRole = await s.app("Studio Two");
  const invitation = await s.invite();
  const starts = Date.now() + 2 * day;
  const minutes = 30;
  const end = starts + minutes * 60000;
  const practice = { kind: "prep", title: "Trial presentation", starts, minutes };
  const prep = await (await addEvent(s.ctx, prepRole.id, practice)).json();
  const interview = { kind: "interview", title: "Hiring panel", starts, minutes, inviteId: invitation.id };

  await assert.rejects(addEvent(s.ctx, interviewRole.id, interview), (error) => {
    assert.equal(error.status, 409);
    assert.match(error.message, /Studio One.*Prep: Trial presentation/);
    assert.deepEqual(error.overlapIds, [prep.id]);
    return true;
  });
  assert.equal((await (await details(s.ctx, interviewRole.id)).json()).events.length, 0);

  const competing = await (await addEvent(s.ctx, prepRole.id, {
    kind: "interview", title: "Recruiter call", starts, minutes, overlapIds: [prep.id],
  })).json();
  await assert.rejects(addEvent(s.ctx, interviewRole.id, {...interview, overlapIds: [prep.id]}), (error) => {
    assert.equal(error.status, 409);
    assert.match(error.message, /Interview: Recruiter call/);
    assert.deepEqual(new Set(error.overlapIds), new Set([prep.id, competing.id]));
    return true;
  });
  const saved = await (await addEvent(s.ctx, interviewRole.id, {
    ...interview, overlapIds: [prep.id, competing.id],
  })).json();
  const interviewView = await (await details(s.ctx, interviewRole.id)).json();
  assert.equal(interviewView.invitations[0].event_id, saved.id);
  assert.equal(interviewView.events[0].starts, starts);

  const unchanged = (await (await details(s.ctx, prepRole.id)).json()).events.find((event) => event.id === prep.id);
  assert.equal(unchanged.starts, starts);
  assert.equal(unchanged.status, "scheduled");
  await assert.rejects(addEvent(s.ctx, prepRole.id, { ...practice, overlapIds: [prep.id, competing.id, saved.id] }),
    (error) => error.status === 409 && !error.overlapIds);
  await changeEvent(s.ctx, prep.id, {
    starts, minutes, note: "Move after the panel if needed.", previousStarts: starts, previousEnds: end,
  });
  await changeEvent(s.ctx, prep.id, {
    starts: end, minutes, previousStarts: starts, previousEnds: end,
  });
  const updated = (await (await details(s.ctx, prepRole.id)).json()).events.find((event) => event.id === prep.id);
  assert.equal(updated.starts, end);
});

test("closing a role supports a mixed event decision and preserves the original invitation", async (t) => {
  const s = setup(t),
    a = await s.app("Orbit"),
    b = await s.app("Coast"),
    inv = await s.invite(),
    start = Date.now() + day;
  const prep = (
    await (
      await addEvent(s.ctx, a.id, {
        kind: "prep",
        title: "Skills practice",
        starts: start,
        minutes: 30,
      })
    ).json()
  ).id;
  const interview = (
    await (
      await addEvent(s.ctx, a.id, {
        kind: "interview",
        title: "Panel",
        starts: start + day,
        minutes: 30,
        inviteId: inv.id,
      })
    ).json()
  ).id;
  await addEvent(s.ctx, b.id, {
    kind: "interview",
    title: "Other team",
    starts: start + 3 * day,
    minutes: 30,
  });
  const current = await (await details(s.ctx, a.id)).json();
  const close = {
    revision: current.revision,
    stage: "result",
    outcome: "withdrawn",
  };
  await assert.rejects(changeStage(s.ctx, a.id, close), { status: 409 });
  await assert.rejects(
    changeStage(s.ctx, a.id, {
      ...close,
      revision: a.revision,
      eventPolicy: "cancel",
    }),
    { status: 409 },
  );
  await changeStage(s.ctx, a.id, {
    ...close,
    eventPolicy: "custom",
    keepEventIds: [prep],
  });
  const view = await (await details(s.ctx, a.id)).json();
  assert.equal(view.stage, "result");
  assert.deepEqual(
    view.events.map((e) => [e.id, e.status]),
    [
      [prep, "scheduled"],
      [interview, "cancelled"],
    ],
  );
  assert.equal(view.invitations[0].event_id, interview);
  assert.equal(
    (await (await listInvites(s.ctx)).json()).items[0].event_status,
    "cancelled",
  );
  const other = await (await details(s.ctx, b.id)).json();
  assert.equal(other.events[0].status, "scheduled");
});

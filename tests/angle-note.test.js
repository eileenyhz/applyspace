import assert from "node:assert/strict";
import test from "node:test";
import { persistAngle } from "../src/angle-note.js";

test("stepper and form navigation share one note save and preserve edits typed during it", async () => {
  let app = { id: "role", draft_note: "", revision: 2 };
  const form = {
    dataset: { angleId: app.id },
    elements: { note: { value: "First note" } },
  };
  const saved = [],
    accept = (updated) => {
      app = updated;
    };
  let resumeFirstWrite;
  async function write(current, note) {
    saved.push([current.revision, note]);
    if (saved.length === 1)
      await new Promise((resolve) => {
        resumeFirstWrite = resolve;
      });
    return {
      ...current,
      revision: current.revision + 1,
      draft_note: note.trim(),
    };
  }
  const stepper = persistAngle(form, app, write, accept);
  form.elements.note.value = "The exact angle for this employer";
  const forward = persistAngle(form, app, write, accept);
  assert.equal(stepper, forward);
  resumeFirstWrite();
  await Promise.all([stepper, forward]);
  await persistAngle(form, app, write, accept);
  assert.deepEqual(saved, [
    [2, "First note"],
    [3, "The exact angle for this employer"],
  ]);
  assert.equal(app.draft_note, form.elements.note.value);
});

test("a failed save keeps the current note available for conflict resolution", async () => {
  const app = { id: "role", draft_note: "Original", revision: 2 };
  const form = {
    dataset: { angleId: app.id },
    elements: { note: { value: "My new text" } },
  };
  const fail = async () => {
    throw new Error("Revision changed");
  };
  await assert.rejects(
    persistAngle(form, app, fail, () => assert.fail("applied failed save")),
  );
  assert.equal(form.elements.note.value, "My new text");
  const saved = [];
  await persistAngle(
    form,
    { ...app, revision: 3 },
    async (current, value) => ({ ...current, draft_note: value }),
    (updated) => saved.push(updated),
  );
  assert.equal(saved[0].draft_note, "My new text");
});

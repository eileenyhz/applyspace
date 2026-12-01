const pending = new WeakMap();

// A form can navigate via its button, the stepper or browser history while a
// save is still in flight. Serialize those requests and keep any newer typing.
export function persistAngle(form, application, write, accept) {
  if (!form || !application || form.dataset.angleId !== application.id)
    return Promise.resolve();
  if (pending.has(form)) return pending.get(form);
  const note = form.elements.note;
  const job = (async () => {
    let current = application;
    while (note.value.trim() !== (current.draft_note || "")) {
      const value = note.value;
      current = await write(current, value);
      accept(current);
      if (note.value === value) break;
    }
  })().finally(() => pending.delete(form));
  pending.set(form, job);
  return job;
}

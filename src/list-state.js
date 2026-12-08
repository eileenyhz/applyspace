import { stages } from "./ui.js";

export function listFilter(view, query = "") {
  const params = new URLSearchParams(query);
  const stage = params.get("stage");
  const sent = params.get("sent");
  const sort = params.get("sort");
  const page = Number(params.get("page"));
  return {
    q: (params.get("q") || "").slice(0, 180),
    stage:
      view === "applications" && Object.hasOwn(stages, stage) ? stage : "all",
    due: view === "applications" && params.get("due") === "1",
    ...(view === "applications" && ["recorded", "missing"].includes(sent) ? { sent } : {}),
    sort: ["company", "applied", "next"].includes(sort) ? sort : "updated",
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
  };
}

export function listHash(view, filter) {
  const params = new URLSearchParams();
  if (filter.q) params.set("q", filter.q);
  if (filter.stage !== "all") params.set("stage", filter.stage);
  if (filter.due) params.set("due", "1");
  if (view === "applications" && ["recorded", "missing"].includes(filter.sent)) params.set("sent", filter.sent);
  if (filter.sort !== "updated") params.set("sort", filter.sort);
  if (filter.page !== 1) params.set("page", String(filter.page));
  return "#" + view + (params.size ? "?" + params : "");
}

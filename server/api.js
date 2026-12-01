import {
  ApiError,
  field,
  first,
  json,
  missing,
  readJson,
  reject,
  sameOriginWrite,
} from "./common.js";
import {
  createApp,
  listApps,
  details,
  saveDraft,
  lockSubmission,
  changeStage,
  deleteApp,
} from "./applications.js";
import {
  listResumes,
  oneResume,
  uploadResume,
  downloadResume,
  deleteResume,
} from "./resumes.js";
import { addEvent, changeEvent, listEvents } from "./events.js";
import { addPoint, editPoint, generate } from "./briefs.js";
import { listInvites, addInvite, removeInvite, calendarFile } from "./inbox.js";
import { importJob } from "./job-import.js";
import { attachRoleFile, removeRoleFile } from "./role-files.js";

const hostedAuth = {
  signIn: "/signin-with-chatgpt?return_to=%2F",
  signOut: "/signout-with-chatgpt?return_to=%2F",
  local: false,
};
export async function handleApi(req, env, actor, auth = hostedAuth) {
  try {
    const url = new URL(req.url),
      path = url.pathname.split("/").slice(2),
      [resource, id, op] = path;
    const method = req.method;
    if (resource === "session" && path.length === 1 && method === "GET") {
      return json({
        signedIn: !!actor,
        profile: actor ? { name: actor.name, email: actor.email } : null,
        aiEnabled: !!env.OPENAI_API_KEY,
        ...auth,
      });
    }
    if (!actor?.id) reject(401, "Sign in to open your workspace.");
    if (!env.DB || !env.BUCKET)
      reject(503, "Storage is temporarily unavailable.");
    if (!["GET", "HEAD"].includes(method)) sameOriginWrite(req);
    const ctx = {
      actor: actor.id,
      owner: actor.id,
      db: env.DB,
      bucket: env.BUCKET,
      key: env.OPENAI_API_KEY,
      aiModel: env.OPENAI_MODEL,
    };
    if (resource === "import-job" && path.length === 1 && method === "POST")
      return json(await importJob(await readJson(req)));
    if (resource === "calendar.ics" && path.length === 1 && method === "GET")
      return await calendarFile(ctx, url.searchParams);
    if (resource === "invitations") {
      if (path.length === 1 && method === "GET") return await listInvites(ctx);
      if (path.length === 1 && method === "POST")
        return await addInvite(ctx, await readJson(req));
      if (path.length === 2 && method === "DELETE")
        return await removeInvite(ctx, id);
    }
    if (resource === "applications") {
      if (id && op === "files") {
        if (path.length === 3 && method === "POST")
          return await attachRoleFile(ctx, id, req);
        if (path.length === 4 && method === "DELETE")
          return await removeRoleFile(ctx, id, path[3]);
      }
      if (path.length === 1) {
        if (method === "GET") return await listApps(ctx, url.searchParams);
        if (method === "POST")
          return await createApp(ctx, await readJson(req, 320000));
      } else if (path.length === 2 && id) {
        if (method === "GET") return await details(ctx, id);
        if (method === "DELETE")
          return await deleteApp(ctx, id, await readJson(req));
      } else if (path.length === 3 && method === "POST") {
        const handler = {
          draft: saveDraft,
          lock: lockSubmission,
          stage: changeStage,
          events: addEvent,
          points: addPoint,
          generate,
        }[op];
        if (
          ["draft", "lock", "stage", "events", "points", "generate"].includes(
            op,
          )
        )
          return await handler(ctx, id, await readJson(req));
      }
    }
    if (resource === "resumes") {
      if (path.length === 1 && method === "GET")
        return await listResumes(ctx, url.searchParams);
      if (path.length === 2 && method === "GET")
        return await oneResume(ctx, id);
      if (path.length === 1 && method === "POST")
        return await uploadResume(ctx, req);
      if (path.length === 2 && method === "DELETE")
        return await deleteResume(ctx, id);
      if (path.length === 3 && op === "file" && method === "GET")
        return await downloadResume(ctx, id);
    }
    if (resource === "events") {
      if (path.length === 1 && method === "GET")
        return await listEvents(ctx, url.searchParams);
      if (path.length === 2 && method === "PATCH")
        return await changeEvent(ctx, id, await readJson(req));
    }
    if (resource === "points" && path.length === 2 && method === "PATCH")
      return await editPoint(ctx, id, await readJson(req));
    missing();
  } catch (error) {
    if (!(error instanceof ApiError))
      console.error(
        "ApplySpace request failed",
        req.method,
        new URL(req.url).pathname.split("/").slice(0, 3).join("/"),
        error.name,
      );
    return json(
      {
        error:
          error instanceof ApiError
            ? error.message
            : "Could not complete this request. Retry or reload the workspace.",
      },
      error instanceof ApiError ? error.status : 500,
    );
  }
}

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
  editApplication,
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
  renameDocument,
} from "./resumes.js";
import { addEvent, changeEvent, deleteEvent, listEvents } from "./events.js";
import { addPoint, editPoint, generate } from "./briefs.js";
import {
  listInvites,
  addInvite,
  linkInvite,
  removeInvite,
  calendarFile,
} from "./inbox.js";
import { importJob } from "./job-import.js";
import { interviewPack } from "./interview-pack.js";
import { attachRoleFile, removeRoleFile } from "./role-files.js";
import { findCaptureMatches, supplementPosting } from "./intake.js";
import {
  accountIdentity,
  loginAccount,
  logoutAccount,
  registerAccount,
  signInGoogleAccount,
} from "./accounts.js";
import {
  clearGoogleChallenge,
  googleClientId,
  startGoogleChallenge,
  verifyGoogleCredential,
} from "./google-auth.js";
import {
  confirmTranscript,
  changeDocumentKind,
  extractDocumentText,
} from "./documents.js";
import {
  startGuest,
  endGuest,
  guestIdentity,
  guardGuestWrite,
} from "./guest.js";

const hostedAuth = {
  signIn: "/signin-with-chatgpt?return_to=%2F",
  signOut: "/signout-with-chatgpt?return_to=%2F",
  local: false,
};
function workspaceChanged(req, actor) {
  const expected = req.headers.get("x-applyspace-workspace");
  if (!expected || expected === actor?.id) return null;
  return json({
    code: "workspace_changed",
    error: "Your active account changed. Reopen the workspace to continue.",
  }, 409);
}
export async function handleApi(req, env, platformAccount, auth = hostedAuth) {
  try {
    const url = new URL(req.url),
      path = url.pathname.split("/").slice(2),
      [resource, id, op] = path;
    const method = req.method;
    if (resource === "auth") {
      if (method !== "POST") missing();
      sameOriginWrite(req);
      if (!env.DB || !env.BUCKET)
        reject(503, "Account access is temporarily unavailable.");
      if (path.length === 2) {
        if (id === "register") return await registerAccount(req, env, auth);
        if (id === "login") return await loginAccount(req, env, auth);
        if (id === "logout") {
          const changed = req.headers.has("x-applyspace-workspace") &&
            workspaceChanged(req, await accountIdentity(req, env, auth));
          return changed || await logoutAccount(req, env, auth);
        }
        if (id === "google") {
          const profile = await verifyGoogleCredential(req, env);
          const response = await signInGoogleAccount(req, env, auth, profile);
          return clearGoogleChallenge(req, response);
        }
      }
      if (path.length === 3 && id === "google" && op === "challenge")
        return await startGoogleChallenge(req, env);
      missing();
    }
    const productAccount = env.DB ? await accountIdentity(req, env, auth) : null;
    const account = productAccount || platformAccount;
    if (resource === "guest" && path.length === 1) {
      if (!["POST", "DELETE"].includes(method)) missing();
      sameOriginWrite(req);
      if (!env.DB || !env.BUCKET)
        reject(503, "Guest access is temporarily unavailable.");
      if (method === "POST") return await startGuest(req, env, auth, account);
      if (account) reject(409, "You are signed in to a personal workspace.");
      if (req.headers.has("x-applyspace-workspace")) {
        const changed = workspaceChanged(req, await guestIdentity(req, env));
        if (changed) return changed;
      }
      return await endGuest(req, env, auth);
    }
    const actor = account || (env.DB ? await guestIdentity(req, env) : null);
    const guest = !account && !!actor;
    if (resource === "session" && path.length === 1 && method === "GET") {
      return json({
        signedIn: !!actor,
        guest,
        guestAvailable: !!(env.DB && env.BUCKET),
        googleAvailable: !!(env.DB && env.BUCKET && googleClientId(env)),
        accountProvider: productAccount?.provider ||
          (platformAccount ? (auth.local ? "local" : "chatgpt") : guest ? "guest" : null),
        workspaceKey: actor?.id || null,
        profile: actor ? { name: actor.name, email: actor.email } : null,
        aiEnabled: !guest && !!env.OPENAI_API_KEY,
        ...auth,
      });
    }
    const changed = workspaceChanged(req, actor);
    if (changed) return changed;
    if (!actor?.id) reject(401, "Sign in to open your workspace.");
    if (!env.DB || !env.BUCKET)
      reject(503, "Storage is temporarily unavailable.");
    if (!["GET", "HEAD"].includes(method)) sameOriginWrite(req);
    const ctx = {
      actor: actor.id,
      owner: actor.id,
      db: env.DB,
      bucket: env.BUCKET,
      key: guest ? undefined : env.OPENAI_API_KEY,
      aiModel: env.OPENAI_MODEL,
    };
    if (guest && !["GET", "HEAD"].includes(method))
      await guardGuestWrite(ctx, resource, op, method);
    if (resource === "import-job" && path.length === 1 && method === "POST")
      return json(await importJob(await readJson(req)));
    if (resource === "capture-matches" && path.length === 1 && method === "GET")
      return await findCaptureMatches(ctx, url.searchParams);
    if (resource === "calendar.ics" && path.length === 1 && method === "GET")
      return await calendarFile(ctx, url.searchParams);
    if (resource === "invitations") {
      if (path.length === 1 && method === "GET") return await listInvites(ctx);
      if (path.length === 1 && method === "POST")
        return await addInvite(ctx, await readJson(req));
      if (path.length === 2 && method === "PATCH")
        return await linkInvite(ctx, id, await readJson(req));
      if (path.length === 2 && method === "DELETE")
        return await removeInvite(ctx, id);
    }
    if (resource === "applications") {
      if (id && op === "interview-pack" && path.length === 3 && method === "GET")
        return await interviewPack(ctx, id, url.searchParams, url.origin);
      if (id && op === "posting" && path.length === 3 && method === "POST")
        return await supplementPosting(ctx, id, await readJson(req));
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
        if (method === "PATCH") return await editApplication(ctx, id, await readJson(req, 320000));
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
      if (path.length === 2 && method === "PATCH") return await renameDocument(ctx,id,await readJson(req));
      if (path.length === 2 && method === "DELETE")
        return await deleteResume(ctx, id);
      if (path.length === 3 && op === "file" && method === "GET")
        return await downloadResume(
          ctx,
          id,
          url.searchParams.get("preview") === "1",
        );
      if (path.length === 3 && op === "transcript" && method === "PATCH")
        return await confirmTranscript(ctx, id, await readJson(req));
      if (path.length === 3 && op === "kind" && method === "PATCH")
        return await changeDocumentKind(ctx, id, await readJson(req));
      if (path.length === 3 && op === "extract" && method === "POST")
        return await extractDocumentText(ctx, id);
      if (path.length === 3 && op === "preview-text" && method === "GET")
        return await extractDocumentText(ctx, id, { wordPreview: true });
    }
    if (resource === "events") {
      if (path.length === 1 && method === "GET")
        return await listEvents(ctx, url.searchParams);
      if (path.length === 2 && method === "PATCH")
        return await changeEvent(ctx, id, await readJson(req));
      if (path.length === 2 && method === "DELETE") return await deleteEvent(ctx, id, await readJson(req));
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
        ...(error instanceof ApiError && error.overlapIds ? { overlapIds: error.overlapIds } : {}),
        error:
          error instanceof ApiError
            ? error.message
            : "Could not complete this request. Retry or reload the workspace.",
      },
      error instanceof ApiError ? error.status : 500,
    );
  }
}

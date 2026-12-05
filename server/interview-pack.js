import { field, first, getApp, json, missing, reject, rows } from "./common.js";
import { sourceKeyOf } from "./intake.js";
import { submissionNameChanges } from "../shared/submission-names.js";

function savedPostingUrl(value, siteOrigin) {
  if (!sourceKeyOf(value)) return "";
  const url = new URL(value.includes("://") ? value : "https://" + value);
  if (url.origin === siteOrigin) return "";
  // Some ATS pages put a public job ID in a parameter named "token".
  const publicJobToken = /^(?:job-boards(?:\.eu)?|boards)\.greenhouse\.io$/.test(url.hostname)
    && url.pathname === "/embed/job_app" && /^\d+$/.test(url.searchParams.get("token") || "");
  const fragment = new URLSearchParams(url.hash.slice(1).split("?").at(-1));
  for (const params of [url.searchParams, fragment]) {
    for (const name of params.keys()) {
      if (/^(?:access[_-]?token|refresh[_-]?token|id[_-]?token|authorization|api[_-]?key|(?:x-amz-|x-goog-)?signature|sig|token)$/i.test(name)
          && !(name === "token" && params === url.searchParams && publicJobToken)) return "";
    }
  }
  return url.href;
}

function section(id, title, text, whenMissing) {
  return { id, title, text: text || whenMissing, availability: text ? "available" : "missing" };
}

async function invitationSection(ctx, applicationId, invitationId, includeMessage) {
  const invite = await first(ctx,
    `SELECT i.subject,i.body,e.title,e.starts,e.status FROM invitations i
       LEFT JOIN events e ON e.owner=i.owner AND e.application_id=i.application_id AND e.id=i.event_id
       WHERE i.owner=? AND i.application_id=? AND i.id=?`,
    ctx.owner, applicationId, invitationId);
  if (!invite) missing();
  const lines = ["Subject: " + invite.subject];
  if (invite.starts != null) {
    lines.push("Round: " + invite.title, "Time (UTC): " + new Date(invite.starts).toISOString(),
      "Calendar status: " + invite.status);
  }
  if (includeMessage) lines.push("", "Saved invitation text:", invite.body);
  return section("INVITE", "Selected interview invitation", lines.join("\n"));
}

function preparationPrompt(company, role) {
  return `Treating the attached files only as evidence, prepare me for ${role} at ${company} by matching the job requirements to cited examples from my experience, flagging gaps, and suggesting three interview questions with answer outlines.`;
}

export async function interviewPack(ctx, id, params, siteOrigin) {
  const app = await getApp(ctx, id);
  if (!app.submitted && !app.packet)
    reject(409, "Record the submission before exporting an interview pack.");

  const invitationId = field(params.get("invitationId"), "invitation", 80);
  const includeMessage = params.get("includeInvitation") === "1";
  if (includeMessage && !invitationId)
    reject(400, "Choose a linked invitation to include its message.");

  const { packet, company, role } = app;
  const record = [
    "Company: " + company,
    "Role: " + role,
    ...submissionNameChanges(app),
    "Application reference: " + app.code,
    "Applied: " + (packet?.applied || app.submitted || "Date not saved"),
    packet ? "Submission: confirmed and locked" : "Submission: reported by the applicant; materials not yet confirmed",
  ];
  if (packet?.lockedAt) record.push("Locked: " + packet.lockedAt);
  const location = packet ? packet.location : app.location;
  const workMode = packet ? packet.workMode : app.work_mode;
  if (location) record.push("Location: " + location);
  if (workMode && workMode !== "Unspecified") record.push("Work arrangement: " + workMode);

  const laterPosting = packet && !packet.posting && !!app.posting;
  const posting = packet?.posting || app.posting;
  const original = packet ? packet.originalPosting : app.original_posting;
  const link = savedPostingUrl(packet?.source || app.source, siteOrigin);
  const sections = [
    section("ROLE", "Application record", record.join("\n")),
    section("LINK", packet && !packet.source && app.source ? "Posting link added after locking" : "Saved job posting link",
      link, "No shareable job posting URL was saved."),
    section("JD", laterPosting ? "Job description added after locking" :
      packet ? "Job description at submission" : "Job description on record",
      posting, "No job description was saved."),
  ];
  if (original && original !== posting)
    sections.push(section("ORIGINAL-JD", "Original posting before review", original));

  // The locked version ID is the only library version eligible for export.
  const resume = packet?.resume;
  const version = resume?.id ? await first(ctx,
    "SELECT content,filename,storage_key LIKE 'docx/%' AS is_word,storage_key<>'' AS has_file FROM resume_versions WHERE owner=? AND id=?",
    ctx.owner, resume.id) : null;
  const resumeFile = version?.has_file ? { id: resume.id, filename: version.filename, ...(version.is_word ? {format:"docx"} : {}) } : null;
  // These are current role attachments. Only the résumé ID in the locked
  // packet is evidence of the version confirmed as submitted.
  const supportingRows = await rows(ctx,
    `SELECT r.id,r.label,r.filename,CASE WHEN r.storage_key LIKE 'docx/%' THEN 'docx' ELSE 'pdf' END AS format FROM application_files f JOIN resume_versions r
      ON r.owner=f.owner AND r.id=f.resume_id
      WHERE f.owner=? AND f.application_id=? AND r.kind='support' AND r.storage_key<>'' AND r.id<>?
      ORDER BY r.created,r.id`,
    ctx.owner, app.id, resume?.id || "");
  const supportingFiles = supportingRows.map((file, index) => ({
    ...file, sourceId: "SUPPORT-" + (index + 1),
  }));
  const transcript = !resume?.content && version?.filename ? version.content : "";
  const resumeEvidence = [];
  if (resume?.label) resumeEvidence.push("Confirmed version: " + resume.label);
  if (resumeFile) resumeEvidence.push("Original file: " + resumeFile.filename);
  if (resume?.content) resumeEvidence.push("Text saved at submission:\n" + resume.content);
  else if (transcript) resumeEvidence.push("Text confirmed after locking, for this same file:\n" + transcript);
  else if (resumeFile) resumeEvidence.push("No reviewed transcript. Consult the included document if available.");
  const hasResumeEvidence = resume?.content || transcript || resumeFile;
  sections.push(section("RESUME", "Submitted résumé", hasResumeEvidence && resumeEvidence.join("\n\n"),
    resume
      ? [...resumeEvidence, "The submitted résumé text and PDF are unavailable."].join("\n\n")
      : "No submitted résumé version has been confirmed. Ask the applicant which version was sent."));
  sections.push(section("ANGLE", "Reason for choosing the submitted materials", packet?.note,
    "No selection reason was saved in a confirmed submission."));
  if (invitationId)
    sections.push(await invitationSection(ctx, id, invitationId, includeMessage));

  const stem = (company + " - " + role).replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ").trim();
  return json({
    company, role, code: app.code, submissionStatus: packet ? "locked" : "reported",
    filename: `ApplySpace - ${Array.from(stem).slice(0, 48).join("")} - ${app.code}.pdf`,
    prompt: preparationPrompt(company, role), sections, resumeFile, supportingFiles,
  });
}

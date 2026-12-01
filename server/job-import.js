import { Parser } from "htmlparser2";
import { ApiError, field, limitedBytes, reject } from "./common.js";

const PASTE = "Paste the job description to continue.";
const BLOCKS = new Set([
  "p",
  "div",
  "section",
  "li",
  "ul",
  "ol",
  "br",
  "h1",
  "h2",
  "h3",
  "h4",
  "tr",
]);
const HIDDEN = new Set(["script", "style", "noscript"]);
const BOARD = /^[a-z0-9][a-z0-9_-]{0,100}$/i;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const EMPLOYER_PATHS = new Map([
  ["jobs.apple.com", /^\/[a-z]{2}-[a-z]{2}\/details\/\d+/i],
  ["amazon.jobs", /^\/(?:[a-z-]+\/)?jobs\/\d+/i],
  ["www.amazon.jobs", /^\/(?:[a-z-]+\/)?jobs\/\d+/i],
  ["stripe.com", /^\/(?:[a-z-]+\/)?jobs\/listing\/[^/]+\/\d+/i],
  ["www.google.com", /^\/about\/careers\/applications\/jobs\/results\/\d+/],
  ["careers.google.com", /^\/jobs\/results\/\d+/],
  ["www.linkedin.com", /^\/jobs\/view\/(?:[a-z0-9%-]+-)?\d+\/?$/i],
  ["linkedin.com", /^\/jobs\/view\/(?:[a-z0-9%-]+-)?\d+\/?$/i],
]);

function supportedPage(input) {
  const raw = field(input, "the job link", 1200, true);
  let url;
  try {
    url = new URL(/^[\w+.-]+:/.test(raw) ? raw : "https://" + raw);
  } catch {
    reject(400, "Enter the full link to a job posting.");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port)
    reject(400, "Use a public HTTPS job posting link.");
  const host = url.hostname;
  const parts = url.pathname.split("/").filter(Boolean);
  const [board, second, third] = parts;
  const source = url.href;
  field(source, "the job link", 1200, true);
  if (
    [
      "boards.greenhouse.io",
      "job-boards.greenhouse.io",
      "job-boards.eu.greenhouse.io",
    ].includes(host)
  ) {
    const embedded = url.pathname === "/embed/job_app";
    const tenant = embedded ? url.searchParams.get("for") : board;
    const id = embedded ? url.searchParams.get("token") : third;
    if (
      BOARD.test(tenant || "") &&
      /^\d{1,18}$/.test(id || "") &&
      (embedded || (second === "jobs" && parts.length === 3))
    ) {
      // EU job boards also publish schema.org metadata on their hosted page.
      if (host === "job-boards.eu.greenhouse.io")
        return {
          kind: "html",
          target:
            url.origin +
            url.pathname +
            (embedded ? "?for=" + tenant + "&token=" + id : ""),
          source,
        };
      return {
        kind: "greenhouse",
        target:
          "https://boards-api.greenhouse.io/v1/boards/" +
          tenant +
          "/jobs/" +
          id,
        tenant,
        source,
      };
    }
  }
  if (
    ["jobs.lever.co", "jobs.eu.lever.co"].includes(host) &&
    BOARD.test(board || "") &&
    UUID.test(second || "") &&
    (parts.length === 2 || (parts.length === 3 && third === "apply"))
  ) {
    const api = host === "jobs.lever.co" ? "api.lever.co" : "api.eu.lever.co";
    return {
      kind: "lever",
      target:
        "https://" +
        api +
        "/v0/postings/" +
        board +
        "/" +
        second +
        "?mode=json",
      tenant: board,
      source,
    };
  }
  if (
    host === "jobs.ashbyhq.com" &&
    BOARD.test(board || "") &&
    UUID.test(second || "") &&
    (parts.length === 2 || (parts.length === 3 && third === "application"))
  ) {
    return {
      kind: "html",
      target: url.origin + "/" + board + "/" + second,
      tenant: board,
      source,
    };
  }
  if (
    host === "jobs.smartrecruiters.com" &&
    BOARD.test(board || "") &&
    /^\d{8,20}(?:-[^/]*)?$/.test(second || "") &&
    parts.length === 2
  ) {
    return {
      kind: "smartrecruiters",
      target:
        "https://api.smartrecruiters.com/v1/companies/" +
        board +
        "/postings/" +
        second.split("-")[0],
      tenant: board,
      source,
    };
  }
  const workday = /^([a-z0-9-]+)\.wd\d{1,3}\.myworkdayjobs\.com$/.exec(host);
  const siteIndex = parts.indexOf("job") - 1;
  if (
    workday &&
    [0, 1].includes(siteIndex) &&
    BOARD.test(parts[siteIndex]) &&
    parts.length > siteIndex + 2 &&
    parts.slice(siteIndex + 2).every((p) => /^[a-z0-9%._+~-]+$/i.test(p))
  ) {
    return {
      kind: "workday",
      target:
        url.origin +
        "/wday/cxs/" +
        workday[1] +
        "/" +
        parts.slice(siteIndex).join("/"),
      tenant: workday[1],
      source,
    };
  }
  const indeedId = url.searchParams.get("jk");
  if (
    ["www.indeed.com", "indeed.com"].includes(host) &&
    url.pathname === "/viewjob" &&
    /^[a-z0-9]{16}$/i.test(indeedId || "")
  )
    return {
      kind: "html",
      target: "https://www.indeed.com/viewjob?jk=" + indeedId,
      source,
    };
  if (EMPLOYER_PATHS.get(host)?.test(url.pathname))
    return { kind: "html", target: url.origin + url.pathname, source };
  reject(
    422,
    "This link could not be imported. Open the individual job on its hiring site, or paste the job description.",
  );
}

function htmlText(html) {
  if (typeof html !== "string") return "";
  const text = [];
  let hidden = 0;
  const parser = new Parser({
    onopentag(name) {
      if (HIDDEN.has(name)) hidden++;
      if (!hidden && BLOCKS.has(name)) text.push("\n");
    },
    ontext(value) {
      if (!hidden) text.push(value);
    },
    onclosetag(name) {
      if (!hidden && BLOCKS.has(name)) text.push("\n");
      if (HIDDEN.has(name)) hidden--;
    },
  });
  parser.end(html);
  return text
    .join("")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function mode(value) {
  switch (
    String(value || "")
      .toLowerCase()
      .replace(/[- _]/g, "")
  ) {
    case "hybrid":
      return "Hybrid";
    case "remote":
    case "telecommute":
      return "Remote";
    case "onsite":
      return "On-site";
    default:
      return "Unspecified";
  }
}

function locationMode(location) {
  // Read only explicit standalone arrangement labels. A city (or a phrase
  // such as "remote eligible") leaves the arrangement open for human review.
  const options = new Set(
    String(location || "")
      .split(/[(),;•|/]| [–—-] /)
      .map((s) => mode(s.trim())),
  );
  options.delete("Unspecified");
  return options.size === 1 ? [...options][0] : "Unspecified";
}

function schemaPosting(html) {
  const jobs = [];
  let collecting = false,
    fragments = [];
  const parser = new Parser({
    onopentag(tag, attrs) {
      if (
        tag === "script" &&
        attrs.type?.split(";")[0].trim().toLowerCase() === "application/ld+json"
      ) {
        collecting = true;
        fragments = [];
      }
    },
    ontext(text) {
      if (collecting) fragments.push(text);
    },
    onclosetag(tag) {
      if (tag !== "script" || !collecting) return;
      collecting = false;
      let root;
      try {
        root = JSON.parse(fragments.join(""));
      } catch {
        return;
      }
      const pending = Array.isArray(root) ? [...root] : [root];
      while (pending.length) {
        const item = pending.pop();
        if (!item || typeof item !== "object") continue;
        const types = [].concat(item["@type"] || []);
        if (
          types.some(
            (t) => t === "JobPosting" || t === "https://schema.org/JobPosting",
          )
        )
          jobs.push(item);
        if (Array.isArray(item["@graph"]))
          for (const node of item["@graph"]) pending.push(node);
      }
    },
  });
  parser.end(html);
  if (jobs.length !== 1)
    reject(422, "This page has no single readable job posting. " + PASTE);
  const job = jobs[0];
  const locations = []
    .concat(job.jobLocation || [])
    .map((l) => {
      const a = l?.address || {};
      return typeof a === "string"
        ? a
        : [
            a.addressLocality,
            a.addressRegion,
            typeof a.addressCountry === "string"
              ? a.addressCountry
              : a.addressCountry?.name,
          ]
            .filter(Boolean)
            .join(", ") || l?.name;
    })
    .filter(Boolean);
  return {
    role: htmlText(job.title),
    company: htmlText(job.hiringOrganization?.name),
    location: [...new Set(locations)].join("; "),
    workMode: mode(job.jobLocationType),
    posting: htmlText(job.description),
  };
}

function extract(spec, data) {
  if (spec.kind === "html") return schemaPosting(data);
  if (spec.kind === "greenhouse") {
    let posting = htmlText(data.content);
    if (/&lt;\/?(?:p|div|li|ul|h[1-6]|br|strong|span)\b/i.test(data.content))
      posting = htmlText(posting);
    return {
      role: data.title,
      company: data.company_name,
      location: data.location?.name,
      posting,
    };
  }
  if (spec.kind === "lever") {
    const sections = [data.descriptionPlain || htmlText(data.description)];
    for (const list of Array.isArray(data.lists) ? data.lists : []) {
      sections.push(list.text, htmlText(list.content));
    }
    sections.push(data.additionalPlain || htmlText(data.additional));
    return {
      role: data.text,
      company: data.company?.name,
      location: data.categories?.location,
      workMode: mode(data.workplaceType),
      posting: sections.filter(Boolean).join("\n\n"),
    };
  }
  if (spec.kind === "smartrecruiters") {
    const sections = Object.values(data.jobAd?.sections || {});
    return {
      role: data.name,
      company: data.company?.name,
      location:
        data.location?.fullLocation ||
        [data.location?.city, data.location?.region, data.location?.country]
          .filter(Boolean)
          .join(", "),
      workMode: mode(
        data.workplaceType?.id || (data.location?.remote ? "remote" : ""),
      ),
      posting: sections
        .map((s) => [s.title, htmlText(s.text)].filter(Boolean).join("\n"))
        .filter(Boolean)
        .join("\n\n"),
    };
  }
  const job = data.jobPostingInfo || {};
  return {
    role: job.title,
    company: job.hiringOrganization?.name,
    location: job.location,
    workMode: mode(job.remoteType),
    posting: htmlText(job.jobDescription),
  };
}

export async function importJob(data, fetcher = fetch) {
  const spec = supportedPage(data.url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    // Only known posting routes are fetched. Redirects are never followed,
    // including on the local server. No visitor headers or cookies are forwarded.
    const response = await fetcher(spec.target, {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
      headers: {
        Accept: spec.kind === "html" ? "text/html" : "application/json",
      },
    });
    if (!response.ok) {
      await response.body?.cancel();
      reject(422, "The hiring site could not provide this posting. " + PASTE);
    }
    const bytes = await limitedBytes(response, 2_000_000);
    const body = new TextDecoder().decode(bytes);
    const raw = extract(spec, spec.kind === "html" ? body : JSON.parse(body));
    if (
      typeof raw.posting !== "string" ||
      !raw.posting.trim() ||
      typeof raw.role !== "string" ||
      !raw.role.trim()
    )
      reject(
        422,
        "This link has no readable job title or description. " + PASTE,
      );
    if (raw.posting.length > 24000)
      reject(
        422,
        "This posting exceeds the 24,000-character limit. Paste the sections you want to save.",
      );
    // Some public feeds expose only a board slug. The user reviews the
    // suggested employer name and all other fields before saving.
    const label = (value, max) =>
      typeof value === "string" ? value.trim().slice(0, max) : "";
    const suggestedCompany = spec.tenant
      ?.replace(/[-_]+/g, " ")
      .replace(/^./, (s) => s.toUpperCase());
    const company = label(raw.company, 100);
    const workMode =
      raw.workMode && raw.workMode !== "Unspecified"
        ? raw.workMode
        : locationMode(raw.location);
    return {
      source: spec.source,
      company: company || label(suggestedCompany, 100),
      companyInferred: !company && !!suggestedCompany,
      role: label(raw.role, 150),
      location: label(raw.location, 180),
      workMode,
      posting: raw.posting,
    };
  } catch (error) {
    if (error instanceof ApiError && error.status !== 413) throw error;
    reject(
      422,
      "The hiring site could not provide a readable posting. " + PASTE,
    );
  } finally {
    clearTimeout(timer);
  }
}

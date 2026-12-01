import test from "node:test";
import assert from "node:assert/strict";
import { importJob } from "../server/job-import.js";
import { handleApi } from "../server/api.js";

const greenhouse = "https://job-boards.greenhouse.io/atlas/jobs/123";
const aJob = "8bc652ec-4ed7-4408-a328-a2768242b232";

test("Greenhouse imports one reviewable posting, with its original link and explicit location label", async () => {
  const url = greenhouse + "?gh_src=team";
  const result = await importJob({ url }, async (target, options) => {
    assert.equal(
      target,
      "https://boards-api.greenhouse.io/v1/boards/atlas/jobs/123",
    );
    assert.equal(options.redirect, "manual");
    assert.deepEqual(options.headers, { Accept: "application/json" });
    return Response.json({
      title: "Researcher",
      company_name: "Atlas Studio",
      location: { name: "Boston (Hybrid)" },
      content:
        "&lt;p&gt;Study &amp;amp; improve forms.&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Run interviews&lt;/li&gt;&lt;/ul&gt;",
    });
  });
  assert.equal(result.company, "Atlas Studio");
  assert.equal(result.companyInferred, false);
  assert.equal(result.role, "Researcher");
  assert.equal(result.workMode, "Hybrid");
  assert.match(result.posting, /Study & improve forms\.\n+Run interviews/);
  assert.equal(result.source, url);
});

test("Ashby and supported employer pages read JobPosting from JSON-LD graphs without executing page scripts", async () => {
  const posting = {
    "@type": "JobPosting",
    title: "Interaction designer",
    hiringOrganization: { name: "Atlas Studio" },
    description:
      "<p>Conduct café interviews.</p><script>bad()</script><p>Test the results.</p>",
    jobLocation: [
      { address: { addressLocality: "Boston", addressRegion: "MA" } },
    ],
    jobLocationType: "TELECOMMUTE",
  };
  const html =
    "<script type='application/ld+json'>broken</script><script type='application/ld+json'>" +
    JSON.stringify({ "@graph": [{ "@type": "Organization" }, posting] }).replaceAll(
      "<",
      "\\u003c",
    ) +
    "</script>";
  const urls = [
    "https://jobs.ashbyhq.com/atlas/" + aJob + "/application",
    "https://jobs.apple.com/en-us/details/12345/designer",
    "https://www.linkedin.com/jobs/view/designer-at-atlas-1234567890/",
    "https://www.indeed.com/viewjob?jk=cabcdef012345678&from=search",
  ];
  for (const url of urls) {
    const r = await importJob({ url }, async () => new Response(html));
    assert.equal(r.company, "Atlas Studio");
    assert.equal(r.role, "Interaction designer");
    assert.equal(r.location, "Boston, MA");
    assert.equal(r.workMode, "Remote");
    assert.match(r.posting, /café interviews/);
    assert.equal(r.posting.includes("bad()"), false);
  }
});

test("Lever, SmartRecruiters and Workday use individual listing APIs and flag inferred company names", async () => {
  const examples = [
    {
      url: "https://jobs.eu.lever.co/atlas-labs/" + aJob + "/apply",
      target:
        "https://api.eu.lever.co/v0/postings/atlas-labs/" + aJob + "?mode=json",
      data: {
        text: "PM",
        descriptionPlain: "Shape the roadmap.",
        lists: [
          { text: "Responsibilities", content: "<li>Test hypotheses.</li>" },
        ],
        categories: { location: "Boston · Remote eligible" },
        workplaceType: "hybrid",
      },
      mode: "Hybrid",
      company: "Atlas labs",
      inferred: true,
      body: "Test hypotheses.",
    },
    {
      url: "https://jobs.smartrecruiters.com/Atlas/744000164451734-designer",
      target:
        "https://api.smartrecruiters.com/v1/companies/Atlas/postings/744000164451734",
      data: {
        name: "PM",
        company: { name: "Atlas Studio" },
        location: { fullLocation: "Boston" },
        jobAd: {
          sections: {
            jobDescription: { title: "About", text: "<p>Test hypotheses.</p>" },
          },
        },
      },
      mode: "Unspecified",
      company: "Atlas Studio",
      inferred: false,
      body: "Test hypotheses.",
    },
    {
      url: "https://atlas.wd5.myworkdayjobs.com/en-US/External/job/San-Francisco/Researcher_R003",
      target:
        "https://atlas.wd5.myworkdayjobs.com/wday/cxs/atlas/External/job/San-Francisco/Researcher_R003",
      data: {
        jobPostingInfo: {
          title: "Researcher",
          location: "San Francisco; Remote eligible",
          jobDescription: "<p>Test hypotheses.</p>",
        },
      },
      mode: "Unspecified",
      company: "Atlas",
      inferred: true,
      body: "Test hypotheses.",
    },
  ];
  for (const ex of examples) {
    const result = await importJob({ url: ex.url }, async (target) => {
      assert.equal(target, ex.target);
      return Response.json(ex.data);
    });
    assert.equal(result.company, ex.company);
    assert.equal(result.companyInferred, ex.inferred);
    assert.equal(result.workMode, ex.mode);
    assert(result.posting.includes(ex.body));
  }
});

test("unsupported addresses never produce an outbound request and redirects are not followed", async () => {
  let requests = 0;
  const fetcher = async () => {
    requests++;
    return new Response(null, {
      status: 302,
      headers: { Location: "https://example.invalid/" },
    });
  };
  for (const url of [
    "http://localhost:3000/jobs/12",
    "https://jobs.lever.co.example/atlas/" + aJob,
    "https://someone@jobs.ashbyhq.com/atlas/" + aJob,
    "https://jobs.lever.co/atlas",
    "https://stripe.com/contact",
    "https://jobs.ashbyhq.com:81/atlas/" + aJob,
  ]) {
    await assert.rejects(
      () => importJob({ url }, fetcher),
      (err) => [400, 422].includes(err.status),
    );
  }
  assert.equal(requests, 0);
  await assert.rejects(
    () => importJob({ url: greenhouse }, fetcher),
    (err) => err.status === 422 && err.message.includes("Paste"),
  );
  assert.equal(requests, 1);
});

test("unavailable, ambiguous or oversized posting responses allow manual recovery", async () => {
  const htmlUrl = "https://jobs.ashbyhq.com/atlas/" + aJob;
  const errs = [
    new Response("Signing in…", { status: 403 }),
    new Response("missing jobs"),
    new Response("", { headers: { "content-length": "4000000" } }),
    new Response(
      '<script type=\'application/ld+json\'>[{"@type":"JobPosting"},{"@type":"JobPosting"}]</script>',
    ),
    new Response(
      "<script type='application/ld+json'>" +
        JSON.stringify({
          "@type": "JobPosting",
          title: "PM",
          description: "a".repeat(24001),
        }) +
        "</script>",
    ),
  ];
  for (const response of errs)
    await assert.rejects(
      () => importJob({ url: htmlUrl }, async () => response),
      (err) => err.status === 422 && err.message.includes("Paste"),
    );
});

test("import endpoint requires authenticated same-origin access before reading public links", async () => {
  const url = "https://office.example/api/import-job";
  const env = { DB: {}, BUCKET: {} };
  const body = JSON.stringify({ url: "https://example.invalid/role" });
  const options = {
    method: "POST",
    body,
    headers: {
      "content-type": "application/json",
      "x-applyspace-request": "1",
      origin: "https://office.example",
    },
  };
  assert.equal(
    (await handleApi(new Request(url, options), env, null)).status,
    401,
  );
  assert.equal(
    (
      await handleApi(
        new Request(url, {
          ...options,
          headers: { ...options.headers, origin: "https://other.example" },
        }),
        env,
        { id: "a" },
      )
    ).status,
    403,
  );
  assert.equal(
    (await handleApi(new Request(url, options), env, { id: "a" })).status,
    422,
  );
});

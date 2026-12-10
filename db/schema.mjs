import {
  sqliteTable,
  text,
  integer,
  primaryKey,
  index,
  uniqueIndex,
  foreignKey,
} from "drizzle-orm/sqlite-core";

const owner = () => text("owner").notNull();
const id = () => text("id").notNull();
const identity = (table) => primaryKey({ columns: [table.owner, table.id] });

export const resumes = sqliteTable(
  "resume_versions",
  {
    owner: owner(),
    id: id(),
    label: text("label").notNull(),
    kind: text("kind").notNull().default("resume"),
    content: text("content").notNull(),
    filename: text("filename").notNull(),
    storageKey: text("storage_key").notNull(),
    bytes: integer("bytes").notNull(),
    created: text("created").notNull(),
  },
  (t) => [identity(t), index("resumes_by_owner_date").on(t.owner, t.created)],
);

export const applications = sqliteTable(
  "applications",
  {
    owner: owner(),
    id: id(),
    code: text("code").notNull(),
    company: text("company").notNull(),
    role: text("role").notNull(),
    location: text("location").notNull(),
    workMode: text("work_mode").notNull(),
    source: text("source").notNull(),
    sourceKey: text("source_key"),
    searchText: text("search_text"),
    posting: text("posting").notNull(),
    originalPosting: text("original_posting"),
    stage: text("stage").notNull(),
    outcome: text("outcome").notNull(),
    draftResume: text("draft_resume"),
    draftNote: text("draft_note").notNull(),
    draftReviewDate: text("draft_review_date"),
    packet: text("packet"),
    submitted: text("submitted"),
    created: text("created").notNull(),
    updated: text("updated").notNull(),
    revision: integer("revision").notNull(),
  },
  (t) => [
    identity(t),
    uniqueIndex("application_code").on(t.owner, t.code),
    index("application_stage_updated").on(t.owner, t.stage, t.updated),
    index("application_updated").on(t.owner, t.updated),
    index("applications_by_source").on(t.owner, t.sourceKey),
    foreignKey({
      columns: [t.owner, t.draftResume],
      foreignColumns: [resumes.owner, resumes.id],
    }),
  ],
);

const applicationRef = (t) =>
  foreignKey({
    columns: [t.owner, t.application],
    foreignColumns: [applications.owner, applications.id],
  }).onDelete("cascade");

export const applicationFiles = sqliteTable(
  "application_files",
  {
    owner: owner(),
    application: text("application_id").notNull(),
    resume: text("resume_id").notNull(),
    digest: text("digest").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.owner, t.application, t.resume] }),
    uniqueIndex("application_file_content").on(
      t.owner,
      t.application,
      t.digest,
    ),
    index("application_file_resume").on(t.owner, t.resume),
    applicationRef(t),
    foreignKey({
      columns: [t.owner, t.resume],
      foreignColumns: [resumes.owner, resumes.id],
    }),
  ],
);

export const events = sqliteTable(
  "events",
  {
    owner: owner(),
    id: id(),
    application: text("application_id").notNull(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    starts: integer("starts").notNull(),
    ends: integer("ends").notNull(),
    contact: text("contact").notNull(),
    note: text("note").notNull(),
    status: text("status").notNull(),
    finalRound: integer("final_round").notNull(),
    created: text("created").notNull(),
  },
  (t) => [
    identity(t),
    applicationRef(t),
    index("event_calendar").on(t.owner, t.starts),
    index("event_application").on(t.owner, t.application, t.starts),
  ],
);
export const points = sqliteTable(
  "brief_points",
  {
    owner: owner(),
    id: id(),
    application: text("application_id").notNull(),
    text: text("text").notNull(),
    origin: text("origin").notNull(),
    source: text("source").notNull(),
    quote: text("quote").notNull(),
    status: text("status").notNull(),
    revision: integer("revision").notNull(),
    created: text("created").notNull(),
  },
  (t) => [
    identity(t),
    applicationRef(t),
    index("points_by_application").on(t.owner, t.application),
  ],
);
export const usage = sqliteTable(
  "generation_usage",
  {
    owner: owner(),
    day: text("day").notNull(),
    amount: integer("amount").notNull(),
  },
  (t) => [primaryKey({ columns: [t.owner, t.day] })],
);

export const guestSessions = sqliteTable(
  "guest_sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    owner: owner(),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
  },
  (t) => [
    uniqueIndex("guest_owner").on(t.owner),
    index("guest_expiry").on(t.expiresAt),
    index("guest_created").on(t.createdAt),
  ],
);

export const invitations = sqliteTable(
  "invitations",
  {
    owner: owner(),
    id: id(),
    sender: text("sender").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    application: text("application_id"),
    event: text("event_id"),
    created: text("created").notNull(),
  },
  (t) => [
    identity(t),
    applicationRef(t),
    index("invitations_by_owner").on(t.owner, t.created),
  ],
);

export const productAccounts = sqliteTable("product_accounts", {
  owner: text("owner").primaryKey(),
  username: text("username").unique(),
  passwordHash: text("password_hash"),
  googleSub: text("google_sub").unique(),
  name: text("name").notNull(),
  email: text("email").notNull().default(""),
  createdAt: integer("created_at").notNull(),
});

export const accountSessions = sqliteTable(
  "account_sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    owner: owner().references(() => productAccounts.owner, {
      onDelete: "cascade",
    }),
    expiresAt: integer("expires_at").notNull(),
  },
  (t) => [index("account_session_expiry").on(t.expiresAt)],
);

export const accountAttempts = sqliteTable(
  "account_attempts",
  {
    bucketKey: text("bucket_key").primaryKey(),
    expiresAt: integer("expires_at").notNull(),
    attempts: integer("attempts").notNull(),
  },
  (t) => [index("account_attempt_expiry").on(t.expiresAt)],
);

export const googleNonceUses = sqliteTable(
  "google_nonce_uses",
  {
    digest: text("digest").primaryKey(),
    expiresAt: integer("expires_at").notNull(),
  },
  (t) => [index("google_nonce_expiry").on(t.expiresAt)],
);

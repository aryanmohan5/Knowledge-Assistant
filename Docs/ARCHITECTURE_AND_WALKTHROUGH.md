# Knowledge Assistant: Architecture & Walkthrough

A multi-tenant SaaS that turns an organization's PDFs into an embeddable question-answering assistant. Answers cite the exact document and page, and **eligibility and policy-routing decisions are made by deterministic code, never by the LLM**.

This document describes the system as it is implemented in this repository. File paths are relative to the repository root.

**Contents**

1. [The What, Why & How](#1-the-what-why--how)
2. [High-Level Architecture (HLD)](#2-high-level-architecture-hld)
3. [Low-Level Architecture (LLD)](#3-low-level-architecture-lld)
4. [Data Flow Diagrams](#4-data-flow-diagrams)
5. [Step-by-Step Navigation, Testing & Demo Walkthrough](#5-step-by-step-navigation-testing--demo-walkthrough)

---

## 1. The What, Why & How

### 1.1 Problem

Organizations (universities, HR teams, support desks) have answers locked in PDFs: handbooks, scholarship guides, policies. Visitors ask the same questions repeatedly, and a generic chatbot is not acceptable because it:

- **hallucinates** facts that are not in the documents,
- **cannot be trusted with decisions** ("Am I eligible?") that must follow exact rules,
- **must never leak** one organization's documents to another organization's visitors.

Knowledge Assistant lets an organization upload PDFs, create an **assistant token**, and paste a one-line `<iframe>` into its own website. Visitors get answers that are grounded in that organization's documents only, with page-level citations, and rule-based decisions computed by code.

### 1.2 Why separate LLMs from deterministic business rules ("System 1")

LLMs are good at *language* (understanding a messy question, writing a clear answer) and bad at *policy* (applying a GPA threshold consistently, never inventing an exception). The pipeline therefore splits responsibilities:

| Concern | Who does it | Where |
|---|---|---|
| Understand the question, extract parameters (`gpa`, `year`, `category`) | **Decomposer LLM**, constrained to a zod-validated JSON schema | `src/lib/ask/decomposer.ts` |
| Decide eligibility, route to a policy office | **System 1**: plain TypeScript over plain data | `src/lib/ask/system1/` (`rules.ts`, `eligibility.ts`, `policyRouter.ts`) |
| Write the answer | **Synthesizer LLM**, fed only System 1 output + retrieved chunks | `src/lib/ask/synthesizer.ts` |
| Verify citations | Deterministic grounding check | `src/lib/ask/citations.ts` |

Consequences:

- The same Decomposer output always produces the same decision (`runSystem1` in `src/lib/ask/system1/index.ts` is pure).
- Rules are reviewable data (`MIN_GPA = 3.0`, `ELIGIBLE_YEARS = [2, 3, 4]`, five `POLICY_TRACKS`); changing a rule never touches a prompt.
- System 1 never sees the raw question or retrieved text, so prompt injection in a document or question cannot change a decision.
- If inputs are missing, System 1 returns `insufficient_input` and the answer asks for them instead of guessing.

### 1.3 Why tenant isolation is enforced at the database layer

Handler-level checks alone fail open: one forgotten `organizationId` in one query leaks data. Isolation is therefore enforced **twice, independently**:

1. **Scoped repositories**: route handlers only get data through `repos(ctx)` (`src/lib/tenant/repos.ts`), which forces `organizationId` into every filter, insert and pipeline.
2. **A Mongoose guard plugin**: `tenantScope` (`src/lib/db/plugins/tenantScope.ts`) inspects every query, update, aggregate, insert and bulk write on tenant-owned collections and throws `TenantIsolationError` *before* MongoDB is contacted unless the operation is pinned to exactly one `organizationId`.

ESLint makes layer 1 hard to bypass (route handlers cannot import models, `mongoose` or `@/lib/db/system`), and the only cross-tenant escape hatch (`systemBypass`) is confined to one small audited file.

### 1.4 Why split providers (Groq chat + Gemini embeddings)

Chat and embeddings have different requirements, so they are configured independently (`CHAT_PROVIDER`, `EMBEDDING_PROVIDER` in `src/lib/env.ts`):

- **Chat on Groq** (`llama-3.3-70b-versatile`): the pipeline makes two LLM calls per question (Decomposer + Synthesizer); Groq's low latency keeps end-to-end time short.
- **Embeddings on Gemini** (`gemini-embedding-001`, 3072 dimensions): high-quality retrieval vectors; the Atlas vector index is sized to 3072.
- Each provider uses its own OpenAI-compatible endpoint and its own key (`GROQ_API_KEY`, `GEMINI_API_KEY`), so one can be swapped without touching the other. A legacy single `AI_PROVIDER` toggle still works as a fallback.

### 1.5 How it works in one paragraph

An owner signs up (`/register`), uploads PDFs on the dashboard, and the server extracts text per page, chunks it, embeds each chunk with Gemini and stores the vectors in MongoDB Atlas, each stamped with `organizationId`. The owner creates an assistant token restricted to their website's origins and pastes the iframe. A visitor's question hits `POST /api/ask`: the token resolves to the tenant; vector retrieval (tenant-pre-filtered) and the Decomposer run in parallel; System 1 decides; the Synthesizer writes a cited answer; the grounding check strips any fabricated citation; the organization's usage counters are incremented atomically.

---

## 2. High-Level Architecture (HLD)

### 2.1 Components and external services

```mermaid
flowchart LR
  subgraph Host["Customer website (any origin)"]
    HostPage["Host page e.g. demo.html"]
    Iframe["iframe: /embed/[token]"]
  end

  subgraph Browser["Organization staff browser"]
    Dash["/dashboard (Next.js client UI)"]
    Auth["/login, /register"]
  end

  subgraph Vercel["Vercel (Next.js 15 App Router)"]
    MW["middleware.ts: session gate + per-token frame-ancestors"]
    Pages["Server components: /embed/[token], /dashboard"]
    API["Route handlers: /api/*"]
    Lib["src/lib: tenant repos, ask pipeline, ingestion, AI clients"]
  end

  subgraph Atlas["MongoDB Atlas"]
    Coll["Collections: organizations, users, knowledgebases, knowledgechunks, assistanttokens"]
    VS["Atlas Vector Search index chunk_vector_index (3072-d, filter: organizationId, knowledgeBaseId)"]
  end

  Groq["Groq API (chat: Decomposer + Synthesizer)"]
  Gemini["Gemini API (embeddings)"]

  HostPage --> Iframe
  Iframe -->|"POST /api/ask (Bearer token)"| MW
  Dash --> MW
  Auth --> MW
  MW --> Pages
  MW --> API
  API --> Lib
  Pages --> Lib
  Lib --> Coll
  Lib --> VS
  Lib -->|"/chat/completions"| Groq
  Lib -->|"/embeddings"| Gemini
```

| Component | Responsibility |
|---|---|
| **Next.js app on Vercel** | Dashboard UI, auth pages, public embed page, JSON API. Node runtime for all DB/AI routes. |
| **MongoDB Atlas** | System of record; Atlas Vector Search for retrieval; replica set enables registration transactions. |
| **Groq** | Chat completions for the Decomposer (JSON mode) and Synthesizer, via LangChain `ChatOpenAI` with a custom `baseURL`. |
| **Gemini** | Embeddings via its OpenAI-compatible `/embeddings` endpoint, called directly with `fetch` (`src/lib/ai/embeddings.ts`). |
| **Vercel** | Hosting, env vars, serverless functions (`maxDuration = 60` on `/api/ask` and `/api/knowledge-bases`). |

### 2.2 Trust boundaries

| Boundary | Who is on the outside | Control |
|---|---|---|
| Customer website → `/embed/[token]` iframe | Any website | Browser-enforced `Content-Security-Policy: frame-ancestors 'self' <token.allowedOrigins>` set per token by `src/middleware.ts`; fails closed to `'self'`. |
| Browser → `POST /api/ask` | Anyone holding a token | Token hash lookup, revocation/expiry, origin allow-list (`resolveAssistantToken`), CORS header returned only after approval. |
| Browser → dashboard APIs | Signed-in staff | Auth.js JWT session; middleware rejects unauthenticated `/api/*`; every handler calls `requireTenant()`, which re-checks that the org and user are still active. |
| App → MongoDB | Application code | `repos(ctx)` + `tenantScope` guard; `systemBypass` only in `src/lib/db/system.ts`. |
| App → LLM providers | Third-party APIs | Only question text and retrieved chunks are sent; System 1 decisions are computed locally; provider errors are mapped to 502/503 without leaking details. |

### 2.3 Multi-tenant isolation model

- **Tenant = Organization.** Every tenant-owned document (`User`, `KnowledgeBase`, `KnowledgeChunk`, `AssistantToken`) carries a required, immutable `organizationId`.
- **Tenant context** (`TenantContext` in `src/lib/tenant/types.ts`) is `{ organizationId, principal }`, where the principal is either a signed-in user (`requireTenant()`) or an assistant token (`resolveAssistantToken()`). Both plug into the same `repos(ctx)`, so isolation rules are identical for staff and widget visitors.
- **Vector search is pre-filtered** by `organizationId` inside `$vectorSearch` (declared as a filter field on the index), so other tenants' vectors are never even scored; a `$match` re-asserts it.
- **Tokens can narrow, never widen**: a token restricted to specific knowledge bases cannot request others (`effectiveKnowledgeBaseIds` in `src/lib/rag/vectorSearch.ts`).

---

## 3. Low-Level Architecture (LLD)

### 3.1 Folder structure

```
demo.html                       external "host site" with floating launcher (npm run demo)
QUESTIONS.md                    manual test questions with expected outcomes
Docs/ARCHITECTURE_AND_WALKTHROUGH.md
scripts/
  create-search-indexes.ts      B-tree indexes + Atlas vector index (npm run db:indexes)
  seed.ts, seed-data.ts, seed-pdf.ts   2 orgs × 3 PDFs through the real API (npm run seed)
  serve-demo.mjs                serves demo.html on :5500
src/
  middleware.ts                 API session gate; per-token frame-ancestors for /embed
  auth.ts, auth.config.ts       Auth.js v5 credentials provider (JWT, trustHost)
  app/
    (auth)/layout.tsx, ui.tsx   two-column auth shell + form primitives
    (auth)/login, register      sign-in and organization signup
    dashboard/                  Dashboard shell, UsageStrip, DocumentsPanel, TokensPanel,
                                AskTester, PipelineInspector, ui.tsx
    embed/[token]/              public chat widget (page.tsx + EmbedChat.tsx)
    api/ask                     hybrid question-answering pipeline
    api/knowledge-bases[/id]    upload / list / get / delete
    api/assistant-tokens[/id][/regenerate]   create / list / revoke / regenerate
    api/usage                   usage counters + document/active-token counts
    api/public/embed/[token]    frame-ancestors lookup used by middleware
    api/auth/[...nextauth], api/auth/register
  lib/
    ask/                        pipeline, decomposer, system1/, synthesizer, citations,
                                renderCitations (client-safe), request
    ai/                         chat.ts (LangChain), embeddings.ts (fetch), errors.ts
    rag/vectorSearch.ts         tenant-pre-filtered $vectorSearch
    pdf/                        extract.ts (unpdf), chunk.ts (page-aware splitting)
    services/                   knowledgeBase.ts (ingestion), registration.ts, usage.ts
    tenant/                     context, repo, repos, assistantToken, embed, types
    db/                         connect, bypass, system, plugins/tenantScope
    auth/, http/, env.ts, limits.ts
  models/                       Organization, User, KnowledgeBase, KnowledgeChunk, AssistantToken
tests/                          Vitest suites (mongodb-memory-server replica set)
```

### 3.2 Mongoose schemas

All schemas use `strict: "throw"` and `strictQuery: "throw"`, so unknown fields are rejected rather than silently dropped.

| Model | Key fields | Indexes | Tenant guard |
|---|---|---|---|
| **Organization** (`src/models/Organization.ts`) | `name`, `slug` (immutable, `ORG_SLUG_REGEX`), `status` (`active`/`suspended`), `plan`, `usage.{questionsAsked, questionsAnswered, questionsUnanswered}` | `slug` unique | None: it *is* the tenant. Accessed by tenant code only via `repos(ctx).organization`, pinned to `{ _id: ctx.organizationId }`. |
| **User** | `organizationId`, `email`, `name`, `passwordHash` (`select: false`, bcrypt), `role` (`owner`/`admin`/`member`), `status`, `lastLoginAt` | `{organizationId, email}` unique (emails unique per org) | `tenantScope` |
| **KnowledgeBase** | `organizationId`, `title`, `fileName`, `mimeType`, `sizeBytes` (≤ 10 MB), `checksumSha256`, `pageCount` (≤ 20), `status` (`pending`/`processing`/`ready`/`failed`), `error`, `chunkCount`, `embeddingModel`, `embeddingDimensions`, `uploadedBy`, `processedAt` | `{org, createdAt}`, `{org, status}`, `{org, checksumSha256}` unique (no duplicate uploads per tenant) | `tenantScope` |
| **KnowledgeChunk** | `organizationId`, `knowledgeBaseId`, `documentName`, `pageNumber`, `chunkIndex`, `text`, `tokenCount`, `embedding` (`select: false`, length validated against configured dims), `embeddingModel` | `{org, knowledgeBaseId, chunkIndex}` unique + Atlas vector index `chunk_vector_index` (cosine, filter fields `organizationId`, `knowledgeBaseId`) | `tenantScope` |
| **AssistantToken** | `organizationId`, `name`, `tokenHash` (SHA-256, `select: false`), `tokenPrefix`, `allowedOrigins` (1–20), `knowledgeBaseIds` (empty = all), `scopes`, `expiresAt`, `revokedAt`, `lastUsedAt`, `createdBy` | `tokenHash` unique, `{org, revokedAt, createdAt}` | `tenantScope` |

Raw tokens (`ka_live_` + 43 base64url chars) are returned once at creation and never stored.

### 3.3 Data access: `repos(ctx)`, `tenantScope`, `systemBypass`

```mermaid
flowchart TB
  H["Route handler (src/app/api/*)"] -->|"requireTenant() / resolveAssistantToken()"| C["TenantContext {organizationId, principal}"]
  C --> R["repos(ctx): tenantRepo(Model, ctx) per collection + organization accessor"]
  R -->|"filter/insert/pipeline always include organizationId"| P["tenantScope plugin (pre hooks)"]
  P -->|"exact single organizationId?"| DB[("MongoDB Atlas")]
  P -.->|"no: TenantIsolationError (500, logged as [SECURITY])"| X["Request fails closed"]
  S["src/lib/db/system.ts (pre-tenant lookups only)"] -->|"systemBypass(reason): globalThis-cached random key"| P
```

- **`tenantRepo(model, ctx)`** (`src/lib/tenant/repo.ts`): `find`, `findOne`, `findById`, `count`, `create`, `insertMany`, `updateOne`, `updateById`, `updateMany`, `deleteById`, `deleteMany`, `aggregate`. Every call overrides `organizationId` with the context's value; a `$vectorSearch` first stage gets the tenant injected into its `filter` and is followed by a tenant `$match`.
- **`tenantScope`**: requires a top-level `organizationId` that is an exact ObjectId (or `{ $eq }`); rejects `$in`, `$ne`, arrays, updates touching `organizationId`, pipeline updates, `$out`/`$merge`/`$search`, `$lookup`/`$unionWith` without a tenant sub-pipeline, and `estimatedDocumentCount`. It also sets the schema `shardKey` so `document.save()` includes the tenant in its filter.
- **`systemBypass(reason)`** (`src/lib/db/bypass.ts`): an options flag carrying a random UUID cached on `globalThis.__tenantBypassKey` (so it survives dev hot reloads). The plugin accepts it only if the key matches. ESLint allows importing it only in `src/lib/db/system.ts`, which contains exactly three lookups that happen before a tenant is known: org by slug (login), org by id, token by hash (embed / ask).
- **ESLint rules** (`eslint.config.mjs`): inside `src/app/**`, no imports of `mongoose`, `@/models*` (type-only allowed) or `@/lib/db/system`; anywhere in `src/**`, no import of `db/bypass` except the two audited files.

### 3.4 API route contracts

| Route | Auth | Request | Success | Notable errors |
|---|---|---|---|---|
| `POST /api/auth/register` | Public | `{ organizationName, organizationSlug, ownerEmail, ownerName?, password (≥10) }` | 201 `{ organization, owner }` (org + owner created in one transaction) | 400 zod issues, 409 slug taken |
| `/api/auth/[...nextauth]` | Public | Credentials: `organizationSlug`, `email`, `password` | JWT session (12 h) | Generic failure (no account enumeration, uniform bcrypt timing) |
| `GET /api/knowledge-bases` | Session | – | `{ items, usage: { documents }, limits }` (stale `processing` docs older than 10 min are marked failed) | 401 |
| `POST /api/knowledge-bases` | Session | multipart `file` (PDF), `title?` | 202 KnowledgeBase in `processing`; embedding continues in `after()` | 400 `file_required`/`file_empty`, 409 `document_limit_reached`/`duplicate_document`, 413 `file_too_large`, 415 `unsupported_file_type`, 422 `too_many_pages`/`no_extractable_text`/`too_much_text` |
| `GET /api/knowledge-bases/[id]` | Session | – | KnowledgeBase | 404 (incl. other tenant's id) |
| `DELETE /api/knowledge-bases/[id]` | Session, owner/admin | – | `{ id, chunksDeleted }` | 403, 404 |
| `GET /api/assistant-tokens` | Session, owner/admin | – | `{ items }` (no hashes) | 403 |
| `POST /api/assistant-tokens` | Session, owner/admin | `{ name, allowedOrigins[], knowledgeBaseIds?[], expiresAt? }` | 201 `{ token, rawToken }`, `Cache-Control: no-store` | 400 invalid origin / foreign KB |
| `DELETE /api/assistant-tokens/[id]` | Session, owner/admin | – | `{ id, revoked }` | 404 |
| `POST /api/assistant-tokens/[id]/regenerate` | Session, owner/admin | – | 201 `{ token, rawToken, replacedTokenId }`, `no-store`; same name/origins/KBs/expiry, old token revoked | 404, 409 already revoked/expired/race, 400 restricted KB deleted (fails closed) |
| `GET /api/usage` | Session (any role) | – | `{ questionsAsked, questionsAnswered, questionsUnanswered, documents, activeTokens }`, `no-store` | 401 |
| `POST /api/ask` | Assistant token (`Authorization: Bearer` or body `token`) | `{ question, knowledgeBaseIds? }` | `AskResult`: `answer, grounded, notFound, citations, invalidCitations, decomposition, system1, sources, trace` | 401 `invalid_token`, 403 `origin_not_allowed`/`org_inactive`, 400, 502 `ai_provider_error` (stage), 503 `retrieval_unavailable` |
| `OPTIONS /api/ask` | Public | CORS preflight | 204 | – |
| `GET /api/public/embed/[token]` | Public | – | `{ frameAncestors }` (only `'self'` for invalid tokens) | – |

### 3.5 `/api/ask` pipeline modules

`answerQuestion()` in `src/lib/ask/pipeline.ts` composes injectable dependencies (`AskDeps`), which is how the tests run the full pipeline with fake LLMs:

| # | Stage | Module | Behaviour |
|---|---|---|---|
| 1 | Token | `src/lib/tenant/assistantToken.ts` | Hash → lookup (system bypass) → revoked / expired / origin (token allow-list or the app's own origin via `APP_URL`/`Host`) / org active → `TenantContext`; updates `lastUsedAt`. |
| 2 | Retrieval | `src/lib/rag/vectorSearch.ts` | Embed the question (Gemini), `$vectorSearch` k = 6, pre-filtered by tenant (and token KB allow-list); chunks below `ASK_MIN_RELEVANCE` (default 0.6) are dropped. |
| 3 | Decomposer | `src/lib/ask/decomposer.ts` | Groq, temperature 0, JSON mode, max 300 tokens → `{ intent: eligibility | policy_choice | general_knowledge, parameters: { gpa, year, category }, confidence }`. One repair retry, then a deterministic `general_knowledge` fallback. |
| 4 | System 1 | `src/lib/ask/system1/` | `checkEligibility(gpa, year)` (GPA ≥ 3.0 and year ∈ {2,3,4}) and/or `routePolicy(category)` (5 tracks with synonyms). Pure functions. |
| 5 | Synthesizer | `src/lib/ask/synthesizer.ts` | Groq, temperature 0, max 800 tokens; system prompt mandates citing every fact as `[Doc.pdf - Page N]` and decisions as `[System 1: model]`, and the explicit not-found sentence. **Skipped** when there are no relevant chunks and no decision; a deterministic reply is used instead. |
| 6 | Grounding | `src/lib/ask/citations.ts` | `verifyCitations`: keeps only tags that match a retrieved chunk (document + page) or a System 1 model that actually ran; strips the rest and reports `invalidCitations`; computes `grounded` and `notFound`. |
| 7 | Usage | `repos(ctx).organization.recordQuestion` | One atomic `$inc`: `questionsAsked` + (`questionsUnanswered` if `notFound`, else `questionsAnswered`). Completed calls only; failures are logged, never surfaced. |

Retrieval and the Decomposer run concurrently (`Promise.all`); each stage is timed into `trace`.

### 3.6 Middleware: CSP & CORS flow

- `src/middleware.ts` matches `/api/:path*` and `/embed/:path*`.
- **`/embed/[token]`**: fetches `/api/public/embed/[token]` (Node route, DB access) with a 3 s timeout; sets `Content-Security-Policy: frame-ancestors 'self' <origins>` (origins re-sanitised by `frameAncestorsHeader`, so a stored value can't inject directives), `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`. Any failure falls back to `'self'` (fails closed).
- **`/api/*`**: public prefixes are `/api/auth`, `/api/public`, `/api/ask`; everything else requires a session with an `organizationId` or gets 401 JSON. This is a first line only; handlers still call `requireTenant()`.
- **CORS on `/api/ask`**: preflight answers any origin, but `Access-Control-Allow-Origin` is set on the POST response **only after** the token has approved that origin. Same-origin calls (the `/embed` page itself and the dashboard tester) are trusted via `appOrigin()` = `APP_URL` or the forwarded host.

### 3.7 UI component hierarchy

```
app/layout.tsx (Geist fonts, globals.css tokens, light/dark via prefers-color-scheme)
├─ (auth)/layout.tsx            value-prop panel (lg+) + centered slot
│  ├─ login/page.tsx            AuthCard, Field, PasswordField, SubmitButton, FormError
│  └─ register/page.tsx         client rules mirror zod; server issues mapped to fields
├─ dashboard/page.tsx (server: session → props)
│  └─ Dashboard.tsx             sticky header (org, slug, role, sign out)
│     ├─ UsageStrip.tsx         GET /api/usage → 4 KPI cards (refreshes on usageVersion)
│     └─ Tabs (#documents | #assistant | #tester)
│        ├─ DocumentsPanel.tsx  dropzone, quota bar, status pills, ConfirmButton delete
│        ├─ TokensPanel.tsx     create, list, regenerate/revoke, one-time SetupCard
│        └─ AskTester.tsx       token + question → answer pills → PipelineInspector.tsx
└─ embed/[token]/page.tsx (server: getEmbedTarget → unavailable card or EmbedChat)
   └─ EmbedChat.tsx             header, starters, typing indicator, answer pills,
                                System 1 decision callout, sources drawer, error cards
```

Client components import only client-safe modules (`@/lib/limits`, `@/lib/ask/renderCitations`); response types are mirrored locally. `window` is read only in effects to avoid hydration mismatches.

---

## 4. Data Flow Diagrams

### 4.1 PDF upload & background ingestion

```mermaid
sequenceDiagram
  autonumber
  actor Staff as Staff (dashboard)
  participant API as POST /api/knowledge-bases
  participant Svc as services/knowledgeBase.ts
  participant PDF as unpdf (pdf/extract.ts) + pdf/chunk.ts
  participant Repo as repos(ctx) + tenantScope
  participant Gem as Gemini /embeddings
  participant DB as Atlas (knowledgebases, knowledgechunks)

  Staff->>API: multipart file (+ title)
  API->>API: requireTenant() (session → org, role)
  API->>Svc: registerUpload(ctx, form)
  Svc->>Repo: count() ≥ 10? → 409 document_limit_reached
  Svc->>Svc: size ≤ 10 MB? → 413 · "%PDF-" magic bytes? → 415
  Svc->>PDF: openPdf → pages ≤ 20? → 422 · extractPages → chunkPages (1200 chars, 200 overlap)
  Svc->>Repo: findOne({checksumSha256}) → 409 duplicate_document
  Svc->>Repo: create KnowledgeBase {status: processing}
  Svc->>Repo: re-count (race guard) → rollback if over limit
  API-->>Staff: 202 Accepted (processing)
  Note over API,Svc: after(() => ingestChunks(ctx, upload))
  Svc->>Gem: embedTexts(chunks, "document") in batches of 64, retries on 429/5xx
  Gem-->>Svc: 3072-d vectors (dimension-checked)
  Svc->>Repo: insertMany chunks (organizationId stamped) in batches of 200
  Repo->>DB: insert (guard: organizationId on every doc)
  Svc->>Repo: updateOne {status: processing} → ready, chunkCount
  alt any failure
    Svc->>Repo: deleteMany chunks; status → failed (readable error)
  end
  Staff->>API: GET /api/knowledge-bases (polls every 3 s while processing)
```

### 4.2 Hybrid `/api/ask` pipeline

```mermaid
flowchart TD
  Q["Visitor question (iframe or dashboard tester)"] --> T["1 · Token: resolveAssistantToken (hash, revoked, expired, origin, org active)"]
  T -->|"fail"| E1["401 invalid_token / 403 origin_not_allowed, org_inactive"]
  T --> P{{"Promise.all"}}
  P --> R["2 · Retrieval: Gemini query embedding → $vectorSearch (filter organizationId, token KBs), k=6, score ≥ 0.6"]
  P --> D["3 · Decomposer LLM (Groq, JSON mode) → intent + {gpa, year, category}; retry → fallback"]
  D --> S1["4 · System 1 (TypeScript): checkEligibility, routePolicy"]
  R --> J{"Relevant chunks or a decision?"}
  S1 --> J
  J -->|"no"| NF["Deterministic not-found reply (Synthesizer skipped)"]
  J -->|"yes"| SY["5 · Synthesizer LLM (Groq): answer from chunks + decisions, with tags"]
  NF --> G["6 · Grounding: verifyCitations, strip fabricated tags, grounded / notFound"]
  SY --> G
  G --> U["7 · Usage: atomic $inc on Organization.usage (asked + answered | unanswered)"]
  U --> A["AskResult JSON (+ CORS header only if origin approved)"]
  R -.->|"EmbeddingError"| E2["502 ai_provider_error (stage: retrieval)"]
  R -.->|"DB error"| E3["503 retrieval_unavailable"]
  SY -.->|"provider error"| E4["502 ai_provider_error (stage: synthesizer)"]
```

### 4.3 Multi-tenant security & embed CSP/CORS

```mermaid
sequenceDiagram
  autonumber
  participant Host as Customer site (https://uni.example)
  participant B as Visitor browser
  participant MW as middleware.ts
  participant PE as GET /api/public/embed/[token]
  participant Sys as db/system.ts (systemBypass)
  participant Page as /embed/[token] + EmbedChat
  participant Ask as POST /api/ask
  participant Guard as repos(ctx) + tenantScope

  Host->>B: page with <iframe src="app/embed/ka_live_…" referrerpolicy="no-referrer">
  B->>MW: GET /embed/ka_live_…
  MW->>PE: fetch (3 s timeout)
  PE->>Sys: findAssistantTokenByHash(sha256(token))
  Sys-->>PE: token {allowedOrigins, revokedAt, expiresAt, org}
  PE-->>MW: {frameAncestors: "frame-ancestors 'self' https://uni.example"}
  MW-->>B: CSP frame-ancestors + no-referrer + noindex (fallback 'self' on any error)
  Note over B: Browser refuses to render the frame if Host origin is not listed
  B->>Page: render widget (org name from getEmbedTarget)
  B->>Ask: POST /api/ask (Origin: app origin, Bearer token)
  Ask->>Ask: resolveAssistantToken: origin ∈ allowedOrigins or app origin (APP_URL / Host)
  Ask->>Guard: retrieval + reads with ctx.organizationId
  Guard->>Guard: reject any query not pinned to exactly one organizationId
  Ask-->>B: AskResult + Access-Control-Allow-Origin (only after approval)
```

---

## 5. Step-by-Step Navigation, Testing & Demo Walkthrough

### 5.1 Local setup

1. **Prerequisites:** Node.js 20+, a MongoDB Atlas cluster (M0 works; Atlas is required for Vector Search and transactions), a Groq API key and a Gemini API key.
2. Install and configure:
   ```bash
   npm install
   cp .env.example .env.local
   ```
   Fill `.env.local` (never commit it):
   ```
   MONGODB_URI=...            # Atlas connection string
   MONGODB_DB=knowledge_assistant
   AUTH_SECRET=...            # npx auth secret
   CHAT_PROVIDER=Groq
   EMBEDDING_PROVIDER=Gemini
   GROQ_API_KEY=...
   GEMINI_API_KEY=...
   ```
   Defaults: Groq chat `llama-3.3-70b-versatile`; Gemini embeddings `gemini-embedding-001` at 3072 dims. Optional overrides: `CHAT_MODEL`, `EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS`, `CHAT_BASE_URL`, `EMBEDDING_BASE_URL`, `ASK_MIN_RELEVANCE`, `APP_URL` (required in production).
3. In Atlas **Network Access**, allow your IP (or `0.0.0.0/0` for serverless hosts).
4. Create indexes (unique indexes + the vector index sized to your embedding dimensions):
   ```bash
   npm run db:indexes
   ```
   Re-run it, and re-upload documents, whenever the embedding model or dimensions change.
5. Run the app and seed demo data (second terminal):
   ```bash
   npm run dev          # http://localhost:3000
   npm run seed         # 2 orgs × 3 PDFs through the real upload API
   ```
   The seed prints, and writes to the gitignored `.seed-output.json`: sign-in credentials for **Northbridge University** (`northbridge`) and **Lakeside College** (`lakeside`), each org's assistant token, and a ready-made `demo.html?token=…` URL. Passwords are random unless `SEED_PASSWORD` is set.

### 5.2 Signing in

1. Open `http://localhost:3000/login`. Organization ID `northbridge`, plus the printed email and password.
2. Inline validation appears when you leave a field or submit; the eye button toggles password visibility. A wrong combination shows one generic error.
3. **Create organization** (`/register`) provisions a new org plus owner in one transaction and signs you in. The slug is lowercased as you type; a taken slug is flagged on the field.

### 5.3 Dashboard tour

The header shows the organization, its slug, your role badge and **Sign out**. The **usage strip** shows Documents (X / 10), Questions asked (with active token count), Answered (with answer rate) and Unable to answer. It refreshes after uploads, deletes, processing completion, token changes and tester runs.

**Documents tab** (`#documents`)
1. Drag a PDF onto the dropzone (or click to browse). Non-PDFs, files over 10 MB, and uploads at the 10-document limit are rejected client-side; the server re-checks everything (pages ≤ 20, duplicates, extractable text).
2. Optionally set a title → **Upload**. The row appears as **Processing** (spinner) and turns **Ready** with a chunk count within about a minute; failures show a readable error.
3. Owners/admins can **Delete** (two-step inline confirm). The document and its chunks are removed; the quota bar and KPI update.

**Assistant & Embed tab** (`#assistant`, owner/admin)
1. Create a token: name + allowed origins (pre-filled with the dashboard origin). Add `http://localhost:5500` to use `demo.html`.
2. The **setup card** shows, once: the raw token, the assistant URL (`/embed/<token>`, with Open preview), and the iframe snippet (with `referrerpolicy="no-referrer"`), each with Copy, plus **Load into Pipeline Tester**.
3. Active tokens list their prefix, origins and last use, with **Regenerate** and **Revoke** (both confirm inline). Members see an explanatory empty state instead.

**Pipeline Tester tab** (`#tester`)
1. Paste or load a token, type a question (or click a sample) → **Ask** (Ctrl/⌘+Enter).
2. The answer renders citations as pills (`Doc · p.N`) and rule tags as `⚙ Rule: model`, with callouts for System 1 decisions and not-found answers.
3. The **Hybrid pipeline inspector** shows each stage as a card with latency and status: Token → Retrieval ‖ Decomposer (side by side, with scored excerpts and the Decomposer JSON) → System 1 decision cards → Synthesizer (or *skipped*) → Grounding (verified/removed citations).

### 5.4 Testing System 1 (eligibility and policy routing)

Use the Northbridge token in the tester or widget. Expected results (full table in `QUESTIONS.md`):

| Question | Decomposer | System 1 | Answer |
|---|---|---|---|
| "I have a 3.2 GPA and I am a junior. Am I eligible for the merit scholarship?" | eligibility, gpa 3.2, year 3, category scholarship | `checkEligibility` **eligible**; `routePolicy` → Financial Aid Office | Eligible per rules engine; cites Merit Scholarship Guide p. 1 |
| "I'm a sophomore with a 2.8 GPA. Can I get the Merit Scholarship?" | gpa 2.8, year 2 | **not eligible** (GPA below 3.0) | Not eligible; cites the guide |
| "I'm a freshman with a 3.9 GPA. Do I qualify for the scholarship?" | gpa 3.9, year 1 | **not eligible** (year 1) | Not eligible yet |
| "Am I eligible for the Merit Scholarship?" | no gpa/year | `insufficient_input` (missing gpa, year) | Asks for GPA and year; never guesses |
| "Which office handles housing policies?" | policy_choice, housing | routed → Residence & Housing Policy, Housing Services | Cites the Residence Life Guide |
| "Who do I contact if I'm accused of plagiarism?" | category plagiarism | synonym-routed → Student Conduct Policy, Dean of Students | – |

Things to confirm in the inspector: System 1 output is identical on every run for the same Decomposer JSON; the Synthesizer only phrases the decision.

### 5.5 Testing grounding and not-found behaviour

1. Ask: *"What is on the cafeteria lunch menu this week?"* → the retrieval card shows no chunk above the threshold, the Synthesizer card shows **skipped**, and the answer is the explicit sentence *"The knowledge base does not contain information to answer this question."* The KPI **Unable to answer** increments.
2. Ask a two-page fact question (*"How much is the Merit Scholarship and when is the application deadline?"*) → several citation pills, all verified in the Grounding card.
3. Any tag the LLM invents for a page that wasn't retrieved is removed and listed under *removed citations*; the answer is then marked **Not fully grounded**.

### 5.6 Testing cross-tenant isolation

1. With the **Northbridge** token, ask *"How much is the Lakeside Achievement Award and when is it due?"* → not-found: Lakeside's chunks are never candidates because `$vectorSearch` is pre-filtered by Northbridge's `organizationId`.
2. With the **Lakeside** token, the same question is answered with Lakeside citations.
3. Sign in as `lakeside`: its Documents tab lists only Lakeside PDFs; Northbridge document or token ids return 404 there.
4. Automated proof: `tests/tenantIsolation.test.ts` exercises the guard (tenant filter hidden inside `$or`/`$and`, updates touching `organizationId`, unsafe pipeline stages, inserts without a tenant, a forged bypass key, cross-tenant reads/updates/deletes by id) and `tests/ask.test.ts` checks token → tenant scoping.

### 5.7 Testing token regeneration and revocation

1. In **Assistant & Embed**, click **Regenerate** → confirm. A new setup card appears; the old token immediately fails: in the tester, using the old value returns *"This assistant token has been revoked."*, and the widget shows *Assistant unavailable* and disables input.
2. Click **Revoke** → confirm. The token moves to *Revoked & expired*; its embed URL shows the unavailable page and its frame-ancestors falls back to `'self'`.
3. Regenerating an already-revoked or expired token is refused (409); a token restricted to a since-deleted knowledge base fails closed (400) rather than widening to all documents.

### 5.8 Testing the embedded widget and `demo.html`

1. Serve the external host page from its own origin:
   ```bash
   npm run demo         # http://localhost:5500
   ```
2. Open the seed's URL: `http://localhost:5500/demo.html?token=ka_live_…&app=http://localhost:3000`.
3. The top status bar shows the assistant origin, the host origin and a masked token prefix, plus **Open full page ↗**.
4. Click the floating launcher (bottom-right) → a 400×600 panel opens and lazily loads the iframe (full-screen on mobile). Esc or the launcher closes it.
5. In the widget: the header shows the organization and *Grounded in organization docs*; the empty state offers three starter questions. While a question runs, a typing indicator shows; answers render citation pills, a **System 1 decision** callout when rules ran, a collapsible **Sources** drawer (excerpts + scores), and warnings for unverified statements. Provider/search errors, timeouts and network errors show a **Retry** button; a revoked token disables the composer.
6. Negative check: open `demo.html` from an origin that is *not* in the token's allowed origins (e.g. a different port). The browser refuses to render the frame (CSP `frame-ancestors`), and `/api/ask` calls from that origin get 403.

### 5.9 Automated checks

```bash
npm run typecheck    # tsc --noEmit
npm run lint         # ESLint incl. tenant-isolation import bans
npm test             # Vitest + in-memory replica set (no network, fake LLMs)
npm run build        # production build
```

The suite covers auth, tenant isolation, ingestion and PDF limits, embeddings providers, the ask pipeline (incl. fallbacks and stage-tagged errors), System 1, embed/CSP helpers, usage counters and token regeneration. `$vectorSearch` itself needs Atlas, so retrieval is exercised through injected dependencies; `QUESTIONS.md` verifies it end-to-end against a real cluster.

### 5.10 Production notes (Vercel)

- Framework preset Next.js, root `./`; Production Branch `main` (pushes to other branches create preview deployments).
- Required env vars: `MONGODB_URI`, `MONGODB_DB`, `AUTH_SECRET`, `CHAT_PROVIDER`, `EMBEDDING_PROVIDER`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `VECTOR_INDEX_NAME`, and `APP_URL` set to the exact production origin (no trailing slash). `AUTH_TRUST_HOST` is not needed (`trustHost: true`).
- Atlas Network Access must allow Vercel's dynamic egress (`0.0.0.0/0`).
- Seed tokens only allow `localhost` origins; create production tokens with your real site origins.
- Known limitations: no rate limiting yet on `/api/ask`, login or signup; original PDFs are not stored (re-processing requires re-upload); scanned PDFs are rejected (no OCR); System 1 rules are global defaults.

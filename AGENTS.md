# AGENTS.md — self-built EE features in this fork

This is DJ's self-hosted fork of Docmost. It adds real, working implementations of
several features that upstream Docmost normally paywalls behind a commercial
Enterprise Edition (EE) license. **Nobody pirated the real EE source** — the
mechanism below and every feature section describes code we wrote ourselves,
targeting the exact integration points the open-source code already has.

Read this file before touching anything under `apps/server/src/self-hosted/**` or
`apps/client/src/self-hosted/**`, or before adding a new EE-gated feature — it'll
save you re-discovering everything in this doc from scratch.

**Why `self-hosted/`, not `ee/`**: `apps/server/src/ee` is actually declared as a
git submodule in `.gitmodules`, pointing at `https://github.com/docmost/ee` (the
real, inaccessible-without-a-license EE source — this is the actual mechanism
behind the whole `require()`-fails-silently pattern, not just a missing folder).
Because that submodule was never initialized in this checkout, git treats the
path as an empty placeholder — any files written directly into it are **invisible
to git** (not tracked, not even shown as untracked; `git push` would never carry
them anywhere). All of this fork's self-built server code originally lived there
and had to be moved out to `apps/server/src/self-hosted/` to even be committable.
The `.gitmodules` entry has been deleted (the submodule was never cloned, nothing
lost) and the handful of `require()` call sites in OSS code that we actually
target were repointed from `./ee/...` to `./self-hosted/...` (see each file below
— only the root folder segment changed, every class/method name and subpath is
identical to what's described in this doc). Other EE features we didn't build
(MFA, OAuth, Typesense search, Confluence import, PDF export, etc.) still
`require('../../ee/...')` and still fail silently, exactly as before — untouched.
`apps/client/src/ee/**` is **not** a submodule (it's normal pre-built OSS client
UI, already committed) — only our one new client file moved out, to
`apps/client/src/self-hosted/ai/ai-provider-settings.tsx`, imported into the
existing `apps/client/src/ee/ai/pages/ai-settings.tsx` via the `@/self-hosted/...`
alias path.

## The core mechanism

Upstream Docmost's OSS code gates every EE feature behind a `require('../../ee/...')`
call wrapped in try/catch — in the real product, a separate closed-source `ee/`
module tree gets bundled in at build time; in a plain open-source checkout that
folder doesn't exist, so the `require()` always throws and the feature silently
no-ops, 403s, or shows disabled in the UI.

We fill in that `ee/` tree ourselves with our own implementations, matching the
exact contracts the OSS code already expects (class names, method signatures,
require paths) so everything wires up through the *same* mechanism upstream uses —
nothing in `apps/server/src/app.module.ts`, `license-check.service.ts`,
`jwt.strategy.ts`, `import.service.ts`, etc. was patched; we only added the
missing pieces they already try to load.

**The keystone: `apps/server/src/self-hosted/ee.module.ts` + `apps/server/src/self-hosted/licence/license.service.ts`.**

- `app.module.ts` does `if (require('./self-hosted/ee.module')?.EeModule) enterpriseModules.push(...)`.
  Once `ee.module.ts` exists and exports `EeModule`, every self-built feature module
  gets imported through it.
- `license.service.ts` exports a `LicenseService` with `isValidEELicense`,
  `hasFeature`, `getFeatures`, `getLicenseType` — matching exactly what
  `apps/server/src/integrations/environment/license-check.service.ts` calls via
  `ModuleRef.get(..., {strict:false})`. It ignores the license key argument and
  returns a **fixed feature list** (see `SELF_HOSTED_FEATURES` in that file) —
  add a feature's `Feature.X` constant there when you wire up something new, and
  both the server-side `hasFeature()` guards *and* the client's `/workspace/entitlements`
  response (which populates `entitlementAtom`) light up consistently. No other
  hardcoded feature gate exists anywhere in the codebase — this one list drives
  everything.

**Gotcha that will break app boot if you're not careful**: `app.module.ts` does
`...(enterpriseModules.length > 0 ? [] : [NoopAuditModule])` — the moment
`EeModule` exists, `NoopAuditModule` (which provides the `@Global()` `AUDIT_SERVICE`
DI token) stops being imported. `ee.module.ts` re-provides `AUDIT_SERVICE` itself
(reusing the same `NoopAuditService`, marked `@Global()`) to avoid a DI resolution
failure at boot. **Don't remove that** unless you're deliberately building a real
audit backend (not done here — out of scope).

## Feature status

| # | Feature | Status | Section |
|---|---|---|---|
| 1 | API keys | ✅ Built | below |
| 2 | PDF/DOCX import | ✅ Built | below |
| 3 | Attachment full-text search | ✅ Built | below |
| 4 | AI text actions | ✅ Built | below |
| 5 | MCP server | ✅ Built (v1 tool subset) | below |
| 6 | AI chat | 🚫 Parked, not built | see "Parked" below |
| 7 | Semantic/embedding AI search | 🚫 Parked, not built | see "Parked" below |

Update this table (and add a section) as each feature actually lands — this file
should describe real, working state, not a plan.

## 1. API keys — ✅ built

**Files:**
- `apps/server/src/self-hosted/api-key/api-key.repo.ts` — Kysely repo against the `api_keys`
  table (already existed in OSS migrations, unused until now). Cursor-paginated
  `findMany`, following the same pattern as `database/repos/favorite/favorite.repo.ts`.
- `apps/server/src/self-hosted/api-key/api-key.service.ts` — `ApiKeyService`. Its
  `validateApiKey(payload)` is the method `apps/server/src/core/auth/strategies/jwt.strategy.ts`
  calls via `require('./../../../self-hosted/api-key/api-key.service')` for every request
  bearing an `api_key`-type JWT — this is the actual integration point, not a new
  auth mechanism. Looks up the key, rejects if revoked/expired, updates `lastUsedAt`,
  returns `{user, workspace, apiKey: {scopes}}` which `JwtAuthGuard` then reads to
  enforce read/write scope on the route.
- `apps/server/src/self-hosted/api-key/api-key.controller.ts` — `@Controller('api-keys')`,
  `POST /api-keys` (list), `/create`, `/update`, `/revoke` — matches exactly what
  `apps/client/src/ee/api-key/services/api-key-service.ts` already calls (that
  client code was already fully built, just had nothing to talk to).
- `apps/server/src/self-hosted/api-key/dto/api-key.dto.ts`, `api-key.module.ts`.

**Key design point**: an "API key" is not a separately-hashed secret — it's a
signed JWT (`TokenService.generateApiToken()`, already existed in OSS core,
untouched). The DB row just tracks metadata (name, scopes, expiry, revocation via
soft-delete) keyed by `apiKeyId`, which is embedded in the JWT payload.
`validateApiKey` is pure lookup-and-check, no hashing/crypto of our own.

**Server-side enforcement added (OSS never had this)**: the controller checks
`licenseCheckService.hasFeature(workspace.licenseKey, Feature.API_KEYS, workspace.plan)`
before any operation — upstream only ever gated this client-side.

**Admin vs personal view**: `POST /api-keys` with `adminView: true` lists every
user's keys in the workspace (joined with `creator`), but only if the caller's
`user.role` is `admin`/`owner` (checked in the controller) — otherwise it's
silently forced back to personal-scope, non-admins never see other users' keys.

**Verify**: create a key from `/settings/account/api-keys`, use it as
`Authorization: Bearer <token>` against any API route, confirm `lastUsedAt`
updates and a read-scope key 403s on write routes. *(Not yet runtime-verified in
this session — no local Postgres/Redis available; real verification happens at
the side-by-side deploy on blr-docker, see "Deployment" below.)*

## 2. PDF/DOCX import — ✅ built

**Files:**
- `apps/server/src/self-hosted/document-import/text-extraction.util.ts` — shared plain-text
  extraction (`extractDocxText`/`extractPdfText`), reused by section 3's attachment
  indexer so extraction logic isn't duplicated.
- `apps/server/src/self-hosted/document-import/docx-import.service.ts` — `DocxImportService`,
  the exact class `apps/server/src/integrations/import/services/import.service.ts`'s
  `processDocx()` loads via `require('./../../../self-hosted/document-import/docx-import.service')`.
  Uses `mammoth.convertToHtml()` with a custom `convertImage` callback: each
  embedded image gets read as a buffer, uploaded via `StorageService.upload()`,
  saved as a real Docmost attachment via `AttachmentService.saveAttachment()`
  (reusing the exact same insert logic normal file uploads use, not a reimplementation),
  and the `<img>` tag gets rewritten to `/api/files/{attachmentId}/{fileName}`.
- `apps/server/src/self-hosted/document-import/pdf-import.service.ts` — `PdfImportService`,
  same contract for `processPdf()`. **Text-only** (per DJ's call) — extracts text via
  `pdf-parse`, splits on blank lines into paragraphs, wraps each in `<p>`. No image
  extraction from PDFs (layout-based, much bigger lift — not attempted).
- `apps/server/src/self-hosted/document-import/document-import.module.ts` — imports
  `StorageModule` + `AttachmentModule` (for `AttachmentService`), added to `EeModule`.

**Library choice worth remembering**: `pdf-parse@2.x` is a heavy rewrite pulling
in `@napi-rs/canvas` (native binary, 21MB) for image/table support we don't need.
Pinned `pdf-parse@1.1.4` instead (the `minor` dist-tag) — the lightweight classic
text-only API, no native deps, much friendlier to the Docker build.

**Returns raw HTML, not fully processed content** — both services hand their HTML
back to `ImportService.processDocx`/`processPdf`, which already pipes it through
`processHTML()` (runs `loadImportHtml`/`normalizeImportHtml`). Don't double-process.

**Verify**: import a `.docx` with an embedded image and headings — confirm the
image lands as a real attachment (check `/api/files/{id}/{name}` resolves, not a
data URI) and structure survives. Import a multi-paragraph `.pdf` — confirm
readable text makes it into the page. *(Not yet runtime-verified — see the API
keys section above for why; same blocker, same plan to verify at the blr-docker
side-by-side deploy.)*

## 3. Attachment full-text search — ✅ built

**Files** (`apps/server/src/self-hosted/attachments-ee/`):
- `attachment-ee.service.ts` — `AttachmentEeService`, the class
  `apps/server/src/core/attachment/processors/attachment.processor.ts` already
  loads via `require('./../../../self-hosted/attachments-ee/attachment-ee.service')`
  whenever an `ATTACHMENT_INDEX_CONTENT`/`ATTACHMENT_INDEXING` BullMQ job runs —
  **no new producer code needed**, `attachment.service.ts` already enqueues
  these jobs for `.pdf`/`.docx`/`.txt` uploads. `indexAttachment(id)` reads the
  file via `StorageService.read()`, extracts text (reusing section 2's
  `extractDocxText`/`extractPdfText`), writes `text_content` + `tsv` (computed
  inline — **no DB trigger backs `tsv` for attachments**, unlike pages/templates)
  + `indexed_at`. `indexAttachments(workspaceId)` is the bulk backfill.
- `attachment-search.service.ts` — `AttachmentSearchService.searchAttachments()`,
  new query code (nothing in OSS ever queried `attachments.tsv` before this),
  mirrors `search.service.ts`'s `tsquery`/`ts_rank`/`ts_headline` pattern exactly.
  Permission-filters results through `PagePermissionRepo.filterAccessiblePageIds`
  (attachments inherit access via their `pageId`), same as page search.
- `attachment-search.controller.ts` — `POST /search-attachments` (bare path, not
  nested under `/search` — matches `apps/client/src/features/search/services/search-service.ts`
  exactly, which the client UI already called with nothing listening) and
  `POST /attachments/reindex` (admin-only manual backfill trigger — OSS never
  enqueues the bulk `ATTACHMENT_INDEXING` job on its own, so this is the only way
  to backfill attachments uploaded before this feature existed).
- `attachments-ee.module.ts`, added to `EeModule`.

**Verify**: upload a `.pdf`/`.docx` with distinctive text, wait for the queue job
(or call `POST /api/attachments/reindex` as admin), then search that phrase via
the search spotlight's "Attachments" filter — confirm it surfaces with a correct
highlight and links to the right page. *(Not yet runtime-verified — same
Postgres/Redis blocker as sections 1-2, deferred to the blr-docker side-by-side
deploy.)*

## 4. AI text actions — ✅ built

Zero backend scaffolding existed for this upstream — no `/ai` controller, no
AI-specific JWT type. Uses the normal `JwtAuthGuard`, nothing special.

**Files** (`apps/server/src/self-hosted/ai/`):
- `ai.service.ts` — `AiService`. `buildMessages()` maps each `AiAction` (matches
  `apps/client/src/ee/ai/types/ai.types.ts`'s enum exactly — `simplify` is dead
  in the client's own menu, kept here for completeness but unreachable) to a
  prompt template. `generate()`/`streamGenerate()` call out to **whatever
  OpenAI-compatible chat-completions endpoint is configured** (`POST
  {baseUrl}/v1/chat/completions`) — both Ollama and llama.cpp's server expose
  this format, so one code path covers either backend. `streamGenerate()` is an
  async generator parsing the upstream's OpenAI-style SSE (`choices[0].delta.content`).
- `ai.controller.ts` — `POST /ai/generate` (non-streaming; client has this call
  wired but zero actual call sites today — implemented anyway, cheap) and
  `POST /ai/generate/stream`, which writes directly to the raw Fastify response
  (`@Res() res: FastifyReply`, same house pattern as attachment file downloads)
  as newline-delimited `data: {"content":"..."}` chunks terminated by
  `data: [DONE]`, translating from the upstream's wire format rather than
  passing it through — **the request/response content is Markdown on both
  sides** (client converts the editor selection to Markdown before sending, and
  parses the response as Markdown with `marked.parse()`).
- `ai.module.ts`, added to `EeModule`. Enforces `Feature.AI` server-side (OSS
  never did).

**New workspace settings** (nothing like this existed — EE's real product has no
"bring your own LLM" concept): `aiProviderBaseUrl`/`aiProviderModel` added to
`UpdateWorkspaceDto` (`apps/server/src/core/workspace/dto/update-workspace.dto.ts`),
persisted via the existing generic `workspaceRepo.updateAiSettings(workspaceId, key, value, trx)`
helper into `settings.ai.providerBaseUrl`/`providerModel` — exact same pattern as
`generativeAi`/`aiSearch`. Mirrored in the client's `IWorkspaceAiSettings`
(`apps/client/src/features/workspace/types/workspace.types.ts`).

**New client UI**: `apps/client/src/self-hosted/ai/ai-provider-settings.tsx` —
two text inputs (base URL, model), dropped into the top of the existing
`ai-settings.tsx` page. Everything else (the AI menu in the editor, streaming
consumption, result insertion) was already fully built client-side; it just had
nothing to talk to before this.

**Verify**: set base URL + model in AI settings pointed at a real Ollama/llama.cpp
instance, select text in a page, try "Improve writing" and "Translate" from the
editor's AI menu — confirm streamed output renders live and "Replace"/"Insert
below" produce correctly-formatted content. *(Not yet runtime-verified — same
Postgres/Redis blocker as other sections, but this one also needs a real LLM
endpoint reachable from wherever Docmost runs; verify together with the
blr-docker deploy once DJ's LLM server details are wired into AI settings.)*

## 5. MCP server — ✅ built (v1 tool subset, API-key authenticated)

Upstream `Feature.MCP`/`mcpEnabled` only ever gated a workspace settings
boolean — zero MCP protocol implementation existed anywhere. **Important
finding while building this**: `@modelcontextprotocol/server@2.3.1` is already
a pinned server dependency (presumably for the real EE build), just unused —
confirming this is the right package rather than something to guess at. Added
`@modelcontextprotocol/node@2.1.2` alongside it (the official Node/Express/
Fastify adapter package — its own docs say "Node frameworks (Express, Fastify,
plain `node:http`) wrap the handler once with `toNodeHandler(handler)`", which
is exactly what's used here; this was the one integration risk flagged in the
plan, and it turned out to be a non-issue because Fastify support is first-class).

**Decision**: authenticates with a normal Docmost API key (Bearer), not a full
OAuth 2.1 authorization server — personal-use simplification agreed with DJ.
The real EE "Authorized apps" OAuth consent/DCR/token-endpoint flow
(`apps/client/src/ee/oauth/**`) is NOT implemented; this was already noted as
needed-from-scratch during investigation and intentionally skipped.

**Files** (`apps/server/src/self-hosted/mcp/`):
- `mcp.service.ts` — `McpService.buildServer(user, workspace)` constructs a
  fresh `McpServer` (from `@modelcontextprotocol/server`) per request,
  registering tools as thin wrappers around *existing* OSS services (no new
  business logic) — `search_pages` (`SearchService`), `get_page`/`list_pages`/
  `create_page`/`update_page` (`PageService`/`PageRepo`, permission-checked via
  the exact same `PageAccessService.validateCanView/Edit` and
  `SpaceAbilityFactory` calls the REST controllers use), `list_spaces`/
  `get_space` (`SpaceMemberRepo.getUserSpaces`/`SpaceService.getSpaceInfo`),
  `list_workspace_members` (`WorkspaceService.getWorkspaceUsers`, stripped to
  safe fields only), `get_current_user`. **v1 subset** — the EE settings UI
  (`apps/client/src/ee/ai/components/mcp-settings.tsx`) lists ~22 tools
  total; the rest (`duplicate_page`, `move_page`, comments, templates,
  `search_attachments`, etc.) are not built yet, add incrementally following
  the same thin-wrapper pattern.
- `mcp.controller.ts` — `@Controller()` (root, no `/api` prefix — already
  excluded in `main.ts`), `@All('mcp')`, guarded by the normal `JwtAuthGuard`.
  No `@ApiKeyScope` override means the guard's default applies: a **write**-
  scope API key is required for the whole endpoint (known simplification —
  the per-route read/write granularity doesn't map cleanly onto one endpoint
  dispatching many internal "tools"; fine for a single-user personal instance).
  Builds a new `createMcpHandler(() => mcpService.buildServer(user, workspace))`
  per request (stateless, matches the package's per-request "modern" serving
  model) and adapts it to Fastify via `toNodeHandler(handler)(req.raw, res.raw)`.
- `mcp.module.ts`, imports `PageModule`/`SpaceModule`/`SearchModule`/
  `CaslModule`/`WorkspaceModule` (for the services tools wrap), added to `EeModule`.

**Verify**: point an MCP client (Claude Desktop, etc.) at `http://<host>/mcp`
with a write-scope API key from section 1 — confirm it lists tools and can
round-trip `search_pages` → `create_page` → `get_page`. *(Not yet runtime-
verified — needs a real MCP client plus the Postgres/Redis boot test deferred
to the blr-docker deploy.)*

## Worth knowing for next time (found while building, not acted on)

- `pgvector` is already a server dependency, and `EnvironmentService.getAiVectorDriver()`
  defaults to `'pgvector'` with `TURBOPUFFER_API_KEY` as the cloud alternative —
  see the parked semantic-search item below.
- `@ai-sdk/openai`, `@ai-sdk/openai-compatible`, `@ai-sdk/google`, and
  `ai-sdk-ollama` (the Vercel AI SDK + an Ollama provider adapter) are already
  server dependencies, unused. Section 4's AI text actions used a hand-rolled
  `fetch`-based OpenAI-compatible client instead (simpler, provider-agnostic,
  already verified to compile) — but if AI chat (parked item 6) gets built,
  the Vercel AI SDK is almost certainly the better foundation (streaming, tool
  calling, multi-provider) rather than extending the raw-fetch approach.
- `@jmondi/oauth2-server` is already a dependency — confirms the real EE MCP
  "Authorized apps" flow is backed by this OAuth2 server library. If that flow
  ever needs building for real (instead of the API-key simplification used
  here), start there instead of a from-scratch OAuth implementation.
- `@docmost/pdf-inspector` (a private Docmost package, not `pdf-parse`) is
  already a dependency — likely what the real EE PDF import/export actually
  uses. Not inspected further since `pdf-parse` already covers the text-only
  v1 scope agreed for section 2, but worth checking if PDF import ever needs
  to go beyond plain text (layout, images, tables).

## Parked, not built

- **AI chat (#6)** — a full chatbot panel with session/message history. Needs new
  DB tables and a decision on whether chat history persists at all (DJ's framing:
  "one-time chat message history saving is not required" — leaning toward a
  stateless per-session chat, or routing through the MCP server instead so a
  general-purpose assistant reads/writes Docmost rather than Docmost having its
  own bespoke chat UI). Revisit scoping with DJ before starting.
- **Semantic/embedding AI search (#7)** — OSS search is Postgres full-text only;
  EE's real AI search calls out to a Typesense service that also doesn't exist in
  this checkout. Needs an embeddings pipeline (model choice, where embeddings get
  computed and stored) and reindexing strategy. Bigger lift than anything else on
  this list; not scoped yet. **Found while building other features**: `pgvector`
  is already a server dependency, and `EnvironmentService.getAiVectorDriver()`
  (`apps/server/src/integrations/environment/environment.service.ts:341-343`)
  already defaults to `'pgvector'` with a `TURBOPUFFER_API_KEY` alternative —
  i.e. upstream's real EE semantic search is pgvector-backed by default, which
  means this could skip standing up Typesense entirely and just use Postgres's
  pgvector extension directly. Worth starting from that angle when this gets
  picked up.

## Branch / deployment workflow

- Work happens on the `develope` branch (note the spelling — that's the actual
  upstream branch name, not a typo in our docs).
- DJ's usual deploy flow: build/test on DJDESKTOP → `git push` → on the Ubuntu
  docker host (`ssh blr-docker`), `git pull` into a dedicated source checkout
  under `/opt/blr-stack/docmost-src` → `docker build` there → bring the container
  up. Matches how DJ's other self-built apps on that box are deployed (see
  `/opt/blr-stack/Tenantapp` for the same pattern).
- Production's existing `docmost` container shares Postgres + Redis with the
  `paperless` app (not dedicated infra) — see the full compose block and the
  storage-volume-mount fix (anonymous Docker volume → real bind mount) in the
  project's plan file history if touching deployment config again.
- New image gets stood up **side-by-side** (different port) against a copy of
  the real data first, verified, then cut over — never swap the live container
  directly.

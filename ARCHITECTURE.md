# How Kontract works

Kontract is one Next.js server with one SQLite file and a folder of caches. This is the technical map: what runs, where data lives, what each outside service is for, and how to stand it up again from nothing. For using the app, see `README.md`; for the look, `DESIGN.md`; for the agent workflow, `CLAUDE.md` and `directives/`.

## In one picture

```mermaid
flowchart LR
  subgraph who[Who calls it]
    P[Primes in the browser]
    S[Subs opening /q and /l links]
    AI[Claude and other AI assistants]
    MG[Magpie's server]
  end
  subgraph k[One Node process on Railway]
    APP[Pages + /api routes<br/>session cookie]
    MCP[/api/mcp<br/>OAuth token/]
    V1[/api/v1<br/>service key/]
    LIB[src/lib: the logic]
    JOBS[Background jobs]
  end
  subgraph data[DATA_DIR on the volume]
    DB[(kontract.db)]
    C[cache.json]
    IDX[sam-opportunities.jsonl]
  end
  subgraph out[Outside]
    SAM[SAM.gov]
    SOC[City and state open-data portals]
    USA[USAspending.gov]
    PAID[Google Places or Apify, Firecrawl, Claude, Resend, Stripe]
  end
  DOCS[Docs service<br/>PdfCraft + WordCraft<br/>private network]
  P --> APP
  S --> APP
  AI --> MCP
  MG --> V1
  APP --> LIB
  MCP --> LIB
  V1 --> LIB
  JOBS --> LIB
  LIB --> DB
  LIB --> C
  LIB --> IDX
  LIB --> SAM
  LIB --> SOC
  LIB --> USA
  LIB --> PAID
  LIB --> DOCS
```

There are four doors into the same code:

| Door | Who | How they prove who they are | What they can touch |
|---|---|---|---|
| The app (`/`, `/api/*`) | Primes and subs | Better Auth session cookie | Public data, plus their own records |
| Token pages (`/q/:token`, `/l/:token`) | A sub with a link | The 32-character random token in the URL | One quote request or one lead |
| MCP (`/api/mcp`) | An AI assistant acting for a user | OAuth 2.1 bearer token (a JWT bound to the MCP URL) | Same as that user in the app |
| Engine API (`/api/v1/*`) | Another server (Magpie) | `Authorization: Bearer <service key>` plus `X-Workspace-Id` | Public data only, never anyone's records |

## Stack

- **Runtime:** Node 22.13 or newer (it uses the built-in `node:sqlite`), ES modules.
- **Framework:** Next.js 16 (App Router), React 19, TypeScript 5.9.
- **Styling:** Tailwind CSS 4 with the tokens in `src/app/globals.css`, light theme only, Geist font. See `DESIGN.md`.
- **Client state:** zustand (`src/components/state.ts`, `permits-state.ts`).
- **Accounts and OAuth:** Better Auth 1.7.7 with the `mcp`, `jwt`, `cimd` and `oauth-provider` plugins. These packages are pinned to exact versions on purpose (see Gotchas).
- **AI:** `@anthropic-ai/sdk`, structured output via zod.
- **MCP:** `@modelcontextprotocol/server`.
- **Documents:** `unpdf` (PDF text), `fflate` (unzipping Word, Excel and PowerPoint), `docx` (Word export), TipTap (the proposal editor).
- **Tests:** `node:test`, run straight on the TypeScript with `--experimental-strip-types`.

## Repository layout

```
src/app/                 Pages and HTTP routes (App Router)
  page.tsx               The whole app: one page that renders <App />
  q/[token], l/[token]   Public quote and lead pages for subs
  join/                  Sign-up from a prime's invite
  oauth/consent/         Where a user allows an AI assistant
  .well-known/           OAuth discovery for MCP clients
  api/                   The app's JSON routes (session required)
  api/mcp/               The MCP server
  api/v1/                The engine API for other servers
src/components/          The UI (App.tsx is the shell; tabs/ holds the bid tabs)
src/lib/                 All logic. Pure modules have a .test.ts next to them;
                         anything importing "server-only" talks to disk or the network.
src/instrumentation.ts   Runs once at server start: starts the background jobs
scripts/api-v1-types.ts  Generates src/lib/api-v1.ts (the engine API's types)
services/docs/           The docs service: Dockerfile and a small HTTP wrapper (server.mjs) around
                         PdfCraft and WordCraft, deployed as its own Railway service
directives/              SOPs an agent follows for each step of a bid
```

`CLAUDE.md` has a table of every `src/lib` module and what it does.

## The process

Kontract must run as **one long-lived server** (`next build && next start`), not serverless and not more than one copy:

- The SAM.gov index (~7,000 notices plus descriptions, about 300 to 400 MB) lives in memory.
- Caches of state and local bids, permit pages and downloaded bid documents live in memory.
- Rate limits for the MCP tools and the engine API are counted in memory.
- All of these sit on `globalThis`, so they survive Next's module reloads in development.

At startup, `src/instrumentation.ts` does this once:

1. **SAM.gov:** loads the saved index from disk, then checks SAM.gov hourly (`startSamDataSync`).
2. **Accounts:** runs Better Auth's table migrations (`ensureAuthReady`).
3. **Permits:** re-pulls every feed every 6 hours and records its health (`startPermitSync`).
4. **State and local bids:** re-pulls every feed every 3 hours (`startSledSync`).
5. **Digests:** every 30 minutes, emails the subs whose lead digest is due (`startDigestJob`).

## Where data lives

Everything the server writes goes in `DATA_DIR` (default `./.data`, `/data` on Railway):

| File | What | If it's lost |
|---|---|---|
| `kontract.db` | SQLite (WAL mode): accounts, sessions, OAuth clients and keys, every user's records, quote links, lead links, feed health, engine API usage | **Everything users made is gone.** Back this up. Never delete it. |
| `auth-secret` | The secret Better Auth signs sessions with, generated on first start when `BETTER_AUTH_SECRET` isn't set | Everyone is signed out, and AI assistants have to reconnect. Keep it with the database. |
| `sam-opportunities.jsonl` | The SAM.gov index: one metadata line, then one notice per line with its description | Rebuilt on the next download (a few minutes) |
| `cache.json` | Key/value cache with expiry times (written to a temp file, then renamed) | Rebuilt as people use the app; past lookups cost again |
| `bid-files/` | Filled forms and the latest proposal PDF per bid, for the submission package (folders and names are hashes) | Users fill the forms again |

### Tables in `kontract.db`

- **Better Auth's own tables:** `user`, `session`, `account`, `verification`, plus the OAuth tables (`oauthClient`, `oauthAccessToken`, `oauthRefreshToken`, `oauthConsent`, `jwks`, and others). Better Auth creates them at startup.
- **`app_record (user_id, kind, id, data, updated_at)`:** each user's records, one JSON document per row. Every query is scoped to one user. The kinds:
  - `deal`: a tracked bid with its stage, details, pricing, subs, scope and proposal;
  - `profile`: the company profile (UEI, CAGE, contact, capabilities) used in drafts;
  - `crm`: one contact on the sub bench;
  - `account`: prime or sub, the plan, Stripe ids, the trade and area for leads;
  - `prospect` and `prospect-run`: the AI customer finder's results and its last run.
- **`quote_request`:** one row per quote link.
  - The token is the key: 24 random bytes in base64url, the sub's only credential.
  - `snapshot` is what the sub sees.
  - `response` is what they sent back.
- **`lead_share`:** one row per permit passed to a sub as a lead. Same token scheme.
- **`feed_check`:** one row per health check of a public feed (rows returned, newest record, error, time taken).
- **`service_call`:** one row per engine API call (workspace, endpoint, cost in micro-dollars, status, time). It never holds request bodies.

### How long things are cached

| What | Where | How long |
|---|---|---|
| SAM.gov index | memory and `sam-opportunities.jsonl` | Until SAM.gov's file changes (checked hourly) |
| State and local bids | memory | 3 hours |
| Permits per feed and date window | memory | 1 hour |
| A notice's attachment list | `cache.json` | 1 hour |
| Facts read from a notice's documents (rules, and Claude's reading) | `cache.json` | 30 days per attachment set; an amendment changes the set and triggers a fresh read |
| Downloaded document text | memory | 30 minutes, at most 12 notices |
| Past awards (USAspending) | `cache.json` | 12 hours |
| Business search results | `cache.json` | 24 hours per search |
| A sub's website facts | `cache.json` | 30 days |
| Attachment links from the SAM.gov API (fallback) | `cache.json` | 7 days |

## Public data

### Federal notices: SAM.gov's daily file (`sam-bulk.ts`, `csv.ts`, `sam-normalize.ts`)

- **Source:** SAM.gov publishes every contract opportunity as one CSV each night (about 200 MB, no key, no rate limit). Kontract downloads `ContractOpportunitiesFullCSV.csv` from SAM.gov's file-extract service. `SAM_BULK_URL` overrides the address.
- **Hourly check:** a 1-byte range request reads the file's `Last-Modified`. The file is downloaded again only when that changed. After a failure it retries in 15 minutes, and a download times out after 10 minutes.
- **Parsing:** the CSV is streamed through a parser that copes with mixed text encodings. It fails loudly if a required column disappears.
- **What's kept:** active notices someone can still act on. Amendments are merged into one notice per solicitation (about 7,000).
- **Storage:** descriptions are kept apart from the notices so search results stay light. The index is saved as JSONL (temp file, then rename).
- **Before the first download:** the first search waits for the download. If it fails, search shows labelled sample notices and retries on its own.
- **Search:** filters, sort and paging run locally (`opportunity-search.ts`).
- **Fit score:** `fit-score.ts` scores each notice on whether it's a service, easy to understand, has time left, is set aside for small business, and is biddable.

### State and local bids (`sled-sources.ts`, `sled.ts`)

- **Source:** 5 open-data feeds (Socrata) from cities, counties and states, each column mapped by hand into the same `Opportunity` shape.
- **Refresh:** pulled every 3 hours, held in memory, and searched alongside the federal notices.
- **Health:** each pull is recorded in `feed_check`.

### Bid documents (`bid-documents.ts`, `doc-text.ts`, `bid-details.ts`, `bid-reading.ts`)

- **Finding the attachments:**
  - Federal: listed from SAM.gov's public resources endpoint, the one its website uses, with no key.
  - State and local: Firecrawl renders the bid's portal page, and its document links are read from there.
  - `SAM_API_KEY` is only a fallback for the federal list. It allows about 10 requests a day and expires every 90 days.
- **Downloading:** up to 45 MB per file, 3 at a time. Files are read on the server and never stored.
- **Reading the text (`doc-text.ts`):**
  - Word, Excel and PowerPoint are unzipped and their XML read, with per-entry and total size limits against zip bombs. Nothing in a file is run.
  - PDFs are read with `unpdf`, up to 600 pages, with a `[Page N]` line where each page starts.
  - HTML, TXT and CSV are read as text. Old `.doc`, `.xls` and `.ppt` files are skipped.
  - A PDF with almost no text layer is reported as a scan.
- **With the docs service** (`docs-client.ts`): a scanned PDF goes through OCR (PdfCraft, the first 40 pages, about 3 seconds a page), and old `.doc`, `.rtf` and `.odt` files are read by WordCraft. The rule cache is kept apart (`bid:docs:…`), so turning the service on re-reads bids that had scans.
- **Public links only** (`url-guard.ts`): downloads refuse localhost, private and link-local addresses and `*.internal` hosts, and every redirect is checked too. Links from a state or local portal page can't reach the docs service or anything else inside Railway.
- **The facts:** `bid-details.ts` is free rules that find the budget, bonds, site visit, dates, wage determinations, how quotes are judged, sizes, requirements, forms, the price form, a page limit on the proposal, and the limitations-on-subcontracting clause (FAR 52.219-14). Each fact keeps the sentence it came from and the document's name.
- **Claude's reading (`readBidWithClaude`):**
  - Claude gets an excerpted corpus (`buildCorpus`, about 200,000 characters).
  - It returns the scope item by item, the trades, questions for subs, and risks.
  - Every scope item must quote its document, and `verifyReading` drops any item whose quote isn't really there.
- **Reading order (`docRank`):** the notice, then amendments, the statement of work, the solicitation, price forms, Q&A, everything else, then specs. Wage determinations, sign-in sheets and maps are left out of what's sent to a model.
- **Re-reading:** a fingerprint of the attachment set decides when a cached read is stale.

### Past pricing (`usaspending.ts`, `pricing-stats.ts`)

- **Source:** USAspending.gov's `spending_by_award` search, which is free and needs no key.
- **The query:** `pricingQueryFor` builds it from a notice: keywords, NAICS, state and years back.
- **What comes back:** `pricing-stats.ts` turns the awards into a typical price per year and the past winners (`recipients`).

### Building permits (`permit-sources.ts`, `permit-normalize.ts`, `permit-trades.ts`, `permits.ts`, `permit-health.ts`)

- **The register (`permit-sources.ts`):** 21 Socrata feeds covering 19 markets (cities or counties) in 12 states. Each entry records its update cadence, what it leaves out and when it was last verified by hand.
- **Fetching:** SoQL queries, normalized into `Permit` records and grouped by address.
- **Tagging:** `permit-trades.ts` tags each permit with the trades it's a lead for, and how strongly (strong, likely, possible).
- **Contractors near a job:** `permitContractors` lists the contractors pulling permits near a job's location. This is free and real, and works as a second source of subs.
- **Health:** a feed that errors, returns nothing, or stops getting newer counts as failing (`permit-health.ts`). The Data sources screen and `/api/v1/health` show it.
- **Rate limits:** `SOCRATA_APP_TOKEN` (optional, free) raises Socrata's per-IP limits.

## Paid services

Every key is optional. Without one, that feature falls back as shown.

| Service | Env var | Used for | Without it | Cost (`src/lib/prices.ts`) |
|---|---|---|---|---|
| Google Places (New) Text Search | `GOOGLE_PLACES_API_KEY` | Finding local subs: name, phone, website, rating (`places.ts`) | Sample businesses, labelled | About $0.035 a search |
| Apify `compass/crawler-google-places` | `APIFY_API_TOKEN` | The same, if there's no Google key | Sample businesses | About $0.007 a run plus $0.004 a place |
| Firecrawl (v2 scrape) | `FIRECRAWL_API_KEY` | Reading a sub's website (home, plus the contact page when the home page has no email or phone) for emails, phones, licenses, services and area (`sub-website.ts`, `site-facts.ts`); rendering state and local bid pages | You open sites yourself | 1 credit a page, about $0.001 |
| Claude | `ANTHROPIC_API_KEY` (`ANTHROPIC_MODEL` overrides the model) | Plain-English breakdowns, Claude's scope reading, streamed drafts (scope of work, outreach, proposal), the AI customer finder | Rule-based breakdowns and reading; fill-in templates (`templates.ts`) | Priced from the tokens each response used |
| Resend | `RESEND_API_KEY`, `EMAIL_FROM` | Lead digest emails to subs | Leads stay in the app | Resend's plan |
| Stripe | `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID`, `STRIPE_WEBHOOK_SECRET` | Subs' paid daily-leads plan: Checkout, billing portal, webhook | The plan shows as coming soon | Stripe's fees |

### Claude (`claude.ts`, `prompts.ts`, `prospects.ts`)

- **Model:** the default is in `MODEL` in `src/lib/claude.ts`; `ANTHROPIC_MODEL` overrides it.
- **Refusals:** requests use the server-side fallback beta, so a request a safety classifier declines is re-run on Anthropic's recommended fallback model.
- **Structured output:** breakdowns and the scope reading use zod schemas.
- **Drafts:** stream as NDJSON: a `meta` event saying whether the text is Claude's or a template, then `text` events (or an `error`).
- **The AI customer finder:** two calls.
  1. Claude, with the `web_search` and `web_fetch` tools, reads the sub's website and finds companies with a recent reason to hire them, citing a page for each.
  2. A second call turns that research into structured prospects with a first email each.
- **What the finder never does:** send anything. `prospect-rules.ts` drops prospects without a source, and drops emails that weren't on a page it actually read.
- **Run limits:** limited per user. With no key it shows labelled sample output.

## Accounts and access (`auth.ts`, `http.ts`, `accounts.ts`)

- **Sign-in:** Better Auth with email and password (8 characters minimum) and no email verification. Sessions are cookies that last 30 days.
- **The secret:** `BETTER_AUTH_SECRET`, or the generated `DATA_DIR/auth-secret`.
- **The public URL:** `BETTER_AUTH_URL` must be the public `https://` address. Quote links, invites and the MCP server are built from it; the MCP server is off without it.
- **Sign-in rate limits:** Better Auth's own. Behind Railway's proxy, `TRUSTED_IP_HEADER=x-real-ip` makes them per visitor.
- **App routes:** every app route is wrapped in `withUser`. It calls `requireUser(req)` and passes the user's id down, and every store function takes that id.
- **Two kinds of account:**
  - A **prime** (the default) works bids.
  - A **sub** gets permit leads in their trade and area, answers quote links, and can run the AI finder.
  - A prime's invite link (`/join`) signs a sub up and puts them on that prime's bench.
- **What a user can change:** their account fields. Plan and billing fields change only through the Stripe webhook.

## Features, technically

- **Bids (deals):** the browser keeps the pipeline in zustand and saves each change, debounced, with `PUT /api/deals`. One deal is one `app_record` row of kind `deal`. The bid math (sub cost, markup, price, profit, margin) is in `bid-math.ts`.
- **Quote links (`quote.ts`, `quotes.ts`, `/q/:token`):**
  - The prime makes one link per sub per bid.
  - The sub sees `quoteSnapshot`: the scope and the line items, with contacts scrubbed. It **never** shows the prime's price, markup or margin. Keep it that way.
  - The sub's prices come back into `response`, and the app imports them into the bid's pricing.
- **Lead shares (`lead-share.ts`, `leads.ts`, `/l/:token`):**
  - A prime passes a permit to a sub. The sub's link shows the lead and how to reach the customer: call the contractor on the permit, mail the owner or "current resident", or knock.
  - The sub answers "I'm on it" or "Not for me".
- **Sub bench (`crm.ts`):** contacts move through the stages Found → Contacted → Quoted → Active sub (or Not a fit). The bench tracks touches, follow-ups, and the jobs each sub quoted or won.
- **Proposal (`DocEditor.tsx`, `proposal-doc.ts`, `placeholders.ts`):**
  - The editor is TipTap. A draft streams in as Markdown.
  - The Word export is built from the editor's ProseMirror JSON. With the docs service, the server builds the same Word file, WordCraft converts it to PDF, and PdfCraft adds a running header and "Page X of Y" (`proposal-pdf.ts`). Without it, PDF prints the page.
  - Blanks are written `[like this]` and listed before submitting, and nothing invents licenses, past performance or numbers.
- **Agency forms (`form-fill.ts`, `forms.ts`, `/api/forms/*`):**
  - The server lists the notice's documents again itself (a link from the browser is never fetched), downloads the form, and asks the docs service for its fields and the positions of known labels (`surveySteps`).
  - `planFill` decides what goes where. A fillable form gets its fields filled by name, only the offeror's. A flat one gets text beside its printed block labels (SF-1449: 17a, code, facility code, phone, 30b, 30c; SF-30: 8, code, facility code, 15A, 15C), and beside prompts an agency typed in ("COMPANY NAME:"). Email and phone prompts count only next to a company or contact prompt, because on an SF-30 they're the contracting office's.
  - It never signs and never places prices. The result lists what was placed and what's left, with pictures of the changed pages. The filled PDF is kept in `DATA_DIR/bid-files/<hash>/<hash>/` (`deal-files.ts`).
  - A form the agency signed digitally is refused, because changing it would break the signature.
- **Submission package (`/api/proposal/package`):** the proposal PDF, then each filled form, combined by PdfCraft with a bookmark per file, titled, as one download.
- **Sub documents:** the scope of work downloads as a PDF the same way. The quote page links the agency's own work statements (`agencyWorkStatements`): work statements only, public links only, never one the budget was found in.
- **Sub leads (`plans.ts`, `sub-leads.ts`, `digests.ts`, `digest-email.ts`, `email.ts`):**
  - The free plan gets the 10 best leads of the week, picked once a week. The daily plan gets every new lead.
  - Digests go out at `DIGEST_HOUR_UTC` (default 12, about 7am Central): daily on the paid plan, Mondays on free.
- **Stripe (`stripe.ts`, `stripe-signature.ts`, `/api/stripe/webhook`):**
  - Checkout uses a recurring monthly price (`STRIPE_PRICE_ID`; `DAILY_LEADS_PRICE_USD` is only the price shown), and the billing portal manages it.
  - The webhook checks Stripe's signature (an HMAC of `timestamp.body`, with replay tolerance).
  - It listens for `checkout.session.completed` and `customer.subscription.updated` and `.deleted` to switch the plan.

## MCP server (`/api/mcp`)

Claude (and any MCP client) can work bids on a user's account.

- **Transport:** stateless Streamable HTTP via `createMcpHandler(..., { legacy: "stateless" })`, serving MCP protocol versions 2026-07-28 and 2025-11-25.
- **Sign-in:** Better Auth is the OAuth 2.1 server (`mcp`, `jwt` and `cimd` plugins in `auth.ts`).
  - Clients register themselves (DCR at `/api/auth/oauth2/register`) or present their published identity (CIMD).
  - A client whose redirects are all on localhost (Claude Code, for one) is labelled a native app (`oauth-registration.ts`), because DCR refuses plain-http web clients.
  - The user signs in on the normal screen and approves on `/oauth/consent`.
  - Tokens are JWTs bound to the MCP URL. `requireMcpAuth` checks them and hands the tools the user's id.
- **Discovery:** `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server` and `/.well-known/openid-configuration`. An unauthenticated call gets a 401 that points at the protected-resource metadata.
- **Tools (`mcp-tools.ts`):** 18 tools, compact output from `mcp-format.ts`. Each has a title and read-only or destructive hints, which Claude's connectors require.
  - Reads: `search_opportunities`, `get_opportunity`, `read_bid_documents`, `get_past_pricing`, `find_local_businesses`, `find_permit_contractors`, `search_permits`, `list_my_bids`, `whats_due`, `list_bench`, `get_document`.
  - Changes: `track_bid`, `set_bid_stage`, `add_to_shortlist`, `add_to_bench`, `log_bench_activity`, `create_quote_link`, `save_document`. `save_document` refuses to overwrite unless `replace_existing` is set.
  - Nothing sends a message. Quote links come back for the user to share.
- **Limits per user:** bid documents and past pricing 30 an hour each; business search 20 a day.
- **Connecting:** the Settings screen shows the MCP URL and how to connect.

## Engine API (`/api/v1`): Kontract as Magpie's engine

Magpie keeps each customer's own data (bids, subs, proposals) and calls Kontract for the public data. Kontract stores nothing of theirs here; it only meters the calls.

- **Auth (`service-auth.ts`):**
  - `KONTRACT_SERVICE_KEYS` is a comma-separated list, each key at least 32 characters. Several keys let one be rotated in while the old one still works.
  - The bearer key is hashed with sha256 and compared in constant time against every key, with no early exit.
  - `X-Workspace-Id` (`[a-z0-9-]{1,64}`, e.g. `magpie-acme`) names the customer.
  - Anything wrong is one generic `401 {"error":"Unauthorized."}`.
  - These routes never read a session cookie or touch `app_record`. A test (`api-v1-routes.test.ts`) fails if a route isn't wrapped in `withService` (health excepted) or uses sessions.
- **Limits:** 60 calls a minute per workspace, and 10 Claude calls a minute. Over either, `429` with `Retry-After`.
- **Metering (`cost-meter.ts`, `prices.ts`):** each request runs inside an `AsyncLocalStorage` tally.
  - Paid calls anywhere below it report what they cost: Claude from the real token usage, Places or Apify per search, Firecrawl per credit.
  - The total goes out as `X-Kontract-Cost-Micro`, in millionths of a dollar (`0` when free or cached). A draft stream reports its cost in its final `done` event instead.
  - Each call writes one `service_call` row.
- **Endpoints** (full table in `README.md`): `health` (no key), `opportunities`, `opportunities/:id`, plus these per-notice routes:
  - `:id/details` reads the documents.
  - `:id/breakdown` explains the notice in plain English.
  - `:id/text` serves the documents as one text, paged up to 80,000 characters, with where each document starts. It's free, for Magpie's own model to read.
  - `:id/quotes` checks that quotes are really in the documents, and gives the document and page each is on. It's also free.
- **More endpoints:** `pricing`, `subcontractors`, `websites/read`, `permits`, `permits/contractors`, `sources`, `drafts` (NDJSON) and `usage`.
- **Closed notices:**
  - `details`, `breakdown`, `text` and `quotes` look the notice up by id first.
  - The caller's saved copy is used only when the id has closed, and only for federal notices. SAM.gov lists their documents from the id, so nothing in the copy decides what gets fetched.
- **The contract file:** `src/lib/api-v1.ts` holds every response type in one self-contained file a client can copy.
  - `npm run api-v1-types` generates it from the real declarations, and `npm test` fails when it's stale.
  - Changes are additive only. Removing or renaming a field means `/api/v2`.

## The frontend

- **The shell:** one page (`src/app/page.tsx` renders `App.tsx`) with a left rail (`LeftRail.tsx`) that differs by account:
  - A prime sees This week, Find opportunities, Deadlines, My bids, Permit leads, Sub bench and Settings. Data sources opens from Permit leads.
  - A sub sees My leads, Quote requests, Find customers and Settings.
- **Bid tabs:** each bid has Overview (which includes the bid documents, `BidDocs.tsx`), Past pricing, Subcontractors and Proposal (`components/tabs/`). The right panel holds the price and next steps.
- **Data:** state lives in zustand. Reads go to `/api/*`, and writes are debounced saves. Server data is the truth; nothing important lives only in the browser.
- **The look:** `DESIGN.md` and `.impeccable/design.json` record the design system (off-white page, white cards, one green accent, Geist, light only). `PRODUCT.md` records who the app is for.

## Configuration

| Variable | Needed | What |
|---|---|---|
| `DATA_DIR` | In production | Where everything is written. `/data` on Railway (the volume). |
| `BETTER_AUTH_URL` | In production | The public `https://` URL. Quote links, invites and MCP use it. |
| `BETTER_AUTH_SECRET` | Optional | Signs sessions. Without it a secret is generated once into `DATA_DIR`. |
| `TRUSTED_IP_HEADER` | Behind a proxy | `x-real-ip` on Railway, so sign-in limits are per visitor. |
| `PORT` | Set by the host | The port `next start` listens on (Railway routes the domain to 8080). |
| `NODE_OPTIONS` | Recommended | Gives Node enough memory for the SAM.gov index. |
| `DOCS_SERVICE_URL`, `DOCS_SERVICE_KEY` | For forms and PDFs | Where the docs service is (`http://<service>.railway.internal:8080` on Railway) and the key both share (`openssl rand -hex 32`). Without them, forms are listed only, PDFs print, and scans and old Word files are skipped. |
| `KONTRACT_SERVICE_KEYS` | For the engine API | Comma-separated service keys (`openssl rand -hex 32`). Without one, every `/api/v1` route but health answers 401. |
| `SAM_API_KEY` | Optional | Fallback for listing a notice's attachments. |
| `SAM_BULK_URL` | Optional | Overrides the address of SAM.gov's daily file. |
| `SOCRATA_APP_TOKEN` | Optional | Higher rate limits on the permit and bid feeds. |
| `GOOGLE_PLACES_API_KEY` or `APIFY_API_TOKEN` | For real sub search | Business search. |
| `FIRECRAWL_API_KEY` | For website reading | Sub websites, and state and local bid pages. |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | For AI features | Claude, and which model. |
| `RESEND_API_KEY`, `EMAIL_FROM`, `DIGEST_HOUR_UTC` | For digests | Lead emails to subs, and when they go out. |
| `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID`, `STRIPE_WEBHOOK_SECRET`, `DAILY_LEADS_PRICE_USD` | For the paid plan | Checkout, portal, webhook, and the price shown. |
| `PLACES_SEARCH_COST_MICRO`, `APIFY_RUN_COST_MICRO`, `APIFY_PLACE_COST_MICRO`, `FIRECRAWL_CREDIT_COST_MICRO` | Optional | What the engine API bills those lookups at, when your rates differ. |

`.env.example` lists them with notes. Locally they go in `.env.local`. In production they're Railway variables. Neither is ever committed.

## Running it locally

1. Install Node 22.13 or newer.
2. Install the dependencies, set up your keys, and start the dev server on port 3000:

```bash
npm install
```

```bash
cp .env.example .env.local
```

```bash
npm run dev
```

The first search waits for SAM.gov's file to download (a few minutes), then it's saved under `.data/`.

To run the checks:

```bash
npm test
```

```bash
npm run typecheck
```

```bash
npm run api-v1-types
```

`npm test` covers the pure modules only, because anything importing `server-only` can't load under plain Node. `npm run api-v1-types` regenerates the engine API contract after you change a type it uses.

To call the app's API from a terminal, sign up or sign in with a cookie jar, then pass the jar on each call:

```bash
curl -c jar.txt -H 'Content-Type: application/json' -H 'Origin: http://localhost:3000' \
  -d '{"email":"you@example.com","password":"a-long-password","name":"You"}' \
  http://localhost:3000/api/auth/sign-up/email
```

```bash
curl -b jar.txt 'http://localhost:3000/api/opportunities?q=janitorial&servicesOnly=1&limit=5'
```

## Rebuilding production from nothing (Railway)

What runs today:

- **Service:** one service named `kontract`, built from `TayoAki/Kontract`, branch `claude/intelligent-dirac-uasunl`.
- **Build:** Railway's Railpack builder; `next build`, then `next start`.
- **Instances:** 1 replica, in region sfo.
- **Domain:** `kontract-production.up.railway.app`, routed to port 8080.
- **Volume:** `kontract-data`, 50 GB, mounted at `/data`.
- **Variables:** `BETTER_AUTH_URL`, `DATA_DIR`, `FIRECRAWL_API_KEY`, `GOOGLE_PLACES_API_KEY`, `KONTRACT_SERVICE_KEYS`, `NODE_OPTIONS`, `PORT`, `RAILPACK_NODE_VERSION`, `SAM_API_KEY` and `TRUSTED_IP_HEADER`.
- **Docs service:** a second service, `kontract-docs` (healthcheck `/health`, restart on failure, rebuilt only when `services/docs/**` changes), from the same repo and branch with Root Directory `services/docs`, built from its Dockerfile. It has no public domain; Kontract reaches it on the private network. Its variable is `DOCS_SERVICE_KEY`, and Kontract has `DOCS_SERVICE_URL` and the same `DOCS_SERVICE_KEY`.
- **Not set yet:** `ANTHROPIC_API_KEY`, Resend and Stripe. Those features run on their fallbacks.

To stand it up again:

1. **Create the service.** Make a Railway project and add a service from the GitHub repo and branch. Keep it at **one replica**; see "The process".
2. **Add a volume** mounted at `/data`. Then set `DATA_DIR=/data`. Without the volume, every deploy wipes accounts and bids.
3. **Give it memory.** At least 1 GB. Set `NODE_OPTIONS` so Node can use it, and `RAILPACK_NODE_VERSION` to Node 22.13 or newer.
4. **Make a public domain** and set `BETTER_AUTH_URL` to its `https://` address, with no trailing slash. Set `TRUSTED_IP_HEADER=x-real-ip`.
5. **Add the keys** you use from the Configuration table, plus `KONTRACT_SERVICE_KEYS` if Magpie calls it. The same key must also be set on the Magpie side.
6. **Add the docs service** (optional): a second service from the same repo with Root Directory `services/docs`. It builds from `services/docs/Dockerfile`: it compiles PdfCraft and WordCraft from pinned commits, which takes about 10 minutes on Railway the first time, and fetches the OCR models, checking their SHA-256. Give it no public domain. Set `DOCS_SERVICE_KEY` on it, then the same key and `DOCS_SERVICE_URL=http://<its name>.railway.internal:8080` on Kontract. Its `GET /health` reports the tool versions and whether OCR works. To move to newer PdfCraft or WordCraft releases, change `PDFCRAFT_REV` and `WORDCRAFT_REV` in the Dockerfile.
7. **Restore the data**, if you have a backup: put `kontract.db` and `auth-secret` into `/data` before the first start.
8. **Deploy.** A push to the branch may not deploy on its own; redeploy from the dashboard or reconnect the source. On first start it downloads SAM.gov's file and pulls every feed.
9. **Hook up outside services if used:**
   - Point a Stripe webhook at `https://<domain>/api/stripe/webhook` for the three events above.
   - Verify a sending domain in Resend for `EMAIL_FROM`.
   - Restrict the Google key to "Places API (New)" with a daily quota.
10. **Check it:**
   - `GET /api/v1/health` should say `ok` with a few thousand notices and the permit feeds.
   - `/api/v1/opportunities` without a key should return 401.
   - Settings in the app shows which services are on.
   - `/.well-known/oauth-protected-resource/api/mcp` should return the MCP metadata.
   - With the docs service, Settings shows "Forms and PDFs" as on.

**Back up** `/data/kontract.db` (with `-wal` and `-shm` if the server is running, or use SQLite's `.backup`) together with `/data/auth-secret`. Everything else in `/data` rebuilds itself.

## When something breaks

| Symptom | Look at |
|---|---|
| Search shows sample notices | SAM.gov's download failed; the notice says why. It retries on its own every 15 minutes. Check the deploy logs and that the server can reach `sam.gov`. |
| A city's permits stop or look stale | The Data sources screen, or `GET /api/v1/sources`. Feed health is in `feed_check`. Socrata datasets sometimes rename columns; fix the entry in `permit-sources.ts` and re-verify it by hand. |
| A scanned notice takes minutes to open | OCR runs on the docs service the first time a bid with a scan is read: about 2 minutes for 19 pages on Railway. The result is cached for 30 days. |
| Forms don't fill, PDF prints instead | The docs service: Settings shows "Forms and PDFs" off when `DOCS_SERVICE_URL` or `DOCS_SERVICE_KEY` is missing on Kontract. Its own deploy logs and `GET /health` (from inside the project) show whether the tools and OCR models loaded. A 503 "Busy" means more than 16 jobs were waiting. |
| Sub search shows sample businesses | No `GOOGLE_PLACES_API_KEY` or `APIFY_API_TOKEN` on the server (Settings shows "off"). |
| Bid documents won't list | SAM.gov's public resources endpoint is down or changed. `SAM_API_KEY` is the fallback (it expires every 90 days). |
| AI assistants can't connect | `BETTER_AUTH_URL` must be set and match the public URL exactly. Check `/.well-known/oauth-protected-resource/api/mcp`. |
| Magpie gets 401 | The key in `KONTRACT_SERVICE_KEYS` differs from Magpie's, the key is under 32 characters, or `X-Workspace-Id` is missing or invalid. |
| Memory restarts | The SAM.gov index needs 300 to 400 MB on top of Next. Raise the memory, and `NODE_OPTIONS` with it. |

## Gotchas

- **Docs service on Railway's private network.** The network is IPv6, so the service listens on `::`, falling back to IPv4 where there's no IPv6. Build it behind a proxy that re-signs TLS (some sandboxes do) by trusting that proxy's CA in a local copy of the Dockerfile only.
- **Pinned auth packages.** `@better-auth/mcp` pulls in a newer `@better-auth/core` than `better-auth` itself, which breaks `npm install`. That's why `@better-auth/core`, `better-call`, `@better-auth/utils` and `@better-fetch/fetch` are pinned in `package.json`. Upgrade the Better Auth packages together.
- **Harmless warnings at startup.** Better Auth logs `Field ... has a different type in the database. Expected string[] but got TEXT` for its OAuth tables on SQLite.
- **No secrets in pages or logs.** Keys stay in env vars. The engine API's usage rows never hold request bodies, and the quote page is built only from `quoteSnapshot`.
- **Sub-facing pages never show pricing.** Proposals never invent licenses, past performance or numbers; they use `[placeholders]`. The AI finder never sends anything. These are product rules, not just code; see `CLAUDE.md`.

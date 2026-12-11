# Kontract

Find government contracts you can win (federal from SAM.gov, plus state and local bids), see what the government paid for the same work before, line up a local subcontractor, get their quote through a link, put your price on top, and send the proposal. **Permit leads** shows who is pulling building permits near each job, and the **Sub bench** tracks every subcontractor you work with, what they quoted and what they won.

It has two kinds of account. A **prime** (the business bidding as the prime contractor) gets everything above. A **subcontractor** gets free permit leads for their trade (10 a week, or every lead daily on a paid plan), the quote requests primes send them, and an AI finder that reads their website and looks for customers who are buying now.

![Kontract workspace](docs/screenshot.png)

How it works under the hood (data, jobs, outside services, and how to rebuild production) is in [ARCHITECTURE.md](ARCHITECTURE.md).

It's built around the playbook for winning your first contract with no experience:

1. **Pick work you understand.** Services, not products. Few attachments. A small-business set-aside. At least a week to respond.
2. **Check past pricing.** Every federal award is public on USAspending.gov. Find the last contract for this work and price against it.
3. **Get a subcontractor's quote before you bid.** Send them a scope of work, then call. Pick the hungry ones who answer fast.
4. **Put your price on top.** The government usually picks the lowest price, so stay under past awards and still keep a margin.
5. **Submit, and keep submitting.** It's a numbers game. Monday find, Tuesday write scopes, Wednesday call subs, Thursday gather quotes, Friday look again.

## Quick start

```bash
npm install
```

```bash
cp .env.example .env.local
```

```bash
npm run dev
```

Needs Node 22.13 or newer (it uses the built-in `node:sqlite`). Open http://localhost:3000 and create an account (pick "I win jobs and hire subs" or "I'm a subcontractor"); each account's bids, profile and bench are private to it. Everything works without keys: real SAM.gov opportunities (from the daily file), real USAspending pricing, sample subcontractor listings and fill-in templates. The first start takes 10–30 seconds to download SAM.gov's file. Add keys to `.env.local` and restart to switch the rest to live data.

| Key | Unlocks | How to get it |
|---|---|---|
| — | Live opportunities and full descriptions: every active SAM.gov notice, from SAM.gov's free daily file | No key needed. The server downloads the file (~200 MB) at startup, keeps the ~7,000 notices that are still open, and re-checks hourly for a new one. |
| `SAM_API_KEY` (optional) | A fallback for listing a notice's attachments | Not needed: attachments are listed and downloaded from SAM.gov's public endpoints. Free at sam.gov → Profile → Public API Key (about 10 requests a day without a role; keys expire every 90 days). |
| `ANTHROPIC_API_KEY` | Claude's plain-English read of each notice, scopes of work, outreach emails/call scripts and proposals | platform.claude.com. Uses `claude-opus-5-5` by default (`ANTHROPIC_MODEL` to change). |
| `GOOGLE_PLACES_API_KEY` *or* `APIFY_API_TOKEN` | Real local businesses (rating, reviews, phone, website) when you search for subcontractors | Google Places API (New), or Apify's `compass/crawler-google-places` actor (the same one the Agentic Workflows Google Maps pipeline uses). |
| — | Past award pricing and past winners from USAspending.gov | No key needed. |
| — | Building permits from 21 city and county open-data feeds (19 cities and counties, 12 states), and open bids from 5 state and local procurement feeds | No key needed. `SOCRATA_APP_TOKEN` (optional, free at any Socrata portal → Developer settings) raises the rate limits. |
| `BETTER_AUTH_SECRET` | Signs session cookies | Optional locally (one is generated into the data folder). Set it in production: `openssl rand -base64 32`. Set `BETTER_AUTH_URL` to the public URL too. |
| `FIRECRAWL_API_KEY` | **Read their website** on a sub's card or bench record (email, phone, license numbers, services, area), and reading state and local bid pages and their public documents | firecrawl.dev. 1 credit a page: up to 2 per website (home + contact page, cached a month) and 1 per state/local bid page (cached 6 hours). The free plan has 1,000 credits a month. |
| `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID`, `STRIPE_WEBHOOK_SECRET` | The paid daily-leads plan for subcontractors (Checkout and the billing portal) | A Stripe account, a recurring Price for the plan, and a webhook to `https://<your-domain>/api/stripe/webhook` for `checkout.session.completed` and `customer.subscription.updated`/`deleted`. Without them the plan shows as "coming soon". `DAILY_LEADS_PRICE_USD` sets the price shown (default 99). |
| `DOCS_SERVICE_URL`, `DOCS_SERVICE_KEY` | **Forms and PDFs**: agency forms filled from your profile, real proposal PDFs with page numbers, one-PDF submission packages, and reading scanned PDFs and old Word, RTF and OpenDocument attachments | Run the docs service in `services/docs` (Docker; it builds PdfCraft and WordCraft from source) and point Kontract at it. Both share the key: `openssl rand -hex 32`. Without it, forms are listed for you to fill and PDFs come from printing the page. |
| `RESEND_API_KEY`, `EMAIL_FROM` | Lead digest emails to subcontractors (weekly on free, daily on paid) | resend.com, with a verified sending domain. `DIGEST_HOUR_UTC` sets the send hour (default 12, about 7am Central). Without them, leads are only in the app. |

## What's on screen

The layout follows the wireframe:

| Area | What it does |
|---|---|
| **Left rail** (bottom tabs on a phone) | Labeled icons. This week (weekly rhythm + pipeline, and a "Start here" checklist for new accounts: company details, first bid, first quote, first proposal), Find opportunities, Deadlines, My bids, Permit leads (with a link to Data sources), Sub bench, Settings, and your account. A subcontractor account has My leads, Quote requests, Find customers and Settings. |
| **Sidebar** | Search every open SAM.gov notice and state/local bid (keyword across titles and descriptions, federal or state & local, state, NAICS, set-aside, posted date, time to respond, services only, open bids only), sorted by fit, deadline or newest, 100 at a time. Or switch to My bids filtered by stage. Each item shows days left and a fit score; state and local bids carry a badge. |
| **Tabs** | **Overview**: what the bid documents say (below), what they're asking for in plain English, where, who can bid, requirements, red flags, questions for subs, the notice, and the contracting officer. **Past pricing**: similar past awards, the typical price per year, and the bid builder (sub cost → your price, per unit, per year, over the contract). **Subcontractors**: scope of work to send, local business search, companies that already won this work, **businesses pulling that trade's permits near the job**, subs from your bench who do this work in the state, and a shortlist with quotes, a six-point "hunger check", an email/call script and a **quote link** per company. **Proposal**: a pre-submit checklist (including blanks left and forms to fill in), the proposal in a document editor (headings, lists, tables; [placeholders] highlighted), **Word** download, print to PDF, copy or .md download, and submitted/won/lost. |
| **Right sidebar** | Fit score with the reasons, your bid (sub cost, price, profit, margin), your price against past awards, and next steps. |
| **Bottom bar** (desktop) | How many federal notices are loaded, which features are off on this site (links to Settings → What's connected), today's focus, and bids due this week. |

Anything you price, shortlist or draft is saved to **My bids** automatically. Press **Track bid** to save one without changing it; removing a bid can be undone from the notice that pops up.

### From the bid documents

When you open a SAM.gov notice, Kontract lists its attachments from SAM.gov (no key needed), downloads them, and reads Word, Excel, PowerPoint and PDF files on the server (nothing is stored but the facts). Rules pull out, each with the sentence and document it came from:

- **Their budget**: the magnitude range construction bids must disclose (e.g. "between $1,000,000 and $2,000,000"), a stated estimate, or a not-to-exceed ceiling. On a form that lists every range, only a checked box counts.
- **Bonds** (bid, performance, payment, and the bid guarantee %), the **site visit** (date, required or not, already passed), **when questions are due**, **how long the work runs**, **wage determinations**, **how they pick** (lowest price, best value, comparative analysis), **sizes** (sq ft, linear ft, acres), and **what the job requires** (asbestos, infection control, OSHA 10/30, background checks, licenses, warranties, working hours). Contract fine print and long checklists are skipped.
- **Forms to fill in** and the rows of the **price form**.

For **state and local bids**, with `FIRECRAWL_API_KEY` set, Kontract reads the bid's page on the portal (rendered, since most portals are JavaScript apps) and any public documents it links: Delaware's bid pages link their PDFs, so a Delaware bid gets the same facts. Most other portals (LA RAMP, NYC PASSPort) keep documents behind a free vendor login; then the page text is read and the card links to the portal.

That's free and takes a few seconds (the 11 attachments on a VA roof job, including a 406-page spec book, read in about 5 seconds). The bid snapshot shows your price against their range, and the fit score marks a $1M+ job, required bonds, a missed site visit and the **limit on subcontracting** (FAR 52.219-14: on a set-aside, a sub that isn't a small business too can get at most half of what you're paid for services). A **page limit** on the proposal is read too, and checked against your PDF.

With the docs service, **scanned PDFs are read by OCR** (the first 40 pages; a 19-page scanned Air Force solicitation reads in about a minute) and **old Word (`.doc`), RTF and OpenDocument files** are read like the others. Without it, scans are marked and those files skipped.

With `ANTHROPIC_API_KEY`, **Read the scope with Claude** (about $0.20 a bid, on request) lists the scope item by item with quantities, the trades needed, questions for your sub and risks. Every item must quote the words it came from, and items whose quote isn't in the documents are dropped. **Use as pricing lines** turns the scope into your price lines. The scope sent to subs (and the quote page) includes sizes, scope items, requirements and wage rates, never the budget.

### Forms, PDFs and the submission package

With the docs service, the Proposal tab lists the **forms to send back** found in the bid documents. **Fill from your profile** fills a PDF form with your company name, address, UEI, CAGE code, phone, email, the signer's name and title and today's date, then shows each changed page and lists what it placed and what's left for you (signing it, entering prices). It never signs and never adds prices.

- **Fillable forms:** the form's own fields, matched by name, only the offeror's (never the contracting officer's).
- **Flat forms** (most SF-1449s posted on SAM.gov): text beside the printed block labels (17a, its code and facility code boxes, the phone, 30b, 30c on an SF-1449; 8, 15A and 15C on an SF-30), and beside prompts an agency typed into the form ("COMPANY NAME:", "UEI:").
- **Digitally signed forms:** a form the agency signed can't be changed without breaking the signature, so Kontract says so.

**PDF** makes a real PDF of the proposal (or the scope of work for subs) with a running header and "Page X of Y", and counts its pages for the page-limit check. **Package** gives one PDF: the proposal, then each filled form, with a bookmark for each. Without the docs service, PDF prints the page.

### Quote links

On the Subcontractors tab, **Get quote link** makes a private link for one sub (no account needed). They open it on their phone, see the scope of work, the line items and quantities, the due date and your contact details, and enter a price per line, a start date, whether they're insured, and notes. **None of your pricing, markup or margin is on that page**, and the government's emails and phone numbers are scrubbed from the scope. When the bid documents have been read, the page also links the agency's own statement of work (only work statements, never one the budget was found in). When they send it, the quote lands in the bid on its own (the app checks every minute and when you come back to the tab): the sub is marked quoted with their total and per-line prices, an unpriced bid is filled with their cost plus your default markup, and the quote is logged on their bench record. A revised quote replaces the old one. The card shows whether the link was opened. **Preview** opens the page exactly as the sub sees it, without counting as them opening it, and the card warns when your company name is blank or the scope still has [blanks] the sub would see.

### Permit leads

Every building permit is someone about to spend money on a property. For a prime, the businesses pulling a trade's permits are licensed, local and busy: the best subs to call. The same permits are leads for the trades that come after (fence, landscaping, pools, gutters, blinds…), which is what subcontractor accounts get.

| Area | What it does |
|---|---|
| **Sidebar** | Pick a state and a city or county (or all of them), how far back (today to 30 days), a trade, and how strong a signal (strong, likely, possible). Each trade shows how many leads it has. More filters: keyword, ZIP, minimum job value, residential only, and leads only. |
| **Counting** | Leads are **unique addresses**, not rows: a new house with a building, electrical and plumbing permit is one lead with three related permits, tagged with the strongest reason for each trade. Cities with more than one feed (San Francisco's two permit systems, New York's DOB and electrical permits) are merged into one market. |
| **Permit** | Address, type, job value, contractor (with license number and insurance date where the city publishes them) and owner, related permits at the same address, a link to the city's record, and **who this is a lead for**: each trade with the reason (a new pool needs a safety fence; a new roof is the time for gutters). |
| **Names a contractor** | A filter for addresses where a permit names the contractor (someone to call, and a business to recruit), with the count. |
| **Recruit** | Businesses already pulling that trade's permits in the city, plus a Google Maps search for that trade nearby. **Add to bench**, or send an **invite**: a message that leads with this permit, offers free weekly leads for their trade, and links to a sign-up page pre-filled with their trade and city. When they sign up, they land on your bench. |
| **Pass it to a sub as a lead** | Pick a sub from your bench (or type a name and email) and add a note. They get a private link to a lead page: the address and map, why it's work for their trade, the permit's facts, and how to reach the customer. They answer "I'm on it" or "Not for me", and you see it on the permit. If they have an account with that email, the lead also shows under "Sent to you". |
| **Right panel** | Leads by trade (click to filter), your bench in that state, and each feed's health. |

**When a permit has no phone or email** (most don't), every lead comes with a reach plan built from what the permit does have: call the contractor running the job (or look up their number), mail the owner or "Current resident" at the address (a printable letter is built for you), knock or leave a door hanger on residential jobs, and check the city's record, which sometimes lists the applicant's phone when the data feed doesn't.

### Sub bench

Every subcontractor you work with, from permits, the Subcontractors tab, an invite or by hand. Stages are **Found → Contacted → Quoted → Active sub** (or Not a fit). Log calls, emails, texts and meetings, set the next follow-up, and keep their trade, license, insurance, contact details and notes. Each record lists **the jobs they've quoted or won** (from your bids, with their quote and the bid's outcome). The right panel shows the bench by stage and trade, quote rate, and who to follow up with today. Logging a touch moves Found to Contacted; a quote moves them to Quoted.

### Subcontractor accounts

A sub picks their trade and area at sign-up (or arrives from an invite with both filled in).

| Area | What it does |
|---|---|
| **Leads** | Tap a lead for the full detail and how to reach them (call, letter, map, city record). A filter shows only leads that name a contractor; leads a prime sent them are at the top. Permits that mean work for their trade in their area. **Free: the 10 best each week** (scored by signal strength, job value and how recent; the picks stay fixed for the week). **Daily plan: every lead, every day.** Either can be limited to their ZIP codes. |
| **Quote requests** | Every quote link a prime has sent to their email, with its status. |
| **Find customers** | The AI finder (below). |
| **Settings** | Trade, area, ZIPs, website, plan and billing, and the email digest. |

How fresh the leads are: most city feeds publish daily (San Francisco's PermitSF several times a day; College Station, Collin County and Illinois CDB weekly). Kontract re-pulls every feed **every 6 hours** and caches each pull for an hour, which catches each day's posting within a few hours without hammering the portals. Free picks refresh **every Monday**; daily-plan digests go out **every morning** (12:00 UTC by default).

### Find customers (AI)

A sub enters their website and picks which signals to look for. Claude (with web search and web fetch) reads the site, writes a business and customer profile, then searches for companies showing buying signals: **funded startups** (recently raised, with the funding date and amount, founders, and why they fit), **hiring companies** (open roles that mean new space or work), **LinkedIn signals**, **X signals**, **community** posts asking for the service, and **local news** (new locations, construction, relocations, openings). Each prospect has its location, the source link it came from, the people named on a page, and a drafted first email.

Guard rails: every prospect needs a source link; **emails are kept only if they appear on a page Claude actually read** (never guessed); LinkedIn links are kept only if they're real profile URLs; nothing is sent automatically (the sub copies the email or opens it in their mail app and marks the prospect contacted). Each run spends Claude credits, so it's limited to once a week on free and once a day on the daily plan. Without `ANTHROPIC_API_KEY` it shows labeled sample prospects.

### Data sources

A register of every feed: city and county permit feeds grouped by state, and the state and local bid feeds. Each shows its dataset link, how often it publishes, its known gaps (no contractor names, dates as text, weekly batches…), when it was last verified, and its **health** from the last pulls: OK, stale (no new rows when the feed should have them), empty, failing (with the error) or unknown. **Check all now** re-pulls every feed.

### Use it from Claude (MCP)

Kontract is also an MCP server, so Claude (on the web, desktop or in Claude Code) can work bids on your account. **Settings → Use Kontract from Claude** shows the URL (`https://<your-domain>/api/mcp`) and the steps: in Claude, Customize → Connectors → Add custom connector and paste it; in Claude Code, `claude mcp add --transport http kontract <url>` then `/mcp`. Claude sends you to Kontract to sign in and shows what it's asking for on an Allow / Deny page.

Its 18 tools use the same code as the screens:

- **Reads** (no approval prompt): `search_opportunities`, `get_opportunity`, `read_bid_documents`, `get_past_pricing`, `find_local_businesses`, `find_permit_contractors`, `search_permits`, `list_my_bids`, `whats_due`, `list_bench`, `get_document` (a saved scope, proposal or outreach script, or a fill-in draft).
- **Changes** (Claude asks first): `track_bid`, `set_bid_stage`, `add_to_shortlist`, `add_to_bench`, `log_bench_activity`, `create_quote_link`, `save_document` (overwriting needs `replace_existing`).

Nothing it does sends an email or text: quote links come back for you to share. Claude writes scopes and proposals itself from the data, so drafting through it spends none of this site's Claude credit. Bid-document reads and past-pricing lookups are limited to 30 an hour per user, and business searches to 20 a day.

How it works: Better Auth is the OAuth 2.1 server (`@better-auth/mcp`). Claude either presents its published client identity (CIMD) or registers itself (DCR); a client that only redirects to `localhost` is registered as a native app. Tokens are JWTs bound to the `/api/mcp` URL. The server (`@modelcontextprotocol/server`) is stateless and answers both the 2026-07-28 and 2025-11-25 protocols. It's on only when `BETTER_AUTH_URL` is set.

### Engine API (`/api/v1`)

For another server (Magpie) that keeps its own customers' bids and calls Kontract for the public data: notices, bid documents, past awards, business search, website reading, permits. It never reads a session cookie or anyone's records here. Every call needs `Authorization: Bearer <key>` (a key from `KONTRACT_SERVICE_KEYS`) and `X-Workspace-Id: <a-z0-9->`, the customer it's for; anything wrong is one generic `401`. Each workspace gets 60 calls a minute and 10 Claude calls a minute (`429` with `Retry-After`).

| Method and path | Returns |
|---|---|
| `GET /api/v1/health` (no key) | `{ok, samAsOf, notices, sledBids, permitFeeds: {ok, failing}}` |
| `GET /api/v1/opportunities` | The query params of `/api/opportunities` (`limit` up to 100); results without descriptions |
| `GET /api/v1/opportunities/:id` | `{opportunity}` with its description, or 404 |
| `POST /api/v1/opportunities/:id/details` `{claude?, opportunity?}` | `{details}`: what the bid documents say, quotes trimmed to 300 characters, under 200 KB |
| `POST /api/v1/opportunities/:id/breakdown` `{opportunity?}` | `{breakdown, source: "claude" \| "rules"}` |
| `POST /api/v1/opportunities/:id/text` `{offset?, limit?, opportunity?}` | The documents as one text for your own model, a page at a time (default 40,000 characters, at most 80,000; `nextOffset` is `null` on the last page), with where each document starts. Free |
| `POST /api/v1/opportunities/:id/quotes` `{quotes: [{quote, doc?}], opportunity?}` | `{results: [{quote, found, doc, page}]}`: whether each quote (up to 100, 1,000 characters each) is really in the documents, and where. Free |
| `POST /api/v1/pricing` `{query, context?}` | Past awards, typical price and `recipients` (who won them) |
| `POST /api/v1/subcontractors` `{query, location}` | Local businesses |
| `POST /api/v1/websites/read` `{url}` | `{facts}` from a business's website |
| `GET /api/v1/permits` | The query params of `/api/permits` |
| `GET /api/v1/permits/contractors?state=&city=&work=` | `PermitContractor[]` |
| `GET /api/v1/sources` | Permit and bid feeds with health, states, markets, trades |
| `POST /api/v1/drafts` `{kind, deal, profile, subId?}` | NDJSON: the `/api/ai/draft` events, then `{type: "done", costMicro}` |
| `GET /api/v1/usage?workspace=&month=YYYY-MM` | `{calls, costMicro, byEndpoint}` |

`text` is the notice, then each readable document as `<document name="...">`, in reading order (amendments and the statement of work first), with a `[Page N]` line where each PDF page starts. Long documents are excerpted like the text sent to Claude (the opening, then the paragraphs about the work; `[…]` marks the cut), wage determinations, sign-in sheets and maps are left out, and the whole is capped at 400,000 characters. Pages are cut after a paragraph break and join back into the whole text. `documents` lists every attachment, scanned and failed ones too, with `startsAt` and a `note` when it isn't in the text. Paging through a bid downloads it once (it stays in memory for 30 minutes, shared with `details`). `quotes` matches the way Kontract checks Claude's quotes (spacing, case and punctuation ignored, at least 8 characters), in the named document first, then every other one, across the whole of each document, not just the excerpts.

`details`, `breakdown`, `text` and `quotes` look the notice up by id first and use the `opportunity` sent only when the id has closed, so a tracked bid stays readable (federal notices only: their documents are listed by SAM.gov from the id, so nothing in the copy decides what gets fetched). Paid calls (Claude, priced from the tokens used; Places or Apify; Firecrawl pages) set `X-Kontract-Cost-Micro` in millionths of a dollar, and free or cached ones set `0`; a draft reports its cost in the last event. Every call is a row in the `service_call` table (workspace, endpoint, cost, status, time), never the request body.

The response types are in `src/lib/api-v1.ts`, one self-contained file a client copies. It's generated from the source by `npm run api-v1-types`, and `npm test` fails when it's stale. Changes are additive only; removing or renaming a field means `/api/v2`.

## How it's built

Next.js (App Router) + TypeScript + Tailwind. One app serves the UI and a small JSON API.

```
directives/          SOPs for each step (the "what to do" layer, like the Agentic Workflows setup)
src/lib/             Deterministic tools: SAM.gov daily file + search, state/local bid feeds,
                     USAspending, places search, Claude, bid math, fit score, rule-based breakdowns,
                     templates, permit feeds + register + health + trade tagging, quote links,
                     sub bench, sub leads + plans + digests, Stripe, the AI customer finder,
                     accounts (Better Auth) and the SQLite store
src/app/api/         HTTP endpoints over src/lib (see below)
src/components/      The UI
.data/               Accounts, pipelines and caches (git-ignored)
```

| Endpoint | Purpose |
|---|---|
| `GET /api/opportunities?q=&state=&level=federal\|sled&naics=&setAside=&postedWithinDays=&minDaysToRespond=&servicesOnly=1&biddableOnly=1&sort=fit\|deadline\|newest&limit=&offset=` | Search SAM.gov notices and state/local bids |
| `POST /api/opportunities/description` `{id}` | A notice's full description |
| `POST /api/opportunities/attachments` `{id, postedDate}` | A notice's attachment links (needs `SAM_API_KEY`) |
| `POST /api/opportunities/refresh` | Check SAM.gov for a newer daily file now |
| `POST /api/pricing` `{query:{keywords,naics?,state?,yearsBack?,servicesOnly?},context?}` | Past awards + stats |
| `POST /api/subcontractors` `{query,location}` | Local businesses |
| `POST /api/ai/breakdown` `{opportunity}` | Plain-English breakdown (Claude, or rules) |
| `POST /api/ai/draft` `{kind:"sow"\|"outreach"\|"proposal",deal,subId?}` | Streams a draft as NDJSON |
| `GET/PUT /api/deals`, `DELETE /api/deals/:id` | Your pipeline |
| `GET/PUT /api/profile` | Company profile (UEI, CAGE, contact) used in drafts |
| `GET /api/status` | Which integrations are configured |
| `GET /api/permits?state=TX&market=&days=7&trade=&minStrength=strong\|likely\|possible&minValue=&residentialOnly=1&leadsOnly=1&zip=&q=` | Recent permits grouped by address, counts by trade, unique addresses vs rows, busiest contractors, and per-trade contractors |
| `GET /api/permits/contractors?state=TX&city=Austin&work=hvac,plumbing` | Businesses pulling permits for this work near a job (widens to the state when the city has none) |
| `GET /api/permits/sources` | States, markets, permit and bid feeds with health, trades and kinds of work |
| `POST /api/permits/check` | Re-pull every feed now and return fresh health |
| `POST /api/opportunities/details` `{opportunity, claude?}` | Read a notice's attachments: budget, bonds, dates, requirements, forms (and Claude's scope reading with `claude: true`) |
| `POST /api/forms/fill` `{dealId, docId, date}` | Fill one of a tracked bid's PDF forms from the company profile (docs service): what was placed, what's left, previews |
| `GET /api/forms/file?deal=&doc=&name=` | Download a filled form |
| `POST /api/proposal/pdf` `{dealId, kind: "proposal"\|"sow", doc}` | The editor's document as a PDF with page numbers (docs service); the page count in `X-Page-Count` |
| `POST /api/proposal/package` `{dealId, doc, formIds}` | One PDF: the proposal, then the filled forms |
| `POST /api/subs/website` `{url}` | Read a business's website (Firecrawl): emails, phones, licenses, services, area |
| `GET/PUT /api/crm`, `DELETE /api/crm/:id` | Your sub bench |
| `GET/POST /api/leads/share` `{permit, trade, contactId? \| toName, toEmail?, note?}` | Leads you've passed to subs, and pass one |
| `GET/POST /api/l/:token` `{answer: "taken"\|"passed"}` | The public lead page's data and the sub's answer (no session; the token is the key) |
| `GET /api/sub/shared` | Leads primes passed to a sub's email |
| `GET/POST /api/quotes` `{deal, subId}`, `POST /api/quotes/:token/imported` | Your quote links: list, make one, mark a quote as pulled into the bid |
| `GET/POST /api/q/:token` | The public quote page's data and the sub's submission (no session; the token is the key). `?preview=1` reads it without marking it opened |
| `GET/PUT /api/account` | Role (prime or sub), trade, area, ZIPs, website, digest setting |
| `GET /api/sub/leads`, `GET /api/sub/quotes` | A sub's leads (weekly 10 or daily) and the quote requests sent to their email |
| `POST /api/sub/checkout`, `POST /api/sub/portal` | Stripe Checkout for the daily plan, and the billing portal |
| `POST /api/stripe/webhook` | Stripe events that switch a sub's plan (signature checked) |
| `GET/PUT /api/prospects`, `POST /api/prospects/run` `{website, kinds}` | AI finder results and status changes; a run streams NDJSON progress |
| `/api/auth/*` | Sign up, sign in, sign out (Better Auth: `POST /api/auth/sign-up/email`, `/sign-in/email`, `/sign-out`), and the OAuth server for AI assistants (`/api/auth/oauth2/*`, `/api/auth/jwks`) |
| `POST /api/mcp` | The MCP server (Streamable HTTP). Needs an OAuth access token issued for this URL; without one it answers 401 pointing at the metadata below |
| `GET /.well-known/oauth-protected-resource/api/mcp`, `/.well-known/oauth-authorization-server/api/auth` | OAuth discovery for MCP clients |

Every endpoint except `/api/auth/*`, `/api/mcp` and the public link pages needs a signed-in session cookie and only sees that account's data. From a terminal:

```bash
curl -s -c .tmp/jar -H 'Origin: http://localhost:3000' -H 'Content-Type: application/json' \
  -d '{"email":"you@example.com","password":"your-password"}' http://localhost:3000/api/auth/sign-in/email
```

```bash
curl -s -b .tmp/jar 'http://localhost:3000/api/permits?state=TX&days=7&trade=fence&leadsOnly=1'
```

```bash
npm test
```

```bash
npm run typecheck
```

## Deploying

Accounts, bids, profiles and CRM contacts live in one SQLite file, `.data/kontract.db`; the SAM.gov index is `.data/sam-opportunities.jsonl`. Run it somewhere with a persistent disk: a VPS, or Railway/Render with a volume mounted and `DATA_DIR` pointing at it. `npm run build && npm start` runs the production server (it listens on `PORT`). It holds the notice index in memory (about 300–400 MB), and needs to reach sam.gov, usaspending.gov and the cities' open-data portals.

On Railway: one service from this repo, a volume mounted at `/data`, and these variables: `DATA_DIR=/data`, `BETTER_AUTH_URL` (the public `https://…` URL; quote links, invites and the MCP server use it), `TRUSTED_IP_HEADER=x-real-ip` (so sign-in rate limits are per visitor), plus whichever API keys you use, and `KONTRACT_SERVICE_KEYS` for the engine API. For forms and PDFs, add a second service from this repo with Root Directory `services/docs` (it builds from its Dockerfile, takes about 20 minutes the first time, and needs no public domain), give both services the same `DOCS_SERVICE_KEY`, and set `DOCS_SERVICE_URL=http://<docs service>.railway.internal:8080` on Kontract. For the paid plan, point a Stripe webhook at `https://<your-domain>/api/stripe/webhook`. `BETTER_AUTH_SECRET` is optional there: without it a secret is generated once into the volume. Anyone with the URL can create an account, so share it with the people you want.

A bids file from before accounts existed (`.data/kontract.json`) is imported into the first account created, then renamed.

## Notes and limits

- Past award amounts are dollars obligated so far, so a contract still in progress shows less than its full value. "Typical per year" uses awards that ran about a year or more when there are enough of them.
- Opportunities come from SAM.gov's nightly file, so a notice posted today appears tomorrow. Amendments are merged into one notice (with an amendment count), and awarded or cancelled solicitations are dropped.
- Most notices don't list a place of performance. Then the work site's address is read from the notice text when it names one ("…Healthcare System, 200 Springs Road, Bedford, MA 01730…", skipping addresses for submitting quotes), and otherwise the contracting office's location is shown and labeled as such.
- With a keyword, notices that have it in the title come first. Construction and repair jobs (PSC Y/Z, NAICS 23) score a little lower than plain services: they need a licensed contractor as your sub and, when big, bonding.
- If the daily file can't be downloaded, you get sample opportunities labeled "Sample" with `DEMO-` numbers until it succeeds.
- Permits come from each city's open-data portal, re-pulled every 6 hours and cached for an hour. Most cities post a day or two after issuing; some (College Station, Collin County) post weekly, so pick 14 or 30 days there. Trade tags are rules over the permit's type and description, with a strength (strong, likely, possible): a good first pass, not a guarantee. Not every city lists the contractor or job value; the register lists each feed's gaps.
- State and local bids are re-pulled every 3 hours from five open-data feeds (Los Angeles RAMP, NYC City Record, Delaware, Montgomery County MD, Illinois CDB). Their documents live on each portal, linked from the bid.
- To add a city: find its building-permit dataset on a Socrata portal, check the column names (`https://<domain>/resource/<id>.json?$limit=1`), and add an entry to `src/lib/permit-sources.ts` mapping them (a city can have several feeds under one market). `npm test` checks every entry.
- **Read their website** only keeps what the site prints (an email or license number that's on the page), and what a site says isn't proof: check the license with the state and ask for the insurance certificate.
- Drafts are starting points. Read every proposal, replace every `[placeholder]`, and follow the solicitation's own instructions.

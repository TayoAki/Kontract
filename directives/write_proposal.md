# Price the Bid and Write the Proposal

## Goal
Submit a complete, compliant proposal at a price that wins and leaves a margin.

## Inputs
- Tracked deal with a selected subcontractor and their quote
- Company profile (`GET /api/profile`): name, UEI, CAGE, address, contact

## Tools
- Bid math: `src/lib/bid-math.ts` (`bidTotals`, `applyMarkup`, `vsAnchor`)
- Proposal draft: `POST /api/ai/draft` with `kind: "proposal"` (Claude at high effort, or `templates.proposalTemplate`)
- Save: `PUT /api/deals`
- Agency forms: `POST /api/forms/fill` `{dealId, docId, date}` fills one of a tracked bid's PDF forms (SF-1449, SF-30 and others) from the profile; `GET /api/forms/file?deal=&doc=&name=` downloads it. Needs the docs service (`DOCS_SERVICE_URL`, `DOCS_SERVICE_KEY`).
- Proposal PDF: `POST /api/proposal/pdf` `{dealId, kind: "proposal", doc}` (the editor's ProseMirror JSON) returns a PDF with a running header and "Page X of Y", and its page count in `X-Page-Count`.
- Submission package: `POST /api/proposal/package` `{dealId, doc, formIds}` returns one PDF: the proposal, then each filled form, with a bookmark for each.

## Process
1. **Price it.** For each line: quantity per year, the sub's cost per unit, your price per unit. Set the contract length (base + option years, or one-time job). Start from the default markup (Settings), then check against the past-award anchor:
   - Above the anchor → you'll likely lose on price. Cut the markup.
   - Far below → you may be leaving money on the table.
   - Worked examples: $700 sub → $1,500 per pickup × 15/yr × 5 yrs = $60k profit. Meals at $8/$10/$11 → $10/$12/$15.
2. **Run the pre-submit checklist** on the Proposal tab: price with profit, sub selected, UEI/CAGE filled, past performance (use the sub's similar jobs on a first bid), deadline, page limit, forms filled, and the solicitation's own instructions (how to submit).
   - **Fill the forms** under "Forms to send back". Check every placed value on the preview, then sign each form yourself and add your prices where it asks. Kontract never signs and never adds prices.
   - **Subcontracting limit:** if the documents carry FAR 52.219-14, a sub that isn't a small business too can get at most half of what you're paid on services. Pick a small-business sub who does the work itself.
3. **Draft the proposal.** The draft follows the solicitation's instructions when the description gives them; otherwise: company info, cover letter, understanding of the requirement, technical approach (you + your local partner), quality control, past performance, price table, certifications.
4. **Review.** Replace every `[placeholder]`. Never claim licenses, past contracts or certifications you don't have.
5. **Submit** the way the notice says (email to the contracting officer or a portal), a day early. **Package** gives one PDF of the proposal plus the filled forms; split it if the agency wants separate files or volumes. Mark it Submitted; record Won/Lost when you hear back. On a loss, look up who won and for how much.

## Edge cases
- No Claude key: the template draft has the same sections and the exact price table.
- Very long notices: Claude gets the full description text (attachments aren't read; check them yourself).
- If Claude declines a request, the server-side fallback (`fallbacks: "default"`) retries on another model automatically.
- Docs service not set up: forms are listed for you to download and fill; PDF prints the page; no package.
- A form the agency signed digitally can't be changed without breaking the signature: Kontract says so; fill that one by hand.
- Form filling works from what's on the page, so always check the preview: an agency's own layout can differ from the standard form.

## Learnings
- Most SF-1449s posted on SAM.gov are flat (their form fields were flattened), even when the PDF reports a form. Text goes beside the printed block labels instead: 17a's CODE and FACILITY CODE boxes, TELEPHONE NO., 30b and 30c.
- Agencies type their own prompts into forms ("COMPANY NAME: / UEI: / POINT OF CONTACT: / EMAIL:" inside 17a). Kontract fills beside those prompts and doesn't put a block on top of them. An "Email:" on an SF-30 is usually the contracting office's, so email and phone prompts only count next to a company or contact prompt.
- Fillable SF-30s name their fields (`ContractorNameAdd`, `Code`, `FacCode`, `ContNameTitle`, `ContDate`). The contracting officer's twins (`CoNameTitle`, `CoDate`) and the signature field are never filled.
- Older SF-30 revisions (10-83) have a shallow 15C box: the date goes right under its label.
- Searching a form for "CODE" also finds "ZIP Code)": code boxes are matched on the same line as their block's label.


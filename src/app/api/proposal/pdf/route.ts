import { DocsError, hasDocsService } from "@/lib/docs-client";
import { fail, readBody, withUser } from "@/lib/http";
import { asDocNode, documentPdf, proposalPdf } from "@/lib/proposal-pdf";
import { getDeal, getProfile } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const pdfResponse = (pdf: Buffer, pages: number, file: string) =>
  new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${file}"`, "X-Page-Count": String(pages), "Cache-Control": "no-store" },
  });

/**
 * The editor's document as a PDF. Body: { dealId, kind: "proposal" | "sow", doc }.
 * A proposal is kept for the submission package; a scope of work is for subs.
 */
export const POST = withUser(async (req, user) => {
  if (!hasDocsService()) return fail("PDFs are made by printing on this site.", 503);
  const body = await readBody<{ dealId?: string; kind?: string; doc?: unknown }>(req);
  const doc = asDocNode(body?.doc);
  if (!doc) return fail("The document is empty.");
  const deal = body?.dealId ? await getDeal(user.id, body.dealId) : null;
  if (!deal) return fail("Track this bid first.", 404);
  try {
    if (body?.kind === "sow") {
      const { pdf, pages } = await documentPdf(doc, `Scope of work: ${deal.opportunity.title}`, `Scope of work · ${deal.opportunity.title.slice(0, 80)}`);
      return pdfResponse(pdf, pages, "scope-of-work.pdf");
    }
    const profile = await getProfile(user.id);
    const { pdf, pages } = await proposalPdf(user.id, deal, doc, profile.companyName);
    return pdfResponse(pdf, pages, "proposal.pdf");
  } catch (err) {
    if (err instanceof DocsError) return fail(err.message, err.status);
    console.error("proposal pdf failed", err);
    return fail("Couldn't make the PDF. Try again in a minute.", 502);
  }
});

import { DocsError, hasDocsService } from "@/lib/docs-client";
import { fail, readBody, withUser } from "@/lib/http";
import { asDocNode, packagePdf, proposalPdf } from "@/lib/proposal-pdf";
import { getDeal, getProfile } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

/** The submission package: the proposal, then the filled forms, as one PDF. Body: { dealId, doc, formIds }. */
export const POST = withUser(async (req, user) => {
  if (!hasDocsService()) return fail("Packages need the document service, which isn't set up on this site.", 503);
  const body = await readBody<{ dealId?: string; doc?: unknown; formIds?: unknown }>(req);
  const doc = asDocNode(body?.doc);
  if (!doc) return fail("Write the proposal first.");
  const deal = body?.dealId ? await getDeal(user.id, body.dealId) : null;
  if (!deal) return fail("Track this bid first.", 404);
  const formIds = Array.isArray(body?.formIds) ? body.formIds.filter((x): x is string => typeof x === "string").slice(0, 15) : [];
  try {
    const profile = await getProfile(user.id);
    const proposal = await proposalPdf(user.id, deal, doc, profile.companyName);
    const pkg = await packagePdf(user.id, deal, proposal.pdf, formIds, profile.companyName);
    return new Response(new Uint8Array(pkg.pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="submission-package.pdf"',
        "X-Page-Count": String(pkg.pages),
        "X-Proposal-Pages": String(proposal.pages),
        "X-Forms-Included": String(pkg.included.length),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    if (err instanceof DocsError) return fail(err.message, err.status);
    console.error("package failed", err);
    return fail("Couldn't put the package together. Try again in a minute.", 502);
  }
});

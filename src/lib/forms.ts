import "server-only";
import { downloadDocument, listAttachments } from "./bid-documents";
import { formKey, saveDealFile } from "./deal-files";
import { extOf } from "./doc-text";
import { DocsError, hasDocsService, runPdf } from "./docs-client";
import { fillSteps, formValues, hitsFrom, planFill, surveySteps, whoFills, type FormField } from "./form-fill";
import { stepResult, stepResults } from "./pdf-steps";
import type { BidDocument, CompanyProfile, Deal, FilledForm } from "./types";

// Filling one of a bid's agency forms from the company profile, through the
// docs service: survey the form (fields and labels), plan what goes where
// (form-fill.ts), fill it, keep the file for the submission package, and send
// back what was placed with pictures of the changed pages.

export class FormError extends Error {
  constructor(
    message: string,
    readonly status = 422,
  ) {
    super(message);
  }
}

/** The form, listed again from the notice on the server: a link from the browser is never fetched. */
async function formDocument(deal: Deal, docId: string): Promise<BidDocument> {
  const d = (await listAttachments(deal.opportunity)).find((x) => x.id === docId);
  if (!d) throw new FormError("That form isn't on the notice any more. Read the bid documents again.", 404);
  if (d.note) throw new FormError(d.note);
  if (extOf(d.name) !== "pdf") throw new FormError("Only PDF forms can be filled here. Open this one in Word or Excel and fill it in.");
  const who = whoFills(d.name);
  if (who === "sub") throw new FormError("This one is for your subcontractor to fill in and sign. Send it to them.");
  if (who === "reference") throw new FormError("This one goes to a past client to fill in as your reference. Send it to them.");
  return d;
}

export async function fillForm(userId: string, deal: Deal, docId: string, profile: CompanyProfile, now: Date): Promise<{ form: FilledForm; previews: string[] }> {
  if (!hasDocsService()) throw new FormError("Form filling is off on this site.", 503);
  const doc = await formDocument(deal, docId);
  let bytes: Uint8Array;
  try {
    bytes = await downloadDocument(doc);
  } catch (err) {
    throw new FormError(`Couldn't download the form: ${(err as Error).message}`, 502);
  }

  const survey = await runPdf({ "form.pdf": bytes }, surveySteps("form.pdf"));
  if (!stepResult(survey.report, "doc_open")) throw new FormError("Couldn't open the form. It may be damaged or password-protected.");
  const fields = stepResult<{ fields?: FormField[] }>(survey.report, "form_fields")?.fields ?? [];
  const hits = hitsFrom(stepResults(survey.report, "text_find") as Parameters<typeof hitsFrom>[0]);
  const plan = planFill(fields, hits, formValues(profile, now));
  if (plan.method === "none") throw new FormError("Kontract didn't recognise this form's blocks. Fill it in by hand.");
  if (!plan.placed.length) throw new FormError(`Add your ${plan.missing.join(", ")} in Settings, then fill it again.`);

  const { steps, previews } = fillSteps(plan, "form.pdf", "filled.pdf");
  const run = await runPdf({ "form.pdf": bytes }, steps, ["filled.pdf", ...previews]);
  const saveError = run.report?.steps.find((s) => s.tool === "doc_save" && s.status !== "ok");
  if (saveError) {
    throw new FormError(
      /signed/i.test(saveError.error ?? "") ? "The agency signed this PDF, so changing it would break the signature. Fill it in by hand." : "Couldn't save the filled form. Try again.",
    );
  }
  const filled = run.files["filled.pdf"];
  if (!filled) throw new FormError("Couldn't save the filled form. Try again.", 502);
  await saveDealFile(userId, deal.id, formKey(docId), filled);

  return {
    form: {
      docId,
      name: doc.name,
      kind: plan.kind,
      method: plan.method === "fields" ? "fields" : "labels",
      placed: plan.placed,
      leftForYou: plan.leftForYou,
      missing: plan.missing,
      filledAt: now.toISOString(),
    },
    previews: previews.filter((p) => run.files[p]).map((p) => `data:image/png;base64,${run.files[p]!.toString("base64")}`),
  };
}

/** A docs-service failure as a FormError the route can answer with. */
export function formFailure(err: unknown): FormError {
  if (err instanceof FormError) return err;
  if (err instanceof DocsError) return new FormError(err.message, err.status);
  console.error("form fill failed", err);
  return new FormError("Couldn't fill the form. Try again in a minute.", 502);
}

import "server-only";
import { Packer } from "docx";
import { formKey, PROPOSAL_KEY, readDealFile, saveDealFile } from "./deal-files";
import { runPdf, wordToPdf } from "./docs-client";
import { stepResult } from "./pdf-steps";
import { proposalDocx, type DocNode } from "./proposal-doc";
import type { Deal } from "./types";

// The proposal (or a scope of work for subs) as a PDF, from the editor's
// document: the same Word file the Word button makes, converted by the docs
// service, with a running header and "Page X of Y" on its own pages. And the
// submission package: the proposal followed by the filled forms, one PDF.

/** The editor's document, checked loosely: a ProseMirror doc with content. */
export function asDocNode(v: unknown): DocNode | null {
  const d = v as DocNode | null;
  return d && typeof d === "object" && d.type === "doc" && Array.isArray(d.content) && d.content.length > 0 ? d : null;
}

// Plain names only: the docs service takes letters, digits, spaces, dots, dashes and brackets.
const name = (s: string) => s.replace(/\.pdf$/i, "").replace(/_+/g, " ").replace(/[^A-Za-z0-9. ()-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 70) || "Form";

export async function documentPdf(doc: DocNode, title: string, header: string, author = ""): Promise<{ pdf: Buffer; pages: number }> {
  const docx = await Packer.toBuffer(proposalDocx(doc, title));
  const raw = await wordToPdf("document.docx", docx);
  const run = await runPdf(
    { "doc.pdf": raw },
    [
      { tool: "doc_open", args: { path: "doc.pdf" } },
      { tool: "doc_header_footer", args: { doc: 1, header_left: header, footer_right: "<<Page 1 of n>>", font_size: 8, color: "#636d67" } },
      { tool: "doc_set_info", args: { doc: 1, key: "Title", value: title } },
      // The Word file says "Kontract"; the PDF the agency gets names the company.
      { tool: "doc_set_info", args: { doc: 1, key: "Author", value: author || " " } },
      { tool: "doc_save", args: { doc: 1, path: "out.pdf" } },
    ],
    ["out.pdf"],
  );
  // Without the header if that step failed: the proposal itself is what matters.
  return { pdf: run.files["out.pdf"] ?? raw, pages: stepResult<{ pages?: number }>(run.report, "doc_open")?.pages ?? 0 };
}

/** The running header on the proposal's pages. */
export const proposalHeader = (deal: Deal, company: string) =>
  [company || null, deal.opportunity.solicitationNumber ? `Solicitation ${deal.opportunity.solicitationNumber}` : deal.opportunity.title.slice(0, 70)].filter(Boolean).join(" · ");

/** Make the proposal PDF and keep it for the package. */
export async function proposalPdf(userId: string, deal: Deal, doc: DocNode, company: string): Promise<{ pdf: Buffer; pages: number }> {
  const out = await documentPdf(doc, `Proposal: ${deal.opportunity.title}`, proposalHeader(deal, company), company);
  await saveDealFile(userId, deal.id, PROPOSAL_KEY, out.pdf);
  return out;
}

/** The proposal, then each filled form (in the order given), as one PDF with a bookmark for each. */
export async function packagePdf(userId: string, deal: Deal, proposal: Buffer, formIds: string[], company: string): Promise<{ pdf: Buffer; pages: number; included: string[] }> {
  // The file names become the package's bookmarks, in the order of `paths`.
  const files: Record<string, Buffer> = { "Proposal.pdf": proposal };
  const included: string[] = [];
  for (const id of formIds) {
    const form = deal.filledForms?.find((f) => f.docId === id);
    const bytes = form ? await readDealFile(userId, deal.id, formKey(id)) : null;
    if (!form || !bytes) continue;
    // "SF-30 - Amendment 0003", but not "SF-1449 - SF1449 12444127Q0002".
    const label = name(form.name);
    let file = `${form.kind === "form" || /\bSF[- ]?\d/i.test(label) ? "" : `${form.kind} - `}${label}.pdf`;
    for (let n = 2; files[file]; n++) file = file.replace(/( \(\d+\))?\.pdf$/, ` (${n}).pdf`);
    files[file] = bytes;
    included.push(form.name);
  }
  const paths = Object.keys(files);
  const title = `Proposal: ${deal.opportunity.title}${deal.opportunity.solicitationNumber ? ` (${deal.opportunity.solicitationNumber})` : ""}`;
  const steps =
    paths.length > 1
      ? [
          { tool: "doc_combine", args: { paths, out: "combined.pdf" } },
          { tool: "doc_open", args: { path: "combined.pdf" } },
        ]
      : [{ tool: "doc_open", args: { path: paths[0]! } }];
  const run = await runPdf(
    files,
    [
      ...steps,
      { tool: "doc_set_info", args: { doc: 1, key: "Title", value: title } },
      ...(company ? [{ tool: "doc_set_info", args: { doc: 1, key: "Author", value: company } }] : []),
      { tool: "doc_save", args: { doc: 1, path: "package.pdf" } },
    ],
    ["package.pdf"],
  );
  const pdf = run.files["package.pdf"];
  if (!pdf) throw new Error(run.report?.steps.find((s) => s.status === "error")?.error ?? "Couldn't put the package together.");
  return { pdf, pages: stepResult<{ pages?: number }>(run.report, "doc_open")?.pages ?? 0, included };
}

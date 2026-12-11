// Pure helpers for the docs service's PdfCraft scripts: the shapes a script
// sends and gets back, and reading results out of a report.

export interface PdfStep {
  tool: string;
  args?: Record<string, unknown>;
  /** A file the step writes (page_render's PNG). */
  out?: string;
}

export interface PdfReportStep {
  step: number;
  tool: string;
  status: "ok" | "error" | "skipped";
  result?: unknown;
  error?: string;
}

export interface PdfReport {
  ok?: boolean;
  steps: PdfReportStep[];
}

/** The result of the last step with this tool (PdfCraft wraps results in a one-item list). */
export function stepResult<T>(report: PdfReport | null | undefined, tool: string): T | null {
  const s = [...(report?.steps ?? [])].reverse().find((x) => x.tool === tool && x.status === "ok");
  if (!s) return null;
  const r = Array.isArray(s.result) ? s.result[0] : s.result;
  return (r ?? null) as T | null;
}

/** Every result of steps with this tool, in order (null for a step that failed). */
export function stepResults<T>(report: PdfReport | null | undefined, tool: string): (T | null)[] {
  return (report?.steps ?? []).filter((x) => x.tool === tool).map((s) => (s.status === "ok" ? ((Array.isArray(s.result) ? s.result[0] : s.result) as T) : null));
}

/** Page texts from text_extract, tidied: in page order, empty pages dropped. */
export function pageTexts(pages: { page: number; text?: string }[] | undefined): { page: number; text: string }[] {
  return (pages ?? [])
    .map((p) => ({ page: p.page, text: (p.text ?? "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() }))
    .filter((p) => p.text)
    .sort((a, b) => a.page - b.page);
}

/** Pages joined the way doc-text.ts joins a PDF's pages, with a [Page N] line before each. */
export function joinPages(pages: { page: number; text: string }[]): string {
  return pages.map((p) => `[Page ${p.page}]\n${p.text}`).join("\n\n");
}

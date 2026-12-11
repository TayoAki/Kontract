import "server-only";
import { pageTexts, stepResult, type PdfReport, type PdfStep } from "./pdf-steps";

// The docs service (services/docs): PdfCraft and WordCraft behind a small
// HTTP API on Railway's private network. Optional, like the other
// integrations: without DOCS_SERVICE_URL and DOCS_SERVICE_KEY, forms are
// listed but not filled, PDFs come from printing the page, and scans and old
// Word files are skipped.

const url = () => process.env.DOCS_SERVICE_URL?.trim().replace(/\/+$/, "") || null;
const key = () => process.env.DOCS_SERVICE_KEY?.trim() ?? "";

export function hasDocsService(): boolean {
  return Boolean(url() && key().length >= 32);
}

export class DocsError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

async function call<T>(path: string, body: unknown, timeoutMs: number): Promise<T> {
  const base = url();
  if (!base || !hasDocsService()) throw new DocsError("The document service isn't set up on this site.", 503);
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key()}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new DocsError(err instanceof Error && err.name === "TimeoutError" ? "The document service took too long." : "Couldn't reach the document service.", 504);
  }
  const out = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new DocsError(out.error ?? `The document service answered ${res.status}.`, res.status === 503 ? 503 : 502);
  return out;
}

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

export interface PdfRun {
  ok: boolean;
  report: PdfReport | null;
  files: Record<string, Buffer>;
  stderr: string;
}

/** Run a PdfCraft script on the given files; `outputs` are the files to bring back. */
export async function runPdf(files: Record<string, Uint8Array>, steps: PdfStep[], outputs: string[] = [], timeoutS = 120): Promise<PdfRun> {
  const out = await call<{ ok: boolean; report: PdfReport | null; files: Record<string, string>; stderr: string }>(
    "/pdf",
    { files: Object.fromEntries(Object.entries(files).map(([n, b]) => [n, b64(b)])), steps, outputs, timeout: timeoutS },
    (timeoutS + 30) * 1000,
  );
  return { ok: out.ok, report: out.report, stderr: out.stderr ?? "", files: Object.fromEntries(Object.entries(out.files ?? {}).map(([n, s]) => [n, Buffer.from(s, "base64")])) };
}

/** A Word file as PDF. `strict` refuses a PDF that would leave out a character or picture. */
export async function wordToPdf(name: string, bytes: Uint8Array, strict = false): Promise<Buffer> {
  const out = await call<{ ok: boolean; file: string | null; strictFailed?: boolean; stderr: string }>("/word", { file: { name, data: b64(bytes) }, op: "convert", to: "pdf", strict }, 90_000);
  if (!out.ok || !out.file) throw new DocsError(out.strictFailed ? "Some characters or pictures couldn't be drawn in the PDF." : "Couldn't make the PDF.", 502);
  return Buffer.from(out.file, "base64");
}

/** The text of an old Word (.doc), RTF or OpenDocument file. */
export async function wordText(name: string, bytes: Uint8Array): Promise<string> {
  const out = await call<{ ok: boolean; text: string; stderr: string }>("/word", { file: { name, data: b64(bytes) }, op: "text" }, 90_000);
  if (!out.ok) throw new DocsError("Couldn't read the file.", 422);
  return out.text;
}

/** Scanned PDF pages read by OCR (at most `maxPages`), as page texts in order. */
export async function ocrPages(bytes: Uint8Array, pageCount: number, maxPages = 40): Promise<{ page: number; text: string }[]> {
  const pages = Array.from({ length: Math.min(pageCount, maxPages) }, (_, i) => i + 1);
  if (!pages.length) return [];
  const run = await runPdf(
    { "in.pdf": bytes },
    [
      { tool: "doc_open", args: { path: "in.pdf" } },
      { tool: "ocr_recognize", args: { doc: 1, dpi: 200, deskew: true, pages } },
      { tool: "text_extract", args: { doc: 1, pages } },
    ],
    [],
    240,
  );
  const text = stepResult<{ pages?: { page: number; text?: string }[] }>(run.report, "text_extract");
  if (!text) throw new DocsError(run.report?.steps.find((s) => s.status === "error")?.error ?? "OCR didn't finish.", 502);
  return pageTexts(text.pages);
}

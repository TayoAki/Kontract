import assert from "node:assert/strict";
import { test } from "node:test";
import { joinPages, pageTexts, stepResult, stepResults, type PdfReport } from "./pdf-steps.ts";

// The shape of a real `pdfcraft-cli run --script --report` answer (OCR, then text_extract).
const report: PdfReport = {
  ok: true,
  steps: [
    { step: 1, tool: "doc_open", status: "ok", result: [{ doc: 1, pages: 19 }] },
    { step: 2, tool: "ocr_recognize", status: "ok", result: [{ pages: [{ page: 1, skipped: "the page already contains text" }] }] },
    { step: 3, tool: "text_extract", status: "ok", result: [{ pages: [{ page: 2, text: "FA706027Q00010002\nPage 2 of 19   \n\n\n\nSolicitation" }, { page: 1, text: "Digitally signed" }, { page: 3, text: "  " }] }] },
    { step: 4, tool: "doc_save", status: "error", error: "this document is signed" },
    { step: 5, tool: "text_find", status: "skipped" },
  ],
};

test("results come out of their one-item wrapper; failed and skipped steps give null", () => {
  assert.deepEqual(stepResult(report, "doc_open"), { doc: 1, pages: 19 });
  assert.equal(stepResult(report, "doc_save"), null);
  assert.equal(stepResult(report, "text_find"), null);
  assert.equal(stepResult(null, "doc_open"), null);
  assert.deepEqual(stepResults(report, "doc_save"), [null]);
});

test("page texts are tidied, sorted and joined with [Page N] lines", () => {
  const pages = pageTexts(stepResult<{ pages: { page: number; text: string }[] }>(report, "text_extract")!.pages);
  assert.deepEqual(pages.map((p) => p.page), [1, 2], "the blank page is dropped");
  assert.equal(pages[1]!.text, "FA706027Q00010002\nPage 2 of 19\n\nSolicitation");
  assert.equal(joinPages(pages), "[Page 1]\nDigitally signed\n\n[Page 2]\nFA706027Q00010002\nPage 2 of 19\n\nSolicitation");
});

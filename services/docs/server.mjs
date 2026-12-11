// Kontract's document service: a small HTTP wrapper around two command-line
// tools, PdfCraft (PDF forms, OCR, combining, headers and footers) and
// WordCraft (Word to PDF, reading old Word, RTF and OpenDocument files).
// Kontract calls it over Railway's private network with a shared key. No
// dependencies; every job runs in its own temporary folder that the tools
// can't read or write outside of, and is deleted afterwards.

import { spawn } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PDFCRAFT = process.env.PDFCRAFT_CLI || "/opt/docs/bin/pdfcraft-cli";
const WORDCRAFT = process.env.WORDCRAFT_CLI || "/opt/docs/bin/wordcraft-cli";
const MAX_BODY = 120 * 1024 * 1024;
const MAX_FILES = 16;
const MAX_STEPS = 400;
const DEFAULT_TIMEOUT_S = 120;
const MAX_TIMEOUT_S = 300;
const MAX_RUNNING = Number(process.env.DOCS_MAX_JOBS || 2);
const MAX_WAITING = 16;

/** File names inside a job folder: no folders, no leading dot. */
export const NAME = /^[A-Za-z0-9][A-Za-z0-9._ ()-]{0,119}$/;

/**
 * The PdfCraft tools a job may use: reading, filling, OCR, combining and
 * marking pages. Scripts, printing, signing and anything that reaches outside
 * the job folder are left out.
 */
export const PDF_TOOLS = new Set([
  "doc_open",
  "doc_close",
  "doc_info",
  "doc_save",
  "doc_combine",
  "doc_set_info",
  "doc_header_footer",
  "form_fields",
  "form_fill",
  "form_detect_fields",
  "fill_sign_add",
  "page_add_text",
  "page_render",
  "page_extract",
  "text_find",
  "text_extract",
  "ocr_recognize",
  "ocr_status",
  "bookmark_list",
  "bookmark_add",
  "bookmark_rename",
]);

/** Arguments that name files: they must be plain names inside the job folder. */
const FILE_ARGS = new Set(["path", "paths", "out"]);

/** Check a PdfCraft script. Returns an error message, or null when it's fine. */
export function scriptProblem(steps) {
  if (!Array.isArray(steps) || steps.length === 0 || steps.length > MAX_STEPS) return `steps must be a list of 1 to ${MAX_STEPS}`;
  for (const [i, s] of steps.entries()) {
    if (!s || typeof s !== "object" || typeof s.tool !== "string") return `step ${i + 1}: needs a tool`;
    if (!PDF_TOOLS.has(s.tool)) return `step ${i + 1}: ${s.tool} isn't allowed here`;
    if (s.out !== undefined && (typeof s.out !== "string" || !NAME.test(s.out))) return `step ${i + 1}: out must be a plain file name`;
    const args = s.args ?? {};
    if (typeof args !== "object" || Array.isArray(args)) return `step ${i + 1}: args must be an object`;
    for (const [k, v] of Object.entries(args)) {
      if (!FILE_ARGS.has(k)) continue;
      const names = Array.isArray(v) ? v : [v];
      if (!names.every((n) => typeof n === "string" && NAME.test(n))) return `step ${i + 1}: ${k} must be plain file names`;
    }
    for (const k of Object.keys(s)) if (!["tool", "args", "out"].includes(k)) return `step ${i + 1}: unknown key ${k}`;
  }
  return null;
}

/** Input files: { name: base64 }. Returns an error message, or null. */
export function filesProblem(files) {
  if (!files || typeof files !== "object" || Array.isArray(files)) return "files must be an object of name: base64";
  const names = Object.keys(files);
  if (names.length > MAX_FILES) return `at most ${MAX_FILES} files`;
  for (const n of names) if (!NAME.test(n) || typeof files[n] !== "string") return `bad file ${JSON.stringify(n).slice(0, 60)}`;
  return null;
}

const sha = (s) => createHash("sha256").update(s).digest();

/** Compare the bearer key in constant time (both sides hashed). */
export function authorized(header, key) {
  if (!key || key.length < 32) return false;
  const given = /^Bearer\s+(\S+)\s*$/i.exec(header ?? "")?.[1] ?? "";
  return timingSafeEqual(sha(given), sha(key));
}

// ---- Running the tools ----

/** Run a program with a time limit. Never throws; returns its exit code and output. */
function run(cmd, args, { cwd, timeoutS }) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, env: { ...process.env, HOME: cwd, WORDCRAFT_NO_PREFS: "1" }, stdio: ["ignore", "pipe", "pipe"] });
    const out = [];
    const err = [];
    let size = 0;
    const take = (buf, into) => {
      size += buf.length;
      if (size < 64 * 1024 * 1024) into.push(buf);
    };
    child.stdout.on("data", (b) => take(b, out));
    child.stderr.on("data", (b) => take(b, err));
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutS * 1000);
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout: "", stderr: String(e.message), timedOut: false });
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8").slice(-4000), timedOut: signal === "SIGKILL" });
    });
  });
}

// One or two jobs at a time: OCR and big conversions use every core.
let running = 0;
const waiting = [];
async function slot(fn) {
  if (running >= MAX_RUNNING) {
    if (waiting.length >= MAX_WAITING) throw Object.assign(new Error("Busy. Try again in a minute."), { status: 503 });
    await new Promise((r) => waiting.push(r));
  }
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

async function inJobFolder(files, fn) {
  const dir = await mkdtemp(path.join(tmpdir(), "docs-"));
  try {
    for (const [name, b64] of Object.entries(files ?? {})) await writeFile(path.join(dir, name), Buffer.from(b64, "base64"));
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function collect(dir, names) {
  const out = {};
  for (const n of names ?? []) {
    if (!NAME.test(n)) continue;
    try {
      out[n] = (await readFile(path.join(dir, n))).toString("base64");
    } catch {
      // Not written: the report says why.
    }
  }
  return out;
}

const timeoutOf = (t) => Math.min(MAX_TIMEOUT_S, Math.max(5, Number.isFinite(t) ? t : DEFAULT_TIMEOUT_S));

/** POST /pdf { files, steps, outputs?, timeout? } → { ok, report, files, stderr } */
async function pdfJob(body) {
  const problem = filesProblem(body.files ?? {}) ?? scriptProblem(body.steps);
  if (problem) return [400, { error: problem }];
  return slot(() =>
    inJobFolder(body.files, async (dir) => {
      await writeFile(path.join(dir, ".steps.json"), JSON.stringify(body.steps));
      const r = await run(PDFCRAFT, ["run", "--script", ".steps.json", "--root", dir, "--report"], { cwd: dir, timeoutS: timeoutOf(body.timeout) });
      if (r.timedOut) return [504, { error: "The document took too long to process." }];
      let report = null;
      try {
        report = JSON.parse(r.stdout);
      } catch {
        // No report: the stderr below says why.
      }
      return [200, { ok: r.code === 0, report, files: await collect(dir, body.outputs), stderr: r.stderr }];
    }),
  );
}

const WORD_IN = /\.(docx|doc|rtf|odt|html?|md|txt)$/i;
const WORD_OUT = new Set(["pdf", "docx", "txt", "md"]);

/** POST /word { file: { name, data }, op: "convert" | "text", to?, strict? } → { ok, file?, text?, stderr } */
async function wordJob(body) {
  const f = body.file;
  if (!f || typeof f.name !== "string" || !NAME.test(f.name) || !WORD_IN.test(f.name) || typeof f.data !== "string") return [400, { error: "file must be { name, data } of a Word, RTF, OpenDocument, HTML, Markdown or text file" }];
  if (body.op !== "convert" && body.op !== "text") return [400, { error: "op must be convert or text" }];
  const to = String(body.to ?? "pdf");
  if (body.op === "convert" && !WORD_OUT.has(to)) return [400, { error: "to must be pdf, docx, txt or md" }];
  return slot(() =>
    inJobFolder({ [f.name]: f.data }, async (dir) => {
      const t = timeoutOf(body.timeout);
      if (body.op === "text") {
        const r = await run(WORDCRAFT, ["text", f.name], { cwd: dir, timeoutS: t });
        if (r.timedOut) return [504, { error: "The document took too long to read." }];
        return [200, { ok: r.code === 0, text: r.code === 0 ? r.stdout : "", stderr: r.stderr }];
      }
      const out = `out.${to}`;
      const r = await run(WORDCRAFT, ["convert", f.name, out, ...(body.strict ? ["--strict"] : [])], { cwd: dir, timeoutS: t });
      if (r.timedOut) return [504, { error: "The document took too long to convert." }];
      const files = r.code === 0 ? await collect(dir, [out]) : {};
      return [200, { ok: r.code === 0 && Boolean(files[out]), file: files[out] ?? null, strictFailed: r.code === 3, stderr: r.stderr }];
    }),
  );
}

let health = null;
async function checkHealth() {
  const dir = tmpdir();
  const [p, w, o] = await Promise.all([
    run(PDFCRAFT, ["--version"], { cwd: dir, timeoutS: 10 }),
    run(WORDCRAFT, ["--version"], { cwd: dir, timeoutS: 10 }),
    run(PDFCRAFT, ["run", "ocr_status"], { cwd: dir, timeoutS: 20 }),
  ]);
  let ocr = false;
  try {
    const s = JSON.parse(o.stdout);
    ocr = Boolean((Array.isArray(s) ? s[0] : s)?.available);
  } catch {
    // Leave it false.
  }
  health = { ok: p.code === 0 && w.code === 0, pdfcraft: p.stdout.split("\n")[0] || null, wordcraft: w.stdout.split("\n")[0] || null, ocr };
  return health;
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const parts = [];
    req.on("data", (b) => {
      size += b.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error("Too large."), { status: 413 }));
        req.destroy();
      } else parts.push(b);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(parts).toString("utf8")));
      } catch {
        reject(Object.assign(new Error("Send JSON."), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

export function createServer(key = process.env.DOCS_SERVICE_KEY ?? "") {
  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url ?? "/", "http://docs");
      if (req.method === "GET" && url.pathname === "/health") return send(200, health ?? (await checkHealth()));
      if (!authorized(req.headers.authorization, key)) return send(401, { error: "Unauthorized." });
      if (req.method !== "POST") return send(405, { error: "POST only." });
      const body = await readJson(req);
      const handler = url.pathname === "/pdf" ? pdfJob : url.pathname === "/word" ? wordJob : null;
      if (!handler) return send(404, { error: "Not found." });
      const [status, out] = await handler(body);
      return send(status, out);
    } catch (err) {
      const status = typeof err?.status === "number" ? err.status : 500;
      if (status === 500) console.error("docs job failed", err);
      return send(status, { error: status === 500 ? "Something went wrong." : err.message });
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const key = process.env.DOCS_SERVICE_KEY ?? "";
  if (key.length < 32) {
    console.error("Set DOCS_SERVICE_KEY (at least 32 characters).");
    process.exit(1);
  }
  const port = Number(process.env.PORT || 8080);
  const server = createServer(key);
  const ready = () => {
    console.log(`docs service on :${port}`);
    void checkHealth().then((h) => console.log("tools", JSON.stringify(h)));
  };
  // "::" listens on IPv6 and IPv4: Railway's private network is IPv6. Hosts
  // without IPv6 get IPv4 only.
  server.once("listening", ready);
  server.once("error", (err) => {
    if (err.code !== "EAFNOSUPPORT" && err.code !== "EADDRNOTAVAIL") throw err;
    server.listen(port, "0.0.0.0");
  });
  server.listen(port, process.env.HOST || "::");
}

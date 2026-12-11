import type { CompanyProfile } from "./types.ts";
import type { PdfStep } from "./pdf-steps.ts";

// Filling an agency's form from the company profile, as PdfCraft scripts run
// by the docs service. Two kinds of form:
//
// - Fillable ones (form fields): fields are matched by name, only the ones
//   that are clearly the offeror's (never the contracting officer's).
// - Flat ones (most posted SF-1449s, many SF-30s): text is placed beside the
//   printed block labels found on the page (17a, FACILITY CODE, 30b, 30c on an
//   SF-1449; 8, 15A and 15C on an SF-30), and beside prompts an agency typed in
//   ("COMPANY NAME:", "UEI:").
//
// Nothing is signed, and prices aren't placed: the user does both. Every
// placement is listed and the changed pages are shown before download.

export type Rect = [number, number, number, number];

/** A text_find match: the page and the rectangle (points from the top-left). */
export interface LabelHit {
  page: number;
  rect: Rect;
  text: string;
}

export interface FormField {
  name: string;
  type: string;
  value?: unknown;
  page?: number;
  rect?: Rect;
  read_only?: boolean;
}

export interface FormValues {
  company: string;
  address: string;
  uei: string;
  cage: string;
  phone: string;
  email: string;
  contact: string;
  /** "Name, Title" for the signer blocks. */
  signer: string;
  /** MM/DD/YYYY */
  date: string;
}

export type FormKind = "SF-1449" | "SF-30" | "form";

export interface Placed {
  what: string;
  value: string;
  page: number;
}

export interface FormPlan {
  kind: FormKind;
  /** "fields" fills form fields; "labels" places text beside printed labels. */
  method: "fields" | "labels" | "none";
  /** form_fill values by field name. */
  fields: Record<string, string>;
  /** Text to place: single lines with fill_sign_add, blocks with page_add_text. */
  texts: { page: number; at: [number, number]; text: string; size: number; width?: number }[];
  placed: Placed[];
  /** What the user still has to do on this form. */
  leftForYou: string[];
  /** Profile values that were needed but are empty. */
  missing: string[];
}

/**
 * Who fills a form in, by its name. Some forms in a bid package aren't the
 * prime's: a subcontractor consent form is the sub's, and a past performance
 * questionnaire goes to a past client. Kontract fills only "you".
 */
export function whoFills(name: string): "you" | "sub" | "reference" {
  const n = name.replace(/_+/g, " ");
  if (/subcontractor|teaming partner|\bconsent\b/i.test(n) && !/\bSF[- ]?\d/i.test(n)) return "sub";
  if (/questionnaire|reference (?:check|form|survey)|\bsurvey\b/i.test(n)) return "reference";
  return "you";
}

/** What the survey looks for with text_find. */
export const SURVEY_QUERIES = [
  "SOLICITATION/CONTRACT/ORDER FOR COMMERCIAL",
  "AMENDMENT OF SOLICITATION",
  "17a",
  "CODE",
  "FACILITY",
  "TELEPHONE NO",
  "30a",
  "30b",
  "30c",
  "NAME AND ADDRESS OF CONTRACTOR",
  "15A",
  "15B",
  "15C",
  "COMPANY NAME:",
  "OFFEROR NAME:",
  "UEI:",
  "UEI NUMBER:",
  "CAGE:",
  "CAGE CODE:",
  "POINT OF CONTACT:",
  "EMAIL:",
  "E-MAIL:",
  "PHONE:",
  "TELEPHONE:",
] as const;

const SURVEY_LIMIT: Partial<Record<(typeof SURVEY_QUERIES)[number], number>> = { CODE: 60, FACILITY: 20 };

/** Script: open the form, list its fields, find each label. Results come back in this order. */
export function surveySteps(file: string): PdfStep[] {
  return [
    { tool: "doc_open", args: { path: file } },
    { tool: "form_fields", args: { doc: 1 } },
    ...SURVEY_QUERIES.map((q) => ({ tool: "text_find", args: { doc: 1, query: q, limit: SURVEY_LIMIT[q] ?? 12 } })),
  ];
}

const pad = (n: number) => String(n).padStart(2, "0");

export function formValues(p: CompanyProfile, now: Date = new Date()): FormValues {
  const t = (s: string | undefined) => (s ?? "").trim();
  const name = t(p.contactName);
  const title = t(p.contactTitle);
  return {
    company: t(p.companyName),
    address: t(p.address),
    uei: t(p.uei),
    cage: t(p.cage),
    phone: t(p.phone),
    email: t(p.email),
    contact: name,
    signer: [name, title].filter(Boolean).join(", "),
    date: `${pad(now.getMonth() + 1)}/${pad(now.getDate())}/${now.getFullYear()}`,
  };
}

const LABELS: Record<keyof FormValues, string> = {
  company: "company name",
  address: "address",
  uei: "UEI",
  cage: "CAGE code",
  phone: "phone",
  email: "email",
  contact: "contact name",
  signer: "signer's name",
  date: "date",
};

// ---- Fillable forms ----

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Which profile value a field holds, by its name; null for anything not clearly the offeror's. */
export function fieldFor(name: string): (keyof FormValues | "nameAddress") | null {
  const n = norm(name);
  // The contracting officer's and the government's blocks.
  if (/^co(name|sign|date)|contractingofficer|issuedby|issue|admin|^iss|^adm|^req|^proj|government|^award|^sol|^eff/.test(n)) return null;
  if (/contractornameadd|offerornameadd|nameandaddressof(contractor|offeror)|(contractor|offeror|vendor|quoter|company)(name)?address/.test(n)) return "nameAddress";
  if (/^(contractor|offeror|vendor|quoter|company)name$|^companyname/.test(n)) return "company";
  if (/^cont(ractor)?nametitle|^(offeror|contractor)nametitle|nametitleofsigner|^signername|^30b/.test(n)) return "signer";
  if (/^cont(ractor)?date$|^offerordate$|^30c|^15c/.test(n)) return "date";
  if (/\buei\b|^uei|uniqueentity|^duns|^code$|^(contractor|offeror)code$/.test(n)) return "uei";
  if (/cage|^faccode$|^facilitycode$|^(contractor|offeror)faccode$/.test(n)) return "cage";
  if (/^(contractor|offeror|vendor|quoter|company)(tele)?phone/.test(n)) return "phone";
  if (/^(contractor|offeror|vendor|quoter|company)e?mail/.test(n)) return "email";
  return null;
}

function planFields(fields: FormField[], v: FormValues, kind: FormKind): FormPlan {
  const plan = emptyPlan(kind, "fields");
  for (const f of fields) {
    if (f.type !== "text" || f.read_only || (typeof f.value === "string" && f.value.trim())) continue;
    const which = fieldFor(f.name);
    if (!which) continue;
    const value = which === "nameAddress" ? [v.company, v.address].filter(Boolean).join("\n") : v[which];
    const need: (keyof FormValues)[] = which === "nameAddress" ? ["company", "address"] : [which];
    for (const k of need) if (!v[k]) addMissing(plan, k);
    if (!value) continue;
    plan.fields[f.name] = value;
    plan.placed.push({ what: which === "nameAddress" ? "Company name and address" : cap(LABELS[which]), value, page: f.page ?? 1 });
  }
  if (fields.some((f) => f.type === "signature")) plan.leftForYou.push("Sign it (the signature field is left for you)");
  return plan;
}

// ---- Flat forms ----

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const sameLine = (a: Rect, b: Rect) => Math.abs(a[1] - b[1]) <= 4;

function emptyPlan(kind: FormKind, method: FormPlan["method"]): FormPlan {
  return { kind, method, fields: {}, texts: [], placed: [], leftForYou: [], missing: [] };
}

function addMissing(plan: FormPlan, k: keyof FormValues) {
  const label = LABELS[k];
  if (!plan.missing.includes(label)) plan.missing.push(label);
}

/** Place one value, or note that the profile lacks it. */
function put(plan: FormPlan, v: FormValues, k: keyof FormValues, what: string, page: number, at: [number, number], size: number, value?: string) {
  const text = value ?? v[k];
  if (!text) return addMissing(plan, k);
  plan.texts.push({ page, at: [round(at[0]), round(at[1])], text, size: round(size) });
  plan.placed.push({ what, value: text, page });
}

const round = (n: number) => Math.round(n * 10) / 10;

type Hits = Record<string, LabelHit[]>;
const on = (hits: Hits, q: string, page: number) => (hits[q] ?? []).filter((h) => h.page === page);

/** Prompts an agency typed into its form ("COMPANY NAME:"), filled beside the colon. */
function prompts(plan: FormPlan, hits: Hits, v: FormValues): Set<number> {
  const used = new Set<number>();
  const anchors: LabelHit[] = [...(hits["COMPANY NAME:"] ?? []), ...(hits["OFFEROR NAME:"] ?? []), ...(hits["POINT OF CONTACT:"] ?? [])];
  // Email and phone prompts only count beside a company or contact prompt:
  // on an SF-30 "Email:" and "phone:" are the contracting office's.
  const near = (h: LabelHit) => anchors.some((a) => a.page === h.page && Math.abs(a.rect[1] - h.rect[1]) <= 80);
  const rules: [string, keyof FormValues, string, boolean][] = [
    ["COMPANY NAME:", "company", "Company name", false],
    ["OFFEROR NAME:", "company", "Company name", false],
    ["UEI:", "uei", "UEI", false],
    ["UEI NUMBER:", "uei", "UEI", false],
    ["CAGE:", "cage", "CAGE code", false],
    ["CAGE CODE:", "cage", "CAGE code", false],
    ["POINT OF CONTACT:", "contact", "Point of contact", false],
    ["EMAIL:", "email", "Email", true],
    ["E-MAIL:", "email", "Email", true],
    ["PHONE:", "phone", "Phone", true],
    ["TELEPHONE:", "phone", "Phone", true],
  ];
  const taken: Rect[] = [];
  for (const [q, k, what, needsAnchor] of rules) {
    for (const h of hits[q] ?? []) {
      if (needsAnchor && !near(h)) continue;
      // One printed label can match two queries ("CAGE CODE:" and "CAGE:"): fill it once.
      if (taken.some((r) => sameLine(r, h.rect) && Math.abs(r[0] - h.rect[0]) < 4)) continue;
      taken.push(h.rect);
      const height = h.rect[3] - h.rect[1];
      const size = Math.min(11, Math.max(7, height * 0.7));
      const value = k === "contact" && v.contact && v.phone ? `${v.contact}, ${v.phone}` : undefined;
      put(plan, v, k, what, h.page, [h.rect[2] + 6, h.rect[1] + (height - size) / 2], size, value);
      used.add(h.page);
    }
  }
  return used;
}

/** SF-1449: blocks 17a (offeror, code, facility code, phone), 30b and 30c. */
function sf1449(plan: FormPlan, hits: Hits, v: FormValues, page: number, promptPages: Set<number>) {
  const a = on(hits, "17a", page)[0];
  if (a) {
    const code = on(hits, "CODE", page).find((h) => sameLine(h.rect, a.rect) && h.rect[0] > a.rect[2]);
    if (code) put(plan, v, "uei", "UEI (17a code)", page, [code.rect[2] + 12, code.rect[1] - 1], 7);
    const fac = on(hits, "FACILITY", page).find((h) => sameLine(h.rect, a.rect) && h.rect[0] > a.rect[2]);
    if (fac) put(plan, v, "cage", "CAGE code (facility code)", page, [fac.rect[2] + 6, fac.rect[1] - 1], 7);
    // An agency that typed its own prompts into 17a gets them filled instead of a block on top of them.
    if (!promptPages.has(page)) {
      const lines = [v.company, v.address].filter(Boolean).join("\n");
      if (!v.company) addMissing(plan, "company");
      if (lines) {
        plan.texts.push({ page, at: [round(a.rect[0] + 4), round(a.rect[3] + 7)], text: lines, size: 8, width: 175 });
        plan.placed.push({ what: "Company name and address (17a)", value: lines, page });
      }
    }
    const tel = on(hits, "TELEPHONE NO", page).find((h) => h.rect[1] > a.rect[1]);
    if (tel) put(plan, v, "phone", "Phone (17a)", page, [tel.rect[2] + 4, tel.rect[1] - 1], 8);
  }
  const b = on(hits, "30b", page)[0];
  if (b) put(plan, v, "signer", "Name and title of signer (30b)", page, [b.rect[0] + 16, b.rect[3] + 5], 9);
  const c = on(hits, "30c", page)[0];
  if (c) put(plan, v, "date", "Date signed (30c)", page, [c.rect[0] + 16, c.rect[3] + 5], 9);
  plan.leftForYou.push("Sign block 30a", "Enter your prices in blocks 23 and 24, or on the price schedule");
}

/** SF-30: block 8 (contractor, code, facility code), 15A and 15C. */
function sf30(plan: FormPlan, hits: Hits, v: FormValues, page: number) {
  const n = on(hits, "NAME AND ADDRESS OF CONTRACTOR", page)[0];
  if (n) {
    const lines = [v.company, v.address].filter(Boolean).join("\n");
    if (!v.company) addMissing(plan, "company");
    if (lines) {
      plan.texts.push({ page, at: [round(Math.max(20, n.rect[0] - 8)), round(n.rect[3] + 14)], text: lines, size: 9, width: 300 });
      plan.placed.push({ what: "Contractor name and address (8)", value: lines, page });
    }
  }
  const fac = on(hits, "FACILITY", page).find((h) => !n || h.rect[1] > n.rect[1]);
  if (fac) {
    const codes = on(hits, "CODE", page).filter((h) => sameLine(h.rect, fac.rect));
    const code = codes.filter((h) => h.rect[2] <= fac.rect[0]).pop();
    if (code) put(plan, v, "uei", "UEI (code)", page, [code.rect[2] + 8, code.rect[1] - 1], 8);
    const facCode = codes.find((h) => h.rect[0] >= fac.rect[2]);
    if (facCode) put(plan, v, "cage", "CAGE code (facility code)", page, [facCode.rect[2] + 8, facCode.rect[1] - 1], 8);
  }
  const a = on(hits, "15A", page)[0];
  if (a) put(plan, v, "signer", "Name and title of signer (15A)", page, [a.rect[0] + 4, a.rect[3] + 10], 9);
  const c = on(hits, "15C", page)[0];
  // Just under the label: the box is shallow on older revisions (10-83).
  if (c) put(plan, v, "date", "Date signed (15C)", page, [c.rect[0] + 2, c.rect[3] + 7], 9);
  plan.leftForYou.push("Sign block 15B", "Send it with your quote (or list the amendment number and date in your quote)");
}

/** The plan for one form, from its fields and the labels found on it. */
export function planFill(fields: FormField[], hits: Hits, values: FormValues): FormPlan {
  const titled = (q: string) => [...new Set((hits[q] ?? []).filter((h) => h.rect[1] < 80).map((h) => h.page))];
  const sf1449Pages = titled("SOLICITATION/CONTRACT/ORDER FOR COMMERCIAL");
  const sf30Pages = titled("AMENDMENT OF SOLICITATION");
  const kind: FormKind = sf1449Pages.length ? "SF-1449" : sf30Pages.length ? "SF-30" : "form";

  if (fields.some((f) => f.type === "text" && fieldFor(f.name))) {
    const plan = planFields(fields, values, kind);
    if (kind === "SF-1449") plan.leftForYou.push("Enter your prices in blocks 23 and 24, or on the price schedule");
    if (kind === "SF-30") plan.leftForYou.push("Send it with your quote (or list the amendment number and date in your quote)");
    return plan;
  }

  const plan = emptyPlan(kind, "labels");
  const promptPages = prompts(plan, hits, values);
  for (const p of sf1449Pages) sf1449(plan, hits, values, p, promptPages);
  for (const p of sf30Pages) sf30(plan, hits, values, p);
  plan.leftForYou = [...new Set(plan.leftForYou)];
  if (!plan.placed.length && !plan.missing.length) plan.method = "none";
  return plan;
}

/** Script: open the form, place everything, save it as `out`, render the changed pages. */
export function fillSteps(plan: FormPlan, file: string, out: string, maxPreviews = 3): { steps: PdfStep[]; previews: string[] } {
  const steps: PdfStep[] = [{ tool: "doc_open", args: { path: file } }];
  if (Object.keys(plan.fields).length) steps.push({ tool: "form_fill", args: { doc: 1, values: plan.fields } });
  for (const t of plan.texts) {
    steps.push(
      t.width || t.text.includes("\n")
        ? { tool: "page_add_text", args: { doc: 1, page: t.page, at: t.at, width: t.width ?? 220, font: "helvetica", size: t.size, text: t.text } }
        : { tool: "fill_sign_add", args: { doc: 1, page: t.page, type: "text", text: t.text, at: t.at, font_size: t.size } },
    );
  }
  steps.push({ tool: "doc_save", args: { doc: 1, path: out, flatten_fill_sign: true } });
  const pages = [...new Set(plan.placed.map((p) => p.page))].sort((a, b) => a - b).slice(0, maxPreviews);
  const previews = pages.map((p) => `page-${p}.png`);
  steps.push({ tool: "doc_open", args: { path: out } });
  pages.forEach((p, i) => steps.push({ tool: "page_render", args: { doc: 2, page: p, dpi: 90 }, out: previews[i]! }));
  return { steps, previews };
}

/** text_find results from a survey report, keyed by query, in SURVEY_QUERIES order. */
export function hitsFrom(results: ({ matches?: { page: number; rects?: Rect[]; text: string }[] } | null)[]): Hits {
  const out: Hits = {};
  SURVEY_QUERIES.forEach((q, i) => {
    out[q] = (results[i]?.matches ?? []).filter((m) => m.rects?.length).map((m) => ({ page: m.page, rect: m.rects![0]!, text: m.text }));
  });
  return out;
}

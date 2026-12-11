import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fieldFor, fillSteps, whoFills, formValues, planFill, SURVEY_QUERIES, surveySteps, type FormField, type LabelHit } from "./form-fill.ts";
import type { CompanyProfile } from "./types.ts";

// Real forms posted on SAM.gov, surveyed with PdfCraft (fields and label
// positions; the forms' own text values blanked):
// - sf1449Flat: a flat SF-1449 from the Forest Service, with the agency's own
//   "COMPANY NAME: / UEI: / POINT OF CONTACT: / EMAIL:" prompts typed into 17a
// - sf30Fillable: a Navy SF-30 with form fields
// - sf30Flat: a DLA SF-30 (older 10-83 revision) with no fields
const F = JSON.parse(readFileSync(new URL("./form-fill.fixtures.json", import.meta.url), "utf8")) as Record<string, { fields: FormField[]; hits: Record<string, LabelHit[]> }>;

const profile: CompanyProfile = {
  companyName: "Brightline Digital",
  uei: "TESTUEI00000",
  cage: "0TEST",
  address: "100 Congress Ave, Suite 200\nAustin, TX 78701",
  contactName: "Test Owner",
  contactTitle: "Owner",
  email: "owner@example.com",
  phone: "(512) 555-0100",
  website: "",
  capabilities: "",
  defaultMarkupPct: 30,
};
const values = formValues(profile, new Date(2026, 11, 11));
const plan = (name: string, v = values) => planFill(F[name]!.fields, F[name]!.hits, v);
const at = (p: ReturnType<typeof plan>, value: string) => p.texts.find((t) => t.text === value)?.at;

test("values come from the profile; the signer is name and title; dates are MM/DD/YYYY", () => {
  assert.equal(values.signer, "Test Owner, Owner");
  assert.equal(values.date, "12/11/2026");
  assert.equal(formValues({ ...profile, contactTitle: "" }).signer, "Test Owner");
});

test("a flat SF-1449: the agency's prompts are filled, then the 17a boxes, 30b and 30c, never 30a", () => {
  const p = plan("sf1449Flat");
  assert.equal(p.kind, "SF-1449");
  assert.equal(p.method, "labels");
  // Beside "COMPANY NAME:" [25, 312, 144, 326], not over the prompts.
  assert.deepEqual(at(p, "Brightline Digital"), [149.9, 314.2]);
  assert.ok(!p.texts.some((t) => t.text.includes("Congress Ave")), "no address block on top of the agency's prompts");
  assert.deepEqual(at(p, "Test Owner, (512) 555-0100"), [172.4, 347.8], "the point of contact gets the phone");
  assert.deepEqual(at(p, "owner@example.com"), [76.8, 364.6], "EMAIL: counts here: it's next to COMPANY NAME:");
  // The code and facility-code boxes on 17a's line, the phone after TELEPHONE NO.
  assert.ok(p.texts.some((t) => t.text === "TESTUEI00000" && t.at[0] === 111.6 && t.at[1] === 282.2));
  assert.deepEqual(at(p, "0TEST"), [236.1, 282.5]);
  assert.deepEqual(at(p, "(512) 555-0100"), [66, 394.4]);
  assert.deepEqual(at(p, "Test Owner, Owner"), [35.7, 735.9]);
  assert.deepEqual(at(p, "12/11/2026"), [244.4, 734.9]);
  assert.ok(p.leftForYou.includes("Sign block 30a"));
  assert.ok(p.leftForYou.some((s) => /prices/.test(s)));
  assert.ok(p.texts.every((t) => t.size === Math.round(t.size * 10) / 10));
  assert.deepEqual(p.missing, []);
});

test("a fillable SF-30: the contractor's fields by name, never the contracting officer's or the issuing office's", () => {
  const p = plan("sf30Fillable");
  assert.equal(p.kind, "SF-30");
  assert.equal(p.method, "fields");
  assert.deepEqual(p.fields, {
    ContractorNameAdd: "Brightline Digital\n100 Congress Ave, Suite 200\nAustin, TX 78701",
    Code: "TESTUEI00000",
    FacCode: "0TEST",
    ContNameTitle: "Test Owner, Owner",
    ContDate: "12/11/2026",
  });
  assert.equal(p.texts.length, 0, "the issuing office's Email: and phone: labels aren't filled");
  assert.ok(p.leftForYou.some((s) => /Sign/.test(s)));
});

test("a flat SF-30: block 8, its code and facility code, 15A and 15C, never 15B", () => {
  const p = plan("sf30Flat");
  assert.equal(p.kind, "SF-30");
  assert.equal(p.method, "labels");
  const block = p.texts.find((t) => t.text.startsWith("Brightline Digital\n"));
  assert.ok(block && block.width === 300 && block.at[1] > 150, "the name and address under the block 8 label");
  assert.ok(p.texts.some((t) => t.text === "TESTUEI00000"), "the CODE on the facility-code line, not the one in 'ZIP Code)'");
  assert.ok(p.texts.some((t) => t.text === "0TEST"));
  assert.ok(p.texts.some((t) => t.text === "Test Owner, Owner"));
  assert.ok(p.texts.some((t) => t.text === "12/11/2026"));
  assert.ok(p.leftForYou.includes("Sign block 15B"));
});

test("what the profile lacks is listed, not invented", () => {
  const p = plan("sf30Flat", formValues({ ...profile, uei: "", cage: "" }));
  assert.deepEqual(p.missing.sort(), ["CAGE code", "UEI"]);
  assert.ok(!p.texts.some((t) => t.text === ""));
});

test("field names: the offeror's are filled, the government's never", () => {
  for (const [name, want] of [
    ["ContractorNameAdd", "nameAddress"],
    ["Code", "uei"],
    ["FacCode", "cage"],
    ["ContNameTitle", "signer"],
    ["ContDate", "date"],
    ["OfferorName", "company"],
    ["Offeror Phone", "phone"],
    ["UEI", "uei"],
    ["CAGE Code", "cage"],
  ] as const)
    assert.equal(fieldFor(name), want, name);
  for (const name of ["CoNameTitle", "CoDate", "CoSignature", "IssuedBy", "AdminBy", "IssCode", "SolNo", "AwardNo", "ContSignature", "Telephone", "Email"]) assert.equal(fieldFor(name), null, name);
});

test("a form with nothing recognisable is left alone", () => {
  const p = planFill([], {}, values);
  assert.equal(p.kind, "form");
  assert.equal(p.method, "none");
});

test("the scripts: survey every label; fill, save and render only the changed pages", () => {
  const survey = surveySteps("form.pdf");
  assert.equal(survey.length, 2 + SURVEY_QUERIES.length);
  const p = plan("sf1449Flat");
  const { steps, previews } = fillSteps(p, "form.pdf", "filled.pdf");
  assert.deepEqual(previews, ["page-1.png"]);
  assert.equal(steps[0]!.tool, "doc_open");
  assert.ok(steps.some((s) => s.tool === "doc_save" && (s.args as { flatten_fill_sign: boolean }).flatten_fill_sign));
  assert.equal(steps.at(-1)!.out, "page-1.png");
  assert.equal(steps.filter((s) => s.tool === "fill_sign_add").length, p.texts.length, "every placement is one line");
  const fields = fillSteps(plan("sf30Fillable"), "form.pdf", "filled.pdf").steps;
  assert.equal(fields[1]!.tool, "form_fill");
});

test("forms that are the sub's or a reference's are never filled with the prime's details", () => {
  assert.equal(whoFills("Attachment 4 - Subcontractor Consent Form.pdf"), "sub");
  assert.equal(whoFills("Teaming Partner Consent.pdf"), "sub");
  assert.equal(whoFills("J.5 Past Performance Questionnaire_A01.pdf"), "reference");
  assert.equal(whoFills("Attachment 3 - Past Performance Information Worksheet.pdf"), "you");
  assert.equal(whoFills("SF1449_12444127Q0002.pdf"), "you");
  assert.equal(whoFills("Solicitation Amendment N4008527Q00020003 SF 30.pdf"), "you");
});


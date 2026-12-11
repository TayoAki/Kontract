import assert from "node:assert/strict";
import { test } from "node:test";
import { authorized, filesProblem, NAME, scriptProblem } from "./server.mjs";

test("only plain file names inside the job folder", () => {
  for (const ok of ["sf1449.pdf", "1 Proposal.pdf", "form (filled).pdf", "a_b-c.docx"]) assert.ok(NAME.test(ok), ok);
  for (const bad of ["../x.pdf", "/etc/passwd", "a/b.pdf", ".hidden", "", "x".repeat(121), "a\\b.pdf"]) assert.ok(!NAME.test(bad), bad);
});

test("scripts may only use the allowed tools, on files in the job folder", () => {
  assert.equal(scriptProblem([{ tool: "doc_open", args: { path: "a.pdf" } }, { tool: "form_fields", args: { doc: 1 } }]), null);
  assert.equal(scriptProblem([{ tool: "doc_combine", args: { paths: ["a.pdf", "b.pdf"], out: "c.pdf" } }]), null);
  assert.equal(scriptProblem([{ tool: "page_render", args: { doc: 1, page: 1 }, out: "p1.png" }]), null);
  assert.match(scriptProblem([{ tool: "js_run", args: {} }]) ?? "", /isn't allowed/);
  assert.match(scriptProblem([{ tool: "sign_document", args: {} }]) ?? "", /isn't allowed/);
  assert.match(scriptProblem([{ tool: "doc_open", args: { path: "../secret.pdf" } }]) ?? "", /plain file names/);
  assert.match(scriptProblem([{ tool: "doc_combine", args: { paths: ["a.pdf", "/tmp/b.pdf"], out: "c.pdf" } }]) ?? "", /plain file names/);
  assert.match(scriptProblem([{ tool: "page_render", args: { doc: 1 }, out: "../p.png" }]) ?? "", /plain file name/);
  assert.match(scriptProblem([{ tool: "doc_open", args: { path: "a.pdf" }, extra: 1 }]) ?? "", /unknown key/);
  assert.ok(scriptProblem([]));
  assert.ok(scriptProblem("nope"));
});

test("input files are checked", () => {
  assert.equal(filesProblem({ "a.pdf": "AAAA" }), null);
  assert.ok(filesProblem({ "../a.pdf": "AAAA" }));
  assert.ok(filesProblem({ "a.pdf": 5 }));
  assert.ok(filesProblem([]));
});

test("the key is required, at least 32 characters, compared exactly", () => {
  const key = "k".repeat(40);
  assert.equal(authorized(`Bearer ${key}`, key), true);
  assert.equal(authorized(`bearer ${key}`, key), true);
  assert.equal(authorized(`Bearer ${key}x`, key), false);
  assert.equal(authorized(undefined, key), false);
  assert.equal(authorized("Bearer short", "short"), false, "a short key never works");
  assert.equal(authorized("Bearer ", ""), false);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { isPublicUrl } from "./url-guard.ts";

test("public document links are allowed", () => {
  for (const ok of [
    "https://sam.gov/api/prod/opps/v3/opportunities/resources/files/abc/download",
    "http://www.cityofla.org/bids/rfq.pdf",
    "https://8.8.8.8/x.pdf",
    "https://[2606:4700::1111]/x.pdf",
  ])
    assert.ok(isPublicUrl(ok), ok);
});

test("this machine, private networks and Railway's internal one are refused", () => {
  for (const bad of [
    "http://localhost:8080/pdf",
    "http://kontract-docs.railway.internal:8080/pdf",
    "http://127.0.0.1/",
    "http://10.0.0.5/",
    "http://172.16.0.1/",
    "http://192.168.1.1/",
    "http://169.254.169.254/latest/meta-data/",
    "http://100.64.0.1/",
    "http://[::1]/",
    "http://[fd12:3456::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://intranet/",
    "file:///etc/passwd",
    "ftp://example.com/x.pdf",
    "https://user:pw@example.com/x.pdf",
    "not a url",
  ])
    assert.ok(!isPublicUrl(bad), bad);
});

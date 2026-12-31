// Uses a pretend Google. The expected lists are the examples in Google's documentation.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { expressions, hasReportedLink } from "../src/reported.js";
import { check } from "../src/score.js";

const sorted = (list) => [...list].sort();
const hash = (text) => createHash("sha256").update(text).digest("base64");

test("addresses match Google's examples", () => {
  assert.deepEqual(sorted(expressions("http://a.b.com/1/2.html?param=1")), sorted([
    "a.b.com/1/2.html?param=1", "a.b.com/1/2.html", "a.b.com/", "a.b.com/1/",
    "b.com/1/2.html?param=1", "b.com/1/2.html", "b.com/", "b.com/1/",
  ]));
  assert.deepEqual(sorted(expressions("http://a.b.c.d.e.f.com/1.html")), sorted([
    "a.b.c.d.e.f.com/1.html", "a.b.c.d.e.f.com/", "c.d.e.f.com/1.html", "c.d.e.f.com/", "d.e.f.com/1.html",
    "d.e.f.com/", "e.f.com/1.html", "e.f.com/", "f.com/1.html", "f.com/",
  ]));
  assert.deepEqual(sorted(expressions("http://1.2.3.4/1/")), ["1.2.3.4/", "1.2.3.4/1/"]);
  assert.equal(expressions("HTTP://user@Bad.COM:80/a//b/../%2541#x")[0], "bad.com/a/A");
  assert.deepEqual(expressions("http://[broken"), []);
});

function google(t, fullHashes, status = 200) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, options });
    // The real Google answers in a binary format unless we ask for JSON
    if (new URL(url).searchParams.get("alt") !== "json") return new Response(new Uint8Array([10, 38, 10]));
    return Response.json({ fullHashes, cacheDuration: "300s" }, { status });
  });
  return calls;
}
const entry = (text, more) => ({ fullHash: hash(text), fullHashDetails: [{ threatType: "SOCIAL_ENGINEERING", ...more }] });

test("a reported website is found, and Google never gets the link or a key in the address", async (t) => {
  const calls = google(t, [entry("bad-site.com/")]);
  assert.equal(await hasReportedLink("look: https://www.bad-site.com/sita/pay?id=77.", "KEY"), true);
  assert.ok(!/bad-site|sita|77\b.*id|KEY/.test(decodeURIComponent(calls[0].url)));
  for (const prefix of new URL(calls[0].url).searchParams.getAll("hashPrefixes"))
    assert.equal(Buffer.from(prefix, "base64").length, 4);
});

test("other websites with a similar code, and test entries, do not count", async (t) => {
  google(t, [entry("other.com/"), entry("fine.com/", { attributes: ["CANARY"] }), entry("fine.com/", { threatType: "NEW" })]);
  assert.equal(await hasReportedLink("https://fine.com", "KEY"), false);
});

test("messages without links are not sent", async (t) => {
  const calls = google(t, []);
  assert.equal(await hasReportedLink("Send me your OTP", "KEY"), false);
  assert.equal(calls.length, 0);
});

test("a reported link is high risk, and a Google problem does not stop the check", async (t) => {
  google(t, [entry("bad-site.com/")]);
  const isReported = (m) => hasReportedLink(m, "KEY");
  const result = await check("see https://bad-site.com", { isReported });
  assert.deepEqual([result.risk, result.signs, result.google], ["HIGH RISK", ["reported_link"], "used"]);
  t.mock.restoreAll();
  google(t, [], 403);
  const failed = await check("Please transfer money https://bad-site.com", { isReported });
  assert.deepEqual([failed.risk, failed.google], ["BE CAREFUL", "no_answer"]);
});

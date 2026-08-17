"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const {
  BLOCKING_STATUS_RE,
  parseLatexProblems,
  parseLatexWarnings,
  sha256File,
  verifyOutputDirectory,
  verifyRepository,
} = require("../scripts/quality_gate");
const { scanAndFix } = require("../scripts/slide_symbol_scanner");

const fixtureRoot = path.join(__dirname, "fixtures", "minimal-beamer");
const fixtureInput = path.join(fixtureRoot, "input.md");
const fixtureManifest = JSON.parse(fs.readFileSync(path.join(fixtureRoot, "output", "asset_manifest.json"), "utf8"));

test("blocking status vocabulary is explicit", () => {
  assert.equal(BLOCKING_STATUS_RE.test("planned"), true);
  assert.equal(BLOCKING_STATUS_RE.test("covered"), false);
});

test("TeX errors and warnings are recorded separately", () => {
  const log = "Package hyperref Warning: rerun\n! Undefined control sequence\nUnderfull \\hbox";
  assert.equal(parseLatexProblems(log).length, 1);
  assert.equal(parseLatexWarnings(log).length, 2);
});

test("fixture manifest is bound to the source bytes", () => {
  assert.equal(sha256File(fixtureInput), fixtureManifest.source_sha256);
});

test("repository verifier can run without compiling a deck", () => {
  const report = verifyRepository({ runSmoke: false });
  assert.equal(report.status, "pass", JSON.stringify(report.failures, null, 2));
});

test("missing output arguments become a blocking report instead of cwd validation", () => {
  const report = verifyOutputDirectory({ sourcePath: fixtureInput });
  assert.equal(report.status, "fail");
  assert.equal(report.failures[0].id, "output-directory");
});

test("notation scanner is import-safe and exports its deterministic function", () => {
  assert.equal(typeof scanAndFix, "function");
});

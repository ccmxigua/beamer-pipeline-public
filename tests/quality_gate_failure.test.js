"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const {
  compileInTemporaryDirectory,
  disposeCompileResult,
  verifyOutputDirectory,
  verifyRepository,
} = require("../scripts/quality_gate");

const fixtureRoot = path.join(__dirname, "fixtures", "minimal-beamer");
const sourceFixture = path.join(fixtureRoot, "input.md");
let testRoot;
let baselineOutput;
let baselineSource;
const NO_COMPILE = process.env.BEAMER_VERIFY_NO_COMPILE === "1";
const SKIP_PDF_TESTS = NO_COMPILE && !fs.existsSync(path.join(fixtureRoot, "output", "main.pdf"));

function copyJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function makeCase(name) {
  const caseRoot = path.join(testRoot, name);
  const outputDirectory = path.join(caseRoot, "output");
  fs.mkdirSync(caseRoot, { recursive: true });
  fs.cpSync(baselineOutput, outputDirectory, { recursive: true });
  fs.copyFileSync(baselineSource, path.join(caseRoot, "input.md"));
  return { caseRoot, outputDirectory, sourcePath: path.join(caseRoot, "input.md") };
}

function runCase(name, mutate, options = {}) {
  const context = makeCase(name);
  mutate(context);
  return verifyOutputDirectory({
    outDirectory: context.outputDirectory,
    sourcePath: context.sourcePath,
    expectedRequired: true,
    compile: options.compile !== false && !NO_COMPILE,
    latexCommand: options.latexCommand || "latexmk",
  });
}

function failureIds(report) {
  return report.failures.map((failure) => failure.id);
}

test.before(() => {
  testRoot = fs.mkdtempSync(path.join(os.tmpdir(), "beamer-quality-failures-"));
  baselineOutput = path.join(testRoot, "baseline-output");
  baselineSource = path.join(testRoot, "baseline-input.md");
  fs.cpSync(path.join(fixtureRoot, "output"), baselineOutput, { recursive: true });
  fs.copyFileSync(sourceFixture, baselineSource);

  if (NO_COMPILE) return;

  const compileResult = compileInTemporaryDirectory(baselineOutput, "latexmk");
  assert.equal(compileResult.ok, true, compileResult.error || compileResult.log);
  fs.copyFileSync(compileResult.pdfPath, path.join(baselineOutput, "main.pdf"));
  disposeCompileResult(compileResult);
});

test.after(() => {
  if (testRoot && fs.existsSync(testRoot)) fs.rmSync(testRoot, { recursive: true, force: true });
});

test("planned equation coverage is blocking", () => {
  const report = runCase("planned-equation", ({ outputDirectory }) => {
    const slidesPath = path.join(outputDirectory, "slides.json");
    const slides = copyJson(slidesPath);
    slides.equation_coverage[0].status = "planned";
    writeJson(slidesPath, slides);
  }, { compile: false });
  assert.equal(report.status, "fail");
  assert.ok(failureIds(report).includes("equation-coverage"));
});

test("coverage cannot undercount the source inventory", () => {
  const report = runCase("undercounted-equation", ({ outputDirectory }) => {
    const analysisPath = path.join(outputDirectory, "analysis.json");
    const analysis = copyJson(analysisPath);
    analysis.equations.push({
      source_label: "Eq. (2)",
      equation_numbers: ["2"],
      latex: "y_t = x_t + 1",
    });
    writeJson(analysisPath, analysis);
  }, { compile: false });
  assert.equal(report.status, "fail");
  assert.ok(failureIds(report).includes("equation-coverage"));
});

test("missing notation first-use definition is blocking", () => {
  const report = runCase("missing-notation-first-use", ({ outputDirectory }) => {
    const slidesPath = path.join(outputDirectory, "slides.json");
    const slides = copyJson(slidesPath);
    slides.notation_coverage[0].first_defined_slide_ids = [];
    writeJson(slidesPath, slides);
  }, { compile: false });
  assert.equal(report.status, "fail");
  assert.ok(failureIds(report).includes("notation-first-use"));
});

test("instruction leaks are blocking and repair remains dry-run", () => {
  const report = runCase("instruction-leak", ({ outputDirectory }) => {
    const texPath = path.join(outputDirectory, "main.tex");
    const tex = fs.readFileSync(texPath, "utf8").replace(
      "\\item Route map: problem, method, conclusion preview.",
      "\\item 这页负责内部检查。",
    );
    fs.writeFileSync(texPath, tex, "utf8");
  }, { compile: false });
  assert.equal(report.status, "fail");
  assert.ok(failureIds(report).includes("instruction-leak-scanner"));
});

test("strategy placeholders are blocking", () => {
  const report = runCase("strategy-placeholder", ({ outputDirectory }) => {
    const slidesPath = path.join(outputDirectory, "slides.json");
    const slides = copyJson(slidesPath);
    slides.slides[0].overlay_strategy = "planned";
    writeJson(slidesPath, slides);
  }, { compile: false });
  assert.equal(report.status, "fail");
  assert.ok(failureIds(report).includes("strategy-placeholder-scanner"));
});

test("source hash mismatch is blocking", () => {
  const report = runCase("source-hash", ({ sourcePath }) => {
    fs.appendFileSync(sourcePath, "\nchanged source bytes\n", "utf8");
  }, { compile: false });
  assert.equal(report.status, "fail");
  assert.ok(failureIds(report).includes("source-identity"));
});

test("old or incomplete generation stage is blocking", () => {
  const report = runCase("old-generation-stage", ({ outputDirectory }) => {
    const statePath = path.join(outputDirectory, "beamer_pipeline_state.json");
    const state = copyJson(statePath);
    state.current_phase = 6;
    state.generation_stage = "review_and_auto_rework";
    writeJson(statePath, state);
  }, { compile: false });
  assert.equal(report.status, "fail");
  assert.ok(failureIds(report).includes("pipeline-stage"));
});

test("final output requires every successful pipeline phase", () => {
  const report = runCase("missing-phase-history", ({ outputDirectory }) => {
    const statePath = path.join(outputDirectory, "beamer_pipeline_state.json");
    const state = copyJson(statePath);
    state.completed = state.completed.filter((entry) => entry.phase !== 3);
    writeJson(statePath, state);
  }, { compile: false });
  assert.equal(report.status, "fail");
  assert.ok(failureIds(report).includes("pipeline-stage"));
});

test("missing or stale PDF is blocking", { skip: SKIP_PDF_TESTS }, () => {
  const missingPdf = runCase("missing-pdf", ({ outputDirectory }) => {
    fs.unlinkSync(path.join(outputDirectory, "main.pdf"));
  }, { compile: false });
  assert.equal(missingPdf.status, "fail");
  assert.ok(failureIds(missingPdf).includes("required-artifacts"));
  assert.ok(failureIds(missingPdf).includes("pdf-readable"));

  const stalePdf = runCase("stale-pdf", ({ outputDirectory }) => {
    const texPath = path.join(outputDirectory, "main.tex");
    const future = new Date(Date.now() + 60_000);
    fs.utimesSync(texPath, future, future);
  }, { compile: false });
  assert.equal(stalePdf.status, "fail");
  assert.ok(failureIds(stalePdf).includes("pdf-freshness"));
});

test("LaTeX errors are blocking and leave the canonical output untouched", { skip: NO_COMPILE }, () => {
  const report = runCase("latex-error", ({ outputDirectory }) => {
    const texPath = path.join(outputDirectory, "main.tex");
    const tex = fs.readFileSync(texPath, "utf8").replace("\\end{document}", "\\undefinedFixtureCommand\n\\end{document}");
    fs.writeFileSync(texPath, tex, "utf8");
  });
  assert.equal(report.status, "fail");
  assert.ok(failureIds(report).includes("latex-compile"));
  assert.match(fs.readFileSync(path.join(baselineOutput, "main.tex"), "utf8"), /Deterministic Fixture/);
});

test("expected PDF markers are blocking", { skip: SKIP_PDF_TESTS }, () => {
  const report = runCase("missing-marker", ({ outputDirectory }) => {
    const expectedPath = path.join(outputDirectory, "expected.json");
    const expected = copyJson(expectedPath);
    expected.pdf_markers.push("MUST_NOT_EXIST");
    writeJson(expectedPath, expected);
  }, { compile: false });
  assert.equal(report.status, "fail");
  assert.ok(failureIds(report).includes("expected-markers"));
});

test("repository gate catches JavaScript syntax errors", () => {
  const isolatedRoot = fs.mkdtempSync(path.join(os.tmpdir(), "beamer-repo-syntax-"));
  try {
    fs.cpSync(path.join(__dirname, ".."), isolatedRoot, {
      recursive: true,
      filter: (candidate) => path.basename(candidate) !== ".git",
    });
    fs.writeFileSync(path.join(isolatedRoot, "scripts", "temporary-syntax-error.js"), "const = invalid;\n", "utf8");
    const report = verifyRepository({ repoRoot: isolatedRoot, runSmoke: false });
    assert.equal(report.status, "fail");
    assert.ok(failureIds(report).includes("node-syntax"));
  } finally {
    fs.rmSync(isolatedRoot, { recursive: true, force: true });
  }
});

test("repository gate catches a broken smoke runner", () => {
  const isolatedRoot = fs.mkdtempSync(path.join(os.tmpdir(), "beamer-repo-smoke-"));
  try {
    fs.cpSync(path.join(__dirname, ".."), isolatedRoot, {
      recursive: true,
      filter: (candidate) => path.basename(candidate) !== ".git",
    });
    fs.appendFileSync(path.join(isolatedRoot, "scripts", "run_beamer_public.js"), "\nconst = invalid;\n", "utf8");
    const report = verifyRepository({ repoRoot: isolatedRoot, runSmoke: true });
    assert.equal(report.status, "fail");
    assert.ok(failureIds(report).includes("node-syntax"));
    assert.ok(failureIds(report).includes("smoke"));
  } finally {
    fs.rmSync(isolatedRoot, { recursive: true, force: true });
  }
});

test("versioned pre-commit hook blocks a staged JavaScript syntax error", () => {
  const isolatedRoot = fs.mkdtempSync(path.join(os.tmpdir(), "beamer-hook-syntax-"));
  try {
    fs.cpSync(path.join(__dirname, ".."), isolatedRoot, {
      recursive: true,
      filter: (candidate) => path.basename(candidate) !== ".git",
    });
    fs.writeFileSync(path.join(isolatedRoot, "scripts", "temporary-hook-error.js"), "const = invalid;\n", "utf8");
    assert.equal(spawnSync("git", ["init", "-q"], { cwd: isolatedRoot }).status, 0);
    assert.equal(spawnSync("git", ["add", "."], { cwd: isolatedRoot }).status, 0);
    const hook = spawnSync("sh", [path.join(isolatedRoot, ".githooks", "pre-commit")], {
      cwd: isolatedRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 120000,
    });
    assert.notEqual(hook.status, 0, `${hook.stdout}\n${hook.stderr}`);
  } finally {
    fs.rmSync(isolatedRoot, { recursive: true, force: true });
  }
});

test("versioned pre-push hook blocks a fixture regression", () => {
  const isolatedRoot = fs.mkdtempSync(path.join(os.tmpdir(), "beamer-hook-fixture-"));
  try {
    fs.cpSync(path.join(__dirname, ".."), isolatedRoot, {
      recursive: true,
      filter: (candidate) => path.basename(candidate) !== ".git",
    });
    const slidesPath = path.join(isolatedRoot, "tests", "fixtures", "minimal-beamer", "output", "slides.json");
    const slides = copyJson(slidesPath);
    slides.equation_coverage[0].status = "planned";
    writeJson(slidesPath, slides);
    assert.equal(spawnSync("git", ["init", "-q"], { cwd: isolatedRoot }).status, 0);
    const hook = spawnSync("sh", [path.join(isolatedRoot, ".githooks", "pre-push")], {
      cwd: isolatedRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 180000,
    });
    assert.notEqual(hook.status, 0, `${hook.stdout}\n${hook.stderr}`);
  } finally {
    fs.rmSync(isolatedRoot, { recursive: true, force: true });
  }
});

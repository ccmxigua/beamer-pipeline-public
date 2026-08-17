#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  compileInTemporaryDirectory,
  disposeCompileResult,
  verifyOutputDirectory,
} = require("./quality_gate");

const FIXTURE_ROOT = path.join(__dirname, "..", "tests", "fixtures", "minimal-beamer");

function copyFixtureToTemporaryDirectory() {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "beamer-fixture-"));
  const outputDirectory = path.join(temporaryDirectory, "output");
  fs.cpSync(path.join(FIXTURE_ROOT, "output"), outputDirectory, { recursive: true });
  return { temporaryDirectory, sourcePath: path.join(FIXTURE_ROOT, "input.md"), expectedPath: path.join(outputDirectory, "expected.json"), outputDirectory };
}

function verifyFixture(options = {}) {
  if (!fs.existsSync(FIXTURE_ROOT)) throw new Error(`fixture not found: ${FIXTURE_ROOT}`);
  const useCommittedOutput = options.compile === false;
  let context = null;
  let compileResult = null;
  try {
    context = useCommittedOutput
      ? { sourcePath: path.join(FIXTURE_ROOT, "input.md"), expectedPath: path.join(FIXTURE_ROOT, "output", "expected.json"), outputDirectory: path.join(FIXTURE_ROOT, "output") }
      : copyFixtureToTemporaryDirectory();

    if (!useCommittedOutput) {
      compileResult = compileInTemporaryDirectory(context.outputDirectory, options.latexCommand || "latexmk");
      if (!compileResult.ok) {
        return {
          version: 1,
          status: "fail",
          fixture: FIXTURE_ROOT,
          checks: [{ id: "fixture-compile", status: "fail", blocking: true, details: compileResult.error || compileResult.log || "fixture compilation failed" }],
          failures: [{ id: "fixture-compile", status: "fail", blocking: true, details: compileResult.error || compileResult.log || "fixture compilation failed" }],
          warnings: [],
          environment_missing: compileResult.unavailable ? [compileResult.error] : [],
        };
      }
      fs.copyFileSync(compileResult.pdfPath, path.join(context.outputDirectory, "main.pdf"));
    }

    const report = verifyOutputDirectory({
      outDirectory: context.outputDirectory,
      sourcePath: context.sourcePath,
      expectedPath: context.expectedPath,
      expectedRequired: true,
      compile: false,
      artifactDirectory: options.artifactDirectory,
    });
    let artifactPdfPath = "";
    if (compileResult && options.artifactDirectory) {
      const artifactDirectory = path.resolve(options.artifactDirectory);
      fs.mkdirSync(artifactDirectory, { recursive: true });
      fs.writeFileSync(path.join(artifactDirectory, "latex.log"), compileResult.log || "", "utf8");
      artifactPdfPath = path.join(artifactDirectory, "main.pdf");
      fs.copyFileSync(path.join(context.outputDirectory, "main.pdf"), artifactPdfPath);
    }
    if (!useCommittedOutput && report.pdf) {
      report.fixture_output = "tests/fixtures/minimal-beamer/output";
      report.pdf.checked_path = report.pdf.path;
      report.pdf.path = artifactPdfPath || null;
      report.pdf.ephemeral = !artifactPdfPath;
      report.out_directory = null;
    }
    return report;
  } finally {
    if (compileResult) disposeCompileResult(compileResult);
    if (context?.temporaryDirectory && fs.existsSync(context.temporaryDirectory)) {
      fs.rmSync(context.temporaryDirectory, { recursive: true, force: true });
    }
  }
}

function usage(message = "") {
  if (message) process.stderr.write(`${message}\n\n`);
  process.stderr.write("usage: node scripts/verify_fixture.js [--no-compile] [--report <path>] [--artifact-dir <path>] [--latex-cmd <command>]\n");
}

function parseArgs(argv) {
  const options = { compile: true, reportPath: "", artifactDirectory: "", latexCommand: "latexmk" };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const readNext = () => {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error(`${arg} requires a value`);
      index += 1;
      return value;
    };
    if (arg === "--no-compile") options.compile = false;
    else if (arg === "--report") options.reportPath = readNext();
    else if (arg === "--artifact-dir") options.artifactDirectory = readNext();
    else if (arg === "--latex-cmd") options.latexCommand = readNext();
    else if (arg === "--help" || arg === "-h") {
      usage();
      process.exit(0);
    } else throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

function writeReport(report, reportPath) {
  if (!reportPath) return;
  const resolved = path.resolve(reportPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, `${JSON.stringify(report, null, 2)}\n`, "utf8");
}

function printReport(report) {
  for (const check of report.checks || []) {
    const details = typeof check.details === "string" ? check.details : JSON.stringify(check.details);
    process.stdout.write(`[${check.status.toUpperCase()}] ${check.id}: ${details}\n`);
  }
  process.stdout.write(`verify:fixture ${report.status.toUpperCase()}\n`);
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    usage(error.message);
    process.exitCode = 2;
    return;
  }
  let report;
  try {
    report = verifyFixture(options);
  } catch (error) {
    process.stderr.write(`${error.stack || error.message}\n`);
    process.exitCode = 2;
    return;
  }
  writeReport(report, options.reportPath);
  printReport(report);
  if (report.environment_missing?.length > 0) process.exitCode = 2;
  else process.exitCode = report.status === "pass" ? 0 : 1;
}

if (require.main === module) main();

module.exports = { FIXTURE_ROOT, verifyFixture };

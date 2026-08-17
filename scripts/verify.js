#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { verifyFixture } = require("./verify_fixture");
const { verifyRepository } = require("./quality_gate");

const REPO_ROOT = path.resolve(__dirname, "..");

function usage(message = "") {
  if (message) process.stderr.write(`${message}\n\n`);
  process.stderr.write("usage: node scripts/verify.js [--report <path>] [--no-compile]\n");
}

function parseArgs(argv) {
  const options = { reportPath: "", compile: true };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--report") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error("--report requires a path");
      options.reportPath = value;
      index += 1;
    } else if (arg === "--no-compile") {
      options.compile = false;
    } else if (arg === "--help" || arg === "-h") {
      usage();
      process.exit(0);
    } else throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

function tail(value, max = 4000) {
  const text = String(value || "");
  return text.length <= max ? text : text.slice(-max);
}

function runTests({ compile = true } = {}) {
  const testFiles = fs.readdirSync(path.join(REPO_ROOT, "tests"))
    .filter((name) => name.endsWith(".test.js"))
    .sort()
    .map((name) => path.join("tests", name));
  const result = spawnSync(process.execPath, ["--test", ...testFiles], {
    cwd: REPO_ROOT,
    env: { ...process.env, BEAMER_VERIFY_NO_COMPILE: compile ? "0" : "1" },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 300000,
    maxBuffer: 20 * 1024 * 1024,
  });
  return {
    status: !result.error && result.status === 0 ? "pass" : "fail",
    exit_code: result.status,
    error: result.error ? result.error.message : "",
    stdout_tail: tail(result.stdout),
    stderr_tail: tail(result.stderr),
  };
}

function writeReport(report, reportPath) {
  if (!reportPath) return;
  const resolved = path.resolve(reportPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, `${JSON.stringify(report, null, 2)}\n`, "utf8");
}

function printSummary(report) {
  process.stdout.write(`[${report.tests.status.toUpperCase()}] tests\n`);
  process.stdout.write(`[${report.repository.status.toUpperCase()}] verify:repo\n`);
  process.stdout.write(`[${report.fixture.status.toUpperCase()}] verify:fixture\n`);
  process.stdout.write(`verify ${report.status.toUpperCase()}\n`);
  if (report.tests.status === "fail") {
    if (report.tests.stdout_tail) process.stdout.write(`${report.tests.stdout_tail}\n`);
    if (report.tests.stderr_tail) process.stderr.write(`${report.tests.stderr_tail}\n`);
  }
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

  const tests = runTests({ compile: options.compile });
  const repository = verifyRepository();
  let fixture;
  try {
    fixture = verifyFixture({ compile: options.compile });
  } catch (error) {
    fixture = {
      status: "fail",
      environment_missing: [],
      failures: [{ id: "fixture-runtime", status: "fail", blocking: true, details: error.message }],
      error: error.stack || error.message,
    };
  }
  const report = {
    version: 1,
    status: tests.status === "pass" && repository.status === "pass" && fixture.status === "pass" ? "pass" : "fail",
    tests,
    repository,
    fixture,
    environment_missing: [...new Set([...(fixture.environment_missing || [])])],
  };
  writeReport(report, options.reportPath);
  printSummary(report);
  if (report.environment_missing.length > 0 || repository.checks.some((check) => check.id === "node-version" && check.status === "fail")) process.exitCode = 2;
  else process.exitCode = report.status === "pass" ? 0 : 1;
}

main();

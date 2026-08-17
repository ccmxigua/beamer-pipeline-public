#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { verifyRepository } = require("./quality_gate");

function usage(message = "") {
  if (message) process.stderr.write(`${message}\n\n`);
  process.stderr.write("usage: node scripts/verify_repo.js [--report <path>] [--no-smoke]\n");
}

function parseArgs(argv) {
  const options = { reportPath: "", runSmoke: true };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--report") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error("--report requires a path");
      options.reportPath = value;
      index += 1;
    } else if (arg === "--no-smoke") {
      options.runSmoke = false;
    } else if (arg === "--help" || arg === "-h") {
      usage();
      process.exit(0);
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return options;
}

function writeReport(report, reportPath) {
  if (!reportPath) return;
  const resolved = path.resolve(reportPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, `${JSON.stringify(report, null, 2)}\n`, "utf8");
}

function detailText(details) {
  if (typeof details === "string") return details;
  return JSON.stringify(details);
}

function printReport(report) {
  for (const check of report.checks) {
    process.stdout.write(`[${check.status.toUpperCase()}] ${check.id}: ${detailText(check.details)}\n`);
  }
  process.stdout.write(`verify:repo ${report.status.toUpperCase()}\n`);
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

  const report = verifyRepository({ runSmoke: options.runSmoke });
  writeReport(report, options.reportPath);
  printReport(report);
  if (report.checks.some((check) => check.id === "node-version" && check.status === "fail")) process.exitCode = 2;
  else process.exitCode = report.status === "pass" ? 0 : 1;
}

main();

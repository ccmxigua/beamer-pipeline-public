#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { verifyOutputDirectory } = require("./quality_gate");

function usage(message = "") {
  if (message) process.stderr.write(`${message}\n\n`);
  process.stderr.write("usage: node scripts/verify_output.js --out <output-dir> --source <source-file> [--expected <path>] [--report <path>] [--artifact-dir <path>] [--latex-cmd <command>] [--no-compile]\n");
}

function parseArgs(argv) {
  const options = { out: "", source: "", expected: "", report: "", artifactDir: "", latexCommand: "latexmk", compile: true };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const readNext = () => {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error(`${arg} requires a value`);
      index += 1;
      return value;
    };
    if (arg === "--out") options.out = readNext();
    else if (arg === "--source") options.source = readNext();
    else if (arg === "--expected") options.expected = readNext();
    else if (arg === "--report") options.report = readNext();
    else if (arg === "--artifact-dir") options.artifactDir = readNext();
    else if (arg === "--latex-cmd") options.latexCommand = readNext();
    else if (arg === "--no-compile") options.compile = false;
    else if (arg === "--help" || arg === "-h") {
      usage();
      process.exit(0);
    } else throw new Error(`unknown argument: ${arg}`);
  }
  if (!options.out || !options.source) throw new Error("--out and --source are required");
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
  process.stdout.write(`verify:output ${report.status.toUpperCase()}\n`);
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

  const report = verifyOutputDirectory({
    outDirectory: path.resolve(options.out),
    sourcePath: path.resolve(options.source),
    expectedPath: options.expected ? path.resolve(options.expected) : undefined,
    expectedRequired: Boolean(options.expected),
    artifactDirectory: options.artifactDir ? path.resolve(options.artifactDir) : undefined,
    latexCommand: options.latexCommand,
    compile: options.compile,
  });
  writeReport(report, options.report);
  printReport(report);
  if (report.environment_missing?.length > 0) process.exitCode = 2;
  else process.exitCode = report.status === "pass" ? 0 : 1;
}

main();

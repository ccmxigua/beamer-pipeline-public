"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");

const { scanEquationCoverage } = require("./deck_equation_coverage_scanner");
const { repairInstructionLeaks } = require("./deck_instruction_leak_repair");
const { repairNotationCoverage } = require("./deck_notation_coverage_repair");
const { repairStrategyPlaceholders } = require("./deck_strategy_placeholder_repair");
const {
  beamerMainTexLanguageAndLatexLeakDiagnostics,
  beamerMainTexLanguageAndLatexLeakWarnings,
  extractPdfTextIfAvailable,
  paragraphLedgerLanguageDiagnostics,
  renderedTextLatexLeakDiagnostics,
} = require("./deck_language_render_guards");

const PACKAGE_PATH = path.join(__dirname, "..", "package.json");
const PACKAGE = JSON.parse(fs.readFileSync(PACKAGE_PATH, "utf8"));
const BLOCKING_STATUS_RE = /^(planned|blocked|missing|partial)$/i;
const INTERNAL_TEXT_RE = /(?:core_message|source_paragraph_ids|paragraph_ledger|这页负责|服务于未读论文听众|来源段落)/i;
const TEMP_OUTPUT_RE = /\.(?:aux|fdb_latexmk|fls|log|nav|out|snm|synctex\.gz|toc|xdv)$/i;
const REQUIRED_OUTPUT_FILES = [
  "analysis.json",
  "slides.json",
  "main.tex",
  "main.pdf",
  "README.md",
  "asset_manifest.json",
  "beamer_pipeline_state.json",
];

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function commandExists(command, probeArgs = ["--version"]) {
  const result = spawnSync(command, probeArgs, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 10000,
  });
  return !result.error && result.status === 0;
}

function commandBasename(command) {
  return path.basename(String(command || "")).toLowerCase();
}

function addCheck(report, id, status, details, blocking = status === "fail") {
  const check = { id, status, blocking, details };
  report.checks.push(check);
  if (status === "fail" && blocking) report.failures.push(check);
  if (status === "warning") report.warnings.push(check);
  return check;
}

function updateReportStatus(report) {
  report.status = report.failures.length > 0 ? "fail" : "pass";
  return report;
}

function safeReadJson(report, filePath, id) {
  try {
    return readJson(filePath);
  } catch (error) {
    addCheck(report, id, "fail", `invalid JSON: ${error.message}`);
    return null;
  }
}

function arrayAt(value, keys) {
  for (const key of keys) {
    if (Array.isArray(value?.[key])) return value[key];
  }
  return null;
}

function coverageValue(doc, keys) {
  for (const key of keys) {
    if (Array.isArray(doc?.[key])) return doc[key];
    if (isPlainObject(doc?.[key])) return doc[key];
  }
  return null;
}

function coverageEntries(value) {
  if (Array.isArray(value)) return value;
  if (isPlainObject(value)) {
    if (Array.isArray(value.entries)) return value.entries;
    if (Array.isArray(value.items)) return value.items;
    return [value];
  }
  return [];
}

function identityTokens(entry) {
  const fields = [
    "id",
    "source_label",
    "label",
    "name",
    "title",
    "equation_id",
    "equation_label",
    "equation_numbers",
    "numbers",
    "number",
    "figure_id",
    "table_id",
    "statement_id",
    "asset_id",
    "path",
    "order",
  ];
  const tokens = new Set();
  for (const field of fields) {
    const value = entry?.[field];
    const values = Array.isArray(value) ? value : [value];
    for (const item of values) {
      if (item === null || item === undefined || isPlainObject(item)) continue;
      const normalized = String(item).trim().toLowerCase().replace(/\s+/g, " ");
      if (normalized) tokens.add(normalized);
    }
  }
  return tokens;
}

function intersectingIdentityEntries(inventory, entries) {
  const inventoryTokens = inventory.map(identityTokens);
  const coverageTokens = entries.map(identityTokens);
  if (!inventoryTokens.every((tokens) => tokens.size > 0) || !coverageTokens.every((tokens) => tokens.size > 0)) return [];
  return inventory.filter((item, index) => !coverageTokens.some((tokens) => (
    [...inventoryTokens[index]].some((token) => tokens.has(token))
  )));
}

function unresolvedEntries(entries) {
  return entries.filter((entry) => BLOCKING_STATUS_RE.test(String(entry?.status || "")));
}

function nonEmptyIds(entry, keys) {
  for (const key of keys) {
    if (Array.isArray(entry?.[key]) && entry[key].length > 0) return entry[key];
  }
  return [];
}

function hasZeroInventory(value) {
  if (Array.isArray(value)) return value.length === 0;
  if (!isPlainObject(value)) return false;
  return /^(?:zero|empty|none|no)[_-]?inventory$/i.test(String(value.status || ""))
    || value.count === 0
    || value.total === 0;
}

function copyTree(source, destination) {
  fs.cpSync(source, destination, {
    recursive: true,
    filter: (candidate) => {
      const relative = path.relative(source, candidate);
      if (!relative) return true;
      const parts = relative.split(path.sep);
      const basename = path.basename(candidate);
      if (parts.includes("_asset_cache") || parts.includes(".git")) return false;
      if (basename === "main.pdf" || basename === "beamer-verify-report.json") return false;
      if (TEMP_OUTPUT_RE.test(basename)) return false;
      return true;
    },
  });
}

function compileInTemporaryDirectory(outputDirectory, latexCommand = "latexmk") {
  if (!commandExists(latexCommand)) {
    return {
      ok: false,
      unavailable: true,
      command: latexCommand,
      error: `${latexCommand} is not available`,
    };
  }

  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "beamer-pipeline-verify-"));
  const compileDirectory = path.join(temporaryDirectory, "output");
  fs.mkdirSync(compileDirectory, { recursive: true });
  copyTree(outputDirectory, compileDirectory);

  const args = commandBasename(latexCommand).startsWith("latexmk")
    ? ["-pdf", "-xelatex", "-interaction=nonstopmode", "-halt-on-error", "main.tex"]
    : ["main.tex"];
  const result = spawnSync(latexCommand, args, {
    cwd: compileDirectory,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 180000,
    maxBuffer: 20 * 1024 * 1024,
  });
  const logPath = path.join(compileDirectory, "main.log");
  const log = [result.stdout || "", result.stderr || "", fs.existsSync(logPath) ? fs.readFileSync(logPath, "utf8") : ""]
    .filter(Boolean)
    .join("\n");

  return {
    ok: !result.error && result.status === 0 && fs.existsSync(path.join(compileDirectory, "main.pdf")),
    unavailable: false,
    command: `${latexCommand} ${args.join(" ")}`,
    status: result.status,
    error: result.error ? result.error.message : "",
    log,
    pdfPath: path.join(compileDirectory, "main.pdf"),
    temporaryDirectory,
    compileDirectory,
  };
}

function disposeCompileResult(result) {
  if (result?.temporaryDirectory && fs.existsSync(result.temporaryDirectory)) {
    fs.rmSync(result.temporaryDirectory, { recursive: true, force: true });
  }
}

function pdfInfo(pdfPath) {
  if (!commandExists("pdfinfo", ["-v"])) return { unavailable: true, error: "pdfinfo is not available" };
  const result = spawnSync("pdfinfo", [pdfPath], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 10000,
  });
  if (result.error || result.status !== 0) return null;
  const pages = String(result.stdout || "").match(/^Pages:\s*(\d+)$/m);
  const size = fs.statSync(pdfPath).size;
  return { pages: pages ? Number(pages[1]) : null, bytes: size };
}

function pdfToolsAvailable() {
  return {
    pdfinfo: commandExists("pdfinfo", ["-v"]),
    // Poppler's pdftotext does not accept `--version`; it treats it as an
    // input filename. Use its portable short version flag instead.
    pdftotext: commandExists("pdftotext", ["-v"]),
  };
}

function parseLatexProblems(log) {
  const source = String(log || "");
  return source.split(/\r?\n/).filter((line) => (
    /(?:^! |Fatal error|Emergency stop|Undefined control sequence|Missing character|undefined references?|undefined citations?)/i.test(line)
  ));
}

function parseLatexWarnings(log) {
  const source = String(log || "");
  return source.split(/\r?\n/).filter((line) => (
    /(?:Warning:|Overfull \\[hv]box|Underfull \\[hv]box|Rerun to get|missing or unavailable character)/i.test(line)
  ));
}

function checkExpectedMarkers(report, expected, pdfText, slidesDoc) {
  if (!expected) {
    addCheck(report, "expected-markers", "skipped", "no expected.json supplied", false);
    return;
  }

  const invalidFields = ["pdf_markers", "slide_markers", "forbidden_pdf_markers"]
    .filter((field) => !Array.isArray(expected[field]));
  if (invalidFields.length > 0) {
    addCheck(report, "expected-markers", "fail", { invalid_fields: invalidFields });
    return;
  }

  const serializedSlides = JSON.stringify(slidesDoc || {});
  const pdfMarkers = Array.isArray(expected.pdf_markers) ? expected.pdf_markers : [];
  const slideMarkers = Array.isArray(expected.slide_markers) ? expected.slide_markers : [];
  const forbiddenMarkers = Array.isArray(expected.forbidden_pdf_markers) ? expected.forbidden_pdf_markers : [];
  const missingPdf = pdfMarkers.filter((marker) => !String(pdfText || "").includes(String(marker)));
  const missingSlides = slideMarkers.filter((marker) => !serializedSlides.includes(String(marker)));
  const leaked = forbiddenMarkers.filter((marker) => String(pdfText || "").includes(String(marker)));

  if (missingPdf.length > 0 || missingSlides.length > 0 || leaked.length > 0) {
    addCheck(report, "expected-markers", "fail", { missing_pdf_markers: missingPdf, missing_slide_markers: missingSlides, forbidden_pdf_markers: leaked });
  } else {
    addCheck(report, "expected-markers", "pass", { pdf_markers: pdfMarkers.length, slide_markers: slideMarkers.length });
  }
}

function checkCoverage(report, analysis, slides) {
  const coverageSpecs = [
    {
      name: "equation",
      inventoryKeys: ["equations", "equation_inventory", "formula_inventory", "formulae"],
      coverageKeys: ["equation_coverage"],
      idKeys: ["slide_ids", "slides"],
    },
    {
      name: "figure",
      inventoryKeys: ["figures", "figure_inventory", "source_figures"],
      coverageKeys: ["figure_coverage"],
      idKeys: ["slide_ids", "slides"],
    },
    {
      name: "table",
      inventoryKeys: ["tables", "table_inventory", "source_tables"],
      coverageKeys: ["table_coverage"],
      idKeys: ["slide_ids", "slides"],
    },
    {
      name: "formal_statement",
      inventoryKeys: ["formal_statements", "formal_statement_inventory", "theorems", "definitions", "assumptions"],
      coverageKeys: ["formal_statement_coverage", "formal_statements_coverage"],
      idKeys: ["slide_ids", "slides"],
    },
  ];

  for (const spec of coverageSpecs) {
    const inventory = arrayAt(analysis, spec.inventoryKeys) || arrayAt(slides, spec.inventoryKeys) || [];
    const coverage = coverageValue(slides, spec.coverageKeys) ?? coverageValue(analysis, spec.coverageKeys);
    const entries = coverageEntries(coverage);

    const underrepresented = inventory.length > entries.length;
    const unmatched = underrepresented ? inventory.slice(entries.length) : intersectingIdentityEntries(inventory, entries);
    if (inventory.length > 0 && hasZeroInventory(coverage)) {
      addCheck(report, `${spec.name}-coverage`, "fail", `inventory contains ${inventory.length} entries but coverage declares zero inventory`);
      continue;
    }

    if (underrepresented || unmatched.length > 0) {
      addCheck(report, `${spec.name}-coverage`, "fail", {
        inventory_count: inventory.length,
        coverage_count: entries.length,
        missing_inventory: unmatched.map((entry) => entry.source_label || entry.label || entry.id || entry.name || "unknown"),
      });
      continue;
    }

    if (inventory.length === 0 && coverage === null) {
      addCheck(report, `${spec.name}-coverage`, "fail", "no inventory or explicit zero-inventory coverage field was supplied");
      continue;
    }

    const unresolved = unresolvedEntries(entries);
    const missingIds = entries.filter((entry) => !hasZeroInventory(coverage) && nonEmptyIds(entry, spec.idKeys).length === 0);
    if (unresolved.length > 0 || missingIds.length > 0) {
      addCheck(report, `${spec.name}-coverage`, "fail", {
        unresolved: unresolved.map((entry) => ({ status: entry.status, label: entry.source_label || entry.label || entry.id || "unknown" })),
        missing_slide_ids: missingIds.map((entry) => entry.source_label || entry.label || entry.id || "unknown"),
      });
    } else {
      addCheck(report, `${spec.name}-coverage`, "pass", { inventory: inventory.length, coverage: entries.length, zero_inventory: hasZeroInventory(coverage) });
    }
  }

  const notation = coverageEntries(coverageValue(slides, ["notation_coverage"]) ?? coverageValue(analysis, ["notation_coverage"]));
  const notationProblems = notation.filter((entry) => (
    BLOCKING_STATUS_RE.test(String(entry?.status || ""))
    || nonEmptyIds(entry, ["first_defined_slide_ids", "first_use_slide_ids"]).length === 0
    || entry?.defined_on_first_visible_use !== true
  ));
  if (notationProblems.length > 0) {
    addCheck(report, "notation-first-use", "fail", notationProblems.map((entry) => ({ symbol: entry.symbol, status: entry.status })));
  } else if (notation.length > 0) {
    addCheck(report, "notation-first-use", "pass", { entries: notation.length });
  } else {
    addCheck(report, "notation-first-use", "warning", "no notation_coverage entries supplied", false);
  }
}

function coverageEntriesFor(doc, keys) {
  return coverageEntries(coverageValue(doc, keys));
}

function coverageEntryLabel(entry, fallback = "unknown") {
  return String(entry?.source_label || entry?.label || entry?.id || entry?.symbol || fallback);
}

function referencedSlideIds(entries) {
  return entries.flatMap((entry) => nonEmptyIds(entry, ["slide_ids", "slides", "first_defined_slide_ids", "first_use_slide_ids", "used_slide_ids"]));
}

function checkCrossArtifactConsistency(report, analysis, slides, mainTex) {
  const slideList = Array.isArray(slides?.slides) ? slides.slides : (Array.isArray(slides?.slide_plan) ? slides.slide_plan : []);
  const slideIds = slideList.map((slide) => String(slide?.slide_id || slide?.id || "").trim()).filter(Boolean);
  const duplicateSlideIds = slideIds.filter((id, index) => slideIds.indexOf(id) !== index);
  if (duplicateSlideIds.length > 0) {
    addCheck(report, "artifact-consistency", "fail", { duplicate_slide_ids: [...new Set(duplicateSlideIds)] });
  }

  const specs = [
    { name: "equation", keys: ["equation_coverage"] },
    { name: "formal_statement", keys: ["formal_statement_coverage", "formal_statements_coverage"] },
    { name: "figure", keys: ["figure_coverage"] },
    { name: "table", keys: ["table_coverage"] },
    { name: "notation", keys: ["notation_coverage"] },
  ];
  const mismatches = [];
  for (const spec of specs) {
    const analysisEntries = coverageEntriesFor(analysis, spec.keys);
    const slideEntries = coverageEntriesFor(slides, spec.keys);
    const analysisLabels = new Set(analysisEntries.filter((entry) => !hasZeroInventory(entry)).map((entry) => coverageEntryLabel(entry)));
    const slideLabels = new Set(slideEntries.filter((entry) => !hasZeroInventory(entry)).map((entry) => coverageEntryLabel(entry)));
    if (analysisLabels.size > 0 && slideLabels.size > 0) {
      const missingInSlides = [...analysisLabels].filter((label) => !slideLabels.has(label));
      const missingInAnalysis = [...slideLabels].filter((label) => !analysisLabels.has(label));
      if (missingInSlides.length > 0 || missingInAnalysis.length > 0) mismatches.push({ dimension: spec.name, missing_in_slides: missingInSlides, missing_in_analysis: missingInAnalysis });
    }

    const refs = [...referencedSlideIds(analysisEntries), ...referencedSlideIds(slideEntries)];
    const unknownRefs = [...new Set(refs.filter((id) => !slideIds.includes(String(id))))];
    if (unknownRefs.length > 0) mismatches.push({ dimension: spec.name, unknown_slide_ids: unknownRefs });
  }

  if (mainTex) {
    const frameLabels = [...String(mainTex).matchAll(/\\begin\{frame\}[^\n]*?label\s*=\s*([^,\]}\s]+)/g)].map((match) => match[1]);
    const referencedFrames = specs.flatMap((spec) => referencedSlideIds([
      ...coverageEntriesFor(analysis, spec.keys),
      ...coverageEntriesFor(slides, spec.keys),
    ])).map(String);
    const missingFrames = [...new Set(referencedFrames.filter((id) => frameLabels.length > 0 && !frameLabels.includes(id)))];
    if (missingFrames.length > 0) mismatches.push({ missing_frame_labels: missingFrames });
  }

  if (mismatches.length > 0) addCheck(report, "artifact-consistency", "fail", mismatches);
  else addCheck(report, "artifact-consistency", "pass", { slide_ids: slideIds.length, dimensions: specs.length });
}

function verifyOutputDirectory(options = {}) {
  const rawOutDirectory = options.outDirectory || options.outDir || "";
  const outDirectory = rawOutDirectory ? path.resolve(String(rawOutDirectory)) : "";
  const sourcePath = options.sourcePath ? path.resolve(String(options.sourcePath)) : "";
  const expectedPath = options.expectedPath ? path.resolve(String(options.expectedPath)) : path.join(outDirectory, "expected.json");
  const report = {
    version: 1,
    status: "fail",
    out_directory: outDirectory,
    source_file: sourcePath || null,
    runner_version: PACKAGE.version,
    checks: [],
    failures: [],
    warnings: [],
    compile: null,
    pdf: null,
    environment_missing: [],
  };

  if (!rawOutDirectory || !outDirectory || !fs.existsSync(outDirectory) || !fs.statSync(outDirectory).isDirectory()) {
    addCheck(report, "output-directory", "fail", `output directory not found: ${outDirectory}`);
    return updateReportStatus(report);
  }
  addCheck(report, "output-directory", "pass", outDirectory);

  if (!sourcePath || !fs.existsSync(sourcePath)) {
    addCheck(report, "source-file", "fail", `source file not found: ${sourcePath || "<missing>"}`);
  } else {
    addCheck(report, "source-file", "pass", path.basename(sourcePath));
  }

  const missingFiles = REQUIRED_OUTPUT_FILES.filter((name) => !fs.existsSync(path.join(outDirectory, name)));
  const figuresPath = path.join(outDirectory, "figures");
  if (!fs.existsSync(figuresPath) || !fs.statSync(figuresPath).isDirectory()) missingFiles.push("figures/");
  if (missingFiles.length > 0) {
    addCheck(report, "required-artifacts", "fail", missingFiles);
  } else {
    addCheck(report, "required-artifacts", "pass", REQUIRED_OUTPUT_FILES.concat("figures/").length);
  }

  const analysisPath = path.join(outDirectory, "analysis.json");
  const slidesPath = path.join(outDirectory, "slides.json");
  const manifestPath = path.join(outDirectory, "asset_manifest.json");
  const statePath = path.join(outDirectory, "beamer_pipeline_state.json");
  const analysis = fs.existsSync(analysisPath) ? safeReadJson(report, analysisPath, "analysis-json") : null;
  const slides = fs.existsSync(slidesPath) ? safeReadJson(report, slidesPath, "slides-json") : null;
  const manifest = fs.existsSync(manifestPath) ? safeReadJson(report, manifestPath, "asset-manifest-json") : null;
  const state = fs.existsSync(statePath) ? safeReadJson(report, statePath, "pipeline-state-json") : null;

  if (analysis && slides) {
    const slideList = Array.isArray(slides.slides) ? slides.slides : (Array.isArray(slides.slide_plan) ? slides.slide_plan : []);
    if (!Array.isArray(analysis.paragraph_ledger) || analysis.paragraph_ledger.length === 0) {
      addCheck(report, "artifact-shape", "fail", "analysis.paragraph_ledger must be a non-empty array");
    } else if (slideList.length === 0) {
      addCheck(report, "artifact-shape", "fail", "slides.slides or slides.slide_plan must be a non-empty array");
    } else {
      addCheck(report, "artifact-shape", "pass", { paragraphs: analysis.paragraph_ledger.length, slides: slideList.length });
    }
    checkCoverage(report, analysis, slides);
  }

  if (sourcePath && fs.existsSync(sourcePath) && manifest && state) {
    const sourceHash = sha256File(sourcePath);
    const declaredHashes = [manifest.source_sha256, state.source_sha256].filter(isNonEmptyString);
    if (declaredHashes.length === 0 || declaredHashes.some((value) => value !== sourceHash)) {
      addCheck(report, "source-identity", "fail", { expected: sourceHash, declared: declaredHashes });
    } else {
      addCheck(report, "source-identity", "pass", sourceHash);
    }

    const declaredVersions = [manifest.runner_version, state.runner_version].filter(isNonEmptyString);
    if (declaredVersions.length === 0 || declaredVersions.some((value) => value !== PACKAGE.version)) {
      addCheck(report, "runner-identity", "fail", { expected: PACKAGE.version, declared: declaredVersions });
    } else {
      addCheck(report, "runner-identity", "pass", PACKAGE.version);
    }

    const completed = Array.isArray(state.completed) ? state.completed : [];
    const phaseStatus = new Map();
    for (const entry of completed) {
      const phase = Number(entry?.phase || 0);
      if (!Number.isInteger(phase) || phase < 1) continue;
      const successful = entry?.ok === true;
      phaseStatus.set(phase, phaseStatus.has(phase) ? phaseStatus.get(phase) && successful : successful);
    }
    const completedPhases = [...phaseStatus.keys()].sort((left, right) => left - right);
    const requiredPhases = [1, 2, 3, 4, 5, 6, 7];
    const missingPhases = requiredPhases.filter((phase) => phaseStatus.get(phase) !== true);
    const lastPhase = completedPhases.length > 0 ? completedPhases[completedPhases.length - 1] : 0;
    const currentPhase = Number(state.current_phase || 0);
    const generationStage = String(state.generation_stage || "");
    const currentEntry = [...completed].reverse().find((entry) => Number(entry?.phase || 0) === currentPhase);
    const stageMatchesHistory = currentPhase > 0 && currentPhase === lastPhase && currentEntry?.ok === true;
    const finalStageValid = options.requireFinalStage === false
      ? stageMatchesHistory
      : stageMatchesHistory && currentPhase === 7 && generationStage === "final_acceptance_delivery" && missingPhases.length === 0;
    if (!finalStageValid) {
      addCheck(report, "pipeline-stage", "fail", {
        last_completed_phase: lastPhase,
        current_phase: currentPhase,
        generation_stage: generationStage,
        completed_phases: completedPhases,
        missing_phases: options.requireFinalStage === false ? [] : missingPhases,
        required: options.requireFinalStage === false ? "current phase must match completed history" : "phase 7 final_acceptance_delivery",
      });
    } else {
      addCheck(report, "pipeline-stage", "pass", {
        last_completed_phase: lastPhase,
        current_phase: currentPhase,
        generation_stage: generationStage,
        completed_phases: completedPhases,
        final_stage_required: options.requireFinalStage !== false,
      });
    }
  }

  const mainTexPath = path.join(outDirectory, "main.tex");
  const mainPdfPath = path.join(outDirectory, "main.pdf");
  let mainTex = "";
  if (fs.existsSync(mainTexPath)) mainTex = fs.readFileSync(mainTexPath, "utf8");

  if (mainTex && INTERNAL_TEXT_RE.test(mainTex)) {
    addCheck(report, "internal-text-leak", "fail", "main.tex contains internal scaffold labels");
  } else if (mainTex) {
    addCheck(report, "internal-text-leak", "pass", "no internal scaffold labels found in main.tex");
  }

  if (mainTex) {
    const languageErrors = beamerMainTexLanguageAndLatexLeakDiagnostics(mainTex, { sourceLabel: "main.tex" });
    const languageWarnings = beamerMainTexLanguageAndLatexLeakWarnings(mainTex, { sourceLabel: "main.tex" });
    if (languageErrors.length > 0) addCheck(report, "tex-language-and-leaks", "fail", languageErrors);
    else addCheck(report, "tex-language-and-leaks", "pass", "no blocking language or TeX-leak diagnostics");
    if (languageWarnings.length > 0) addCheck(report, "tex-language-warnings", "warning", languageWarnings, false);
  }

  if (analysis && slides) checkCrossArtifactConsistency(report, analysis, slides, mainTex);

  if (analysis) {
    const paragraphErrors = paragraphLedgerLanguageDiagnostics(analysis.paragraph_ledger, { maxErrors: 12 });
    if (paragraphErrors.length > 0) addCheck(report, "source-language", "fail", paragraphErrors);
    else addCheck(report, "source-language", "pass", "paragraph ledger summaries pass language guard");
  }

  if (fs.existsSync(mainTexPath) && fs.existsSync(mainPdfPath)) {
    const texMtime = fs.statSync(mainTexPath).mtimeMs;
    const pdfMtime = fs.statSync(mainPdfPath).mtimeMs;
    if (pdfMtime + 1000 < texMtime) addCheck(report, "pdf-freshness", "fail", "main.pdf is older than main.tex");
    else addCheck(report, "pdf-freshness", "pass", { tex_mtime: texMtime, pdf_mtime: pdfMtime });
  }

  let equationReport = null;
  try {
    equationReport = fs.existsSync(mainTexPath) ? scanEquationCoverage(outDirectory) : null;
  } catch (error) {
    addCheck(report, "equation-coverage-render", "fail", `scanner error: ${error.message}`);
  }
  if (equationReport) {
    const issues = equationReport.summary?.issues || {};
    const issueCount = Object.values(issues).reduce((sum, value) => sum + Number(value || 0), 0);
    const diagnostics = Array.isArray(equationReport.diagnostics) ? equationReport.diagnostics : [];
    if (issueCount > 0 || diagnostics.some((entry) => Array.isArray(entry.issues) && entry.issues.length > 0)) {
      addCheck(report, "equation-coverage-render", "fail", { summary: equationReport.summary, diagnostics: diagnostics.filter((entry) => entry.issues?.length > 0) });
    } else {
      addCheck(report, "equation-coverage-render", "pass", equationReport.summary);
    }
  }

  if (fs.existsSync(mainTexPath)) {
    try {
      const leakReport = repairInstructionLeaks(outDirectory, { dryRun: true });
      if (leakReport.summary?.error || leakReport.summary?.total_removed > 0) addCheck(report, "instruction-leak-scanner", "fail", leakReport.summary);
      else addCheck(report, "instruction-leak-scanner", "pass", leakReport.summary);
    } catch (error) {
      addCheck(report, "instruction-leak-scanner", "fail", `scanner error: ${error.message}`);
    }
  }
  if (fs.existsSync(slidesPath)) {
    try {
      const notationReport = repairNotationCoverage(outDirectory, { dryRun: true });
      if (notationReport.summary?.error || notationReport.summary?.total_applied > 0) addCheck(report, "notation-scanner", "fail", notationReport.summary);
      else addCheck(report, "notation-scanner", "pass", notationReport.summary);
    } catch (error) {
      addCheck(report, "notation-scanner", "fail", `scanner error: ${error.message}`);
    }
    try {
      const strategyReport = repairStrategyPlaceholders(slidesPath, { dryRun: true });
      if (strategyReport.summary?.error || strategyReport.summary?.total_fixed > 0) addCheck(report, "strategy-placeholder-scanner", "fail", strategyReport.summary);
      else addCheck(report, "strategy-placeholder-scanner", "pass", strategyReport.summary);
    } catch (error) {
      addCheck(report, "strategy-placeholder-scanner", "fail", `scanner error: ${error.message}`);
    }
  }

  let compileResult = null;
  let pdfText = "";
  let pdfPathForChecks = mainPdfPath;
  if (options.compile !== false && fs.existsSync(mainTexPath)) {
    compileResult = compileInTemporaryDirectory(outDirectory, options.latexCommand || "latexmk");
    report.compile = {
      ok: compileResult.ok,
      unavailable: compileResult.unavailable,
      command: compileResult.command,
      status: compileResult.status ?? null,
      error: compileResult.error || "",
      problems: parseLatexProblems(compileResult.log),
      warnings: parseLatexWarnings(compileResult.log),
    };
    if (compileResult.unavailable) {
      report.environment_missing.push(compileResult.error);
      addCheck(report, "latex-compile", "fail", compileResult.error);
    }
    else if (!compileResult.ok || report.compile.problems.length > 0) addCheck(report, "latex-compile", "fail", report.compile);
    else addCheck(report, "latex-compile", "pass", { command: compileResult.command });
    if (compileResult.pdfPath && fs.existsSync(compileResult.pdfPath)) pdfPathForChecks = compileResult.pdfPath;
  }

  const expected = fs.existsSync(expectedPath) ? safeReadJson(report, expectedPath, "expected-json") : null;
  if (options.expectedRequired && !fs.existsSync(expectedPath)) {
    addCheck(report, "expected-json", "fail", `expected marker file not found: ${expectedPath}`);
  }

  const pdfTools = pdfToolsAvailable();
  if (!pdfTools.pdfinfo) report.environment_missing.push("pdfinfo is not available");
  if (!pdfTools.pdftotext) report.environment_missing.push("pdftotext is not available");

  if (fs.existsSync(pdfPathForChecks)) {
    const info = pdfInfo(pdfPathForChecks);
    const extracted = extractPdfTextIfAvailable(pdfPathForChecks, { minBytes: 128 });
    report.pdf = { path: pdfPathForChecks, info, text_bytes: Buffer.byteLength(extracted, "utf8") };
    if (info?.unavailable || !info || !info.pages || info.pages < 1 || !extracted.trim()) {
      addCheck(report, "pdf-readable", "fail", { info, text_bytes: Buffer.byteLength(extracted, "utf8") });
    } else {
      addCheck(report, "pdf-readable", "pass", info);
    }
    const renderedErrors = renderedTextLatexLeakDiagnostics(extracted, { sourceLabel: "main.pdf text" });
    if (renderedErrors.length > 0) addCheck(report, "rendered-text-leaks", "fail", renderedErrors);
    else addCheck(report, "rendered-text-leaks", "pass", "no rendered TeX leakage detected");
    pdfText = extracted;
    checkExpectedMarkers(report, expected, pdfText, slides);
  } else {
    addCheck(report, "pdf-readable", "fail", `main.pdf not found: ${pdfPathForChecks}`);
  }

  if (compileResult) {
    const overfullCount = (String(compileResult.log || "").match(/Overfull \\[hv]box/gi) || []).length;
    if (overfullCount > 0) addCheck(report, "tex-overfull", "warning", { count: overfullCount }, false);
    if (options.artifactDirectory) {
      const artifactDirectory = path.resolve(options.artifactDirectory);
      fs.mkdirSync(artifactDirectory, { recursive: true });
      fs.writeFileSync(path.join(artifactDirectory, "latex.log"), compileResult.log || "", "utf8");
      if (compileResult.pdfPath && fs.existsSync(compileResult.pdfPath)) {
        const artifactPdf = path.join(artifactDirectory, "main.pdf");
        fs.copyFileSync(compileResult.pdfPath, artifactPdf);
        if (report.pdf) report.pdf.path = artifactPdf;
      }
    }
    disposeCompileResult(compileResult);
  }

  report.environment_missing = [...new Set(report.environment_missing)];

  return updateReportStatus(report);
}

function verifyRepository(options = {}) {
  const repoRoot = path.resolve(options.repoRoot || path.join(__dirname, ".."));
  const report = {
    version: 1,
    status: "fail",
    repo_root: repoRoot,
    checks: [],
    failures: [],
    warnings: [],
  };

  const nodeMajor = Number(process.versions.node.split(".")[0]);
  if (nodeMajor < 18) addCheck(report, "node-version", "fail", `Node ${process.version} is below the required >=18`);
  else addCheck(report, "node-version", "pass", process.version);

  const scriptsDirectory = path.join(repoRoot, "scripts");
  const scriptFiles = fs.existsSync(scriptsDirectory)
    ? fs.readdirSync(scriptsDirectory).filter((name) => name.endsWith(".js")).sort()
    : [];
  const syntaxFailures = [];
  for (const script of scriptFiles) {
    const filePath = path.join(scriptsDirectory, script);
    const result = spawnSync(process.execPath, ["--check", filePath], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    if (result.status !== 0) syntaxFailures.push({ file: script, stderr: String(result.stderr || result.stdout || "").trim() });
  }
  if (syntaxFailures.length > 0) addCheck(report, "node-syntax", "fail", syntaxFailures);
  else addCheck(report, "node-syntax", "pass", { files: scriptFiles.length });

  const packagePath = path.join(repoRoot, "package.json");
  try {
    const packageJson = readJson(packagePath);
    const requiredScripts = ["verify:repo", "verify:output", "verify:fixture", "verify", "setup-hooks"];
    const missingScripts = requiredScripts.filter((name) => typeof packageJson.scripts?.[name] !== "string");
    if (!packageJson.name || !packageJson.scripts || missingScripts.length > 0) {
      addCheck(report, "package-shape", "fail", { name: packageJson.name || null, missing_scripts: missingScripts });
    } else addCheck(report, "package-shape", "pass", packageJson.name);
  } catch (error) {
    addCheck(report, "package-shape", "fail", error.message);
  }

  const requiredGatePaths = [
    ".githooks/pre-commit",
    ".githooks/pre-push",
    ".github/workflows/quality.yml",
    "tests/fixtures/minimal-beamer/input.md",
    "tests/fixtures/minimal-beamer/output/analysis.json",
    "tests/fixtures/minimal-beamer/output/slides.json",
  ];
  const missingGatePaths = requiredGatePaths.filter((relativePath) => !fs.existsSync(path.join(repoRoot, relativePath)));
  if (missingGatePaths.length > 0) addCheck(report, "quality-gate-structure", "fail", missingGatePaths);
  else addCheck(report, "quality-gate-structure", "pass", { paths: requiredGatePaths.length });

  const conflictResult = spawnSync("git", ["grep", "-n", "-E", "^(<<<<<<<|>>>>>>>|=======$)"], {
    cwd: repoRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (conflictResult.status === 0 && String(conflictResult.stdout || "").trim()) addCheck(report, "conflict-markers", "fail", conflictResult.stdout.trim());
  else addCheck(report, "conflict-markers", "pass", "no tracked conflict markers");

  const trackedTempResult = spawnSync("git", ["ls-files"], { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const trackedTempFiles = String(trackedTempResult.stdout || "").split(/\r?\n/).filter((name) => TEMP_OUTPUT_RE.test(name) || /(?:^|\/)(?:main\.aux|main\.log|main\.pdf|main\.fdb_latexmk)$/.test(name));
  if (trackedTempFiles.length > 0) addCheck(report, "tracked-build-artifacts", "fail", trackedTempFiles);
  else addCheck(report, "tracked-build-artifacts", "pass", "no tracked TeX build artifacts");

  if (options.runSmoke !== false) {
    const smoke = spawnSync("npm", ["run", "smoke"], { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60000 });
    if (smoke.status !== 0) addCheck(report, "smoke", "fail", String(smoke.stderr || smoke.stdout || "").trim());
    else addCheck(report, "smoke", "pass", "npm run smoke");
  }

  return updateReportStatus(report);
}

module.exports = {
  BLOCKING_STATUS_RE,
  REQUIRED_OUTPUT_FILES,
  compileInTemporaryDirectory,
  disposeCompileResult,
  parseLatexProblems,
  parseLatexWarnings,
  sha256File,
  verifyOutputDirectory,
  verifyRepository,
};

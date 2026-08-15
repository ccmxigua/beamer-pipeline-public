"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  extractLikelyMathSymbolsFromEquationText,
  scanMathSymbolsFromEquationText,
  TEX_SYMBOL_PARSER_VERSION,
} = require("./deck_symbol_canonicalization");

test("scans bare symbols in a fraction without promoting TeX syntax or digits", () => {
  const parsed = scanMathSymbolsFromEquationText(String.raw`P = \frac{C}{1+r}`);
  assert.deepEqual(parsed.deterministic_symbols, ["P", "C", "r"]);
  assert.equal(parsed.unknown_spans.length, 0);
  assert.equal(parsed.diagnostics.length, 0);
  assert.ok(!parsed.deterministic_symbols.includes("\\frac"));
  assert.ok(!parsed.deterministic_symbols.includes("1"));
});

test("preserves subscripts, superscripts, font namespaces, and Greek commands", () => {
  const parsed = scanMathSymbolsFromEquationText(String.raw`S_t + r_n + \mathcal F_t + \Omega + \alpha^2`);
  assert.ok(parsed.deterministic_symbols.includes("S_{t}"));
  assert.ok(parsed.deterministic_symbols.includes("r_{n}"));
  assert.ok(parsed.deterministic_symbols.includes("\\mathcal{F}_{t}"));
  assert.ok(parsed.deterministic_symbols.includes("\\Omega"));
  assert.ok(parsed.deterministic_symbols.includes("\\alpha^{2}"));
  assert.ok(!parsed.deterministic_symbols.includes("\\mathcal"));
});

test("filters structural operators while scanning nested groups", () => {
  const parsed = scanMathSymbolsFromEquationText(String.raw`\sum_{t=1}^{T} x_t + \int_0^1 f(x)\,dx`);
  assert.ok(parsed.deterministic_symbols.includes("x_{t}"));
  assert.ok(parsed.deterministic_symbols.includes("f"));
  assert.ok(!parsed.deterministic_symbols.includes("\\sum"));
  assert.ok(!parsed.deterministic_symbols.includes("\\int"));
  assert.ok(!parsed.deterministic_symbols.includes("\\Sigma"));
  assert.ok(!parsed.deterministic_symbols.includes("1"));
});

test("returns source-positioned diagnostics for unsupported or incomplete TeX", () => {
  const parsed = scanMathSymbolsFromEquationText(String.raw`\mystery{P`);
  assert.equal(parsed.parser_version, TEX_SYMBOL_PARSER_VERSION);
  assert.ok(parsed.unknown_spans.some((item) => item.code === "unsupported_tex_command"));
  assert.ok(parsed.unknown_spans.some((item) => item.code === "unbalanced_tex_group"));
  assert.ok(parsed.diagnostics.every((item) => Number.isInteger(item.span?.position)));
});

test("keeps the legacy array API while exposing diagnostics on request", () => {
  const legacy = extractLikelyMathSymbolsFromEquationText(String.raw`P = \frac{C}{1+r}`);
  assert.deepEqual(legacy, ["P", "C", "r"]);
  const detailed = extractLikelyMathSymbolsFromEquationText(String.raw`P = \frac{C}{1+r}`, { returnDiagnostics: true });
  assert.deepEqual(detailed.deterministic_symbols, legacy);
  assert.equal(detailed.parser_version, TEX_SYMBOL_PARSER_VERSION);
});

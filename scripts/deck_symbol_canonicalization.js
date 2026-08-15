"use strict";

function uniqueStrings(values) {
  return [...new Set((Array.isArray(values) ? values : []).filter(Boolean))];
}

function normalizeSimpleSubscriptNotation(symbol) {
  return String(symbol || "").replace(
    /^((?:\\[A-Za-z]+)|[A-Za-z]|\p{Script=Greek})_([A-Za-z0-9]+)$/u,
    "$1_{$2}",
  );
}

function normalizeLooseSubscriptBraces(symbol) {
  return String(symbol || "")
    .replace(/^((?:\\[A-Za-z]+)|[A-Za-z]+|\p{Script=Greek})_([A-Za-z0-9]+)\}+$/u, "$1_{$2}")
    .replace(/^((?:\\[A-Za-z]+)|[A-Za-z]+|\p{Script=Greek})_\{([^{}]+)\}\}+$/u, "$1_{$2}");
}

const STYLED_LATIN_LETTER_MAP = new Map([
  ...[..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((letter, index) => [String.fromCodePoint(0x1d4d0 + index), letter]),
  ...[..."abcdefghijklmnopqrstuvwxyz"].map((letter, index) => [String.fromCodePoint(0x1d4ea + index), letter]),
  ...[
    ["𝒜", "A"], ["ℬ", "B"], ["𝒞", "C"], ["𝒟", "D"], ["ℰ", "E"], ["ℱ", "F"], ["𝒢", "G"],
    ["ℋ", "H"], ["ℐ", "I"], ["𝒥", "J"], ["𝒦", "K"], ["ℒ", "L"], ["ℳ", "M"], ["𝒩", "N"],
    ["𝒪", "O"], ["𝒫", "P"], ["𝒬", "Q"], ["ℛ", "R"], ["𝒮", "S"], ["𝒯", "T"], ["𝒰", "U"],
    ["𝒱", "V"], ["𝒲", "W"], ["𝒳", "X"], ["𝒴", "Y"], ["𝒵", "Z"],
    ["𝒶", "a"], ["𝒷", "b"], ["𝒸", "c"], ["𝒹", "d"], ["ℯ", "e"], ["𝒻", "f"], ["ℊ", "g"],
    ["𝒽", "h"], ["𝒾", "i"], ["𝒿", "j"], ["𝓀", "k"], ["𝓁", "l"], ["𝓂", "m"], ["𝓃", "n"],
    ["ℴ", "o"], ["𝓅", "p"], ["𝓆", "q"], ["𝓇", "r"], ["𝓈", "s"], ["𝓉", "t"], ["𝓊", "u"],
    ["𝓋", "v"], ["𝓌", "w"], ["𝓍", "x"], ["𝓎", "y"], ["𝓏", "z"],
  ],
]);

function normalizeStyledLatinLetters(text) {
  return [...String(text || "")].map((char) => STYLED_LATIN_LETTER_MAP.get(char) || char).join("");
}

function stripTexStyleWrappers(text) {
  let normalized = String(text || "");
  let previous = "";
  while (normalized !== previous) {
    previous = normalized;
    normalized = normalized
      .replace(/\\(?:mathrm|mathit|mathbf|mathsf|mathtt|operatorname|texttt|textrm|boldsymbol|bm|mathcal|mathscr|mathbb|mathfrak)\{([^{}]*)\}/g, "$1")
      .replace(/\\(?:mathrm|mathit|mathbf|mathsf|mathtt|operatorname|texttt|textrm|boldsymbol|bm|mathcal|mathscr|mathbb|mathfrak)\s*(\\[A-Za-z]+(?:_\{[^}]+\}|_[A-Za-z0-9]+)?|[A-Za-z])/g, "$1")
      .replace(/\\text\{([^{}]*)\}/g, "$1");
  }
  return normalizeStyledLatinLetters(normalized);
}

function normalizeNotationSymbolText(symbol) {
  let normalized = String(symbol || "").trim();
  if (!normalized) return "";
  if (
    (normalized.startsWith("`") && normalized.endsWith("`"))
    || (normalized.startsWith('"') && normalized.endsWith('"'))
    || (normalized.startsWith("'") && normalized.endsWith("'"))
  ) {
    normalized = normalized.slice(1, -1).trim();
  }
  let changed = true;
  while (changed) {
    changed = false;
    if (/^\$([\s\S]+)\$$/.test(normalized)) {
      normalized = normalized.replace(/^\$([\s\S]+)\$$/, "$1").trim();
      changed = true;
    }
    if (/^\\\(([\s\S]+)\\\)$/.test(normalized)) {
      normalized = normalized.replace(/^\\\(([\s\S]+)\\\)$/, "$1").trim();
      changed = true;
    }
    if (/^\\\[([\s\S]+)\\\]$/.test(normalized)) {
      normalized = normalized.replace(/^\\\[([\s\S]+)\\\]$/, "$1").trim();
      changed = true;
    }
    const strippedFontWrappers = stripTexStyleWrappers(normalized);
    if (strippedFontWrappers !== normalized) {
      normalized = strippedFontWrappers.trim();
      changed = true;
    }
  }
  return normalized
    .replace(/\\_/g, "_")
    .replace(/\\\{/g, "{")
    .replace(/\\\}/g, "}")
    .trim();
}

const STRUCTURED_ARTIFACT_FIELD_SYMBOLS = new Set([
  "artifact_paths",
  "body_appendix_split",
  "conclusion_preview_page",
  "equation_blocks",
  "equation_coverage",
  "figure_coverage",
  "formal_statement_inventory",
  "notation_coverage",
  "paragraph_ledger",
  "roadmap_page",
  "speaker_notes",
  "table_coverage",
  "timing_plan",
  "visible_equation_blocks",
]);

function isStructuredArtifactFieldSymbol(symbol) {
  const normalized = String(symbol || "")
    .trim()
    .replace(/\\_/g, "_")
    .replace(/[^A-Za-z0-9_]+/g, "")
    .toLowerCase();
  return STRUCTURED_ARTIFACT_FIELD_SYMBOLS.has(normalized);
}

function canonicalizeSymbolToken(symbol) {
  const greekMap = new Map([
    ["∂Ω", "\\partial\\Omega"],
    ["Δ", "\\Delta"],
    ["Ω", "\\Omega"],
    ["ω", "\\omega"],
    ["γ", "\\gamma"],
    ["θ", "\\theta"],
    ["α", "\\alpha"],
    ["β", "\\beta"],
    ["φ", "\\phi"],
    ["ν", "\\nu"],
    ["δ", "\\delta"],
    ["μ", "\\mu"],
    ["ξ", "\\xi"],
    ["ε", "\\varepsilon"],
    ["ϵ", "\\varepsilon"],
    ["η", "\\eta"],
    ["ζ", "\\zeta"],
    ["κ", "\\kappa"],
    ["ϰ", "\\varkappa"],
    ["ρ", "\\rho"],
    ["ϱ", "\\varrho"],
    ["ς", "\\varsigma"],
    ["υ", "\\upsilon"],
    ["χ", "\\chi"],
    ["ψ", "\\psi"],
    ["ϖ", "\\varpi"],
    ["Η", "\\Eta"],
    ["Ζ", "\\Zeta"],
    ["Κ", "\\Kappa"],
    ["Ρ", "\\Rho"],
    ["Υ", "\\Upsilon"],
    ["Χ", "\\Chi"],
    ["Ψ", "\\Psi"],
  ]);
  const combiningAccentMap = new Map([
    ["\u0300", "grave"],
    ["\u0301", "acute"],
    ["\u0302", "hat"],
    ["\u0303", "tilde"],
    ["\u0304", "bar"],
    ["\u0306", "breve"],
    ["\u0307", "dot"],
    ["\u0308", "ddot"],
    ["\u030c", "check"],
    ["\u20d7", "vec"],
  ]);
  let normalized = normalizeStyledLatinLetters(String(symbol || ""))
    .replace(/ℝ/g, "R")
    .replace(/∈/g, "\\in")
    .replace(/×/g, "\\times")
    .replace(/\s+/g, "")
    .trim();
  if (!normalized) return "";
  normalized = normalizeLooseSubscriptBraces(normalized);
  const decoratedMatch = normalized.normalize("NFD").match(/^(.+?)([\u0300-\u036f\u20d7]+)$/u);
  if (decoratedMatch) {
    let [, baseToken, combiningMarks] = decoratedMatch;
    baseToken = normalizeSimpleSubscriptNotation(baseToken);
    for (const [source, replacement] of greekMap.entries()) {
      baseToken = baseToken.split(source).join(replacement);
    }
    if (baseToken) {
      let accented = baseToken;
      let supported = true;
      for (const mark of [...combiningMarks]) {
        const accentMacro = combiningAccentMap.get(mark);
        if (!accentMacro) {
          supported = false;
          break;
        }
        const simpleAccentTarget = /^\\[A-Za-z]+(?:_\{[A-Za-z0-9]+\})?$/.test(accented);
        accented = simpleAccentTarget ? `\\${accentMacro}${accented}` : `\\${accentMacro}{${accented}}`;
      }
      if (supported) {
        normalized = accented;
      }
    }
  }
  normalized = normalizeSimpleSubscriptNotation(normalized);
  for (const [source, replacement] of greekMap.entries()) {
    normalized = normalized.split(source).join(replacement);
  }
  if (normalized.startsWith("\\epsilon")) {
    normalized = `\\varepsilon${normalized.slice("\\epsilon".length)}`;
  }
  if (/^g\([A-Za-z]\)$/.test(normalized)) {
    return normalized;
  }
  return normalized;
}

function splitNotationSymbolPieces(symbol) {
  const raw = normalizeNotationSymbolText(symbol);
  if (!raw) return [];
  const pieces = [];
  let current = "";
  let depth = 0;
  for (const char of raw) {
    if (char === "(" || char === "[" || char === "{") {
      depth += 1;
      current += char;
      continue;
    }
    if (char === ")" || char === "]" || char === "}") {
      depth = Math.max(0, depth - 1);
      current += char;
      continue;
    }
    if (depth === 0 && (char === "/" || char === "," || char === ";")) {
      const piece = current.trim();
      if (piece) pieces.push(piece);
      current = "";
      continue;
    }
    current += char;
  }
  const tail = current.trim();
  if (tail) pieces.push(tail);
  return pieces;
}

function symbolCandidatesFromNotationEntry(symbol) {
  const raw = normalizeNotationSymbolText(symbol);
  if (!raw || /UNKNOWN_RECOVERED_SYMBOL/i.test(raw)) return [];
  if (isStructuredArtifactFieldSymbol(raw)) return [];
  const pieces = splitNotationSymbolPieces(raw);
  const expanded = [];
  const greekWithIndexMap = {
    "Δ": "\\Delta",
    "Ω": "\\Omega",
    "ω": "\\omega",
    "γ": "\\gamma",
    "θ": "\\theta",
    "α": "\\alpha",
    "β": "\\beta",
    "φ": "\\phi",
    "ν": "\\nu",
    "δ": "\\delta",
    "μ": "\\mu",
    "ξ": "\\xi",
    "ε": "\\varepsilon",
    "ϵ": "\\varepsilon",
  };
  for (const piece of pieces) {
    expanded.push(piece);
    if (/^\\[A-Za-z]+$/.test(piece)) {
      expanded.push(piece.replace(/^\\/, ""));
    }
    const macroWithArgs = piece.match(/^(\\[A-Za-z]+)(\(.+\))$/);
    if (macroWithArgs) {
      expanded.push(macroWithArgs[1]);
    }
    const indexedSymbol = piece.match(/^((?:\\[A-Za-z]+)|[A-Za-z]|[ΔΩωγθαβφνδμξεϵ])_(\{[^}]+\}|[A-Za-z0-9]+)(\(.+\))?$/u);
    if (indexedSymbol) {
      const [, baseSymbol, , suffix = ""] = indexedSymbol;
      expanded.push(baseSymbol);
      if (suffix) {
        expanded.push(`${baseSymbol}${suffix}`);
      }
    }
    if (/^g\([A-Za-z]\)$/.test(piece)) {
      expanded.push(piece.replace(/\([A-Za-z]\)$/, ""));
    }
    const greekNameWithIndex = piece.match(/^(Delta|Omega|omega|gamma|theta|alpha|beta|phi|nu|delta|mu|xi|epsilon|varepsilon)_(\{[^}]+\}|[A-Za-z0-9]+)$/);
    if (greekNameWithIndex) {
      const [, greekName, index] = greekNameWithIndex;
      const macroName = greekName === "epsilon" ? "varepsilon" : greekName;
      expanded.push(`\\${macroName}_${index}`);
      if (!/^\{[^}]+\}$/.test(index)) expanded.push(`\\${macroName}_{${index}}`);
    }
    const greekWithIndex = piece.match(/^([ΔΩωγθαβφνδμξεϵ])(\d+)$/u);
    if (greekWithIndex) {
      const [, greek, index] = greekWithIndex;
      expanded.push(`${greek}_${index}`);
      expanded.push(`${greek}_{${index}}`);
      if (greekWithIndexMap[greek]) {
        expanded.push(`${greekWithIndexMap[greek]}_${index}`);
        expanded.push(`${greekWithIndexMap[greek]}_{${index}}`);
      }
    }
    const indexedFunction = piece.match(/^([A-Za-z])(\d+)(\(.+\))$/);
    if (indexedFunction) {
      const [, base, index, suffix] = indexedFunction;
      expanded.push(`${base}_${index}${suffix}`);
      expanded.push(`${base}_{${index}}${suffix}`);
    }
  }
  return uniqueStrings(expanded.map(canonicalizeSymbolToken));
}

function escapeNonSubscriptUnderscores(text) {
  let normalized = String(text || "");
  let previous = "";
  while (normalized !== previous) {
    previous = normalized;
    normalized = normalized.replace(/([A-Za-z0-9])_([A-Za-z0-9])/g, "$1\\\\_$2");
  }
  return normalized;
}

function normalizeTexSymbolHaystack(text) {
  const normalized = stripTexStyleWrappers(text);
  return normalized
    .replace(/\\_/g, "_")
    .replace(/\\\{/g, "{")
    .replace(/\\\}/g, "}")
    .replace(/\\([,:;!])/g, "$1");
}

function textContainsSymbolCandidate(candidate, text) {
  const haystack = String(text || "");
  const unescapedHaystack = haystack.includes("\\\\") ? haystack.replace(/\\\\/g, "\\") : haystack;
  const normalizedHaystack = normalizeTexSymbolHaystack(haystack);
  const normalizedUnescapedHaystack = normalizeTexSymbolHaystack(unescapedHaystack);
  const needle = canonicalizeSymbolToken(normalizeNotationSymbolText(candidate));
  if (!needle || !haystack) return false;
  const variants = new Set([needle]);
  const unicodeMap = {
    "Δ": "\\Delta",
    "\\Delta": "Δ",
    "\\Omega": "Ω",
    "\\omega": "ω",
    "\\gamma": "γ",
    "\\theta": "θ",
    "\\alpha": "α",
    "\\beta": "β",
    "\\phi": "φ",
    "\\nu": "ν",
    "\\delta": "δ",
    "\\mu": "μ",
    "\\xi": "ξ",
    "\\epsilon": "ε",
    "\\varepsilon": "ε",
    "\\partial\\Omega": "∂Ω",
  };
  if (unicodeMap[needle]) variants.add(unicodeMap[needle]);
  if (needle.startsWith("\\")) variants.add(needle.replace(/^\\/, ""));
  if (!needle.startsWith("\\") && /^[A-Za-z]+(?:_\{?[A-Za-z0-9]+\}?)?$/.test(needle)) variants.add(`\\${needle}`);
  if (needle.includes("_{")) variants.add(needle.replace(/_\{([^}]+)\}/g, "_$1"));
  if (/_[A-Za-z0-9]+/.test(needle)) variants.add(needle.replace(/_([A-Za-z0-9]+)/g, "_{$1}"));
  if (needle.includes("_")) variants.add(escapeNonSubscriptUnderscores(needle));
  if (/^g\([A-Za-z]\)$/.test(needle)) variants.add(needle.replace(/\([A-Za-z]\)$/, ""));
  const accentNoBraceMatch = needle.match(/^\\(tilde|hat|bar|breve|acute|grave|dot|ddot|check|vec)(\\[A-Za-z]+(?:_\{[A-Za-z0-9]+\})?)$/);
  if (accentNoBraceMatch) variants.add(`\\${accentNoBraceMatch[1]}{${accentNoBraceMatch[2]}}`);
  const accentBracedMatch = needle.match(/^\\(tilde|hat|bar|breve|acute|grave|dot|ddot|check|vec)\{(.+)\}$/);
  if (accentBracedMatch) variants.add(`\\${accentBracedMatch[1]}${accentBracedMatch[2]}`);
  // Handle accent braces embedded inside a larger symbol, e.g.
  // \\hat{r}_t vs \\hat r_t, and W_t^{\\hat{r}} vs W_t^{\\hat r}.
  for (const variant of [...variants]) {
    if (/\\(?:tilde|hat|bar|breve|acute|grave|dot|ddot|check|vec)\{[^{}]+\}/.test(variant)) {
      variants.add(variant.replace(/\\(tilde|hat|bar|breve|acute|grave|dot|ddot|check|vec)\{([^{}]+)\}/g, "\\$1$2"));
      variants.add(variant.replace(/\\(tilde|hat|bar|breve|acute|grave|dot|ddot|check|vec)\{([^{}]+)\}/g, "\\$1 $2"));
    }
  }
  if (needle.includes(";")) variants.add(needle.replace(/;/g, "\\;"));
  for (const variant of [...variants]) {
    if (variant.includes("_")) {
      variants.add(escapeNonSubscriptUnderscores(variant));
    }
  }
  for (const variant of [...variants]) {
    if (variant.startsWith("\\varepsilon")) {
      variants.add(`\\epsilon${variant.slice("\\varepsilon".length)}`);
    }
    if (variant.startsWith("\\epsilon")) {
      variants.add(`\\varepsilon${variant.slice("\\epsilon".length)}`);
    }
  }
  const haystacks = [
    haystack,
    haystack.replace(/\s+/g, ""),
    unescapedHaystack,
    unescapedHaystack.replace(/\s+/g, ""),
    normalizedHaystack,
    normalizedHaystack.replace(/\s+/g, ""),
    normalizedUnescapedHaystack,
    normalizedUnescapedHaystack.replace(/\s+/g, ""),
  ];
  return [...variants].some((variant) => {
    if (!variant) return false;
    const compactVariant = String(variant).replace(/\s+/g, "");
    return haystacks.some((entry) => entry.includes(variant) || entry.includes(compactVariant));
  });
}

function isGenericDifferentialToken(token) {
  const value = String(token || "").trim();
  // Differential terms such as dv_t, dr_t, and dW_t are operators attached to
  // state/Brownian variables in SDEs, not standalone notation entries that
  // should be forced into notation_coverage.
  return /^d[A-Za-z]+_\{?[A-Za-z0-9]+\}?$/i.test(value);
}

function isLikelyDerivativeSubscriptToken(token) {
  const value = String(token || "").trim();
  // Terms such as f_{vv}, f_{rr}, f_{\zeta\zeta} denote partial derivatives
  // of a covered function, not independent notation items.
  return /^[A-Za-z]_\{?(?:[A-Za-z]{2,}|\\[A-Za-z]+\\[A-Za-z]+)\}?$/.test(value);
}

const TEX_SYMBOL_PARSER_VERSION = "tex-symbol-scanner/v2";

const TEX_STRUCTURAL_COMMANDS = new Set([
  "frac", "tfrac", "dfrac", "binom", "sqrt", "sum", "prod", "coprod", "int", "iint", "iiint", "oint",
  "bigcup", "bigcap", "bigvee", "bigwedge", "lim", "min", "max", "sup", "inf", "log", "ln", "exp",
  "sin", "cos", "tan", "cot", "sec", "csc", "sinh", "cosh", "tanh", "arcsin", "arccos", "arctan",
  "arg", "det", "dim", "gcd", "lcm", "rank", "trace", "tr", "ker", "deg", "partial", "nabla", "infty",
  "ell", "hbar", "Re", "Im", "Pr", "left", "right", "bigl", "bigr", "Bigl", "Bigr", "Big", "Bigg",
  "leftrightarrow", "leftarrow", "rightarrow", "mapsto", "to", "in", "notin", "times", "cdot", "cdots",
  "ldots", "vdots", "ddots", "le", "leq", "ge", "geq", "neq", "approx", "sim", "equiv", "pm", "mp",
  "otimes", "oplus", "emptyset", "varnothing", "colon", "mid", "vert", "parallel", "perp", "land", "lor",
  "neg", "wedge", "vee", "forall", "exists", "textstyle", "scriptstyle", "scriptscriptstyle", "displaystyle",
  "label", "ref", "eqref", "autoref", "cref", "Cref", "cite", "tag", "nonumber", "includegraphics", "begin", "end",
  "array", "hline", "toprule", "midrule", "bottomrule", "quad", "qquad", "hspace", "vspace", "!", ",", ";", ":",
]);

const TEX_SEMANTIC_COMMANDS = new Set([
  "partial", "nabla", "infty", "ell", "hbar", "Re", "Im", "Pr",
  "alpha", "beta", "gamma", "delta", "epsilon", "varepsilon", "zeta", "eta", "theta", "vartheta", "iota",
  "kappa", "varkappa", "lambda", "mu", "nu", "xi", "omicron", "pi", "varpi", "rho", "varrho", "sigma",
  "varsigma", "tau", "upsilon", "phi", "varphi", "chi", "psi", "omega",
  "Gamma", "Delta", "Theta", "Lambda", "Xi", "Pi", "Sigma", "Upsilon", "Phi", "Psi", "Omega",
]);

const TEX_STYLE_COMMANDS = new Set([
  "mathrm", "mathit", "mathbf", "mathsf", "mathtt", "mathcal", "mathscr", "mathbb", "mathfrak", "boldsymbol", "bm",
]);

const TEX_DECORATION_COMMANDS = new Set([
  "hat", "tilde", "widetilde", "widehat", "bar", "overline", "underline", "vec", "dot", "ddot", "check", "breve", "acute", "grave",
]);

const TEX_IGNORED_GROUP_COMMANDS = new Set(["text", "textrm", "texttt", "operatorname", "url", "href"]);

function isMathIdentifierChar(char) {
  return /^[A-Za-z]$/u.test(char) || /^\p{Script=Greek}$/u.test(char);
}

function readBalancedTexGroup(source, start) {
  if (source[start] !== "{") return null;
  let depth = 0;
  for (let index = start; index < source.length; index += 1) {
    if (source[index] === "\\") {
      index += 1;
      continue;
    }
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) {
        return { content: source.slice(start + 1, index), end: index + 1 };
      }
    }
  }
  return null;
}

function readTexControlSequence(source, start) {
  if (source[start] !== "\\") return null;
  if (source[start + 1] === "\\") return { name: "", raw: "\\\\", end: start + 2 };
  const named = source.slice(start + 1).match(/^[A-Za-z]+\*?/u);
  if (named) return { name: named[0], raw: `\\${named[0]}`, end: start + 1 + named[0].length };
  return { name: source[start + 1] || "", raw: source.slice(start, start + 2), end: Math.min(source.length, start + 2) };
}

function skipTexWhitespace(source, start) {
  let index = start;
  while (/\s/u.test(source[index] || "")) index += 1;
  return index;
}

function readTexAtom(source, start) {
  const index = skipTexWhitespace(source, start);
  if (index >= source.length) return null;
  if (source[index] === "{") {
    const group = readBalancedTexGroup(source, index);
    if (!group) return { raw: source.slice(index), content: source.slice(index + 1), end: source.length, incomplete: true };
    return { raw: source.slice(index, group.end), content: group.content, end: group.end };
  }
  if (source[index] === "\\") {
    const command = readTexControlSequence(source, index);
    return { raw: command.raw, content: command.raw, end: command.end };
  }
  const codePoint = [...source.slice(index)][0] || "";
  return { raw: codePoint, content: codePoint, end: index + codePoint.length };
}

function readTexScripts(source, start) {
  const scripts = [];
  let index = start;
  while (true) {
    const markerIndex = skipTexWhitespace(source, index);
    if (source[markerIndex] !== "_" && source[markerIndex] !== "^") return { scripts, end: index };
    const atom = readTexAtom(source, markerIndex + 1);
    if (!atom) return { scripts, end: markerIndex + 1, incomplete: true };
    scripts.push({ marker: source[markerIndex], content: atom.content, raw: source.slice(markerIndex, atom.end) });
    index = atom.end;
    if (atom.incomplete) return { scripts, end: index, incomplete: true };
  }
}

function normalizeTexScriptContent(content) {
  return String(content || "").trim().replace(/\s+/gu, "");
}

function formatTexScripts(scripts) {
  return (Array.isArray(scripts) ? scripts : [])
    .map((script) => `${script.marker}{${normalizeTexScriptContent(script.content)}}`)
    .join("");
}

function canonicalizeScannedToken(token) {
  const value = String(token || "").trim();
  if (!value) return "";
  if (/^\\(?:mathcal|mathscr|mathbb|mathfrak|mathrm|mathit|mathbf|mathsf|mathtt|boldsymbol|bm)\{/u.test(value)) {
    return value.replace(/\s+/gu, "");
  }
  return canonicalizeSymbolToken(value);
}

function equationParserDiagnostics(text) {
  const source = String(text || "");
  const unknownSpans = [];
  const diagnostics = [];
  const seen = new Set();
  const addDiagnostic = (code, raw, position, severity = "error") => {
    const key = `${code}:${position}:${raw}`;
    if (seen.has(key)) return;
    seen.add(key);
    const span = {
      code,
      raw,
      position,
      evidence: source.slice(Math.max(0, position - 16), Math.min(source.length, position + String(raw || "").length + 16)),
    };
    unknownSpans.push(span);
    diagnostics.push({ severity, code, message: `Unsupported or incomplete TeX construct at offset ${position}`, span });
  };

  let depth = 0;
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === "\\") {
      index += 1;
      continue;
    }
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth < 0) {
        addDiagnostic("unbalanced_tex_group", "}", index);
        depth = 0;
      }
    }
  }
  if (depth !== 0) {
    const position = Math.max(0, source.lastIndexOf("{"));
    addDiagnostic("unbalanced_tex_group", source.slice(position), position);
  }

  for (const match of source.matchAll(/\\[A-Za-z]+\*?/gu)) {
    const position = Number(match.index || 0);
    if (position > 0 && source[position - 1] === "\\") continue;
    const raw = match[0];
    const name = raw.slice(1).replace(/\*$/u, "");
    const known = TEX_STRUCTURAL_COMMANDS.has(name)
      || TEX_SEMANTIC_COMMANDS.has(name)
      || TEX_STYLE_COMMANDS.has(name)
      || TEX_DECORATION_COMMANDS.has(name)
      || TEX_IGNORED_GROUP_COMMANDS.has(name);
    if (!known) addDiagnostic("unsupported_tex_command", raw, position);
  }
  return { parser_version: TEX_SYMBOL_PARSER_VERSION, unknown_spans: unknownSpans, diagnostics };
}

function scanMathSymbolsFromEquationText(text) {
  const raw = String(text || "");
  const sanitized = raw
    .replace(/%[^\n]*/gu, " ")
    .replace(/\\(?:label|ref|eqref|autoref|cref|Cref|cite)\{[^}]*\}/gu, " ")
    .replace(/\\includegraphics(?:\[[^\]]*\])?\{[^}]*\}/gu, " ");
  const tokens = new Set();
  const addToken = (token) => {
    const normalized = canonicalizeScannedToken(token);
    if (!normalized || isStructuredArtifactFieldSymbol(normalized) || isGenericDifferentialToken(normalized) || isLikelyDerivativeSubscriptToken(normalized)) return;
    tokens.add(normalized);
  };

  for (let index = 0; index < sanitized.length;) {
    const char = sanitized[index];
    if (char === "\\") {
      const command = readTexControlSequence(sanitized, index);
      if (!command) { index += 1; continue; }
      const name = command.name.replace(/\*$/u, "");
      if (TEX_STYLE_COMMANDS.has(name) || TEX_DECORATION_COMMANDS.has(name)) {
        const atom = readTexAtom(sanitized, command.end);
        if (atom) {
          const scripts = readTexScripts(sanitized, atom.end);
          const wrapper = TEX_STYLE_COMMANDS.has(name) ? `\\${name}{${atom.content}}` : `\\${name}{${atom.content}}`;
          addToken(`${wrapper}${formatTexScripts(scripts.scripts)}`);
          index = scripts.end;
          continue;
        }
      }
      if (TEX_SEMANTIC_COMMANDS.has(name)) {
        const scripts = readTexScripts(sanitized, command.end);
        addToken(`${command.raw.replace(/\*$/u, "")}${formatTexScripts(scripts.scripts)}`);
        index = scripts.end;
        continue;
      }
      if (TEX_IGNORED_GROUP_COMMANDS.has(name) || name === "begin" || name === "end") {
        const atom = readTexAtom(sanitized, command.end);
        index = atom ? atom.end : command.end;
        continue;
      }
      index = command.end;
      continue;
    }
    if (isMathIdentifierChar(char)) {
      let end = index + char.length;
      while (end < sanitized.length && isMathIdentifierChar(sanitized[end])) end += sanitized[end].length;
      const identifier = sanitized.slice(index, end);
      const scripts = readTexScripts(sanitized, end);
      const hasScripts = scripts.scripts.length > 0;
      const differential = /^d[A-Za-z]+$/u.test(identifier);
      if (hasScripts && !differential) {
        addToken(`${identifier}${formatTexScripts(scripts.scripts)}`);
        index = scripts.end;
        continue;
      }
      if (identifier.length === 1 && !differential) addToken(`${identifier}${hasScripts ? formatTexScripts(scripts.scripts) : ""}`);
      index = hasScripts ? scripts.end : end;
      continue;
    }
    index += [...sanitized.slice(index)][0]?.length || 1;
  }

  const parserDiagnostics = equationParserDiagnostics(raw);
  if (tokens.size === 0 && sanitized.trim() && parserDiagnostics.diagnostics.length === 0) {
    parserDiagnostics.diagnostics.push({ severity: "error", code: "no_likely_visible_equation_symbols", message: "No deterministic equation symbols were found" });
  }
  return {
    parser_version: TEX_SYMBOL_PARSER_VERSION,
    deterministic_symbols: uniqueStrings([...tokens]),
    unknown_spans: parserDiagnostics.unknown_spans,
    diagnostics: parserDiagnostics.diagnostics,
  };
}

function extractLikelyMathSymbolsFromEquationText(text, options = {}) {
  const parsed = scanMathSymbolsFromEquationText(text);
  return options?.returnDiagnostics === true ? parsed : parsed.deterministic_symbols;
}

module.exports = {
  canonicalizeSymbolToken,
  escapeNonSubscriptUnderscores,
  extractLikelyMathSymbolsFromEquationText,
  scanMathSymbolsFromEquationText,
  TEX_SYMBOL_PARSER_VERSION,
  isStructuredArtifactFieldSymbol,
  normalizeLooseSubscriptBraces,
  normalizeNotationSymbolText,
  normalizeSimpleSubscriptNotation,
  normalizeTexSymbolHaystack,
  splitNotationSymbolPieces,
  stripTexStyleWrappers,
  symbolCandidatesFromNotationEntry,
  textContainsSymbolCandidate,
};

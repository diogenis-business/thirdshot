// Generates public/palettes.css for the ?palette= preview switch.
// It copies src/app/globals.css, replaces :root with the palette colors and
// adds an html.palette-<name> prefix to every selector. Runs before dev and
// build, so the palette sheet can never fall behind the main stylesheet.
//
// Palette values are stored in PALETTES below. Any token that is not listed
// keeps its value from src/app/globals.css.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = resolve(root, "src/app/globals.css");
const outPath = resolve(root, "public/palettes.css");

// Token overrides per palette. All other tokens come from :root in globals.css.
const PALETTES = {
  ocean: {
    "--ink": "#121c26",
    "--ink-2": "#323c47",
    "--muted": "#666e76",
    "--faint": "#8b9299",
    "--forest": "#0d2640",
    "--forest-2": "#091a2d",
    "--forest-3": "#153558",
    "--lime": "#69e5d8",
    "--lime-2": "#55d4c7",
    "--lime-ink": "#0d1926",
    "--paper": "#eef2f5",
    "--paper-2": "#e0e6ec",
    "--surface-2": "#f6f8fa",
    "--line": "#dce0e4",
    "--line-strong": "#c8ccd1",
    "--green": "#245080",
    "--shadow-sm": "0 1px 2px rgba(13, 25, 38, 0.06)",
    "--shadow-md": "0 12px 34px rgba(13, 25, 38, 0.1)",
    "--shadow-lg": "0 24px 60px rgba(7, 16, 26, 0.22)",
  },
  clay: {
    "--ink": "#231a15",
    "--ink-2": "#443a35",
    "--muted": "#766f66",
    "--faint": "#99928b",
    "--forest": "#382115",
    "--forest-2": "#28170e",
    "--forest-3": "#4e301f",
    "--lime": "#f18c5d",
    "--lime-2": "#e07949",
    "--lime-ink": "#221711",
    "--paper": "#f5f2ee",
    "--paper-2": "#ece6e0",
    "--surface-2": "#faf8f6",
    "--line": "#e4e0dc",
    "--line-strong": "#d1cdc8",
    "--green": "#714933",
    "--shadow-sm": "0 1px 2px rgba(34, 23, 17, 0.06)",
    "--shadow-md": "0 12px 34px rgba(34, 23, 17, 0.1)",
    "--shadow-lg": "0 24px 60px rgba(23, 14, 10, 0.22)",
  },
  berry: {
    "--ink": "#23151e",
    "--ink-2": "#44353e",
    "--muted": "#766671",
    "--faint": "#998b94",
    "--forest": "#37162b",
    "--forest-2": "#270f1e",
    "--forest-3": "#4d203c",
    "--lime": "#e86e97",
    "--lime-2": "#d75a83",
    "--lime-ink": "#21121c",
    "--paper": "#f5eef3",
    "--paper-2": "#ece0e8",
    "--surface-2": "#faf6f9",
    "--line": "#e4dce1",
    "--line-strong": "#d1c8ce",
    "--green": "#70345a",
    "--shadow-sm": "0 1px 2px rgba(33, 18, 28, 0.06)",
    "--shadow-md": "0 12px 34px rgba(33, 18, 28, 0.1)",
    "--shadow-lg": "0 24px 60px rgba(23, 10, 18, 0.22)",
  },
};

function parseDeclarations(block) {
  const vars = new Map();
  for (const part of block.split(";")) {
    const idx = part.indexOf(":");
    if (idx < 0) continue;
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (name.startsWith("--")) vars.set(name, value);
  }
  return vars;
}

function splitTopLevel(text, sep) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === sep && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function hexToRgb(hex) {
  const clean = hex.replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(clean)) return null;
  return [0, 2, 4].map((i) => parseInt(clean.slice(i, i + 2), 16));
}

// Maps the default palette's hex values to the target palette's values.
function buildColorMap(baseVars, paletteVars) {
  const hex = new Map();
  const rgb = new Map();
  for (const [name, baseValue] of baseVars) {
    const targetValue = paletteVars.get(name) ?? baseValue;
    if (baseValue === targetValue) continue;
    if (!/^#[0-9a-f]{6}$/i.test(baseValue) || !/^#[0-9a-f]{6}$/i.test(targetValue)) continue;
    hex.set(baseValue.toLowerCase(), targetValue.toLowerCase());
    const from = hexToRgb(baseValue);
    const to = hexToRgb(targetValue);
    if (from && to) rgb.set(from.join(", "), to.join(", "));
  }
  return { hex, rgb };
}

function substituteColors(text, colors) {
  return text.replace(
    /#[0-9a-fA-F]{6}\b|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?=\s*[,)])/g,
    (match) => {
      if (match.startsWith("#")) return colors.hex.get(match.toLowerCase()) ?? match;
      const fn = match.startsWith("rgba") ? "rgba" : "rgb";
      const triple = match
        .slice(match.indexOf("(") + 1)
        .split(",")
        .map((n) => Number(n.trim()))
        .join(", ");
      const mapped = colors.rgb.get(triple);
      return mapped ? `${fn}(${mapped}` : match;
    },
  );
}

function prefixSelector(selector, prefix) {
  const sel = selector.trim();
  if (!sel) return sel;
  if (sel === "html") return prefix;
  if (/^html(?=[.[:\s>+~])/.test(sel)) return prefix + sel.slice(4);
  return `${prefix} ${sel}`;
}

// Walks top-level rules. @font-face and @keyframes stay global (they are
// already in globals.css); @media and @supports are copied with their rules
// prefixed.
function transformRules(css, prefix, colors) {
  let out = "";
  let i = 0;
  const n = css.length;
  while (i < n) {
    while (i < n && /\s/.test(css[i])) i++;
    if (i >= n) break;
    if (css[i] === "}") {
      i++;
      continue;
    }
    let start = i;
    let parens = 0;
    let quote = null;
    while (i < n) {
      const ch = css[i];
      if (quote) {
        if (ch === "\\") i++;
        else if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === "(") parens++;
      else if (ch === ")") parens--;
      else if (ch === "{" && parens === 0) break;
      i++;
    }
    if (i >= n) break;
    const prelude = css.slice(start, i).trim();
    i++;
    let depth = 1;
    const bodyStart = i;
    while (i < n && depth > 0) {
      const ch = css[i];
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      i++;
    }
    const body = css.slice(bodyStart, i - 1);

    if (prelude.startsWith("@")) {
      const name = prelude.slice(1).split(/[\s(]/)[0].toLowerCase();
      if (name === "media" || name === "supports" || name === "container") {
        out += `${prelude} {\n${transformRules(body, prefix, colors)}}\n`;
      }
      continue;
    }

    const selectors = splitTopLevel(prelude, ",")
      .map((s) => prefixSelector(s, prefix))
      .join(", ");
    out += `${selectors} { ${substituteColors(body.trim(), colors)} }\n`;
  }
  return out;
}

function build() {
  const source = readFileSync(sourcePath, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const rootMatch = source.match(/:root\s*\{([^}]*)\}/);
  if (!rootMatch) throw new Error("No :root block found in src/app/globals.css");
  const baseVars = parseDeclarations(rootMatch[1]);

  // Drop @font-face blocks and :root; the palette sheet only carries palette rules.
  const rules = source
    .replace(/@font-face\s*\{[^}]*\}/g, "")
    .replace(/:root\s*\{[^}]*\}/, "");

  let css = "/* Generated by scripts/build-palettes.mjs from src/app/globals.css. Do not edit by hand. */\n";
  for (const [name, overrides] of Object.entries(PALETTES)) {
    const vars = new Map(baseVars);
    for (const [token, value] of Object.entries(overrides)) vars.set(token, value);
    const varBlock = [...vars].map(([token, value]) => `  ${token}: ${value};`).join("\n");
    const prefix = `html.palette-${name}`;
    css += `\n/* ===== ${name.toUpperCase()} ===== */\n${prefix} {\n${varBlock}\n}\n`;
    css += transformRules(rules, prefix, buildColorMap(baseVars, vars));
  }

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, css);
  console.log(`Wrote public/palettes.css (${css.length} bytes) from src/app/globals.css`);
}

build();

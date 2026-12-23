// Generates public/palettes.css for the ?palette= preview switch.
// It copies src/app/globals.css, replaces :root with the palette colors and
// adds an html.palette-<name> prefix to every selector. Runs before dev and
// build, so the palette sheet can never fall behind the main stylesheet.
//
// Palette values are stored in PALETTES below. Any token that is not listed
// keeps its value from src/app/globals.css.
//
// Hard-coded colors in globals.css also follow the palette:
// - Colors equal to a default :root token use the palette token.
// - Brand tints and shades (greens, olive-greens and violet tones in the
//   lime/forest hue family) are moved to the palette's lime/forest hue with
//   the same lightness and relative chroma, in OKLCH color space.
// - Other colors (red, amber, blue, clay) are semantic and stay as they are.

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
  gold: {
    "--ink": "#211b12",
    "--ink-2": "#453e32",
    "--muted": "#756e60",
    "--faint": "#9a9386",
    "--forest": "#332a17",
    "--forest-2": "#231c0f",
    "--forest-3": "#473a20",
    "--lime": "#f2c14e",
    "--lime-2": "#e3ad37",
    "--lime-ink": "#221a0b",
    "--paper": "#f6f2e8",
    "--paper-2": "#ede6d6",
    "--surface-2": "#fbf8f1",
    "--line": "#e5decf",
    "--line-strong": "#d2c9b6",
    "--green": "#75561f",
    "--shadow-sm": "0 1px 2px rgba(34, 27, 16, 0.06)",
    "--shadow-md": "0 12px 34px rgba(34, 27, 16, 0.1)",
    "--shadow-lg": "0 24px 60px rgba(20, 16, 9, 0.22)",
  },
  grape: {
    "--ink": "#1e1628",
    "--ink-2": "#3f3549",
    "--muted": "#6e6478",
    "--faint": "#93899c",
    "--forest": "#33204f",
    "--forest-2": "#241538",
    "--forest-3": "#452c68",
    "--lime": "#c9adff",
    "--lime-2": "#b797f7",
    "--lime-ink": "#1c132b",
    "--paper": "#f4f0fa",
    "--paper-2": "#e9e2f2",
    "--surface-2": "#faf8fd",
    "--line": "#e2dbe9",
    "--line-strong": "#cec5d8",
    "--green": "#5c3f8f",
    "--shadow-sm": "0 1px 2px rgba(28, 19, 43, 0.06)",
    "--shadow-md": "0 12px 34px rgba(28, 19, 43, 0.1)",
    "--shadow-lg": "0 24px 60px rgba(17, 10, 28, 0.22)",
  },
  espresso: {
    "--ink": "#241812",
    "--ink-2": "#47372f",
    "--muted": "#7a6a60",
    "--faint": "#9d8e84",
    "--forest": "#3a2418",
    "--forest-2": "#291810",
    "--forest-3": "#523424",
    "--lime": "#e2b07a",
    "--lime-2": "#cf9960",
    "--lime-ink": "#22140c",
    "--paper": "#f6f1ea",
    "--paper-2": "#ece4da",
    "--surface-2": "#fbf8f4",
    "--line": "#e5ddd4",
    "--line-strong": "#d3c8bc",
    "--green": "#6b4529",
    "--shadow-sm": "0 1px 2px rgba(32, 21, 14, 0.06)",
    "--shadow-md": "0 12px 34px rgba(32, 21, 14, 0.1)",
    "--shadow-lg": "0 24px 60px rgba(22, 13, 8, 0.22)",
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

function rgbToHex(rgb) {
  return "#" + rgb.map((n) => Math.min(255, Math.max(0, Math.round(n))).toString(16).padStart(2, "0")).join("");
}

// --- OKLCH color helpers (sRGB <-> OKLab) ---
const toLinear = (c) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};
const fromLinear = (v) => {
  const c = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return Math.min(255, Math.max(0, c * 255));
};
function rgbToOklch([r, g, b]) {
  const R = toLinear(r), G = toLinear(g), B = toLinear(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const Bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, Bb), (Math.atan2(Bb, A) * 180 / Math.PI + 360) % 360];
}
function oklchToRgb([L, C, h]) {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
  const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
  const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
  return [
    fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}
const shortestHueDelta = (from, to) => {
  let d = (to - from) % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
};
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

// The default theme's brand colors live on a hue line from lime to green.
// Tints and shades in that family are moved onto the palette's own lime-green
// hue line, keeping lightness (nearly) and relative chroma.
function buildTintMapper(baseLimeHex, baseGreenHex, limeHex, greenHex) {
  const bL = rgbToOklch(hexToRgb(baseLimeHex));
  const bG = rgbToOklch(hexToRgb(baseGreenHex));
  const tL = rgbToOklch(hexToRgb(limeHex));
  const tG = rgbToOklch(hexToRgb(greenHex));
  const hueSpan = bG[2] - bL[2];
  const targetHueSpan = shortestHueDelta(tL[2], tG[2]);

  return function map(hex) {
    const [L, C, h] = rgbToOklch(hexToRgb(hex));
    if (C < 0.005) return hex; // neutral gray: leave alone
    const violet = h >= 290 && h <= 345;
    const brand = h >= 100 && h <= 175;
    if (!brand && !violet) return hex; // semantic red, amber, blue, clay

    const pos = violet ? 1 : clamp((h - bL[2]) / hueSpan, 0, 1);
    const hue = tL[2] + pos * targetHueSpan;
    const chromaRatio = 1 + (tL[1] / bL[1] - 1) * (1 - pos) + (tG[1] / bG[1] - 1) * pos;
    const lightnessDelta = (tL[0] - bL[0]) * (1 - pos) + (tG[0] - bG[0]) * pos;
    const anchorChroma = bL[1] * (1 - pos) + bG[1] * pos;
    // Light tints have little chroma, so they keep their lightness; stronger
    // brand colors take the palette's lightness shift (weighted by chroma).
    const weight = violet ? 0 : clamp(C / anchorChroma, 0, 1);
    const L2 = clamp(L + lightnessDelta * weight, 0.05, 0.995);
    const C2 = clamp(C * chromaRatio * (violet ? 0.7 : 1), 0, 0.35);
    return rgbToHex(oklchToRgb([L2, C2, hue]));
  };
}

// Maps the default palette's tokens and brand tints to the target palette.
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
  const mapTint = buildTintMapper(
    baseVars.get("--lime"),
    baseVars.get("--green"),
    paletteVars.get("--lime"),
    paletteVars.get("--green"),
  );
  function mapHex(value) {
    const key = value.toLowerCase();
    if (hex.has(key)) return hex.get(key);
    const tinted = mapTint(key);
    return tinted !== key ? tinted : null;
  }
  function mapTriple(triple) {
    if (rgb.has(triple)) return rgb.get(triple);
    const hexValue = rgbToHex(triple.split(",").map(Number));
    const tinted = mapTint(hexValue);
    if (tinted === hexValue) return null;
    return hexToRgb(tinted).join(", ");
  }
  return { mapHex, mapTriple };
}

function substituteColors(text, colors) {
  return text.replace(
    /#[0-9a-fA-F]{6}\b|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?=\s*[,)])/g,
    (match) => {
      if (match.startsWith("#")) return colors.mapHex(match) ?? match;
      const fn = match.startsWith("rgba") ? "rgba" : "rgb";
      const triple = match
        .slice(match.indexOf("(") + 1)
        .split(",")
        .map((n) => Number(n.trim()))
        .join(", ");
      const mapped = colors.mapTriple(triple);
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

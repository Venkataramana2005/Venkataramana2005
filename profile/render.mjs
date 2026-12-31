// Draws every profile card in light and dark mode into profile/cards/, writes README.md,
// and writes profile/preview.html (self-contained, for checking at GitHub's README width).
// Run after fetch.mjs (optional). Without profile/data/github.json, cards use sample data.
import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import * as SI from "simple-icons";
import subsetFont from "subset-font";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const cardsDir = join(here, "cards");
const fontDir = join(root, "node_modules/@fontsource/jetbrains-mono/files");
const config = JSON.parse(await readFile(join(here, "config.json"), "utf8"));
const CYCLE = 12; // seconds per build-hold-clear loop (spec: 10 to 14)

// ---------- colours (from the spec) ----------
const THEMES = {
  light: {
    name: "light",
    bg: "#FBF3EC", border: "#EAD3CC", text: "#1E0B0C", muted: "#7A5E5A",
    levels: ["#F1E2DD", "#F7C6BF", "#F08A80", "#E1141A", "#9A0B10"],
    accent: "#E1141A",
  },
  dark: {
    name: "dark",
    bg: "#140A0B", border: "#2E1A1C", text: "#FBF3EC", muted: "#A98F8B",
    levels: ["#24100F", "#5A0D12", "#9A1218", "#E1141A", "#FF5A5E"],
    accent: "#FF5A5E",
  },
};

const LANGUAGE_COLOURS = {
  Python: "#3572A5", JavaScript: "#f1e05a", TypeScript: "#3178c6", Jupyter: "#DA5B0B",
  HTML: "#e34c26", CSS: "#563d7c", Shell: "#89e051", Other: "#878787",
};

// 5x7 pixel font for the header name (A-Z; anything else is blank).
const GLYPHS = {
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  C: [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."],
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  G: [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".####"],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: [".###.", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."],
  J: ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
  K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  M: ["#...#", "##.##", "#.#.#", "#...#", "#...#", "#...#", "#...#"],
  N: ["#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  Q: [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  V: ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "##.##", "#...#"],
  X: ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  Z: ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
  " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."],
};

// ---------- helpers ----------
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const r2 = (n) => Math.round(n * 100) / 100;
const hash7 = (s) => createHash("sha1").update(s).digest("hex").slice(0, 7);
const delay = (i, step) => r2(i * step);

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function exists(p) { try { await access(p); return true; } catch { return false; } }

// ---------- data ----------
function sampleData() {
  const rnd = mulberry32(7);
  const start = Date.UTC(2026, 0, 1);
  const calendar = [];
  for (let i = 0; i < 365; i++) {
    const d = new Date(start + i * 864e5);
    calendar.push({ date: d.toISOString().slice(0, 10), count: rnd() < 0.25 ? 0 : Math.floor(rnd() * 12) });
  }
  return {
    sample: true, commits: 412, pullRequests: 37, issues: 12, stars: 58, repos: 14,
    contributionTotal: calendar.reduce((s, d) => s + d.count, 0),
    languages: { Python: { size: 620 }, Jupyter: { size: 180 }, HTML: { size: 90 }, Other: { size: 60 } },
    calendar,
  };
}

async function loadData() {
  const p = join(here, "data", "github.json");
  if (!(await exists(p))) return sampleData();
  return { ...JSON.parse(await readFile(p, "utf8")), sample: false };
}

function streaks(days) {
  let longest = { len: 0, startIdx: 0, endIdx: 0 };
  let run = 0, runStart = 0;
  days.forEach((d, i) => {
    if (d.count > 0) {
      if (run === 0) runStart = i;
      run++;
      if (run > longest.len) longest = { len: run, startIdx: runStart, endIdx: i };
    } else run = 0;
  });
  let end = days.length - 1;
  if (end >= 0 && days[end].count === 0) end--;
  let cur = 0, curStart = end;
  for (let i = end; i >= 0 && days[i].count > 0; i--) { cur++; curStart = i; }
  return {
    longest: { len: longest.len, start: days[longest.startIdx]?.date, end: days[longest.endIdx]?.date, startIdx: longest.startIdx, endIdx: longest.endIdx },
    current: { len: cur, start: cur ? days[curStart].date : null, end: cur ? days[end].date : null },
  };
}

function fmtDay(iso) {
  if (!iso) return "";
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

// ---------- icons ----------
const iconCache = new Map();
function logoFor(slug) {
  const key = "si" + slug.charAt(0).toUpperCase() + slug.slice(1);
  const icon = SI[key];
  return icon ? { path: icon.path, title: icon.title } : null;
}
// Simple line icons for links with no simple-icons logo (LinkedIn) and as fallbacks.
const LINE_ICONS = {
  linkedin: (c) => `<rect x="2.5" y="2.5" width="19" height="19" rx="3" fill="none" stroke="${c}" stroke-width="1.8"/><path d="M7 10v7M7 7v.01M11 17v-7M11 13c0-2 1.5-3 3-3s3 1 3 3v4" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round"/>`,
};

// ---------- card builder ----------
class Card {
  constructor(id, width, height, theme) {
    this.id = id; this.w = width; this.h = height; this.t = theme;
    this.body = []; this.chars = new Set(); this.defs = []; this.keyframesExtra = [];
  }
  add(s) { this.body.push(s); }
  rect(x, y, w, h, o = {}) {
    const { rx = 0, fill = this.t.border, stroke, cls = "", style = "" } = o;
    this.add(`<rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" rx="${rx}" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="1"` : ""}${cls ? ` class="${cls}"` : ""}${style ? ` style="${style}"` : ""}/>`);
  }
  text(x, y, str, o = {}) {
    const { size = 14, weight = 400, fill = this.t.text, anchor = "start", cls = "" } = o;
    for (const ch of String(str)) this.chars.add(ch);
    this.add(`<text x="${r2(x)}" y="${r2(y)}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" class="jb${cls ? " " + cls : ""}">${esc(str)}</text>`);
  }
  raw(s) { this.add(s); }

  async svg(label) {
    const faces = [];
    const text = [...this.chars].join("");
    if (text.length) {
      for (const [weight, file] of [[400, "jetbrains-mono-latin-400-normal.woff2"], [700, "jetbrains-mono-latin-700-normal.woff2"]]) {
        const sub = await subsetFont(await readFile(join(fontDir, file)), text, { targetFormat: "woff2" });
        faces.push(`@font-face{font-family:'JBM';font-weight:${weight};src:url(data:font/woff2;base64,${sub.toString("base64")}) format('woff2');}`);
      }
    }
    const css = `${faces.join("")}
.jb{font-family:'JBM',ui-monospace,Menlo,Consolas,monospace}
.b{transform-box:fill-box;transform-origin:center}
.flip{transform-box:fill-box;transform-origin:center}
.drop{transform-box:fill-box;transform-origin:bottom center}
@media (prefers-reduced-motion: no-preference){
.b{animation:build ${CYCLE}s ease-in-out infinite both}
.flip{animation:flip ${CYCLE}s ease-in-out infinite both}
.drop{animation:drop ${CYCLE}s ease-in-out infinite both}
.grow{animation:grow ${CYCLE}s ease-in-out infinite both}
.sweep{animation:sweep ${CYCLE}s ease-in-out infinite both}
.draw{animation:draw ${CYCLE}s linear infinite both}
}
@keyframes build{0%{opacity:0;transform:scale(.4)}8%{opacity:1;transform:scale(1)}78%{opacity:1;transform:scale(1)}86%{opacity:0;transform:scale(.4)}100%{opacity:0;transform:scale(.4)}}
@keyframes flip{0%{opacity:0;transform:rotateX(90deg)}10%{opacity:1;transform:rotateX(0)}78%{opacity:1;transform:rotateX(0)}86%{opacity:0;transform:rotateX(-90deg)}100%{opacity:0;transform:rotateX(-90deg)}}
@keyframes drop{0%{opacity:0;transform:translateY(-26px)}10%{opacity:1;transform:translateY(0)}78%{opacity:1;transform:translateY(0)}86%{opacity:0;transform:translateY(0)}100%{opacity:0;transform:translateY(0)}}
@keyframes grow{0%{transform:scaleY(0)}12%{transform:scaleY(1)}78%{transform:scaleY(1)}86%{transform:scaleY(0)}100%{transform:scaleY(0)}}
@keyframes sweep{0%{transform:translateX(-520px)}55%{transform:translateX(900px)}100%{transform:translateX(900px)}}
${this.keyframesExtra.join("\n")}
@media (prefers-reduced-motion: reduce){
.b,.flip,.drop,.grow,.sweep,.draw{animation:none !important}
}`;
    const defs = this.defs.length ? `<defs>${this.defs.join("")}</defs>` : "";
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${this.w}" height="${this.h}" viewBox="0 0 ${this.w} ${this.h}" role="img" aria-label="${esc(label)}">
<title>${esc(label)}</title>
<style>${css}</style>
${defs}
${this.body.join("\n")}
</svg>
`;
  }
}

// ---------- cards ----------
function lastDays(calendar, n) {
  const days = calendar.slice(-n);
  return Array.from({ length: n }, (_, i) => days[i - (n - days.length)] ?? { count: 0 });
}

function levelFor(count, max) {
  if (count <= 0) return 0;
  return Math.min(4, Math.max(1, Math.ceil((count / Math.max(1, max)) * 4)));
}

async function photoLevels() {
  // Returns 40x40 luminance buckets 0 (dark) .. 4 (bright), or a silhouette if no photo.
  const photoPath = join(root, config.photo);
  const cells = new Array(40 * 40);
  if (await exists(photoPath)) {
    const { data } = await sharp(photoPath)
      .resize(40, 40, { fit: "cover", position: "attention" })
      .greyscale().raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < 1600; i++) cells[i] = Math.min(4, Math.floor(data[i] / 52));
    return { cells, placeholder: false };
  }
  // Placeholder: a simple head-and-shoulders silhouette until profile/photo.jpg exists.
  for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) {
    const head = ((x - 20) / 9) ** 2 + ((y - 15) / 11) ** 2 <= 1;
    const shoulders = ((x - 20) / 17) ** 2 + ((y - 47) / 16) ** 2 <= 1;
    cells[y * 40 + x] = head || shoulders ? 0 : 4;
  }
  return { cells, placeholder: true };
}

async function headerCard(theme, data) {
  const c = new Card("header", 1280, 420, theme);
  c.rect(0, 0, 1280, 420, { rx: 16, fill: theme.bg, stroke: theme.border });
  c.defs.push(`<linearGradient id="sweepg" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="${theme.text}" stop-opacity="0"/><stop offset="0.5" stop-color="${theme.text}" stop-opacity="0.22"/><stop offset="1" stop-color="${theme.text}" stop-opacity="0"/></linearGradient><clipPath id="gridclip"><rect x="420" y="60" width="816" height="112"/></clipPath>`);

  // Photo as 40x40 squares. Dark features read deep in light mode and bright in dark mode.
  const { cells, placeholder } = await photoLevels();
  for (let i = 0; i < 1600; i++) {
    const x = i % 40, y = Math.floor(i / 40), lum = cells[i];
    const fill = theme.name === "light" ? theme.levels[4 - lum] : theme.levels[lum];
    c.rect(48 + x * 7, 60 + y * 7, 6, 6, { rx: 1.5, fill });
  }

  // Contribution background (real data when available, otherwise random) with the name lit on top.
  const COLS = 51, ROWS = 7, GX = 420, GY = 60, P = 16, S = 13;
  const bgDays = lastDays(data.calendar ?? [], COLS * ROWS);
  const max = Math.max(1, ...bgDays.map((d) => d.count));
  const rnd = mulberry32(42);
  for (let i = 0; i < COLS * ROWS; i++) {
    const col = Math.floor(i / ROWS), row = i % ROWS;
    const lvl = data.sample ? (rnd() < 0.3 ? 0 : Math.ceil(rnd() * 4)) : levelFor(bgDays[i].count, max);
    c.rect(GX + col * P, GY + row * P, S, S, { rx: 3, fill: lvl === 0 ? theme.border : theme.levels[Math.min(1, lvl - 1)] });
  }
  const name = config.shortName.toUpperCase().slice(0, 8);
  const START_COL = 4;
  let glyphCol = 0;
  for (const ch of name) {
    const g = GLYPHS[ch] ?? GLYPHS[" "];
    for (let row = 0; row < 7; row++) for (let col = 0; col < 5; col++) {
      if (g[row][col] !== "#") continue;
      const gx = START_COL + glyphCol + col;
      c.rect(GX + gx * P, GY + row * P, S, S, { rx: 3, fill: theme.accent, cls: "b", style: `animation-delay:${delay(glyphCol + col, 0.04)}s` });
    }
    glyphCol += 6;
  }
  c.raw(`<g clip-path="url(#gridclip)"><rect class="sweep" x="${GX}" y="${GY - 4}" width="260" height="${ROWS * P + 8}" fill="url(#sweepg)"/></g>`);

  c.text(420, 226, config.role, { size: 20, weight: 700 });
  c.text(420, 258, config.location, { size: 15, fill: theme.muted });
  if (placeholder) c.text(420, 296, "Photo placeholder: add profile/photo.jpg and re-render", { size: 12, fill: theme.muted });
  else if (data.sample) c.text(420, 296, "Sample data for the background grid", { size: 12, fill: theme.muted });
  return c;
}

function wrap(str, max) {
  const words = str.split(/\s+/); const lines = []; let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > max) { if (line) lines.push(line); line = w; }
    else line = (line + " " + w).trim();
  }
  if (line) lines.push(line);
  return lines;
}

function aboutCard(theme) {
  const c = new Card("about", 1280, 320, theme);
  c.rect(0, 0, 1280, 320, { rx: 16, fill: theme.bg, stroke: theme.border });
  c.text(36, 44, "git log --graph --oneline", { size: 15, weight: 700 });
  const commits = config.about.slice(0, 4);
  const top = 84, step = 52;
  const lineLen = (commits.length - 1) * step + 10;
  c.keyframesExtra.push(`@media (prefers-reduced-motion: no-preference){.brdraw{animation:drawbr ${CYCLE}s linear infinite both}}`);
  c.keyframesExtra.push(`@keyframes drawbr{0%{stroke-dashoffset:${lineLen}}40%{stroke-dashoffset:0}78%{stroke-dashoffset:0}86%{stroke-dashoffset:${lineLen}}100%{stroke-dashoffset:${lineLen}}}`);
  c.raw(`<path d="M44 ${top} L44 ${top + (commits.length - 1) * step}" stroke="${theme.accent}" stroke-width="2" fill="none" stroke-dasharray="${lineLen}" class="brdraw"/>`);
  commits.forEach((item, i) => {
    const y = top + i * step;
    const hash = hash7(`${item.message}${item.when}`);
    c.raw(`<circle cx="44" cy="${y}" r="5" fill="${i === 0 ? theme.accent : theme.bg}" stroke="${theme.accent}" stroke-width="2" class="b" style="animation-delay:${delay(i, 0.25)}s"/>`);
    const head = i === 0 ? "(HEAD -> main) " : "";
    c.text(70, y + 5, hash, { size: 14, fill: theme.accent, weight: 700 });
    let mx = 70 + hash.length * 8.4 + 16;
    if (head) {
      c.text(mx, y + 5, head.trim(), { size: 14, fill: theme.accent });
      mx += head.trim().length * 8.4 + 16;
    }
    c.text(mx, y + 5, item.message, { size: 14 });
    c.text(1244, y + 5, item.when, { size: 13, fill: theme.muted, anchor: "end" });
  });
  return c;
}

async function stackCard(theme) {
  const c = new Card("stack", 1280, 330, theme);
  c.rect(0, 0, 1280, 330, { rx: 16, fill: theme.bg, stroke: theme.border });
  c.text(36, 44, "Stack", { size: 18, weight: 700 });
  const TILE_W = 144, TILE_H = 104, GAP = 10, X0 = (1280 - (8 * TILE_W + 7 * GAP)) / 2;
  config.stack.slice(0, 16).forEach((slug, i) => {
    const col = i % 8, row = Math.floor(i / 8);
    const x = X0 + col * (TILE_W + GAP), y = 70 + row * (TILE_H + 12);
    const logo = logoFor(slug);
    const label = logo ? logo.title : slug;
    c.raw(`<g class="flip" style="animation-delay:${delay(i, 0.06)}s">`);
    c.rect(x, y, TILE_W, TILE_H, { rx: 12, fill: theme.bg, stroke: theme.border });
    if (logo) {
      c.raw(`<path transform="translate(${r2(x + TILE_W / 2 - 14)} ${r2(y + 16)}) scale(${r2(28 / 24)})" d="${logo.path}" fill="${theme.text}"/>`);
    } else {
      c.rect(x + TILE_W / 2 - 14, y + 16, 28, 28, { rx: 6, fill: theme.accent });
    }
    c.raw(`</g>`);
    c.text(x + TILE_W / 2, y + 74, label.length > 14 ? label.slice(0, 13) + "…" : label, { size: 13, anchor: "middle" });
  });
  return c;
}

function statsCard(theme, data) {
  const c = new Card("stats", 630, 320, theme);
  c.rect(0, 0, 630, 320, { rx: 16, fill: theme.bg, stroke: theme.border });
  c.text(28, 44, "Stats", { size: 18, weight: 700 });
  const items = [["commits", data.commits], ["PRs", data.pullRequests], ["issues", data.issues], ["stars", data.stars], ["repos", data.repos]];
  const maxV = Math.max(1, ...items.map(([, v]) => v));
  const BASE = 280, BLOCK = 12, PITCH = 16, MAX_BLOCKS = 12;
  items.forEach(([label, value], i) => {
    const cx = 92 + i * 116;
    const n = Math.max(1, Math.round((Math.log10(value + 1) / Math.log10(maxV + 1)) * MAX_BLOCKS));
    for (let k = 0; k < n; k++) {
      c.rect(cx - 28, BASE - (k + 1) * PITCH + (PITCH - BLOCK), 56, BLOCK, { rx: 3, fill: theme.levels[Math.min(4, 1 + Math.floor(k / 3))], cls: "drop", style: `animation-delay:${delay(i, 0.1) + delay(k, 0.04)}s` });
    }
    c.text(cx, BASE - n * PITCH - 12, String(value), { size: 18, weight: 700, anchor: "middle" });
    c.text(cx, BASE + 26, label, { size: 13, fill: theme.muted, anchor: "middle" });
  });
  c.rect(28, BASE + 2, 574, 1, { fill: theme.border });
  if (data.sample) c.text(602, 44, "Sample data", { size: 11, fill: theme.muted, anchor: "end" });
  return c;
}

function languagesCard(theme, data) {
  const c = new Card("languages", 630, 320, theme);
  c.rect(0, 0, 630, 320, { rx: 16, fill: theme.bg, stroke: theme.border });
  c.text(28, 44, "Languages", { size: 18, weight: 700 });
  const entries = Object.entries(data.languages).map(([name, v]) => ({ name, size: v.size, color: v.color ?? LANGUAGE_COLOURS[name] ?? theme.accent }))
    .sort((a, b) => b.size - a.size);
  const total = entries.reduce((s, e) => s + e.size, 0) || 1;
  // Allocate 100 squares, one per percent, largest share first, rounding remainder to the top.
  const counts = entries.map((e) => Math.floor((e.size / total) * 100));
  let rest = 100 - counts.reduce((s, n) => s + n, 0);
  for (let i = 0; rest > 0 && entries.length; i = (i + 1) % entries.length, rest--) counts[i]++;
  const squares = [];
  entries.forEach((e, i) => { for (let k = 0; k < counts[i]; k++) squares.push(e.color); });
  for (let i = 0; i < 100; i++) {
    const col = i % 10, row = Math.floor(i / 10);
    c.rect(28 + col * 18, 64 + row * 18, 15, 15, { rx: 3, fill: squares[i] ?? theme.border, cls: "b", style: `animation-delay:${delay(i, 0.02)}s` });
  }
  entries.slice(0, 6).forEach((e, i) => {
    const y = 80 + i * 34;
    c.rect(268, y - 10, 12, 12, { rx: 3, fill: e.color });
    c.text(288, y, e.name, { size: 15 });
    c.text(602, y, `${Math.round((e.size / total) * 100)}%`, { size: 15, anchor: "end", fill: theme.muted });
  });
  if (data.sample) c.text(602, 300, "Sample data", { size: 11, fill: theme.muted, anchor: "end" });
  return c;
}

function streakCard(theme, data) {
  const c = new Card("streak", 1280, 290, theme);
  c.rect(0, 0, 1280, 290, { rx: 16, fill: theme.bg, stroke: theme.border });
  c.text(36, 44, "Contributions", { size: 18, weight: 700 });
  const days = data.calendar;
  const { longest, current } = streaks(days);
  const max = Math.max(1, ...days.map((d) => d.count));
  const P = 16, S = 12, GX = 36, GY = 72;
  days.forEach((d, i) => {
    const col = Math.floor(i / 7), row = i % 7;
    const lvl = levelFor(d.count, max);
    const inLongest = i >= longest.startIdx && i <= longest.endIdx && longest.len > 0;
    const fill = lvl === 0 ? theme.border : theme.levels[lvl];
    c.rect(GX + col * P, GY + row * P, S, S, inLongest
      ? { rx: 2, fill: theme.accent, cls: "b", style: `animation-delay:${delay(i - longest.startIdx, 0.05)}s` }
      : { rx: 2, fill });
  });
  const PX = 920;
  c.text(PX, 96, String(data.contributionTotal), { size: 30, weight: 700 });
  c.text(PX, 120, "total contributions", { size: 13, fill: theme.muted });
  c.text(PX, 170, `${current.len} ${current.len === 1 ? "day" : "days"}`, { size: 22, weight: 700 });
  c.text(PX, 192, "current streak", { size: 13, fill: theme.muted });
  c.text(PX, 213, current.len ? `${fmtDay(current.start)} to ${fmtDay(current.end)}` : "none right now", { size: 12, fill: theme.muted });
  c.text(PX, 250, `${longest.len} ${longest.len === 1 ? "day" : "days"}`, { size: 22, weight: 700, fill: theme.accent });
  c.text(PX, 272, longest.len ? `longest: ${fmtDay(longest.start)} to ${fmtDay(longest.end)}` : "longest streak", { size: 12, fill: theme.muted });
  if (data.sample) c.text(1244, 44, "Sample data", { size: 11, fill: theme.muted, anchor: "end" });
  return c;
}

function projectsHeadingCard(theme) {
  const c = new Card("projects-heading", 1280, 90, theme);
  c.rect(0, 0, 1280, 90, { rx: 16, fill: theme.bg, stroke: theme.border });
  c.text(36, 54, "Projects", { size: 20, weight: 700 });
  c.text(170, 54, "selected repositories", { size: 14, fill: theme.muted });
  return c;
}

function projectCard(theme, p) {
  const c = new Card(`project-${p.name}`, 630, 180, theme);
  c.rect(0, 0, 630, 180, { rx: 16, fill: theme.bg, stroke: theme.border });
  c.text(28, 44, p.name, { size: 17, weight: 700 });
  wrap(p.description, 60).slice(0, 2).forEach((line, i) => c.text(28, 72 + i * 20, line, { size: 14, fill: theme.muted }));
  const lang = p.language || "";
  if (lang) {
    const colour = LANGUAGE_COLOURS[lang] ?? theme.accent;
    c.raw(`<circle cx="34" cy="128" r="6" fill="${colour}"/>`);
    c.text(46, 133, lang, { size: 13 });
  }
  let x = 28;
  for (const tag of p.tags.slice(0, 4)) {
    const w = tag.length * 7.6 + 18;
    c.rect(x, 146, w, 22, { rx: 11, fill: theme.levels[0] === theme.bg ? theme.border : theme.border });
    c.text(x + w / 2, 161, tag, { size: 12, anchor: "middle", fill: theme.text });
    x += w + 8;
  }
  return c;
}

function linkCard(theme, key, url) {
  const c = new Card(`link-${key}`, 300, 80, theme);
  c.rect(0, 0, 300, 80, { rx: 14, fill: theme.bg, stroke: theme.border });
  const logo = key === "linkedin" ? null : logoFor(key === "email" ? "gmail" : key);
  if (logo) c.raw(`<path transform="translate(22 26) scale(1)" d="${logo.path}" fill="${theme.text}"/>`);
  else c.raw(`<g transform="translate(22 26)">${LINE_ICONS.linkedin(theme.text)}</g>`);
  const label = { github: "GitHub", instagram: "Instagram", linkedin: "LinkedIn", email: "Email" }[key];
  c.text(62, 46, label, { size: 16, weight: 700 });
  c.text(62, 66, url.replace(/^mailto:/, "").replace(/^https?:\/\//, "").slice(0, 26), { size: 11, fill: theme.muted });
  return c;
}

function footerCard(theme) {
  const c = new Card("footer", 1280, 130, theme);
  c.rect(0, 0, 1280, 130, { rx: 16, fill: theme.bg, stroke: theme.border });
  c.text(40, 50, "git push origin main", { size: 17, weight: 700 });
  for (let i = 0; i < 52; i++) {
    c.rect(40 + i * 22, 72, 14, 14, { rx: 3, fill: theme.accent, cls: "b", style: `animation-delay:${delay(i, 0.03)}s` });
  }
  c.text(40, 114, "Everything up-to-date", { size: 14, fill: theme.muted });
  return c;
}

// ---------- build ----------
const data = await loadData();
const projectsWithColour = config.projects.slice(0, 4);
const linkEntries = Object.entries(config.links).filter(([, url]) => url);

const cards = []; // { id, width, build(theme) -> Card }
async function buildAll(theme) {
  const out = {};
  out.header = await headerCard(theme, data);
  out.about = aboutCard(theme);
  out.stack = await stackCard(theme);
  out.stats = statsCard(theme, data);
  out.languages = languagesCard(theme, data);
  out.streak = streakCard(theme, data);
  out["projects-heading"] = projectsHeadingCard(theme);
  projectsWithColour.forEach((p, i) => { out[`project${i}`] = projectCard(theme, p); });
  linkEntries.forEach(([key, url]) => { out[`link-${key}`] = linkCard(theme, key, url); });
  out.footer = footerCard(theme);
  return out;
}

await mkdir(cardsDir, { recursive: true });
const svgs = { light: {}, dark: {} };
for (const theme of [THEMES.light, THEMES.dark]) {
  const built = await buildAll(theme);
  for (const [id, card] of Object.entries(built)) {
    const svg = await card.svg(labelFor(id, data));
    svgs[theme.name][id] = svg;
    await writeFile(join(cardsDir, `${id}-${theme.name}.svg`), svg);
  }
}

function labelFor(id, d) {
  const sample = d.sample ? " (sample data)" : "";
  const map = {
    header: `${config.shortName}: ${config.role}, ${config.location}`,
    about: `Recent commits: ${config.about.slice(0, 4).map((a) => a.message).join("; ")}`,
    stack: `Stack: ${config.stack.join(", ")}`,
    stats: `GitHub stats${sample}: ${d.commits} commits, ${d.pullRequests} pull requests, ${d.issues} issues, ${d.stars} stars, ${d.repos} repositories`,
    languages: `Languages${sample}: ${Object.keys(d.languages).slice(0, 4).join(", ")}`,
    streak: `Contributions${sample}: ${d.contributionTotal} total`,
    "projects-heading": "Projects",
    footer: "git push origin main. Everything up-to-date.",
  };
  if (map[id]) return map[id];
  if (id.startsWith("project")) {
    const p = projectsWithColour[Number(id.replace("project", ""))];
    return `Project ${p.name}: ${p.description}`;
  }
  if (id.startsWith("link-")) return `${id.replace("link-", "")} link`;
  return id;
}

// ---------- README ----------
const pic = (id, alt, width = "100%") =>
  `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${id}-dark.svg"><img alt="${esc(alt)}" src="profile/cards/${id}-light.svg" width="${width}"></picture>`;
const linked = (url, html) => `<a href="${esc(url)}">${html}</a>`;
const projectsHtml = projectsWithColour.map((p, i) => linked(p.url, pic(`project${i}`, `Project ${p.name}: ${p.description}`, "49%"))).reduce((rows, html, i) => {
  if (i % 2 === 0) rows.push([html]); else rows[rows.length - 1].push(html);
  return rows;
}, []).map((pair) => `<p align="center">${pair.join(" ")}</p>`).join("\n");
const linksHtml = `<p align="center">${linkEntries.map(([k, url]) => linked(k === "email" ? `mailto:${url}` : url, pic(`link-${k}`, `${k} link`, "23%"))).join(" ")}</p>`;

const readme = `<p align="center">
${pic("header", `${config.shortName}: ${config.role}, ${config.location}`)}
</p>

<p align="center">
${pic("about", "Recent commits")}
</p>

<p align="center">
${pic("stack", `Stack: ${config.stack.join(", ")}`)}
</p>

<p align="center">
${pic("stats", "GitHub stats", "49%")} ${pic("languages", "Languages", "49%")}
</p>

<p align="center">
${pic("streak", "Contributions and streaks")}
</p>

<p align="center">
${pic("projects-heading", "Projects")}
</p>

${projectsHtml}

${linksHtml}

<p align="center">
${pic("footer", "git push origin main. Everything up-to-date.")}
</p>
`;
await writeFile(join(root, "README.md"), readme);

// ---------- preview (self-contained, at GitHub's README width) ----------
const dataUri = (svg) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
const previewImg = (svg, alt, w) => `<img alt="${esc(alt)}" src="${dataUri(svg)}" style="width:${w}">`;
const previewBlock = (mode) => {
  const s = svgs[mode];
  const bg = mode === "light" ? "#ffffff" : "#0d1117";
  const row = (names, w) => names.map((n) => `<span>${previewImg(s[n], n, w)}</span>`).join("");
  return `<section style="background:${bg};padding:16px"><div style="width:896px;margin:0 auto">
  <p>${row(["header"], "100%")}</p>
  <p>${row(["about"], "100%")}</p>
  <p>${row(["stack"], "100%")}</p>
  <p style="display:flex;gap:8px">${row(["stats"], "49%")}${row(["languages"], "49%")}</p>
  <p>${row(["streak"], "100%")}</p>
  <p>${row(["projects-heading"], "100%")}</p>
  <p style="display:flex;flex-wrap:wrap;gap:8px">${projectsWithColour.map((_, i) => row([`project${i}`], "49%")).join("")}</p>
  <p style="display:flex;gap:8px">${linkEntries.map(([k]) => row([`link-${k}`], "23%")).join("")}</p>
  <p>${row(["footer"], "100%")}</p>
  </div></section>`;
};
await writeFile(join(here, "preview.html"), `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Profile cards preview</title>
<style>body{margin:0;font-family:system-ui,sans-serif}section p{margin:0 0 8px}img{display:block;max-width:100%}</style></head>
<body><h2 style="padding:12px 16px;margin:0">Light (GitHub README width, 896px)</h2>${previewBlock("light")}
<h2 style="padding:12px 16px;margin:0">Dark</h2>${previewBlock("dark")}</body></html>`);

console.log(`Rendered ${Object.keys(svgs.light).length} cards x 2 themes into profile/cards/, wrote README.md and profile/preview.html.`);
if (data.sample) console.log("Note: no GitHub data found, so sample data was used (labelled on the cards).");

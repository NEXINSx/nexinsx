import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import * as simpleIcons from 'simple-icons';

const PROFILE_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(PROFILE_DIR, '..');
const CONFIG_PATH = path.join(PROFILE_DIR, 'config.json');
const DATA_PATH = path.join(PROFILE_DIR, 'data', 'github.json');
const CARDS_DIR = path.join(PROFILE_DIR, 'cards');
const FONT_DIR = path.join(PROFILE_DIR, 'fonts');

const W = 1280;
const HALF = 630;
const README_WIDTH = 880;
const CYCLE = 10.8;

const FONT_REGULAR = readFileSync(path.join(FONT_DIR, 'JetBrainsMono-Regular.ttf'));
const FONT_BOLD = readFileSync(path.join(FONT_DIR, 'JetBrainsMono-Bold.ttf'));

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const THEMES = {
  light: {
    key: 'light',
    bg: '#FBF3EC',
    border: '#EAD3CC',
    text: '#1E0B0C',
    muted: '#7A5E5A',
    panel: '#F7EAE4',
    panelSoft: '#F3E2DB',
    squares: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'],
    photo: ['#F1E2DD', '#F8D9D3', '#F7C6BF', '#F3AAA2', '#F08A80', '#E1141A', '#9A0B10'],
    accent: '#E1141A',
    hot: '#E1141A',
    deep: '#9A0B10',
    graphLine: '#D8B9B2',
    lang: ['#9A0B10', '#E1141A', '#F08A80', '#F7C6BF', '#7A5E5A', '#D8BCB4'],
  },
  dark: {
    key: 'dark',
    bg: '#140A0B',
    border: '#2E1A1C',
    text: '#FBF3EC',
    muted: '#A98F8B',
    panel: '#1C1011',
    panelSoft: '#241416',
    squares: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'],
    photo: ['#24100F', '#3A0D11', '#5A0D12', '#861017', '#B51219', '#E1141A', '#FF5A5E'],
    accent: '#E1141A',
    hot: '#FF5A5E',
    deep: '#E1141A',
    graphLine: '#4B2528',
    lang: ['#FF5A5E', '#E1141A', '#9A1218', '#5A0D12', '#A98F8B', '#6B4546'],
  },
};

/* -------------------------------------------------------------------------- */
/* Small utilities                                                            */
/* -------------------------------------------------------------------------- */

const r2 = (value) => Math.round(value * 100) / 100;
const r3 = (value) => Math.round(value * 1000) / 1000;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function esc(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function decodeEntities(value) {
  return String(value)
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)));
}

function hash32(value) {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseISO(value) {
  const [year, month, day] = String(value).split('-').map(Number);
  return new Date(Date.UTC(year, (month || 1) - 1, day || 1));
}

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(date, amount) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + amount);
  return next;
}

function formatDate(value) {
  const date = value instanceof Date ? value : parseISO(value);
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
}

function formatRange(startISO, endISO) {
  if (!startISO || !endISO) return 'No active streak';
  const start = parseISO(startISO);
  const end = parseISO(endISO);
  const sameYear = start.getUTCFullYear() === end.getUTCFullYear();
  const sameMonth = sameYear && start.getUTCMonth() === end.getUTCMonth();
  const startLabel = `${MONTHS[start.getUTCMonth()]} ${start.getUTCDate()}`;
  if (sameMonth) {
    return startISO === endISO
      ? `${startLabel}, ${start.getUTCFullYear()}`
      : `${startLabel} - ${end.getUTCDate()}, ${end.getUTCFullYear()}`;
  }
  const endLabel = `${MONTHS[end.getUTCMonth()]} ${end.getUTCDate()}`;
  if (sameYear) return `${startLabel} - ${endLabel}, ${end.getUTCFullYear()}`;
  return `${startLabel}, ${start.getUTCFullYear()} - ${endLabel}, ${end.getUTCFullYear()}`;
}

function truncate(value, maxChars) {
  const text = String(value);
  if (maxChars <= 0) return '';
  if (text.length <= maxChars) return text;
  if (maxChars <= 3) return text.slice(0, maxChars);
  return `${text.slice(0, maxChars - 3).trimEnd()}...`;
}

function wrapText(value, maxChars, maxLines = 2) {
  const words = String(value ?? '').trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length <= maxChars) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (!lines.length) return [''];
  const result = lines.slice(0, maxLines);
  if (lines.length > maxLines) {
    result[maxLines - 1] = truncate(`${result[maxLines - 1]} ${lines.slice(maxLines).join(' ')}`, maxChars);
  }
  result[result.length - 1] = truncate(result[result.length - 1], maxChars);
  return result.map((item) => truncate(item, maxChars));
}

function compactNumber(value) {
  const number = Number(value) || 0;
  if (number < 100000) return number.toLocaleString('en-US');
  if (number < 1000000) return `${(number / 1000).toFixed(number % 1000 === 0 ? 0 : 1)}k`;
  return `${(number / 1000000).toFixed(1)}M`;
}

function sha1Short(value) {
  return crypto.createHash('sha1').update(value).digest('hex').slice(0, 7);
}

function relativeLuminance(hex) {
  const clean = String(hex).replace('#', '');
  const channels = [0, 2, 4].map((offset) => parseInt(clean.slice(offset, offset + 2), 16) / 255);
  const linear = channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastColor(hex) {
  return relativeLuminance(hex) > 0.26 ? '#140A0B' : '#FBF3EC';
}

/* -------------------------------------------------------------------------- */
/* SVG element helpers                                                        */
/* -------------------------------------------------------------------------- */

function rect(x, y, width, height, fill, options = {}) {
  let attrs = `x="${r2(x)}" y="${r2(y)}" width="${r2(width)}" height="${r2(height)}" fill="${fill}"`;
  if (options.rx) attrs += ` rx="${r2(options.rx)}"`;
  if (options.cls) {
    attrs += ` class="${options.cls}"`;
    if (options.d !== undefined) attrs += ` style="--d:${r3(options.d)}s${options.styleExtra ? `;${options.styleExtra}` : ''}"`;
  } else if (options.styleExtra) {
    attrs += ` style="${options.styleExtra}"`;
  }
  if (options.extra) attrs += ` ${options.extra}`;
  return `<rect ${attrs}/>`;
}

function txt(x, y, content, options = {}) {
  let attrs = `x="${r2(x)}" y="${r2(y)}" font-size="${options.size ?? 16}" font-weight="${options.weight ?? 400}" fill="${options.fill ?? '#000000'}"`;
  if (options.anchor === 'middle') attrs += ' text-anchor="middle"';
  if (options.anchor === 'end') attrs += ' text-anchor="end"';
  if (options.ls) attrs += ` letter-spacing="${options.ls}"`;
  if (options.opacity !== undefined) attrs += ` opacity="${options.opacity}"`;
  if (options.cls) {
    attrs += ` class="${options.cls}"`;
    if (options.d !== undefined) attrs += ` style="--d:${r3(options.d)}s${options.styleExtra ? `;${options.styleExtra}` : ''}"`;
  } else if (options.styleExtra) {
    attrs += ` style="${options.styleExtra}"`;
  }
  if (options.extra) attrs += ` ${options.extra}`;
  return `<text ${attrs}>${esc(content)}</text>`;
}

function animGroup(content, cls, delay, extraAttrs = '') {
  return `<g class="${cls}" style="--d:${r3(delay)}s"${extraAttrs ? ` ${extraAttrs}` : ''}>${content}</g>`;
}

/* -------------------------------------------------------------------------- */
/* Icons                                                                      */
/* -------------------------------------------------------------------------- */

const iconEntries = Object.values(simpleIcons).filter(
  (entry) => entry && typeof entry === 'object' && typeof entry.path === 'string' && typeof entry.slug === 'string',
);
const ICONS = new Map();
for (const icon of iconEntries) {
  ICONS.set(icon.title.toLowerCase(), icon);
  ICONS.set(icon.slug.toLowerCase(), icon);
}

const ICON_ALIASES = new Map([
  ['nodejs', 'node.js'],
  ['node', 'node.js'],
  ['nextjs', 'next.js'],
  ['next', 'next.js'],
  ['reactjs', 'react'],
  ['react.js', 'react'],
  ['vuejs', 'vue.js'],
  ['vue', 'vue.js'],
  ['tailwindcss', 'tailwind css'],
  ['tailwind', 'tailwind css'],
  ['gcp', 'google cloud'],
  ['googlecloud', 'google cloud'],
  ['vs code', 'visual studio code'],
  ['vscode', 'visual studio code'],
  ['html5', 'html5'],
  ['css3', 'css3'],
]);

const FALLBACK_BRANDS = {
  java: { kind: 'java', fill: '#E76F00' },
  linkedin: { kind: 'linkedin', fill: '#0A66C2' },
  mail: { kind: 'mail', fill: null },
  email: { kind: 'mail', fill: null },
};

function getIcon(name) {
  const raw = String(name ?? '').trim().toLowerCase();
  if (!raw) return null;
  const candidates = [
    ICON_ALIASES.get(raw),
    raw,
    raw.replace(/[.\s_-]/g, ''),
    raw.replace(/[^a-z0-9]/g, ''),
  ].filter(Boolean);
  for (const key of candidates) {
    const icon = ICONS.get(key);
    if (icon) return icon;
  }
  return null;
}

function resolveBrand(name, t) {
  const raw = String(name ?? '').trim();
  const icon = getIcon(raw);
  if (icon) return { icon, kind: 'simple', fill: `#${icon.hex}`, stroke: t.border };
  const fallback = FALLBACK_BRANDS[raw.toLowerCase()];
  if (fallback) return { icon: null, kind: fallback.kind, fill: fallback.fill ?? t.hot, stroke: t.border };
  return { icon: null, kind: 'code', fill: t.hot, stroke: t.border };
}

function lineIconPaths(kind, fg, t) {
  if (kind === 'java') {
    return (
      `<path d="M5.5 9 H15 V14 A4 4 0 0 1 11 18 H9.5 A4 4 0 0 1 5.5 14 Z"/>` +
      `<path d="M15 10.5 H16.8 A2.8 2.8 0 0 1 16.8 16 H15"/>` +
      `<path d="M8.6 3.2 C7.6 4.7 9.6 5.6 8.6 7.2"/>` +
      `<path d="M12.2 3.2 C11.2 4.7 13.2 5.6 12.2 7.2"/>` +
      `<path d="M4.5 21 H16.5"/>`
    );
  }
  if (kind === 'linkedin') {
    return (
      `<circle cx="6" cy="5.6" r="1.1" fill="${fg}" stroke="none"/>` +
      `<path d="M6 9.5 V18.5"/>` +
      `<path d="M11 18.5 V9.5"/>` +
      `<path d="M11 13.4 C11 9.8 18 9.3 18 13.6 V18.5"/>`
    );
  }
  if (kind === 'mail') {
    return `<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="M4 7.5 L12 13.5 L20 7.5"/>`;
  }
  return `<path d="M9 6.5 L4 12 L9 17.5"/><path d="M15 6.5 L20 12 L15 17.5"/><path d="M13.4 4.5 L10.6 19.5"/>`;
}

function iconMarkup(brand, cx, cy, size, t) {
  const fg = contrastColor(brand.fill);
  const x = cx - size / 2;
  const y = cy - size / 2;
  const scale = r3(size / 24);
  const transform = `transform="translate(${r2(x)} ${r2(y)}) scale(${scale})"`;
  if (brand.icon) {
    return `<g ${transform}><path d="${brand.icon.path}" fill="${fg}"/></g>`;
  }
  return (
    `<g ${transform} fill="none" stroke="${fg}" stroke-width="2.1" ` +
    `stroke-linecap="round" stroke-linejoin="round">${lineIconPaths(brand.kind, fg, t)}</g>`
  );
}

/* -------------------------------------------------------------------------- */
/* Fonts and SVG shell                                                        */
/* -------------------------------------------------------------------------- */

const fontCssCache = new Map();

async function fontCssFor(visibleText) {
  const characters = [...new Set(visibleText)].sort().join('') || ' ';
  if (fontCssCache.has(characters)) return fontCssCache.get(characters);
  const [regular, bold] = await Promise.all([
    subsetFont(FONT_REGULAR, characters, { targetFormat: 'woff2' }),
    subsetFont(FONT_BOLD, characters, { targetFormat: 'woff2' }),
  ]);
  const css =
    `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:400;` +
    `src:url(data:font/woff2;base64,${regular.toString('base64')}) format('woff2');}` +
    `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:700;` +
    `src:url(data:font/woff2;base64,${bold.toString('base64')}) format('woff2');}`;
  fontCssCache.set(characters, css);
  return css;
}

const BASE_CSS = `
text{font-family:'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',monospace;}
.pop,.drop,.flip,.letter,.fade{transform-box:fill-box;transform-origin:center;}
.sweep{opacity:0;}
@media (prefers-reduced-motion: no-preference){
.pop{animation:pc-pop var(--cycle,10.8s) linear var(--d,0s) infinite both;}
.drop{animation:pc-drop var(--cycle,10.8s) linear var(--d,0s) infinite both;}
.flip{animation:pc-flip var(--cycle,10.8s) linear var(--d,0s) infinite both;}
.letter{animation:pc-letter var(--cycle,10.8s) linear var(--d,0s) infinite both;}
.fade{animation:pc-fade var(--cycle,10.8s) linear var(--d,0s) infinite both;}
.draw{animation:pc-draw var(--cycle,10.8s) linear var(--d,0s) infinite both;}
.sweep{animation:pc-sweep var(--cycle,10.8s) linear var(--d,0s) infinite both;}
}
@keyframes pc-pop{
0%{opacity:0;transform:scale(.25);}
6%{opacity:1;transform:scale(1.08);}
10%{transform:scale(1);}
88%{opacity:1;transform:scale(1);}
94%{opacity:0;transform:scale(.55);}
100%{opacity:0;transform:scale(.55);}
}
@keyframes pc-drop{
0%{opacity:0;transform:translateY(-38px) scale(.9);}
6%{opacity:1;transform:translateY(2px) scale(1.05);}
10%{opacity:1;transform:translateY(0) scale(1);}
88%{opacity:1;transform:translateY(0) scale(1);}
94%{opacity:0;transform:translateY(-10px) scale(.9);}
100%{opacity:0;transform:translateY(-10px) scale(.9);}
}
@keyframes pc-flip{
0%{opacity:.12;transform:scaleY(.04) scaleX(.92);}
7%{opacity:1;transform:scaleY(1.06) scaleX(1.02);}
10%{opacity:1;transform:scaleY(1) scaleX(1);}
88%{opacity:1;transform:scaleY(1) scaleX(1);}
94%{opacity:.12;transform:scaleY(.04) scaleX(.92);}
100%{opacity:.12;transform:scaleY(.04) scaleX(.92);}
}
@keyframes pc-letter{
0%,3%{opacity:0;transform:scale(.55);}
7%{opacity:1;transform:scale(1.2);}
10%{opacity:1;transform:scale(1);}
88%{opacity:1;transform:scale(1);}
94%,100%{opacity:0;transform:scale(.55);}
}
@keyframes pc-fade{
0%{opacity:0;transform:translateY(6px);}
8%{opacity:1;transform:translateY(0);}
88%{opacity:1;transform:translateY(0);}
94%,100%{opacity:0;transform:translateY(4px);}
}
@keyframes pc-draw{
0%{stroke-dashoffset:1;}
10%{stroke-dashoffset:0;}
88%{stroke-dashoffset:0;}
94%,100%{stroke-dashoffset:1;}
}
@keyframes pc-sweep{
0%{opacity:0;transform:translateX(0);}
6%{opacity:.62;}
18%{opacity:0;transform:translateX(1100px);}
100%{opacity:0;transform:translateX(1100px);}
}
`;

async function makeSvg({ width, height, title, desc, theme, body, defs = '', duration = CYCLE, rx = 24 }) {
  const visible = [];
  for (const match of body.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)) {
    visible.push(decodeEntities(match[1].replace(/<[^>]+>/g, '')));
  }
  const fontCss = await fontCssFor(visible.join(''));
  const borderRx = Math.max(0, rx - 1);

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ` +
    `role="img" aria-labelledby="cardTitle cardDesc" style="--cycle:${duration}s">\n` +
    `<title id="cardTitle">${esc(title)}</title>\n` +
    `<desc id="cardDesc">${esc(desc)}</desc>\n` +
    `<defs><style><![CDATA[${fontCss}${BASE_CSS}]]></style>${defs}</defs>\n` +
    `<rect width="${width}" height="${height}" rx="${rx}" fill="${theme.bg}"/>\n` +
    `${body}\n` +
    `<rect x="0.75" y="0.75" width="${width - 1.5}" height="${height - 1.5}" rx="${borderRx}" fill="none" stroke="${theme.border}" stroke-width="1.5"/>\n` +
    `</svg>\n`
  );
}

/* -------------------------------------------------------------------------- */
/* Data                                                                       */
/* -------------------------------------------------------------------------- */

function numberOrZero(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function prepareFetchedData(raw) {
  if (!raw || raw.source !== 'github' || !raw.stats || !raw.calendar || !Array.isArray(raw.calendar.weeks)) {
    throw new Error('github.json does not have the expected shape');
  }
  const weeks = raw.calendar.weeks
    .map((week) => ({
      contributionDays: (week.contributionDays ?? [])
        .filter((day) => day && typeof day.date === 'string')
        .map((day) => ({ date: day.date, contributionCount: numberOrZero(day.contributionCount) })),
    }))
    .filter((week) => week.contributionDays.length > 0);
  if (!weeks.length) throw new Error('github.json has an empty contribution calendar');

  const languages = (raw.languages ?? [])
    .filter((entry) => entry && entry.name && numberOrZero(entry.size) > 0)
    .map((entry) => ({ name: String(entry.name), size: numberOrZero(entry.size) }));

  const stats = {
    commits: numberOrZero(raw.stats.commits),
    prs: numberOrZero(raw.stats.prs),
    issues: numberOrZero(raw.stats.issues),
    stars: numberOrZero(raw.stats.stars),
    repos: numberOrZero(raw.stats.repos),
    followers: numberOrZero(raw.stats.followers),
  };

  return {
    source: 'github',
    stats,
    calendar: { weeks },
    languages,
  };
}

function makeSampleCalendar(today) {
  const yearAgo = addDays(today, -364);
  const start = addDays(yearAgo, -yearAgo.getUTCDay());
  const weeks = [];
  const currentEnd = today;
  const currentStart = addDays(today, -11);
  const longestStart = addDays(today, -190);
  const longestEnd = addDays(longestStart, 46);

  for (let week = 0; week < 53; week++) {
    const days = [];
    for (let row = 0; row < 7; row++) {
      const date = addDays(start, week * 7 + row);
      const iso = isoDate(date);
      let count = 0;
      const future = date.getTime() > today.getTime();
      if (!future) {
        const random = mulberry32(hash32(`profile-cards:${iso}`));
        const r1 = random();
        const r2v = random();
        const day = date.getUTCDay();
        const inCurrent = date >= currentStart && date <= currentEnd;
        const inLongest = date >= longestStart && date <= longestEnd;
        if (inCurrent) {
          count = 2 + Math.floor(r1 * 5);
        } else if (inLongest) {
          count = 2 + Math.floor(r1 * 5);
        } else {
          const weekend = day === 0 || day === 6;
          const activeChance = weekend ? 0.38 : 0.64;
          if (r2v < activeChance) {
            count = 1 + Math.floor(r1 * r1 * 9) + (weekend ? 0 : r1 > 0.55 ? 1 : 0);
          }
        }
      }
      days.push({ date: iso, contributionCount: count });
    }
    weeks.push({ contributionDays: days });
  }
  return weeks;
}

function makeSampleData() {
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const weeks = makeSampleCalendar(today);
  return {
    source: 'sample',
    stats: { commits: 164, prs: 18, issues: 12, stars: 6, repos: 9, followers: 1 },
    calendar: { weeks },
    languages: [
      { name: 'JavaScript', size: 46 },
      { name: 'HTML', size: 22 },
      { name: 'Python', size: 13 },
      { name: 'TypeScript', size: 10 },
      { name: 'CSS', size: 6 },
      { name: 'PHP', size: 3 },
    ],
  };
}

function flattenWeeks(weeks) {
  const days = [];
  weeks.forEach((week, weekIndex) => {
    week.contributionDays.forEach((day) => {
      days.push({
        date: day.date,
        count: numberOrZero(day.contributionCount),
        week: weekIndex,
        row: parseISO(day.date).getUTCDay(),
      });
    });
  });
  days.sort((a, b) => a.date.localeCompare(b.date));
  return days;
}

function computeStreaks(weeks, todayISO) {
  const days = flattenWeeks(weeks);
  const total = days.reduce((sum, day) => sum + day.count, 0);

  let best = { length: 0, days: [] };
  let run = [];
  for (const day of days) {
    if (day.count > 0) {
      run.push(day);
      if (run.length > best.length) best = { length: run.length, days: [...run] };
    } else {
      run = [];
    }
  }

  const eligible = days.filter((day) => day.date <= todayISO);
  let index = eligible.length - 1;
  if (index > 0 && eligible[index].count === 0 && eligible[index - 1].count > 0) index -= 1;
  const currentDays = [];
  while (index >= 0 && eligible[index].count > 0) {
    currentDays.unshift(eligible[index]);
    index -= 1;
  }

  return {
    total,
    days,
    current: {
      length: currentDays.length,
      start: currentDays[0]?.date ?? null,
      end: currentDays[currentDays.length - 1]?.date ?? null,
    },
    longest: {
      length: best.length,
      start: best.days[0]?.date ?? null,
      end: best.days[best.days.length - 1]?.date ?? null,
      days: best.days.map((day) => day.date),
    },
  };
}

function computeLanguageShares(languages) {
  const clean = (languages ?? [])
    .filter((entry) => entry && entry.name && numberOrZero(entry.size) > 0)
    .map((entry) => ({ name: String(entry.name), size: numberOrZero(entry.size) }))
    .sort((a, b) => b.size - a.size);

  if (!clean.length) return [{ name: 'No data', pct: 100, other: false }];

  const total = clean.reduce((sum, entry) => sum + entry.size, 0);
  let buckets;
  if (clean.length > 5) {
    const rest = clean.slice(5);
    buckets = [
      ...clean.slice(0, 5).map((entry) => ({ ...entry, other: false })),
      { name: 'Other', size: rest.reduce((sum, entry) => sum + entry.size, 0), other: true },
    ];
  } else {
    buckets = clean.map((entry) => ({ ...entry, other: false }));
  }

  const raw = buckets.map((bucket) => (bucket.size / total) * 100);
  const pct = raw.map((value) => Math.floor(value));
  let remainder = 100 - pct.reduce((sum, value) => sum + value, 0);
  const fractional = raw
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction);
  let cursor = 0;
  while (remainder > 0) {
    pct[fractional[cursor % fractional.length].index] += 1;
    cursor += 1;
    remainder -= 1;
  }
  return buckets.map((bucket, index) => ({ name: bucket.name, pct: pct[index], other: bucket.other }));
}

/* -------------------------------------------------------------------------- */
/* Photo mosaic                                                               */
/* -------------------------------------------------------------------------- */

async function analyzePhoto(photoPath) {
  const SIZE = 40;
  const BLOCK = 6;
  const PIXELS = SIZE * BLOCK;
  const { data, info } = await sharp(photoPath)
    .rotate()
    .resize(PIXELS, PIXELS, { fit: 'cover', position: 'centre' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.channels < 3) throw new Error('Photo must have RGB channels');

  const cells = [];
  for (let row = 0; row < SIZE; row++) {
    for (let col = 0; col < SIZE; col++) {
      let red = 0;
      let green = 0;
      let blue = 0;
      let lumSum = 0;
      let lumSquareSum = 0;
      for (let dy = 0; dy < BLOCK; dy++) {
        for (let dx = 0; dx < BLOCK; dx++) {
          const x = col * BLOCK + dx;
          const y = row * BLOCK + dy;
          const offset = (y * info.width + x) * info.channels;
          const pixelRed = data[offset];
          const pixelGreen = data[offset + 1];
          const pixelBlue = data[offset + 2];
          red += pixelRed;
          green += pixelGreen;
          blue += pixelBlue;
          const pixelLum = (0.2126 * pixelRed + 0.7152 * pixelGreen + 0.0722 * pixelBlue) / 255;
          lumSum += pixelLum;
          lumSquareSum += pixelLum * pixelLum;
        }
      }
      const samples = BLOCK * BLOCK;
      red /= samples;
      green /= samples;
      blue /= samples;
      const lum = lumSum / samples;
      const maximum = Math.max(red, green, blue);
      const minimum = Math.min(red, green, blue);
      cells.push({
        lum,
        sat: maximum > 0 ? (maximum - minimum) / maximum : 0,
        sd: Math.sqrt(Math.max(0, lumSquareSum / samples - lum * lum)),
        background: false,
      });
    }
  }

  // Flood-fill the plain backdrop from the border: bright neutral walls and dark, smooth
  // backdrop areas. Textured hair and the brighter face stop the fill.
  const eligible = (index) => {
    const cell = cells[index];
    return (cell.lum > 0.66 && cell.sat < 0.24) || (cell.lum < 0.2 && cell.sd < 0.02);
  };
  const queue = [];
  const seen = new Set();
  const push = (index) => {
    if (seen.has(index) || !eligible(index)) return;
    seen.add(index);
    queue.push(index);
  };
  for (let i = 0; i < SIZE; i++) {
    push(i);
    push((SIZE - 1) * SIZE + i);
    push(i * SIZE);
    push(i * SIZE + SIZE - 1);
  }
  for (let head = 0; head < queue.length; head++) {
    const index = queue[head];
    const row = Math.floor(index / SIZE);
    const col = index % SIZE;
    if (row > 0) push(index - SIZE);
    if (row < SIZE - 1) push(index + SIZE);
    if (col > 0) push(index - 1);
    if (col < SIZE - 1) push(index + 1);
  }
  for (const index of seen) cells[index].background = true;

  const contentLums = cells.filter((cell) => !cell.background).map((cell) => cell.lum).sort((a, b) => a - b);
  const quantile = (position) => contentLums[Math.floor((contentLums.length - 1) * position)] ?? 0;
  let low = quantile(0.04);
  let high = quantile(0.96);
  if (high - low < 0.12) {
    low = contentLums[0] ?? 0;
    high = contentLums[contentLums.length - 1] ?? 1;
  }
  if (high - low < 0.01) high = low + 0.01;

  return cells.map((cell) => {
    if (cell.background) return { light: 0, dark: 0, background: true };
    const normalized = clamp((cell.lum - low) / (high - low), 0, 1);
    // In a low-key portrait the lit face should carry the strongest accent in both
    // themes. Each palette flips with the theme, so bright pixels become deep red in
    // light mode and hot red in dark mode, while the backdrop falls to empty squares.
    const light = 1 + Math.min(5, Math.floor(normalized ** 0.8 * 5.999));
    const dark = 1 + Math.min(5, Math.floor(normalized ** 0.8 * 5.999));
    return { light, dark, background: false };
  });
}

/* -------------------------------------------------------------------------- */
/* Shared pieces                                                              */
/* -------------------------------------------------------------------------- */

function titleBlock(t, title, subtitle = '') {
  let output = '';
  output += rect(32, 31, 10, 10, t.hot, { rx: 2.5 });
  output += rect(45, 31, 10, 10, t.squares[2], { rx: 2.5 });
  output += rect(32, 44, 10, 10, t.squares[1], { rx: 2.5 });
  output += txt(66, 47, title, { size: 18, weight: 700, fill: t.text });
  if (subtitle) {
    output += txt(66 + title.length * 10.8 + 14, 47, subtitle, { size: 14, fill: t.muted });
  }
  return output;
}

function sampleBadge(t, rightX, isSample) {
  if (!isSample) return '';
  const label = 'Sample data';
  const width = label.length * 7.3 + 36;
  const x = rightX - width;
  const y = 33;
  return animGroup(
    rect(x, y, width, 26, t.panel, { rx: 7, extra: `stroke="${t.border}" stroke-width="1"` }) +
      rect(x + 10, y + 9, 8, 8, t.hot, { rx: 1.5 }) +
      txt(x + 27, y + 17.5, label, { size: 12, weight: 700, fill: t.muted }),
    'fade',
    0.25,
  );
}

function languageChip(t, label, rightX, delay) {
  const width = label.length * 6.9 + 30;
  const x = rightX - width;
  return animGroup(
    rect(x, 34, width, 24, t.panel, { rx: 6, extra: `stroke="${t.border}" stroke-width="1"` }) +
      txt(x + width / 2, 50.5, label, { size: 11.5, weight: 700, fill: t.muted, anchor: 'middle' }),
    'fade',
    delay,
  );
}

/* -------------------------------------------------------------------------- */
/* 1. Header                                                                  */
/* -------------------------------------------------------------------------- */

const GLYPHS = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10011', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '10101', '01010'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  5: ['11111', '10000', '10000', '11110', '00001', '00001', '11110'],
  6: ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '00110', '00110'],
};

function layoutPixelName(name) {
  const letters = [...String(name ?? '').toUpperCase().replace(/[^A-Z0-9 .-]/g, '')];
  const cells = [];
  let cursor = 0;
  for (const character of letters) {
    if (character === ' ') {
      cursor += 4;
      continue;
    }
    const glyph = GLYPHS[character];
    if (glyph) {
      for (let row = 0; row < 7; row++) {
        for (let col = 0; col < 5; col++) {
          if (glyph[row][col] === '1') cells.push({ col: cursor + col, row });
        }
      }
    }
    cursor += 6;
  }
  const cols = Math.max(5, cursor - 1);
  return { cols, cells };
}

function headerBody(t, photoCells, config) {
  const photo = { x: 42, y: 38, n: 40, cell: 7.4, gap: 1.2, pitch: 8.6 };
  const total = photo.n * photo.pitch - photo.gap;
  const photoRandom = mulberry32(hash32('header-photo'));

  let body = '';
  // The empty photo board uses a pattern: 1,600 tiny socket squares, one tile definition.
  body += `<rect x="${photo.x}" y="${photo.y}" width="${r2(total)}" height="${r2(total)}" fill="url(#photoEmpty)"/>`;
  for (let row = 0; row < photo.n; row++) {
    for (let col = 0; col < photo.n; col++) {
      const cell = photoCells[row * photo.n + col];
      const shadeIndex = t.key === 'light' ? cell.light : cell.dark;
      const jitter = photoRandom() * 0.05;
      const delay = cell.background ? 0 : 0.12 + ((col + row) / (2 * photo.n - 2)) * 0.9 + jitter;
      if (cell.background) continue;
      const x = photo.x + col * photo.pitch;
      const y = photo.y + row * photo.pitch;
      body += rect(x, y, photo.cell, photo.cell, t.photo[shadeIndex], {
        rx: 1.7,
        cls: 'pop',
        d: delay,
      });
    }
  }

  // 5x7 pixel name on a random contribution-graph grid.
  const nameLayout = layoutPixelName(config.name || config.username || 'NAME');
  const gap = 3;
  const regionX = 438;
  const regionW = 800;
  const maxGridWidth = 770;
  const cell = Math.max(7, Math.min(14, Math.floor((maxGridWidth - (nameLayout.cols - 1) * gap) / nameLayout.cols)));
  const gridW = nameLayout.cols * cell + (nameLayout.cols - 1) * gap;
  const gridH = 7 * cell + 6 * gap;
  const gx = Math.round(regionX + (regionW - gridW) / 2);
  const gy = 64;
  const nameSet = new Set(nameLayout.cells.map((item) => `${item.row}:${item.col}`));
  const graphRandom = mulberry32(hash32(`header-name:${config.name}`));

  body += `<g aria-hidden="true">`;
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < nameLayout.cols; col++) {
      const r = graphRandom();
      const level = r < 0.34 ? 0 : r < 0.68 ? 1 : r < 0.9 ? 2 : 3;
      const x = gx + col * (cell + gap);
      const y = gy + row * (cell + gap);
      body += rect(x, y, cell, cell, t.squares[level], { rx: Math.max(2, cell * 0.2) });
    }
  }
  body += `</g>`;

  const letterRandom = mulberry32(hash32('header-letters'));
  for (const { row, col } of nameLayout.cells) {
    const delay = 0.38 + col * 0.021 + row * 0.012 + letterRandom() * 0.02;
    const x = gx + col * (cell + gap);
    const y = gy + row * (cell + gap);
    body += rect(x, y, cell, cell, t.hot, {
      rx: Math.max(2, cell * 0.22),
      cls: 'letter',
      d: delay,
    });
  }

  body += `<g clip-path="url(#nameClip)" aria-hidden="true">`;
  body += rect(gx - 170, gy, 160, gridH, 'url(#sheen)', { cls: 'sweep', d: 0.58 });
  body += `</g>`;

  // Decorative square strip.
  const stripY = gy + gridH + 32;
  for (let i = 0; i < 14; i++) {
    const fill = i === 0 ? t.hot : i < 4 ? t.squares[3] : t.squares[Math.max(0, 2 - Math.floor(i / 4))];
    body += rect(gx + i * 17, stripY, 10, 10, fill, {
      rx: 2.5,
      cls: 'pop',
      d: 0.22 + i * 0.045,
    });
  }

  const role = config.role || '';
  const roleX = gx;
  const roleY = stripY + 48;
  const roleMaxChars = Math.max(24, Math.floor((1280 - 44 - roleX - 28) / 13.2));
  const roleLines = wrapText(role, roleMaxChars, 2);
  body += animGroup(rect(roleX, roleY - 12, 12, 12, t.hot, { rx: 2.5 }), 'pop', 1.02);
  roleLines.forEach((line, index) => {
    body += txt(roleX + 28, roleY + index * 29, line, {
      size: 22,
      weight: 700,
      fill: t.text,
      cls: 'fade',
      d: 1.04 + index * 0.08,
    });
  });
  const locationY = roleY + (roleLines.length - 1) * 29 + 36;
  const locationMaxChars = roleMaxChars + 2;
  body += animGroup(rect(roleX + 2, locationY - 11, 9, 9, t.squares[3], { rx: 2 }), 'pop', 1.18);
  body += txt(roleX + 28, locationY, truncate(config.location || '', locationMaxChars), {
    size: 17,
    fill: t.muted,
    cls: 'fade',
    d: 1.2,
  });

  // Keep the static gap in the body readable; the name grid itself is the only animation target.
  void nameSet;

  const defs =
    `<pattern id="photoEmpty" x="${photo.x}" y="${photo.y}" width="${photo.pitch}" height="${photo.pitch}" patternUnits="userSpaceOnUse">` +
    `<rect width="${photo.cell}" height="${photo.cell}" rx="1.7" fill="${t.photo[0]}"/></pattern>` +
    `<clipPath id="nameClip" clipPathUnits="userSpaceOnUse">` +
    nameLayout.cells
      .map(({ row, col }) =>
        `<rect x="${r2(gx + col * (cell + gap))}" y="${r2(gy + row * (cell + gap))}" width="${cell}" height="${cell}" rx="${r2(Math.max(2, cell * 0.22))}"/>`,
      )
      .join('') +
    `</clipPath>` +
    `<linearGradient id="sheen" x1="0" y1="0" x2="1" y2="0">` +
    `<stop offset="0" stop-color="#FFFFFF" stop-opacity="0"/>` +
    `<stop offset="0.5" stop-color="#FFFFFF" stop-opacity="0.78"/>` +
    `<stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>` +
    `</linearGradient>`;

  return { body, defs };
}

/* -------------------------------------------------------------------------- */
/* 2. About (git log)                                                         */
/* -------------------------------------------------------------------------- */

function aboutBody(t, config) {
  const rawRows = Array.isArray(config.about) ? config.about.slice(0, 8) : [];
  const rows = rawRows.map((entry) => {
    const message = String(entry?.message ?? '');
    const date = String(entry?.date ?? '');
    const hash = sha1Short(`${message}|${date}`);
    const parsed = parseISO(date);
    return {
      message,
      date,
      hash,
      dateLabel: Number.isNaN(parsed.getTime()) ? date : formatDate(parsed),
    };
  });
  if (!rows.length) rows.push({ message: 'No commits yet', date: '', hash: sha1Short('empty'), dateLabel: '' });

  const panelTop = 68;
  const row0 = 112;
  const pitch = 56;
  const lastY = row0 + (rows.length - 1) * pitch;
  const panelBottom = lastY + 38;
  const height = panelBottom + 24;
  const mainX = 66;
  const sideX = 98;
  const dateX = 1244;

  let body = titleBlock(t, 'git log --graph --oneline');
  const countLabel = `${rows.length} ${rows.length === 1 ? 'commit' : 'commits'}`;
  body += txt(1248, 47, countLabel, { size: 14, fill: t.muted, anchor: 'end' });
  body += rect(28, panelTop, 1224, panelBottom - panelTop, t.panel, {
    rx: 18,
    extra: `stroke="${t.border}" stroke-width="1.5"`,
  });

  // Main trunk and the side branch both draw down as the log appears.
  body += `<line x1="${mainX}" y1="${row0}" x2="${mainX}" y2="${lastY + 18}" pathLength="1" stroke="${t.graphLine}" stroke-width="3" stroke-linecap="round" stroke-dasharray="1" class="draw" style="--d:0.05s"/>`;
  if (rows.length >= 3) {
    const branch =
      `M ${mainX} ${row0 + 15} C ${mainX} ${row0 + 34}, ${sideX} ${row0 + 25}, ${sideX} ${row0 + pitch} ` +
      `L ${sideX} ${row0 + pitch + 18} C ${sideX} ${row0 + 2 * pitch - 15}, ${mainX} ${row0 + 2 * pitch - 20}, ${mainX} ${row0 + 2 * pitch - 3}`;
    body += `<path d="${branch}" fill="none" stroke="${t.graphLine}" stroke-width="3" stroke-linecap="round" pathLength="1" stroke-dasharray="1" class="draw" style="--d:0.28s"/>`;
  }

  rows.forEach((row, index) => {
    const y = row0 + index * pitch;
    const nodeX = index === 1 && rows.length >= 3 ? sideX : mainX;
    const delay = index * 0.3;
    const node =
      rect(nodeX - 12, y - 12, 24, 24, 'none', {
        rx: 7,
        extra: `stroke="${t.hot}" stroke-width="1.5" opacity="0.35"`,
      }) + rect(nodeX - 7, y - 7, 14, 14, t.hot, { rx: 3 });
    body += animGroup(node, 'pop', 0.08 + delay);

    const textX = 136;
    const hashSize = 18;
    const hashWidth = 7 * hashSize * 0.6;
    const isHead = index === 0;
    const headLabel = '(HEAD -> main)';
    const headSize = 16;
    const headWidth = headLabel.length * headSize * 0.6;
    const messageX = textX + hashWidth + 14 + (isHead ? headWidth + 14 : 0);
    const dateWidth = row.dateLabel.length * (13 * 0.6);
    const maxMessageChars = Math.max(16, Math.floor((dateX - dateWidth - 26 - messageX) / (18 * 0.6)));
    const textDelay = 0.12 + delay;

    body += txt(textX, y + 6, row.hash, { size: hashSize, weight: 700, fill: t.hot, cls: 'fade', d: textDelay });
    if (isHead) {
      body += txt(textX + hashWidth + 14, y + 6, headLabel, {
        size: headSize,
        weight: 700,
        fill: t.text,
        cls: 'fade',
        d: textDelay + 0.02,
      });
    }
    body += txt(messageX, y + 6, truncate(row.message, maxMessageChars), {
      size: hashSize,
      fill: t.text,
      cls: 'fade',
      d: textDelay + 0.04,
    });
    body += txt(dateX, y + 6, row.dateLabel, {
      size: 13,
      fill: t.muted,
      anchor: 'end',
      cls: 'fade',
      d: textDelay + 0.06,
    });
  });

  return {
    width: W,
    height,
    body,
    title: `${config.name}: git log`,
    desc: `Git log graph for ${config.name}. ${rows.map((row) => `${row.hash}: ${row.message}`).join('. ')}.`,
  };
}

/* -------------------------------------------------------------------------- */
/* 3. Stack                                                                   */
/* -------------------------------------------------------------------------- */

function stackBody(t, config) {
  const items = (Array.isArray(config.stack) ? config.stack : []).slice(0, 16);
  const rows = Math.max(1, Math.ceil(items.length / 8));
  const height = 74 + rows * 140 + (rows - 1) * 16 + 28;
  const tileW = 142;
  const tileH = 140;
  const gap = 12;
  const fullRowWidth = 8 * tileW + 7 * gap;
  const left = (W - fullRowWidth) / 2;

  let body = titleBlock(t, 'STACK', 'tools I build with');
  items.forEach((name, index) => {
    const row = Math.floor(index / 8);
    const col = index % 8;
    const inRow = Math.min(8, items.length - row * 8);
    const rowWidth = inRow * tileW + (inRow - 1) * gap;
    const startX = (W - rowWidth) / 2;
    const x = startX + col * (tileW + gap);
    const y = 74 + row * (tileH + 16);
    const cx = x + tileW / 2;
    const brand = resolveBrand(name, t);
    const label = truncate(String(name), 15);
    const delay = 0.12 + index * 0.11;
    const chip = 58;
    const tile =
      rect(x, y, tileW, tileH, t.panel, { rx: 16, extra: `stroke="${t.border}" stroke-width="1.5"` }) +
      rect(cx - chip / 2, y + 20, chip, chip, brand.fill, {
        rx: 13,
        extra: `stroke="${brand.stroke}" stroke-width="1"`,
      }) +
      iconMarkup(brand, cx, y + 20 + chip / 2, 31, t) +
      txt(cx, y + 112, label, { size: 14, weight: 700, fill: t.text, anchor: 'middle' });
    body += animGroup(tile, 'flip', delay);
  });
  void left;

  return {
    width: W,
    height,
    body,
    title: `${config.name}: stack`,
    desc: `Stack: ${items.join(', ') || 'no tools configured'}.`,
  };
}

/* -------------------------------------------------------------------------- */
/* 4. Stats                                                                   */
/* -------------------------------------------------------------------------- */

function towerCount(value, maximum) {
  if (value <= 0) return 1;
  const max = Math.max(1, maximum);
  return clamp(Math.ceil((Math.log10(value + 1) / Math.log10(max + 1)) * 10), 1, 10);
}

function statsBody(t, config, data, isSample) {
  const width = HALF;
  const height = 372;
  const maxBlocks = 10;
  const block = 15;
  const pitch = 18;
  const baseY = 300;
  const items = [
    { label: 'COMMITS', value: data.stats.commits },
    { label: 'PULL REQUESTS', value: data.stats.prs },
    { label: 'ISSUES', value: data.stats.issues },
    { label: 'STARS', value: data.stats.stars },
    { label: 'REPOS', value: data.stats.repos },
  ];
  const maximum = Math.max(...items.map((item) => item.value), 0);
  const innerLeft = 32;
  const innerWidth = width - innerLeft * 2;
  const colGap = 10;
  const colW = (innerWidth - colGap * 4) / 5;

  let body = titleBlock(t, 'STATS', 'last year');
  body += sampleBadge(t, width - 32, isSample);

  items.forEach((item, index) => {
    const cx = innerLeft + colW / 2 + index * (colW + colGap);
    const x = cx - block / 2;
    const count = towerCount(item.value, maximum);

    // Empty sockets show the tower scale even when a value is small.
    for (let level = 0; level < maxBlocks; level++) {
      const y = baseY - (level + 1) * pitch + (pitch - block);
      body += rect(x, y, block, block, t.squares[0], { rx: 3, extra: 'opacity="0.55"' });
    }

    for (let level = 0; level < count; level++) {
      const y = baseY - (level + 1) * pitch + (pitch - block);
      const shade = Math.min(4, 1 + Math.floor((level / Math.max(1, count - 1)) * 4));
      const delay = 0.1 + index * 0.14 + level * 0.075;
      body += rect(x, y, block, block, t.squares[shade], {
        rx: 3,
        cls: 'drop',
        d: delay,
        styleExtra: item.value <= 0 ? 'opacity:.55' : '',
      });
    }

    const topY = baseY - count * pitch + (pitch - block);
    const numberDelay = 0.1 + index * 0.14 + count * 0.075 + 0.12;
    body += txt(cx, topY - 13, compactNumber(item.value), {
      size: 22,
      weight: 700,
      fill: t.text,
      anchor: 'middle',
      cls: 'fade',
      d: numberDelay,
    });
    body += txt(cx, baseY + 27, item.label, {
      size: 10.5,
      weight: 700,
      fill: t.muted,
      anchor: 'middle',
      ls: 0.5,
    });
  });

  body += txt(width / 2, 354, 'Tower height uses a log scale', { size: 11, fill: t.muted, anchor: 'middle' });

  return {
    width,
    height,
    body,
    title: `${config.name}: GitHub stats${isSample ? ' (sample data)' : ''}`,
    desc: `${data.stats.commits} commits, ${data.stats.prs} pull requests, ${data.stats.issues} issues, ${data.stats.stars} stars and ${data.stats.repos} repositories.${isSample ? ' Sample data.' : ''}`,
  };
}

/* -------------------------------------------------------------------------- */
/* 5. Languages                                                               */
/* -------------------------------------------------------------------------- */

function languagesBody(t, config, data, isSample) {
  const width = HALF;
  const height = 380;
  const shares = computeLanguageShares(data.languages);
  const gridX = 32;
  const gridY = 82;
  const cell = 24;
  const gap = 3;
  const pitch = cell + gap;
  const gridSize = 10 * cell + 9 * gap;

  let body = titleBlock(t, 'LANGUAGES', 'share of code');
  body += sampleBadge(t, width - 32, isSample);

  const colors = shares.flatMap((entry, index) =>
    Array.from({ length: entry.pct }, () => t.lang[index < 5 ? index : 5]),
  );
  while (colors.length < 100) colors.push(t.squares[0]);
  colors.length = 100;

  for (let index = 0; index < 100; index++) {
    const col = index % 10;
    const row = Math.floor(index / 10);
    const x = gridX + col * pitch;
    const y = gridY + row * pitch;
    body += rect(x, y, cell, cell, t.squares[0], { rx: 5 });
    const delay = 0.12 + index * 0.024;
    body += rect(x, y, cell, cell, colors[index], { rx: 5, cls: 'pop', d: delay });
  }
  body += txt(gridX, 371, '1 square = 1%', { size: 11, fill: t.muted });

  const legendX = 328;
  const legendRight = width - 32;
  const firstRowY = 102;
  const rowPitch = 40;
  shares.forEach((entry, index) => {
    const rowY = firstRowY + index * rowPitch;
    const color = t.lang[index < 5 ? index : 5];
    const delay = 0.55 + index * 0.11;
    const label = truncate(entry.name, 18);
    const row =
      rect(legendX, rowY - 12, 14, 14, color, { rx: 3.5 }) +
      txt(legendX + 24, rowY, label, { size: 15, fill: t.text }) +
      txt(legendRight, rowY, `${entry.pct}%`, { size: 15, weight: 700, fill: t.text, anchor: 'end' });
    body += animGroup(row, 'fade', delay);
  });

  return {
    width,
    height,
    body,
    title: `${config.name}: languages${isSample ? ' (sample data)' : ''}`,
    desc: `Language share: ${shares.map((entry) => `${entry.name} ${entry.pct}%`).join(', ')}.${isSample ? ' Sample data.' : ''}`,
  };
}

/* -------------------------------------------------------------------------- */
/* 6. Streak                                                                  */
/* -------------------------------------------------------------------------- */

const LEVEL_THRESHOLD = [0.2, 0.45, 0.72];

function contributionLevel(count, maximum) {
  if (count <= 0) return 0;
  if (maximum <= 0) return 1;
  const ratio = count / maximum;
  if (ratio <= LEVEL_THRESHOLD[0]) return 1;
  if (ratio <= LEVEL_THRESHOLD[1]) return 2;
  if (ratio <= LEVEL_THRESHOLD[2]) return 3;
  return 4;
}

function streakBody(t, config, data, isSample) {
  const width = W;
  const height = 334;
  const now = new Date();
  const todayISO = isoDate(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())));
  const streaks = computeStreaks(data.calendar.weeks, todayISO);
  const weeks = data.calendar.weeks;
  const weekCount = weeks.length;

  const x0 = 64;
  const maxRight = 924;
  const pitch = Math.max(11, Math.min(18, Math.floor((maxRight - x0 + 3) / weekCount)));
  const cell = pitch - 3;
  const y0 = 92;
  const gridW = weekCount * pitch - 3;
  const gridH = 7 * pitch - 3;
  const maximum = Math.max(...streaks.days.map((day) => day.count), 0);

  let body = titleBlock(t, 'CONTRIBUTIONS', 'last 12 months');
  body += sampleBadge(t, width - 32, isSample);

  const defs =
    `<pattern id="calEmpty" x="${x0}" y="${y0}" width="${pitch}" height="${pitch}" patternUnits="userSpaceOnUse">` +
    `<rect width="${cell}" height="${cell}" rx="2.5" fill="${t.squares[0]}"/></pattern>`;

  // Month labels.
  let previousMonth = -1;
  let lastLabelX = -1000;
  const monthLabels = [];
  weeks.forEach((week, weekIndex) => {
    const days = week.contributionDays;
    const first = days[0];
    if (!first) return;
    const date = parseISO(first.date);
    const month = date.getUTCMonth();
    if (month !== previousMonth) {
      const x = x0 + weekIndex * pitch;
      if (x - lastLabelX >= 34) {
        monthLabels.push({ x, label: MONTHS[month] });
        lastLabelX = x;
      }
      previousMonth = month;
    }
  });
  for (const month of monthLabels) {
    body += txt(month.x, y0 - 12, month.label, { size: 11, fill: t.muted });
  }

  // Weekday labels.
  for (const [row, label] of [
    [1, 'Mon'],
    [3, 'Wed'],
    [5, 'Fri'],
  ]) {
    body += txt(x0 - 10, y0 + row * pitch + cell - 2.5, label, { size: 11, fill: t.muted, anchor: 'end' });
  }

  // Empty calendar board, then the year fills in from left to right.
  body += `<rect x="${x0}" y="${y0}" width="${r2(gridW)}" height="${r2(gridH)}" fill="url(#calEmpty)"/>`;
  const positions = new Map();
  weeks.forEach((week, weekIndex) => {
    week.contributionDays.forEach((day) => {
      const date = parseISO(day.date);
      const row = date.getUTCDay();
      const x = x0 + weekIndex * pitch;
      const y = y0 + row * pitch;
      positions.set(day.date, { x, y });
      const count = numberOrZero(day.contributionCount);
      const level = contributionLevel(count, maximum);
      if (level > 0) {
        const delay = 0.08 + weekIndex * 0.017 + row * 0.006;
        body += rect(x, y, cell, cell, t.squares[level], { rx: 2.5, cls: 'pop', d: delay });
      }
    });
  });

  // Longest streak: larger bright squares light up one day at a time.
  const streakLength = streaks.longest.length;
  const streakStep = Math.min(0.05, 1.55 / Math.max(1, streakLength));
  streaks.longest.days.forEach((date, index) => {
    const position = positions.get(date);
    if (!position) return;
    const delay = 1.05 + index * streakStep;
    body += rect(position.x + cell / 2 - 7.5, position.y + cell / 2 - 7.5, 15, 15, t.hot, {
      rx: 3.5,
      cls: 'pop',
      d: delay,
      extra: `stroke="${t.bg}" stroke-width="2"`,
    });
  });

  // Legend under the graph.
  const legendY = 238;
  body += txt(x0, legendY, 'Less', { size: 12, fill: t.muted });
  for (let i = 0; i < 5; i++) {
    body += rect(x0 + 49 + i * 19, legendY - 12, 13, 13, t.squares[i], { rx: 3 });
  }
  body += txt(x0 + 49 + 5 * 19 + 4, legendY, 'More', { size: 12, fill: t.muted });
  body += rect(x0, legendY + 18, 12, 12, t.hot, { rx: 3, extra: `stroke="${t.bg}" stroke-width="1.5"` });
  body += txt(x0 + 22, legendY + 29, 'Longest streak lights up day by day', { size: 13, fill: t.muted });

  // Stats panel beside the graph.
  const panelX = 944;
  const panelY = 64;
  const panelW = width - panelX - 32;
  const panelH = 242;
  const left = panelX + 18;
  body += rect(panelX, panelY, panelW, panelH, t.panel, {
    rx: 18,
    extra: `stroke="${t.border}" stroke-width="1.5"`,
  });

  const divider = (y) =>
    `<line x1="${left}" y1="${y}" x2="${panelX + panelW - 18}" y2="${y}" pathLength="1" stroke="${t.border}" stroke-width="1.2" stroke-dasharray="1" class="draw" style="--d:0.25s"/>`;

  const totalGroup =
    txt(left, 90, 'TOTAL CONTRIBUTIONS', { size: 11, weight: 700, fill: t.muted, ls: 0.5 }) +
    txt(left, 126, compactNumber(streaks.total), { size: 34, weight: 700, fill: t.text }) +
    txt(left, 145, `in the last year`, { size: 12, fill: t.muted });
  body += animGroup(totalGroup, 'fade', 0.12);
  body += divider(157);

  const currentValue = streaks.current.length > 0 ? `${streaks.current.length} ${streaks.current.length === 1 ? 'day' : 'days'}` : '0 days';
  const currentGroup =
    txt(left, 178, 'CURRENT STREAK', { size: 11, weight: 700, fill: t.muted, ls: 0.5 }) +
    txt(left, 201, currentValue, { size: 22, weight: 700, fill: t.text }) +
    txt(left, 219, formatRange(streaks.current.start, streaks.current.end), { size: 12, fill: t.muted });
  body += animGroup(currentGroup, 'fade', 0.3);
  body += divider(230);

  const longestValue = `${streaks.longest.length} ${streaks.longest.length === 1 ? 'day' : 'days'}`;
  const longestGroup =
    txt(left, 251, 'LONGEST STREAK', { size: 11, weight: 700, fill: t.muted, ls: 0.5 }) +
    txt(left, 274, longestValue, { size: 22, weight: 700, fill: t.text }) +
    txt(left, 292, formatRange(streaks.longest.start, streaks.longest.end), { size: 12, fill: t.muted });
  body += animGroup(longestGroup, 'fade', 0.48);

  return {
    width,
    height,
    body,
    defs,
    title: `${config.name}: contribution streak${isSample ? ' (sample data)' : ''}`,
    desc: `${streaks.total} contributions in the last year. Current streak: ${currentValue}, ${formatRange(streaks.current.start, streaks.current.end)}. Longest streak: ${longestValue}, ${formatRange(streaks.longest.start, streaks.longest.end)}.${isSample ? ' Sample data.' : ''}`,
  };
}

/* -------------------------------------------------------------------------- */
/* 7. Projects                                                                */
/* -------------------------------------------------------------------------- */

function projectsHeadingBody(t, config) {
  const width = W;
  const height = 116;
  const projects = Array.isArray(config.projects) ? config.projects : [];
  const subtitle = `${projects.length} ${projects.length === 1 ? 'repository' : 'repositories'} - open a card to view the repo`;

  let body = '';
  body += animGroup(rect(32, 33, 24, 24, t.hot, { rx: 5 }), 'pop', 0.06);
  body += animGroup(rect(60, 33, 24, 24, t.squares[2], { rx: 5 }), 'pop', 0.13);
  body += animGroup(rect(32, 61, 24, 24, t.squares[1], { rx: 5 }), 'pop', 0.2);
  body += animGroup(rect(60, 61, 24, 24, t.squares[3], { rx: 5 }), 'pop', 0.27);
  body += txt(104, 68, 'PROJECTS', { size: 30, weight: 700, fill: t.text, cls: 'fade', d: 0.1 });
  body += txt(104 + 8 * 18 + 22, 67, subtitle, { size: 15, fill: t.muted, cls: 'fade', d: 0.2 });

  // Decorative square grid on the right.
  const random = mulberry32(hash32('projects-heading'));
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 16; col++) {
      const r = random();
      const shade = r < 0.25 ? 0 : r < 0.55 ? 1 : r < 0.78 ? 2 : r < 0.93 ? 3 : 4;
      const fill = shade === 4 ? t.hot : t.squares[shade];
      const index = row * 16 + col;
      body += rect(1004 + col * 16, 36 + row * 16, 11, 11, fill, {
        rx: 2.5,
        cls: 'pop',
        d: 0.2 + index * 0.025,
      });
    }
  }

  return {
    width,
    height,
    body,
    title: `${config.name}: projects`,
    desc: `${projects.length} selected repositories. Open a card to view the repository on GitHub.`,
  };
}

function projectBody(t, config, project, index) {
  const width = HALF;
  const height = 220;
  const name = truncate(project.name || 'Untitled project', 31);
  const language = String(project.language || 'Code');
  const tags = (Array.isArray(project.tags) ? project.tags : []).map((tag) => String(tag)).slice(0, 4);
  const descriptionLines = wrapText(project.description || '', 62, 2);

  let body = '';
  body += txt(32, 54, name, { size: 24, weight: 700, fill: t.text, cls: 'fade', d: 0.08 });

  const langSize = 13;
  const langWidth = language.length * langSize * 0.6;
  const langTextX = width - 32;
  const dotX = langTextX - langWidth - 18;
  const langGroup = rect(dotX, 42, 10, 10, t.hot, { rx: 2.5 }) +
    txt(langTextX, 52, language, { size: langSize, weight: 700, fill: t.muted, anchor: 'end' });
  body += animGroup(langGroup, 'fade', 0.2);

  descriptionLines.forEach((line, lineIndex) => {
    body += txt(32, 95 + lineIndex * 23, line, {
      size: 15,
      fill: t.muted,
      cls: 'fade',
      d: 0.24 + lineIndex * 0.06,
    });
  });

  body += `<line x1="32" y1="143" x2="598" y2="143" pathLength="1" stroke="${t.border}" stroke-width="1.5" stroke-dasharray="1" class="draw" style="--d:0.28s"/>`;

  let font = 12;
  let chipWidths = tags.map((tag) => tag.length * font * 0.6 + 22);
  let total = chipWidths.reduce((sum, value) => sum + value, 0) + Math.max(0, tags.length - 1) * 8;
  if (total > 528) {
    font = 10.5;
    chipWidths = tags.map((tag) => tag.length * font * 0.6 + 20);
    total = chipWidths.reduce((sum, value) => sum + value, 0) + Math.max(0, tags.length - 1) * 7;
  }
  const chipGap = font === 12 ? 8 : 7;
  let cursor = 32;
  tags.forEach((tag, tagIndex) => {
    const chipWidth = Math.min(chipWidths[tagIndex], 528);
    const label = truncate(tag, Math.max(4, Math.floor((chipWidth - 20) / (font * 0.6))));
    const chip =
      rect(cursor, 164, chipWidth, 28, t.panel, { rx: 5, extra: `stroke="${t.border}" stroke-width="1.2"` }) +
      txt(cursor + chipWidth / 2, 182.5, label, {
        size: font,
        weight: 700,
        fill: t.text,
        anchor: 'middle',
      });
    body += animGroup(chip, 'pop', 0.42 + tagIndex * 0.09);
    cursor += chipWidth + chipGap;
  });

  // Small line arrow that draws itself in after the tags.
  const arrow =
    `<path d="M 588 186 L 600 174 M 592 174 H 600 V 182" fill="none" stroke="${t.hot}" ` +
    `stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" pathLength="1" ` +
    `stroke-dasharray="1" class="draw" style="--d:0.72s"/>`;
  body += arrow;

  return {
    width,
    height,
    body,
    title: `${project.name}: project card`,
    desc: `${project.name}. ${project.description || ''} Main language: ${language}. Tags: ${tags.join(', ')}.`,
    index,
  };
}

/* -------------------------------------------------------------------------- */
/* 8. Links                                                                   */
/* -------------------------------------------------------------------------- */

function linkBody(t, config, link, index) {
  const width = 300;
  const height = 112;
  const label = String(link.label || 'Link').slice(0, 14);
  const handle = truncate(String(link.handle || ''), 21);
  const brand = resolveBrand(link.icon || link.label, t);
  const chip = 48;

  let body = '';
  const chipGroup =
    rect(22, 32, chip, chip, brand.fill, {
      rx: 12,
      extra: `stroke="${brand.stroke}" stroke-width="1"`,
    }) + iconMarkup(brand, 22 + chip / 2, 32 + chip / 2, 27, t);
  body += animGroup(chipGroup, 'pop', 0.08 + index * 0.04);
  body += txt(84, 52, label, { size: 17, weight: 700, fill: t.text, cls: 'fade', d: 0.18 + index * 0.04 });
  if (handle) {
    body += txt(84, 76, handle, { size: 12, fill: t.muted, cls: 'fade', d: 0.26 + index * 0.04 });
  }

  return {
    width,
    height,
    body,
    title: `${label} link`,
    desc: `${config.name} on ${label}${handle ? `: ${handle}` : ''}.`,
    rx: 18,
  };
}

/* -------------------------------------------------------------------------- */
/* 9. Footer                                                                  */
/* -------------------------------------------------------------------------- */

function footerBody(t, config) {
  const width = W;
  const height = 156;
  const totalSquares = 44;
  const cell = 16;
  const gap = 4;
  const pitch = cell + gap;
  const barX = 40;
  const barY = 82;
  const barW = totalSquares * pitch - gap;

  let body = '';
  body += animGroup(rect(34, 36, 11, 11, t.hot, { rx: 2.5 }), 'pop', 0.05);
  body += txt(58, 53, 'git push origin main', { size: 24, weight: 700, fill: t.text, cls: 'fade', d: 0.08 });

  body += `<rect x="${barX}" y="${barY}" width="${barW}" height="${cell}" fill="url(#barEmpty)"/>`;
  for (let index = 0; index < totalSquares; index++) {
    const shade = index < 15 ? t.squares[2] : index < 30 ? t.squares[3] : t.squares[4];
    body += rect(barX + index * pitch, barY, cell, cell, shade, {
      rx: 3,
      cls: 'pop',
      d: 0.18 + index * 0.032,
    });
  }

  const done = rect(924, 82, 15, 15, t.hot, { rx: 3.5 }) +
    txt(950, 98, 'Everything up-to-date', { size: 20, weight: 700, fill: t.text });
  body += animGroup(done, 'fade', 1.72);

  return {
    width,
    height,
    body,
    defs:
      `<pattern id="barEmpty" x="${barX}" y="${barY}" width="${pitch}" height="${pitch}" patternUnits="userSpaceOnUse">` +
      `<rect width="${cell}" height="${cell}" rx="3" fill="${t.squares[0]}"/></pattern>`,
    title: `${config.name}: git push`,
    desc: 'git push origin main. A bar of squares fills one by one, then the line reads: Everything up-to-date.',
  };
}

/* -------------------------------------------------------------------------- */
/* README and preview                                                         */
/* -------------------------------------------------------------------------- */

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function pictureBlock(id, alt, widthAttr) {
  return (
    `<picture>\n` +
    `  <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${id}-dark.svg">\n` +
    `  <source media="(prefers-color-scheme: light)" srcset="profile/cards/${id}-light.svg">\n` +
    `  <img src="profile/cards/${id}-light.svg" alt="${escapeHtml(alt)}" width="${widthAttr}">\n` +
    `</picture>`
  );
}

function linkedPictureBlock(item, widthAttr) {
  return `<a href="${escapeHtml(item.href)}">\n${pictureBlock(item.id, item.alt, widthAttr)}\n</a>`;
}

function indent(text, spaces) {
  const pad = ' '.repeat(spaces);
  return text
    .split('\n')
    .map((line) => `${pad}${line}`)
    .join('\n');
}

function buildReadme(layout) {
  const lines = [
    '<!-- Generated by profile/render.mjs from profile/config.json. Edit that file, then run npm run render. -->',
    '',
  ];
  for (const block of layout) {
    if (block.type === 'full') {
      lines.push(pictureBlock(block.id, block.alt, '100%'), '');
    } else {
      lines.push('<p align="center">');
      block.items.forEach((item, index) => {
        const markup = block.linked ? linkedPictureBlock(item, block.width) : pictureBlock(item.id, item.alt, block.width);
        lines.push(indent(markup, 2));
        if (index < block.items.length - 1) lines.push('');
      });
      lines.push('</p>', '');
    }
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

function previewImage(item, theme, widthAttr) {
  return `<img src="profile/cards/${item.id}-${theme}.svg" alt="${escapeHtml(item.alt)}" width="${widthAttr}">`;
}

function buildPreviewReadme(layout, theme) {
  const out = [];
  for (const block of layout) {
    if (block.type === 'full') {
      out.push(`<div class="row">${previewImage(block, theme, '100%')}</div>`);
    } else {
      const cells = block.items
        .map((item) => {
          const image = previewImage(item, theme, block.width);
          return block.linked ? `<a href="${escapeHtml(item.href)}">${image}</a>` : `<picture>${image}</picture>`;
        })
        .join('');
      out.push(`<div class="row">${cells}</div>`);
    }
  }
  return out.join('\n');
}

function buildPreviewHtml(layout, config) {
  const pane = (theme, label, note) => `    <section class="pane ${theme}">
      <header class="pane-head">
        <div class="pane-title"><span class="mark"></span><span class="mark soft"></span><strong>${label}</strong><span>${note}</span></div>
        <span class="measure">${README_WIDTH} px</span>
      </header>
      <div class="scroll">
        <div class="readme ${theme}">
${indent(buildPreviewReadme(layout, theme), 10)}
        </div>
      </div>
    </section>`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(config.name)} - profile README preview</title>
  <style>
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    body { margin: 0; background: #e8e2dc; color: #1e0b0c; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
    .topbar { padding: 22px 24px 4px; text-align: center; }
    .topbar h1 { margin: 0; font-size: 20px; letter-spacing: -0.01em; }
    .topbar p { margin: 7px 0 0; font-size: 13px; color: #6d5a56; }
    .panes { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: center; gap: 28px; padding: 22px 24px 44px; }
    .pane { flex: 0 0 auto; width: 882px; max-width: calc(100vw - 32px); border-radius: 14px; overflow: hidden; box-shadow: 0 10px 28px rgba(30, 11, 12, 0.12); border: 1px solid #d8d0ca; }
    .pane.dark { border-color: #2e1a1c; }
    .pane-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 14px; font-size: 13px; }
    .pane.light .pane-head { background: #f3ece6; color: #4b3531; border-bottom: 1px solid #e0d4cc; }
    .pane.dark .pane-head { background: #1c1011; color: #eadbd5; border-bottom: 1px solid #2e1a1c; }
    .pane-title { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .pane-title span:last-child { opacity: 0.72; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .mark { width: 10px; height: 10px; border-radius: 2px; background: #e1141a; display: inline-block; }
    .mark.soft { background: #f08a80; margin-right: 2px; }
    .measure { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; padding: 3px 8px; border-radius: 999px; border: 1px solid currentColor; opacity: 0.7; white-space: nowrap; }
    .scroll { overflow-x: auto; }
    .readme { width: ${README_WIDTH}px; padding: 26px 0; background: #ffffff; font-size: 0; line-height: 0; text-align: center; }
    .readme.dark { background: #0d1117; }
    .readme .row { margin: 0 0 16px; white-space: nowrap; }
    .readme .row:last-child { margin-bottom: 0; }
    .readme img { display: inline-block; vertical-align: top; max-width: none; height: auto; border: 0; }
    .readme picture, .readme a { display: inline; }
    @media (max-width: 940px) { .panes { padding: 16px 8px 32px; } .pane { max-width: calc(100vw - 16px); } }
  </style>
</head>
<body>
  <header class="topbar">
    <h1>${escapeHtml(config.name)} / GitHub profile README preview</h1>
    <p>Each pane has the same README width as GitHub (${README_WIDTH} px). The cards use the real 100%, 49% and 23% widths.</p>
  </header>
  <main class="panes">
${pane('light', 'Light', 'prefers-color-scheme: light')}
${pane('dark', 'Dark', 'prefers-color-scheme: dark')}
  </main>
</body>
</html>
`;
}

/* -------------------------------------------------------------------------- */
/* Main                                                                       */
/* -------------------------------------------------------------------------- */

async function main() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));

  let fetched = null;
  try {
    fetched = prepareFetchedData(JSON.parse(await fs.readFile(DATA_PATH, 'utf8')));
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      console.warn(`Could not use profile/data/github.json (${error.message}). Falling back to sample data.`);
    }
    fetched = null;
  }
  const data = fetched ?? makeSampleData();
  const isSample = data.source === 'sample';

  const photoPath = path.resolve(ROOT, config.photo || 'profile/photo.png');
  let photoCells;
  try {
    photoCells = await analyzePhoto(photoPath);
  } catch (error) {
    throw new Error(`Could not read the header photo at ${config.photo || 'profile/photo.png'}: ${error.message}`);
  }

  await fs.mkdir(CARDS_DIR, { recursive: true });
  for (const entry of await fs.readdir(CARDS_DIR)) {
    if (entry.toLowerCase().endsWith('.svg')) await fs.unlink(path.join(CARDS_DIR, entry));
  }

  const built = new Map();
  const emit = async (id, builder) => {
    const descriptions = {};
    for (const themeKey of ['light', 'dark']) {
      const t = THEMES[themeKey];
      const card = await builder(t, themeKey);
      const svg = await makeSvg({
        width: card.width,
        height: card.height,
        title: card.title,
        desc: card.desc,
        theme: t,
        body: card.body,
        defs: card.defs ?? '',
        duration: card.duration ?? CYCLE,
        rx: card.rx ?? 24,
      });
      await fs.writeFile(path.join(CARDS_DIR, `${id}-${themeKey}.svg`), svg, 'utf8');
      descriptions[themeKey] = card.desc;
    }
    built.set(id, { id });
  };

  const projectCount = Array.isArray(config.projects) ? config.projects.length : 0;
  const aboutCount = Array.isArray(config.about) ? config.about.length : 0;
  const stackCount = Array.isArray(config.stack) ? config.stack.length : 0;

  await emit('header', (t) => {
    const { body, defs } = headerBody(t, photoCells, config);
    return {
      width: W,
      height: 420,
      body,
      defs,
      title: `${config.name} - profile header`,
      desc: `${config.name}, ${config.role}, ${config.location}. A 40 by 40 square mosaic portrait and a pixel-font name made from animated squares.`,
    };
  });
  await emit('about', (t) => aboutBody(t, config));
  await emit('stack', (t) => stackBody(t, config));
  await emit('stats', (t) => statsBody(t, config, data, isSample));
  await emit('languages', (t) => languagesBody(t, config, data, isSample));
  await emit('streak', (t) => streakBody(t, config, data, isSample));
  await emit('projects-heading', (t) => projectsHeadingBody(t, config));

  const projectItems = [];
  for (let index = 0; index < projectCount; index++) {
    const project = config.projects[index];
    const id = `project-${index + 1}`;
    await emit(id, (t) => projectBody(t, config, project, index));
    projectItems.push({
      id,
      href: project.url || '#',
      alt: `Project: ${project.name} - ${project.description || ''} Main language: ${project.language || 'not set'}. Tags: ${(project.tags || []).join(', ')}.`,
    });
  }

  const linkItems = [];
  const links = Array.isArray(config.links) ? config.links : [];
  for (let index = 0; index < links.length; index++) {
    const link = links[index];
    const id = `link-${index + 1}`;
    await emit(id, (t) => linkBody(t, config, link, index));
    linkItems.push({
      id,
      href: link.url || '#',
      alt: `Link button: ${link.label}${link.handle ? ` (${link.handle})` : ''}`,
    });
  }

  await emit('footer', (t) => footerBody(t, config));

  const layout = [
    {
      type: 'full',
      id: 'header',
      alt: `Header for ${config.name}: ${config.role}, ${config.location}. Square mosaic portrait and pixel name.`,
    },
    {
      type: 'full',
      id: 'about',
      alt: `About ${config.name} as a git log graph with ${aboutCount} commits${isSample ? '' : ''}.`,
    },
    {
      type: 'full',
      id: 'stack',
      alt: `Stack: ${stackCount} tools and languages, shown as square logo tiles.`,
    },
    {
      type: 'pair',
      width: '49%',
      items: [
        {
          id: 'stats',
          alt: `GitHub stats for ${config.name}: ${data.stats.commits} commits, ${data.stats.prs} pull requests, ${data.stats.issues} issues, ${data.stats.stars} stars and ${data.stats.repos} repositories${isSample ? ' (sample data)' : ''}.`,
        },
        {
          id: 'languages',
          alt: `Language mix for ${config.name}: ${computeLanguageShares(data.languages)
            .map((entry) => `${entry.name} ${entry.pct}%`)
            .join(', ')}${isSample ? ' (sample data)' : ''}.`,
        },
      ],
    },
    {
      type: 'full',
      id: 'streak',
      alt: `Contribution graph for ${config.name}: ${computeStreaks(
        data.calendar.weeks,
        isoDate(new Date()),
      ).total.toLocaleString('en-US')} contributions in the last year, with current and longest streaks${isSample ? ' (sample data)' : ''}.`,
    },
    {
      type: 'full',
      id: 'projects-heading',
      alt: `Projects heading: ${projectCount} repositories. Open a card to view the repo.`,
    },
    ...chunk(projectItems, 2).map((items) => ({
      type: 'pair',
      width: '49%',
      linked: true,
      items,
    })),
    ...chunk(linkItems, 4).map((items) => ({
      type: 'pair',
      width: '23%',
      linked: true,
      items,
    })),
    {
      type: 'full',
      id: 'footer',
      alt: 'Footer: git push origin main. A bar of squares fills, then reads: Everything up-to-date.',
    },
  ];

  const readme = buildReadme(layout);
  await fs.writeFile(path.join(ROOT, 'README.md'), readme, 'utf8');
  const preview = buildPreviewHtml(layout, config);
  await fs.writeFile(path.join(ROOT, 'preview.html'), preview, 'utf8');

  const svgCount = (await fs.readdir(CARDS_DIR)).filter((name) => name.endsWith('.svg')).length;
  console.log(
    `Rendered ${svgCount} SVGs into profile/cards/ and wrote README.md + preview.html using ${isSample ? 'sample data' : 'GitHub data'}.`,
  );
}

function chunk(items, size) {
  const chunks = [];
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size));
  return chunks;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

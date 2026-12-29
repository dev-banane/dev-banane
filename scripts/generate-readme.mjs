import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import sharp from 'sharp';

const run = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, '.github/readme');
const temp = mkdtempSync(join(tmpdir(), 'readme-'));
mkdirSync(out, { recursive: true });

const chrome = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && existsSync(p));
if (!chrome) {
  console.error('No Chrome found. Set CHROME_PATH.');
  process.exit(1);
}

const themes = {
  dark: {
    scene: 'beach-sunset',
    ramp: ['#0d1117', '#132c3b', '#c2603f', '#ffd9a0'],
    fg: '#f0f6fc',
    muted: '#9198a1',
    cover: '#151b23',
    border: 'rgba(255, 255, 255, 0.12)',
  },
  light: {
    scene: 'beach-midday',
    ramp: ['#0f1a1c', '#1f5a5c', '#6fb3b0', '#e9f3f1'],
    fg: '#1f2328',
    muted: '#59636e',
    cover: '#f1f3f5',
    border: 'rgba(0, 0, 0, 0.12)',
  },
};

const projects = [
  ['kclouds-kwater', 'KClouds & KWater', '3D clouds and real waves for Kerbal Space Program.'],
  ['expermint', 'experMINT', 'A digital science lab for teachers.'],
  ['weavay', 'Weavay', 'An email client that turns threads into conversations.'],
  ['neoomsi', 'neoOMSI', 'The bus simulator OMSI 2, rebuilt on a 64-bit engine.'],
  ['petal', 'Petal', 'An AI workspace. No longer in development.'],
  ['cephie', 'Cephie Studios', 'My aviation tools, all under one sign-in.'],
  ['pfcontrol', 'PFControl', 'Flight strips for virtual ATC. No longer active.'],
  ['acserver', 'AC Server', 'An Assetto Corsa server with a live 3D map.'],
];

const icons = {
  website: 'globe-02',
  mail: 'mail-02',
  linkedin: 'linkedin-01',
  x: 'new-twitter',
  discord: 'discord',
  instagram: 'instagram',
};
const PARALLEL = 4;

const CELL = 6;
const COLS = 280;
const ROWS = 84;
const NAME_HEIGHT = 190;
const FRAMES = 24;
const FOCUS = 0.5;
const FADE = 0.24;
const WATER = { x: 0.46, top: 0.56, bottom: 0.9 };

async function capture(name, width, height, body) {
  const html = join(temp, `${name}.html`);
  const png = join(temp, `${name}.png`);
  writeFileSync(
    html,
    `<!doctype html><meta charset="utf-8"><link href="https://fonts.googleapis.com/css2?family=Geist:wght@400..700&display=block" rel="stylesheet"><style>*{margin:0;box-sizing:border-box}body{width:${width}px;height:${height}px;overflow:hidden;font-family:Geist,system-ui,sans-serif}</style>${body}`
  );
  await run(
    chrome,
    [
      '--headless=new',
      `--user-data-dir=${join(temp, `profile-${name}`)}`,
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--default-background-color=00000000',
      '--virtual-time-budget=5000',
      '--allow-file-access-from-files',
      `--window-size=${width},${height}`,
      `--screenshot=${png}`,
      pathToFileURL(html).href,
    ]
  );
  return png;
}

function threshold(x, y) {
  let v = 0;
  for (let i = 0; i < 3; i++) {
    const a = (x >> i) & 1;
    const b = (y >> i) & 1;
    v |= ((a ^ b) << (5 - 2 * i)) | (b << (4 - 2 * i));
  }
  return (v + 0.5) / 64;
}

async function banner(name, theme) {
  const width = COLS * CELL;
  const height = ROWS * CELL + NAME_HEIGHT;
  const label = await capture(
    `name-${name}`,
    width,
    height,
    `<style>h1{position:absolute;left:0;bottom:12px;font-size:148px;font-weight:600;letter-spacing:-0.05em;line-height:1;color:${theme.fg}}</style><h1>Jakob Pütz</h1>`
  );
  const text = await sharp(label).ensureAlpha().raw().toBuffer();

  const full = Math.round((COLS * 9) / 16);
  const top = Math.min(full - ROWS, Math.max(0, Math.round(full * FOCUS - ROWS / 2)));
  const luma = await sharp(join(root, `public/assets/scenes/${theme.scene}.webp`))
    .resize(COLS, full)
    .greyscale()
    .extract({ left: 0, top, width: COLS, height: ROWS })
    .raw()
    .toBuffer();
  const ramp = theme.ramp.map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));
  const y0 = Math.ceil(full * WATER.top) - top;
  const y1 = Math.ceil(full * WATER.bottom) - top;

  const frames = Buffer.alloc(width * height * 4 * FRAMES);
  for (let f = 0; f < FRAMES; f++) {
    const base = width * height * 4 * f;
    const phase = (Math.PI * 2 * f) / FRAMES;
    text.copy(frames, base);
    for (let y = 0; y < ROWS; y++) {
      const wet = y >= y0 && y < y1;
      const depth = y - y0;
      const sway = wet
        ? Math.round(
            Math.sin(depth * 0.85 - phase) * (0.5 + depth * 0.035) +
              Math.sin(depth * 0.31 + phase) * 0.6
          )
        : 0;
      const keep = Math.min(1, (ROWS - y - 1) / (ROWS * FADE));
      for (let x = 0; x < COLS; x++) {
        const t = threshold(x, y);
        if (keep < t) continue;
        const sx = Math.min(COLS - 1, Math.max(0, x + (x < COLS * WATER.x ? sway : 0)));
        const [r, g, b] = ramp[Math.min(3, Math.floor((luma[y * COLS + sx] / 255) * 3 + t))];
        for (let py = 0; py < CELL; py++) {
          let i = base + ((y * CELL + py) * width + x * CELL) * 4;
          for (let px = 0; px < CELL; px++, i += 4) {
            frames[i] = r;
            frames[i + 1] = g;
            frames[i + 2] = b;
            frames[i + 3] = 255;
          }
        }
      }
    }
  }
  const file = join(out, `banner-${name}.webp`);
  await sharp(frames, {
    raw: { width, height: height * FRAMES, channels: 4, pageHeight: height },
    limitInputPixels: false,
  })
    .webp({ lossless: true, effort: 4, loop: 0, delay: Array(FRAMES).fill(110) })
    .toFile(file);
}

async function tile(name, theme, [slug, title, text]) {
  const cover = pathToFileURL(join(root, `public/assets/work/${slug}.webp`)).href;
  const png = await capture(
    `${slug}-${name}`,
    828,
    650,
    `<style>
      .cover{position:relative;height:518px;overflow:hidden;border-radius:24px;border:2px solid ${theme.border};background:${theme.cover}}
      .frame{position:absolute;top:8%;left:7%;right:7%;bottom:-2px;overflow:hidden;border-radius:16px 16px 0 0;border:2px solid ${theme.border};border-bottom:0;box-shadow:0 24px 48px -16px rgba(0,0,0,.35)}
      img{display:block;width:100%;height:100%;object-fit:cover;object-position:top}
      h2{margin-top:22px;font-size:36px;font-weight:600;letter-spacing:-0.02em;line-height:1.2;color:${theme.fg}}
      p{margin-top:4px;font-size:30px;line-height:1.35;letter-spacing:-0.01em;color:${theme.muted};white-space:nowrap}
    </style><div class="cover"><div class="frame"><img src="${cover}"></div></div><h2>${title}</h2><p>${text}</p>`
  );
  await sharp(png).webp({ quality: 86, alphaQuality: 100 }).toFile(join(out, `${slug}-${name}.webp`));
}

function icon(name, theme, [file, id]) {
  const { body } = hugeicons.icons[id];
  writeFileSync(
    join(out, `icon-${file}-${name}.svg`),
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" color="${theme.fg}">${body}</svg>\n`
  );
}

const hugeicons = JSON.parse(
  readFileSync(join(root, 'node_modules/@iconify-json/hugeicons/icons.json'), 'utf8')
);
for (const [name, theme] of Object.entries(themes)) {
  for (const entry of Object.entries(icons)) icon(name, theme, entry);
  await banner(name, theme);
  for (let i = 0; i < projects.length; i += PARALLEL) {
    await Promise.all(projects.slice(i, i + PARALLEL).map((project) => tile(name, theme, project)));
  }
}
rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
console.log(`Wrote ${out}`);

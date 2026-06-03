#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const args = parseArgs(process.argv.slice(2));
if (!args.file || !args.out) usage('Missing required --file <md> and --out <html>.');

const sourcePath = path.resolve(args.file);
const outPath = path.resolve(args.out);
const sanitizedOut = args['sanitized-out'] ? path.resolve(args['sanitized-out']) : '';
const source = await readFile(sourcePath, 'utf8');
const sanitized = sanitize(source);
const title = clean(args.title || pickTitle(sanitized) || 'Share Page');
const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'share-pages-md-'));

try {
  const tmpMd = path.join(tmpDir, 'input.md');
  await writeFile(tmpMd, sanitized, 'utf8');
  if (sanitizedOut) await writeFile(sanitizedOut, sanitized, 'utf8');

  const pandoc = spawnSync('pandoc', [
    tmpMd,
    '--from', 'gfm+yaml_metadata_block',
    '--to', 'html5',
    '--standalone',
    '--metadata', `title=${title}`,
    '--output', outPath,
  ], { encoding: 'utf8' });

  if (pandoc.status === 0) {
    const html = await readFile(outPath, 'utf8');
    await writeFile(outPath, enhanceHtml(html, title), 'utf8');
  } else {
    await writeFile(outPath, renderFallbackHtml(sanitized, title), 'utf8');
    console.warn(`pandoc unavailable or failed; wrote fallback HTML. ${pandoc.stderr || ''}`.trim());
  }

  console.log(JSON.stringify({ ok: true, title, out: outPath, sanitizedOut }, null, 2));
} finally {
  await rm(tmpDir, { recursive: true, force: true });
}

function parseArgs(values) {
  const parsed = {};
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (!value.startsWith('--')) usage(`Unexpected argument: ${value}`);
    const name = value.slice(2);
    const next = values[index + 1];
    if (!next || next.startsWith('--')) usage(`Missing value for --${name}`);
    parsed[name] = next;
    index += 1;
  }
  return parsed;
}

function usage(message) {
  if (message) console.error(message);
  console.error(`Usage:
  node scripts/render-markdown-html.mjs --file ./note.md --out ./note.html

Options:
  --title <title>             Override document title.
  --sanitized-out <path>      Write sanitized Markdown copy.
`);
  process.exit(1);
}

function sanitize(value) {
  return String(value)
    .replace(/file:\/\/\/Users\/[^\s"')]+/g, 'file://~/[local-path]')
    .replace(/\/Users\/[^/\s`"')]+\/code\/(?:myproject|githubrepo)\/([A-Za-z0-9._-]+)/g, '$1')
    .replace(/\/Users\/[^/\s`"')]+\/\.[A-Za-z0-9._/-]+/g, '~/[local-config]')
    .replace(/\/Users\/[^/\s`"')]+\/[^\s`"')]+/g, '~/[local-path]')
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/g, '$1[REDACTED]')
    .replace(/\b(gh[pousr]_[A-Za-z0-9_]{20,})\b/g, '[REDACTED_GITHUB_TOKEN]')
    .replace(/\b(sk-[A-Za-z0-9_-]{20,})\b/g, '[REDACTED_API_KEY]')
    .replace(/\b((?:api[_-]?key|token|secret|password|cookie)\s*[:=]\s*["']?)[^"',\s;}]+/gi, '$1[REDACTED]');
}

function pickTitle(markdown) {
  const frontmatter = markdown.match(/^---[\s\S]*?\ntitle:\s*["']?([^"'\n]+)["']?[\s\S]*?\n---/i);
  if (frontmatter) return frontmatter[1];

  const h1 = markdown.match(/^#\s+(.+)$/m);
  if (h1) return h1[1].replace(/[#*_`]/g, '').trim();

  return '';
}

function enhanceHtml(html, title) {
  let next = html;
  if (!/<meta\s+name=["']viewport["']/i.test(next)) {
    next = next.replace(/<head>/i, '<head>\n<meta name="viewport" content="width=device-width, initial-scale=1" />');
  }
  if (!/<title>/i.test(next)) {
    next = next.replace(/<head>/i, `<head>\n<title>${escapeHtml(title)}</title>`);
  }
  return next.replace(/<\/head>/i, `${styleBlock()}\n</head>`);
}

function renderFallbackHtml(markdown, title) {
  const body = markdown
    .split(/\n{2,}/)
    .map((block) => {
      if (/^#\s+/.test(block)) return `<h1>${escapeHtml(block.replace(/^#\s+/, ''))}</h1>`;
      if (/^##\s+/.test(block)) return `<h2>${escapeHtml(block.replace(/^##\s+/, ''))}</h2>`;
      if (/^###\s+/.test(block)) return `<h3>${escapeHtml(block.replace(/^###\s+/, ''))}</h3>`;
      if (/^```/.test(block)) return `<pre><code>${escapeHtml(block.replace(/^```[^\n]*\n?/, '').replace(/```$/, ''))}</code></pre>`;
      return `<p>${escapeHtml(block).replace(/\n/g, '<br />')}</p>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
${styleBlock()}
</head>
<body><main>${body}</main></body>
</html>
`;
}

function styleBlock() {
  return `<style>
:root {
  color-scheme: light;
  --ink: #172033;
  --muted: #5b6a7f;
  --line: #d9e2ec;
  --paper: #ffffff;
  --wash: #f5f7fb;
  --accent: #0f766e;
  --accent-soft: #d9f7f2;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--wash);
  color: var(--ink);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  line-height: 1.72;
  letter-spacing: 0;
}
main {
  width: min(920px, calc(100vw - 32px));
  margin: 36px auto;
  padding: clamp(22px, 4vw, 42px);
  background: var(--paper);
  border: 1px solid var(--line);
  border-radius: 8px;
  box-shadow: 0 18px 45px rgba(23, 32, 51, 0.08);
}
h1, h2, h3 { line-height: 1.25; letter-spacing: 0; }
h1 { margin-top: 0; font-size: clamp(28px, 5vw, 44px); }
h2 { margin-top: 38px; padding-top: 20px; border-top: 1px solid var(--line); font-size: 24px; }
h3 { margin-top: 26px; font-size: 19px; }
a { color: var(--accent); text-decoration-thickness: 1px; text-underline-offset: 3px; }
code {
  padding: 0.15em 0.35em;
  border-radius: 5px;
  background: var(--accent-soft);
  color: #075e54;
  font-size: 0.92em;
}
pre {
  overflow-x: auto;
  padding: 18px;
  border-radius: 8px;
  background: #111827;
  color: #d1fae5;
}
pre code { padding: 0; background: transparent; color: inherit; }
blockquote {
  margin: 22px 0;
  padding: 12px 18px;
  border-left: 4px solid var(--accent);
  background: #f8fafc;
  color: var(--muted);
}
table {
  width: 100%;
  border-collapse: collapse;
  display: block;
  overflow-x: auto;
}
th, td { padding: 10px 12px; border: 1px solid var(--line); text-align: left; }
th { background: #eef6f5; }
img, svg { max-width: 100%; height: auto; }
</style>`;
}

function clean(value) {
  return String(value).replace(/\s+/g, ' ').trim();
}

function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

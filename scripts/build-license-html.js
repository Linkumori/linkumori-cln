/*
 * Linkumori — scripts/build-license-html.js
 * Copyright (c) 2026–2027 Subham Mahesh
 * License-Identifier: Logical-Short-License
 *
 * Licensed under the Logical Short License (the "License");
 * you may not use this file except in compliance with the License.
 * The License is in the file LICENSE at the root of this project.
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
 * implied. See the License for the specific language governing
 * permissions and limitations under the License.
 *
 * Builds the HTML copies of these text files:
 *   LICENSE      licenses/LICENSE.html
 *   NOTICE.txt   NOTICE.html
 * Both pages share one stylesheet (STYLE below) and the Linkumori header
 * of the extension's pages, and follow the theme set in the extension
 * (theme_bootstrap.js; linkumori_document_page.js runs the
 * toggle and the Copy buttons). The licence is laid out as sections and
 * points, keeping its line breaks (hidden on narrow screens); each gets
 * an anchor, such as #section-4-b or #exhibit-a, references to Sections
 * and Exhibits become links, and each notice in Exhibit A gets a Copy
 * button. NOTICE.html opens with a statement that it
 * is the content of the NOTICE file, and gives its file lists and tables as
 * preformatted blocks.
 *
 *   node scripts/build-license-html.js           write the HTML files
 *   node scripts/build-license-html.js --check   fail if any is out of date
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCUMENTS = [
  {
    source: 'LICENSE',
    page: 'licenses/LICENSE.html',
    title: 'Logical Short License',
    description: 'Full text of the Logical Short License (Logical-Short-License).',
    render: renderLicense
  },
  {
    source: 'NOTICE.txt',
    page: 'NOTICE.html',
    title: 'Linkumori NOTICE',
    description: 'Attribution notices for Linkumori under the Logical Short License.',
    statement: 'The following is the content of the NOTICE file of Linkumori:',
    render: renderNotice
  }
];

const escapeHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const BR = '<br class="l">\n';

// MFB Oldstyle is proportional, so columns laid out with spaces would not
// line up. Each column that is followed by another starts at its own
// column (counted in ch); the spaces stay in the text, hidden, so that
// copying a block gives back the plain text.
function alignColumns(line) {
  const parts = [];
  const re = / {2,}|^ +/g;
  let last = 0;
  let col = 0;
  let m;
  while ((m = re.exec(line))) {
    if (m.index + m[0].length === line.length) break;
    const cell = line.slice(last, m.index);
    const end = m.index + m[0].length;
    parts.push(
      `<span class="col" style="min-width:${end - col}ch">${escapeHtml(cell)}</span>` +
        `<span class="gap">${m[0]}</span>`
    );
    last = col = end;
  }
  parts.push(`<span class="rest">${escapeHtml(line.slice(last))}</span>`);
  return parts.join('');
}

// A preformatted block: each line is a row, so that a long last column
// wraps within its own column; the newlines stay in the text, hidden.
const preLines = lines =>
  lines
    .map(
      (l, i) =>
        `<span class="row">${alignColumns(l)}${i < lines.length - 1 ? '<span class="gap">\n</span>' : ''}</span>`
    )
    .join('');

/* ---------- Licence ---------- */

const PREAMBLE_RE = /^ {3}Preamble$/;
const SECTION_RE = /^ {3}(\d+)\. (.+)$/;
const EXHIBIT_RE = /^ {3}(Exhibit ([A-Z])\. .+)$/;
// "(a) Licensor notice ..." or "(ii) makes available ...".
const POINT_RE = /^ {6}\(([a-z]+)\) +(.+)$/;
// A notice in the Exhibit, which is there to be copied, is set one column further in than
// the text of its point.
const COPYABLE_RE = /^ {11}\S/;
// The line between the last Section and the Exhibit.
const RULE_RE = /^ +-{20,}$/;
// The line that closes the last Section.
const END_RE = /^ {3}END OF TERMS AND CONDITIONS$/;

function linkRefs(html, ids) {
  const link = (id, text) => (ids.has(id) ? `<a class="xref" href="#${id}">${text}</a>` : text);
  return html
    .replace(
      /\b(Sections?)([ \n]+)(\d+(?:(?:,[ \n]+(?:and[ \n]+)?|[ \n]+(?:and|or|through)[ \n]+)\d+)*)/g,
      (_, word, gap, list) => word + gap + list.replace(/\d+/g, ref => link(`section-${ref}`, ref))
    )
    .replace(/\bExhibit([ \n]+)([A-Z])\b/g, (all, _, letter) => link(`exhibit-${letter.toLowerCase()}`, all));
}

function paragraphs(lines) {
  const out = [];
  let cur = null;
  for (const line of lines) {
    if (line.trim() === '') {
      cur = null;
      continue;
    }
    if (!cur) out.push((cur = []));
    cur.push(line);
  }
  return out;
}

function renderLicense(text) {
  const lines = text.split('\n');
  const [title, copyright, ...body] = paragraphs(lines);

  // First pass: every anchor, so that only real targets are linked.
  const ids = new Set();
  for (const line of lines) {
    const [section, exhibit] = [SECTION_RE, EXHIBIT_RE].map(re => line.match(re));
    if (section) ids.add(`section-${section[1]}`);
    else if (exhibit) ids.add(`exhibit-${exhibit[2].toLowerCase()}`);
  }

  const prose = block =>
    linkRefs(escapeHtml(block.map(line => line.trim()).join('\n')), ids)
      .split('\n')
      .join(BR);
  const anchor = (id, label) => `<a class="anchor" href="#${id}" aria-label="Link to ${label}">#</a>`;

  const out = [];
  let section = null; // id of the open section
  const close = () => {
    if (section) out[out.length - 1] += '</section>';
    section = null;
  };
  const openSection = (id, label, heading) => {
    close();
    out.push(`<section id="${id}" class="clause"><h2>${anchor(id, label)}${heading}</h2>`);
    section = id;
  };

  for (let i = 0; i < body.length; i++) {
    const block = body[i];
    const [first] = block;
    let m;
    if (RULE_RE.test(first)) continue;
    if (END_RE.test(first)) {
      close();
      out.push(`<p class="end-terms" id="end-of-terms">${escapeHtml(first.trim())}</p>`);
    } else if (PREAMBLE_RE.test(first)) {
      openSection('preamble', 'the Preamble', 'Preamble');
    } else if ((m = first.match(SECTION_RE))) {
      openSection(`section-${m[1]}`, `section ${m[1]}`, `<span class="n">${m[1]}.</span> ${escapeHtml(m[2])}`);
    } else if ((m = first.match(EXHIBIT_RE))) {
      openSection(`exhibit-${m[2].toLowerCase()}`, `Exhibit ${m[2]}`, escapeHtml(m[1]));
    } else if ((m = first.match(POINT_RE))) {
      const words = prose([m[2], ...block.slice(1)]);
      out.push(`<div class="point" id="${section}-${m[1]}"><p><span class="label">(${m[1]})</span> ${words}</p></div>`);
    } else if (COPYABLE_RE.test(first)) {
      const notice = [...block];
      while (i + 1 < body.length && COPYABLE_RE.test(body[i + 1][0])) notice.push('', ...body[++i]);
      const rows = preLines(notice.map(line => line.trim()));
      const figure = `<figure class="notice"><button type="button" class="copy" aria-label="Copy notice">Copy</button><pre>${rows}</pre></figure>`;
      out.push(out.pop().replace(/<\/div>$/, () => `\n${figure}</div>`));
    } else {
      out.push(`<p>${prose(block).replace(/^("[^"]+")/, '<dfn>$1</dfn>')}</p>`);
    }
  }
  close();
  return {
    head: `<h1>${escapeHtml(title[0].trim())}</h1>\n    <p class="version">${escapeHtml(copyright[0].trim())}</p>`,
    main: out.join('\n')
  };
}

/* ---------- NOTICE ---------- */

function renderNotice(text, statement) {
  const lines = text.split('\n');
  const out = [];
  let open = false;
  let i = 1;
  const isIndented = l => /^ {2}/.test(l);
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === '') {
      i++;
      continue;
    }
    const head = line.match(/^(\d+)\. (.+)$/);
    if (head) {
      if (open) out[out.length - 1] += '</section>';
      const id = `notice-${head[1]}`;
      out.push(
        `<section id="${id}" class="clause"><h2><a class="anchor" href="#${id}" aria-label="Link to part ${head[1]}">#</a>` +
          `<span class="n">${head[1]}.</span> ${escapeHtml(head[2])}</h2>`
      );
      open = true;
      i++;
      continue;
    }
    if (isIndented(line)) {
      let j = i;
      while (j < lines.length && (isIndented(lines[j]) || lines[j].trim() === '')) j++;
      const run = lines.slice(i, j);
      while (run.length && run[run.length - 1].trim() === '') run.pop();
      if (run.every(l => /^ {2}\d+\. /.test(l))) {
        out.push(
          run
            .map(l => l.match(/^ {2}(\d+)\. (.+)$/))
            .map(
              ([, n, t]) =>
                `<div class="item"><p><span class="label">${n}.</span> <a class="xref" href="#notice-${n}">${escapeHtml(t)}</a></p></div>`
            )
            .join('\n')
        );
      } else {
        out.push(`<figure class="notice"><pre>${preLines(run.map(l => l.slice(2)))}</pre></figure>`);
      }
      i = j;
      continue;
    }
    let j = i;
    while (j < lines.length && lines[j].trim() !== '' && !isIndented(lines[j])) j++;
    out.push(`<p>${lines.slice(i, j).map(escapeHtml).join('<br>\n')}</p>`);
    i = j;
  }
  if (open) out[out.length - 1] += '</section>';
  return {
    head: `<h1>${escapeHtml(lines[0].trim())}</h1>\n    <p class="version">${escapeHtml(statement)}</p>`,
    main: out.join('\n')
  };
}

/* ---------- Page ---------- */

const STYLE = `
  :root {
    --paper: #fbfaf7;
    --ink: #1d1c1a;
    --muted: #6b6760;
    --rule: #e4e0d8;
    --accent: #1f4e79;
    --accent-soft: #e8eef5;
    --box: #f3f1ec;
    /* MFB Oldstyle, the font of every Linkumori page (ui/css/linkumori-fonts.css). */
    --serif: "MFB Oldstyle", serif;
    --sans: "MFB Oldstyle", serif;
    --mono: "MFB Oldstyle", serif;
  }
  /* Theme: theme_bootstrap.js sets data-theme to "light" or "dark" from the
     extension's setting; before it runs, the system colour scheme decides. */
  :root { color-scheme: light; --logo-bg: #1f4e79; --logo-accent: #fbfaf7; }
  :root[data-theme="dark"] {
    --paper: #161616;
    --ink: #e8e5df;
    --muted: #9d988f;
    --rule: #2e2d2a;
    --accent: #8fb8e0;
    --accent-soft: #1f2a36;
    --box: #1f1f1e;
    color-scheme: dark; --logo-bg: #ffffff; --logo-accent: #2e2d2a;
  }
  /* A custom theme from the settings: theme_bootstrap.js sets its colours
     (--lg-*) on <html> and marks it with data-custom-theme. */
  :root[data-custom-theme] {
    --paper: var(--lg-page);
    --ink: var(--lg-text);
    --muted: var(--lg-text-3);
    --rule: var(--lg-line);
    --accent: var(--lg-accent);
    --accent-soft: var(--lg-accent-soft);
    --box: var(--lg-raised);
    --logo-bg: var(--lg-logo-bg);
    --logo-accent: var(--lg-logo-accent);
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme]) {
      --paper: #161616;
      --ink: #e8e5df;
      --muted: #9d988f;
      --rule: #2e2d2a;
      --accent: #8fb8e0;
      --accent-soft: #1f2a36;
      --box: #1f1f1e;
      color-scheme: dark; --logo-bg: #ffffff; --logo-accent: #2e2d2a;
    }
  }
  * { box-sizing: border-box; }
  button { font-family: inherit; }
  html { scroll-behavior: smooth; scroll-padding-top: 1.5rem; }
  body {
    margin: 0;
    background: var(--paper);
    color: var(--ink);
    font: 17px/1.65 var(--serif);
    -webkit-text-size-adjust: 100%;
  }
  a { color: var(--accent); }
  .layout {
    margin: 0 auto;
    padding: 3rem 1.5rem 5rem;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 2.5rem;
    max-width: 860px;
  }
  header.doc-head { grid-column: 1 / -1; border-bottom: 1px solid var(--rule); padding-bottom: 2rem; text-align: center; }
  .eyebrow {
    font: 400 0.75rem/1 var(--sans);
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--muted);
    margin: 0 0 0.9rem;
  }
  h1 { font-size: clamp(2rem, 5vw, 2.9rem); line-height: 1.1; margin: 0 0 0.6rem; font-weight: 400; letter-spacing: -0.01em; }
  .version { margin: 0; color: var(--muted); font-size: 1.05rem; }
  .meta { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 1.25rem; font: 0.8rem/1 var(--sans); }
  .meta span { border: 1px solid var(--rule); border-radius: 999px; padding: 0.4rem 0.75rem; color: var(--muted); }
  .meta code { font-family: var(--mono); color: var(--ink); }

  .app-header {
    position: sticky; top: 0; z-index: 10;
    display: flex; align-items: center; justify-content: space-between; gap: 16px;
    padding: 0.6rem 1.5rem; background: var(--paper); border-bottom: 1px solid var(--rule);
    font-family: var(--sans);
  }
  .app-header .brand { display: flex; align-items: center; gap: 10px; min-width: 0; color: inherit; text-decoration: none; }
  .app-header .logo { width: 34px; height: 34px; flex-shrink: 0; }
  .app-header .brand-text { display: flex; flex-direction: column; min-width: 0; }
  .app-header .brand-name { font-size: 1.05rem; font-weight: 400; line-height: 1.2; }
  .app-header .brand-version { font-size: 0.75rem; color: var(--muted); line-height: 1.3; }
  .app-header .brand-version:empty { display: none; }
  .theme-toggle-btn {
    display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px;
    padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--muted); cursor: pointer;
  }
  .theme-toggle-btn:hover { background: var(--box); color: var(--ink); }
  .theme-toggle-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .theme-toggle-btn svg { width: 20px; height: 20px; }
  .theme-toggle-btn .moon-glyph, :root[data-theme="light"] .theme-toggle-btn .sun-glyph { display: none; }
  :root[data-theme="light"] .theme-toggle-btn .moon-glyph { display: block; }
  :root:not([data-theme]) .theme-toggle-btn { display: none; }
  html { scroll-padding-top: 4.5rem; }

  main { max-width: 74ch; }
  section.clause { padding: 0.25rem 0 1.25rem; border-bottom: 1px solid var(--rule); margin-bottom: 1.75rem; }
  section.clause:last-of-type { border-bottom: 0; }
  .end-terms { text-align: center; letter-spacing: 0.06em; padding-bottom: 1.75rem; margin-bottom: 1.75rem; border-bottom: 1px solid var(--rule); }
  h2 { position: relative; font-size: 1.3rem; line-height: 1.3; margin: 0 0 0.9rem; font-weight: 400; }
  h2 .n { color: var(--accent); margin-right: 0.35rem; font-variant-numeric: tabular-nums; }
  .anchor {
    position: absolute; left: -1.3em; opacity: 0; text-decoration: none; color: var(--muted);
    font-weight: 400; transition: opacity .15s;
  }
  h2:hover .anchor, .anchor:focus { opacity: 1; }
  p { margin: 0 0 0.9rem; hyphens: manual; overflow-wrap: break-word; }
  dfn { font-style: normal; font-weight: 400; }
  .item, .point { margin: 0 0 0.4rem; padding-left: 2.7rem; position: relative; }
  .item > p:first-child .label, .point > p:first-child .label {
    position: absolute; left: 0; width: 2.5rem; color: var(--muted); font-variant-numeric: tabular-nums;
  }
  .point { padding-left: 2.1rem; }
  .point > p:first-child .label { width: 1.9rem; }
  a.xref { text-decoration: none; border-bottom: 1px dotted currentColor; }
  a.xref:hover { border-bottom-style: solid; }
  :target { animation: flash 1.6s ease-out; }
  @keyframes flash { from { background: var(--accent-soft); } to { background: transparent; } }

  figure.notice { position: relative; margin: 0.4rem 0 1.25rem; }
  figure.notice pre {
    margin: 0; padding: 1rem 1.1rem; background: var(--box); border: 1px solid var(--rule);
    border-radius: 8px; font: 0.82rem/1.55 var(--mono); overflow-x: auto; white-space: pre;
  }
  figure.notice:has(button.copy) pre {
    padding-right: 4.5rem;
  }
  pre .row { display: flex; min-height: 1.55em; }
  pre .col { flex: none; white-space: pre; }
  pre .rest { flex: 1 1 auto; min-width: 0; }
  pre .gap { display: none; }
  button.copy {
    position: absolute; top: 0.5rem; right: 0.5rem; font: 400 0.72rem/1 var(--sans);
    padding: 0.4rem 0.6rem; border-radius: 6px; border: 1px solid var(--rule);
    background: var(--paper); color: var(--muted); cursor: pointer; opacity: 0; transition: opacity .15s;
  }
  figure.notice:hover button.copy, button.copy:focus-visible { opacity: 1; }
  button.copy.done { color: var(--accent); border-color: var(--accent); }

  @media (max-width: 860px) {
    .layout { gap: 1.5rem; padding-top: 2rem; }
    .anchor { display: none; }
    button.copy { opacity: 1; }
    figure.notice pre { white-space: pre-wrap; padding: 0.9rem; font-size: 0.78rem; }
    figure.notice:has(button.copy) pre { padding: 2.6rem 0.9rem 0.9rem; }
    figure.notice { margin-left: -0.4rem; }
    body { font-size: 16.5px; }
    br.l { display: none; }
    .item { padding-left: 2.5rem; }
    .point { padding-left: 1.9rem; }
  }
  @media print {
    body { background: #fff; color: #000; font-size: 11pt; }
    .layout { display: block; padding: 0; max-width: none; }
    .anchor, button.copy, .app-header { display: none !important; }
    a { color: inherit; }
    a.xref { border: 0; }
    section.clause { break-inside: auto; border: 0; }
    h2 { break-after: avoid; }
    figure.notice { break-inside: avoid; }
    figure.notice pre { white-space: pre-wrap; background: none; }
  }
  @media (prefers-reduced-motion: reduce) {
    html { scroll-behavior: auto; }
    :target { animation: none; }
  }
`;

// The Linkumori header of the extension's pages: logo, name, version and
// the light/dark toggle.
const LOGO = `<svg class="logo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <circle cx="50" cy="50" r="45" fill="var(--logo-bg)"/>
      <path d="M14 33 H30 M38 50 Q38 37 51 37h12q13 0 13 13t-13 13h-4M62 50q0 13-13 13H37q-13 0-13-13t13-13h4M70 67 H86" fill="none" stroke="var(--logo-accent)" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
      <polygon points="76,13 78,18.5 83.5,20.5 78,22.5 76,28 74,22.5 68.5,20.5 74,18.5" fill="var(--logo-accent)"/>
    </svg>`;
const ICON = () =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"`;
const SUN =
  ICON() +
  ` class="sun-glyph"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2"/><path d="M12 19.5v2"/><path d="M2.5 12h2"/><path d="M19.5 12h2"/><path d="M5.3 5.3l1.4 1.4"/><path d="M17.3 17.3l1.4 1.4"/><path d="M5.3 18.7l1.4-1.4"/><path d="M17.3 6.7l1.4-1.4"/></svg>`;
const MOON = ICON() + ` class="moon-glyph"><path d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.25 6.25 0 0 0 10 10z"/></svg>`;
const HEADER = `<header class="app-header">
  <div class="brand">
    ${LOGO}
    <div class="brand-text"><span class="brand-name">Linkumori</span><span class="brand-version" id="version"></span></div>
  </div>
  <button type="button" class="theme-toggle-btn" id="theme-toggle" aria-label="Toggle theme" title="Toggle theme">
    ${SUN}
    ${MOON}
  </button>
</header>`;

export function buildHtml({ source, page, title, description, statement, render }) {
  const text = fs.readFileSync(path.join(root, source), 'utf8').replace(/\r\n/g, '\n').replace(/\n+$/, '');
  const { head, main } = render(text, statement);
  // Styles and scripts are relative to the page.
  const up = path.posix.relative(path.posix.dirname(page), '.');
  const asset = file => `${up ? `${up}/` : ''}${file}`;
  const src = file => asset(`src/pages/${file}`);
  return `<!DOCTYPE html>
<!--
  Generated from ${source} by scripts/build-license-html.js.
  Do not edit by hand; edit the text file and run:
  node scripts/build-license-html.js
-->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<style>${STYLE}</style>
<link rel="stylesheet" href="${asset('ui/css/linkumori-fonts.css')}">
<script src="${asset('src/pages/theme_bootstrap.js')}"></script>
</head>
<body>
${HEADER}
<div class="layout">
  <header class="doc-head">
    ${head}
  </header>


  <main>

${main}
  </main>
</div>
<script src="${src('theme_favicon.js')}"></script>
<script src="${src('linkumori_document_page.js')}"></script>
</body>
</html>
`;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const check = process.argv.includes('--check');
  let stale = false;
  for (const doc of DOCUMENTS) {
    const name = doc.page;
    const target = path.join(root, name);
    const html = buildHtml(doc);
    if (!check) {
      fs.writeFileSync(target, html);
      console.log(`Wrote ${name}`);
    } else if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== html) {
      console.error(`${name} is out of date; run node scripts/build-license-html.js`);
      stale = true;
    } else {
      console.log(`${name} is up to date.`);
    }
  }
  if (stale) process.exit(1);
}

#!/usr/bin/env node
/*
 * Linkumori — scripts/docs-pdf.js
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
 * Makes one PDF from the interface screenshots and the CLN rule format
 * documents:
 *
 *   Part 1  docs/ui-screenshots.md (with docs/screenshots/*.webp)
 *   Part 2  docs/cln-syntax-summary.md
 *   Part 3  docs/filter-syntax.md
 *
 * The Markdown is turned into HTML by the add-on's own renderer
 * (src/pages/linkumori-markdown.js) and printed by a headless Firefox.
 *
 *   npm run docs:pdf                    -> docs/linkumori-interface-and-cln.pdf
 *   npm run docs:pdf -- --out file.pdf
 *   npm run docs:pdf -- --html dir      also keep the HTML that was printed
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  root,
  version as readVersion,
  escapeHtml,
  renderDocument,
  groupScreenshots,
  dropLeadingContents
} from './lib/docs.js';

// Kept in the repository; the release workflow makes it again for every version.
export const PDF_FILE = 'docs/linkumori-interface-and-cln.pdf';
export const DISCLAIMER =
  'This guide is made automatically from the documentation in the repository. ' +
  'The screenshots and descriptions may differ from the version you use and may be out of date. ' +
  'The documents in the repository and the add-on itself are the current reference.';

export const PARTS = [
  { file: 'docs/ui-screenshots.md', id: 'ui', title: 'Part 1 · The interface' },
  { file: 'docs/cln-syntax-summary.md', id: 'sum', title: 'Part 2 · CLN 1.0 syntax summary' },
  { file: 'docs/filter-syntax.md', id: 'ref', title: 'Part 3 · Rules guide and CLN 1.0 reference' }
];

/**
 * Builds the HTML of the book. Ids are prefixed per part, links between the
 * documents point inside the book, and links to other repository files point
 * to GitHub. Image addresses are absolute file: URLs.
 */
export function buildBook({ date = new Date() } = {}) {
  const version = readVersion();
  const prefixByFile = new Map(PARTS.map(part => [part.file, part.id]));
  const parts = PARTS.map(part => {
    let { body } = renderDocument(part.file, {
      prefix: part.id,
      linkTo: (target, fragment) => {
        const inBook = prefixByFile.get(target);
        if (inBook) return `#${fragment ? `${inBook}-${fragment}` : `part-${inBook}`}`;
      },
      imageTo: target => pathToFileURL(path.join(root, target)).href
    });
    // Part 1 starts with its own list of sections; the book's contents page replaces it.
    if (part.id === 'ui') body = groupScreenshots(dropLeadingContents(body));
    return { ...part, body };
  });

  const contents = parts
    .map(part => {
      const sections = [...part.body.matchAll(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/g)]
        .map(([, id, label]) => `<li><a href="#${id}">${label}</a></li>`)
        .join('');
      return `<li><a href="#part-${part.id}">${escapeHtml(part.title)}</a><ol>${sections}</ol></li>`;
    })
    .join('');

  const file = relative => pathToFileURL(path.join(root, relative)).href;
  const title = `Linkumori ${version} — Interface and CLN 1.0 rule format`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
@font-face { font-family: MFB; src: url(${file('third-party/fonts/MFB-Oldstyle/MFBOldstyle-Regular.woff2')}); }
@page { size: A4; margin: 18mm 18mm 20mm; }
@page cover { margin: 0 0 14mm; }
* { box-sizing: border-box; }
html { font-family: MFB, serif; font-size: 10.5pt; line-height: 1.5; color: #1d1c1a; print-color-adjust: exact; }
body { margin: 0; }
a { color: #1f4e79; text-decoration: none; }
.cover { page: cover; height: 282mm; background: #1f4e79; color: #fff; display: flex; flex-direction: column; justify-content: center; padding: 0 22mm; break-after: page; }
.cover .logo { width: 30mm; margin-bottom: 12mm; }
.cover h1 { font-weight: 400; font-size: 34pt; line-height: 1.1; margin: 0; }
.cover p { font-size: 14pt; color: #dce8f3; margin: 6mm 0 0; }
.cover .shot-image { width: 100%; margin-top: 14mm; border-radius: 3mm; }
.cover small { display: block; margin-top: 12mm; font-size: 10pt; color: #b9cde0; }
.cover .disclaimer { margin-top: 6mm; font-size: 9.5pt; line-height: 1.45; color: #dce8f3; border-left: 0.8mm solid #8fb0d0; padding-left: 4mm; }
.toc .disclaimer { margin: 8mm 0 0; font-size: 9pt; color: #55534d; border-top: 0.25mm solid #d8d3c7; padding-top: 3mm; }
.toc { break-after: page; }
.toc h1, .part > h1 { font-weight: 400; font-size: 24pt; color: #1f4e79; margin: 0 0 6mm; border-bottom: 0.6mm solid #1f4e79; padding-bottom: 3mm; }
.toc > ol { padding-left: 0; list-style: none; }
.toc > ol > li { font-size: 13pt; margin: 5mm 0 1mm; }
.toc ol ol { columns: 2; column-gap: 10mm; font-size: 10pt; padding-left: 6mm; margin-top: 2mm; }
.part { break-before: page; }
h2 { font-weight: 400; font-size: 16pt; color: #1f4e79; margin: 9mm 0 2mm; break-after: avoid; }
h3 { font-weight: 400; font-size: 12.5pt; margin: 6mm 0 1.5mm; break-after: avoid; }
h4, h5, h6 { font-weight: 400; font-size: 11pt; font-style: italic; margin: 4mm 0 1mm; break-after: avoid; }
p, li { orphans: 3; widows: 3; }
code { font-family: Menlo, Consolas, 'DejaVu Sans Mono', monospace; font-size: 8.6pt; background: #f1efe9; border-radius: 1mm; padding: 0.2mm 0.8mm; overflow-wrap: anywhere; }
pre { background: #f6f5f1; border: 0.25mm solid #e1ddd3; border-radius: 1.5mm; font-size: 8.3pt; line-height: 1.4; padding: 2.5mm 3mm; white-space: pre-wrap; overflow-wrap: anywhere; break-inside: avoid; }
pre code { background: none; padding: 0; font-size: inherit; }
blockquote { margin: 3mm 0; padding: 1mm 4mm; border-left: 0.8mm solid #c9d6e3; color: #3d3d3a; }
table { border-collapse: collapse; width: 100%; margin: 2mm 0 4mm; font-size: 9pt; }
th, td { border: 0.25mm solid #d8d3c7; padding: 1.4mm 2mm; text-align: left; vertical-align: top; }
td code, th code { overflow-wrap: break-word; }
th { background: #e8eef5; font-weight: 400; }
tr { break-inside: avoid; }
img { max-width: 100%; }
#part-ui .shot { break-inside: avoid; }
#part-ui .shot p { margin: 1mm 0; }
#part-ui .shot h2 { margin-top: 2mm; }
#part-ui .shot img { display: block; width: 88%; margin: 1mm auto 4mm; border-radius: 2mm; border: 0.25mm solid #d8d3c7; }
</style></head><body>
<section class="cover">
<img class="logo" src="${file('ui/img/linkumori_logo_dark.svg')}" alt="">
<h1>Linkumori ${escapeHtml(version)}</h1>
<p>The interface and the CLN 1.0 rule format</p>
<img class="shot-image" src="${file('docs/screenshots/popup.webp')}" alt="The Linkumori popup">
<small>Logical Short License · github.com/Linkumori/linkumori-cln<br>
Made from the project's documentation on ${escapeHtml(date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }))}.</small>
<p class="disclaimer">${escapeHtml(DISCLAIMER)}</p>
</section>
<nav class="toc"><h1>Contents</h1><ol>${contents}</ol><p class="disclaimer">${escapeHtml(DISCLAIMER)}</p></nav>
${parts.map(part => `<section class="part" id="part-${part.id}"><h1>${escapeHtml(part.title)}</h1>\n${part.body}</section>`).join('\n')}
</body></html>
`;
  return { html, title, version };
}

/** Returns the in-book links that lead nowhere, and the images whose file is missing. */
export function checkBook(html) {
  const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]));
  const brokenLinks = [...new Set([...html.matchAll(/ href="#([^"]+)"/g)].map(m => m[1]))].filter(id => !ids.has(id));
  const missingImages = [...html.matchAll(/ src="(file:[^"]+)"/g)]
    .map(m => fileURLToPath(m[1].replace(/&amp;/g, '&')))
    .filter(file => !fs.existsSync(file));
  return { brokenLinks, missingImages };
}

async function main(argv) {
  const option = name => {
    const at = argv.indexOf(name);
    return at >= 0 ? argv[at + 1] : undefined;
  };
  const { html, title, version } = buildBook();
  const { brokenLinks, missingImages } = checkBook(html);
  if (brokenLinks.length || missingImages.length) {
    if (brokenLinks.length) console.error('Links that lead nowhere:', brokenLinks.join(', '));
    if (missingImages.length) console.error('Missing images:', missingImages.join(', '));
    process.exitCode = 1;
    return;
  }
  const out = path.resolve(option('--out') || path.join(root, PDF_FILE));
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'linkumori-pdf-'));
  const page = path.join(work, 'book.html');
  fs.writeFileSync(page, html);
  if (option('--html')) {
    fs.mkdirSync(path.resolve(option('--html')), { recursive: true });
    fs.copyFileSync(page, path.join(path.resolve(option('--html')), 'book.html'));
  }

  const { launchFirefox } = await import('./lib/firefox.js');
  // The throwaway profile may read the repository's fonts and images from file: pages.
  const firefox = await launchFirefox({ size: [1280, 800], prefs: { 'security.fileuri.strict_origin_policy': false } });
  try {
    await firefox.navigate(pathToFileURL(page).href);
    // Screenshots go into the PDF without loss, so scale them to print size first.
    const images = await firefox.run(
      `
      await document.fonts.ready;
      const shots = [...document.images].filter(img => !img.src.endsWith('.svg'));
      await Promise.all(shots.map(img => img.decode()));
      for (const img of shots) {
        const width = Math.min(img.naturalWidth, args[0]);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = Math.round(img.naturalHeight * width / img.naturalWidth);
        const draw = canvas.getContext('2d');
        draw.imageSmoothingQuality = 'high';
        draw.drawImage(img, 0, 0, canvas.width, canvas.height);
        img.src = canvas.toDataURL('image/png');
        await img.decode();
      }
      return shots.length;`,
      1200
    );
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await firefox.inChrome(
      `const service = Cc['@mozilla.org/gfx/printsettings-service;1'].getService(Ci.nsIPrintSettingsService);
      const settings = service.createNewPrintSettings();
      settings.isInitializedFromPrinter = true;
      settings.isInitializedFromPrefs = true;
      settings.outputFormat = Ci.nsIPrintSettings.kOutputFormatPDF;
      settings.outputDestination = Ci.nsIPrintSettings.kOutputDestinationFile;
      settings.toFileName = args[0];
      settings.printSilent = true;
      settings.paperSizeUnit = Ci.nsIPrintSettings.kPaperSizeMillimeters;
      settings.paperWidth = 210;
      settings.paperHeight = 297;
      settings.usePageRuleSizeAsPaperSize = true;
      settings.printBGColors = true;
      settings.printBGImages = true;
      settings.shrinkToFit = false;
      settings.scaling = 1;
      settings.unwriteableMarginTop = settings.unwriteableMarginBottom = 0;
      settings.unwriteableMarginLeft = settings.unwriteableMarginRight = 0;
      settings.headerStrLeft = settings.headerStrCenter = settings.headerStrRight = settings.footerStrCenter = '';
      settings.footerStrLeft = args[1];
      settings.footerStrRight = '&PT';
      // How far the footer sits from the paper edges, in inches: in line with the page margins.
      settings.edgeLeft = settings.edgeRight = 18 / 25.4;
      settings.edgeBottom = 0.3;
      settings.title = args[2];
      const win = Services.wm.getMostRecentWindow('navigator:browser');
      await win.gBrowser.selectedBrowser.browsingContext.print(settings);`,
      out,
      `Linkumori ${version} · CLN 1.0`,
      title
    );
    console.log(
      `Wrote ${path.relative(process.cwd(), out)} (${images} screenshots, ${Math.round(fs.statSync(out).size / 1024)} KB)`
    );
  } finally {
    await firefox.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

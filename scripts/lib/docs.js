/*
 * Linkumori — scripts/lib/docs.js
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
 * Turns the repository's Markdown documents into HTML with the add-on's
 * own renderer (src/pages/linkumori-markdown.js). Shared by
 * scripts/docs-pdf.js and scripts/build-website.js.
 */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const REPO_URL = 'https://github.com/Linkumori/linkumori-cln/blob/main/';
export const version = () => JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')).version;

export const escapeHtml = text =>
  String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

let renderer;
function markdown() {
  if (!renderer) {
    const sandbox = {};
    vm.runInNewContext(fs.readFileSync(path.join(root, 'src/pages/linkumori-markdown.js'), 'utf8'), sandbox);
    renderer = sandbox.LinkumoriMarkdown;
  }
  return renderer;
}

const hasScheme = url => /^[a-z][a-z0-9+.-]*:/i.test(url);

/**
 * Renders one document without its first-level title.
 * @param {string} file       repository path, for example 'docs/filter-syntax.md'
 * @param {object} options
 *   prefix                   put before every id, so documents can share a page
 *   linkTo(target, fragment) address for a link to another repository file (a
 *                            repository path), or undefined to link to GitHub
 *   imageTo(target)          address for an image (a repository path)
 * @returns {{ title: string, body: string, headings: {level: number, id: string, html: string}[] }}
 */
export function renderDocument(file, { prefix, linkTo = () => undefined, imageTo = target => target }) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const title = (source.match(/^# (.*)$/m) || [, path.basename(file)])[1].trim();
  const here = path.posix.dirname(file);
  const resolve = relative => path.posix.normalize(path.posix.join(here, relative));
  let body = markdown().render(source.replace(/^# .*\r?\n/, ''));
  body = body.replace(/ id="([^"]+)"/g, (_, id) => ` id="${prefix}-${id}"`);
  body = body.replace(/ href="([^"]+)"/g, (whole, raw) => {
    const href = raw.replace(/&amp;/g, '&');
    if (href.startsWith('#')) return ` href="#${prefix}-${href.slice(1)}"`;
    if (hasScheme(href)) return whole;
    const [relative, fragment] = href.split('#');
    const target = resolve(relative);
    const inside = linkTo(target, fragment);
    return ` href="${escapeHtml(inside ?? REPO_URL + target + (fragment ? `#${fragment}` : ''))}"`;
  });
  body = body.replace(/ src="([^"]+)"/g, (whole, raw) =>
    hasScheme(raw) ? whole : ` src="${escapeHtml(imageTo(resolve(raw.replace(/&amp;/g, '&'))))}"`
  );
  body = body.replace(/ target="_blank"| rel="[^"]*"/g, '');
  const headings = [...body.matchAll(/<h([2-6]) id="([^"]+)">([\s\S]*?)<\/h\1>/g)].map(([, level, id, html]) => ({
    level: Number(level),
    id,
    html
  }));
  return { title, body, headings };
}

/** Wraps each screenshot with its heading and description, and a section heading with its first screenshot. */
export const groupScreenshots = body =>
  body.replace(
    /((?:<h2 [^>]*>[\s\S]*?<\/h2>\s*(?:<p>(?!<img)[\s\S]*?<\/p>\s*)*)?<h3 [^>]*>[\s\S]*?<\/h3>\s*(?:<p>(?!<img)[\s\S]*?<\/p>\s*)*<p><img [^>]*><\/p>)/g,
    '<div class="shot">$1</div>'
  );

/** Removes the list of sections the screenshots page starts with. */
export const dropLeadingContents = body =>
  body.replace(/^((?:(?!<h2)[\s\S])*?)<ul>(?:(?!<\/ul>)[\s\S])*?href="#[\s\S]*?<\/ul>\n?/, '$1');

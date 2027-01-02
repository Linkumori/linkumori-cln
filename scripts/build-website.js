#!/usr/bin/env node
/*
 * Linkumori — scripts/build-website.js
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
 * Builds a static website for Linkumori, in the style of the screenshots
 * and the PDF guide, from the documentation in this repository and the
 * page parts in tools/website/:
 *
 *   index.html                 front page, with a demo that runs the built-in rules
 *   interface.html             docs/ui-screenshots.md
 *   rules.html                 docs/how-rules-work.md, with the source explorer
 *   cln-1.0.html               docs/cln-syntax-summary.md
 *   filter-syntax.html         docs/filter-syntax.md, with the run-order calculator
 *   runtime-architecture.html  docs/runtime-architecture.md, with its diagrams drawn
 *   rules-editor.html          tools/rules-editor, on the site
 *   converter.html             the AdGuard → CLN converter
 *   privacy.html, cli-privacy.html, site-privacy.html, terms.html, 404.html
 *
 *   npm run website                       -> site/
 *   npm run website -- --out dir
 *   npm run website -- --images           redraw docs/website/og-image.png with Firefox
 *
 * The tools on the site run the add-on's own code (src/shared, the rule
 * pipeline, the rules editor). The pages load nothing from other servers;
 * only the converter fetches the lists you ask it to.
 */
import fs from 'node:fs';
import os from 'node:os';
import vm from 'node:vm';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  root,
  REPO_URL,
  version as readVersion,
  escapeHtml,
  renderDocument,
  groupScreenshots,
  dropLeadingContents
} from './lib/docs.js';
import { drawFlowchart } from './lib/diagrams.js';

const GITHUB = 'https://github.com/Linkumori/linkumori-cln';
const SITE_URL = 'https://linkumori.github.io/linkumori-cln/';
const PDF_URL = `${GITHUB}/raw/main/docs/linkumori-interface-and-cln.pdf`;
const PARTS = 'tools/website';
const OG_IMAGE = 'docs/website/og-image.png';
const MARKER = '.linkumori-website';
export const DISCLAIMER =
  'This website is made automatically from the documentation in the repository. ' +
  'The screenshots and descriptions may differ from the version you use and may be out of date. ' +
  'The documents in the repository and the add-on itself are the current reference.';

/** Pages made from a document. `nav` puts the page in the bar at the top. */
export const PAGES = [
  {
    page: 'interface.html',
    file: 'docs/ui-screenshots.md',
    prefix: 'ui',
    nav: 'Interface',
    lead: 'Every page of the add-on, in pictures.'
  },
  {
    page: 'rules.html',
    file: 'docs/how-rules-work.md',
    prefix: 'rules',
    nav: 'How rules work',
    lead: 'Where rules come from, how they merge, and what runs in the end.',
    scripts: ['sources.js']
  },
  {
    page: 'cln-1.0.html',
    file: 'docs/cln-syntax-summary.md',
    prefix: 'sum',
    nav: 'CLN 1.0',
    lead: 'The CLN 1.0 rule format on one page.'
  },
  {
    page: 'filter-syntax.html',
    file: 'docs/filter-syntax.md',
    prefix: 'ref',
    nav: 'Reference',
    lead: 'Every rule field, with examples, from the basics to processing order.',
    scripts: [
      'engine/linkumori_removeparam.js',
      'engine/linkumori_cln.js',
      'engine/linkumori_rule_ids.js',
      'engine/linkumori_rule_pipeline.js',
      'run-order.js'
    ]
  },
  {
    page: 'runtime-architecture.html',
    file: 'docs/runtime-architecture.md',
    prefix: 'rt',
    lead: 'How the add-on starts, loads rules, cleans requests and keeps its settings.'
  },
  {
    page: 'privacy.html',
    file: 'privacy.md',
    prefix: 'priv',
    lead: 'What the add-on does with your data.'
  },
  {
    page: 'cli-privacy.html',
    file: 'docs/legal/cli-privacy-policy.md',
    prefix: 'cli',
    lead: 'What the command-line tools in the repository read, write and send.'
  },
  {
    page: 'site-privacy.html',
    file: 'docs/legal/website-privacy-policy.md',
    prefix: 'site',
    lead: 'What this website does with your data.'
  },
  {
    page: 'terms.html',
    file: 'docs/legal/website-terms.md',
    prefix: 'terms',
    lead: 'The terms for using this website.'
  }
];

/** Pages made around a tool. */
export const TOOL_PAGES = [
  {
    page: 'rules-editor.html',
    title: 'Rules editor',
    nav: 'Tools',
    lead: 'Open, filter, check and edit CLN 1.0 rule files in JSON or YAML, in your browser.'
  },
  {
    page: 'converter.html',
    title: 'AdGuard filters to CLN 1.0',
    lead: 'Convert AdGuard and uBlock Origin $removeparam lists into a Linkumori rule file.'
  }
];

// Files of the add-on and the repository's tools that the site's tools run.
const ENGINE = {
  'engine/linkumori_removeparam.js': 'src/shared/linkumori_removeparam.js',
  'engine/linkumori_cln.js': 'src/shared/linkumori_cln.js',
  'engine/linkumori_rule_ids.js': 'src/shared/linkumori_rule_ids.js',
  'engine/linkumori_rule_pipeline.js': 'src/background/linkumori_rule_pipeline.js',
  'editor/linkumori_ui_icons.js': 'src/pages/linkumori_ui_icons.js',
  'editor/code-editor.js': 'tools/rules-editor/code-editor.js',
  'editor/rules-editor.js': 'tools/rules-editor/rules-editor.js',
  'yaml.js': 'tools/rules-editor/yaml.js'
};
const SITE_SCRIPTS = ['site.js', 'demo.js', 'run-order.js', 'sources.js', 'converter-core.js', 'converter.js'];
const DEMO_SCRIPTS = [
  'engine/linkumori_removeparam.js',
  'engine/linkumori_cln.js',
  'engine/linkumori_rule_ids.js',
  'engine/linkumori_rule_pipeline.js',
  'demo.js'
];

// The six main features, with the screenshot that shows each one.
const TOUR = [
  [
    'popup',
    'interface.html#ui-main-tab',
    'The popup',
    'Switch cleaning, the badge, logging and statistics on or off, pause, or whitelist the current site.'
  ],
  [
    'activity-log',
    'interface.html#ui-logs',
    'Activity log',
    'See every link that was changed and the trackers taken out of it. It stays on your device.'
  ],
  [
    'link-cleaner',
    'interface.html#ui-link-cleaner',
    'Link Cleaner',
    'Paste many links, one per line, and copy them back without the trackers.'
  ],
  [
    'features',
    'interface.html#ui-feature-settings',
    'Your protections',
    'Turn each one on or off. Stronger options stay off until you want them.'
  ],
  [
    'custom-rules-editor',
    'interface.html#ui-rule-editor',
    'Custom rules',
    'Write rules for any site in the built-in editor, which checks them as you type.'
  ],
  [
    'themes',
    'interface.html#ui-themes',
    'Themes',
    'Light, dark, or follow your system, plus up to 12 themes with your own colours.'
  ]
];

// README.md → Features → Cleaning, one card each.
const CLEANING = [
  ['Tracking parameters, gone.', 'Tracking parameters come off every request, before it leaves the browser.', true],
  ['Tracking domains, blocked.', 'Requests to domains a rule marks as tracking are stopped.', true],
  ['No tracking pings.', 'Link-tracking pings (`ping` and `beacon`, hyperlink auditing) are blocked.', true],
  ['A clean address bar stays clean.', 'URLs a page changes with the History API are cleaned too.', true],
  ['Cloaked trackers, exposed.', 'Trackers hiding behind a CNAME are uncloaked with Firefox’s local DNS API.', true],
  ['Your network, left alone.', 'Localhost and private network addresses are skipped.', true],
  ['Share links, not trackers.', '*Copy clean link* in the context menu.', true],
  ['No more middlemen.', 'Skip tracking redirects and go straight to the destination.', false],
  ['No ETag tracking.', 'ETag headers are replaced so they can’t identify you.', false],
  ['Honest search results.', 'Google and Yandex can’t rewrite search result links.', false],
  ['Keep referral parameters.', 'For when you want to support a site through its affiliate links.', false]
];

const ICON = {
  check:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  sun: '<svg class="sun" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></svg>',
  moon: '<svg class="moon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>'
};

const inline = text =>
  escapeHtml(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');

/** Adds ?v=<hash> to the site's own files, so a browser never pairs a new page with an old script. */
function fingerprinter(out) {
  const cache = new Map();
  return file => {
    if (!cache.has(file)) {
      const hash = crypto
        .createHash('sha256')
        .update(fs.readFileSync(path.join(out, file)))
        .digest('hex')
        .slice(0, 10);
      cache.set(file, `${file}?v=${hash}`);
    }
    return cache.get(file);
  };
}

function layout(
  site,
  { page, title, description, body, scripts = [], connect = "'self'", inlineStyles = false, base = '' }
) {
  const asset = file => base + site.versioned(file);
  const nav = [
    ['index.html#features', 'Features', 'features'],
    ...PAGES.filter(p => p.nav).map(p => [p.page, p.nav, p.page]),
    ...TOOL_PAGES.filter(p => p.nav).map(p => [p.page, p.nav, p.page])
  ]
    .map(
      ([href, label, key]) =>
        `<a href="${base}${href}"${key === page || (key === 'rules-editor.html' && page === 'converter.html') ? ' aria-current="page"' : ''}>${label}</a>`
    )
    .join('');
  const csp = [
    "default-src 'none'",
    "script-src 'self'",
    `style-src 'self'${inlineStyles ? " 'unsafe-inline'" : ''}`,
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src ${connect}`,
    base ? "base-uri 'self'" : "base-uri 'none'",
    "form-action 'none'"
  ].join('; ');
  const canonical = SITE_URL + (page === 'index.html' ? '' : page);
  const ogImage = site.ogImage
    ? `\n<meta property="og:image" content="${SITE_URL}${site.ogImage}">\n<meta name="twitter:card" content="summary_large_image">`
    : '';
  const footLinks = {
    Product: [
      ['index.html#features', 'Features'],
      ['interface.html', 'Interface'],
      ['index.html#install', 'Install'],
      ['privacy.html', 'Privacy policy'],
      [`${GITHUB}/releases`, 'Releases']
    ],
    Rules: [
      ['rules.html', 'How rules work'],
      ['cln-1.0.html', 'CLN 1.0 summary'],
      ['filter-syntax.html', 'Rules reference'],
      ['runtime-architecture.html', 'Runtime and development'],
      [PDF_URL, 'PDF guide']
    ],
    Tools: [
      ['index.html#try', 'Try it'],
      ['rules-editor.html', 'Rules editor'],
      ['converter.html', 'AdGuard converter'],
      ['filter-syntax.html#ref-run-order-calculator', 'Run-order calculator'],
      ['rules.html#rules-which-sources-load', 'Source explorer']
    ],
    Project: [
      [GITHUB, 'Source code'],
      [`${GITHUB}/issues`, 'Report a problem'],
      [`${REPO_URL}LICENSE`, 'Logical Short License'],
      ['site-privacy.html', 'Website privacy'],
      ['terms.html', 'Website terms'],
      ['cli-privacy.html', 'CLI privacy policy']
    ]
  };
  const foot = Object.entries(footLinks)
    .map(
      ([heading, links]) =>
        `<div><h2>${heading}</h2><ul>${links
          .map(([href, label]) => `<li><a href="${/^https?:/.test(href) ? href : base + href}">${label}</a></li>`)
          .join('')}</ul></div>`
    )
    .join('\n    ');
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="${csp}">${base ? `\n<base href="${base}">` : ''}
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#1f4e79">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Linkumori">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${canonical}">${ogImage}
<link rel="icon" href="${asset('assets/icon.svg')}" type="image/svg+xml">
<link rel="icon" href="${asset('assets/icon-32.png')}" type="image/png" sizes="32x32">
<link rel="apple-touch-icon" href="${asset('assets/apple-touch-icon.png')}">
<link rel="stylesheet" href="${asset('assets/site.css')}">
${inlineStyles ? `<link rel="stylesheet" href="${asset('assets/rules-editor.css')}">\n` : ''}<script src="${asset('assets/site.js')}"></script>
${scripts.map(file => `<script src="${asset(`assets/${file}`)}" defer></script>`).join('\n')}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="bar">
  <a class="brand" href="${base}index.html"><img src="${asset('assets/logo.svg')}" alt="" width="34" height="34"><span>Linkumori</span></a>
  <nav id="site-nav" aria-label="Site">${nav}<a href="${GITHUB}">GitHub</a></nav>
  <div class="bar-tools">
    <button class="icon-btn theme-btn" type="button" aria-pressed="false" aria-label="Dark theme">${ICON.sun}${ICON.moon}</button>
    <button class="icon-btn menu-btn" type="button" aria-expanded="false" aria-controls="site-nav" aria-label="Menu">${ICON.menu}</button>
  </div>
</header>
${body}
<footer class="foot">
  <div class="foot-inner">
    <div>
      <a class="brand" href="${base}index.html"><img src="${asset('assets/logo.svg')}" alt="" width="28" height="28"><span>Linkumori</span></a>
      <p>Your links, minus the trackers.</p>
    </div>
    ${foot}
  </div>
  <p class="disclaimer">${escapeHtml(DISCLAIMER)} Made for Linkumori ${escapeHtml(site.version)} on ${escapeHtml(site.built)}.</p>
</footer>
</body>
</html>
`;
}

/** Runs the demo's engine in Node, for the front page's before-and-after example. */
function demoEngine() {
  const context = vm.createContext({ URL });
  context.globalThis = context;
  for (const file of Object.keys(ENGINE).filter(f => f.startsWith('engine/')))
    vm.runInContext(fs.readFileSync(path.join(root, ENGINE[file]), 'utf8'), context, { filename: ENGINE[file] });
  vm.runInContext(fs.readFileSync(path.join(root, PARTS, 'demo.js'), 'utf8'), context, { filename: 'demo.js' });
  const rules = JSON.parse(fs.readFileSync(path.join(root, 'data/linkumori-rules.json'), 'utf8'));
  const compiled = context.LinkumoriDemo.compile(rules);
  return { providers: compiled.length, clean: (url, options) => context.LinkumoriDemo.clean(compiled, url, options) };
}

const SAMPLES = [
  [
    'News link',
    'https://news.example.com/story/42?utm_source=newsletter&utm_medium=email&utm_campaign=launch&fbclid=IwAR2xYz&id=42'
  ],
  ['Amazon', 'https://www.amazon.com/dp/B0EXAMPLE?pd_rd_w=abc&pf_rd_p=xyz&qid=1700000000&th=1'],
  ['YouTube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&si=AbCdEf123&feature=share&pp=ygU'],
  ['Google search', 'https://www.google.com/search?q=linkumori&ei=abc&ved=0ah&sxsrf=xyz&oq=linkumori']
];

/** The before-and-after line: the parts the demo engine removes are struck through. */
function difference(engine) {
  const before = SAMPLES[0][1];
  const result = engine.clean(before, { blockOn: true });
  const gone = new Set(result.removed);
  const [address, query] = before.split('?');
  const marked = query
    .split('&')
    .map((piece, i) => {
      const text = `${i ? '&amp;' : ''}${escapeHtml(piece)}`;
      return gone.has(piece.split('=')[0]) ? `<del>${text}</del>` : text;
    })
    .join('');
  return { before: `${escapeHtml(address)}?${marked}`, after: escapeHtml(result.url) };
}

function homePage(site) {
  const engine = demoEngine();
  const diff = difference(engine);
  const tour = TOUR.map(
    ([shot, href, title, text]) => `<a class="tour-card" href="${href}">
      <img src="screenshots/${shot}.webp" alt="${escapeHtml(title)}" width="1600" height="1000" loading="lazy">
      <span class="tour-text"><strong>${escapeHtml(title)}</strong>${escapeHtml(text)}</span></a>`
  ).join('\n');
  const features = CLEANING.map(
    ([title, text, on]) =>
      `<li><h3>${escapeHtml(title)}</h3><p>${inline(text)}</p><span class="pill${on ? ' on' : ''}">${on ? 'On' : 'Off, opt-in'}</span></li>`
  ).join('\n');
  const samples = SAMPLES.map(
    ([label, url]) => `<button type="button" class="link-btn" data-sample="${escapeHtml(url)}">${label}</button>`
  ).join('');
  return `<main id="main">
<section class="hero">
  <div class="hero-text">
    <p class="eyebrow">Clean URLs for Firefox</p>
    <h1>Your links, minus the trackers.</h1>
    <p class="lead">Linkumori removes tracking parameters from the links you open, before the page loads. Built for Manifest V3, with a whitelist, custom rules and multiple remote rule sources.</p>
    <div class="actions">
      <a class="button primary" href="#install">Install</a>
      <a class="button" href="#try">Try it here</a>
    </div>
    <p class="facts">Firefox 140 or later · No telemetry · Logical Short License</p>
  </div>
  <div class="hero-shot"><img src="screenshots/popup.webp" alt="The Linkumori popup in the Light and Dark themes" width="1600" height="1000"></div>
</section>

<section class="band">
  <div class="wrap">
    <h2 class="visually-hidden">At a glance</h2>
    <dl class="highlights">
      <div><dt>Zero</dt><dd>Telemetry, analytics or usage data. By design, not by setting.</dd></div>
      <div><dt>Firefox 140+</dt><dd>Built for Manifest V3, with the add-on’s own rule engine.</dd></div>
      <div><dt>CLN 1.0</dt><dd>One documented rule format, where rules run from top to bottom.</dd></div>
      <div><dt>${engine.providers} providers</dt><dd>In the built-in rules, from Linkumori-Rulesets.</dd></div>
    </dl>
  </div>
</section>

<section class="wrap reveal">
  <h2>See the difference</h2>
  <p class="sub">The same page, without the parts that only tell someone where you came from. This one was cleaned by the built-in rules when the site was made.</p>
  <div class="diff">
    <p><span class="tag">Before</span><code>${diff.before}</code></p>
    <p><span class="tag after">After</span><code>${diff.after}</code></p>
  </div>
</section>

<section class="wrap reveal" id="features">
  <p class="kicker">Cleaning</p>
  <h2>Quietly cleans everything you load.</h2>
  <p class="sub">What Linkumori does out of the box, and what waits until you ask for it. Plus a cleaning tool for many links at once, a per-tab badge, statistics and an activity log.</p>
  <ul class="features">${features}</ul>
</section>

<section class="wrap reveal" id="control">
  <p class="kicker">Control</p>
  <h2>Your rules. Your call.</h2>
  <p class="sub">When a site breaks, fix that one thing instead of switching everything off. Changes apply at once, without restarting the add-on.</p>
  <div class="tiles">
    <div class="tile">
      <p class="kicker">Whitelists and pause</p>
      <h3>Leave any site alone.</h3>
      <p>Exclude a domain everywhere, only from History API cleaning, or only in the current tab. Or pause cleaning for a while, or until the browser restarts.</p>
      <div class="mock" aria-hidden="true">
        <div class="mock-row"><span>bank.example</span><span class="pill on">Everywhere</span></div>
        <div class="mock-row"><span>video.example</span><span class="pill">History API only</span></div>
        <div class="mock-row"><span>shop.example</span><span class="pill">This tab</span></div>
      </div>
    </div>
    <div class="tile">
      <p class="kicker">Disable and restore</p>
      <h3>Switch any rule off. Switch it back on.</h3>
      <p>Turn off one rule or a whole provider without writing counter-rules. Switches are saved as <code>provider::id</code>, so they survive rule updates and merges.</p>
      <div class="mock" aria-hidden="true">
        <div class="mock-row"><code>shop::token-rewrite</code><span class="switch"></span></div>
        <div class="mock-row"><code>linkumori-amazon::field-qid</code><span class="switch on"></span></div>
        <div class="mock-row"><code>linkumori-global::field-utm-source</code><span class="switch on"></span></div>
      </div>
    </div>
    <div class="tile">
      <p class="kicker">Remote rules</p>
      <h3>Several rule sources. One health report.</h3>
      <p>Load rule files from servers you run, each checked against its SHA-256 hash file. A file can only strip, rewrite and except until you accept its redirect and block rules, and it can patch built-in rules by id.</p>
      <div class="mock" aria-hidden="true">
        <div class="mock-row"><span>rules.home.lan/cln.json</span><span class="pill on">Verified</span></div>
        <div class="mock-row"><span>redirect, block</span><span class="pill">Waiting for you</span></div>
      </div>
    </div>
    <div class="tile">
      <p class="kicker">Overload mode and custom rules</p>
      <h3>Merge sources. Then override.</h3>
      <p>Merge built-in and remote rules, patch the built-in rules from remote files, or both. Your custom rules, with a test lab and a run-order view, go on top. <a class="more" href="rules.html">How rules work</a></p>
      <div class="mock layers" aria-hidden="true"><span>Built-in rules <em>1</em></span><span>Remote, merged <em>2</em></span><span>Your custom rules <em>wins</em></span></div>
    </div>
  </div>
  <ul class="mini">
    <li><h3>Troubleshooter</h3><p>Record what Linkumori changed in a tab and narrow a broken page down to one rule.</p></li>
    <li><h3>Audit and regression</h3><p>Inspect the loaded rules and check them against a test suite.</p></li>
    <li><h3>Themes</h3><p>Light and dark, following your system, plus up to 12 themes of your own.</p></li>
  </ul>
</section>

<section class="wrap reveal">
  <h2>A tour</h2>
  <p class="sub">Six of the pages you will use most. <a href="interface.html">See all of them</a>.</p>
  <div class="tour">${tour}</div>
</section>

<section class="wrap reveal" id="try">
  <p class="kicker">Try it</p>
  <h2>See it work. Right here.</h2>
  <p class="sub">Paste a link to see what comes off. The page loads the ${engine.providers} built-in providers and runs them with the add-on’s own filter parser and run order. It treats the link as one you typed, so whitelists, CNAME uncloaking and the History API aren’t part of it.</p>
  <div class="tool demo" id="demo" data-rules="data/linkumori-rules.json">
    <noscript><p class="tool-msg">The demo needs JavaScript.</p></noscript>
    <label for="demo-input" class="visually-hidden">Link to clean</label>
    <textarea id="demo-input" class="demo-input" spellcheck="false" autocomplete="off">${escapeHtml(SAMPLES[0][1])}</textarea>
    <div class="demo-samples">${samples}</div>
    <div class="demo-out" id="demo-out" aria-live="polite">Loading the built-in rules…</div>
    <ul class="demo-removed" id="demo-removed" aria-label="Removed"></ul>
    <input type="checkbox" id="demo-referral" hidden>
    <div class="demo-foot"><p class="tool-msg" id="demo-status">Nothing you paste leaves this page.</p><button type="button" class="link-btn" id="demo-copy">Copy</button></div>
  </div>
</section>

<section class="band blue reveal" id="privacy">
  <div class="wrap">
    <p class="kicker">Privacy</p>
    <h2>No telemetry. No analytics. No usage data.</h2>
    <ul class="checks">
      <li>${ICON.check}All URL cleaning happens locally, inside the extension.</li>
      <li>${ICON.check}Remote rules are off by default. Turning them on asks you to confirm and to read the privacy policy and licence first.</li>
      <li>${ICON.check}Every remote rule file must come with a SHA-256 hash file. A file that doesn’t match is refused, and the last verified copy stays in use.</li>
      <li>${ICON.check}The log is off by default and stays on your device. Troubleshooter recordings end with the browser session.</li>
      <li>${ICON.check}This site has no cookies, analytics or requests to other servers. See the <a href="site-privacy.html">website privacy policy</a>.</li>
    </ul>
    <p class="warning"><strong>Remote rules are for people who run their own server.</strong> With them on, your browser contacts the address you set, and whoever runs that server can see your IP address and when you connected. If you don’t run your own server, leave them off.</p>
    <p><a class="button light" href="privacy.html">Read the privacy policy</a></p>
  </div>
</section>

<section class="wrap reveal" id="cln">
  <p class="kicker">The rule format</p>
  <h2>CLN 1.0. One rule format. Rules run top to bottom.</h2>
  <p class="sub">One format for built-in, remote and custom rules, written as JSON or YAML. It settles run order, repeated entries, toggle ids, escaping, redirect safety and what a remote file may do.</p>
  <div class="cln">
    <div>
      <h3>Seven stages, in order</h3>
      <ol class="stages">
        <li><code>exceptions</code><span>Skip the provider when one matches</span></li>
        <li><code>redirections</code><span>A regex capture or a fixed <code>$redirect=</code> target</span></li>
        <li><code>paramRedirects</code><span>A parameter’s value becomes the new URL</span></li>
        <li><code>block</code><span>Block the request outright</span></li>
        <li><code>rawRules</code><span>Regexes on the whole URL, always before field rules</span></li>
        <li><code>rules</code> · <code>referral</code><span>From top to bottom; referral rules last</span></li>
        <li><code>$removeparam</code><span>Filters last, guarded by <code>@@</code> exceptions</span></li>
      </ol>
      <ul class="cln-facts">
        <li><strong>Predictable.</strong> Rules run where you wrote them, and a repeated rule replaces the earlier one in its place.</li>
        <li><strong>Safe redirects.</strong> Only absolute <code>http</code> or <code>https</code> targets, and at most 10 cycles per request unless you lift the cap.</li>
        <li><strong>Capabilities.</strong> A remote file strips, rewrites and excepts on load; redirect and block wait for you.</li>
      </ul>
    </div>
    <div>
      <div class="codeblock"><div class="codeblock-bar"><span>JSON</span></div><pre><code class="language-json">${escapeHtml(`{
  "cln": "1.0",
  "providers": {
    "shop": {
      "domainPatterns": ["||shop.example^"],
      "rawRules": ["\\\\/ref=[^/?]*"],
      "rules": [
        "utm_source",
        "$removeparam=/^pk_/",
        {
          "id": "token-rewrite",
          "matchPattern": "token",
          "replacePattern": "clean-§1§"
        }
      ],
      "referral": ["tag"],
      "exceptions": ["||shop.example^/account"]
    }
  }
}`)}</code></pre></div>
      <div class="actions">
        <a class="button solid" href="cln-1.0.html">Read the summary</a>
        <a class="button outline" href="filter-syntax.html">Full reference</a>
      </div>
    </div>
  </div>
</section>

<section class="wrap reveal" id="rules">
  <h2>Guides and tools</h2>
  <p class="sub">Everything about rules, from a first custom rule to running your own rule server.</p>
  <div class="cards three">
    <a class="card link" href="rules.html"><h3>How rules work</h3><p>Where rules come from, how sources merge and patch, and what runs. With an explorer for every setting.</p></a>
    <a class="card link" href="filter-syntax.html"><h3>Rules reference</h3><p>Every rule field, processing order, YAML, shared sets, patches and validation, with a run-order calculator.</p></a>
    <a class="card link" href="cln-1.0.html"><h3>CLN 1.0 summary</h3><p>The whole format on one page: the written form, every field, preprocessors and redirect targets.</p></a>
    <a class="card link" href="rules-editor.html"><h3>Rules editor</h3><p>Open, filter, check and edit rule files in JSON or YAML, with the built-in rules a click away.</p></a>
    <a class="card link" href="converter.html"><h3>AdGuard converter</h3><p>Turn AdGuard and uBlock Origin <code>$removeparam</code> lists into a CLN 1.0 rule file.</p></a>
    <a class="card link" href="${PDF_URL}"><h3>PDF guide</h3><p>The screenshots and the rule documents in one file, for reading offline or printing.</p></a>
  </div>
</section>

<section class="band" id="install">
  <div class="wrap">
    <h2>Install</h2>
    <p class="sub">Linkumori needs Firefox 140 or later. It is not on Firefox Add-ons yet and there are no signed builds, so for now it runs from the source code.</p>
    <ol class="steps">
      <li>Download the code: <code>git clone ${GITHUB}.git</code></li>
      <li>Open <code>about:debugging#/runtime/this-firefox</code> in Firefox.</li>
      <li>Choose <strong>Load Temporary Add-on…</strong> and pick <code>manifest.json</code> from the downloaded folder.</li>
      <li>Read and accept the privacy policy on the page that opens. Cleaning starts after that.</li>
    </ol>
    <p class="note">Firefox removes a temporary add-on when it closes, so you need to load it again after a restart. The zip files under <a href="${GITHUB}/releases">Releases</a> are the packages sent to Mozilla; they are not signed either.</p>
  </div>
</section>
</main>`;
}

function contents(body) {
  return [...body.matchAll(/<h([23]) id="([^"]+)">([\s\S]*?)<\/h\1>/g)]
    .map(
      ([, level, id, html]) =>
        `<li class="l${level}"><a href="#${id}">${html.replace(/<a [^>]*>|<\/a>/g, '').replace(/<code>|<\/code>/g, '')}</a></li>`
    )
    .join('');
}

function pageHead(title, lead) {
  return `<section class="page-head">
  <div class="wrap">
    <h1>${escapeHtml(title)}</h1>
    <p class="lead">${escapeHtml(lead)}</p>
  </div>
</section>`;
}

function documentPage(entry, rendered) {
  return `<main id="main">
${pageHead(rendered.title, entry.lead)}
<div class="wrap doc-layout">
  <nav class="toc" aria-label="On this page">
    <details open><summary>On this page</summary><ul>${contents(rendered.body)}</ul></details>
  </nav>
  <article class="doc${entry.prefix === 'ui' ? ' gallery' : ''}">
${rendered.body}
  </article>
</div>
</main>`;
}

const unescapeHtml = text =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');

/** Swaps each Mermaid block for a drawing of it, keeping the source underneath. */
function drawDiagrams(body, prefix) {
  let count = 0;
  return body.replace(/<pre><code class="language-mermaid">([\s\S]*?)<\/code><\/pre>/g, (whole, code) => {
    const source = unescapeHtml(code);
    const id = `${prefix}-diagram-${++count}`;
    try {
      const svg = drawFlowchart(source, { id, title: `Diagram ${count}` });
      return `<figure class="figure">${svg}<details><summary>Diagram source (Mermaid)</summary><pre><code class="language-mermaid">${code}</code></pre></details></figure>`;
    } catch (error) {
      console.warn(`Diagram ${count} in ${prefix} is shown as source: ${error.message}`);
      return whole;
    }
  });
}

/** The worked example under Processing order, as the run-order calculator's sample. */
function runOrderSamples() {
  const source = fs.readFileSync(path.join(root, 'docs/filter-syntax.md'), 'utf8');
  const section = source.slice(source.indexOf('### Worked example\n', source.indexOf('## Processing order')));
  const [, json] = /```json\n([\s\S]*?)```/.exec(section);
  const url = 'https://shop.example/item/ref=abc;jsessionid=XYZ?utm_source=mail&token=abc123&fbclid=1&aff_id=7&tag=me';
  return [{ json: json.trim(), url }];
}

function insertTools(entry, body) {
  if (entry.page === 'filter-syntax.html') {
    const marker = '<h3 id="ref-custom-provider-replacement"';
    const at = body.indexOf(marker);
    if (at < 0)
      throw new Error('filter-syntax.md has no "Custom provider replacement" heading for the run-order calculator');
    const tool = fs
      .readFileSync(path.join(root, PARTS, 'run-order.html'), 'utf8')
      .replace(/^<!--[\s\S]*?-->\n/, '')
      .replace('{{samples}}', escapeHtml(JSON.stringify(runOrderSamples())));
    return body.slice(0, at) + tool + body.slice(at);
  }
  if (entry.page === 'rules.html') {
    const heading = body.indexOf('<h2 id="rules-which-sources-load"');
    const at = heading < 0 ? -1 : body.indexOf('</p>', heading);
    if (at < 0) throw new Error('how-rules-work.md has no "Which sources load" section for the explorer');
    const tool = fs.readFileSync(path.join(root, PARTS, 'sources.html'), 'utf8').replace(/^<!--[\s\S]*?-->\n/, '');
    return body.slice(0, at + 4) + '\n' + tool + body.slice(at + 4);
  }
  if (entry.page === 'runtime-architecture.html') return drawDiagrams(body, entry.prefix);
  return body;
}

function rulesEditorPage() {
  const html = fs.readFileSync(path.join(root, 'tools/rules-editor/index.html'), 'utf8');
  const start = html.indexOf('<div id="rfe-root"');
  const end = html.indexOf('</details>', start) + '</details>'.length;
  if (start < 0 || end < start)
    throw new Error('tools/rules-editor/index.html changed: the editor markup was not found');
  let editor = html
    .slice(start, end)
    .replace(
      /data-bundled='[^']*'/,
      `data-bundled='[{"label": "Load YAML source", "url": "data/linkumori-rules.yaml"}, {"label": "Load generated JSON", "url": "data/linkumori-rules.json"}]'`
    );
  // The first tip is about serving the repository; on the site the files are already here.
  editor = editor.replace(
    /<li><b>Load YAML source<\/b>[\s\S]*?<\/li>/,
    '<li><b>Load YAML source</b> and <b>Load generated JSON</b> read the built-in rules published with this site. <b>Open file…</b> reads a file from your computer; nothing is uploaded.</li>'
  );
  const intro = html.match(/<p class="intro">([\s\S]*?)<\/p>/)?.[1] || '';
  return `<main id="main">
${pageHead('Rules editor', TOOL_PAGES[0].lead)}
<div class="wrap doc-layout wide">
  <article class="doc">
    <p>${intro}</p>
    <p>It is the editor from <a href="${GITHUB}/tree/main/tools/rules-editor">tools/rules-editor</a> in the repository, with the same checks. To turn a source file into the form the add-on loads, use the CLI (<code>node linkumori.js yaml-to-json</code>), and run <code>lint-rules</code> before you publish a file. The <a href="converter.html">AdGuard converter</a> makes a rule file from a filter list.</p>
    ${editor}
  </article>
</div>
</main>`;
}

function converterPage() {
  const part = fs.readFileSync(path.join(root, PARTS, 'converter.html'), 'utf8').replace(/^<!--[\s\S]*?-->\n/, '');
  return `<main id="main">
${pageHead(TOOL_PAGES[1].title, TOOL_PAGES[1].lead)}
<div class="wrap doc-layout">
  <nav class="toc" aria-label="On this page">
    <details open><summary>On this page</summary><ul>${contents(part)}</ul></details>
  </nav>
  <article class="doc">
${part}
  </article>
</div>
</main>`;
}

function lostPage() {
  return `<main id="main" class="lost">
  <h1>This link went nowhere.</h1>
  <p>The page may have moved, or the address has a typo. Linkumori would have cleaned it, at least.</p>
  <p class="actions"><a class="button solid" href="index.html">Go to the front page</a> <a class="button outline" href="filter-syntax.html">Rules reference</a></p>
</main>`;
}

/** The editor's own stylesheet without its page and colour rules: the site supplies those. */
function editorStyles() {
  const css = fs.readFileSync(path.join(root, 'tools/rules-editor/rules-editor.css'), 'utf8');
  const at = css.indexOf('\n.btn {');
  if (at < 0) throw new Error('tools/rules-editor/rules-editor.css changed: ".btn {" not found');
  return `/* From tools/rules-editor/rules-editor.css, without its page and colour rules. */\n${css
    .slice(at + 1)
    .replace(/^\.btn \{[\s\S]*?\n\}\n/m, '')}`;
}

/** Builds the website into `out` and returns the files written, relative to `out`. */
export function buildWebsite(out, { date = new Date() } = {}) {
  out = path.resolve(out);
  if (fs.existsSync(out) && fs.readdirSync(out).length && !fs.existsSync(path.join(out, MARKER)))
    throw new Error(`${out} is not empty and was not made by this script; choose another folder with --out.`);
  fs.rmSync(out, { recursive: true, force: true });
  for (const dir of ['assets/engine', 'assets/editor', 'screenshots', 'data'])
    fs.mkdirSync(path.join(out, dir), { recursive: true });
  fs.writeFileSync(
    path.join(out, MARKER),
    'Made by scripts/build-website.js; the whole folder is replaced on every build.\n'
  );
  fs.writeFileSync(path.join(out, '.nojekyll'), '');

  const copy = (from, to) => fs.copyFileSync(path.join(root, from), path.join(out, to));
  copy('third-party/fonts/MFB-Oldstyle/MFBOldstyle-Regular.woff2', 'assets/mfb-oldstyle.woff2');
  copy('third-party/fonts/MFB-Oldstyle/COPYING', 'assets/mfb-oldstyle-COPYING.txt');
  copy('ui/img/linkumori_logo_dark.svg', 'assets/logo.svg');
  copy('ui/img/linkumori_icons.svg', 'assets/icon.svg');
  copy('ui/img/icon32.png', 'assets/icon-32.png');
  copy('ui/img/icon128.png', 'assets/apple-touch-icon.png');
  copy(`${PARTS}/site.css`, 'assets/site.css');
  for (const file of SITE_SCRIPTS) copy(`${PARTS}/${file}`, `assets/${file}`);
  for (const [to, from] of Object.entries(ENGINE)) copy(from, `assets/${to}`);
  fs.writeFileSync(path.join(out, 'assets/rules-editor.css'), editorStyles());
  copy('data/linkumori-rules.json', 'data/linkumori-rules.json');
  copy('data/linkumori-rules.yaml', 'data/linkumori-rules.yaml');
  for (const file of fs.readdirSync(path.join(root, 'docs/screenshots')).filter(f => f.endsWith('.webp')))
    copy(`docs/screenshots/${file}`, `screenshots/${file}`);
  const hasOgImage = fs.existsSync(path.join(root, OG_IMAGE));
  if (hasOgImage) copy(OG_IMAGE, 'assets/og-image.png');

  const site = {
    version: readVersion(),
    built: date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
    versioned: fingerprinter(out),
    ogImage: hasOgImage ? 'assets/og-image.png' : null
  };
  const pageByFile = new Map(PAGES.map(entry => [entry.file, entry]));
  const otherLinks = {
    'tools/rules-editor/README.md': 'rules-editor.html',
    'tools/website/converter.html': 'converter.html'
  };
  const write = (name, html) => fs.writeFileSync(path.join(out, name), html);

  write(
    'index.html',
    layout(site, {
      page: 'index.html',
      title: 'Linkumori — your links, minus the trackers',
      description: 'Linkumori removes tracking parameters from the links you open in Firefox.',
      body: homePage(site),
      scripts: DEMO_SCRIPTS
    })
  );
  for (const entry of PAGES) {
    const rendered = renderDocument(entry.file, {
      prefix: entry.prefix,
      linkTo: (target, fragment) => {
        const other = pageByFile.get(target);
        if (other) return `${other === entry ? '' : other.page}#${fragment ? `${other.prefix}-${fragment}` : 'main'}`;
        if (otherLinks[target]) return otherLinks[target] + (fragment ? `#${fragment}` : '');
      },
      imageTo: target =>
        target.startsWith('docs/screenshots/') ? `screenshots/${path.basename(target)}` : REPO_URL + target
    });
    if (entry.prefix === 'ui')
      rendered.body = groupScreenshots(dropLeadingContents(rendered.body)).replace(
        /<img /g,
        '<img loading="lazy" width="1600" height="1000" '
      );
    rendered.body = insertTools(entry, rendered.body);
    write(
      entry.page,
      layout(site, {
        page: entry.page,
        title: `${rendered.title} — Linkumori`,
        description: entry.lead,
        body: documentPage(entry, rendered),
        scripts: entry.scripts
      })
    );
  }
  write(
    'rules-editor.html',
    layout(site, {
      page: 'rules-editor.html',
      title: 'Rules editor — Linkumori',
      description: TOOL_PAGES[0].lead,
      body: rulesEditorPage(),
      // The editor draws its text layer with a <style> element of its own.
      inlineStyles: true,
      scripts: [
        'yaml.js',
        'editor/linkumori_ui_icons.js',
        'editor/code-editor.js',
        'engine/linkumori_removeparam.js',
        'engine/linkumori_cln.js',
        'engine/linkumori_rule_ids.js',
        'editor/rules-editor.js'
      ]
    })
  );
  write(
    'converter.html',
    layout(site, {
      page: 'converter.html',
      title: 'AdGuard filters to CLN 1.0 — Linkumori',
      description: TOOL_PAGES[1].lead,
      body: converterPage(),
      // The converter fetches the lists you give it the address of, from your browser.
      connect: "'self' https:",
      scripts: ['yaml.js', 'converter-core.js', 'converter.js']
    })
  );
  // GitHub Pages serves 404.html for any missing address, at any depth: its links start at the site.
  write(
    '404.html',
    layout(site, {
      page: '404.html',
      title: 'Page not found — Linkumori',
      description: 'This link went nowhere.',
      body: lostPage(),
      base: new URL(SITE_URL).pathname
    })
  );

  const pages = fs.readdirSync(out).filter(file => file.endsWith('.html') && file !== '404.html');
  const day = date.toISOString().slice(0, 10);
  write(
    'sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages
      .sort()
      .map(page => `  <url><loc>${SITE_URL}${page === 'index.html' ? '' : page}</loc><lastmod>${day}</lastmod></url>`)
      .join('\n')}\n</urlset>\n`
  );
  write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}sitemap.xml\n`);
  return listFiles(out);
}

function listFiles(dir, base = dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap(entry =>
      entry.isDirectory()
        ? listFiles(path.join(dir, entry.name), base)
        : [path.relative(base, path.join(dir, entry.name))]
    );
}

/**
 * Returns the problems found in a built site: links between pages that lead
 * nowhere, files pages use that are missing, anything a page would load from
 * another server, and pages without the expected Content Security Policy.
 */
export function checkWebsite(out) {
  const broken = [];
  const pages = fs.readdirSync(out).filter(file => file.endsWith('.html'));
  const ids = Object.fromEntries(
    pages.map(page => [
      page,
      new Set([...fs.readFileSync(path.join(out, page), 'utf8').matchAll(/ id="([^"]+)"/g)].map(m => m[1]))
    ])
  );
  for (const page of pages) {
    const html = fs.readFileSync(path.join(out, page), 'utf8');
    const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] || '';
    if (!/default-src 'none'/.test(csp) || !/script-src 'self';/.test(csp))
      broken.push(`${page}: missing or loose Content-Security-Policy`);
    const connect = /connect-src ([^;]+)/.exec(csp)?.[1];
    if (connect !== "'self'" && !(page === 'converter.html' && connect === "'self' https:"))
      broken.push(`${page}: connect-src is ${connect}`);
    if (/<script(?![^>]*\ssrc=)[^>]*>/.test(html)) broken.push(`${page}: has an inline script`);
    if (/\son[a-z]+="/i.test(html)) broken.push(`${page}: has an inline event handler`);
    const base = /<base href="([^"]+)">/.exec(html)?.[1];
    for (const [, attribute, raw] of html.matchAll(/ (href|src)="([^"]+)"/g)) {
      if (attribute === 'href' && raw === base) continue;
      const url = raw.replace(/&amp;/g, '&');
      if (/^(https?|mailto):/.test(url)) {
        if (attribute === 'src') broken.push(`${page}: ${url} would load from another server`);
        continue;
      }
      const local = base && url.startsWith(base) ? url.slice(base.length) : url;
      const [file, fragment] = local.split('#');
      const target = (file || page).split('?')[0];
      if (!fs.existsSync(path.join(out, target))) broken.push(`${page}: ${url} (missing file)`);
      else if (fragment && target.endsWith('.html') && !ids[target]?.has(fragment))
        broken.push(`${page}: ${url} (missing anchor)`);
    }
    for (const [, stylesheet] of html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g))
      if (/^https?:/.test(stylesheet)) broken.push(`${page}: ${stylesheet} would load from another server`);
  }
  for (const file of ['assets/site.css', 'assets/rules-editor.css'])
    for (const [, url] of fs.readFileSync(path.join(out, file), 'utf8').matchAll(/url\((?!["']?data:)["']?([^)"']+)/g))
      if (/^https?:/.test(url) || !fs.existsSync(path.join(out, path.dirname(file), url)))
        broken.push(`${file}: ${url}`);
  return broken;
}

/** Draws the picture shown when someone shares a link to the site, with Firefox. */
async function drawShareImage() {
  const { launchFirefox } = await import('./lib/firefox.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'linkumori-og-'));
  const file = p => pathToFileURL(path.join(root, p)).href;
  fs.writeFileSync(
    path.join(dir, 'card.html'),
    `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: 'MFB Oldstyle'; src: url(${file('third-party/fonts/MFB-Oldstyle/MFBOldstyle-Regular.woff2')}); }
html, body { margin: 0; width: 1200px; height: 630px; overflow: hidden; }
body { background: #1f4e79; color: #fff; font-family: 'MFB Oldstyle', Georgia, serif; display: grid; grid-template-columns: 560px 1fr; align-items: center; }
.text { padding: 0 0 0 72px; }
.brand { display: flex; align-items: center; gap: 16px; font-size: 40px; }
h1 { font-weight: 400; font-size: 64px; line-height: 1.1; margin: 34px 0 22px; }
p { font-size: 26px; color: #dce8f3; margin: 0; }
.shot { width: 600px; aspect-ratio: 945 / 770; overflow: hidden; }
.shot img { display: block; width: 169.3%; margin: -12.7% 0 0 -65.1%; }
</style><div class="text"><div class="brand"><img src="${file('ui/img/linkumori_logo_dark.svg')}" width="60" height="60" alt="">Linkumori</div>
<h1>Your links, minus the trackers.</h1><p>Clean URLs for Firefox. No telemetry.</p></div>
<div class="shot"><img src="${file('docs/screenshots/popup.webp')}" alt=""></div>`
  );
  const firefox = await launchFirefox({ size: [1200, 630], prefs: { 'security.fileuri.strict_origin_policy': false } });
  try {
    await firefox.navigate(pathToFileURL(path.join(dir, 'card.html')).href);
    await firefox.run('return document.fonts.ready.then(() => Promise.all([...document.images].map(i => i.decode())))');
    fs.mkdirSync(path.join(root, path.dirname(OG_IMAGE)), { recursive: true });
    fs.writeFileSync(path.join(root, OG_IMAGE), await firefox.screenshot());
  } finally {
    await firefox.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const at = argv.indexOf('--out');
  const out = path.resolve(at >= 0 ? argv[at + 1] : path.join(root, 'site'));
  try {
    if (argv.includes('--images')) {
      await drawShareImage();
      console.log(`Wrote ${OG_IMAGE}.`);
    }
    const files = buildWebsite(out);
    const broken = checkWebsite(out);
    if (broken.length) {
      console.error(broken.join('\n'));
      process.exitCode = 1;
    }
    console.log(
      `Wrote ${files.length} files to ${path.relative(process.cwd(), out) || '.'}; serve the folder to view it.`
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

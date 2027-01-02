/*
 * Linkumori — CLI, upload selection and locale regression checks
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
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..');

function temporaryDirectory(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'linkumori-tooling-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}
function cli(...args) {
  return spawnSync(process.execPath, [path.join(ROOT, 'linkumori.js'), ...args], { cwd: ROOT, encoding: 'utf8' });
}

function licenseBuildFixture(t, template) {
  const directory = temporaryDirectory(t);
  const script = path.join(directory, 'scripts/build-license.mjs');
  fs.mkdirSync(path.dirname(script));
  fs.copyFileSync(path.join(ROOT, 'scripts/build-license.js'), script);
  fs.mkdirSync(path.join(directory, 'licenses'));
  fs.writeFileSync(path.join(directory, 'Template.txt'), template);
  return {
    directory,
    build: () => spawnSync(process.execPath, [script], { cwd: directory, encoding: 'utf8' })
  };
}

test('license builder embeds licenses without altering their text', t => {
  const { directory, build } = licenseBuildFixture(t, 'License:\n{{LICENSE:ISC}}\nAgain:\n{{LICENSE:ISC}}');
  const license = 'Licence terms: $& $1 $$\nLiteral example: {{LICENSE:ISC}}\n';
  fs.writeFileSync(path.join(directory, 'licenses/ISC.txt'), license);
  const result = build();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    fs.readFileSync(path.join(directory, 'COPYRIGHT.txt'), 'utf8'),
    `License:\n${license}\nAgain:\n${license}`
  );
});

test('license builder preserves existing output when a licence file is missing', t => {
  const { directory, build } = licenseBuildFixture(t, '{{LICENSE:ISC}}');
  const output = path.join(directory, 'COPYRIGHT.txt');
  fs.writeFileSync(output, 'Previously generated license\n');
  const result = build();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /ENOENT.*ISC\.txt/);
  assert.equal(fs.readFileSync(output, 'utf8'), 'Previously generated license\n');
});

test('the rule sets of an older file lint with a warning and are written into the providers', t => {
  const directory = temporaryDirectory(t);
  const source = path.join(directory, 'source.json');
  const output = path.join(directory, 'expanded.json');
  const data = {
    cln: '1.0',
    ruleSets: { shared: [{ id: 'shared-rule', matchPattern: 'utm_source' }] },
    providers: { demo: { domainPatterns: ['||example.com^'], rules: [{ include: 'shared' }] } }
  };
  fs.writeFileSync(source, JSON.stringify(data));
  let result = cli('lint-rules', source);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /"ruleSets" is no longer used/);
  assert.equal(cli('lint-rules', source, '--remote').status, 1);
  result = cli('yaml-to-json', source, output);
  assert.equal(result.status, 0, result.stderr);
  const expanded = JSON.parse(fs.readFileSync(output, 'utf8'));
  assert.equal(expanded.ruleSets, undefined);
  assert.equal(expanded.providers.demo.rules[0].matchPattern, 'utm_source');
  data.providers.demo.rules.push({ id: 'other-rule', matchPattern: 'utm_source', replacePattern: 'changed' });
  fs.writeFileSync(source, JSON.stringify(data));
  result = cli('lint-rules', source);
  assert.equal(result.status, 1, 'conflicting definitions introduced by an include must fail lint');
  data.providers.demo.rules = [{ include: 'missing' }];
  fs.writeFileSync(source, JSON.stringify(data));
  result = cli('lint-rules', source);
  assert.equal(result.status, 1, 'an unknown rule set must fail lint');
  assert.match(result.stderr, /"include" is no longer used/);
  assert.equal(cli('yaml-to-json', source, output).status, 1, 'and is not written out without its rules');
});

test('fixed redirect lint accepts HTTP targets and rejects unsupported or relative targets', t => {
  const source = path.join(temporaryDirectory(t), 'redirect.json');
  for (const target of [
    'https://target.example/path?q=a%26b',
    'http://target.example/',
    encodeURIComponent('https://target.example/path')
  ]) {
    fs.writeFileSync(
      source,
      JSON.stringify({
        cln: '1.0',
        providers: { demo: { domainPatterns: ['||example.com^'], redirections: [`||example.com^$redirect=${target}`] } }
      })
    );
    const result = cli('lint-rules', source);
    assert.equal(result.status, 0, `${target}: ${result.stderr}`);
  }
  for (const target of ['javascript:alert(1)', 'ftp://target.example/', '//target.example/', '/path', '']) {
    fs.writeFileSync(
      source,
      JSON.stringify({
        cln: '1.0',
        providers: { demo: { domainPatterns: ['||example.com^'], redirections: [`||example.com^$redirect=${target}`] } }
      })
    );
    const result = cli('lint-rules', source);
    assert.equal(result.status, 1, `${target} must fail lint`);
    assert.match(result.stderr, /absolute HTTP or HTTPS/);
  }
});

test('lint checks rule preprocessors (types, 16-step limit) and defaultScheme', t => {
  const source = path.join(temporaryDirectory(t), 'preprocessors.json');
  const lint = (entry, list = 'redirections') => {
    fs.writeFileSync(
      source,
      JSON.stringify({ cln: '1.0', providers: { demo: { domainPatterns: ['||example.com^'], [list]: [entry] } } })
    );
    return cli('lint-rules', source);
  };
  const step = type => ({ type });
  const redirect = '^https?:\\/\\/example\\.com\\/r\\/([^/?#]+)';
  for (const type of ['base64UrlDecode', 'formDecode']) {
    const result = lint({ matchPattern: redirect, preprocessors: [step(type)], defaultScheme: 'https' });
    assert.equal(result.status, 0, `${type}: ${result.stderr}`);
  }
  let result = lint({ matchPattern: redirect, preprocessors: Array(16).fill(step('urlDecode')) });
  assert.equal(result.status, 0, result.stderr);
  result = lint({ matchPattern: redirect, preprocessors: Array(17).fill(step('urlDecode')) });
  assert.equal(result.status, 1, 'seventeen preprocessors must fail lint');
  assert.match(result.stderr, /at most 16 steps/);
  result = lint({ matchPattern: redirect, preprocessors: [step('rot13')] });
  assert.equal(result.status, 1, 'an unknown preprocessor type must fail lint');
  result = lint({ matchPattern: redirect, defaultScheme: 'ftp' });
  assert.equal(result.status, 1, 'defaultScheme other than https or http must fail lint');
  result = lint({ matchPattern: 'utm_source', defaultScheme: 'https' }, 'rules');
  assert.equal(result.status, 1, 'defaultScheme outside the redirect lists must fail lint');
  result = lint({ matchPattern: 'u', defaultScheme: 'http' }, 'paramRedirects');
  assert.equal(result.status, 0, result.stderr);
  fs.writeFileSync(
    source,
    JSON.stringify({
      cln: '1.0',
      defaults: { preprocessors: Array(17).fill(step('urlDecode')) },
      providers: { demo: { domainPatterns: ['||example.com^'], rules: ['utm_source'] } }
    })
  );
  result = cli('lint-rules', source);
  assert.equal(result.status, 1, 'seventeen preprocessors from an old "defaults" block must fail lint');
});

test('lint reports provider fields the engine reads but never applies', t => {
  const source = path.join(temporaryDirectory(t), 'provider-problems.json');
  const lint = provider => {
    fs.writeFileSync(source, JSON.stringify({ cln: '1.0', providers: { demo: provider } }));
    return cli('lint-rules', source);
  };
  const base = { domainPatterns: ['||example.com^'], rules: ['utm_source'] };
  let result = lint(base);
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stderr, /warning/);
  for (const [provider, message] of [
    [{ ...base, block: 'yes' }, /demo\.block must be true or false/],
    [{ ...base, resourceTypes: ['all'] }, /leave it out for every type/],
    [{ ...base, methods: [''] }, /methods\[0\] must be non-empty text/],
    [{ ...base, rules: [''] }, /rules\[0\] needs non-empty text/],
    [{ ...base, rules: ['utm_('] }, /not a valid parameter name expression/],
    [{ ...base, rules: ['$removeparam=/utm_(/'] }, /invalid \$removeparam value/],
    [{ ...base, exceptions: ['/ab(/i'] }, /not a valid URL regular expression/],
    [{ domainPatterns: ['/ab(/'], rules: ['x'] }, /domainPatterns\[0\] is not a valid \/regex\//]
  ]) {
    result = lint(provider);
    assert.equal(result.status, 1, `${JSON.stringify(provider)} must fail lint`);
    assert.match(result.stderr, message);
  }
  for (const [provider, message] of [
    [{ ...base, methods: ['FETCH'] }, /"FETCH" is not an HTTP method/],
    [{ ...base, resourceTypes: ['mainframe'] }, /"mainframe" is not a request type/],
    [{ ...base, rules: [{ matchPattern: 'x', resourceTypes: ['mainframe'] }] }, /rules\[0\]\.resourceTypes\[0\]/],
    [{ ...base, hostHints: ['||example.com^'] }, /hostHints only works with regexPattern/],
    [{ regexPattern: '^https://a\\.example/', hostHints: ['a.example'], rules: ['x'] }, /names no host/],
    [{ domainPatterns: ['||example.com^'] }, /changes nothing/],
    [{ ...base, block: true }, /so its rules never run/],
    [{ ...base, redirectTab: true }, /redirectTab does nothing/]
  ]) {
    result = lint(provider);
    assert.equal(result.status, 0, `${JSON.stringify(provider)}: ${result.stderr}`);
    assert.match(result.stderr, message);
  }
  for (const provider of [
    { ...base, methods: ['get'], resourceTypes: ['main_frame', 'document', 'xmlhttprequest'] },
    { domainPatterns: ['||example.com^'], active: false }
  ]) {
    result = lint(provider);
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stderr, /warning/);
  }
});

test('lint-rules accepts only the written form, and --remote only a written-out file', t => {
  const directory = temporaryDirectory(t);
  const source = path.join(directory, 'form.json');
  const provider = { domainPatterns: ['||example.com^'], rules: ['utm_source'] };
  const lint = (data, ...flags) => {
    fs.writeFileSync(source, JSON.stringify(data));
    return cli('lint-rules', source, ...flags);
  };
  const file = (extra = {}, overrides = {}) => ({
    cln: '1.0',
    providers: { demo: { ...provider, ...overrides } },
    ...extra
  });
  let result = lint(file());
  assert.equal(result.status, 0, result.stderr);
  for (const [label, data, message] of [
    ['a file without "cln"', { providers: { demo: provider } }, 'needs "cln"'],
    ['a single domain pattern', file({}, { domainPatterns: '||example.com^' }), 'must be a list'],
    [
      'a single host hint',
      file({}, { domainPatterns: undefined, regexPattern: '^https', hostHints: '||a.example^' }),
      'must be a list'
    ],
    ['an unknown provider field', file({}, { unknownField: [] }), 'unknown provider field "unknownField"'],
    ['"resourceTypes": "all"', file({}, { rules: [{ matchPattern: 'a', resourceTypes: 'all' }] }), 'resourceTypes'],
    ['["all"] as request types', file({}, { rules: [{ matchPattern: 'a', resourceTypes: ['all'] }] }), 'resourceTypes'],
    [
      '"inputs": "all"',
      file(
        {},
        {
          redirections: [
            {
              matchPattern: '^https?:\\/\\/t\\.example\\/\\?u=(.+)',
              preprocessors: [{ type: 'urlDecode', inputs: 'all' }]
            }
          ]
        }
      ),
      'inputs'
    ],
    ['"all" as the request types of a file', file({ resourceTypes: 'all' }), 'must be a list of request types'],
    ['an unknown request type for a file', file({ resourceTypes: ['mainframe'] }), 'not a request type']
  ]) {
    result = lint(data);
    assert.equal(result.status, 1, `${label} must fail lint`);
    assert.match(result.stderr, new RegExp(message.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), label);
  }
  result = lint(file({}, { resourceTypes: ['main_frame'] }));
  assert.equal(result.status, 0, result.stderr);

  const authoring = file(
    { resourceTypes: ['main_frame'] },
    { rules: [{ matchPattern: 'utm_source', resourceTypes: ['script'] }, 'fbclid'] }
  );
  result = lint(authoring);
  assert.equal(result.status, 0, result.stderr);
  result = lint(authoring, '--remote');
  assert.equal(result.status, 1, 'a remote file with resourceTypes must fail lint --remote');
  assert.match(result.stderr, /cannot have "resourceTypes"/);
  const output = path.join(directory, 'written.json');
  result = cli('yaml-to-json', source, output);
  assert.equal(result.status, 0, result.stderr);
  result = cli('lint-rules', output, '--remote');
  assert.equal(result.status, 0, result.stderr);
  const written = JSON.parse(fs.readFileSync(output, 'utf8'));
  assert.equal(written.resourceTypes, undefined);
  assert.deepEqual(
    written.providers.demo.rules,
    [
      { matchPattern: 'utm_source', resourceTypes: ['script'] },
      { matchPattern: 'fbclid', resourceTypes: ['main_frame'] }
    ],
    "a rule's own request types win"
  );
  const old = file({ defaults: { resourceTypes: ['main_frame'] } });
  result = lint(old);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /"defaults" is no longer used/);
  assert.equal(lint(old, '--remote').status, 1);
});

test('short filters are written out in full and only allowed in source files', t => {
  const directory = temporaryDirectory(t);
  const source = path.join(directory, 'source.json');
  const output = path.join(directory, 'written.json');
  const data = (shortFilters, rules, more = {}) =>
    fs.writeFileSync(
      source,
      JSON.stringify({
        cln: '1.0',
        shortFilters,
        providers: { demo: { domainPatterns: ['||a.example^'], rules } },
        ...more
      })
    );
  const full = ['@@||a.example/x$removeparam=qid', '||a.example/y$removeparam=page'];
  const entries = [
    'qid',
    'share_id,~match-case',
    'cid,domain=b.example',
    'a\\,match-case',
    '/^pf=/',
    { matchPattern: 'tag', id: 't' },
    'sid',
    ...full
  ];
  const writtenOut = mode => {
    data(mode, entries);
    const result = cli('yaml-to-json', source, output);
    assert.equal(result.status, 0, result.stderr);
    const written = JSON.parse(fs.readFileSync(output, 'utf8'));
    assert.equal('shortFilters' in written, false);
    assert.equal(cli('lint-rules', output, '--remote').status, 0);
    return written.providers.demo.rules.map(rule => rule.matchPattern || rule);
  };
  const names = ['qid', 'share_id', 'cid,domain=b.example', 'a\\,match-case', '/^pf=/', 'tag', 'sid'];
  assert.deepEqual(writtenOut(true), [...names.map(name => `$removeparam=${name}`), ...full]);
  assert.deepEqual(writtenOut('match-case'), [
    ...names.map(name => `$removeparam=${name}${['share_id', '/^pf=/'].includes(name) ? '' : ',match-case'}`),
    ...full
  ]);

  for (const [mode, rules, message, ...options] of [
    ['yes', ['qid'], '"shortFilters" must be'],
    [true, ['qid,nonsense'], 'not a valid $removeparam filter'],
    [true, ['qid'], 'cannot have "shortFilters"', '--remote']
  ]) {
    data(mode, rules);
    const result = cli('lint-rules', source, ...options);
    assert.equal(result.status, 1, message);
    assert.ok(result.stderr.includes(message), result.stderr);
  }
});

test('a file with "order" lints with a warning and is written out in that order', t => {
  const directory = temporaryDirectory(t);
  const [source, output] = ['source.json', 'written.json'].map(name => path.join(directory, name));
  const rules = [{ include: 's' }, 'a', { matchPattern: 'b', order: 2 }, { matchPattern: 'c', order: 1 }];
  const ruleSets = { s: ['y', { matchPattern: 'x', order: 1 }] };
  const providers = { demo: { domainPatterns: ['||a.example^'], rules } };
  fs.writeFileSync(source, JSON.stringify({ cln: '1.0', ruleSets, providers }));
  const linted = cli('lint-rules', source);
  assert.equal(linted.status, 0, linted.stderr);
  assert.match(linted.stderr, /"order" is no longer used/);
  assert.equal(cli('yaml-to-json', source, output).status, 0);
  const written = JSON.parse(fs.readFileSync(output, 'utf8')).providers.demo.rules;
  assert.deepEqual(
    written.map(rule => rule.matchPattern || rule),
    ['x', 'c', 'b', 'y', 'a']
  );
  assert.equal(
    written.some(rule => 'order' in Object(rule)),
    false
  );
});

test('the built-in rules are the written-out form of their source', t => {
  const output = path.join(temporaryDirectory(t), 'written.json');
  assert.equal(cli('yaml-to-json', path.join(ROOT, 'data/linkumori-rules.yaml'), output).status, 0);
  assert.ok(fs.readFileSync(output).equals(fs.readFileSync(path.join(ROOT, 'data/linkumori-rules.json'))));
});

test('lint-rules accepts a remote list that only holds patches, as the extension does', t => {
  const directory = temporaryDirectory(t);
  const source = path.join(directory, 'patches.json');
  const patch = { target: 'shop::token-rewrite', section: 'rules', replace: 'token' };
  fs.writeFileSync(source, JSON.stringify({ cln: '1.0', patches: [patch] }));
  let result = cli('lint-rules', source, '--remote');
  assert.equal(result.status, 0, result.stderr);
  fs.writeFileSync(source, JSON.stringify({ cln: '1.0' }));
  result = cli('lint-rules', source);
  assert.equal(result.status, 1, 'a file with neither providers nor patches must fail lint');
  assert.match(result.stderr + result.stdout, /"providers" must be an object/);
});

test('the PDF guide has every part and screenshot, and none of its links lead nowhere', async () => {
  const { buildBook, checkBook, PARTS, PDF_FILE, DISCLAIMER } = await import('../scripts/docs-pdf.js');
  const { html } = buildBook({ date: new Date(2026, 0, 1) });
  assert.deepEqual(checkBook(html), { brokenLinks: [], missingImages: [] });
  for (const part of PARTS) assert.match(html, new RegExp(`<section class="part" id="part-${part.id}">`));
  const pictures = fs
    .readFileSync(path.join(ROOT, 'docs/ui-screenshots.md'), 'utf8')
    .match(/screenshots\/[\w-]+\.webp/g);
  for (const picture of pictures) assert.ok(html.includes(`docs/${picture}`), `${picture} is missing from the PDF`);
  assert.doesNotMatch(html, /href="[^"#:]+\.md/, 'a link to another document was left as a file name');
  assert.ok(html.includes(DISCLAIMER), 'the PDF says it may differ and be out of date');
  const ignored = fs.readFileSync(path.join(ROOT, '.build-ignore'), 'utf8').split(/\r?\n/);
  assert.ok(ignored.includes('docs/**') && ignored.includes(PDF_FILE), 'the PDF guide is left out of the package');
});

test('the rules guide and settings load what the run-order calculator needs, in order', () => {
  for (const entry of ['ui/html/entries/rules-guide.js', 'ui/html/entries/settings.js']) {
    const source = fs.readFileSync(path.join(ROOT, entry), 'utf8');
    const at = file => source.indexOf(`/${file}'`);
    for (const file of [
      'linkumori_page_utils.js',
      'linkumori_background_client.js',
      'linkumori_cln.js',
      'linkumori_rule_defaults.js'
    ])
      assert.ok(
        at(file) >= 0 && at(file) < at('linkumori_run_order_calculator.js'),
        `${entry} loads ${file} before the calculator`
      );
    assert.ok(
      at('linkumori_cln.js') < at('linkumori_rule_defaults.js'),
      `${entry}: the rule values need the CLN format first`
    );
  }
  for (const page of ['ui/html/rules-guide.html', 'ui/html/settings.html'])
    assert.match(
      fs.readFileSync(path.join(ROOT, page), 'utf8'),
      /href="\.\.\/css\/linkumori-run-order\.css"/,
      `${page} links the calculator styles`
    );
});

test('the website has every page, loads nothing from other servers, and none of its links lead nowhere', async () => {
  const { buildWebsite, checkWebsite, PAGES, TOOL_PAGES, DISCLAIMER } = await import('../scripts/build-website.js');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'linkumori-site-'));
  try {
    const files = buildWebsite(out, { date: new Date(2026, 0, 1) });
    assert.deepEqual(checkWebsite(out), []);
    for (const page of [
      'index.html',
      '404.html',
      ...PAGES.map(entry => entry.page),
      ...TOOL_PAGES.map(entry => entry.page)
    ]) {
      assert.ok(files.includes(page), `${page} is missing`);
      const html = fs.readFileSync(path.join(out, page), 'utf8');
      assert.ok(html.includes(DISCLAIMER), `${page} says it may differ and be out of date`);
      for (const [, src] of html.matchAll(/<script src="(?:\/linkumori-cln\/)?([^"?]+)\?v=[0-9a-f]{10}"/g))
        assert.ok(files.includes(src), `${page}: ${src} is published`);
    }
    for (const file of ['sitemap.xml', '.nojekyll', 'data/linkumori-rules.json', 'data/linkumori-rules.yaml'])
      assert.ok(files.includes(file), `${file} is missing`);
    assert.ok(files.includes('assets/mfb-oldstyle-COPYING.txt'), 'the font licence goes with the font');
    const home = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
    const providers = Object.keys(
      JSON.parse(fs.readFileSync(path.join(ROOT, 'data/linkumori-rules.json'), 'utf8')).providers
    ).length;
    assert.ok(home.includes(`${providers} providers`), 'the front page counts the built-in providers');
    assert.match(home, /<del>utm_source=newsletter<\/del>/, 'the before-and-after line is worked out by the demo');
    const rules = fs.readFileSync(path.join(out, 'rules.html'), 'utf8');
    assert.ok(
      rules.indexOf('id="sources-explorer"') > rules.indexOf('id="rules-which-sources-load"'),
      'the explorer is in its section'
    );
    const reference = fs.readFileSync(path.join(out, 'filter-syntax.html'), 'utf8');
    const samples = JSON.parse(
      reference
        .match(/data-samples="([^"]+)"/)[1]
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, '&')
    );
    assert.equal(samples.length, 1, 'the run-order calculator has the worked example');
    for (const sample of samples)
      assert.ok(Object.keys(JSON.parse(sample.json).providers).length, 'a sample is a rule file');
    const runtime = fs.readFileSync(path.join(out, 'runtime-architecture.html'), 'utf8');
    assert.equal((runtime.match(/<figure class="figure"><svg/g) || []).length, 2, 'both runtime diagrams are drawn');
    assert.throws(
      () => buildWebsite(path.join(ROOT, 'docs')),
      /not made by this script/,
      'a folder it did not make is left alone'
    );
    const ignored = fs.readFileSync(path.join(ROOT, '.build-ignore'), 'utf8').split(/\r?\n/);
    assert.ok(ignored.includes('site/**'), 'the website is left out of the package');
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('the website diagrams draw every box and arrow of the Mermaid source, and refuse syntax they do not know', async () => {
  const { drawFlowchart, parseFlowchart } = await import('../scripts/lib/diagrams.js');
  const doc = fs.readFileSync(path.join(ROOT, 'docs/runtime-architecture.md'), 'utf8');
  const blocks = [...doc.matchAll(/```mermaid\n([\s\S]*?)```/g)].map(match => match[1]);
  assert.ok(blocks.length >= 2);
  for (const source of blocks) {
    const graph = parseFlowchart(source);
    const svg = drawFlowchart(source, { id: 'd', title: 'Diagram' });
    for (const node of graph.nodes.values ? graph.nodes.values() : Object.values(graph.nodes))
      for (const word of String(node.label).split(/\s+/).filter(Boolean))
        assert.ok(svg.includes(word.replace(/&/g, '&amp;').replace(/</g, '&lt;')), `"${node.label}" is drawn`);
    assert.equal((svg.match(/class="dg-link/g) || []).length, graph.edges.length, 'every arrow is drawn');
  }
  assert.throws(() => drawFlowchart('sequenceDiagram\n  A->>B: hi', { id: 'x', title: 'x' }));
});

test('the website source explorer follows the order buildRules() picks sources in', () => {
  const context = {};
  context.globalThis = context;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'tools/website/sources.js'), 'utf8'), context);
  const base = {
    builtIn: 'on',
    builtInFile: 'readable',
    remote: 'off',
    files: 'verified',
    cache: 'yes',
    kind: 'providers',
    overload: 'off',
    strip: 'off',
    custom: 'no'
  };
  const steps = changes =>
    context.LinkumoriSources.path({ ...base, ...changes })
      .steps.map(step => step.text)
      .join(' ');
  assert.match(steps({}), /built-in rules load/);
  assert.match(steps({ builtInFile: 'broken' }), /fallback list/);
  assert.match(steps({ builtIn: 'off' }), /No rules run until you add custom rules/);
  assert.match(steps({ remote: 'on' }), /replace the built-in rules/);
  assert.match(steps({ remote: 'on', files: 'none', cache: 'no' }), /built-in rules are used/);
  // Patch-only remote files go first in buildRules(), whatever the overload mode.
  assert.match(
    steps({ remote: 'on', kind: 'patches', overload: 'merge-only' }),
    /only patches: they apply to the built-in rules/
  );
  const code = fs.readFileSync(path.join(ROOT, 'src/background/linkumori_rule_sources.js'), 'utf8');
  let at = code.indexOf('async function buildRules()');
  for (const text of [
    'if (everyRemoteIsPatchOnly)',
    '!root.liveSettings.overloadModeEnabled',
    "=== 'patch-only'",
    "=== 'merge-only'",
    'legacyCacheRules(',
    'fallbackRules()'
  ]) {
    const next = code.indexOf(text, at);
    assert.ok(next > at, `buildRules() still checks "${text}" after the steps before it`);
    at = next;
  }
});

test('the website converter writes rule files the CLI accepts', async () => {
  const context = { URL };
  context.globalThis = context;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'tools/website/converter-core.js'), 'utf8'), context);
  const converter = context.CLNConverter;
  assert.ok(converter, 'converter-core.js exposes CLNConverter');
  const source = fs.readFileSync(path.join(ROOT, 'tools/website/converter-core.js'), 'utf8');
  for (const old of ['fieldRedirections', 'referralMarketing', 'completeProvider', 'forceRedirection'])
    assert.doesNotMatch(source, new RegExp(old), `the converter uses current CLN names, not ${old}`);
  const list = [
    '! Title: Test list',
    '$removeparam=fbclid',
    '||example.com^$removeparam=utm_source',
    '$removeparam=/^pk_/,domain=shop.example|news.example',
    '@@||bank.example^$removeparam',
    'example.org##.ad'
  ].join('\n');
  const result = await converter.convert(list, { now: new Date(2026, 0, 1) });
  assert.ok(result.stats.providers >= 3, 'site filters get providers of their own');
  assert.ok(result.report.length >= 1, 'the cosmetic rule is reported as skipped');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'linkumori-cv-')), 'rules.json');
  try {
    fs.writeFileSync(file, result.json);
    const lint = spawnSync(process.execPath, ['linkumori.js', 'lint-rules', file], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(lint.status, 0, lint.stdout + lint.stderr);
  } finally {
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
  }
});

test('the screenshot tool, docs/screenshots/ and docs/ui-screenshots.md name the same pictures', async () => {
  const { SHOTS } = await import('../scripts/screenshots.js');
  const names = SHOTS.map(shot => shot.name).sort();
  assert.equal(new Set(names).size, names.length, 'a screenshot name is used twice');
  const files = fs
    .readdirSync(path.join(ROOT, 'docs/screenshots'))
    .filter(file => file.endsWith('.webp'))
    .map(file => file.slice(0, -5))
    .sort();
  const shown = [
    ...new Set(
      fs.readFileSync(path.join(ROOT, 'docs/ui-screenshots.md'), 'utf8').match(/(?<=screenshots\/)[\w-]+(?=\.webp)/g)
    )
  ].sort();
  assert.deepEqual(files, names);
  assert.deepEqual(shown, names);
  assert.deepEqual(
    SHOTS.filter(shot => shot.store).map(shot => shot.store),
    ['1-popup', '2-activity-log', '3-link-cleaner', '4-features', '5-custom-rules', '6-themes']
  );
});

const NOT_IN_NOTICE = [
  'CODE_OF_CONDUCT.md',
  'COPYRIGHT.txt',
  'LICENSE',
  'NOTICE.html',
  'NOTICE.txt',
  'licenses/ISC.txt',
  'licenses/LICENSE.html',
  'third-party/MPL-2.0.txt',
  'third-party/fonts/MFB-Oldstyle/COPYING',
  'third-party/fonts/MFB-Oldstyle/MFBOldstyle-Regular.woff2',
  'third-party/public_suffix_list.dat',
  'tools/rules-editor/yaml-src/LICENSE-yaml',
  'tools/rules-editor/yaml.js'
];

test('NOTICE.txt lists every own tracked file exactly once, and only files that exist', t => {
  const tracked = spawnSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' });
  if (tracked.status !== 0) return t.skip('git is not available');
  const files = tracked.stdout
    .trim()
    .split('\n')
    .filter(file => !NOT_IN_NOTICE.includes(file));
  const lines = fs.readFileSync(path.join(ROOT, 'NOTICE.txt'), 'utf8').split('\n');
  const listed = [];
  let section = 0;
  for (const line of lines) {
    const heading = line.match(/^(\d)\. [A-Z]/);
    if (heading) section = Number(heading[1]);
    const entry = line.match(/^ {2}(\S+)$/);
    const locale = line.match(/^ {2}([a-z]{2,3}(?:_[A-Za-z0-9]+)?) {2,}\S/);
    if (section === 2 && locale) listed.push(`_locales/${locale[1]}/messages.json`);
    else if (section >= 1 && entry) listed.push(entry[1]);
  }
  const duplicates = listed.filter((file, i) => listed.indexOf(file) !== i);
  assert.deepEqual(duplicates, [], 'files listed more than once in NOTICE.txt');
  assert.deepEqual(
    listed.filter(file => !files.includes(file)),
    [],
    'files listed in NOTICE.txt that are not in the repository'
  );
  assert.deepEqual(
    files.filter(file => !listed.includes(file)),
    [],
    'files missing from NOTICE.txt (add them, or to NOT_IN_NOTICE if not own material)'
  );
});

test('upload selects only a ZIP for the current manifest version before attempting submission', t => {
  const directory = temporaryDirectory(t);
  fs.mkdirSync(path.join(directory, 'web-ext-artifacts'));
  fs.writeFileSync(
    path.join(directory, 'manifest.json'),
    JSON.stringify({
      version: '1.2.3',
      browser_specific_settings: { gecko: { id: 'test@example.invalid' } }
    })
  );
  fs.writeFileSync(path.join(directory, 'CHANGELOG.md'), '## [v0.0.1]\n');
  const run = () =>
    spawnSync(process.execPath, [path.join(ROOT, 'scripts/amo-upload.js')], {
      cwd: directory,
      encoding: 'utf8',
      env: { ...process.env, WEB_EXT_API_KEY: 'test', WEB_EXT_API_SECRET: 'test', WEB_EXT_CHANNEL: 'unlisted' }
    });
  fs.writeFileSync(path.join(directory, 'web-ext-artifacts', 'linkumori-1.2.30.zip'), 'fixture');
  fs.writeFileSync(path.join(directory, 'web-ext-artifacts', 'linkumori-1.2.3.xpi'), 'fixture');
  let result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /No .zip artifact found for manifest version 1\.2\.3/);
  fs.writeFileSync(path.join(directory, 'web-ext-artifacts', 'linkumori-1.2.3.zip'), 'fixture');
  result = run();
  assert.equal(result.status, 1);
  assert.match(result.stdout, /Artifact: web-ext-artifacts[/\\]linkumori-1\.2\.3\.zip/);
  assert.match(result.stderr, /No changelog section/);
});

// Runs the uploader against a stand-in for addons.mozilla.org and gives the requests it made.
function submitToAmo(t, { exists, keyAccepted = true, args = [], env = {} }) {
  const directory = temporaryDirectory(t);
  for (const folder of ['web-ext-artifacts', '_locales/en'])
    fs.mkdirSync(path.join(directory, folder), { recursive: true });
  const write = (file, text) => fs.writeFileSync(path.join(directory, file), text);
  write(
    'manifest.json',
    JSON.stringify({
      name: 'Demo',
      version: '1.2.3',
      description: '__MSG_about__',
      default_locale: 'en',
      browser_specific_settings: { gecko: { id: 'demo@example' } }
    })
  );
  write('_locales/en/messages.json', JSON.stringify({ about: { message: 'A demo.' } }));
  write('LICENSE', 'LICENCE TEXT');
  write('CHANGELOG.md', '## [v1.2.3] - 2026-01-01\n\n- News\n\n## [v1.2.2]\n\n- Old\n');
  write('web-ext-artifacts/demo-1.2.3.zip', 'fixture');
  write(
    'amo.mjs',
    `import { appendFileSync } from 'node:fs';
     const reply = (status, body) => new Response(JSON.stringify(body), { status });
     const { setTimeout: later } = globalThis;
     globalThis.setTimeout = (run, ms) => later(run, 0);
     globalThis.fetch = async (url, { method = 'GET', headers, body } = {}) => {
       const path = url.replace('https://addons.mozilla.org/api/v5/', '');
       const sent = typeof body === 'string' ? JSON.parse(body) : body ? [...body.keys()] : null;
       appendFileSync('requests.txt', JSON.stringify({ method, path, sent, signed: /^JWT /.test(headers.Authorization) }) + '\\n');
       if (!${keyAccepted}) return reply(401, { detail: 'Unknown JWT iss.' });
       if (path === 'accounts/profile/') return reply(200, { id: 7 });
       if (path === 'addons/upload/') return reply(201, { uuid: 'u1' });
       if (path === 'addons/upload/u1/') return reply(200, { processed: true, valid: true });
       if (path === 'addons/addon/demo%40example/' && method === 'GET')
         return ${exists} ? reply(200, { authors: [{ id: 7 }] }) : reply(404, { detail: 'Not found.' });
       if (method === 'PUT') return reply(201, { version: { id: 11 } });
       if (method === 'POST') return ${exists} ? reply(201, { id: 12 }) : reply(404, { detail: 'Not found.' });
       return reply(200, {});
     };`
  );
  for (const command of [
    ['init', '-q'],
    ['add', 'manifest.json'],
    ['commit', '-q', '--no-gpg-sign', '-m', 'x']
  ])
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example', ...command], { cwd: directory });
  const result = spawnSync(
    process.execPath,
    ['--import', './amo.mjs', path.join(ROOT, 'scripts/amo-upload.js'), ...args],
    {
      cwd: directory,
      encoding: 'utf8',
      env: {
        ...process.env,
        WEB_EXT_API_KEY: 'user:1:2\n',
        WEB_EXT_API_SECRET: 'test',
        WEB_EXT_CHANNEL: 'listed',
        ...env
      }
    }
  );
  const log = path.join(directory, 'requests.txt');
  const requests = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse) : [];
  assert.ok(requests.every(request => request.signed));
  return { ...result, requests, steps: requests.map(({ method, path: where }) => `${method} ${where}`) };
}
const ADDON = 'addons/addon/demo%40example/';
const UPLOAD_STEPS = ['GET accounts/profile/', `GET ${ADDON}`, 'POST addons/upload/', 'GET addons/upload/u1/'];

test('the first upload creates the add-on with everything a listed add-on needs', t => {
  const { status, stderr, steps, requests } = submitToAmo(t, { exists: false });
  assert.equal(status, 0, stderr);
  assert.deepEqual(steps, [...UPLOAD_STEPS, `PUT ${ADDON}`, `PATCH ${ADDON}versions/11/`]);
  assert.deepEqual(requests[4].sent, {
    slug: 'linkumori-cln',
    categories: { firefox: ['privacy-security'] },
    name: { 'en-US': 'Demo' },
    summary: { 'en-US': 'A demo.' },
    version: {
      upload: 'u1',
      compatibility: ['firefox'],
      release_notes: { 'en-US': '- News' },
      custom_license: {
        name: { 'en-US': 'Logical Short License' },
        text: { 'en-US': 'LICENCE TEXT' }
      }
    }
  });
});

test('later uploads only add a version and leave the add-on page alone', t => {
  const { status, stderr, steps, requests } = submitToAmo(t, { exists: true });
  assert.equal(status, 0, stderr);
  assert.deepEqual(steps, [...UPLOAD_STEPS, `POST ${ADDON}versions/`, `PATCH ${ADDON}versions/12/`]);
  assert.deepEqual(Object.keys(requests[4].sent), ['upload', 'compatibility', 'release_notes', 'custom_license']);
  // Without it, AMO keeps the licence of the version before.
  assert.deepEqual(requests[4].sent.custom_license, {
    name: { 'en-US': 'Logical Short License' },
    text: { 'en-US': 'LICENCE TEXT' }
  });
});

test('--check uploads nothing, and a refused key or a wrong channel stops the release', t => {
  const good = submitToAmo(t, { exists: false, args: ['--check'] });
  assert.equal(good.status, 0, good.stderr);
  assert.deepEqual(good.steps, UPLOAD_STEPS.slice(0, 2));
  assert.match(good.stdout, /will create the add-on/);
  const refused = submitToAmo(t, { exists: true, keyAccepted: false, args: ['--check'] });
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /does not accept WEB_EXT_API_KEY.*Unknown JWT iss/);
  const wrong = submitToAmo(t, { exists: true, args: ['--check'], env: { WEB_EXT_CHANNEL: 'Public' } });
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /must be listed or unlisted/);
  assert.deepEqual(wrong.steps, []);
});

test('the release workflow checks the key first and pushes only after the upload', () => {
  const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/build-and-sign.yml'), 'utf8');
  const at = text => {
    assert.equal(workflow.split(text).length, 2, `${text} appears once`);
    return workflow.indexOf(text);
  };
  const order = [
    'amo-upload.js --check',
    'Bump manifest version',
    'node scripts/screenshots.js',
    'node scripts/docs-pdf.js',
    'Commit version bump',
    'amo-upload.js\n',
    'git push',
    'gh release create'
  ];
  assert.deepEqual(
    order.map(at),
    order.map(at).sort((a, b) => a - b)
  );
});

test('every message is used, and every message used exists', () => {
  const messages = JSON.parse(fs.readFileSync(path.join(ROOT, '_locales/en/messages.json'), 'utf8'));
  const list = directory =>
    fs.readdirSync(path.join(ROOT, directory), { recursive: true }).map(file => path.join(directory, file));
  const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
  const files = [...list('src'), ...list('ui/html')];
  const scripts = files.filter(file => file.endsWith('.js')).map(read);
  const pages = files.filter(file => file.endsWith('.html')).map(read);

  const inPages = pages.flatMap(page =>
    [...page.matchAll(/data-(?:i18n(?:-\w+)?|tab-label)="(\w+)"/g)].map(match => match[1])
  );
  assert.deepEqual([...new Set(inPages.filter(key => !messages[key]))], [], 'IDs in pages without a message');

  const called = scripts.flatMap(script =>
    [...script.matchAll(/\b(?:t|say|i18n|localized|translate|message|failure|diagnosisText)\(\s*'(\w+)'/g)].map(
      match => match[1]
    )
  );
  assert.deepEqual([...new Set(called.filter(key => !messages[key]))], [], 'IDs in scripts without a message');

  // The linter and the log build these IDs from a code of their own.
  const built = /^(?:editor_cln_|logger_action_)/;
  const known = new Set([...inPages, ...scripts.flatMap(script => script.match(/(?<=['"`])\w+(?=['"`])/g) || [])]);
  const unused = Object.keys(messages).filter(
    key => !known.has(key) && !built.test(key) && key !== 'extension_description'
  );
  assert.deepEqual(unused, [], 'messages nothing uses');

  // Firefox reads $1$2 as a placeholder named "1" and drops it.
  const unnamed = Object.entries(messages).filter(([, { message, placeholders = {} }]) =>
    [...message.matchAll(/\$([A-Za-z0-9_@]+)\$/g)].some(match => !placeholders[match[1].toLowerCase()])
  );
  assert.deepEqual(unnamed, [], 'messages with a placeholder that has no content');

  const byText = Map.groupBy(
    Object.keys(messages).filter(key => !built.test(key)),
    key => messages[key].message
  );
  assert.deepEqual(
    [...byText.values()].filter(keys => keys.length > 1),
    [],
    'messages with the same text'
  );
});

test("page text and numbers come from the browser's own i18n", () => {
  const source = fs.readFileSync(path.join(ROOT, 'src/pages/linkumori_page_utils.js'), 'utf8');
  for (const [language, digits] of [
    ['en-US', '0123456789'],
    ['ar-EG', '٠١٢٣٤٥٦٧٨٩'],
    ['bn', '০১২৩৪৫৬৭৮৯']
  ]) {
    const messages = { greeting: 'Hello $1' };
    const context = {
      Intl,
      browser: {
        i18n: {
          getUILanguage: () => language,
          getMessage: (key, subs) => (messages[key] ? messages[key].replace('$1', [].concat(subs)[0]) : '')
        }
      }
    };
    vm.createContext(context);
    vm.runInContext(source, context);
    const utils = context.LinkumoriPageUtils;
    assert.equal(utils.localizeDigits('0123456789'), digits, language);
    assert.equal(utils.translate('greeting', ['you']), 'Hello you');
    assert.equal(utils.translate('missing', ['a']), 'missing');
    assert.equal(utils.uiLanguage(), language);
  }
});

test('every file that can hold the licence notice has the one in Exhibit A, word for word', () => {
  const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
  const flat = text => text.replace(/^[ *#]+/gm, '').replace(/\s+/g, ' ');
  const exhibit = flat(read('LICENSE').split('\n   Exhibit A. ')[1]);
  const [notice] = exhibit.match(/Licensed under the .+ limitations under the License\./);
  const [, ownIdentifier] = exhibit.match(/License-Identifier: (\S+)/);
  // The notice says where the licence is.
  assert.ok(fs.existsSync(path.join(ROOT, /The License is in the file (\S+) at the root/.exec(notice)[1])));
  // Third-party code, and the page that shows NOTICE.txt (the one for the licence is in licenses/).
  const others = ['tools/rules-editor/yaml.js', 'NOTICE.html'];
  // New files count too, before git tracks them.
  const files = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: ROOT,
    encoding: 'utf8'
  })
    .stdout.split('\n')
    .filter(file => /\.([cm]?js|css|html|svg|yml|yaml)$|(^|\/)(Makefile|\.\w+ignore)$/.test(file))
    .filter(file => !file.startsWith('licenses/') && !others.includes(file))
    .filter(file => fs.existsSync(path.join(ROOT, file)));
  assert.ok(files.length > 100);
  const wrong = files.filter(file => {
    const head = read(file).slice(0, 2500);
    const identifier = /License-Identifier: (\S+)/.exec(head);
    return (
      flat(head).split(notice).length !== 2 ||
      !/Copyright (\(c\) )?20\d\d(–20\d\d)? Subham Mahesh/.test(head) ||
      /is subject to the terms of the/.test(head) ||
      (identifier && identifier[1] !== ownIdentifier)
    );
  });
  assert.deepEqual(wrong, []);
  // Files that cannot hold a notice are listed in the file that has it.
  assert.ok(flat(read('NOTICE.txt')).includes(notice));
});

test('the standard request types are the ones the built-in source file sets', () => {
  const source = fs.readFileSync(path.join(ROOT, 'data/linkumori-rules.yaml'), 'utf8');
  const inFile = source.match(/^resourceTypes:\n((?: {2}- .+\n)+)/m)[1].match(/[a-z_]+/g);
  const code = fs.readFileSync(path.join(ROOT, 'src/shared/linkumori_rule_defaults.js'), 'utf8');
  const inCode = code.match(/STANDARD_TYPES = Object\.freeze\(\[([^\]]+)\]/)[1].match(/[a-z_]+/g);
  assert.deepEqual(inCode, inFile);
});

test('built-in providers carry the Git branch exceptions only where a rule removes "ref"', () => {
  const { providers } = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/linkumori-rules.json'), 'utf8'));
  const textOf = rule => rule.matchPattern ?? rule;
  const removesRef = text => {
    const [, name] = text.match(/\$removeparam=(\/.*\/i?|[^,]*)/) ?? [];
    if (!name) return false;
    const [, source, flags] = name.match(/^\/(.*)\/(i?)$/) ?? [];
    return source ? ['ref=1', 'ref_=1'].some(param => new RegExp(source, flags).test(param)) : /^ref_?$/i.test(name);
  };
  // The global provider keeps a list of its own: it runs on every site.
  const wrong = Object.entries(providers)
    .filter(([name]) => name !== 'linkumori-global')
    .filter(([, provider]) => (provider.exceptions ?? []).some(rule => textOf(rule).includes('/-/refs/switch')))
    .filter(([, { rules = [], referral = [] }]) => ![...rules, ...referral].some(rule => removesRef(textOf(rule))))
    .map(([name]) => name);
  assert.deepEqual(wrong, []);
});

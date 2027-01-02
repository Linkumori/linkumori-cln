/*
 * Linkumori — tools/rules-editor/rules-editor.js
 * Copyright (c) 2025–2027 Subham Mahesh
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
 * Rules editor: open, filter, check and edit CLN 1.0 rule files in JSON or YAML.
 * Uses window.LinkumoriTextPane (code-editor.js, our own editor) and window.LinkumoriYAML
 * (yaml.js, the bundled `yaml` package).
 */
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const page = byId('rfe-root');
  if (!page || !window.LinkumoriTextPane || !window.LinkumoriYAML) return;
  const YAML = window.LinkumoriYAML;

  const DRAFT_STORAGE = 'linkumori-rules-editor-draft';
  const DRAFT_LIMIT = 4_000_000;
  let bundledFiles = [];
  try {
    bundledFiles = JSON.parse(page.dataset.bundled || '[]');
  } catch {}

  const schema = window.LinkumoriRuleFormat;
  const TOP_LEVEL = new Set(schema.TOP_LEVEL_KEYS);
  const LISTS_WITH_RULES = schema.LISTS_WITH_RULES;
  const FLAGS = schema.PROVIDER_BOOLEANS;
  const FIELDS_OF_PROVIDER = new Set(schema.FIELDS_OF_PROVIDER);
  const OTHER_LISTS = schema.LIST_FIELDS.filter(key => !schema.LISTS_WITH_RULES.includes(key));
  const RULE_FIELDS = new Set(schema.RULE_KEYS);
  const MATCHING_FIELDS = ['domainPatterns', 'regexPattern', 'hostHints'];

  const doc = {
    shortFilters: undefined,
    format: 'json',
    view: 'full', // or 'filter'
    fullText: '', // the whole file while a filtered view is shown
    filterKeys: [],
    trimmed: false,
    fileName: 'linkumori-rules',
    loadedText: null, // the file as opened, for patches and the "unsaved edits" check
    loadedFormat: 'json'
  };

  const read = (text, format) => (format === 'json' ? JSON.parse(text) : YAML.parse(text));
  const write = (value, format) =>
    format === 'json' ? `${JSON.stringify(value, null, 2)}\n` : YAML.stringify(value, { lineWidth: 0 });

  function guessFormat(text, name = '') {
    if (/\.ya?ml$/i.test(name)) return 'yaml';
    if (/\.json$/i.test(name)) return 'json';
    return /^\s*[{[]/.test(text) ? 'json' : 'yaml';
  }

  // Where a JSON.parse error happened: from the message when it says, else by scanning.
  function jsonErrorOffset(error, text) {
    const offset = /position (\d+)/.exec(error.message);
    if (offset) return Math.min(Number(offset[1]), text.length);
    const lineColumn = /line (\d+) column (\d+)/.exec(error.message);
    if (!lineColumn) return firstBadOffset(text);
    const lines = text.split('\n');
    let at = 0;
    for (let line = 0; line < Number(lineColumn[1]) - 1 && line < lines.length; line++) at += lines[line].length + 1;
    return Math.min(at + Number(lineColumn[2]) - 1, text.length);
  }

  // A tiny JSON reader that only reports where reading first fails (0 if it doesn't).
  function firstBadOffset(text) {
    let at = 0;
    const stop = () => {
      throw at;
    };
    const blank = () => {
      while (at < text.length && ' \t\n\r'.includes(text[at])) at++;
    };
    const expect = word => {
      if (!text.startsWith(word, at)) stop();
      at += word.length;
    };
    const string = () => {
      at++;
      while (at < text.length && text[at] !== '"') {
        if (text[at] === '\\') {
          at++;
          if (text[at] === 'u') {
            if (!/^[0-9a-f]{4}$/i.test(text.slice(at + 1, at + 5))) stop();
            at += 4;
          } else if (!'"\\/bfnrt'.includes(text[at])) stop();
        } else if (text.charCodeAt(at) < 0x20) stop();
        at++;
      }
      if (at >= text.length) stop();
      at++;
    };
    // Reads the members of an object or array up to `close`.
    const members = (close, member) => {
      at++;
      blank();
      if (text[at] === close) {
        at++;
        return;
      }
      for (;;) {
        member();
        blank();
        if (text[at] === ',') at++;
        else if (text[at] === close) {
          at++;
          return;
        } else stop();
      }
    };
    const pair = () => {
      blank();
      if (text[at] !== '"') stop();
      string();
      blank();
      if (text[at] !== ':') stop();
      at++;
      value();
    };
    const WORDS = { t: 'true', f: 'false', n: 'null' };
    function value() {
      blank();
      const first = text[at];
      if (first === '{') return members('}', pair);
      if (first === '[') return members(']', value);
      if (first === '"') return string();
      if (WORDS[first]) return expect(WORDS[first]);
      const number = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(at, at + 64));
      if (!number) stop();
      at += number[0].length;
    }
    try {
      value();
      blank();
      return at < text.length ? at : 0;
    } catch (failedAt) {
      return Math.min(typeof failedAt === 'number' ? failedAt : 0, text.length);
    }
  }

  const { isMap, isSeq, isScalar } = YAML;
  let shortFilters;
  const entriesOf = node => (isMap(node) ? node.items : []);
  const nameOf = pair => (isScalar(pair.key) ? String(pair.key.value) : String(pair.key));

  function span(node, fallback) {
    const range = node && node.range;
    return range ? { from: range[0], to: Math.max(range[0], range[1]) } : fallback;
  }

  function describeType(node) {
    if (isMap(node)) return 'an object';
    if (isSeq(node)) return 'an array';
    if (isScalar(node)) return node.value === null ? 'null' : `a ${typeof node.value}`;
    return 'empty';
  }

  function regexProblem(source, flags = '') {
    try {
      new RegExp(source, flags.replace(/[^dgimsuyv]/g, ''));
      return null;
    } catch (error) {
      return error.message;
    }
  }

  // The regex inside `$removeparam=/…/flags`, if the pattern has one.
  function removeparamPattern(text) {
    const start = text.indexOf('$removeparam=/');
    if (start < 0) return null;
    const body = text.slice(start + 14);
    for (let end = body.length - 1; end > 0; end--) {
      if (body[end] !== '/' || body[end - 1] === '\\') continue;
      const flags = /^([a-z]*)(?:,|$)/.exec(body.slice(end + 1));
      if (flags) return { source: body.slice(0, end), flags: flags[1] };
    }
    return null;
  }

  const nothingFound = problems => ({ diagnostics: problems, providers: 0 });

  // Every problem in the text, each with its offsets, plus the number of providers.
  function check(text) {
    const problems = [];
    if (!text.trim()) return nothingFound(problems);
    if (doc.format === 'json') {
      try {
        JSON.parse(text);
      } catch (error) {
        const at = jsonErrorOffset(error, text);
        problems.push({
          from: at,
          to: Math.min(at + 1, text.length),
          severity: 'error',
          message: `JSON: ${error.message}`
        });
        return nothingFound(problems);
      }
    }
    const tree = YAML.parseDocument(text, { prettyErrors: false, uniqueKeys: true });
    for (const error of tree.errors)
      problems.push({
        from: error.pos[0],
        to: Math.max(error.pos[0] + 1, error.pos[1]),
        severity: 'error',
        message: `YAML: ${error.message.split('\n')[0]}`
      });
    if (tree.errors.length) return nothingFound(problems);
    const start = { from: 0, to: Math.min(text.length, 1) };
    const report = (node, severity, message, fallback = start) =>
      problems.push({ ...span(node, fallback), severity, message });

    const top = tree.contents;
    if (!isMap(top)) {
      report(top, 'error', 'A rule file must be one object with a "providers" object.');
      return nothingFound(problems);
    }
    let providers = null;
    let versioned = false;
    // A filtered view leaves shortFilters out, so the full file's still counts.
    shortFilters = doc.view === 'filter' ? doc.shortFilters : undefined;
    for (const pair of entriesOf(top)) {
      const key = nameOf(pair);
      if (key === 'cln') versioned = true;
      if (!TOP_LEVEL.has(key))
        report(pair.key, 'warning', `Unknown top-level key "${key}". Known: ${[...TOP_LEVEL].join(', ')}.`);
      if (key === 'cln' && !(isScalar(pair.value) && String(pair.value.value) === '1.0'))
        report(pair.value, 'error', '"cln" must be the string "1.0".');
      if (key === 'providers') providers = pair;
      if (key === 'resourceTypes')
        for (const problem of schema.sourceKeyProblems({
          resourceTypes: isSeq(pair.value) ? pair.value.items.map(item => (isScalar(item) ? item.value : null)) : null
        }))
          report(pair.value || pair.key, 'error', `${problem}.`);
      if (key === 'shortFilters') {
        shortFilters = isScalar(pair.value) ? pair.value.value : null;
        for (const problem of schema.shortFilterProblems({ shortFilters }))
          report(pair.value || pair.key, 'error', `${problem}.`);
      }
    }
    if (!versioned && doc.view !== 'filter') report(top, 'error', 'A rule file needs "cln": "1.0".');

    if (!providers) {
      report(top, 'error', 'Missing the "providers" object.');
      return nothingFound(problems);
    }
    if (!isMap(providers.value)) {
      report(providers.value || providers.key, 'error', '"providers" must be an object.');
      return nothingFound(problems);
    }

    let count = 0;
    for (const provider of entriesOf(providers.value)) {
      count++;
      checkProvider(provider, report, span(provider.key, start));
    }
    return { diagnostics: problems, providers: count };
  }

  function checkProvider(provider, report, at) {
    const name = nameOf(provider);
    if (!isMap(provider.value)) {
      report(provider.value || provider.key, 'error', `Provider "${name}" must be an object.`, at);
      return;
    }
    const ids = new Map();
    let byDomain = false;
    let byRegex = false;
    for (const field of entriesOf(provider.value)) {
      const key = nameOf(field);
      const value = field.value;
      const here = value || field.key;
      if (!FIELDS_OF_PROVIDER.has(key)) {
        report(field.key, 'error', `"${name}": unknown provider key "${key}".`);
        continue;
      }
      if (key === 'domainPatterns') byDomain = true;
      if (key === 'regexPattern') {
        byRegex = true;
        if (!isScalar(value) || typeof value.value !== 'string')
          report(here, 'error', `"${name}": regexPattern must be a string.`);
        else {
          const problem = regexProblem(value.value, 'i');
          if (problem) report(value, 'error', `"${name}": regexPattern is not a valid regex: ${problem}`);
        }
      }
      if (FLAGS.includes(key) && !(isScalar(value) && typeof value.value === 'boolean'))
        report(here, 'error', `"${name}": ${key} must be true or false, not ${describeType(value)}.`);
      if (OTHER_LISTS.includes(key) && !isSeq(value))
        report(here, 'error', `"${name}": ${key} must be an array, even for one entry.`);
      if (!LISTS_WITH_RULES.includes(key)) continue;
      if (!isSeq(value)) report(here, 'error', `"${name}": ${key} must be an array, not ${describeType(value)}.`);
      else for (const entry of value.items) checkEntry(entry, name, key, ids, report);
    }
    if (byDomain && byRegex)
      report(provider.key, 'warning', `"${name}" sets both domainPatterns and regexPattern. Use one.`);
    if (!byDomain && !byRegex)
      report(provider.key, 'warning', `"${name}" has no domainPatterns or regexPattern, so it matches nothing.`);
  }

  // Checks one field of a rule object; returns the pattern node when the field is matchPattern.
  function checkRuleField(pair, name, ids, report) {
    const key = nameOf(pair);
    const value = pair.value;
    if (key === 'order')
      report(pair.key, 'warning', `"${name}": "order" is no longer used. Rules run from top to bottom: move the rule.`);
    else if (!RULE_FIELDS.has(key)) report(pair.key, 'warning', `"${name}": unknown rule key "${key}".`);
    if (key === 'resourceTypes' && (!isSeq(value) || value.items.some(item => isScalar(item) && item.value === 'all')))
      report(
        value || pair.key,
        'error',
        `"${name}": resourceTypes must be a list of types; leave it out for every type.`
      );
    if (key === 'preprocessors' && isSeq(value))
      for (const step of value.items)
        if (isMap(step))
          for (const part of entriesOf(step))
            if (nameOf(part) === 'inputs' && !isSeq(part.value))
              report(
                part.value || part.key,
                'error',
                `"${name}": inputs must be a list; leave it out for every value.`
              );
    if (key === 'id') {
      const id = isScalar(value) ? String(value.value) : '';
      if (!/^[\w-]+$/.test(id))
        report(value, 'warning', `"${name}": rule id "${id}" should use only letters, digits, - and _.`);
      if (ids.has(id)) report(value, 'warning', `"${name}": rule id "${id}" is used twice in this provider.`);
      ids.set(id, true);
    }
    return key === 'matchPattern';
  }

  function checkEntry(entry, name, list, ids, report) {
    let pattern = null;
    let patternNode = entry;
    if (isScalar(entry) && typeof entry.value === 'string') pattern = entry.value;
    else if (isMap(entry)) {
      for (const pair of entriesOf(entry))
        if (checkRuleField(pair, name, ids, report)) {
          patternNode = pair.value;
          pattern = isScalar(pair.value) ? String(pair.value.value ?? '') : null;
        }
      if (pattern === null) {
        report(entry, 'error', `"${name}": rule object in ${list} has no matchPattern.`);
        return;
      }
    } else {
      report(entry, 'error', `"${name}": ${list} entries must be strings or rule objects.`);
      return;
    }
    if (!pattern) {
      report(patternNode, 'error', `"${name}": empty matchPattern in ${list}.`);
      return;
    }
    if (list === 'rawRules' && !pattern.startsWith('@@')) {
      const problem = regexProblem(pattern, 'gi');
      if (problem) report(patternNode, 'error', `"${name}": raw rule is not a valid regex: ${problem}`);
    }
    const isShort = shortFilters !== undefined && schema.SHORT_FILTER_LISTS.includes(list);
    const removeparam = removeparamPattern(isShort ? schema.writeOutFilter(pattern, shortFilters) : pattern);
    if (removeparam) {
      const problem = regexProblem(removeparam.source, removeparam.flags);
      if (problem) report(patternNode, 'error', `"${name}": $removeparam regex doesn't compile: ${problem}`);
    }
  }

  const problemList = byId('rfe-problems');
  const statusLine = byId('rfe-status');
  let checked = { diagnostics: [], providers: 0 };

  const pane = window.LinkumoriTextPane.mount({
    parent: byId('rfe-editor'),
    language: 'json',
    lint(text) {
      checked = check(text);
      showStatus();
      return checked.diagnostics;
    },
    onChange() {
      saveDraftSoon();
      refreshFilterSoon();
    }
  });

  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const makeButton = (className, text) => Object.assign(make('button', className, text), { type: 'button' });
  const plural = (count, word) => `${count} ${word}${count > 1 ? 's' : ''}`;

  function problemRow(problem) {
    const button = makeButton(`rfe-problem ${problem.severity}`);
    button.append(
      make('span', 'rfe-line', `Line ${pane.lineNumberAt(problem.from)}`),
      document.createTextNode(problem.message)
    );
    button.addEventListener('click', () => pane.jumpTo(problem.from));
    const row = make('li');
    row.append(button);
    return row;
  }

  // A notice stays in front of the status for five seconds.
  let notice = { text: '', until: 0 };
  function showStatus(message) {
    if (message) notice = { text: message, until: Date.now() + 5000 };
    else if (Date.now() < notice.until) message = notice.text;
    if (!pane.text().trim()) {
      statusLine.textContent = message || 'Load the bundled rules, open a file, or paste one in.';
      statusLine.className = 'rfe-status';
      problemList.hidden = true;
      return;
    }
    const all = checked.diagnostics;
    const errors = all.filter(problem => problem.severity === 'error').length;
    const warnings = all.filter(problem => problem.severity === 'warning').length;
    const facts = [
      doc.view === 'filter'
        ? `${doc.filterKeys.length.toLocaleString()} of ${providersInFullFile().toLocaleString()} providers`
        : `${checked.providers.toLocaleString()} providers`,
      `${pane.lineTotal().toLocaleString()} lines`,
      doc.format.toUpperCase(),
      errors ? plural(errors, 'error') : 'no errors',
      `${warnings} warning${warnings === 1 ? '' : 's'}`
    ];
    if (doc.trimmed) facts.push('read-only: trimmed view');
    if (message) facts.unshift(message);
    statusLine.textContent = facts.join(' · ');
    statusLine.className = `rfe-status ${errors ? 'err' : warnings ? 'warn' : 'ok'}`;
    const listed = all.slice(0, 50);
    problemList.hidden = !listed.length;
    problemList.replaceChildren(...listed.map(problemRow));
    if (all.length > listed.length)
      problemList.append(
        make('li', 'rfe-more', `…and ${all.length - listed.length} more. Look for the marked line numbers.`)
      );
  }

  let counted = { text: null, total: 0 };
  function providersInFullFile() {
    if (counted.text !== doc.fullText) {
      let total = 0;
      try {
        total = Object.keys(read(doc.fullText, doc.format).providers || {}).length;
      } catch {}
      counted = { text: doc.fullText, total };
    }
    return counted.total;
  }

  const wholeText = () => (doc.view === 'full' ? pane.text() : doc.fullText);

  const formatButtons = [...page.querySelectorAll('.rfe-seg button')];
  function useFormat(format) {
    doc.format = format;
    formatButtons.forEach(button => button.setAttribute('aria-checked', String(button.dataset.format === format)));
    pane.useLanguage(format);
  }

  function convert(format) {
    if (format === doc.format) return;
    const name = format.toUpperCase();
    if (!wholeText().trim()) {
      useFormat(format);
      pane.lintNow();
      showStatus(`Format: ${name}`);
      return;
    }
    try {
      const translate = text => write(read(text, doc.format), format);
      const whole = translate(wholeText());
      const filtered = doc.view === 'filter';
      const visible = filtered ? translate(pane.text()) : whole;
      const untouched = filtered && pane.text() === doc.filteredOriginal;
      doc.fullText = whole;
      useFormat(format);
      pane.replaceText(visible);
      if (untouched) doc.filteredOriginal = pane.text();
      showStatus(`Converted to ${name}`);
    } catch {
      showStatus(`Can't convert: fix the ${doc.format.toUpperCase()} errors first`);
    }
  }
  formatButtons.forEach(button => button.addEventListener('click', () => convert(button.dataset.format)));

  byId('rfe-pretty').addEventListener('click', () => {
    try {
      pane.replaceText(write(read(pane.text(), doc.format), doc.format));
      showStatus('Formatted');
    } catch {
      showStatus("Can't format: fix the errors first");
    }
  });

  function openText(text, format, name) {
    leaveFilter(false);
    useFormat(format);
    let visible = text;
    if (format === 'json') {
      try {
        visible = write(JSON.parse(text), 'json');
      } catch {}
    }
    doc.fileName = (name || 'linkumori-rules').replace(/\.(json|ya?ml)$/i, '');
    doc.loadedText = visible;
    doc.loadedFormat = format;
    pane.replaceText(visible);
    showStatus(`Opened ${name || 'new file'}`);
    refreshFilterSoon();
  }

  function mayReplace() {
    const text = wholeText();
    if (!text.trim() || text === doc.loadedText) return true;
    return confirm('Replace the current document? Your edits will be lost.');
  }

  async function loadBundled(url) {
    if (!mayReplace()) return;
    const name = url.split('/').pop();
    showStatus(`Loading ${name}…`);
    try {
      const response = await fetch(url, { cache: 'no-cache' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const text = await response.text();
      openText(text, guessFormat(text, name), name);
    } catch (error) {
      showStatus(
        location.protocol === 'file:'
          ? `Browsers block loading ${name} from a file:// page. Use Open file…, or serve the repository folder (see the README).`
          : `Couldn't load ${name} (${error.message})`
      );
    }
  }

  const bundledButtons = bundledFiles.map((file, index) => {
    const button = makeButton(
      index ? 'link-btn' : 'btn button-kind-primary button-kind-sm',
      file.label || 'Load bundled rules'
    );
    button.addEventListener('click', () => loadBundled(file.url));
    return button;
  });
  byId('rfe-file-group').prepend(...bundledButtons);

  byId('rfe-open').addEventListener('change', async ({ target }) => {
    const file = target.files[0];
    target.value = '';
    if (!file || !mayReplace()) return;
    const text = await file.text();
    openText(text, guessFormat(text, file.name), file.name);
  });

  byId('rfe-new').addEventListener('click', () => {
    if (!mayReplace()) return;
    const example = {
      domainPatterns: ['||example.com^'],
      rules: ['utm_source', { id: 'example-ref', matchPattern: '$removeparam=ref' }]
    };
    openText(write({ cln: '1.0', providers: { 'example.com': example } }, doc.format), doc.format, 'custom-rules');
  });

  // Pasting into an empty editor picks the format from what was pasted.
  pane.element.addEventListener('paste', () => {
    if (pane.text().trim()) return;
    setTimeout(() => {
      const format = guessFormat(pane.text());
      if (format !== doc.format) useFormat(format);
    }, 0);
  });

  byId('rfe-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(pane.text());
      showStatus('Copied');
    } catch {
      showStatus("Couldn't copy. Select all and copy instead.");
    }
  });

  // Saves text under `stem` plus the current format's extension; returns the file name.
  function saveAs(stem, text) {
    const json = doc.format === 'json';
    const name = `${stem}.${json ? 'json' : 'yaml'}`;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: json ? 'application/json' : 'text/yaml' }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    return name;
  }

  byId('rfe-download').addEventListener('click', () => {
    const name = saveAs(`${doc.fileName}${doc.view === 'filter' ? '-filtered' : ''}`, pane.text());
    showStatus(`Downloaded ${name}`);
  });

  const PATCHABLE = ['exceptions', 'rules', 'referral', 'rawRules', 'redirections', 'paramRedirects'];
  const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const ownId = rule => (rule && typeof rule === 'object' && typeof rule.id === 'string' && rule.id ? rule.id : null);

  // Pairs each old rule with its edited version: first unchanged rules, then
  // rules with the same id, then whatever is left, in order.
  function pairRules(before, after) {
    const takenOld = new Set();
    const takenNew = new Set();
    const matched = [];
    const take = (oldIndex, newIndex) => {
      takenOld.add(oldIndex);
      takenNew.add(newIndex);
      matched.push([oldIndex, newIndex]);
    };
    const takeWhere = (eligible, test) =>
      after.forEach((rule, newIndex) => {
        if (takenNew.has(newIndex) || !eligible(rule)) return;
        const oldIndex = before.findIndex((old, index) => !takenOld.has(index) && test(old, rule));
        if (oldIndex >= 0) take(oldIndex, newIndex);
      });
    takeWhere(() => true, equal);
    takeWhere(ownId, (old, rule) => ownId(old) === ownId(rule));
    const left = (list, taken) => [...list.keys()].filter(index => !taken.has(index));
    const oldLeft = left(before, takenOld);
    const newLeft = left(after, takenNew);
    const common = Math.min(oldLeft.length, newLeft.length);
    for (let i = 0; i < common; i++) take(oldLeft[i], newLeft[i]);
    return { matched, added: newLeft.length - common, removed: oldLeft.length - common };
  }

  // Turns edits into patches; `skipped` lists the changes a patch cannot express.
  function diffAsPatches(original, edited, identity) {
    const patches = [];
    const skipped = [];
    const oldProviders = (original && original.providers) || {};
    const newProviders = (edited && edited.providers) || {};
    const listOf = (provider, section) => (Array.isArray(provider[section]) ? provider[section] : []);
    for (const key of Object.keys(newProviders))
      if (!(key in oldProviders)) skipped.push(`provider "${key}" was added`);
    for (const key of Object.keys(oldProviders)) {
      if (!(key in newProviders)) {
        skipped.push(`provider "${key}" was removed`);
        continue;
      }
      const before = oldProviders[key] || {};
      const after = newProviders[key] || {};
      for (const field of new Set([...Object.keys(before), ...Object.keys(after)]))
        if (!PATCHABLE.includes(field) && !equal(before[field], after[field]))
          skipped.push(`"${key}": ${field} changed`);
      const ids = identity.idsForProvider(before);
      for (const section of PATCHABLE) {
        const oldRules = listOf(before, section);
        const newRules = listOf(after, section);
        const { matched, added, removed } = pairRules(oldRules, newRules);
        for (const [oldIndex, newIndex] of matched) {
          if (equal(oldRules[oldIndex], newRules[newIndex])) continue;
          const id = ids[section][oldIndex] && ids[section][oldIndex].id;
          if (id) patches.push({ target: `${key}::${id}`, section, replace: newRules[newIndex] });
          else skipped.push(`"${key}": ${section}[${oldIndex}] has no id to target`);
        }
        if (added > 0) skipped.push(`"${key}": ${plural(added, 'rule')} added to ${section}`);
        if (removed > 0) skipped.push(`"${key}": ${plural(removed, 'rule')} removed from ${section}`);
      }
    }
    return { patches, skipped };
  }

  function downloadPatch() {
    const identity = window.LinkumoriIdentity;
    if (!identity) return showStatus("Can't create a patch: src/shared/linkumori_rule_ids.js didn't load");
    if (doc.view === 'filter') return showStatus('Apply or leave the filtered view first, then create the patch');
    if (doc.loadedText == null) return showStatus("Can't create a patch: open or load the original rule file first");
    let original;
    let edited;
    try {
      original = schema.expandShortFilters(read(doc.loadedText, doc.loadedFormat));
    } catch {
      return showStatus("Can't create a patch: the original file doesn't parse");
    }
    try {
      edited = schema.expandShortFilters(read(pane.text(), doc.format));
    } catch {
      return showStatus("Can't create a patch: fix the errors first");
    }
    const { patches, skipped } = diffAsPatches(original, edited, identity);
    let note = '';
    if (skipped.length) {
      console.info(`[rules editor] not in the patch:\n${skipped.join('\n')}`);
      const examples = `${skipped.slice(0, 2).join('; ')}${skipped.length > 2 ? '; …' : ''}`;
      note = ` · ${plural(skipped.length, 'change')} can't be a patch (${examples})`;
    }
    if (!patches.length) return showStatus(`No changed rules to patch${note}`);
    const name = saveAs(`${doc.fileName}-patch`, write({ cln: '1.0', patches }, doc.format));
    showStatus(`Downloaded ${name}: ${patches.length} patch${patches.length > 1 ? 'es' : ''}${note}`);
  }
  byId('re-patch')?.addEventListener('click', downloadPatch);

  const queryBox = byId('rfe-query');
  const scopeBox = byId('rfe-scope');
  const regexBox = byId('rfe-regex');
  const trimBox = byId('rfe-trim');
  const fullTab = byId('rfe-tab-full');
  const filterTab = byId('re-tab-filter');
  const matchCount = byId('rfe-count');
  const applyButton = byId('rfe-apply');
  const outline = byId('rfe-outline');

  // A test for the search box: null when it is empty, 'bad' when its regex is invalid.
  function queryTest() {
    const query = queryBox.value.trim();
    if (!query) return null;
    if (!regexBox.checked) {
      const word = query.toLowerCase();
      return text => text.toLowerCase().includes(word);
    }
    try {
      const pattern = new RegExp(query, 'i');
      return text => pattern.test(text);
    } catch {
      return 'bad';
    }
  }

  const listed = value => (Array.isArray(value) ? value : value == null ? [] : [value]);

  function ruleMatches(rule, scope, test) {
    if (typeof rule === 'string') return scope !== 'id' && test(rule);
    if (!rule || typeof rule !== 'object') return false;
    if (scope === 'id') return [rule.id ?? '', ...listed(rule.aliases)].some(id => test(String(id)));
    return test(scope === 'match' ? String(rule.matchPattern ?? '') : JSON.stringify(rule));
  }

  function matchesProvider(key, provider, scope, test) {
    const searching = (...scopes) => scope === 'all' || scopes.includes(scope);
    if (searching('key') && test(key)) return true;
    if (!provider || typeof provider !== 'object') return false;
    if (
      searching('pattern') &&
      MATCHING_FIELDS.some(field => listed(provider[field]).some(pattern => test(String(pattern))))
    )
      return true;
    return (
      searching('id', 'match') &&
      LISTS_WITH_RULES.some(list => listed(provider[list]).some(rule => ruleMatches(rule, scope, test)))
    );
  }

  // The provider with only its matching rules.
  function onlyMatching(provider, scope, test) {
    const result = { ...provider };
    const ruleScope = scope === 'key' || scope === 'pattern' ? 'all' : scope;
    for (const list of LISTS_WITH_RULES) {
      if (!Array.isArray(result[list])) continue;
      const kept = result[list].filter(rule => ruleMatches(rule, ruleScope, test));
      if (kept.length) result[list] = kept;
      else delete result[list];
    }
    return result;
  }

  function search() {
    const test = queryTest();
    if (test === 'bad') return { test };
    let data;
    try {
      data = read(wholeText(), doc.format);
    } catch {
      return { test, unreadable: true };
    }
    const providers = (data && typeof data.providers === 'object' && data.providers) || {};
    doc.shortFilters = data ? data.shortFilters : undefined;
    const all = Object.keys(providers);
    const keys = test ? all.filter(key => matchesProvider(key, providers[key], scopeBox.value, test)) : all;
    return { test, keys, data, total: all.length };
  }

  let filterDelay = 0;
  function refreshFilterSoon() {
    clearTimeout(filterDelay);
    filterDelay = setTimeout(refreshFilter, 200);
  }

  function refreshFilter() {
    if (doc.view === 'filter') return;
    const { test, keys, data, total, unreadable } = search();
    pane.markAll(regexBox.checked ? '' : queryBox.value.trim());
    if (!keys) {
      filterTab.disabled = true;
      matchCount.textContent = test === 'bad' ? 'bad regex' : unreadable ? '—' : '';
      drawOutline(null);
      return;
    }
    filterTab.disabled = !test || !keys.length;
    matchCount.textContent = test ? keys.length.toLocaleString() : '';
    drawOutline(keys, data.providers, test ? 'match' : 'all', total);
  }

  function providerSummary(provider) {
    const rules = LISTS_WITH_RULES.reduce(
      (sum, list) => sum + (Array.isArray(provider && provider[list]) ? provider[list].length : 0),
      0
    );
    let where = '';
    if (provider) {
      const domains = listed(provider.domainPatterns);
      where = (domains.length ? domains : listed(provider.hostHints)).join('  ');
      if (!domains.length && !where && provider.regexPattern) where = String(provider.regexPattern);
    }
    return `${rules} ${rules === 1 ? 'entry' : 'entries'}${where ? ` · ${where}` : ''}`;
  }

  function outlineHeading(keys, mode, total) {
    const count = keys.length.toLocaleString();
    if (mode === 'all') return `All providers · ${count}`;
    if (mode === 'filter') return `In this view · ${count}`;
    return keys.length ? `${count} of ${total.toLocaleString()} match` : 'No matching providers';
  }

  function outlineRow(key, provider, editable) {
    const row = make('li', 'rfe-prov');
    const go = makeButton('rfe-prov-go');
    go.title = `Go to ${key}`;
    go.append(make('span', 'rfe-prov-name', key), make('span', 'rfe-prov-meta', providerSummary(provider)));
    go.addEventListener('click', () => showProvider(key));
    row.append(go);
    if (!editable) return row;
    const edit = makeButton('rfe-prov-edit');
    edit.title = `Edit only ${key}`;
    edit.setAttribute('aria-label', `Edit only ${key}`);
    edit.innerHTML = globalThis.LinkumoriUiIcons.render('rules-editor-edit', {
      width: 14,
      height: 14,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true'
    });
    edit.addEventListener('click', () => enterFilter([key]));
    row.append(edit);
    return row;
  }

  function drawOutline(keys, providers, mode, total) {
    if (!keys) {
      const hint = pane.text().trim()
        ? 'Fix the errors to list providers.'
        : 'Providers appear here once a file is loaded.';
      outline.replaceChildren(make('p', 'rfe-outline-head', hint));
      return;
    }
    const list = make('ul', 'rfe-prov-list');
    list.append(...keys.map(key => outlineRow(key, providers[key], mode !== 'filter')));
    outline.replaceChildren(make('p', 'rfe-outline-head', outlineHeading(keys, mode, total)), list);
  }

  // Arrow keys move between providers in the outline.
  outline.addEventListener('keydown', event => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    const items = [...outline.querySelectorAll('.rfe-prov-go')];
    const current = items.indexOf(document.activeElement);
    if (current < 0) return;
    event.preventDefault();
    const target = items[Math.max(0, Math.min(items.length - 1, current + step))];
    target.focus();
    target.scrollIntoView({ block: 'nearest' });
  });

  function showProvider(key) {
    try {
      const providers = YAML.parseDocument(pane.text()).get('providers', true);
      const found = entriesOf(providers).find(pair => nameOf(pair) === key);
      if (found) pane.jumpTo(found.key.range[0]);
    } catch {}
  }

  // Shows only some providers: the ones in `only`, or else those matching the search.
  function enterFilter(only) {
    const { test, keys: matching, data } = search();
    if (!matching) return;
    const keys = only || (test ? matching : []);
    if (!keys.length) return;
    doc.fullText = pane.text();
    doc.filterKeys = keys;
    doc.trimmed = !only && trimBox.checked;
    const providers = {};
    for (const key of keys)
      providers[key] = doc.trimmed ? onlyMatching(data.providers[key], scopeBox.value, test) : data.providers[key];
    doc.view = 'filter';
    filterTab.disabled = false;
    matchCount.textContent = keys.length.toLocaleString();
    showTabs();
    pane.replaceText(write(data.cln !== undefined ? { cln: data.cln, providers } : { providers }, doc.format));
    doc.filteredOriginal = pane.text();
    pane.lock(doc.trimmed);
    drawOutline(keys, providers, 'filter');
    showStatus(only ? `Editing ${only[0]} — Apply to full file when done` : undefined);
  }

  function backToFull() {
    doc.view = 'full';
    pane.lock(false);
    pane.replaceText(doc.fullText);
    showTabs();
  }

  // Puts the filtered view's providers back into the full file; false if either doesn't parse.
  function applyFilter() {
    let part;
    let whole;
    try {
      part = read(pane.text(), doc.format);
    } catch {
      showStatus("Can't apply: fix the errors in the filtered view first");
      return false;
    }
    try {
      whole = read(doc.fullText, doc.format);
    } catch {
      showStatus("Can't apply: the full file doesn't parse");
      return false;
    }
    const edited = (part && part.providers) || {};
    const providers = whole.providers || (whole.providers = {});
    const removed = doc.filterKeys.filter(key => !(key in edited));
    const added = Object.keys(edited).filter(key => !doc.filterKeys.includes(key));
    removed.forEach(key => delete providers[key]);
    const merged = {};
    for (const key of Object.keys(providers)) merged[key] = key in edited ? edited[key] : providers[key];
    for (const key of added) merged[key] = edited[key];
    whole.providers = merged;
    doc.fullText = write(whole, doc.format);
    backToFull();
    const summary = [`${Object.keys(edited).length - added.length} updated`];
    if (added.length) summary.push(`${added.length} added`);
    if (removed.length) summary.push(`${removed.length} removed`);
    showStatus(`Applied: ${summary.join(', ')}`);
    return true;
  }

  function leaveFilter(apply) {
    if (doc.view !== 'filter') return true;
    if (apply) {
      if (!applyFilter()) return false;
    } else {
      const touched = !doc.trimmed && pane.text() !== doc.filteredOriginal;
      if (touched && !confirm('Leave the filtered view without applying your edits?')) return false;
      backToFull();
    }
    refreshFilterSoon();
    return true;
  }

  function showTabs() {
    const filtered = doc.view === 'filter';
    fullTab.setAttribute('aria-selected', String(!filtered));
    filterTab.setAttribute('aria-selected', String(filtered));
    applyButton.hidden = !filtered || doc.trimmed;
    const fullOnly = [queryBox, scopeBox, regexBox, trimBox, ...bundledButtons, byId('rfe-new')];
    for (const control of [...fullOnly, byId('rfe-open').parentElement]) {
      control.toggleAttribute('disabled', filtered);
      control.classList.toggle('is-disabled', filtered);
    }
  }

  filterTab.addEventListener('click', () => {
    if (doc.view !== 'filter') enterFilter();
  });
  fullTab.addEventListener('click', () => leaveFilter(false));
  applyButton.addEventListener('click', () => leaveFilter(true));
  queryBox.addEventListener('input', refreshFilterSoon);
  scopeBox.addEventListener('change', refreshFilterSoon);
  regexBox.addEventListener('change', refreshFilterSoon);
  queryBox.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !filterTab.disabled) filterTab.click();
  });

  // The draft also keeps the file as opened, when both fit, so patches still work after a reload.
  function saveDraft() {
    try {
      const text = wholeText();
      if (text.length > DRAFT_LIMIT) return;
      const draft = { format: doc.format, text, name: doc.fileName };
      if (doc.loadedText != null && text.length + doc.loadedText.length <= DRAFT_LIMIT) {
        draft.base = doc.loadedText;
        draft.baseFormat = doc.loadedFormat;
      }
      localStorage.setItem(DRAFT_STORAGE, JSON.stringify(draft));
    } catch {}
  }
  let draftDelay = 0;
  function saveDraftSoon() {
    clearTimeout(draftDelay);
    draftDelay = setTimeout(saveDraft, 800);
  }

  const knownFormat = format => (format === 'yaml' ? 'yaml' : 'json');
  try {
    const draft = JSON.parse(localStorage.getItem(DRAFT_STORAGE) || 'null');
    if (draft && draft.text) {
      useFormat(knownFormat(draft.format));
      doc.fileName = draft.name || doc.fileName;
      if (typeof draft.base === 'string') {
        doc.loadedText = draft.base;
        doc.loadedFormat = knownFormat(draft.baseFormat);
      }
      pane.replaceText(draft.text);
      showStatus('Restored your last draft');
    }
  } catch {}

  const asked = new URLSearchParams(location.search).get('q');
  if (asked) queryBox.value = asked;
  refreshFilterSoon();
})();

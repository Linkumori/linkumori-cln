/*
 * Linkumori — tools/rules-editor/code-editor.js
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
 * Linkumori code editor: a small, dependency-free editor for JSON and YAML rule files.
 *
 * Editing itself is left to a native <textarea> (typing, selection, undo, IME and
 * screen readers all keep working). The textarea's text is invisible; underneath it
 * a painted copy of the same lines shows syntax colours, lint marks and search hits.
 * Only the rows on screen are painted, so very long rule files stay quick.
 * Exposes window.LinkumoriTextPane.mount().
 *
 * The same file is used by rules-editor.html on the website branch and by
 * tools/rules-editor/ on main. Keep the two copies identical.
 */
(() => {
  'use strict';

  const ROW = 20; // px per line
  const TOP_GAP = 6;
  const SIDE_GAP = 12;
  const EXTRA_ROWS = 8; // painted above and below the visible rows
  const LONGEST_PAINTED_LINE = 20000;
  const SEARCH_LIMIT = 20000;

  // [selector, declarations]; joined into one stylesheet on first use.
  const STYLE_RULES = [
    [
      '.rfe',
      'position: relative; display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--bg); color: var(--code-text, var(--text));'
    ],
    ['.rfe-main', 'position: relative; flex: 1; display: flex; min-height: 0;'],
    [
      '.rfe-margin',
      'position: relative; flex: none; overflow: hidden; background: var(--bg-alt); border-right: 1px solid var(--line-soft);'
    ],
    ['.rfe-margin-rows', 'position: absolute; left: 0; right: 0; top: 0; will-change: transform;'],
    [
      '.rfe-no',
      `height: ${ROW}px; padding: 0 10px 0 14px; text-align: right; font: 12px/${ROW}px var(--mono); color: var(--text-3); font-variant-numeric: tabular-nums; position: relative;`
    ],
    ['.rfe-no.now', 'color: var(--text);'],
    ['.rfe-no.bad, .rfe-no.iffy', 'cursor: help;'],
    [
      '.rfe-no.bad::before, .rfe-no.iffy::before',
      'content: ""; position: absolute; left: 4px; top: 7px; width: 6px; height: 6px; border-radius: 50%;'
    ],
    ['.rfe-no.bad::before', 'background: var(--strike);'],
    ['.rfe-no.iffy::before', 'background: var(--warn);'],
    ['.rfe-text', 'position: relative; flex: 1; min-width: 0; overflow: hidden;'],
    ['.rfe-paint', 'position: absolute; inset: 0; overflow: hidden; pointer-events: none;'],
    ['.rfe-rows', 'position: absolute; left: 0; top: 0; min-width: 100%; will-change: transform;'],
    [
      '.rfe .rfe-row, .rfe textarea.rfe-field',
      `font-family: var(--mono); font-size: 13px; line-height: ${ROW}px; font-variant-ligatures: none; letter-spacing: 0; tab-size: 2; -moz-tab-size: 2; white-space: pre;`
    ],
    ['.rfe-row', `height: ${ROW}px; padding: 0 ${SIDE_GAP}px;`],
    ['.rfe-row.now', 'background: color-mix(in srgb, var(--blue) 7%, transparent);'],
    ['.rfe-row.bad', 'background: color-mix(in srgb, var(--strike) 9%, transparent);'],
    ['.rfe-row.iffy', 'background: color-mix(in srgb, var(--warn) 9%, transparent);'],
    [
      '.rfe textarea.rfe-field, .rfe textarea.rfe-field:focus, .rfe textarea.rfe-field:hover',
      `position: absolute; inset: 0; display: block; width: 100%; height: 100%; min-height: 0; max-width: none; margin: 0; border: 0; border-radius: 0; padding: ${TOP_GAP}px ${SIDE_GAP}px; resize: none; outline: none; box-shadow: none; overflow: auto; background: transparent; color: transparent; caret-color: var(--text); -webkit-text-fill-color: transparent; transition: none;`
    ],
    [
      '.rfe textarea.rfe-field::selection',
      'background: color-mix(in srgb, var(--blue) 30%, transparent); color: transparent; -webkit-text-fill-color: transparent;'
    ],
    ['.rfe textarea.rfe-field:read-only', 'caret-color: transparent;'],
    ['.rfe .k-key', 'color: var(--code-key);'],
    ['.rfe .k-str', 'color: var(--code-str);'],
    ['.rfe .k-num', 'color: var(--code-num);'],
    ['.rfe .k-lit', 'color: var(--code-lit);'],
    ['.rfe .k-note', 'color: var(--text-3);'],
    ['.rfe .k-punct', 'color: var(--text-2);'],
    ['.rfe .hl-filter', 'background: color-mix(in srgb, var(--warn) 28%, transparent); border-radius: 2px;'],
    [
      '.rfe .hl-hit',
      'background: color-mix(in srgb, var(--warn) 30%, transparent); outline: 1px solid color-mix(in srgb, var(--warn) 55%, transparent);'
    ],
    [
      '.rfe .hl-hit-now',
      'background: color-mix(in srgb, var(--blue) 40%, transparent); outline: 1px solid var(--blue);'
    ],
    [
      '.rfe .sq-err',
      'text-decoration: underline wavy var(--strike); text-decoration-skip-ink: none; text-underline-offset: 3px;'
    ],
    [
      '.rfe .sq-warn',
      'text-decoration: underline wavy var(--warn); text-decoration-skip-ink: none; text-underline-offset: 3px;'
    ],
    [
      '.rfe-search',
      'display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 6px 8px; background: var(--bg-alt); border-bottom: 1px solid var(--line); font: 13px/1.3 var(--font);'
    ],
    ['.rfe-search[hidden]', 'display: none;'],
    [
      '.rfe-search input',
      'flex: 1 1 160px; min-width: 0; font: 13px/1.3 var(--mono); padding: 5px 8px; color: var(--text); background: var(--field-bg); border: 1px solid var(--field-line); border-radius: 6px;'
    ],
    ['.rfe-search input:focus', 'outline: none; border-color: var(--blue);'],
    [
      '.rfe-search button',
      'font: 13px/1 var(--font); padding: 6px 10px; color: var(--text); background: var(--tile); border: 1px solid var(--line); border-radius: 6px; cursor: pointer;'
    ],
    ['.rfe-search button:hover', 'border-color: var(--link); color: var(--link);'],
    [
      '.rfe-search label',
      'display: inline-flex; gap: 4px; align-items: center; color: var(--text-2); cursor: pointer;'
    ],
    ['.rfe-hits', 'color: var(--text-2); min-width: 70px; font-variant-numeric: tabular-nums;']
  ];

  function addStyles() {
    if (document.getElementById('rfe-style')) return;
    const sheet = document.createElement('style');
    sheet.id = 'rfe-style';
    sheet.textContent = STYLE_RULES.map(([selector, rules]) => `${selector} { ${rules} }`).join('\n');
    document.head.append(sheet);
  }

  // A token is [start, end, kind]; kinds: key, str, num, lit, note (comment), punct.
  const JSON_TOKEN = /"(?:[^"\\]|\\.)*"?|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\b(?:true|false|null)\b|[{}[\],:]/g;

  function jsonTokens(line) {
    const found = [];
    JSON_TOKEN.lastIndex = 0;
    for (let hit; (hit = JSON_TOKEN.exec(line)); ) {
      const first = hit[0][0];
      let kind = 'punct';
      if (first === '"') kind = /^\s*:/.test(line.slice(JSON_TOKEN.lastIndex)) ? 'key' : 'str';
      else if (first === '-' || (first >= '0' && first <= '9')) kind = 'num';
      else if (first >= 'a' && first <= 'z') kind = 'lit';
      found.push([hit.index, JSON_TOKEN.lastIndex, kind]);
    }
    return found;
  }

  const YAML_KEY = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s#'"[\]{},|>][^\n]*?)\s*:(?=\s|$)/;
  const YAML_WORD = /^(?:true|false|null|~|yes|no|on|off)$/i;
  const YAML_NUMBER = /^[-+]?(?:\d[\d_]*(?:\.\d*)?(?:e[-+]?\d+)?|\.\d+|\.inf|\.nan|0x[0-9a-f]+|0o[0-7]+)$/i;
  const YAML_FLOW = /"(?:[^"\\]|\\.)*"?|'(?:[^']|'')*'?|[[\]{},:]|[^[\]{},:"'\s][^[\]{},]*/g;

  // Where a quoted string starting at `at` ends ('' escapes a single quote, \ escapes in double quotes).
  function closingQuote(line, at) {
    const quote = line[at];
    let pos = at + 1;
    while (pos < line.length) {
      if (quote === '"' && line[pos] === '\\') pos += 2;
      else if (line[pos] !== quote) pos++;
      else if (quote === "'" && line[pos + 1] === "'") pos += 2;
      else return pos + 1;
    }
    return line.length;
  }

  const skipSpaces = (line, pos) => {
    while (line[pos] === ' ') pos++;
    return pos;
  };

  function yamlTokens(line) {
    const found = [];
    const end = line.length;
    let pos = skipSpaces(line, 0);
    if (pos >= end) return found;
    if (line[pos] === '#') return [[pos, end, 'note']];
    if (pos === 0 && (line.startsWith('---') || line.startsWith('...'))) return [[0, end, 'punct']];
    while (line[pos] === '-' && (pos + 1 === end || line[pos + 1] === ' ')) {
      found.push([pos, pos + 1, 'punct']);
      pos = skipSpaces(line, pos + 1);
    }
    const key = YAML_KEY.exec(line.slice(pos));
    if (key) {
      const colon = pos + key[0].length - 1;
      found.push([pos, pos + key[1].length, 'key'], [colon, colon + 1, 'punct']);
      pos = colon + 1;
    }
    yamlValueTokens(line, pos, found);
    return found;
  }

  const scalarKind = (text, wordsFirst) =>
    wordsFirst
      ? YAML_WORD.test(text)
        ? 'lit'
        : YAML_NUMBER.test(text)
          ? 'num'
          : 'str'
      : YAML_NUMBER.test(text)
        ? 'num'
        : YAML_WORD.test(text)
          ? 'lit'
          : 'str';

  function yamlValueTokens(line, from, found) {
    const end = line.length;
    const pos = skipSpaces(line, from);
    if (pos >= end) return;
    const first = line[pos];
    if (first === '#') {
      found.push([pos, end, 'note']);
    } else if (first === '"' || first === "'") {
      const close = closingQuote(line, pos);
      found.push([pos, close, 'str']);
      const hash = line.indexOf('#', close);
      if (hash >= 0 && /^\s*$/.test(line.slice(close, hash))) found.push([hash, end, 'note']);
    } else if (first === '|' || first === '>') {
      found.push([pos, end, 'punct']);
    } else if (first === '&' || first === '*' || first === '!') {
      // Anchor, alias or tag, then whatever value follows it.
      const space = line.indexOf(' ', pos);
      const stop = space < 0 ? end : space;
      found.push([pos, stop, 'lit']);
      yamlValueTokens(line, stop, found);
    } else if (first === '[' || first === '{') {
      YAML_FLOW.lastIndex = pos;
      for (let hit; (hit = YAML_FLOW.exec(line)); ) {
        const text = hit[0].trimEnd();
        if (/^[[\]{},:]$/.test(text)) found.push([hit.index, hit.index + 1, 'punct']);
        else if (text) found.push([hit.index, hit.index + text.length, scalarKind(text, false)]);
      }
    } else {
      const comment = line.indexOf(' #', pos);
      const stop = comment < 0 ? end : comment;
      const text = line.slice(pos, stop).trimEnd();
      found.push([pos, pos + text.length, scalarKind(text, true)]);
      if (stop < end) found.push([stop + 1, end, 'note']);
    }
  }

  const LEXERS = { json: jsonTokens, yaml: yamlTokens };
  const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
  const safe = text => text.replace(/[&<>]/g, char => ENTITIES[char]);

  // One line as HTML: the text is cut wherever a token or mark starts or ends,
  // and each piece gets the classes of the token and marks covering it.
  function paintLine(text, tokens, marks) {
    if (!tokens.length && !marks.length) return safe(text);
    const cuts = new Set([0, text.length]);
    tokens.forEach(([start, stop]) => cuts.add(start).add(stop));
    marks.forEach(([start, stop]) => cuts.add(Math.max(0, start)).add(Math.min(text.length, stop)));
    const edges = [...cuts].sort((a, b) => a - b);
    let html = '';
    let next = 0;
    for (let k = 1; k < edges.length; k++) {
      const from = edges[k - 1];
      const to = edges[k];
      if (from >= to) continue;
      while (next < tokens.length && tokens[next][1] <= from) next++;
      const classes = [];
      if (next < tokens.length && tokens[next][0] <= from) classes.push(`k-${tokens[next][2]}`);
      for (const [start, stop, name] of marks) if (start <= from && stop >= to) classes.push(name);
      const piece = safe(text.slice(from, to));
      html += classes.length ? `<span class="${classes.join(' ')}">${piece}</span>` : piece;
    }
    return html;
  }

  const SKELETON = `
      <div class="rfe-search" hidden role="search">
        <input type="text" spellcheck="false" autocomplete="off" placeholder="Find" aria-label="Find in file">
        <label><input type="checkbox" class="rfe-case"> Match case</label>
        <span class="rfe-hits" aria-live="polite"></span>
        <button type="button" class="rfe-up" aria-label="Previous match">↑</button>
        <button type="button" class="rfe-down" aria-label="Next match">↓</button>
        <button type="button" class="rfe-shut" aria-label="Close find">Esc</button>
      </div>
      <div class="rfe-main">
        <div class="rfe-margin" aria-hidden="true"><div class="rfe-margin-rows"></div></div>
        <div class="rfe-text">
          <div class="rfe-paint" aria-hidden="true"><div class="rfe-rows"></div></div>
          <textarea class="rfe-field" wrap="off" spellcheck="false" autocomplete="off" autocapitalize="off" autocorrect="off"></textarea>
        </div>
      </div>`;

  function mount({ parent, doc = '', language = 'json', readOnly = false, lint, onChange, label = 'Rule file' }) {
    addStyles();
    const root = document.createElement('div');
    root.className = 'rfe';
    root.innerHTML = SKELETON;
    parent.append(root);
    const part = selector => root.querySelector(selector);
    const field = part('.rfe-field');
    const rows = part('.rfe-rows');
    const margin = part('.rfe-margin');
    const marginRows = part('.rfe-margin-rows');
    const searchBar = part('.rfe-search');
    const searchBox = part('.rfe-search input');
    const caseBox = part('.rfe-case');
    const hitCount = part('.rfe-hits');
    field.setAttribute('aria-label', label);
    field.value = doc;
    field.readOnly = readOnly;

    let mode = language;
    let starts = [0]; // offset where each line begins
    let problems = [];
    let problemsByLine = new Map();
    let filter = '';
    let search = { query: '', hits: [], at: -1 };
    let caretLine = 0;
    let pending = 0;
    let tabLeaves = false; // after Escape, Tab moves focus instead of indenting

    const lineEnd = (index, length = field.value.length) =>
      index + 1 < starts.length ? starts[index + 1] - 1 : length;

    function findLineStarts() {
      const text = field.value;
      const found = [0];
      for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) found.push(at + 1);
      starts = found;
      margin.style.width = `${String(found.length).length * 8 + 30}px`;
    }

    function lineOf(offset) {
      let low = 0;
      let high = starts.length - 1;
      while (low < high) {
        const middle = (low + high + 1) >> 1;
        if (starts[middle] <= offset) low = middle;
        else high = middle - 1;
      }
      return low;
    }

    function groupProblems() {
      problemsByLine = new Map();
      const weight = { error: 2, warning: 1 };
      for (const problem of problems) {
        const line = lineOf(problem.from);
        const group = problemsByLine.get(line) || { sev: 'warning', msgs: [], ranges: [] };
        if (weight[problem.severity] > weight[group.sev]) group.sev = problem.severity;
        group.msgs.push(problem.message);
        const from = problem.from - starts[line];
        const to = Math.max(from + 1, Math.min(problem.to, lineEnd(line)) - starts[line]);
        group.ranges.push([from, to, problem.severity === 'error' ? 'sq-err' : 'sq-warn']);
        problemsByLine.set(line, group);
      }
    }

    // Every place `needle` occurs in `haystack`, without overlaps.
    function* occurrences(haystack, needle) {
      for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) yield at;
    }

    function paint() {
      pending = 0;
      const text = field.value;
      const { scrollTop: top, scrollLeft: left, clientHeight: height } = field;
      const first = Math.max(0, Math.floor((top - TOP_GAP) / ROW) - EXTRA_ROWS);
      const last = Math.min(starts.length - 1, Math.ceil((top + height - TOP_GAP) / ROW) + EXTRA_ROWS);
      const lex = LEXERS[mode] || (() => []);
      const filterWord = filter.toLowerCase();
      const matchCase = caseBox.checked;
      const searchWord = search.query && (matchCase ? search.query : search.query.toLowerCase());
      const currentHit = search.at >= 0 ? search.hits[search.at] : -1;
      let lineHtml = '';
      let numberHtml = '';
      for (let index = first; index <= last; index++) {
        const line = text.slice(starts[index], lineEnd(index, text.length));
        const issue = problemsByLine.get(index);
        let tokens = [];
        const marks = [];
        if (line.length <= LONGEST_PAINTED_LINE) {
          tokens = lex(line);
          if (filterWord)
            for (const at of occurrences(line.toLowerCase(), filterWord))
              marks.push([at, at + filterWord.length, 'hl-filter']);
          if (searchWord)
            for (const at of occurrences(matchCase ? line : line.toLowerCase(), searchWord))
              marks.push([at, at + searchWord.length, starts[index] + at === currentHit ? 'hl-hit-now' : 'hl-hit']);
          if (issue) marks.push(...issue.ranges);
        }
        const tone = issue ? (issue.sev === 'error' ? 'bad' : 'iffy') : '';
        const rowClass = tone ? `rfe-row ${tone}` : index === caretLine ? 'rfe-row now' : 'rfe-row';
        lineHtml += `<div class="${rowClass}">${paintLine(line, tokens, marks) || ' '}</div>`;
        const numberClass = ['rfe-no', index === caretLine && 'now', tone].filter(Boolean).join(' ');
        const tip = issue ? ` title="${safe(issue.msgs.join('\n')).replace(/"/g, '&quot;')}"` : '';
        numberHtml += `<div class="${numberClass}"${tip}>${index + 1}</div>`;
      }
      const offset = TOP_GAP + first * ROW - top;
      rows.style.transform = `translate(${-left}px, ${offset}px)`;
      rows.innerHTML = lineHtml;
      marginRows.style.transform = `translateY(${offset}px)`;
      marginRows.innerHTML = numberHtml;
    }
    const repaint = () => {
      if (!pending) pending = requestAnimationFrame(paint);
    };

    // Clicking a line number selects that line.
    margin.style.pointerEvents = 'auto';
    margin.addEventListener('click', event => {
      const number = event.target.closest('.rfe-no');
      if (!number) return;
      const index = Number(number.textContent) - 1;
      field.focus();
      field.setSelectionRange(starts[index], index + 1 < starts.length ? starts[index + 1] : field.value.length);
    });

    let lintDelay = 0;
    function lintNow() {
      clearTimeout(lintDelay);
      if (!lint) return;
      problems = lint(field.value) || [];
      groupProblems();
      repaint();
    }
    const lintSoon = () => {
      clearTimeout(lintDelay);
      lintDelay = setTimeout(lintNow, 400);
    };

    function textChanged() {
      findLineStarts();
      if (problems.length) {
        problems = [];
        problemsByLine = new Map();
      }
      if (search.query) runSearch(false);
      followCaret();
      repaint();
      lintSoon();
      if (onChange) onChange();
    }

    function followCaret() {
      const line = lineOf(field.selectionStart);
      if (line === caretLine) return;
      caretLine = line;
      repaint();
    }

    // Types text as if from the keyboard, so the browser's undo history keeps it.
    function type(text) {
      if (document.execCommand('insertText', false, text)) return;
      field.setRangeText(text, field.selectionStart, field.selectionEnd, 'end');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function shiftLines(outward) {
      const value = field.value;
      const { selectionStart: start, selectionEnd: stop } = field;
      const from = value.lastIndexOf('\n', start - 1) + 1;
      const newline = value.indexOf('\n', stop > start && value[stop - 1] === '\n' ? stop - 1 : stop);
      const to = newline === -1 ? value.length : newline;
      const shifted = value
        .slice(from, to)
        .split('\n')
        .map(line => (outward ? line.replace(/^ {1,2}/, '') : `  ${line}`))
        .join('\n');
      field.setSelectionRange(from, to);
      type(shifted);
      field.setSelectionRange(from, from + shifted.length);
    }

    function newLine() {
      const value = field.value;
      const caret = field.selectionStart;
      const before = value.slice(value.lastIndexOf('\n', caret - 1) + 1, caret);
      let indent = /^\s*/.exec(before)[0];
      const trimmed = before.trimEnd();
      const opens = /[{[]$/.test(trimmed) || (mode === 'yaml' && /:$/.test(trimmed));
      if (mode === 'yaml' && /^\s*- /.test(before) && !opens) indent += '  ';
      if (!opens) {
        type(`\n${indent}`);
        return;
      }
      const after = value[field.selectionEnd];
      const pair = (trimmed.endsWith('{') && after === '}') || (trimmed.endsWith('[') && after === ']');
      type(`\n${indent}  ${pair ? `\n${indent}` : ''}`);
      if (pair) {
        const back = field.selectionStart - indent.length - 1;
        field.setSelectionRange(back, back);
      }
    }

    field.addEventListener('keydown', event => {
      const command = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      if (command && !event.altKey && key === 'f') {
        event.preventDefault();
        openSearch();
      } else if (event.key === 'Escape') {
        tabLeaves = true;
        if (!searchBar.hidden) closeSearch(false);
      } else if (event.key === 'F3' || (command && key === 'g')) {
        event.preventDefault();
        stepSearch(event.shiftKey ? -1 : 1);
      } else if (field.readOnly) {
        // nothing else applies to a read-only file
      } else if (event.key === 'Tab' && !command && !event.altKey) {
        if (tabLeaves) {
          tabLeaves = false;
          return;
        }
        event.preventDefault();
        const severalLines = field.value.slice(field.selectionStart, field.selectionEnd).includes('\n');
        if (event.shiftKey || severalLines) shiftLines(event.shiftKey);
        else type('  ');
      } else {
        tabLeaves = false;
        if (event.key === 'Enter' && !command && !event.altKey && !event.isComposing) {
          event.preventDefault();
          newLine();
        }
      }
    });
    field.addEventListener('input', textChanged);
    field.addEventListener('scroll', repaint, { passive: true });
    document.addEventListener('selectionchange', () => {
      if (document.activeElement === field) followCaret();
    });
    field.addEventListener('click', followCaret);
    field.addEventListener('keyup', followCaret);
    new ResizeObserver(repaint).observe(field);

    // Finds every hit; with `nearCaret`, the current hit becomes the first one after the caret.
    function runSearch(nearCaret = true) {
      const query = searchBox.value;
      search.query = query;
      search.hits = [];
      if (!query) {
        search.at = -1;
        hitCount.textContent = '';
        repaint();
        return;
      }
      const matchCase = caseBox.checked;
      const haystack = matchCase ? field.value : field.value.toLowerCase();
      for (const at of occurrences(haystack, matchCase ? query : query.toLowerCase())) {
        if (search.hits.length >= SEARCH_LIMIT) break;
        search.hits.push(at);
      }
      if (nearCaret) {
        const after = search.hits.findIndex(at => at >= field.selectionStart);
        search.at = search.hits.length ? Math.max(after, 0) : -1;
      } else if (search.at >= search.hits.length) search.at = search.hits.length - 1;
      showHitCount();
      repaint();
    }

    function showHitCount() {
      const total = search.hits.length;
      hitCount.textContent = total
        ? `${search.at + 1} of ${total.toLocaleString()}${total >= SEARCH_LIMIT ? '+' : ''}`
        : 'No matches';
    }

    function showCurrentHit() {
      if (search.at < 0) return;
      const at = search.hits[search.at];
      scrollTo(at, 'center', search.query.length);
      field.setSelectionRange(at, at + search.query.length);
      showHitCount();
      repaint();
    }

    function stepSearch(direction) {
      const total = search.hits.length;
      if (!total) return;
      search.at = (search.at + direction + total) % total;
      showCurrentHit();
    }

    function openSearch() {
      searchBar.hidden = false;
      const selected = field.value.slice(field.selectionStart, field.selectionEnd);
      if (selected && !selected.includes('\n')) searchBox.value = selected;
      searchBox.focus();
      searchBox.select();
      runSearch();
      repaint();
    }

    function closeSearch(refocus = true) {
      searchBar.hidden = true;
      search = { query: '', hits: [], at: -1 };
      repaint();
      if (refocus) field.focus();
    }

    const searchAgain = () => {
      runSearch();
      showCurrentHit();
    };
    searchBox.addEventListener('input', searchAgain);
    caseBox.addEventListener('change', searchAgain);
    searchBox.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        stepSearch(event.shiftKey ? -1 : 1);
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        closeSearch();
      }
    });
    part('.rfe-down').addEventListener('click', () => stepSearch(1));
    part('.rfe-up').addEventListener('click', () => stepSearch(-1));
    part('.rfe-shut').addEventListener('click', () => closeSearch());

    let glyphWidth = 0;
    function charWidth() {
      if (glyphWidth) return glyphWidth;
      const sample = document.createElement('span');
      sample.className = 'rfe-row';
      sample.style.cssText = 'position:absolute;visibility:hidden;padding:0;height:auto';
      sample.textContent = 'x'.repeat(100);
      rows.append(sample);
      glyphWidth = sample.getBoundingClientRect().width / 100 || 7.8;
      sample.remove();
      return glyphWidth;
    }
    document.fonts?.ready.then(() => {
      glyphWidth = 0;
    });

    function scrollTo(offset, where = 'top', length = 0) {
      const line = lineOf(offset);
      const y = TOP_GAP + line * ROW;
      field.scrollTop = Math.max(0, where === 'center' ? y - field.clientHeight / 2 : y - 2 * ROW);
      const width = charWidth();
      const x = (offset - starts[line]) * width;
      const right = x + Math.max(length, 1) * width + SIDE_GAP * 2;
      const visible = field.clientWidth;
      if (x < field.scrollLeft) field.scrollLeft = Math.max(0, x - 6 * width);
      else if (right > field.scrollLeft + visible) field.scrollLeft = Math.max(0, right - visible + 6 * width);
      repaint();
    }

    findLineStarts();
    repaint();
    if (lint) lintDelay = setTimeout(lintNow, 0);

    return {
      element: root,
      input: field,
      text: () => field.value,
      replaceText(text) {
        field.value = text;
        field.setSelectionRange(0, 0);
        field.scrollTop = 0;
        field.scrollLeft = 0;
        textChanged();
        lintNow();
      },
      useLanguage(name) {
        mode = name;
        repaint();
      },
      lock(locked) {
        field.readOnly = locked;
      },
      locked: () => field.readOnly,
      markAll(text) {
        filter = text || '';
        repaint();
      },
      jumpTo(offset) {
        field.focus({ preventScroll: true });
        field.setSelectionRange(offset, offset);
        field.scrollLeft = 0;
        scrollTo(offset);
        followCaret();
      },
      lineNumberAt: offset => lineOf(Math.min(offset, field.value.length)) + 1,
      lineTotal: () => starts.length,
      openSearch,
      lintNow,
      focus: () => field.focus(),
      remove() {
        root.remove();
      }
    };
  }

  window.LinkumoriTextPane = { mount };
})();

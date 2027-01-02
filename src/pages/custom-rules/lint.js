/*
 * Linkumori — src/pages/custom-rules/lint.js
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
 * The provider linter and its panel under the JSON editor.
 *
 * The linter reports every problem at once (saving stops at the first).
 * The panel can be collapsed (remembered across visits) and its warnings
 * cleared. Errors cannot be cleared because saving rejects them. Cleared
 * warnings stay hidden for the current provider until restored.
 */

import { STARTER_PATTERNS } from './json-fields.js';
import {
  LISTS_TAKING_OBJECTS,
  FIELDS_OF_PROVIDER,
  namesOfEntry,
  textOfEntry,
  isRemoveparamLine,
  normalizeHostHintsValue,
  asPatternList,
  entryProblem
} from './rule-syntax.js';
import { state } from './state.js';
import {
  LINT_FOLDED_KEY,
  byId,
  escapeHtml,
  numberForReader,
  i18n,
  isRecordObject,
  storedFlag,
  setHTMLContent,
  storeFlag
} from './utils.js';

let lastLint = { key: null, problems: null };
let panelCollapsed = storedFlag(LINT_FOLDED_KEY);
let clearedWarnings = { provider: null, messages: new Set() };

const report = (problems, label) => problem =>
  problems.push({ severity: problem.severity, message: `${label}: ${problem.message}` });

function rawRuleTargets(rawRules, label) {
  const targets = [];
  const names = new Set();
  for (const entry of rawRules) {
    if (textOfEntry(entry).trim().startsWith('@@')) continue;
    const entryNames = namesOfEntry(entry);
    if (entryNames.some(name => names.has(name))) continue;
    if (entryProblem({ rawRules: [entry] }, label)) continue;
    entryNames.forEach(name => names.add(name));
    targets.push(entry);
  }
  return targets;
}

export function lintProvider(provider, providerName = '') {
  const label = providerName || 'Provider';
  const problems = [];
  const error = message => problems.push({ severity: 'error', message });
  const warning = message => problems.push({ severity: 'warning', message });
  if (!isRecordObject(provider)) {
    error(i18n('editor_syntax_provider_not_object', label));
    return problems;
  }

  const base = {};
  for (const key of Object.keys(provider)) {
    if (!FIELDS_OF_PROVIDER.includes(key)) error(i18n('editor_syntax_unknown_field', label, key));
    else if (!LISTS_TAKING_OBJECTS.includes(key)) base[key] = provider[key];
  }
  const baseProblem = entryProblem(base, label);
  if (baseProblem) error(baseProblem);
  const hasRegexPattern = typeof provider.regexPattern === 'string' && provider.regexPattern.trim() !== '';
  if (!hasRegexPattern && asPatternList(provider.domainPatterns).length === 0) {
    error(i18n('editor_pattern_required'));
  }
  if (hasRegexPattern) {
    try {
      new RegExp(provider.regexPattern);
    } catch (regexError) {
      error(i18n('editor_invalid_regex_pattern', regexError.message));
    }
    if (!normalizeHostHintsValue(provider.hostHints)) {
      warning(i18n('editor_lint_no_host_hints', label));
    }
  }

  const probeBase = baseProblem ? {} : base;
  const targets = rawRuleTargets(Array.isArray(provider.rawRules) ? provider.rawRules : [], label);
  const firstSeen = new Map();
  for (const list of LISTS_TAKING_OBJECTS) {
    const entries = provider[list];
    if (entries === undefined) continue;
    if (!Array.isArray(entries)) {
      error(i18n('editor_syntax_list_not_array', label, list));
      continue;
    }
    const seenEntries = new Set();
    entries.forEach((entry, index) => {
      const here = `${list}[${index}]`;
      const text = textOfEntry(entry);
      const names = namesOfEntry(entry);
      const context =
        list === 'rawRules' && text.trim().startsWith('@@')
          ? targets.filter(rule => rule !== entry && !namesOfEntry(rule).some(name => names.includes(name)))
          : [];
      const problem = entryProblem({ ...probeBase, [list]: [...context, entry] }, label);
      if (problem) error(problem.split(`${list}[${context.length}]`).join(here));

      for (const name of names) {
        if (firstSeen.has(name)) {
          error(i18n('editor_syntax_rule_id_reused', label, name, here, firstSeen.get(name)));
        } else {
          firstSeen.set(name, here);
        }
      }

      const key = JSON.stringify(entry);
      if (seenEntries.has(key)) warning(i18n('editor_lint_duplicate_entry', here, text || key));
      seenEntries.add(key);
      if (STARTER_PATTERNS.has(text)) {
        warning(i18n('editor_lint_placeholder', here, text));
      } else if (text.trim() === '(?!)') {
        warning(i18n('editor_lint_never_matches', here));
      }
    });
  }

  for (const problem of LinkumoriRuleFormat.findProviderProblems(provider, label)) {
    if (problem.code === 'exceptionRegex') {
      const index = Number(/\.exceptions\[(\d+)\]$/.exec(problem.args[0])?.[1]);
      if (isRecordObject(provider.exceptions?.[index])) continue;
    }
    const key = `editor_cln_${problem.code.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`)}`;
    const text = i18n(key, ...problem.args);
    problems.push({ severity: problem.severity, message: text && text !== key ? text : problem.message });
  }

  LinkumoriIdentity.idAndTextClashes(provider, isRemoveparamLine).forEach(report(problems, label));
  LinkumoriIdentity.orderWarnings(provider, isRemoveparamLine).forEach(report(problems, label));
  return problems;
}

export function problemsInText(jsonText) {
  const key = `${state.currentProvider || ''}\u0000${jsonText}`;
  if (lastLint.key !== key) {
    let problems = null;
    try {
      problems = lintProvider(JSON.parse(jsonText), state.currentProvider || '');
    } catch (_) {}
    lastLint = { key, problems };
  }
  return lastLint.problems;
}

export function forgetEditorLint() {
  lastLint = { key: null, problems: null };
}

function clearedForProvider() {
  const provider = state.currentProvider || '';
  if (clearedWarnings.provider !== provider) clearedWarnings = { provider, messages: new Set() };
  return clearedWarnings.messages;
}

function handleLintClick(event) {
  const button = event.target.closest('[data-lint-action]');
  const jsonEditor = byId('lk-code-editor');
  if (!button || !jsonEditor) return;
  const action = button.dataset.lintAction;
  if (action === 'toggle') {
    panelCollapsed = !panelCollapsed;
    storeFlag(LINT_FOLDED_KEY, panelCollapsed);
  } else if (action === 'clear') {
    const cleared = clearedForProvider();
    for (const problem of problemsInText(jsonEditor.value) || []) {
      if (problem.severity === 'warning') cleared.add(problem.message);
    }
  } else if (action === 'restore') {
    clearedForProvider().clear();
  }
  drawLintPanel(jsonEditor.value);
  (
    document.querySelector(`#code-lint [data-lint-action="${action}"]`) ||
    document.querySelector('#code-lint [data-lint-action="toggle"]')
  )?.focus();
}

const actionButton = (action, key, extra = '') =>
  `<button type="button" class="json-lint-action" data-lint-action="${action}"${extra}>${i18n(key)}</button>`;

export function drawLintPanel(jsonText) {
  const container = byId('code-lint');
  if (!container) return;
  if (!container.dataset.lintBound) {
    container.addEventListener('click', handleLintClick);
    container.dataset.lintBound = 'true';
  }
  const allProblems = problemsInText(jsonText);
  if (!allProblems) {
    container.hidden = true;
    setHTMLContent(container, '');
    return;
  }
  const cleared = clearedForProvider();
  const problems = allProblems.filter(problem => problem.severity === 'error' || !cleared.has(problem.message));
  const clearedCount = allProblems.length - problems.length;
  const errorCount = problems.filter(problem => problem.severity === 'error').length;
  const warningCount = problems.length - errorCount;

  const summary = [];
  if (problems.length > 0) {
    summary.push(i18n('editor_lint_summary', numberForReader(errorCount), numberForReader(warningCount)));
  } else if (clearedCount === 0) {
    summary.push(i18n('editor_lint_clean'));
  }
  if (clearedCount > 0) summary.push(i18n('editor_lint_cleared_count', numberForReader(clearedCount)));

  const items = problems
    .map(
      problem => `
        <li class="json-lint-item json-lint-${problem.severity}">
            <span class="json-lint-badge">${i18n(problem.severity === 'error' ? 'label_error' : 'editor_lint_warning')}</span>
            <span class="json-lint-message">${escapeHtml(problem.message)}</span>
        </li>
    `
    )
    .join('');
  const actions = [];
  if (warningCount > 0) actions.push(actionButton('clear', 'editor_lint_clear_warnings'));
  if (clearedCount > 0) actions.push(actionButton('restore', 'editor_lint_restore_warnings'));
  if (items) {
    actions.push(
      actionButton(
        'toggle',
        panelCollapsed ? 'editor_lint_show' : 'editor_lint_hide',
        ` aria-expanded="${panelCollapsed ? 'false' : 'true'}" aria-controls="json-lint-list"`
      )
    );
  }
  container.hidden = false;
  container.dataset.state = errorCount > 0 ? 'error' : warningCount > 0 ? 'warning' : 'clean';
  container.dataset.collapsed = panelCollapsed ? 'true' : 'false';
  setHTMLContent(
    container,
    `
        <div class="json-lint-header">
            <span class="json-lint-title">${i18n('editor_lint_title')}</span>
            <span class="json-lint-summary">${escapeHtml(summary.join(' · '))}</span>
            ${actions.length ? `<span class="json-lint-actions">${actions.join('')}</span>` : ''}
        </div>
        ${items ? `<ul class="json-lint-list" id="json-lint-list"${panelCollapsed ? ' hidden' : ''}>${items}</ul>` : ''}
    `
  );
}

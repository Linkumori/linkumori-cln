/*
 * Linkumori — src/pages/custom-rules/json-fields.js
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
 * The JSON editor's helpers: provider skeletons, the field buttons that add
 * a missing field, the rule template buttons, and checking the text as it
 * is typed.
 */

import { recolorEditor } from './json-highlight.js';
import { problemsInText } from './lint.js';
import { optionsFromJson, patternsFromJson } from './pattern-editor.js';
import { drawRuleIds } from './rule-ids.js';
import { LISTS_TAKING_OBJECTS } from './rule-syntax.js';
import { refreshRunOrderSoon } from './run-order.js';
import { state } from './state.js';
import { byId, i18n, isRecordObject, setEditorStatus } from './utils.js';

const emptyList = () => [];
const off = () => false;

// Field buttons: provider key, label message, value a new field starts with.
const FIELDS = Object.freeze([
  ['rules', 'editor_rules', emptyList],
  ['rawRules', 'editor_raw_rules', emptyList],
  ['referral', 'editor_referral', emptyList],
  ['redirections', 'editor_redirections', emptyList],
  ['paramRedirects', 'editor_param_redirects', emptyList],
  ['exceptions', 'editor_exceptions', emptyList],
  ['block', 'editor_block', off],
  ['redirectTab', 'editor_redirect_tab', off],
  ['cleanHistory', 'editor_clean_history', off],
  ['regexPattern', 'editor_regex_pattern', () => ''],
  ['hostHints', 'editor_host_hints', emptyList],
  ['domainPatterns', 'provider_import_domain_patterns', emptyList],
  ['methods', 'editor_http_methods', emptyList],
  ['resourceTypes', 'editor_resource_types', emptyList]
]);

const starter = (list, labelKey, rule) => Object.freeze({ list, labelKey, rule: Object.freeze(rule) });

// The "+ rule" buttons: which list each adds to and the example rule it adds.
export const STARTER_RULES = Object.freeze({
  field: starter('rules', 'editor_add_field_rule', {
    id: 'field-rule',
    matchPattern: '$removeparam=example_param'
  }),
  referral: starter('referral', 'editor_add_referral_rule', {
    id: 'referral-rule',
    matchPattern: 'example_ref'
  }),
  raw: starter('rawRules', 'editor_add_raw_rule', {
    id: 'raw-rule',
    matchPattern: '\\/example_ref=[^/?]*'
  }),
  rawException: starter('rawRules', 'editor_add_raw_exception_rule', {
    id: 'raw-exception',
    matchPattern: '@@||example.com^$rawrule=',
    targetId: ''
  }),
  redirection: starter('redirections', 'editor_add_redirect_rule', {
    id: 'redirect-rule',
    matchPattern: '^https?:\\/\\/example\\.com\\/out\\?.*?url=(https?[^&]+)'
  }),
  paramRedirect: starter('paramRedirects', 'editor_add_param_redirect_rule', {
    id: 'param-redirect-rule',
    matchPattern: 'example_url'
  }),
  exception: starter('exceptions', 'editor_add_exception_rule', {
    id: 'exception-rule',
    matchPattern: '||example.com^/login'
  })
});

export const STARTER_PATTERNS = new Set(Object.values(STARTER_RULES).map(({ rule }) => rule.matchPattern));

const copy = value => JSON.parse(JSON.stringify(value));
const editor = () => byId('lk-code-editor');

export const blankProvider = () => ({ regexPattern: '', rules: [] });

// A copy without the fields that only hold their default value.
export function trimmedForEditor(provider) {
  const trimmed = copy(provider || {});
  for (const key of LinkumoriRuleFormat.LIST_FIELDS)
    if (Array.isArray(trimmed[key]) && !trimmed[key].length) delete trimmed[key];
  if (typeof trimmed.regexPattern === 'string' && !trimmed.regexPattern.trim()) delete trimmed.regexPattern;
  if (trimmed.block === false) delete trimmed.block;
  if (trimmed.redirectTab === false) delete trimmed.redirectTab;
  if (trimmed.cleanHistory === true) delete trimmed.cleanHistory;
  return trimmed;
}

export function withRulesList(provider) {
  const result = copy(provider || {});
  if (!Array.isArray(result.rules)) result.rules = [];
  return result;
}

export const fieldButtonList = () => FIELDS.map(([key, labelKey]) => ({ key, label: i18n(labelKey) }));

export function showParseError(error) {
  const box = byId('code-validation');
  if (!box) return;
  box.style.display = 'block';
  box.className = 'code-editor-fault';
  box.textContent = i18n('editor_json_error', error.message);
}

function hideParseError() {
  const box = byId('code-validation');
  if (box) box.style.display = 'none';
}

const listIn = (provider, name) => (Array.isArray(provider[name]) ? provider[name] : []);

// `wanted`, or `wanted-2`, `wanted-3`… if a rule id or alias already uses it.
function freeId(provider, wanted) {
  const used = new Set(
    LISTS_TAKING_OBJECTS.flatMap(name => listIn(provider, name))
      .filter(isRecordObject)
      .flatMap(rule => [rule.id, ...(Array.isArray(rule.aliases) ? rule.aliases : [])])
      .filter(id => typeof id === 'string')
  );
  if (!used.has(wanted)) return wanted;
  let n = 2;
  while (used.has(`${wanted}-${n}`)) n++;
  return `${wanted}-${n}`;
}

// The id of the last raw rule that is not itself an exception.
function lastRawRuleId(provider) {
  const raw = listIn(provider, 'rawRules').filter(
    rule =>
      isRecordObject(rule) &&
      typeof rule.id === 'string' &&
      !String(rule.matchPattern || '')
        .trim()
        .startsWith('@@')
  );
  return raw.length ? raw[raw.length - 1].id : null;
}

export function onFieldButtonClick(event) {
  const starterButton = event.target.closest('.json-rule-template-btn');
  if (starterButton) {
    addStarterRule(starterButton.dataset.ruleTemplate);
    return;
  }
  const key = event.target.closest('.json-key-add-btn')?.dataset.jsonKey;
  if (key) addMissingField(key);
}

function addStarterRule(kind) {
  const field = editor();
  const chosen = STARTER_RULES[kind];
  if (!field || !chosen) return;
  const { list } = chosen;
  try {
    const provider = withRulesList(JSON.parse(field.value));
    if (!Array.isArray(provider[list])) provider[list] = [];
    const rule = { ...chosen.rule };
    if (kind === 'rawException') {
      // An exception needs a raw rule to point at; add the example one if there is none.
      let target = lastRawRuleId(provider);
      if (!target) {
        const raw = { ...STARTER_RULES.raw.rule };
        raw.id = freeId(provider, raw.id);
        provider[list].push(raw);
        target = raw.id;
      }
      rule.targetId = target;
    }
    rule.id = freeId(provider, rule.id);
    provider[list].push(rule);
    field.value = JSON.stringify(trimmedForEditor(provider), null, 2);
    recolorEditor(field);
    refreshRunOrderSoon();
    optionsFromJson();
    drawRuleIds();
    state.hasUnsavedChanges = true;
    hideParseError();
  } catch (error) {
    showParseError(error);
  }
}

function addMissingField(key) {
  const field = editor();
  if (!field) return;
  let provider;
  try {
    provider = JSON.parse(field.value);
  } catch (error) {
    showParseError(error);
    setEditorStatus('invalid', i18n('status_invalid_json'));
    return;
  }
  // A provider is matched by regexPattern or by domainPatterns, never both.
  if (key === 'regexPattern') delete provider.domainPatterns;
  else if (key === 'domainPatterns') delete provider.regexPattern;
  if (!Object.prototype.hasOwnProperty.call(provider, key)) {
    const start = FIELDS.find(([name]) => name === key)?.[2]();
    if (start !== undefined) provider[key] = start;
  }
  field.value = JSON.stringify(provider, null, 2);
  recolorEditor(field);
  refreshRunOrderSoon();
  hideParseError();
  patternsFromJson();
  optionsFromJson();
  drawRuleIds();
  state.hasUnsavedChanges = true;
  setEditorStatus('valid', i18n('status_valid_json_unsaved'));
}

export function recheckEditor() {
  const field = editor();
  const box = byId('code-validation');
  if (!field || !box) return;
  state.hasUnsavedChanges = true;
  let parsed = true;
  try {
    JSON.parse(field.value);
  } catch (error) {
    parsed = false;
    recolorEditor(field);
    showParseError(error);
  }
  if (!parsed) {
    setEditorStatus('invalid', i18n('status_invalid_json'));
    return;
  }
  recolorEditor(field);
  box.style.display = 'none';
  const broken = problemsInText(field.value).some(problem => problem.severity === 'error');
  setEditorStatus(broken ? 'invalid' : 'valid', i18n(broken ? 'status_invalid_json' : 'status_valid_json_unsaved'));
}

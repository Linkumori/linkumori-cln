/*
 * Linkumori — src/pages/custom-rules/rule-test-lab.js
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
 * The "Test a link" dialog, opened from Custom Rules → Tools and from the
 * provider editor. It runs a link through all active rules and shows which
 * rule changed it, or through one provider of any rule file, step by step
 * (src/pages/linkumori_run_order_calculator.js). From the editor it starts
 * on the open provider, with its unsaved edits.
 */

import { state } from './state.js';
import { askBackground, byId, i18n, isRecordObject } from './utils.js';

const RESULT_FIELDS = [
  ['editor_rule_test_lab_field_input', 'input'],
  ['editor_rule_test_lab_field_output', 'output'],
  ['editor_rule_test_lab_field_changed', 'changed'],
  ['editor_rule_test_lab_field_matched_provider', 'matchedProvider'],
  ['editor_rule_test_lab_field_matched_rule', 'matchedRule'],
  ['editor_pattern_type', 'patternType'],
  ['editor_rule_test_lab_field_pattern_value', 'patternValue'],
  ['logger_action_filter_label', 'action'],
  ['editor_rule_test_lab_field_tested_param', 'testedParam'],
  ['editor_rule_test_lab_field_matched_exception', 'matchedException'],
  ['editor_rule_test_lab_field_matched_domain_exception', 'matchedDomainException'],
  ['editor_rule_test_lab_field_matched_redirection', 'matchedRedirection'],
  ['editor_rule_test_lab_field_matched_domain_redirection', 'matchedDomainRedirection'],
  ['editor_rule_test_lab_field_matched_rule_regex', 'matchedRuleRegex'],
  ['editor_rule_test_lab_field_matched_raw_rule', 'matchedRawRule'],
  ['editor_rule_test_lab_field_matched_referral', 'matchedReferral'],
  ['editor_rule_test_lab_field_matched_remove_param_rule', 'matchedRemoveParamRule'],
  ['editor_rule_test_lab_field_matched_remove_param_exception', 'matchedRemoveParamException'],
  ['provider_import_block', 'block']
];

let calculator = null;
let calculatorIsCurrent = false;
let lastFocus = null;

const calculatorLink = () => byId('test-lab-calculator')?.querySelector('.lk-roc-url');

// The saved custom rules, with the open provider as the editor has it now.
async function readRules() {
  const rules = (await askBackground('fetchSetting', 'custom_rules')) || {};
  const name = state.currentProvider;
  if (!name) return rules;
  let edited = null;
  try {
    edited = JSON.parse(byId('lk-code-editor').value);
  } catch (_) {}
  return isRecordObject(edited) ? { ...rules, providers: { ...rules.providers, [name]: edited } } : rules;
}

// The calculator is built when first shown. After that it reads the rules
// again once per opening, so a pasted file stays while switching back and forth.
function showCalculator() {
  if (calculatorIsCurrent) return;
  calculatorIsCurrent = true;
  const url = byId('test-lab-box').value.trim();
  const provider = state.currentProvider;
  if (calculator) calculator.reload(provider, url);
  else
    calculator = globalThis.LinkumoriRunOrderCalculator.mount(byId('test-lab-calculator'), {
      call: askBackground,
      start: 'mine',
      readMine: readRules,
      provider,
      url
    });
}

// `which`: 'all' for the active rules, 'provider' for one provider.
function chooseRules(which) {
  const all = which === 'all';
  byId('test-lab-rules-all').checked = all;
  byId('test-lab-rules-provider').checked = !all;
  byId('test-lab-all').hidden = !all;
  byId('test-lab-provider').hidden = all;
  if (!all) showCalculator();
}

function openTestLab(which) {
  const modal = byId('test-lab-dialog');
  if (!modal) return;
  lastFocus = document.activeElement;
  calculatorIsCurrent = false;
  // All active rules means the saved ones, so edits still in the editor are not in them.
  byId('test-lab-unsaved').hidden = !state.hasUnsavedChanges;
  chooseRules(which);
  modal.classList.add('show');
  setTimeout(() => (which === 'all' ? byId('test-lab-box') : calculatorLink())?.focus({ preventScroll: true }), 0);
}

function closeTestLab() {
  const modal = byId('test-lab-dialog');
  if (!modal?.classList.contains('show')) return;
  modal.classList.remove('show');
  lastFocus?.focus?.();
  lastFocus = null;
}

function showStatus(message) {
  byId('test-lab-state').textContent = message;
  byId('test-lab-output').textContent = '';
}

function formatValue(field, result) {
  const yesNo = flag => i18n(flag ? 'label_yes' : 'label_no');
  const value = result[field];
  if (field === 'changed') return yesNo(value);
  if (field === 'block') return typeof value === 'boolean' ? yesNo(value) : i18n('label_none');
  return value || i18n('label_none');
}

function drawTestResult(result) {
  const output = byId('test-lab-output');
  const status = byId('test-lab-state');
  if (!output || !status) return;
  if (result?.success !== true) {
    showStatus(result?.error || i18n('editor_rule_test_lab_failed'));
    return;
  }
  status.textContent = i18n(
    result.changed ? 'editor_rule_test_lab_success_changed' : 'editor_rule_test_lab_success_unchanged'
  );
  output.textContent = RESULT_FIELDS.map(([label, field]) => `${i18n(label)}: ${formatValue(field, result)}`).join(
    '\n'
  );
}

async function runTestLab() {
  const input = byId('test-lab-box');
  if (!input || !byId('test-lab-output') || !byId('test-lab-state')) return;

  const url = (input.value || '').trim();
  const testParam = (byId('test-lab-param-box')?.value || '').trim();
  if (!url) {
    showStatus(i18n('url_invalid'));
    return;
  }
  byId('test-lab-state').textContent = i18n('status_working');
  try {
    drawTestResult((await askBackground('tryRulesOnUrl', url, testParam)) || null);
  } catch (_) {
    showStatus(i18n('editor_rule_test_lab_failed'));
  }
}

function runOnEnter(event) {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  runTestLab();
}

export function setupTestLab() {
  const on = (id, type, listener) => byId(id)?.addEventListener(type, listener);
  on('open-rule-test-lab-btn', 'click', () => openTestLab('all'));
  on('editor-test-lab-btn', 'click', () => openTestLab(state.currentProvider ? 'provider' : 'all'));
  on('test-lab-rules-all', 'change', () => chooseRules('all'));
  on('test-lab-rules-provider', 'change', () => chooseRules('provider'));
  on('rule-test-modal-close', 'click', closeTestLab);
  on('test-lab-dialog-dismiss', 'click', closeTestLab);
  on('rule-test-run-btn', 'click', runTestLab);
  on('test-lab-box', 'keydown', runOnEnter);
  on('test-lab-param-box', 'keydown', runOnEnter);
  on('test-lab-dialog', 'click', event => {
    if (event.target === byId('test-lab-dialog')) closeTestLab();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeTestLab();
  });
}

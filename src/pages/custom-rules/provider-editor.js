/*
 * Linkumori — src/pages/custom-rules/provider-editor.js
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
 * The provider editor: the pattern fields, the rule options, the JSON field and rule template
 * buttons, the rule list, and the JSON editor with its highlighting,
 * linter and run-order panels.
 */

import { STARTER_RULES, fieldButtonList, onFieldButtonClick, withRulesList, recheckEditor } from './json-fields.js';
import { followEditorScroll, recolorEditor } from './json-highlight.js';
import {
  connectPatternFields,
  connectRuleOptions,
  optionsFromJson,
  patternsFromJson,
  ruleOptionsMarkup
} from './pattern-editor.js';
import { onRuleIdClick } from './rule-id-actions.js';
import { drawRuleIds } from './rule-ids.js';
import { formatHostHintsValue, asPatternList } from './rule-syntax.js';
import { forgetRunOrderUndo, openRunOrderForProvider, refreshRunOrderSoon } from './run-order.js';
import { byId, escapeHtml, i18n } from './utils.js';

const fieldButton = field => `
                            <button type="button" class="btn button-kind-secondary button-kind-sm json-key-add-btn" data-json-key="${field.key}" title="${escapeHtml(field.label)}">
                                ${field.key}
                            </button>
                        `;

const templateButton = ([kind, template]) => `
                            <button type="button" class="btn button-kind-secondary button-kind-sm json-rule-template-btn" data-rule-template="${kind}" title="${escapeHtml(template.list)}">+ ${i18n(template.labelKey)}</button>
                        `;

export function editorMarkup(provider) {
  provider = withRulesList(provider);
  const hasRegexPattern = typeof provider.regexPattern === 'string' && provider.regexPattern.trim() !== '';
  const domainsAsText = asPatternList(provider.domainPatterns).join('\n');
  const fieldButtons = fieldButtonList().map(fieldButton).join('');
  const templateButtons = Object.entries(STARTER_RULES).map(templateButton).join('');
  const tab = (pane, labelKey, badge = '') => `
                <button type="button" class="cr-subtab" role="tab" id="cr-subtab-${pane}" data-pane="${pane}" aria-controls="cr-pane-${pane}" aria-selected="false" tabindex="-1">
                    <span>${i18n(labelKey)}</span>${badge}
                </button>`;
  return `
        <div class="studio-layout">
            <div class="cr-subtabs" role="tablist" aria-label="${escapeHtml(i18n('editor_advanced_json_editor'))}">
                ${tab('pattern', 'editor_pattern_type')}
                ${tab('options', 'editor_rule_options')}
                ${tab('json', 'editor_advanced_json_editor')}
                ${tab('rule-ids', 'provider_import_provider_rule_ids', '<span class="cr-subtab-badge" id="cr-subtab-rule-ids-count" hidden></span>')}
                ${tab('lint', 'editor_lint_title', '<span class="cr-subtab-badge" id="cr-subtab-lint-count" hidden></span>')}
                ${tab('run-order', 'editor_run_order_title')}
            </div>

            <div class="cr-pane" id="cr-pane-pattern" role="tabpanel" aria-labelledby="cr-subtab-pattern" data-pane="pattern">
            <section class="studio-part matcher-part">
                <h4 class="editor-section-title">${i18n('editor_pattern_type')}</h4>
                <p class="entry-hint">${escapeHtml(i18n('editor_provider_override_help'))}</p>

                <div class="entry-group matcher-type-selector">
                    <div class="choice-group">
                        <label class="choice-option">
                            <input type="radio" name="edit-pattern-type" id="change-pattern-type-url" value="regexPattern" ${hasRegexPattern ? 'checked' : ''}>
                            <span>${i18n('editor_regex_pattern_option')}</span>
                        </label>
                        <label class="choice-option">
                            <input type="radio" name="edit-pattern-type" id="change-pattern-type-domain" value="domainPatterns" ${!hasRegexPattern ? 'checked' : ''}>
                            <span>${i18n('provider_import_domain_patterns')}</span>
                        </label>
                    </div>
                </div>

                <div class="entry-group" id="edit-regex-pattern-group" style="${hasRegexPattern ? '' : 'display:none;'}">
                    <label class="form-label" for="edit-regex-pattern">${i18n('editor_regex_pattern')}</label>
                    <input type="text" class="entry-box" id="edit-regex-pattern" value="${escapeHtml(provider.regexPattern || '')}" placeholder="${i18n('editor_regex_pattern_placeholder')}">
                </div>

                <div class="entry-group" id="edit-host-hints-group" style="${hasRegexPattern ? '' : 'display:none;'}">
                    <label class="form-label" for="edit-host-hints">${i18n('editor_host_hints')}</label>
                    <textarea class="entry-box" id="edit-host-hints" rows="3" placeholder="${i18n('editor_host_hints_placeholder')}">${escapeHtml(formatHostHintsValue(provider.hostHints))}</textarea>
                </div>

                <div class="entry-group" id="change-domain-patterns-group" style="${hasRegexPattern ? 'display:none;' : ''}">
                    <label class="form-label" for="change-domain-patterns">${i18n('provider_import_domain_patterns')}</label>
                    <textarea class="entry-box" id="change-domain-patterns" placeholder="${i18n('editor_domain_patterns_placeholder')}" rows="5">${escapeHtml(domainsAsText)}</textarea>
                </div>
            </section>
            </div>

            <div class="cr-pane" id="cr-pane-options" role="tabpanel" aria-labelledby="cr-subtab-options" data-pane="options" hidden>
            ${ruleOptionsMarkup()}
            </div>

            <div class="cr-pane" id="cr-pane-json" role="tabpanel" aria-labelledby="cr-subtab-json" data-pane="json" hidden>
            <div class="lk-code-editor">
                <div class="code-key-bar cr-chip-toolbar">
                    <div class="cr-chipnav">
                        <span class="json-key-toolbar-title" id="cr-chipnav-title">${i18n('editor_json_toolbar_title')}</span>
                        <div class="cr-chipnav-tabs" role="tablist" aria-labelledby="cr-chipnav-title">
                            <button type="button" class="cr-chipnav-tab" role="tab" id="cr-chipnav-fields" data-chips="fields" aria-controls="cr-chips-fields" aria-selected="false" tabindex="-1">${i18n('editor_v3_provider_fields')}</button>
                            <button type="button" class="cr-chipnav-tab" role="tab" id="cr-chipnav-templates" data-chips="templates" aria-controls="cr-chips-templates" aria-selected="false" tabindex="-1">${i18n('editor_v3_rule_templates')}</button>
                        </div>
                    </div>
                    <div class="cr-chip-pane" id="cr-chips-fields" role="tabpanel" aria-labelledby="cr-chipnav-fields" data-chips="fields">
                        <div class="code-key-buttons">
                            ${fieldButtons}
                        </div>
                    </div>
                    <div class="cr-chip-pane" id="cr-chips-templates" role="tabpanel" aria-labelledby="cr-chipnav-templates" data-chips="templates" hidden>
                        <div class="code-rule-template-buttons">
                            ${templateButtons}
                        </div>
                        <div class="code-key-bar-hint">${i18n('editor_rule_templates_help')}</div>
                    </div>
                </div>
                <div class="code-editor-body">
                    <div class="code-textmate-box-shell">
                        <pre class="code-highlight-layer" id="code-editor-highlight" aria-hidden="true"></pre>
                        <textarea class="code-editor-textarea" id="lk-code-editor" placeholder="${i18n('editor_json_placeholder')}" wrap="off" spellcheck="false" autocapitalize="off" autocomplete="off">${JSON.stringify(provider, null, 2)}</textarea>
                    </div>
                    <div id="code-validation" style="display: none;"></div>
                </div>
            </div>
            </div>

            <div class="cr-pane" id="cr-pane-rule-ids" role="tabpanel" aria-labelledby="cr-subtab-rule-ids" data-pane="rule-ids" hidden>
            <div class="lk-code-editor">
                <div class="code-key-bar">
                    <div class="json-key-toolbar-title">${i18n('provider_import_rule_id_controls')}</div>
                    <div class="code-key-bar-hint">${i18n('provider_import_rule_id_controls_help')}</div>
                    <div id="rule-switch-controls"></div>
                </div>
            </div>
            </div>

            <div class="cr-pane" id="cr-pane-lint" role="tabpanel" aria-labelledby="cr-subtab-lint" data-pane="lint" hidden>
                <div class="code-lint" id="code-lint" aria-live="polite"></div>
            </div>

            <div class="cr-pane" id="cr-pane-run-order" role="tabpanel" aria-labelledby="cr-subtab-run-order" data-pane="run-order" hidden>
                <div class="code-lint code-run-order" id="code-run-order" hidden></div>
            </div>
        </div>
    `;
}

let activePane = 'pattern';
let activeChips = 'fields';

function showChips(chips, focus = false) {
  const tabs = [...document.querySelectorAll('#studio-body .cr-chipnav-tab')];
  if (!tabs.some(tab => tab.dataset.chips === chips)) chips = 'fields';
  activeChips = chips;
  for (const tab of tabs) {
    const on = tab.dataset.chips === chips;
    tab.classList.toggle('active', on);
    tab.setAttribute('aria-selected', on ? 'true' : 'false');
    tab.tabIndex = on ? 0 : -1;
    if (on && focus) tab.focus();
  }
  for (const pane of document.querySelectorAll('#studio-body .cr-chip-pane')) {
    pane.hidden = pane.dataset.chips !== chips;
  }
}

function setupChipNav() {
  const nav = document.querySelector('#studio-body .cr-chipnav-tabs');
  if (!nav) return;
  nav.addEventListener('click', event => {
    const tab = event.target.closest('.cr-chipnav-tab');
    if (tab) showChips(tab.dataset.chips);
  });
  nav.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const tabs = [...nav.querySelectorAll('.cr-chipnav-tab')];
    const index = tabs.findIndex(tab => tab.dataset.chips === activeChips);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + 1) % tabs.length;
    showChips(tabs[next].dataset.chips, true);
  });
  showChips(activeChips);
}
let paneObservers = [];

function showPane(pane, focus = false) {
  const tabs = [...document.querySelectorAll('#studio-body .cr-subtab')];
  if (!tabs.some(tab => tab.dataset.pane === pane)) pane = 'pattern';
  activePane = pane;
  for (const tab of tabs) {
    const on = tab.dataset.pane === pane;
    tab.classList.toggle('active', on);
    tab.setAttribute('aria-selected', on ? 'true' : 'false');
    tab.tabIndex = on ? 0 : -1;
    if (on && focus) tab.focus();
  }
  for (const panel of document.querySelectorAll('#studio-body .cr-pane')) {
    panel.hidden = panel.dataset.pane !== pane;
  }
  if (pane === 'json') {
    const jsonEditor = byId('lk-code-editor');
    if (jsonEditor) followEditorScroll(jsonEditor);
  }
}

function updatePaneBadges() {
  const lintBadge = byId('cr-subtab-lint-count');
  const lint = byId('code-lint');
  if (lintBadge && lint) {
    const errors = lint.querySelectorAll('.json-lint-item.json-lint-error').length;
    const warnings = lint.querySelectorAll('.json-lint-item.json-lint-warning').length;
    lintBadge.hidden = errors + warnings === 0;
    lintBadge.textContent = String(errors || warnings);
    lintBadge.classList.toggle('is-error', errors > 0);
    lintBadge.classList.toggle('is-warning', errors === 0 && warnings > 0);
  }
  const idsBadge = byId('cr-subtab-rule-ids-count');
  const ids = byId('rule-switch-controls');
  if (idsBadge && ids) {
    const count = ids.querySelectorAll('.parked-entry').length;
    idsBadge.hidden = count === 0;
    idsBadge.textContent = String(count);
  }
}

function setupEditorCompartments() {
  for (const observer of paneObservers) observer.disconnect();
  paneObservers = [];
  const bar = document.querySelector('#studio-body .cr-subtabs');
  if (!bar) return;
  bar.addEventListener('click', event => {
    const tab = event.target.closest('.cr-subtab');
    if (tab) showPane(tab.dataset.pane);
  });
  bar.addEventListener('keydown', event => {
    const tabs = [...bar.querySelectorAll('.cr-subtab')];
    const index = tabs.findIndex(tab => tab.dataset.pane === activePane);
    const rtl = getComputedStyle(bar).direction === 'rtl';
    const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[event.key];
    let next = null;
    if (step) next = tabs[(index + step + tabs.length) % tabs.length];
    else if (event.key === 'Home') next = tabs[0];
    else if (event.key === 'End') next = tabs[tabs.length - 1];
    if (!next) return;
    event.preventDefault();
    showPane(next.dataset.pane, true);
  });
  for (const id of ['code-lint', 'rule-switch-controls']) {
    const element = byId(id);
    if (!element) continue;
    const observer = new MutationObserver(updatePaneBadges);
    observer.observe(element, { childList: true, subtree: true });
    paneObservers.push(observer);
  }
  showPane(activePane);
  setupChipNav();
  updatePaneBadges();
}

export function connectEditor() {
  const jsonEditor = byId('lk-code-editor');
  if (jsonEditor) {
    jsonEditor.addEventListener('input', onEditorInput);
    jsonEditor.addEventListener('scroll', () => followEditorScroll(jsonEditor));
    recolorEditor(jsonEditor);
  }
  const content = byId('studio-body');
  if (content) {
    content.removeEventListener('click', onFieldButtonClick);
    content.removeEventListener('click', onRuleIdClick);
    content.addEventListener('click', onFieldButtonClick);
    content.addEventListener('click', onRuleIdClick);
  }
  setupEditorCompartments();
  connectPatternFields();
  connectRuleOptions();
  patternsFromJson();
  optionsFromJson();
  drawRuleIds();
  openRunOrderForProvider();
  updatePaneBadges();
}

function onEditorInput() {
  forgetRunOrderUndo();
  recolorEditor();
  recheckEditor();
  patternsFromJson();
  optionsFromJson();
  drawRuleIds();
  refreshRunOrderSoon();
}

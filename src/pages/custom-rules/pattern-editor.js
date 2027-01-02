/*
 * Linkumori — src/pages/custom-rules/pattern-editor.js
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
 * The provider editor's forms, kept in step with the JSON both ways: the
 * pattern fields (regex pattern and host hints, or domain patterns) and the
 * rule options, which count for every rule of the provider.
 */

import { showParseError, recheckEditor } from './json-fields.js';
import { recolorEditor } from './json-highlight.js';
import { drawRuleIds } from './rule-ids.js';
import { formatHostHintsValue, normalizeHostHintsValue, asPatternList } from './rule-syntax.js';
import { forgetRunOrderUndo, refreshRunOrderSoon } from './run-order.js';
import { state } from './state.js';
import { writeCustomRules } from './store.js';
import { byId, escapeHtml, i18n, modalAlert, modalConfirm, setEditorStatus } from './utils.js';

const usesRegexPattern = () => !!byId('change-pattern-type-url')?.checked;

export function connectPatternFields() {
  const onTypeChange = () => {
    showPatternFields();
    patternsToJson();
  };
  byId('change-pattern-type-url')?.addEventListener('change', onTypeChange);
  byId('change-pattern-type-domain')?.addEventListener('change', onTypeChange);
  for (const id of ['edit-regex-pattern', 'edit-host-hints', 'change-domain-patterns']) {
    byId(id)?.addEventListener('input', patternsToJson);
  }
}

function showPatternFields() {
  const useUrl = usesRegexPattern();
  const show = (id, visible) => {
    const group = byId(id);
    if (group) group.style.display = visible ? 'block' : 'none';
  };
  show('edit-regex-pattern-group', useUrl);
  show('edit-host-hints-group', useUrl);
  show('change-domain-patterns-group', !useUrl);
}

function setOrDelete(provider, key, value) {
  if (value) provider[key] = value;
  else delete provider[key];
}

// The provider in the JSON editor, or null, with the error shown.
function readEditor() {
  try {
    return JSON.parse(byId('lk-code-editor').value);
  } catch (error) {
    showParseError(error);
    setEditorStatus('invalid', i18n('status_invalid_json'));
    return null;
  }
}

function writeEditor(provider) {
  const jsonEditor = byId('lk-code-editor');
  jsonEditor.value = JSON.stringify(provider, null, 2);
  forgetRunOrderUndo();
  recolorEditor(jsonEditor);
  refreshRunOrderSoon();
  recheckEditor();
  drawRuleIds();
}

const linesOf = text =>
  text
    .split('\n')
    .map(line => line.trim())
    .filter(line => line !== '');

function patternsToJson() {
  const provider = readEditor();
  if (!provider) return;
  if (usesRegexPattern()) {
    delete provider.domainPatterns;
    setOrDelete(provider, 'regexPattern', (byId('edit-regex-pattern')?.value || '').trim());
    setOrDelete(provider, 'hostHints', normalizeHostHintsValue(byId('edit-host-hints')?.value || ''));
  } else {
    delete provider.regexPattern;
    delete provider.hostHints;
    const domains = linesOf(byId('change-domain-patterns')?.value || '');
    setOrDelete(provider, 'domainPatterns', domains.length > 0 ? domains : null);
  }
  writeEditor(provider);
}

export function patternsFromJson() {
  const jsonEditor = byId('lk-code-editor');
  const urlRadio = byId('change-pattern-type-url');
  const domainRadio = byId('change-pattern-type-domain');
  if (!jsonEditor || !urlRadio || !domainRadio) return;
  try {
    const provider = JSON.parse(jsonEditor.value);
    const hasRegexPattern = typeof provider.regexPattern === 'string' && provider.regexPattern.trim() !== '';
    const domains = asPatternList(provider.domainPatterns);
    urlRadio.checked = hasRegexPattern;
    domainRadio.checked = !hasRegexPattern;
    const fill = (id, value) => {
      const input = byId(id);
      if (input) input.value = value;
    };
    fill('edit-regex-pattern', hasRegexPattern ? provider.regexPattern : '');
    fill('edit-host-hints', hasRegexPattern ? formatHostHintsValue(provider.hostHints) : '');
    fill('change-domain-patterns', hasRegexPattern ? '' : domains.join('\n'));
    showPatternFields();
  } catch (_) {}
}

const { STANDARD_TYPES, TYPES_ON_OFFER } = LinkumoriRuleValues;

const typesOf = provider => (Array.isArray(provider.resourceTypes) ? provider.resourceTypes : []);
const typeName = type => String(type).trim().toLowerCase();
const exceptionsOf = provider => (Array.isArray(provider.exceptions) ? provider.exceptions : []);
const isText = value => typeof value === 'string';

export function ruleOptionsMarkup() {
  const text = key => escapeHtml(i18n(key));
  const tick = (id, key) => `
                <label class="entry-checkbox"><input type="checkbox" id="${id}"><span>${text(key)}</span></label>`;
  const mode = (value, key) => `
                        <label class="choice-option">
                            <input type="radio" name="edit-types-mode" value="${value}">
                            <span>${text(key)}</span>
                        </label>`;
  return `
            <section class="studio-part matcher-part" id="edit-rule-options">
                <h4 class="editor-section-title">${text('editor_rule_options')}</h4>
                <p class="entry-hint">${text('editor_rule_options_help')}</p>
                ${tick('edit-option-active', 'editor_option_active')}
                ${tick('edit-option-history', 'editor_option_history')}

                <div class="entry-group matcher-type-selector" role="radiogroup" aria-labelledby="edit-types-label">
                    <span class="form-label" id="edit-types-label">${text('editor_resource_types')}</span>
                    <div class="choice-group">
                        ${mode('all', 'request_types_default')}
                        ${mode('some', 'request_types_some')}
                    </div>
                </div>
                <div class="entry-group" id="edit-types-group" hidden>
                    <div class="request-type-grid" id="edit-types" role="group" aria-labelledby="edit-types-label"></div>
                    <p class="entry-hint">${text('editor_types_help')}</p>
                </div>

                <div class="entry-group">
                    <label class="form-label" for="edit-exceptions">${text('label_exceptions')}</label>
                    <textarea class="entry-box" id="edit-exceptions" rows="4" spellcheck="false" aria-describedby="edit-exceptions-help"></textarea>
                    <p class="entry-hint" id="edit-exceptions-help">${text('editor_option_exceptions_help')}</p>
                    <p class="entry-hint" id="edit-exceptions-other" hidden></p>
                </div>

                <button type="button" class="btn button-kind-secondary button-kind-sm" id="copy-rule-options">${text('editor_options_copy')}</button>
            </section>`;
}

export function connectRuleOptions() {
  const form = byId('edit-rule-options');
  if (!form) return;
  form.addEventListener('change', event => {
    if (event.target.id !== 'edit-exceptions') changeOption(event.target);
  });
  byId('edit-exceptions').addEventListener('input', event => {
    const provider = readEditor();
    if (!provider) return;
    // Entries with an id are not text: they stay as they are.
    const next = [...linesOf(event.target.value), ...exceptionsOf(provider).filter(entry => !isText(entry))];
    setOrDelete(provider, 'exceptions', next.length ? next : null);
    writeEditor(provider);
  });
  byId('copy-rule-options').addEventListener('click', copyRuleOptions);
}

function changeOption(input) {
  const provider = readEditor();
  if (provider) {
    if (input.id === 'edit-option-active') setSwitch(provider, 'active', input.checked);
    else if (input.id === 'edit-option-history') setSwitch(provider, 'cleanHistory', input.checked);
    else if (input.name === 'edit-types-mode')
      setOrDelete(provider, 'resourceTypes', input.value === 'some' ? [...STANDARD_TYPES] : null);
    else {
      const others = typesOf(provider).filter(type => typeName(type) !== input.value);
      const next = input.checked ? [...others, input.value] : others;
      setOrDelete(provider, 'resourceTypes', next.length ? next : null);
    }
    writeEditor(provider);
  }
  optionsFromJson();
}

// Both are on unless the provider says false.
function setSwitch(provider, key, on) {
  if (on) delete provider[key];
  else provider[key] = false;
}

export function optionsFromJson() {
  const form = byId('edit-rule-options');
  if (!form) return;
  let provider;
  try {
    provider = JSON.parse(byId('lk-code-editor').value);
  } catch (_) {
    return;
  }
  if (!provider || typeof provider !== 'object') return;
  byId('edit-option-active').checked = provider.active !== false;
  byId('edit-option-history').checked = provider.cleanHistory !== false;

  const chosen = typesOf(provider).map(typeName);
  const limited = chosen.length > 0;
  for (const radio of form.querySelectorAll('[name="edit-types-mode"]'))
    radio.checked = radio.value === (limited ? 'some' : 'all');
  byId('edit-types-group').hidden = !limited;
  LinkumoriPageUtils.drawRequestTypes(byId('edit-types'), [...new Set([...TYPES_ON_OFFER, ...chosen])], chosen);

  const exceptions = exceptionsOf(provider);
  const texts = exceptions.filter(isText);
  const field = byId('edit-exceptions');
  if (linesOf(field.value).join('\n') !== texts.join('\n')) field.value = texts.join('\n');
  const others = exceptions.length - texts.length;
  const note = byId('edit-exceptions-other');
  note.hidden = others === 0;
  note.textContent = others ? i18n('editor_option_exceptions_other', String(others)) : '';
}

// Gives the other custom providers this one's request types and history
// option, and adds its text exceptions to theirs.
async function copyRuleOptions() {
  const source = readEditor();
  if (!source) return;
  const names = Object.keys(state.customRules.providers).filter(name => name !== state.currentProvider);
  if (!names.length) {
    await modalAlert(i18n('editor_options_copy_none'));
    return;
  }
  if (!(await modalConfirm(i18n('editor_options_copy_confirm', String(names.length))))) return;
  const types = typesOf(source);
  const exceptions = exceptionsOf(source).filter(isText);
  const before = state.customRules.providers;
  const providers = structuredClone(before);
  for (const name of names) {
    const provider = providers[name];
    setOrDelete(provider, 'resourceTypes', types.length ? [...types] : null);
    setSwitch(provider, 'cleanHistory', source.cleanHistory !== false);
    const own = exceptionsOf(provider);
    const added = exceptions.filter(entry => !own.includes(entry));
    if (added.length) provider.exceptions = [...own, ...added];
  }
  state.customRules.providers = providers;
  const saved = await writeCustomRules({ keepUnsaved: true });
  if (saved) setEditorStatus('valid', i18n('editor_options_copied', String(names.length)));
  else state.customRules.providers = before;
}

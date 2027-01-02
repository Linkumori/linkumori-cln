/*
 * Linkumori — src/pages/custom-rules/provider-actions.js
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
 * Saving, deleting, adding, renaming and copying providers, the provider
 * dialog, and the editor panel shown when no provider is open.
 */

import { trimmedForEditor, blankProvider, withRulesList } from './json-fields.js';
import {
  panelRowMarkup,
  removeEveryProvider,
  removeListedProvider,
  copyListedProvider
} from './provider-list-modal.js';
import { selectProvider, setEditorButtonsDisplay } from './provider-list.js';
import { lintProvider } from './lint.js';
import {
  checkListFields,
  checkEntries,
  formatHostHintsValue,
  normalizeHostHintsValue,
  asPatternList
} from './rule-syntax.js';
import { state } from './state.js';
import { writeCustomRules, updateUI } from './store.js';
import { byId, editorIcon, i18n, modalAlert, modalConfirm, setHTMLContent, setEditorStatus } from './utils.js';

const hasText = value => typeof value === 'string' && value.trim() !== '';

const isPlausibleDomainPattern = pattern => pattern.includes('.') || pattern.startsWith('||') || pattern.includes('*');

async function readProviderToSave(jsonEditor) {
  const provider = JSON.parse(jsonEditor.value);
  const name = state.currentProvider || '';
  checkListFields(provider, name);
  checkEntries(provider, name);
  provider.hostHints = normalizeHostHintsValue(provider.hostHints);
  if (!provider.hostHints) delete provider.hostHints;

  const domains = asPatternList(provider.domainPatterns);
  const hasRegexPattern = !!provider.regexPattern && provider.regexPattern.trim() !== '';
  if (!hasRegexPattern && domains.length === 0) {
    await modalAlert(i18n('editor_pattern_required'));
    return null;
  }
  if (hasRegexPattern && domains.length > 0) {
    await modalAlert(i18n('editor_pattern_exclusive'));
    return null;
  }
  if (hasRegexPattern) {
    try {
      new RegExp(provider.regexPattern);
    } catch (error) {
      await modalAlert(i18n('editor_invalid_regex_pattern', error.message));
      return null;
    }
  }
  if (domains.length > 0) {
    provider.domainPatterns = domains;
    const invalid = domains.find(pattern => !isPlausibleDomainPattern(pattern));
    if (invalid !== undefined) {
      await modalAlert(i18n('editor_invalid_domain_pattern', invalid));
      return null;
    }
  }
  const lintError = lintProvider(provider, name).find(problem => problem.severity === 'error');
  if (lintError) {
    await modalAlert(lintError.message);
    return null;
  }
  return trimmedForEditor(provider);
}

export async function saveOpenProvider() {
  if (!state.currentProvider) return;
  try {
    const jsonEditor = byId('lk-code-editor');
    if (!jsonEditor || !jsonEditor.value.trim()) {
      await modalAlert(i18n('editor_json_required'));
      return;
    }
    const provider = await readProviderToSave(jsonEditor);
    if (!provider) return;
    state.customRules.providers[state.currentProvider] = provider;
    await writeCustomRules();
  } catch (_) {
    setEditorStatus('error', i18n('save_failed'));
  }
}

export async function removeOpenProvider() {
  if (!state.currentProvider) return;
  if (!(await modalConfirm(i18n('editor_confirm_delete', state.currentProvider)))) return;
  try {
    delete state.customRules.providers[state.currentProvider];
    await writeCustomRules();
    state.currentProvider = null;
    state.isEditing = false;
    state.hasUnsavedChanges = false;
    updateUI();
    showNoProvider();
  } catch (_) {
    setEditorStatus('error', i18n('status_delete_failed'));
  }
}

export function showNoProvider() {
  const title = byId('editor-title');
  if (!title) return;
  const names = Object.keys(state.customRules.providers);
  const list = byId('provider-list');
  if (list) list.style.display = names.length > 0 ? 'none' : '';
  title.textContent = i18n('editor_select_provider');
  setEditorButtonsDisplay('none');
  const content = byId('studio-body');
  if (!content) return;
  if (names.length > 0) showProviderCards(content, names);
  else showWelcome(content);
}

function showProviderCards(content, names) {
  const cards = names
    .sort((a, b) => a.localeCompare(b))
    .map(name => panelRowMarkup(name, state.customRules.providers[name]))
    .join('');
  setHTMLContent(
    content,
    `
                <div class="provider-list-page">
                    <div class="provider-list-page-header">
                        <h3 class="modal-title">${i18n('provider_list_title')}</h3>
                        <button type="button" class="btn button-kind-danger button-kind-sm" id="editor-delete-all-btn">${i18n('editor_delete_all')}</button>
                    </div>
                    <input type="text" class="provider-list-search" id="studio-provider-items-find" placeholder="${i18n('provider_search_placeholder')}">
                    <div class="provider-list-modal-content" id="studio-provider-items-body">
                        ${cards}
                    </div>
                </div>
            `
  );
  const search = byId('studio-provider-items-find');
  search?.addEventListener('input', () => {
    const term = search.value.toLowerCase().trim();
    for (const item of content.querySelectorAll('.provider-list-item')) {
      const name = item.querySelector('.provider-list-item-name')?.textContent.toLowerCase() || '';
      const url = item.querySelector('.provider-list-item-url')?.textContent.toLowerCase() || '';
      item.style.display = name.includes(term) || url.includes(term) ? 'flex' : 'none';
    }
  });
  byId('editor-delete-all-btn')?.addEventListener('click', async event => {
    event.preventDefault();
    await removeEveryProvider();
  });
  for (const item of content.querySelectorAll('.provider-list-item')) {
    item.addEventListener('click', () => {
      if (item.dataset.provider) selectProvider(item.dataset.provider);
    });
  }
  const onCardButton = (selector, handler) => {
    for (const button of content.querySelectorAll(selector)) {
      button.addEventListener('click', event => {
        event.stopPropagation();
        if (button.dataset.provider) handler(button.dataset.provider);
      });
    }
  };
  onCardButton('.provider-list-edit-btn', selectProvider);
  onCardButton('.provider-list-delete-btn', removeListedProvider);
  onCardButton('.provider-list-duplicate-btn', copyListedProvider);
}

function showWelcome(content) {
  setHTMLContent(
    content,
    `
                <div class="blank-state">
                    <h3>${i18n('editor_welcome')}</h3>
                    <p>${i18n('editor_description')}</p>
                    <button type="button" class="btn button-kind-primary" id="empty-state-add-btn">
                        ${editorIcon('plus', 14)}
                        ${i18n('editor_add_provider')}
                    </button>
                </div>
            `
  );
  byId('empty-state-add-btn')?.addEventListener('click', () => openAddProvider());
}

function setValue(id, value) {
  const input = byId(id);
  if (input) input.value = value;
}

function setChecked(id, checked) {
  const input = byId(id);
  if (input) input.checked = checked;
}

function fillProviderForm(name, provider) {
  setValue('provider-name', name);
  setChecked('provider-block', provider.block || false);
  setChecked('redirect-tab', provider.redirectTab || false);
  const domains = asPatternList(provider.domainPatterns);
  if (provider.regexPattern) {
    setChecked('matcher-type-url', true);
    setValue('regex-pattern', provider.regexPattern);
    setValue('host-hints', formatHostHintsValue(provider.hostHints));
    setValue('domain-patterns', '');
  } else if (domains.length > 0) {
    setChecked('matcher-type-domain', true);
    setValue('domain-patterns', domains.join('\n'));
    setValue('regex-pattern', '');
    setValue('host-hints', '');
  } else {
    setChecked('matcher-type-url', true);
    setValue('regex-pattern', '');
    setValue('host-hints', '');
    setValue('domain-patterns', '');
  }
}

export function openAddProvider(editProvider = null) {
  const modal = byId('source-dialog');
  const title = byId('modal-title');
  const form = byId('source-form');
  if (!modal || !title || !form) {
    console.error('Provider modal elements not found');
    return;
  }
  const isEdit = editProvider !== null;
  title.textContent = i18n(isEdit ? 'provider_list_edit_tooltip' : 'editor_add_provider');
  if (isEdit && state.customRules.providers[editProvider]) {
    fillProviderForm(editProvider, state.customRules.providers[editProvider]);
  } else {
    form.reset();
    setValue('host-hints', '');
    setChecked('matcher-type-url', true);
  }
  showPatternChoice();
  byId('matcher-type-url')?.addEventListener('change', showPatternChoice);
  byId('matcher-type-domain')?.addEventListener('change', showPatternChoice);
  form.dataset.editProvider = editProvider || '';
  modal.classList.add('show');
}

function showPatternChoice() {
  const useUrl = !!byId('matcher-type-url')?.checked;
  const show = (id, visible) => {
    const group = byId(id);
    if (group) group.style.display = visible ? 'block' : 'none';
  };
  show('regex-pattern-group', useUrl);
  show('host-hints-group', useUrl);
  show('lk-domain-patterns-group', !useUrl);
}

export function closeProviderDialog() {
  const modal = byId('source-dialog');
  const form = byId('source-form');
  if (!modal || !form) return;
  modal.classList.remove('show');
  form.reset();
  delete form.dataset.editProvider;
}

async function readProviderForm(form) {
  const formData = new FormData(form);
  const providerName = formData.get('provider-name') || byId('provider-name').value;
  const patternType = formData.get('pattern-type');
  const regexPattern = byId('regex-pattern').value || '';
  const values = {
    providerName,
    patternType,
    regexPattern,
    hostHints: normalizeHostHintsValue(byId('host-hints').value || ''),
    domainPatterns: (byId('domain-patterns').value || '')
      .split('\n')
      .map(pattern => pattern.trim())
      .filter(pattern => pattern !== ''),
    block: byId('provider-block').checked,
    redirectTab: byId('redirect-tab').checked
  };
  const alert = async (key, ...args) => {
    await modalAlert(i18n(key, ...args));
    return null;
  };
  if (!providerName) return alert('editor_provider_name_required');
  if (patternType === 'regexPattern') {
    if (!hasText(regexPattern)) return alert('editor_pattern_required');
    try {
      new RegExp(regexPattern);
    } catch (error) {
      return alert('editor_invalid_regex_pattern', error.message);
    }
  } else if (patternType === 'domainPatterns') {
    if (values.domainPatterns.length === 0) return alert('editor_pattern_required');
    const invalid = values.domainPatterns.find(pattern => !isPlausibleDomainPattern(pattern));
    if (invalid !== undefined) return alert('editor_invalid_domain_pattern', invalid);
  } else {
    return alert('editor_pattern_required');
  }
  return values;
}

export async function submitProviderDialog(event) {
  event.preventDefault();
  const form = byId('source-form');
  const values = await readProviderForm(form);
  if (!values) return;
  const { providerName, patternType } = values;
  const editProvider = form.dataset.editProvider;
  const isEdit = editProvider !== '';
  if (
    providerName !== editProvider &&
    Object.prototype.hasOwnProperty.call(state.customRules.providers, providerName)
  ) {
    await modalAlert(i18n('editor_provider_name_exists'));
    return;
  }

  const existing = isEdit ? state.customRules.providers[editProvider] : null;
  const provider = withRulesList(existing ? JSON.parse(JSON.stringify(existing)) : blankProvider());
  if (values.block) provider.block = true;
  else delete provider.block;
  if (values.redirectTab) provider.redirectTab = true;
  else delete provider.redirectTab;
  if (patternType === 'regexPattern') {
    provider.regexPattern = values.regexPattern;
    if (values.hostHints) provider.hostHints = values.hostHints;
    else delete provider.hostHints;
    delete provider.domainPatterns;
  } else {
    provider.domainPatterns = values.domainPatterns;
    delete provider.regexPattern;
    delete provider.hostHints;
  }

  try {
    if (isEdit && editProvider !== providerName) delete state.customRules.providers[editProvider];
    state.customRules.providers[providerName] = trimmedForEditor(provider);
    await writeCustomRules();
    closeProviderDialog();
    updateUI();
    await selectProvider(providerName);
  } catch (_) {
    await modalAlert(i18n('save_failed'));
  }
}

export function renameProvider(providerName) {
  openAddProvider(providerName);
}

export function duplicateProvider(providerName) {
  const provider = state.customRules.providers[providerName];
  if (!provider) return;
  const base = `${providerName}_${i18n('editor_copy')}`;
  let newName = base;
  for (let counter = 1; state.customRules.providers[newName]; counter++) newName = `${base}_${counter}`;
  state.customRules.providers[newName] = JSON.parse(JSON.stringify(provider));
  writeCustomRules();
  updateUI();
  selectProvider(newName);
}

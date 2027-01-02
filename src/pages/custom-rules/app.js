/*
 * Linkumori — src/pages/custom-rules/app.js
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
 * Page set-up: the four views and their URL fragments, the static
 * translations, and the event wiring of the page's fixed controls.
 */

import { connectDisabledRulesPage, openDisabledRules } from './disabled-rules-page.js';
import { setupFAQ } from './faq.js';
import { downloadCustomRules, importRulesFile } from './import-export.js';
import {
  removeOpenProvider,
  renameProvider,
  submitProviderDialog,
  closeProviderDialog,
  saveOpenProvider,
  openAddProvider
} from './provider-actions.js';
import { connectImportDialog } from './provider-import.js';
import { connectProviderPanel, openProviderPanel } from './provider-list-modal.js';
import { exitEditor } from './provider-list.js';
import { setupTestLab } from './rule-test-lab.js';
import { state } from './state.js';
import { enforceRules, readCustomRules } from './store.js';
import { byId, i18n, setHTMLContent } from './utils.js';
import { loadWhitelist, setupWhitelistUI } from './whitelist.js';

const VIEW_FOR_HASH = Object.freeze({
  '#customrule': 'rules',
  '#provider-list': 'provider-list'
});
const HASH_FOR_VIEW = Object.freeze({
  rules: '#customrule',
  'provider-list': '#provider-list'
});

let navigateToView = null;

export function openRulesView(viewName) {
  if (navigateToView) navigateToView(viewName);
}

function setupSections() {
  const bar = document.querySelector('.cr-sectiontabs');
  if (!bar) return;
  const tabs = [...bar.querySelectorAll('.cr-subtab')];
  let active = 'providers';
  const show = (section, focus = false) => {
    if (!tabs.some(tab => tab.dataset.section === section)) section = 'providers';
    active = section;
    for (const tab of tabs) {
      const on = tab.dataset.section === section;
      tab.classList.toggle('active', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
      tab.tabIndex = on ? 0 : -1;
      if (on && focus) tab.focus();
    }
    for (const pane of document.querySelectorAll('.cr-section-pane')) {
      pane.hidden = pane.dataset.section !== section;
    }
    const fileActions = byId('provider-file-actions');
    if (fileActions) fileActions.hidden = section !== 'providers';
  };
  bar.addEventListener('click', event => {
    const tab = event.target.closest('.cr-subtab');
    if (tab) show(tab.dataset.section);
  });
  bar.addEventListener('keydown', event => {
    const index = tabs.findIndex(tab => tab.dataset.section === active);
    const rtl = getComputedStyle(bar).direction === 'rtl';
    const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[event.key];
    let next = null;
    if (step) next = tabs[(index + step + tabs.length) % tabs.length];
    else if (event.key === 'Home') next = tabs[0];
    else if (event.key === 'End') next = tabs[tabs.length - 1];
    if (!next) return;
    event.preventDefault();
    show(next.dataset.section, true);
  });
  document.addEventListener('linkumori:provider-editor', event => {
    if (event.detail?.open) show('providers');
  });
  show('providers');
}

function setupViews() {
  const panels = {
    rules: byId('lk-custom-rules-view'),
    'provider-list': byId('provider-list-view')
  };
  if (Object.values(panels).some(panel => !panel)) return;

  const applyView = viewName => {
    const known = Object.hasOwn(panels, viewName) ? viewName : 'rules';
    for (const [name, panel] of Object.entries(panels)) panel.classList.toggle('active', name === known);
  };
  navigateToView = viewName => {
    const hash = HASH_FOR_VIEW[viewName] || '#customrule';
    if (window.location.hash === hash) applyView(viewName);
    else window.location.hash = hash;
  };

  window.addEventListener('hashchange', () => applyView(VIEW_FOR_HASH[window.location.hash] || 'rules'));
  applyView(VIEW_FOR_HASH[window.location.hash] || 'rules');
}

export function initializeApp() {
  setupViews();
  setupSections();
  setupFAQ();
  connectDisabledRulesPage();
  connectImportDialog();
  connectProviderPanel();
  connectControls();
  setupWhitelistUI();
  loadWhitelist();
  const rulesReady = readCustomRules();
  const hash = window.location.hash;
  if (hash === '#disabled-rules' || hash === '#disabled-rule' || hash === '#rule-activation') {
    openDisabledRules().catch(error => console.error('Error loading disabled rules page:', error));
  }
  rulesReady
    .then(() => {
      if (window.location.hash === '#provider-list') openProviderPanel();
    })
    .catch(error => console.error('Error loading initial custom rules view:', error));
}

export function initializeTheme() {
  globalThis.LinkumoriAppearance.initializeThemeToggle(null);
}

const on = (id, type, listener) => byId(id)?.addEventListener(type, listener);

function closeOnBackdrop(id, close) {
  const modal = byId(id);
  modal?.addEventListener('click', event => {
    if (event.target === modal) close();
  });
}

function connectControls() {
  on('add-provider-btn', 'click', () => openAddProvider());
  on('modal-close', 'click', closeProviderDialog);
  on('dialog-dismiss', 'click', closeProviderDialog);
  on('source-form', 'submit', submitProviderDialog);

  on('save-provider-btn', 'click', saveOpenProvider);
  on('edit-provider-name-btn', 'click', () => {
    if (state.currentProvider) renameProvider(state.currentProvider);
  });
  on('delete-provider-btn', 'click', removeOpenProvider);
  on('exit-editor-btn', 'click', exitEditor);

  const importInput = byId('bring-in-file-box');
  if (importInput) on('import-rules-btn', 'click', () => importInput.click());
  on('export-rules-btn', 'click', downloadCustomRules);
  importInput?.addEventListener('change', importRulesFile);

  on('enforce-rules-btn', 'click', enforceRules);

  closeOnBackdrop('source-dialog', closeProviderDialog);
  setupTestLab();

  window.addEventListener('beforeunload', event => {
    if (!state.hasUnsavedChanges) return;
    event.preventDefault();
    event.returnValue = '';
    return '';
  });
}

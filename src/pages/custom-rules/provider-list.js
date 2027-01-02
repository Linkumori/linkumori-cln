/*
 * Linkumori — src/pages/custom-rules/provider-list.js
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
 * The sidebar's provider list, and opening and closing a provider in the
 * editor.
 */

import { duplicateProvider, renameProvider, showNoProvider } from './provider-actions.js';
import { editorMarkup, connectEditor } from './provider-editor.js';
import { state } from './state.js';
import {
  byId,
  editorIcon,
  escapeHtml,
  numberForReader,
  i18n,
  modalConfirm,
  setHTMLContent,
  setEditorStatus
} from './utils.js';

const EDITOR_BUTTON_IDS = ['save-provider-btn', 'edit-provider-name-btn', 'delete-provider-btn', 'exit-editor-btn'];

export function setEditorButtonsDisplay(display) {
  for (const id of ['studio-state', ...EDITOR_BUTTON_IDS]) {
    const element = byId(id);
    if (element) element.style.display = display;
  }
  const open = display !== 'none';
  document.querySelector('.cr-layout')?.classList.toggle('is-editing', open);
  document.dispatchEvent(new CustomEvent('linkumori:provider-editor', { detail: { open } }));
}

async function confirmDiscard() {
  return !state.hasUnsavedChanges || modalConfirm(i18n('editor_unsaved_changes'));
}

export async function exitEditor() {
  if (!(await confirmDiscard())) return;
  state.currentProvider = null;
  state.isEditing = false;
  state.hasUnsavedChanges = false;
  drawSidebar();
  showNoProvider();
}

export async function selectProvider(providerName) {
  if (!(await confirmDiscard())) return;
  state.currentProvider = providerName;
  state.isEditing = true;
  state.hasUnsavedChanges = false;
  drawSidebar();
  openInEditor();
}

export function drawSidebar() {
  const list = byId('provider-list');
  if (!list) return;
  list.replaceChildren();
  for (const name of Object.keys(state.customRules.providers)) {
    const item = sidebarRow(name);
    if (item) list.appendChild(item);
  }
}

function sidebarRow(providerName) {
  try {
    const item = document.createElement('li');
    item.className = 'source-entry';
    item.dataset.provider = providerName;
    if (state.currentProvider === providerName) item.classList.add('active');
    const name = escapeHtml(providerName);
    const action = (kind, labelKey, icon) => `
                <button type="button" class="provider-action-btn ${kind}-provider-btn" data-provider="${name}" title="${i18n(labelKey)}" aria-label="${escapeHtml(i18n(labelKey))}">
                    ${editorIcon(icon, 12)}
                </button>`;
    setHTMLContent(
      item,
      `
            <span class="provider-name" title="${name}">${name}</span>
            <div class="provider-actions">${action('edit', 'editor_edit_name', 'edit')}${action('duplicate', 'editor_duplicate', 'duplicate')}
            </div>
        `
    );
    item.addEventListener('click', event => {
      if (!event.target.closest('.provider-actions')) selectProvider(providerName);
    });
    const onAction = (selector, handler) =>
      item.querySelector(selector)?.addEventListener('click', event => {
        event.stopPropagation();
        handler(providerName);
      });
    onAction('.edit-provider-btn', renameProvider);
    onAction('.duplicate-provider-btn', duplicateProvider);
    return item;
  } catch (error) {
    console.error('Error creating provider list item:', error);
    return null;
  }
}

export function showProviderTotal() {
  const element = byId('source-tally');
  if (!element) return;
  const count = Object.keys(state.customRules.providers).length;
  element.textContent = numberForReader(count);
  element.className = `status-indicator ${count > 0 ? 'status-valid' : 'status-invalid'}`;
}

function openInEditor() {
  const provider = state.currentProvider ? state.customRules.providers[state.currentProvider] : undefined;
  if (!provider) {
    showNoProvider();
    return;
  }
  const list = byId('provider-list');
  if (list) list.style.display = '';
  const title = byId('editor-title');
  if (title) title.textContent = i18n('editor_editing', state.currentProvider);
  setEditorButtonsDisplay('inline-flex');
  const content = byId('studio-body');
  if (!content) return;
  setHTMLContent(content, editorMarkup(provider));
  connectEditor();
  setEditorStatus('valid', i18n('status_valid_json'));
}

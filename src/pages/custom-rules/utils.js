/*
 * Linkumori — src/pages/custom-rules/utils.js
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
 * Helpers shared by the custom rules editor modules: element lookup,
 * escaping, translation, background calls, dialogs and stored flags.
 */

const pageUtils = globalThis.LinkumoriPageUtils;

export const byId = id => document.getElementById(id);

export const escapeHtml = pageUtils.escapeHtml;
export const setHTMLContent = pageUtils.setHTML;
export const { readableDomain, normalizeDomain } = pageUtils;
export const { THEME_SETTING, adoptTheme } = globalThis.LinkumoriAppearance;

export const EXCLUSIONS_SETTING = 'customrules_import_exclusions';

export const askBackground = (operation, ...args) => globalThis.LinkumoriBackground.call(operation, ...args);

export const i18n = (key, ...substitutions) => pageUtils.translate(key, substitutions);

export const numberForReader = number => pageUtils.formatNumber(number, { maximumFractionDigits: 0 });

export const isRecordObject = LinkumoriRuleFormat.isObject;

export function editorIcon(name, size = 12) {
  return globalThis.LinkumoriUiIcons.render(name, {
    width: size,
    height: size,
    fill: 'currentColor',
    'aria-hidden': 'true',
    focusable: 'false'
  });
}

export function modalAlert(message) {
  const modal = window.LinkumoriDialogs;
  if (typeof modal?.notify === 'function') return modal.notify(message);
  console.warn('Modal API missing, alert suppressed:', message);
  return Promise.resolve();
}

export function modalConfirm(message) {
  const modal = window.LinkumoriDialogs;
  if (typeof modal?.ask === 'function') return modal.ask(message);
  console.warn('Modal API missing, confirm defaulted to false:', message);
  return Promise.resolve(false);
}

export function setEditorStatus(type, message) {
  const status = byId('studio-state');
  if (!status) return;
  status.className = `status-indicator status-${type}`;
  status.textContent = message;
}

export const LINT_FOLDED_KEY = 'linkumori-lint-collapsed';
export const RUN_ORDER_FOLDED_KEY = 'linkumori-run-order-collapsed';

export function storedFlag(key) {
  try {
    return localStorage.getItem(key) === 'true';
  } catch (_) {
    return false;
  }
}

export function storeFlag(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch (_) {}
}

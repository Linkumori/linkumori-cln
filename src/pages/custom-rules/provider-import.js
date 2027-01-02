/*
 * Linkumori — src/pages/custom-rules/provider-import.js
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
 * The import dialog: copies providers from the bundled rules or from the
 * active rules into the custom rules. Providers can also be excluded from
 * their source here (see import-exclusions.js).
 */

import {
  includeAllAgain,
  excludeSelected,
  nameOfRuleSource,
  excludedFromImport,
  readExclusions,
  applyRuleChanges,
  drawExclusions
} from './import-exclusions.js';
import { totalEntries, asPatternList } from './rule-syntax.js';
import { state } from './state.js';
import { writeCustomRules, updateUI } from './store.js';
import {
  askBackground,
  byId,
  escapeHtml,
  numberForReader,
  i18n,
  modalAlert,
  modalConfirm,
  setHTMLContent
} from './utils.js';

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

export function connectImportDialog() {
  const modal = byId('intake-dialog');
  const openButton = byId('import-from-rules-btn');
  if (!openButton || !modal) return;

  openButton.addEventListener('click', openImportDialog);
  byId('provider-import-modal-close')?.addEventListener('click', closeImportDialog);
  byId('intake-dismiss')?.addEventListener('click', closeImportDialog);
  byId('intake-confirm')?.addEventListener('click', importSelection);
  byId('intake-disable-selected')?.addEventListener('click', excludeSelected);
  byId('provider-import-disabled-clear-btn')?.addEventListener('click', clearExcludedProviders);
  modal.addEventListener('click', event => {
    if (event.target === modal) closeImportDialog();
  });
  const sources = modal.querySelector('.source-source-items');
  sources?.addEventListener('click', event => {
    const item = event.target.closest('.source-source-entry');
    if (item && sources.contains(item) && item.dataset.source) chooseSource(item.dataset.source);
  });
  const search = byId('source-find');
  search?.addEventListener('input', () => filterProviders(search.value));
  byId('select-all-btn')?.addEventListener('click', selectEverything);
  byId('clear-selection-btn')?.addEventListener('click', selectNone);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && modal.classList.contains('show')) closeImportDialog();
  });
}

async function clearExcludedProviders() {
  if (!(await modalConfirm(i18n('provider_import_disabled_clear_confirm')))) return;
  await includeAllAgain(state.currentRuleSource);
  await applyRuleChanges();
  drawExclusions();
  listSourceProviders(state.currentRuleSource);
  refreshSourceCounts();
}

async function openImportDialog() {
  const modal = byId('intake-dialog');
  if (!modal) return;
  state.selectedProviders.clear();
  state.currentRuleSource = 'bundled';
  modal.classList.add('show');
  document.body.style.overflow = 'hidden';
  await readExclusions();
  await countSources();
  chooseSource('bundled');
  modal.querySelector(FOCUSABLE)?.focus();
}

function closeImportDialog() {
  const modal = byId('intake-dialog');
  if (!modal) return;
  modal.classList.remove('show');
  document.body.style.overflow = '';
  state.selectedProviders.clear();
  state.availableRuleSources = {};
  byId('import-from-rules-btn')?.focus();
}

async function countSources() {
  try {
    const [bundled, active] = await Promise.allSettled([
      readShippedRules(),
      readRules('fetchSetting', 'LinkumoriRulesData')
    ]);
    state.availableRuleSources.bundled =
      bundled.status === 'fulfilled'
        ? bundled.value
        : { metadata: { name: 'Bundled Rules', source: 'bundled' }, providers: {} };
    state.availableRuleSources.activeProviders = active.status === 'fulfilled' ? active.value : null;
    refreshSourceCounts();
  } catch (error) {
    console.error('Error loading rule sources:', error);
    showImportProblem(i18n('load_failed_because', error.message));
  }
}

async function readRules(operation, ...args) {
  const rules = await askBackground(operation, ...args);
  if (rules && rules.providers) return rules;
  throw new Error(i18n('provider_import_no_bundled_rules'));
}

async function readShippedRules() {
  try {
    return await readRules('builtInRulesData');
  } catch (error) {
    throw new Error(i18n('load_failed_because', error.message));
  }
}

export function refreshSourceCounts() {
  const count = byId('active-provider-tally');
  const sources = state.availableRuleSources;
  if (!count || !sources.bundled) return;
  const providers = Object.values((sources.activeProviders || sources.bundled).providers || {});
  count.textContent = numberForReader(providers.filter(provider => !excludedFromImport('bundled', provider)).length);
}

function chooseSource(source) {
  state.currentRuleSource = source;
  for (const item of document.querySelectorAll('.source-source-entry')) {
    item.classList.toggle('active', item.dataset.source === source);
  }
  state.selectedProviders.clear();
  showSelectionCount();
  drawExclusions();
  listSourceProviders(source);
}

function showImportProblem(message) {
  const grid = byId('source-grid');
  if (!grid) return;
  setHTMLContent(
    grid,
    `
            <div class="source-fault">
                <span>${escapeHtml(message)}</span>
            </div>
        `
  );
}

export function listSourceProviders(source) {
  const grid = byId('source-grid');
  if (!grid) return;
  const providers = state.availableRuleSources[source]?.providers;
  if (!providers) {
    showImportProblem(i18n('provider_import_no_providers_found', nameOfRuleSource(source)));
    return;
  }
  const names = Object.keys(providers).filter(name => !excludedFromImport(source, providers[name]));
  if (names.length === 0) {
    setHTMLContent(
      grid,
      `
            <div class="source-loading">
                <span>${i18n('provider_import_no_providers_found', nameOfRuleSource(source))}</span>
            </div>
        `
    );
    return;
  }
  setHTMLContent(grid, names.map(name => importCard(name, providers[name], source)).join(''));
  for (const card of grid.querySelectorAll('.source-tile')) {
    card.addEventListener('click', event => {
      if (event.target.type !== 'checkbox') toggleCard(card.dataset.provider);
    });
    card.querySelector('.source-tile-checkbox')?.addEventListener('change', event => {
      event.stopPropagation();
      setProviderSelected(card.dataset.provider, event.target.checked);
    });
  }
}

function cardStat(titleKey, text) {
  return `<span class="source-tile-stat" title="${i18n(titleKey)}">${text}</span>`;
}

function importCard(name, provider, source) {
  const domainPatterns = asPatternList(provider.domainPatterns);
  const rules = totalEntries(provider.rules);
  const exceptions = totalEntries(provider.exceptions);
  const alreadyCustom = state.customRules.providers[name] !== undefined;
  const domains = domainPatterns.join(', ');
  const urlTitle = provider.regexPattern || (domainPatterns.length > 0 ? domains : '');
  const urlText =
    provider.regexPattern || (domainPatterns.length > 0 ? `Domain: ${domains}` : i18n('provider_no_url_pattern'));
  const counted = (count, titleKey, abbrKey) =>
    count > 0 ? cardStat(titleKey, `${numberForReader(count)} ${i18n(abbrKey)}`) : '';
  return `
        <div class="source-tile ${alreadyCustom ? 'provider-card-exists' : ''}" data-provider="${escapeHtml(name)}" data-source="${source}">
            <div class="source-tile-top">
                <h4 class="source-tile-name" title="${escapeHtml(name)}">${escapeHtml(name)}</h4>
                <input type="checkbox" class="source-tile-checkbox">
            </div>
            <div class="source-tile-url" title="${escapeHtml(urlTitle)}">${escapeHtml(urlText)}</div>
            <div class="source-tile-stats">
                ${counted(rules, 'provider_import_rules', 'label_rules')}
                ${counted(exceptions, 'label_exceptions', 'provider_import_exceptions_abbr')}
                ${counted(domainPatterns.length, 'provider_import_domain_patterns', 'provider_import_domain_patterns_abbr')}
                ${provider.block ? cardStat('provider_import_block', i18n('label_yes')) : ''}
                ${provider.cleanHistory === false ? cardStat('provider_import_clean_history_abbr', i18n('provider_import_clean_history_abbr')) : ''}
            </div>
            ${alreadyCustom ? `<div style="font-size: 10px; color: var(--button-warning); margin-top: 4px;">${i18n('provider_import_exists_in_custom')}</div>` : ''}
        </div>
    `;
}

const cardFor = name => document.querySelector(`[data-provider="${name}"]`);

function setProviderSelected(name, selected) {
  if (selected) state.selectedProviders.add(name);
  else state.selectedProviders.delete(name);
  cardFor(name)?.classList.toggle('selected', selected);
  showSelectionCount();
}

function toggleCard(name) {
  const selected = !state.selectedProviders.has(name);
  setProviderSelected(name, selected);
  const checkbox = cardFor(name)?.querySelector('.source-tile-checkbox');
  if (checkbox) checkbox.checked = selected;
}

function selectEverything() {
  for (const card of document.querySelectorAll('.source-tile:not([style*="display: none"])')) {
    if (!card.dataset.provider) continue;
    setProviderSelected(card.dataset.provider, true);
    const checkbox = card.querySelector('.source-tile-checkbox');
    if (checkbox) checkbox.checked = true;
  }
}

function selectNone() {
  for (const card of document.querySelectorAll('.source-tile.selected')) {
    if (!card.dataset.provider) continue;
    setProviderSelected(card.dataset.provider, false);
    const checkbox = card.querySelector('.source-tile-checkbox');
    if (checkbox) checkbox.checked = false;
  }
  state.selectedProviders.clear();
  showSelectionCount();
}

function filterProviders(searchTerm) {
  const term = searchTerm.toLowerCase().trim();
  for (const card of document.querySelectorAll('.source-tile')) {
    const url = card.querySelector('.source-tile-url')?.textContent.toLowerCase() || '';
    card.style.display = card.dataset.provider.toLowerCase().includes(term) || url.includes(term) ? 'block' : 'none';
  }
}

export function showSelectionCount() {
  const count = state.selectedProviders.size;
  const label = byId('picked-tally');
  if (label) label.textContent = i18n('provider_import_selected_count', numberForReader(count));
  for (const id of ['intake-confirm', 'intake-disable-selected']) {
    const button = byId(id);
    if (button) button.disabled = count === 0;
  }
}

async function importSelection() {
  if (state.selectedProviders.size === 0) return;
  const confirmButton = byId('intake-confirm');
  if (confirmButton) {
    confirmButton.disabled = true;
    confirmButton.textContent = i18n('status_working');
  }
  try {
    const source = state.availableRuleSources[state.currentRuleSource];
    if (!source || !source.providers) throw new Error(i18n('import_nothing'));
    let imported = 0;
    let skipped = 0;
    let overwritten = 0;
    for (const name of state.selectedProviders) {
      const provider = source.providers[name];
      if (!provider || excludedFromImport(state.currentRuleSource, provider)) {
        skipped++;
        continue;
      }
      if (state.customRules.providers[name]) overwritten++;
      state.customRules.providers[name] = JSON.parse(JSON.stringify(provider));
      imported++;
    }
    await writeCustomRules();
    updateUI();
    closeImportDialog();
    const lines = [i18n('import_done'), i18n('provider_import_imported_count', imported)];
    if (overwritten > 0) lines.push(i18n('provider_import_overwritten_count', overwritten));
    if (skipped > 0) lines.push(i18n('provider_import_skipped_count', skipped));
    await modalAlert(lines.join('\n'));
  } catch (error) {
    console.error('Error importing providers:', error);
    await modalAlert(i18n('import_failed', error.message));
  } finally {
    if (confirmButton) {
      confirmButton.disabled = false;
      confirmButton.textContent = i18n('provider_import_import');
    }
  }
}

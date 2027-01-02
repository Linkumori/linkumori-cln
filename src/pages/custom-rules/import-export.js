/*
 * Linkumori — src/pages/custom-rules/import-export.js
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
 * Exporting the custom rules to a file, and importing a file: this
 * editor's export, or a plain Linkumori rules file ({ providers }). An
 * export also carries the pinned ids of switched-off rules from the
 * built-in and remote lists, so importing reproduces the same switches.
 */

import { applyRuleChanges } from './import-exclusions.js';
import { lintProvider } from './lint.js';
import { showNoProvider } from './provider-actions.js';
import { writeSwitchedOff, writePins } from './rule-ids.js';
import { checkListFields, checkEntries, normalizeHostHintsValue, asPatternList } from './rule-syntax.js';
import { refreshRulesStatus } from './rules-status.js';
import { state } from './state.js';
import { writeCustomRules, updateUI } from './store.js';
import { i18n, isRecordObject, modalAlert, modalConfirm } from './utils.js';

const EXPORT_FILE_NAME = 'linkumori_custom_rules.json';

function exportableRuleIdPins() {
  const disabled = new Set(state.disabledProviderRuleIds);
  return state.providerRuleIdPins
    .map(pin => ({ ...pin, disableKeys: pin.disableKeys.filter(key => disabled.has(key)) }))
    .filter(pin => pin.disableKeys.length > 0);
}

function exportData() {
  const { providers } = state.customRules;
  return {
    format: 'linkumori-custom-rules-export',
    version: 1,
    exportedAt: new Date().toISOString(),
    linkumoriCustomRules: {
      providers: providers || {}
    },
    rulePins: exportableRuleIdPins()
  };
}

export async function downloadCustomRules() {
  try {
    const url = URL.createObjectURL(new Blob([JSON.stringify(exportData(), null, 2)], { type: 'application/json' }));
    browser.downloads.download({ url, filename: EXPORT_FILE_NAME, saveAs: true }).catch(() => {
      const link = document.createElement('a');
      link.href = url;
      link.download = EXPORT_FILE_NAME;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    });
  } catch (_) {
    await modalAlert(i18n('export_failed'));
  }
}

async function takeOverPins(pins) {
  if (pins.length === 0) return;
  pins.forEach(pin => {
    state.providerRuleIdPins = LinkumoriIdPins.mergePin(state.providerRuleIdPins, pin);
  });
  state.disabledProviderRuleIds = [
    ...new Set([...state.disabledProviderRuleIds, ...pins.flatMap(pin => pin.disableKeys)])
  ];
  await writePins();
  await writeSwitchedOff();
  await applyRuleChanges();
}

function rulesContainer(imported) {
  if (isRecordObject(imported.linkumoriCustomRules)) return imported.linkumoriCustomRules;
  return imported;
}

function readImportedProviders(imported) {
  const { providers } = rulesContainer(imported);
  return isRecordObject(providers) ? providers : null;
}

function checkImported(providers) {
  if (!providers || Object.keys(providers).length === 0) throw new Error(i18n('import_nothing'));
  for (const [name, provider] of Object.entries(providers)) {
    checkListFields(provider, name);
    checkEntries(provider, name);
    provider.hostHints = normalizeHostHintsValue(provider.hostHints);
    if (!provider.hostHints) delete provider.hostHints;
    const domains = asPatternList(provider.domainPatterns);
    if (!provider.regexPattern && domains.length === 0) {
      throw new Error(i18n('editor_pattern_required', name));
    }
    if (provider.regexPattern && domains.length > 0) {
      throw new Error(i18n('editor_pattern_exclusive', name));
    }
    if (provider.regexPattern) new RegExp(provider.regexPattern);
    if (domains.length > 0) provider.domainPatterns = domains;
    const lintError = lintProvider(provider, name).find(problem => problem.severity === 'error');
    if (lintError) throw new Error(lintError.message);
  }
}

// Custom rules are kept with every filter and request type written in full.
function writeOutSource(file) {
  if (!['resourceTypes', 'shortFilters'].some(key => Object.hasOwn(file, key))) return file;
  const [problem] = LinkumoriRuleFormat.sourceKeyProblems(file);
  if (problem) throw new Error(problem);
  return LinkumoriRuleValues.writeOutSource(file);
}

function checkImportedFile(file) {
  if (!isRecordObject(file)) throw new Error(i18n('import_invalid_file'));
  const updated = LinkumoriRuleValues.updateOldFile;
  const imported = isRecordObject(file.linkumoriCustomRules)
    ? { ...file, linkumoriCustomRules: updated(file.linkumoriCustomRules) }
    : writeOutSource(updated(file));
  const clnProblem = LinkumoriIdentity.clnVersionIssue(imported);
  if (clnProblem) throw new Error(clnProblem);
  const exported = isRecordObject(imported.linkumoriCustomRules);
  const formProblems = LinkumoriRuleFormat.findWrittenFormProblems(
    exported ? imported.linkumoriCustomRules : imported,
    {
      file: !exported
    }
  );
  if (formProblems.length > 0) throw new Error(formProblems[0]);

  const providers = readImportedProviders(imported);
  const hasProviders = !!providers && Object.keys(providers).length > 0;
  const pins = LinkumoriIdPins.tidyPins(imported.rulePins).filter(pin => pin.disableKeys.length > 0);
  if (!hasProviders && pins.length === 0) throw new Error(i18n('import_invalid_file'));
  if (hasProviders) checkImported(providers);
  return { hasProviders, providers, pins };
}

async function applyImport({ hasProviders, providers, pins }) {
  if (!(await modalConfirm(i18n('editor_import_confirm')))) return;
  if (hasProviders) {
    state.customRules = { providers };
    await writeCustomRules();
  }
  await takeOverPins(pins);
  await refreshRulesStatus();
  updateUI();
  showNoProvider();
}

export function importRulesFile(event) {
  const input = event.target;
  const file = input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const imported = JSON.parse(String(reader.result || '').replace(/^﻿/, ''));
      await applyImport(checkImportedFile(imported));
    } catch (error) {
      await modalAlert(i18n('import_failed', error.message));
    } finally {
      input.value = '';
    }
  };
  reader.readAsText(file);
}

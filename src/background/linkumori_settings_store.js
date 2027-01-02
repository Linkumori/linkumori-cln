/*
 * Linkumori — src/background/linkumori_settings_store.js
 * Copyright (c) 2026–2027 Subham Mahesh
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
 * The settings the background works with: one in-memory copy
 * (globalThis.liveSettings) read from browser.storage.local once, and the ways
 * changes reach the disk again. Published as globalThis.LinkumoriSettings.
 *
 *   ready()            the settings, once they have been read
 *   isLoaded()         whether they have been read; until then they are defaults
 *   get(key)           one setting
 *   set(key, value)    change a known setting and write it
 *   setMany(values)    change several in one write; gives the keys that changed
 *   save(keys)         write these settings now
 *   saveLater(keys)    write these settings within a minute (counters, log)
 *   flush()            write what saveLater has waiting, now
 *   isOwnWrite(...)    whether a storage change is only the echo of a write here
 *   exportAll()        the settings backup a user downloads
 *   isAvailable()      whether extension storage exists at all
 */
(function (root) {
  'use strict';
  const STATE = root.LinkumoriStorageState;
  const known = key => Object.prototype.hasOwnProperty.call(STATE.defaults, key);
  const copy = value => (value == null ? value : JSON.parse(JSON.stringify(value)));
  const area = () => root.browser.storage.local;

  root.liveSettings = copy(STATE.defaults);
  let loaded = false;
  let loading = null;

  async function readFromDisk() {
    const stored = (await area().get(null)) || {};
    const settings = copy(STATE.defaults);
    for (const [key, value] of Object.entries(stored)) if (known(key)) settings[key] = STATE.normalize(key, value);
    root.liveSettings = settings;
    loaded = true;
    return settings;
  }
  function ready() {
    if (loaded) return Promise.resolve(root.liveSettings);
    loading ||= readFromDisk().catch(error => {
      loading = null;
      throw error;
    });
    return loading;
  }

  // What was written here last, per key, until storage.onChanged reports it.
  // By then the live value may have moved on (a counter, the log), so taking
  // the reported value back would lose what happened in between.
  const written = new Map();
  const WRITES_REMEMBERED = 5;
  function isOwnWrite(key, newValue) {
    const texts = written.get(key);
    const index = texts ? texts.indexOf(JSON.stringify(newValue)) : -1;
    if (index >= 0 && index < texts.length - 1) texts.splice(0, index + 1);
    else written.delete(key);
    return index >= 0;
  }

  async function save(keys) {
    const values = {};
    for (const key of [keys].flat()) {
      if (typeof key !== 'string' || !(key in root.liveSettings)) continue;
      const text = JSON.stringify(root.liveSettings[key]);
      if (text === undefined) continue;
      values[key] = JSON.parse(text);
      written.set(key, [...(written.get(key) || []), text].slice(-WRITES_REMEMBERED));
    }
    if (Object.keys(values).length) await area().set(values);
    return true;
  }

  const BATCH_ALARM = 'linkumori-deferred-storage-save';
  const BATCH_DELAY_MS = 60 * 1000;
  const waiting = new Set();
  let batchTimer = null;
  let writingBatch = null;
  function cancelBatchTimers() {
    clearTimeout(batchTimer);
    batchTimer = null;
    Promise.resolve(root.browser?.alarms?.clear?.(BATCH_ALARM)).catch(() => {});
  }
  function writeBatch() {
    if (writingBatch) return writingBatch;
    if (!waiting.size) return Promise.resolve(true);
    const keys = [...waiting];
    waiting.clear();
    cancelBatchTimers();
    writingBatch = save(keys)
      .catch(error => {
        console.error('Linkumori: batched settings write failed', error);
        for (const key of keys) waiting.add(key);
      })
      .finally(() => {
        writingBatch = null;
        if (waiting.size) scheduleBatch();
      });
    return writingBatch;
  }
  function scheduleBatch() {
    if (batchTimer) return;
    batchTimer = setTimeout(writeBatch, BATCH_DELAY_MS);
    const when = Date.now() + BATCH_DELAY_MS;
    Promise.resolve(root.browser?.alarms?.create?.(BATCH_ALARM, { when })).catch(() => {});
  }
  function saveLater(keys) {
    for (const key of [keys].flat()) if (typeof key === 'string' && key) waiting.add(key);
    if (waiting.size) scheduleBatch();
    return Promise.resolve(true);
  }
  async function flush() {
    if (writingBatch) await writingBatch;
    return writeBatch();
  }
  root.browser?.alarms?.onAlarm?.addListener(alarm => {
    if (alarm?.name === BATCH_ALARM) void writeBatch();
  });

  async function get(key) {
    return root.liveSettings[key];
  }
  async function set(key, value) {
    await setMany({ [key]: value });
    return root.liveSettings[key];
  }
  // One storage write, so listeners see one change. If it fails, the live
  // settings go back to what is on disk.
  async function setMany(values) {
    if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('Invalid settings');
    const keys = Object.keys(values);
    const unknown = keys.find(key => !known(key));
    if (unknown !== undefined) throw new Error(`Unknown setting key: ${unknown}`);
    const before = Object.fromEntries(keys.map(key => [key, root.liveSettings[key]]));
    for (const key of keys) root.liveSettings[key] = STATE.normalize(key, values[key]);
    const changed = keys.filter(key => JSON.stringify(before[key]) !== JSON.stringify(root.liveSettings[key]));
    // Rules written from outside no longer match the hash of the last load.
    if (changed.includes('LinkumoriRulesData')) root.liveSettings.rulesHash = '';
    try {
      await save(keys);
    } catch (error) {
      Object.assign(root.liveSettings, before);
      throw error;
    }
    return changed;
  }

  const NOT_EXPORTED = new Set(['linkumori-theme', 'linkumori-custom-themes', 'rulesHash', 'ruleLoadError']);
  const EXPORTED_AS_TEXT = {
    LinkumoriRulesData: { providers: {} },
    custom_rules: { providers: {} },
    activityLog: [],
    userWhitelist: [],
    historyApiWhitelist: [],
    remoteRulescache: null
  };
  function exportAll() {
    const manifest = root.browser.runtime.getManifest();
    const rules = root.liveSettings.rulesMetadata || {};
    const backup = {
      exportMetadata: {
        ExtensionName: manifest.name,
        extensionVersion: manifest.version,
        exportDate: new Date().toISOString(),
        rulesName: rules.name || 'Unknown',
        rulesVersion: rules.version || 'Unknown',
        rulesLicense: rules.license || 'Unknown'
      }
    };
    for (const [key, value] of Object.entries(root.liveSettings)) {
      if (NOT_EXPORTED.has(key)) continue;
      if (!(key in EXPORTED_AS_TEXT)) backup[key] = copy(value);
      else backup[key] = typeof value === 'string' ? value : JSON.stringify(value ?? EXPORTED_AS_TEXT[key]);
    }
    return backup;
  }

  function isAvailable() {
    return !!root.browser?.storage?.local;
  }

  root.LinkumoriSettings = Object.freeze({
    ready,
    isLoaded: () => loaded,
    get,
    set,
    setMany,
    save,
    saveLater,
    flush,
    isOwnWrite,
    exportAll,
    isAvailable
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

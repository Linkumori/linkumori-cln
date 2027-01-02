/*
 * Linkumori — src/pages/linkumori_cleaning_tool.js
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
 * The Link Cleaner tab of the settings page (ui/html/settings.html#cleaner):
 * cleans pasted URLs, one per line, with the same request engine as
 * navigation, and copies the result. The settings page owns the title,
 * theme and translations; this only wires the tab.
 */
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  let statusTimer = 0;

  const t = globalThis.LinkumoriPageUtils.translate;

  function showStatus(text, state = 'ok') {
    const node = $('clip-state');
    if (!node) return;
    node.textContent = text;
    node.dataset.state = state;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      node.textContent = '';
      delete node.dataset.state;
    }, 4000);
  }

  async function cleanEnteredLinks() {
    const input = $('input-urls'),
      output = $('output-urls'),
      button = $('clean-urls-button');
    if (!input || !output || !button) return;
    const lines = input.value.split(/\r?\n/);
    const urls = lines.map(line => line.trim());
    if (!urls.some(Boolean)) {
      output.value = '';
      showStatus(t('nothing_to_copy'), 'error');
      input.focus();
      return;
    }

    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    let failures = 0;
    try {
      const results = await Promise.all(
        urls.map(async (url, index) => {
          if (!url) return '';
          try {
            const result = await globalThis.LinkumoriBackground.call('tidyLink', url, {
              type: 'main_frame',
              method: 'GET'
            });
            return typeof result === 'string' ? result : String(result?.url || url);
          } catch (_) {
            failures += 1;
            return lines[index];
          }
        })
      );
      output.value = results.join('\n');
      const count = urls.filter(Boolean).length;
      showStatus(
        failures ? t('cleaning_tool_some_failed', [count - failures, failures]) : t('cleaning_tool_done', count),
        failures ? 'error' : 'ok'
      );
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  }

  async function copyURLs() {
    const value = $('output-urls')?.value || '';
    if (!value.trim()) {
      showStatus(t('nothing_to_copy'), 'error');
      return;
    }
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access unavailable');
      await navigator.clipboard.writeText(value);
      showStatus(t('copied'));
    } catch (_) {
      showStatus(t('copy_failed'), 'error');
    }
  }

  async function initialize() {
    if (!$('cleaner')) return;
    $('clean-urls-button')?.addEventListener('click', () => {
      void cleanEnteredLinks().catch(error => showStatus(error.message, 'error'));
    });
    $('copy-urls-button')?.addEventListener('click', () => {
      void copyURLs();
    });
    $('input-urls')?.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        void cleanEnteredLinks();
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
  else void initialize();
})();

/*
 * Linkumori — src/pages/linkumori_site_blocked_alert.js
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
 * Linkumori blocked-navigation page: explain the decision and allow an explicit visit.
 */
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  // Allows the site in this tab, then opens it. Back skips this page.
  async function openAnyway(url) {
    const tab = await browser.tabs.getCurrent().catch(() => null);
    await globalThis.LinkumoriBackground.call('openBlockedSite', tab?.id, url).catch(() => {});
    location.replace(url);
  }
  async function initialize() {
    const query = new URLSearchParams(location.search);
    const targetUrl = query.get('url') || query.get('source') || '';
    document.title = $('title').textContent;
    const visit = $('page');
    const parsed = (() => {
      try {
        return new URL(targetUrl);
      } catch (_) {
        return null;
      }
    })();
    if (visit) {
      visit.hidden = !parsed || !['http:', 'https:'].includes(parsed.protocol);
      if (!visit.hidden) {
        visit.href = parsed.href;
        visit.rel = 'noopener noreferrer';
        visit.title = parsed.href;
        visit.addEventListener('click', event => {
          event.preventDefault();
          void openAnyway(parsed.href);
        });
      }
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
  else void initialize();
})();

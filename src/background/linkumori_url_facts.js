/*
 * Linkumori — src/background/linkumori_url_facts.js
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
 * Facts about a URL the background needs before cleaning it. Published as
 * globalThis.LinkumoriUrlFacts.
 */
(function (root) {
  'use strict';
  function parse(value) {
    try {
      return new URL(value);
    } catch (_) {
      return null;
    }
  }

  function isLocalNetwork(value) {
    const host = parse(value)?.hostname.toLowerCase() || '';
    if (host === 'localhost') return true;
    const looksLikeAddress = /^[0-9.]+$/.test(host) || host.includes(':');
    const ranger = root.IpTools;
    if (!looksLikeAddress || !ranger?.valid?.(host)) return false;
    try {
      const address = ranger.parse(host);
      return address.inPrivateRange() || address.inSpecialRange();
    } catch (_) {
      return false;
    }
  }

  function parameterCount(value) {
    const url = parse(value);
    if (!url) return 0;
    let count = [...url.searchParams.keys()].length;
    const fragment = url.hash;
    const queryStart = fragment.startsWith('#?') ? -1 : fragment.indexOf('?');
    if (queryStart >= 0)
      count += fragment
        .slice(queryStart + 1)
        .split('&')
        .filter(Boolean).length;
    return count;
  }

  root.LinkumoriUrlFacts = Object.freeze({ isLocalNetwork, parameterCount });
})(typeof globalThis !== 'undefined' ? globalThis : this);

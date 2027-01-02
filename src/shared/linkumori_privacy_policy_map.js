/*
 * Linkumori — src/shared/linkumori_privacy_policy_map.js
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
 * Privacy policy versions shown on the legal page and in Settings.
 *
 * Each entry maps a version key to its Markdown file and to its language's
 * own name. Paths are relative to the pages in ui/html/.
 * Published as globalThis.LinkumoriPrivacyPolicyMap.
 */
(function (root) {
  'use strict';

  root.LinkumoriPrivacyPolicyMap = Object.freeze({
    defaultVersion: 'en_global',
    versions: Object.freeze([
      Object.freeze({
        key: 'en_global',
        path: '../../privacy.md',
        label: 'English'
      })
    ])
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

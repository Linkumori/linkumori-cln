/*
 * Linkumori — src/shared/linkumori_badge_color.js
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
 * The colour of the number on the toolbar badge: white or near-black,
 * whichever is easier to read on the badge colour. A see-through badge
 * colour is judged as it looks on a light or dark toolbar.
 *
 * Exposes globalThis.linkumoriBadgeTextColor(color, onDark).
 */
(function (root) {
  'use strict';

  const WHITE = '#FFFFFF';
  const BLACK = '#111111';
  const LIGHT_TOOLBAR = 249;
  const DARK_TOOLBAR = 28;

  function badgeTextColor(color, onDark = false) {
    const hex = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(String(color || ''));
    if (!hex) return WHITE;
    const alpha = hex[2] ? parseInt(hex[2], 16) / 255 : 1;
    const behind = onDark ? DARK_TOOLBAR : LIGHT_TOOLBAR;
    const channel = index => {
      const value = (parseInt(hex[1].slice(index, index + 2), 16) * alpha + behind * (1 - alpha)) / 255;
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    };
    const luminance = 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
    // Contrast with white against contrast with #111111 (luminance 0.0056).
    return 1.05 / (luminance + 0.05) >= (luminance + 0.05) / 0.0556 ? WHITE : BLACK;
  }

  root.linkumoriBadgeTextColor = badgeTextColor;
})(typeof globalThis !== 'undefined' ? globalThis : this);

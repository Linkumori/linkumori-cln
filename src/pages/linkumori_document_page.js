/*
 * Linkumori — src/pages/linkumori_document_page.js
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
 * Runs the pages that scripts/build-license-html.js generates (the
 * Logical Short License and NOTICE pages): the theme toggle in the header, the
 * version shown beside the name, and the Copy buttons on boxed notices.
 * Load it after theme_bootstrap.js.
 */
(() => {
  const { LinkumoriAppearance: appearance, browser: extension } = globalThis;

  if (appearance) {
    document.getElementById('theme-toggle')?.addEventListener('click', () => {
      appearance.toggleTheme().catch(() => {});
    });
  }

  const versionLabel = document.getElementById('version');
  try {
    const number = extension?.runtime?.getManifest?.()?.version;
    if (versionLabel && number) versionLabel.textContent = number;
  } catch (_) {}

  function showCopied(button, copied) {
    button.textContent = copied ? 'Copied' : 'Copy';
    button.classList.toggle('done', copied);
  }

  // Copies the notice next to the button, or selects it where pages can't copy.
  function copyNotice({ currentTarget: button }) {
    const notice = button.parentElement.querySelector('pre');
    if (navigator.clipboard?.writeText) {
      const confirm = () => {
        showCopied(button, true);
        setTimeout(showCopied, 1500, button, false);
      };
      navigator.clipboard.writeText(notice.textContent).then(confirm, () => {});
      return;
    }
    const everything = document.createRange();
    everything.selectNodeContents(notice);
    const picked = window.getSelection();
    picked.removeAllRanges();
    picked.addRange(everything);
  }
  for (const button of document.querySelectorAll('button.copy')) button.addEventListener('click', copyNotice);
})();

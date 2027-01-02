/*
 * Linkumori — src/pages/linkumori_about.js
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
 * Legal tab of the settings page (ui/html/settings.html#legal), the former
 * legal and welcome page: shows the license and privacy
 * policy, records consent, and saves the optional features chosen there.
 */
(() => {
  'use strict';

  try {
    document.documentElement.classList.add('look-preload');
  } catch (_) {}

  const consent = LinkumoriConsentState;
  const KEYS = consent.STORAGE_KEYS;
  const CONSENT_KEYS = [KEYS.accepted, KEYS.policyVersion, KEYS.signature, KEYS.adult];
  const LICENSE_FILE = '../../COPYRIGHT.txt';
  // Optional features offered on first install, and their switches.
  const EXTRAS = [
    ['searchLinkFixEnabled', 'legal-search-link-fix-enabled-toggle'],
    ['redirectionEnabled', 'legal-redirection-enabled-toggle'],
    ['etagReplacementEnabled', 'legal-etag-filtering-toggle']
  ];
  const EXTRA_KEYS = EXTRAS.map(([key]) => key);
  // Sections shown in the first-install walkthrough before and after "Next".
  const WELCOME_PARTS = ['welcome-section-header', 'welcome-section-card'];
  const EXTRA_PARTS = ['optional-features-section-header', 'optional-features-section-card'];
  const DOCUMENT_PARTS = [
    'privacy-section-header',
    'privacy-section-card',
    'license-section-header',
    'license-section-card'
  ];
  const FILE_BUTTONS = {
    license: ['copy-license-btn', 'download-license-btn'],
    privacy: ['copy-privacy-btn', 'download-privacy-btn']
  };

  const page = {
    licenseText: '',
    privacyText: '',
    privacyVersion: '',
    privacyVersions: {},
    privacyDefault: '',
    extrasSaved: {},
    extrasDraft: {},
    savingExtras: false,
    ready: false
  };
  let reviewAfterAge = null;

  const byId = id => document.getElementById(id);
  const putHtml = globalThis.LinkumoriPageUtils.setHTML;
  const { linkedText } = globalThis.LinkumoriPageUtils;
  const truthy = value => value === true || value === 'true';
  const hasLocalStorage = () => typeof browser !== 'undefined' && Boolean(browser.storage?.local);
  const showParts = (ids, visible) => {
    for (const id of ids) {
      const node = byId(id);
      if (node) node.style.display = visible ? '' : 'none';
    }
  };

  const text = globalThis.LinkumoriPageUtils.translate;

  function arrivedFrom() {
    try {
      return new URLSearchParams(location.search || '').get('source') || '';
    } catch (_) {
      return '';
    }
  }

  function layOutWalkthrough() {
    const guided = arrivedFrom() === 'first_install';
    showParts(WELCOME_PARTS, guided);
    showParts(EXTRA_PARTS, guided);
    showParts(DOCUMENT_PARTS, !guided);
    showParts(['welcome-next-btn'], guided);
  }

  const policyVersion = () => consent.currentVersions().policyVersion;
  const consentSignature = () =>
    consent.createTextSignature({
      title: text('popup_consent_title'),
      description: text('popup_consent_description'),
      checkbox: text('popup_consent_checkbox')
    });

  // ---- modals ----

  function openModal(id, focusId) {
    const modal = byId(id);
    if (!modal) return false;
    modal.style.display = 'flex';
    requestAnimationFrame(() => modal.classList.add('show'));
    const target = focusId && byId(focusId);
    if (target) {
      setTimeout(() => {
        try {
          target.focus();
        } catch (_) {}
      }, 50);
    }
    return true;
  }

  function closeModal(id) {
    const modal = byId(id);
    if (!modal) return;
    modal.classList.remove('show');
    modal.style.display = 'none';
  }

  const isOpen = id => Boolean(byId(id)?.classList.contains('show'));
  const canUninstall = () => typeof browser !== 'undefined' && typeof browser.management?.uninstallSelf === 'function';

  function openWithdrawInfo() {
    if (!byId('withdraw-consent-modal')) return;
    const uninstall = byId('withdraw-consent-modal-uninstall');
    if (uninstall) {
      uninstall.hidden = !canUninstall();
      uninstall.disabled = !canUninstall();
    }
    openModal('withdraw-consent-modal', 'withdraw-consent-modal-close');
  }

  const closeWithdrawInfo = () => closeModal('withdraw-consent-modal');

  function openUninstallConfirm() {
    if (!openModal('withdraw-uninstall-confirm-modal', 'withdraw-uninstall-confirm-modal-cancel')) {
      uninstallNow().catch(() => {});
    }
  }

  function cancelUninstall() {
    closeModal('withdraw-uninstall-confirm-modal');
    toast(text('legal_consent_withdraw_uninstall_cancelled'), 'info');
  }

  // Withdrawing consent means removing the add-on.
  async function uninstallNow(button = byId('withdraw-uninstall-confirm-modal-proceed')) {
    if (!canUninstall()) {
      toast(text('legal_consent_withdraw_uninstall_unavailable'), 'error');
      return false;
    }
    try {
      if (button) button.disabled = true;
      await browser.management.uninstallSelf({ showConfirmDialog: false });
      return true;
    } catch (_) {
      if (button) button.disabled = false;
      toast(text('legal_consent_withdraw_uninstall_failed'), 'error');
      return false;
    }
  }

  function askAge(thenReview) {
    if (!byId('legal-adult-consent-modal')) {
      openReview(thenReview);
      return;
    }
    reviewAfterAge = thenReview;
    openModal('legal-adult-consent-modal', 'legal-adult-consent-modal-confirm');
  }

  function closeAgeQuestion() {
    closeModal('legal-adult-consent-modal');
    reviewAfterAge = null;
  }

  async function reviewAfterAgeCheck(kind) {
    if (await adultConfirmed()) openReview(kind);
    else askAge(kind);
  }

  async function confirmAge() {
    const kind = reviewAfterAge;
    try {
      await browser.storage.local.set({ [KEYS.adult]: true, [KEYS.accepted]: await policyAccepted() });
      closeAgeQuestion();
      await refreshConsent();
      const status = await readConsent();
      if (kind !== 'privacy') {
        toast(text('status_saved'), 'success');
      } else if (!status.legalAccepted) {
        openReview('privacy');
      } else {
        toast(text('legal_consent_saved'), 'success');
      }
    } catch (_) {
      toast(text('save_failed'), 'error');
    }
  }

  async function declineAge() {
    const button = byId('legal-adult-consent-modal-decline');
    try {
      if (button) button.disabled = true;
      await browser.storage.local.set({ [KEYS.adult]: false, [KEYS.accepted]: false });
    } catch (_) {}
    closeAgeQuestion();
    await refreshConsent();
    if (!(await uninstallNow(button)) && button) button.disabled = false;
  }

  // The policy in the Settings page's document window; accepting it there saves consent.
  const openReview = () =>
    LinkumoriSettingsWindows.reviewDocument('privacy', {
      intro: text('legal_document_review_privacy_intro'),
      yes: text('legal_document_review_privacy_accept'),
      accept: acceptPolicy,
      version: page.privacyVersion || page.privacyDefault,
      onVersion: async version => {
        await loadPrivacy(version);
        const select = byId('privacy-version-selector');
        if (select) select.value = page.privacyVersion;
      }
    });

  const versionLabel = (key, entry) => entry?.label || key;

  function fillVersionChoices(select) {
    select.replaceChildren();
    for (const [key, entry] of Object.entries(page.privacyVersions)) {
      const option = document.createElement('option');
      option.value = key;
      option.textContent = versionLabel(key, entry);
      select.appendChild(option);
    }
  }

  // ---- optional features ----

  const extrasChanged = () => EXTRA_KEYS.some(key => truthy(page.extrasDraft[key]) !== truthy(page.extrasSaved[key]));

  function showExtras() {
    for (const [key, switchId] of EXTRAS) {
      const toggle = byId(switchId);
      if (!toggle) continue;
      const on = truthy(page.extrasDraft[key]);
      toggle.classList.toggle('active', on);
      toggle.setAttribute('aria-checked', on ? 'true' : 'false');
      toggle.disabled = page.savingExtras;
    }
    const save = byId('optional-feature-save-btn');
    if (save) {
      save.disabled = page.savingExtras || !extrasChanged();
      save.textContent = page.savingExtras ? text('status_saving') : text('button_save');
    }
    const note = byId('extras-remark');
    if (!note) return;
    const pending = extrasChanged();
    note.classList.toggle('pending', pending);
    if (page.savingExtras) {
      note.textContent = text('status_saving');
    } else if (pending) {
      note.textContent = text('legal_optional_features_note_pending');
    } else {
      note.textContent = text('legal_optional_features_note_default');
    }
  }

  async function loadExtras() {
    const allOff = Object.fromEntries(EXTRA_KEYS.map(key => [key, false]));
    page.extrasSaved = { ...allOff };
    page.extrasDraft = { ...allOff };
    try {
      if (!hasLocalStorage()) {
        showExtras();
        return;
      }
      const saved = await browser.storage.local.get(EXTRA_KEYS);
      for (const key of EXTRA_KEYS) {
        page.extrasSaved[key] = truthy(saved[key]);
        page.extrasDraft[key] = truthy(saved[key]);
      }
    } catch (_) {
      page.extrasSaved = { ...allOff };
      page.extrasDraft = { ...allOff };
    }
    showExtras();
  }

  async function flipExtra(key) {
    if (page.savingExtras) return;
    const next = !truthy(page.extrasDraft[key]);
    // Turning redirection handling on needs the warning first.
    const allowed = key === 'redirectionEnabled' && next ? LinkumoriSettingsWindows.warnAboutRedirects() : true;
    if (!(await allowed)) return;
    page.extrasDraft[key] = next;
    showExtras();
  }

  async function saveExtras() {
    if (page.savingExtras || !extrasChanged()) return;
    page.savingExtras = true;
    showExtras();
    const background = globalThis.LinkumoriBackground;
    try {
      if (typeof browser === 'undefined' || typeof browser.runtime?.sendMessage !== 'function') {
        throw new Error('Browser runtime messaging unavailable.');
      }
      await background.call(
        'applySettings',
        Object.fromEntries(EXTRA_KEYS.map(key => [key, truthy(page.extrasDraft[key])]))
      );
      page.extrasSaved = { ...page.extrasDraft };
      showExtras();
      toast(text('status_saved'), 'success');
    } catch (_) {
      toast(text('save_failed'), 'error');
    } finally {
      page.savingExtras = false;
      showExtras();
    }
  }

  // ---- consent ----

  async function readConsent() {
    const version = policyVersion();
    const unknown = {
      accepted: false,
      legalAccepted: false,
      adultAccepted: false,
      currentVersion: version,
      canAccept: version !== null
    };
    try {
      if (!hasLocalStorage()) return unknown;
      const signature = consentSignature();
      const saved = await browser.storage.local.get(CONSENT_KEYS);
      const acceptedVersion = Number(saved[KEYS.policyVersion] || 0);
      const adultAccepted = saved[KEYS.adult] === true;
      const savedSignature = typeof saved[KEYS.signature] === 'string' ? saved[KEYS.signature] : '';
      const legalAccepted = consent.isPolicyVersionAccepted(acceptedVersion, version);
      const accepted = consent.isCurrentAcceptance({
        policyVersion: version,
        acceptedPolicyVersion: acceptedVersion,
        adultAccepted
      });
      // Keep the stored signature in step with what was accepted. The summary
      // flag is left to the background (linkumori_consent_gate.js).
      if (legalAccepted && savedSignature !== signature) {
        await browser.storage.local.set({ [KEYS.signature]: signature });
      }
      return {
        accepted,
        legalAccepted: Boolean(legalAccepted),
        adultAccepted,
        currentVersion: version,
        canAccept: version !== null
      };
    } catch (_) {
      return unknown;
    }
  }

  function noticeText() {
    const from = arrivedFrom();
    if (from === 'consent_update') {
      return text('legal_consent_notice_update');
    }
    if (from === 'first_install') {
      return text('legal_consent_notice_default');
    }
    return text('legal_consent_notice_default');
  }

  function showNotice() {
    const notice = byId('legal-consent-notice');
    if (notice) notice.textContent = noticeText();
  }

  function showConsent(status) {
    const badge = byId('legal-consent-status');
    const line = byId('legal-consent-status-text');
    const accept = byId('legal-consent-accept-btn');
    const age = byId('legal-adult-consent-open-btn');
    if (badge) {
      badge.classList.toggle('accepted', status.accepted);
      badge.classList.toggle('lk-not-accepted', !status.accepted);
    }
    if (line) {
      if (status.accepted) {
        line.textContent = text('legal_consent_status_accepted');
      } else if (!status.adultAccepted) {
        line.textContent = text('legal_consent_status_required');
      } else {
        line.textContent = text('legal_consent_status_required');
      }
    }
    if (accept) {
      accept.disabled = status.legalAccepted || !status.canAccept;
      accept.textContent = status.legalAccepted
        ? text('legal_consent_button_accepted')
        : text('popup_consent_accept_button');
    }
    if (age) {
      age.hidden = status.adultAccepted;
      age.disabled = status.adultAccepted;
    }
    showSettingsButton(status.accepted);
    lockTabs(status);
  }

  async function refreshConsent() {
    showNotice();
    showConsent(await readConsent());
  }

  async function policyAccepted() {
    const version = policyVersion();
    if (version === null || !hasLocalStorage()) return false;
    const saved = await browser.storage.local.get([KEYS.policyVersion]);
    return consent.isPolicyVersionAccepted(saved[KEYS.policyVersion], version);
  }

  async function adultConfirmed() {
    if (!hasLocalStorage()) return false;
    const saved = await browser.storage.local.get([KEYS.adult]);
    return saved[KEYS.adult] === true;
  }

  async function acceptPolicy() {
    const button = byId('legal-consent-accept-btn');
    const version = policyVersion();
    if (version === null) {
      toast(text('legal_consent_error_version_unavailable'), 'error');
      return false;
    }
    try {
      const adult = await adultConfirmed();
      if (!adult) {
        toast(text('legal_consent_adult_required'), 'error');
        return false;
      }
      const signature = consentSignature();
      if (button) button.disabled = true;
      await browser.storage.local.set({
        [KEYS.accepted]: adult,
        [KEYS.policyVersion]: version,
        [KEYS.signature]: signature
      });
      await refreshConsent();
      toast(text('legal_consent_saved'), 'success');
      return true;
    } catch (_) {
      if (button) button.disabled = false;
      toast(text('save_failed'), 'error');
      return false;
    }
  }

  // ---- documents ----

  const loadingHtml = () =>
    `<p style="text-align: center; color: var(--text-muted); font-style: normal;">${text('status_loading')}</p>`;
  const plainHtml = value => `<pre class="plain-text-document">${linkedText(value)}</pre>`;

  function markdownHtml(markdown) {
    if (!markdown || !markdown.trim()) return loadingHtml();
    try {
      const renderer = globalThis.LinkumoriMarkdown;
      if (typeof renderer?.render === 'function') return renderer.render(markdown);
    } catch (error) {
      console.warn('Markdown rendering failed, falling back to plain text.', error);
    }
    return linkedText(markdown)
      .split(/\n\s*\n/)
      .filter(part => part.trim().length > 0)
      .map(part => `<p style="margin-bottom: 16px; line-height: 1.7;">${part.replace(/\n/g, '<br>')}</p>`)
      .join('\n');
  }

  async function showFile(path, targetId, onLoaded) {
    const target = byId(targetId);
    if (!target) return false;
    try {
      target.className = 'main-area loading';
      const waiting = document.createElement('span');
      waiting.textContent = text('status_loading');
      target.replaceChildren(waiting);
      const response = await fetch(path, { cache: 'no-cache', headers: { Accept: 'text/plain,*/*' } });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      const body = await response.text();
      if (!body || !body.trim()) throw new Error(text('import_invalid_file'));
      const lower = path.toLowerCase();
      target.className = 'main-area';
      putHtml(target, lower.endsWith('.md') || lower.endsWith('.markdown') ? markdownHtml(body) : plainHtml(body));
      target.scrollTop = 0;
      if (typeof onLoaded === 'function') onLoaded(body);
      return true;
    } catch (error) {
      target.className = 'main-area error';
      const box = document.createElement('div');
      box.style.textAlign = 'center';
      box.style.padding = '20px';
      const heading = document.createElement('strong');
      heading.textContent = text('load_failed');
      const detail = document.createElement('span');
      detail.style.fontSize = '13px';
      detail.style.color = 'var(--text-muted)';
      detail.textContent = error?.message ? error.message : '';
      box.append(heading, document.createElement('br'), document.createElement('br'), detail);
      target.replaceChildren(box);
      return false;
    }
  }

  function readVersionMap() {
    const config = globalThis.LinkumoriPrivacyPolicyMap;
    if (!config || !Array.isArray(config.versions) || config.versions.length === 0) {
      throw new Error('Invalid privacy policy map config');
    }
    const versions = {};
    for (const entry of config.versions) {
      if (!entry || typeof entry !== 'object') continue;
      const usable = value => typeof value === 'string' && value.trim();
      if (!usable(entry.key) || !usable(entry.path)) continue;
      versions[entry.key] = {
        path: entry.path,
        label: typeof entry.label === 'string' ? entry.label : null
      };
    }
    const keys = Object.keys(versions);
    if (!keys.length) throw new Error('No valid privacy version entries');
    page.privacyVersions = versions;
    page.privacyDefault =
      typeof config.defaultVersion === 'string' && versions[config.defaultVersion] ? config.defaultVersion : keys[0];
    page.privacyVersion = page.privacyDefault;
  }

  function setUpVersionChoice() {
    const select = byId('privacy-version-selector');
    if (!select) return;
    select.replaceChildren();
    if (!Object.keys(page.privacyVersions).length) {
      select.disabled = true;
      return;
    }
    select.disabled = false;
    fillVersionChoices(select);
    select.value = page.privacyVersion;
    select.addEventListener('change', async () => {
      if (!page.privacyVersions[select.value]) return;
      page.privacyVersion = select.value;
      await loadPrivacy(select.value);
    });
  }

  function setFileButtons(kind, enabled) {
    for (const id of FILE_BUTTONS[kind] || []) {
      const button = byId(id);
      if (!button) continue;
      button.disabled = !enabled;
      button.style.opacity = enabled ? '1' : '0.6';
    }
  }

  // Loads a policy version, falling back to the default version if it fails.
  async function loadPrivacy(version = page.privacyVersion) {
    const entry = page.privacyVersions[version] || page.privacyVersions[page.privacyDefault];
    if (!entry) return false;
    page.privacyVersion = version in page.privacyVersions ? version : page.privacyDefault;
    setFileButtons('privacy', false);
    const loaded = await showFile(entry.path, 'privacy-content', body => {
      page.privacyText = body;
      setFileButtons('privacy', true);
    });
    if (loaded || page.privacyVersion === page.privacyDefault) return loaded;
    toast(text('privacy_version_load_failed'), 'error');
    page.privacyVersion = page.privacyDefault;
    const select = byId('privacy-version-selector');
    if (select) select.value = page.privacyDefault;
    return loadPrivacy(page.privacyDefault);
  }

  function loadLicense() {
    setFileButtons('license', false);
    return showFile(LICENSE_FILE, 'license-content', body => {
      page.licenseText = body;
      setFileButtons('license', true);
    });
  }

  async function loadDocuments() {
    const outcomes = await Promise.allSettled([loadLicense(), loadPrivacy(page.privacyVersion)]);
    return outcomes.some(outcome => outcome.status === 'fulfilled');
  }

  function copyOut(value, done) {
    if (!value) {
      toast(text('nothing_to_copy'), 'error');
      return;
    }
    try {
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard
          .writeText(value)
          .then(() => toast(done, 'success'))
          .catch(() => copyByHand(value, done));
      } else {
        copyByHand(value, done);
      }
    } catch (_) {
      toast(text('copy_failed'), 'error');
    }
  }

  function copyByHand(value, done) {
    const area = document.createElement('textarea');
    area.value = value;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand('copy');
      toast(done, 'success');
    } catch (_) {
      toast(text('copy_failed'), 'error');
    }
    document.body.removeChild(area);
  }

  const SERIF = "'MFB Oldstyle', 'Liberation Serif', Georgia, serif";
  // Stylesheet of a downloaded document: [selector, declarations] pairs.
  const PRINT_RULES = [
    [
      'body',
      `font-family: ${SERIF}; line-height: 1.8; max-width: 850px; margin: 0 auto; padding: 40px; color: #1d1c1a; background: #fbfaf7; font-size: 16px`
    ],
    [
      'h1, h2, h3, h4, h5, h6',
      `font-family: ${SERIF}; color: #1d1c1a; margin-top: 2em; margin-bottom: 0.8em; font-weight: 400; line-height: 1.3`
    ],
    ['h1', 'font-size: 2.2em; text-align: center; border-bottom: 2px solid #1d1c1a; padding-bottom: 0.5em'],
    ['h2', 'font-size: 1.8em; margin-top: 2.5em'],
    ['h3', 'font-size: 1.5em'],
    ['h4', 'font-size: 1.3em'],
    ['h5', 'font-size: 1.1em'],
    ['h6', 'font-size: 1em'],
    ['p', 'margin-bottom: 1.2em; text-align: justify; hyphens: auto'],
    ['a', 'color: #1f4e79; text-decoration: underline'],
    ['a:hover', 'color: #163a5c'],
    [
      'code',
      `font-family: ${SERIF}; background: #f3f1ec; padding: 2px 4px; border: 1px solid #e4e0d8; border-radius: 2px; font-size: 0.9em`
    ],
    [
      'pre',
      `font-family: ${SERIF}; background: #f3f1ec; padding: 20px; border: 1px solid #e4e0d8; border-radius: 4px; overflow-x: auto; margin: 1.5em 0; line-height: 1.4`
    ],
    ['table', 'border-collapse: collapse; width: 100%; margin: 2em 0; font-size: 0.95em; border: 2px solid #1d1c1a'],
    ['th, td', 'border: 1px solid #5f5b54; padding: 14px 18px; text-align: left; vertical-align: top'],
    [
      'th',
      `background: #e4e0d8; color: #1d1c1a; font-weight: 400; font-family: ${SERIF}; border-bottom: 2px solid #1d1c1a`
    ],
    ['tr:nth-child(even)', 'background: #f3f1ec'],
    ['tr:nth-child(odd)', 'background: #ffffff'],
    ['tr:hover', 'background: #f3f1ec'],
    [
      'hr',
      'border: none; border-top: 1px solid #1d1c1a; margin: 3em 0; width: 50%; margin-left: auto; margin-right: auto'
    ],
    ['ul, ol', 'margin: 1.2em 0; padding-left: 2em'],
    ['li', 'margin-bottom: 0.5em; line-height: 1.6'],
    [
      'blockquote',
      'margin: 1.5em 2em; padding: 1em 2em; border-left: 4px solid #e4e0d8; background: #f3f1ec; font-style: normal'
    ],
    ['strong', 'font-weight: 400'],
    ['em', 'font-style: normal'],
    [
      '@media print',
      [
        ['body', 'font-size: 12pt; line-height: 1.6'],
        ['h1, h2, h3, h4, h5, h6', 'page-break-after: avoid'],
        ['p, table, blockquote', 'page-break-inside: avoid']
      ]
    ],
    [
      '@media (max-width: 768px)',
      [
        ['body', 'padding: 20px; font-size: 14px'],
        ['table', 'font-size: 0.85em'],
        ['th, td', 'padding: 8px 10px']
      ]
    ]
  ];
  const ruleText = ([selector, body], pad = '') =>
    Array.isArray(body)
      ? `${pad}${selector} {\n${body.map(rule => ruleText(rule, pad + '  ')).join('\n')}\n${pad}}`
      : `${pad}${selector} { ${body}; }`;

  function documentPage(filename, html) {
    const title = filename
      .replace('.html', '')
      .replace(/[-_]/g, ' ')
      .replace(/\w\S*/g, word => word.charAt(0).toUpperCase() + word.substr(1).toLowerCase());
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title}</title>
<style>
${PRINT_RULES.map(rule => ruleText(rule)).join('\n')}
</style>
</head>
<body>
${html}
</body>
</html>`;
  }

  function saveFile(content, filename, done) {
    if (!content) {
      toast(text('nothing_to_download'), 'error');
      return;
    }
    try {
      const lower = filename.toLowerCase();
      const type = /\.(txt|dat)$/i.test(filename) ? 'text/plain;charset=utf-8' : 'text/html;charset=utf-8';
      // The license and policy documents (other than .txt files) download as styled HTML.
      const asPage = !lower.endsWith('.txt') && (lower.includes('license') || lower.includes('privacy'));
      const data = asPage ? documentPage(filename, markdownHtml(content)) : content;
      const url = URL.createObjectURL(new Blob([data], { type }));
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 100);
      toast(done, 'success');
    } catch (_) {
      toast(text('download_failed'), 'error');
    }
  }

  const TOAST_COLORS = {
    success: ['color-mix(in srgb, var(--bg-secondary) 88%, var(--accept-button) 12%)', 'var(--accept-button)'],
    error: ['color-mix(in srgb, var(--bg-secondary) 88%, var(--withdraw-button) 12%)', 'var(--withdraw-button)'],
    info: ['color-mix(in srgb, var(--bg-secondary) 90%, var(--button-primary) 10%)', 'var(--button-primary)']
  };

  function toast(message, kind = 'info') {
    document.querySelector('.lk-notification-toast')?.remove();
    const [background, border] = TOAST_COLORS[kind] || TOAST_COLORS.info;
    const note = document.createElement('div');
    note.className = `lk-notification-toast ${kind}`;
    note.textContent = message;
    note.style.cssText = [
      'position: fixed',
      'top: 16px',
      'right: 16px',
      'max-width: min(360px, calc(100vw - 32px))',
      'padding: 12px 14px',
      `background: ${background}`,
      'color: var(--text-primary)',
      `border: 1px solid ${border}`,
      'border-left-width: 3px',
      'border-radius: 8px',
      'box-shadow: 0 10px 24px var(--shadow-color)',
      'backdrop-filter: blur(10px)',
      'z-index: 10000',
      'font-size: 13px',
      'line-height: 1.45',
      'letter-spacing: 0.1px',
      'animation: notificationIn 0.18s ease-out forwards',
      'transform: translateY(-6px)',
      'opacity: 0'
    ].join('; ');
    document.body.appendChild(note);
    setTimeout(() => {
      note.style.animation = 'notificationOut 0.16s ease-in forwards';
      setTimeout(() => note.remove(), 180);
    }, 3000);
    if (document.getElementById('notification-toast-styles')) return;
    const style = document.createElement('style');
    style.id = 'notification-toast-styles';
    style.textContent = [
      '@keyframes notificationIn { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: translateY(0); } }',
      '@keyframes notificationOut { from { opacity: 1; transform: translateY(0); } to { opacity: 0; transform: translateY(-4px); } }'
    ].join('\n');
    document.head.appendChild(style);
  }

  // ---- wiring ----

  // License texts bundled with the add-on, offered as downloads.
  const BUNDLED_FILES = [
    ['download-mpl-btn', 'third-party/MPL-2.0.txt'],
    ['download-epl-btn', 'LICENSE', 'downloaded', 'Logical-Short-License.txt'],
    ['download-cc0-btn', 'third-party/fonts/MFB-Oldstyle/COPYING', 'downloaded', 'CC0-1.0.txt'],
    ['download-psl-btn', 'third-party/public_suffix_list.dat', 'downloaded']
  ];

  async function saveBundled(file, doneKey = 'downloaded', saveAs = file.split('/').pop()) {
    try {
      const response = await fetch(browser.runtime.getURL(file));
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      saveFile(await response.text(), saveAs, text(doneKey));
    } catch (_) {
      toast(text('download_failed'), 'error');
    }
  }

  function continueWalkthrough() {
    showParts(EXTRA_PARTS, false);
    showParts(DOCUMENT_PARTS, true);
    showParts(WELCOME_PARTS, false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const quietly = action => () => action().catch(() => {});

  // [element id, click handler]
  const CLICKS = [
    ['copy-license-btn', () => copyOut(page.licenseText, text('copied'))],
    ['download-license-btn', () => saveFile(page.licenseText, 'COPYRIGHT.txt', text('downloaded'))],
    ['copy-privacy-btn', () => copyOut(page.privacyText, text('copied'))],
    ['download-privacy-btn', () => saveFile(page.privacyText, 'privacy-policy.html', text('downloaded'))],
    ...BUNDLED_FILES.map(([id, file, doneKey, saveAs]) => [id, () => saveBundled(file, doneKey, saveAs)]),
    ['welcome-next-btn', continueWalkthrough],
    ['legal-consent-accept-btn', () => reviewAfterAgeCheck('privacy').catch(() => toast(text('save_failed'), 'error'))],
    ['legal-adult-consent-open-btn', () => askAge(null)],
    ['legal-adult-consent-modal-close', closeAgeQuestion],
    ['legal-adult-consent-modal-cancel', closeAgeQuestion],
    ['legal-adult-consent-modal-decline', quietly(declineAge)],
    ['legal-adult-consent-modal-confirm', quietly(confirmAge)],
    ['legal-consent-withdraw-info-btn', openWithdrawInfo],
    ['withdraw-consent-modal-close', closeWithdrawInfo],
    ['withdraw-consent-modal-acknowledge', closeWithdrawInfo],
    ['withdraw-consent-modal-uninstall', openUninstallConfirm],
    ['withdraw-uninstall-confirm-modal-close', cancelUninstall],
    ['withdraw-uninstall-confirm-modal-cancel', cancelUninstall],
    ['withdraw-uninstall-confirm-modal-proceed', quietly(() => uninstallNow())],
    ['optional-feature-save-btn', saveExtras]
  ];
  // Clicking a modal's backdrop (the modal element itself) closes it.
  const BACKDROPS = [
    ['legal-adult-consent-modal', closeAgeQuestion],
    ['withdraw-consent-modal', closeWithdrawInfo],
    ['withdraw-uninstall-confirm-modal', cancelUninstall]
  ];
  // Escape closes whichever of these is open, checked in this order.
  const ESCAPES = [
    ['withdraw-uninstall-confirm-modal', cancelUninstall],
    ['legal-adult-consent-modal', closeAgeQuestion],
    ['withdraw-consent-modal', closeWithdrawInfo]
  ];

  function wire() {
    for (const [id, act] of CLICKS) byId(id)?.addEventListener('click', act);
    for (const [id, act] of BACKDROPS) {
      const modal = byId(id);
      modal?.addEventListener('click', event => {
        if (event.target === modal) act();
      });
    }
    document.addEventListener('keydown', event => {
      for (const [id, act] of ESCAPES) if (event.key === 'Escape' && isOpen(id)) act();
    });
    for (const [key, switchId] of EXTRAS) {
      const toggle = byId(switchId);
      if (!toggle) continue;
      toggle.addEventListener('click', () => flipExtra(key));
      toggle.addEventListener('keydown', event => {
        if (event.key !== ' ' && event.key !== 'Enter') return;
        event.preventDefault();
        flipExtra(key);
      });
    }
    try {
      browser.storage?.onChanged?.addListener(onStorageChange);
    } catch (_) {}
  }

  function onStorageChange(changes, area) {
    if (area !== 'local') return;
    const theme = changes['linkumori-theme']?.newValue;
    if (theme) globalThis.LinkumoriAppearance.adoptTheme(theme);
    if (CONSENT_KEYS.some(key => changes[key])) refreshConsent().catch(() => showSettingsButton(false));
    const changed = EXTRA_KEYS.filter(key => Object.prototype.hasOwnProperty.call(changes, key));
    if (!changed.length) return;
    // A change made elsewhere replaces the draft only when nothing is pending here.
    const pending = extrasChanged();
    for (const key of changed) {
      const value = truthy(changes[key] && changes[key].newValue);
      page.extrasSaved[key] = value;
      if (!pending) page.extrasDraft[key] = value;
    }
    showExtras();
  }

  // Until consent is given, the settings navbar stays on the Legal tab.
  function lockTabs(status) {
    const tabs = globalThis.LinkumoriSettingsTabs;
    if (!tabs) return;
    if (status.canAccept && !status.accepted) tabs.lockTo('legal');
    else tabs.unlock();
  }

  function showSettingsButton(visible) {
    const button = byId('open-settings-btn');
    if (button) button.style.display = visible ? '' : 'none';
  }

  async function setUp() {
    try {
      readVersionMap();
    } catch (_) {
      toast(text('load_failed'), 'error');
    }
    layOutWalkthrough();
    showNotice();
    setUpVersionChoice();
    wire();
    await loadExtras();
    await refreshConsent();
  }

  async function start() {
    if (page.ready || !byId('legal')) return;
    readConsent().then(lockTabs, () => {});
    try {
      await setUp();
      await loadDocuments();
      page.ready = true;
    } catch (_) {
      // Set up once more without loading the documents.
      try {
        await setUp();
        page.ready = true;
      } catch (_) {}
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else setTimeout(start, 0);
})();

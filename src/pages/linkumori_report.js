/*
 * Linkumori — src/pages/linkumori_report.js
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
 * Report page (ui/html/report-issue.html): gathers the details of a problem with a
 * cleaned link into an issue report.
 */

const pick = selector => document.querySelector(selector);

const say = globalThis.LinkumoriPageUtils.translate;

function make(tag, attributes = {}, text = '') {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (text) node.textContent = text;
  return node;
}

const ISSUE_REPO = 'https://github.com/Linkumori/linkumori-cln/issues';
// Issue types that are about one URL, and those that are not.
const URL_ISSUES = ['tracking-not-removed', 'url-broken', 'false-positive'];
const OTHER_ISSUES = ['performance', 'ui-issue', 'feature-request', 'rule-suggestion'];
// GitHub label and type for each issue type.
const ISSUE_LABELS = {
  'tracking-not-removed': ['Url parameter not removed', 'bug'],
  'url-broken': ['URL Broken', 'bug'],
  'false-positive': ['False Positive', 'bug'],
  'ui-issue': ['UI Issue', 'bug'],
  performance: ['Performance', 'bug'],
  'feature-request': ['Feature Request', 'Feature'],
  'rule-suggestion': ['Rule Suggestion', 'Feature']
};

// Parts of the configuration the person may choose to share, in order.
const SHARE_PARTS = [
  ['extension', 'report_share_extension_info'],
  ['settings', 'report_share_settings_info'],
  ['whitelist', 'report_share_whitelist_info'],
  ['customRules', 'report_share_custom_rules_info'],
  ['disabledRules', 'report_share_disabled_rules_info']
];
const SHARE_ALL = Object.fromEntries(SHARE_PARTS.map(([id]) => [id, true]));

let configParts = null;

const shareBox = id => document.querySelector(`[data-config-section="${id}"]`);

function chosenParts() {
  const chosen = {};
  for (const [id] of SHARE_PARTS) {
    const box = shareBox(id);
    chosen[id] = box ? box.checked : SHARE_ALL[id];
  }
  return chosen;
}

function partLabel(id) {
  const entry = SHARE_PARTS.find(([partId]) => partId === id);
  return entry ? say(entry[1]) : id;
}

function sharedConfigText(parts, chosen = SHARE_ALL) {
  const shared = {};
  for (const [id, value] of Object.entries(parts)) if (chosen[id]) shared[partLabel(id)] = value;
  return Object.keys(shared).length ? asOutline(shared) : say('report_no_config_shared');
}

function showConfigPreview() {
  if (!configParts) return;
  const preview = pick('#config-data');
  if (preview) preview.textContent = sharedConfigText(configParts, chosenParts());
}

// The page being reported, from this page's query string (credentials and fragment dropped).
const reported = (() => {
  const query = new URL(location.href).searchParams;
  try {
    const given = query.get('url');
    if (given === null) return null;
    const page = new URL(given);
    page.username = '';
    page.password = '';
    page.hash = '';
    const root = new URL(page.href);
    root.pathname = '/';
    root.search = '';
    return {
      hostname: page.hostname.replace(/^(m|mobile|www)\./, ''),
      cleanedUrl: query.get('cleanedUrl'),
      originalUrl: given,
      baseUrl: root.href,
      affectedUrl: query.get('affectedUrl') || '',
      affectedRule: query.get('affectedRule') || '',
      affectedProvider: query.get('affectedProvider') || '',
      troubleshooterContext: (query.get('troubleshooterContext') || '').slice(0, 1500)
    };
  } catch (error) {
    console.error('Error processing URL parameters:', error);
    document
      .querySelector('section')
      .prepend(make('p', { class: 'error' }, say('report_error_processing_url', [error.message])));
  }
  return null;
})();

function fillUrlChoices() {
  const choices = pick('#address-chooser');
  choices.innerHTML = '';
  const choice = (value, text) => {
    const option = make('option');
    option.value = value;
    option.textContent = text;
    choices.appendChild(option);
  };
  if (reported) {
    choice('original', reported.originalUrl);
    choice('domain', reported.baseUrl);
  }
  choice('custom', say('enter_custom_url'));
}

const issueKind = () => pick('#issue-type-select').value;
const typedUrl = () => pick('#custom-url-input').value.trim();

function onUrlChoice() {
  const custom = pick('#address-chooser').value === 'custom';
  pick('#custom-url-container').style.display = custom ? 'block' : 'none';
  if (custom) pick('#custom-url-input').focus();
}

function chosenUrl() {
  if (!reported) return typedUrl();
  const choice = pick('#address-chooser').value;
  if (choice === 'domain') return reported.baseUrl;
  if (choice === 'custom') return typedUrl();
  return reported.originalUrl;
}

function onIssueKind() {
  const kind = issueKind();
  const urlBox = document.querySelector('.address-box-wrap');
  const nsfwBox = document.querySelector('.nsfw-wrap');
  if (URL_ISSUES.includes(kind)) {
    urlBox.style.display = 'block';
    nsfwBox.style.display = 'block';
  } else if (OTHER_ISSUES.includes(kind)) {
    urlBox.style.display = 'none';
    nsfwBox.style.display = 'none';
    const nsfw = document.getElementById('is-nsfw');
    if (nsfw) nsfw.checked = false;
  }
}

// Plain-text outline of nested data: "key: value", "- item", two spaces per level.
function asOutline(data, level = 0) {
  const pad = '  '.repeat(level);
  if (Array.isArray(data)) {
    return data.length ? data.map(item => `${pad}- ${asOutline(item, level + 1).trim()}`).join('\n') : `${pad}[]`;
  }
  if (typeof data !== 'object' || data === null) return pad + data;
  const entries = Object.entries(data);
  if (!entries.length) return `${pad}{}`;
  return entries
    .map(([key, value]) =>
      typeof value === 'object' && value !== null
        ? `${pad}${key}:\n${asOutline(value, level + 1)}`
        : `${pad}${key}: ${value}`
    )
    .join('\n');
}

const STORED_KEYS = [
  'cleaningEnabled',
  'loggingEnabled',
  'badgeEnabled',
  'statisticsEnabled',
  'historyApiProtection',
  'updateHyperlinkAuditing',
  'updateBadgeOnOff',
  'PreventGoogleandyandexscript',
  'remoteRulesEnabled',
  'builtInRulesEnabled',
  'overloadModeEnabled',
  'overloadModeStrategy',
  'defaultRequestTypes',
  'requestTypesOverride',
  'unboundedCyclesEnabled',
  'rulesLoadState',
  'hashValidationStatus',
  'userWhitelist',
  'custom_rules',
  'disabledExceptionRules',
  'disabledRules',
  'disabledProviders'
];

async function readConfigParts() {
  try {
    if (typeof browser === 'undefined' || !browser.runtime) {
      return { extension: { error: say('report_browser_api_unavailable') } };
    }
    const { name, version } = browser.runtime.getManifest();
    const saved = await browser.storage.local.get(STORED_KEYS);
    const on = key => saved[key] !== false;
    const set = key => saved[key] === true;
    return {
      extension: { name, version, browser: browserName() },
      settings: {
        enabled: on('cleaningEnabled'),
        loggingEnabled: set('loggingEnabled'),
        badgeEnabled: on('badgeEnabled'),
        statisticsEnabled: on('statisticsEnabled'),
        historyApiProtection: on('historyApiProtection'),
        hyperlinkAuditingProtection: on('updateHyperlinkAuditing'),
        badgeUpdates: on('updateBadgeOnOff'),
        searchRewriteProtection: on('PreventGoogleandyandexscript'),
        remoteRulesEnabled: set('remoteRulesEnabled'),
        builtInRulesEnabled: on('builtInRulesEnabled'),
        overloadModeEnabled: set('overloadModeEnabled'),
        overloadModeStrategy: saved.overloadModeStrategy || 'patch-and-merge',
        defaultRequestTypes: saved.defaultRequestTypes || 'all',
        requestTypesOverride: set('requestTypesOverride'),
        unboundedCyclesEnabled: set('unboundedCyclesEnabled'),
        rulesLoadState: saved.rulesLoadState || 'unknown',
        hashValidationStatus: saved.hashValidationStatus || 'unknown'
      },
      whitelist: { whitelistedDomains: saved.userWhitelist || [] },
      customRules: { customRules: saved.custom_rules || {} },
      disabledRules: {
        disabledExceptionRules: saved.disabledExceptionRules || [],
        disabledRules: saved.disabledRules || {},
        disabledProviders: saved.disabledProviders || {}
      }
    };
  } catch (error) {
    console.error('Error getting configuration data:', error);
    return { extension: { error: say('report_config_error') + error.message } };
  }
}

// Opens only https://github.com addresses.
async function openOnGithub(address) {
  let target;
  try {
    target = new URL(address);
    if (target.protocol !== 'https:' || target.hostname !== 'github.com') {
      throw new Error('Only HTTPS GitHub destinations can be opened from this page');
    }
  } catch (error) {
    console.error('Refusing to open an invalid report destination:', error);
    return false;
  }
  try {
    await browser.tabs.create({ url: target.href });
    return true;
  } catch (error) {
    console.error('Could not open the GitHub report in a new tab:', error);
    window.open(target.href, '_blank', 'noopener,noreferrer');
    return false;
  }
}

// Browser name, version and family from the user agent, checked in this order.
const BROWSER_SIGNS = [
  { test: ua => /edg/i.test(ua), name: 'Edge', version: [/edg\/([\d.]+)/i, 1], family: () => 'Chromium' },
  {
    test: () => navigator.brave?.isBrave?.(),
    name: 'Brave',
    version: [/browser\/([\d.]+)/i, 1],
    family: () => 'Chromium'
  },
  {
    test: ua => /opr|opera/i.test(ua),
    name: 'Opera',
    version: [/(opr|opera)\/([\d.]+)/i, 2],
    family: () => 'Chromium'
  },
  { test: ua => /vivaldi/i.test(ua), name: 'Vivaldi', version: [/vivaldi\/([\d.]+)/i, 1], family: () => 'Chromium' },
  {
    test: ua => /browser|chromium|crios/i.test(ua),
    name: ua => (/chromium/i.test(ua) ? 'Chromium' : 'browser'),
    version: [/(browser|chromium|crios)\/([\d.]+)/i, 2],
    family: ua => (/chromium/i.test(ua) && !navigator.googlebot ? 'Ungoogled' : '')
  },
  {
    test: ua => /firefox|fxios/i.test(ua),
    name: 'Firefox',
    version: [/(firefox|fxios)\/([\d.]+)/i, 2],
    family: ua =>
      /librewolf/i.test(ua) ? 'LibreWolf' : /waterfox/i.test(ua) ? 'Waterfox' : /palemoon/i.test(ua) ? 'Pale Moon' : ''
  },
  {
    test: ua => /safari/i.test(ua) && !/browser|chromium|crios/i.test(ua),
    name: 'Safari',
    version: [/version\/([\d.]+)/i, 1],
    family: ua => (/webkit/i.test(ua) ? 'WebKit' : '')
  }
];

function browserName() {
  const ua = navigator.userAgent;
  const sign = BROWSER_SIGNS.find(candidate => candidate.test(ua));
  if (!sign) return 'Unknown';
  const name = typeof sign.name === 'function' ? sign.name(ua) : sign.name;
  const version = ua.match(sign.version[0])?.[sign.version[1]] || '';
  const family = sign.family(ua);
  return name + (version ? ` ${version}` : '') + (family ? ` (${family})` : '');
}

function hostOf(address) {
  try {
    return new URL(address).hostname.replace(/^(m\.|mobile\.|www\.)/, '');
  } catch (error) {
    console.error('Error parsing URL:', error);
    return 'unknown-domain';
  }
}

const decodeOr = (text, fallback = text) => {
  try {
    return decodeURIComponent(text);
  } catch (_) {
    return fallback;
  }
};

// A readable form of an address: path, query and fragment percent-decoded where possible.
function readableUrl(address) {
  try {
    const parsed = new URL(address);
    let out = `${parsed.protocol}//${parsed.host}${decodeOr(parsed.pathname)}`;
    if (parsed.search) {
      const pairs = [];
      for (const [key, value] of parsed.searchParams) {
        try {
          pairs.push(`${decodeURIComponent(key)}=${decodeURIComponent(value)}`);
        } catch (_) {
          pairs.push(`${key}=${value}`);
        }
      }
      if (pairs.length) out += '?' + pairs.join('&');
    }
    if (parsed.hash) out += decodeOr(parsed.hash);
    return out;
  } catch (error) {
    console.warn('Error decoding URL:', error);
    try {
      return decodeURIComponent(address);
    } catch (fallbackError) {
      console.warn('Fallback decoding also failed:', fallbackError);
      return address;
    }
  }
}

const css = rules =>
  Object.entries(rules)
    .map(([name, value]) => `${name}: ${value};`)
    .join(' ');
const urlBox = (size, height, color, gap) =>
  css({
    background: 'var(--bg-primary)',
    border: '1px solid var(--border-color)',
    'border-radius': '4px',
    padding: '12px',
    'font-family': "'MFB Oldstyle', serif",
    'font-size': size,
    'word-break': 'break-all',
    'max-height': height,
    'overflow-y': 'auto',
    'user-select': 'all',
    cursor: 'text',
    color,
    'white-space': 'pre-wrap',
    ...gap
  });
const dialogButton = (background, extra = {}) =>
  css({
    padding: '8px 16px',
    background,
    color: 'var(--text-primary)',
    border: 'none',
    'border-radius': '4px',
    cursor: 'pointer',
    'font-size': '13px',
    'font-family': "'MFB Oldstyle', serif",
    transition: 'all 0.2s ease',
    ...extra
  });
const PREVIEW_STYLE = {
  overlay: css({
    position: 'fixed',
    top: '0',
    left: '0',
    width: '100%',
    height: '100%',
    background: 'rgba(0, 0, 0, 0.7)',
    'z-index': '10000',
    display: 'flex',
    'align-items': 'center',
    'justify-content': 'center',
    padding: '20px',
    'box-sizing': 'border-box'
  }),
  dialog: css({
    background: 'var(--bg-secondary)',
    'border-radius': '8px',
    padding: '24px',
    'max-width': '700px',
    width: '100%',
    'max-height': '85vh',
    'overflow-y': 'auto',
    'box-shadow': '0 10px 25px var(--shadow-color)',
    color: 'var(--text-secondary)',
    border: '1px solid var(--border-color)'
  }),
  heading: 'margin-top: 0; margin-bottom: 16px; color: var(--text-secondary); font-size: 18px;',
  warning: 'margin-bottom: 16px; font-size: 14px; line-height: 1.5; color: var(--text-secondary);',
  gap: 'margin-bottom: 16px;',
  rawLabel: 'display: block; margin-bottom: 8px; font-weight: 400; color: var(--text-secondary);',
  raw: urlBox('11px', '200px', 'var(--text-secondary)', { 'margin-bottom': '16px' }),
  readableLabel: 'cursor: pointer; color: var(--text-muted); font-size: 12px; margin-bottom: 8px;',
  readable: urlBox('10px', '120px', 'var(--text-muted)', { 'margin-top': '8px' }),
  notice: css({
    background: 'color-mix(in srgb, var(--button-primary) 10%, transparent)',
    border: '1px solid var(--button-primary)',
    'border-radius': '4px',
    padding: '12px',
    'margin-bottom': '16px',
    'font-size': '13px',
    color: 'var(--text-secondary)',
    display: 'flex',
    'align-items': 'flex-start',
    gap: '8px'
  }),
  buttons: 'display: flex; gap: 12px; justify-content: flex-end; flex-wrap: wrap;',
  copy: dialogButton('var(--bg-tertiary)'),
  cancel: dialogButton('var(--button-danger)'),
  open: dialogButton('var(--button-primary)', { 'font-weight': '400' })
};

// The privacy notice has one point per line; the one about the URL's contents goes third.
function privacyPoints(purpose) {
  const points = say('url_preview_privacy_notice').split('\n');
  points.splice(
    2,
    0,
    say(
      purpose === 'search' ? 'url_preview_privacy_notice_search_contents' : 'url_preview_privacy_notice_issue_contents'
    )
  );
  return points;
}

const PREVIEW_FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex="0"]';

// Shows the GitHub address before opening it; resolves true for "Open GitHub".
function confirmAddress(address, purpose = 'github') {
  return new Promise(resolve => {
    const focusBefore = document.activeElement;
    const behind = Array.from(document.body.children);
    const wasInert = new Map(behind.map(node => [node, node.inert === true]));
    let closed = false;

    const overlay = make('div', { class: 'url-preview-modal', style: PREVIEW_STYLE.overlay });
    const dialog = make('div', {
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'url-preview-title',
      'aria-describedby': 'url-preview-warning',
      tabindex: '-1',
      style: PREVIEW_STYLE.dialog
    });

    const close = answer => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey);
      overlay.remove();
      for (const [node, inert] of wasInert) node.inert = inert;
      if (focusBefore?.isConnected && typeof focusBefore.focus === 'function') focusBefore.focus();
      resolve(answer);
    };

    const heading = make('h3', { id: 'url-preview-title', style: PREVIEW_STYLE.heading }, say('url_preview_title'));
    const warning = make('p', { id: 'url-preview-warning', style: PREVIEW_STYLE.warning }, say('url_preview_warning'));

    const privacy = make('div', { class: 'url-preview-privacy-notice' });
    const points = make('ul');
    for (const point of privacyPoints(purpose)) points.appendChild(make('li', {}, point));
    privacy.append(make('h4', {}, say('url_preview_privacy_notice_title')), points);

    const rawLabel = make(
      'div',
      { id: 'url-preview-encoded-label', style: PREVIEW_STYLE.rawLabel },
      say('url_preview_encoded_url')
    );
    const textbox = labelledBy => ({
      role: 'textbox',
      'aria-readonly': 'true',
      'aria-labelledby': labelledBy,
      tabindex: '0'
    });
    const raw = make('div', {
      id: 'url-preview-encoded-url',
      ...textbox('url-preview-encoded-label'),
      style: PREVIEW_STYLE.raw
    });
    raw.textContent = address;
    const readable = make('details', { style: PREVIEW_STYLE.gap });
    const readableLabel = make(
      'summary',
      { id: 'url-preview-decoded-label', style: PREVIEW_STYLE.readableLabel },
      say('url_preview_show_decoded')
    );
    const readableText = make('div', { ...textbox('url-preview-decoded-label'), style: PREVIEW_STYLE.readable });
    readableText.textContent = readableUrl(address);
    readable.append(readableLabel, readableText);
    const urls = make('div', { style: PREVIEW_STYLE.gap });
    urls.append(rawLabel, raw, readable);

    const notice = make('div', { style: PREVIEW_STYLE.notice });
    const noticeText = make('span');
    const noticeHtml = make('span');
    globalThis.LinkumoriPageUtils.setHTML(noticeHtml, say('url_preview_security_notice'));
    noticeText.appendChild(noticeHtml);
    notice.append(make('span', { 'aria-hidden': 'true', style: 'flex-shrink: 0;' }, '🔒'), noticeText);

    const button = (style, text) => {
      const node = make('button', { type: 'button', style }, text);
      node.addEventListener('mouseenter', () => (node.style.transform = 'translateY(-1px)'));
      node.addEventListener('mouseleave', () => (node.style.transform = 'translateY(0)'));
      return node;
    };
    const copy = button(PREVIEW_STYLE.copy, say('url_preview_copy'));
    const cancel = button(PREVIEW_STYLE.cancel, say('button_cancel'));
    const open = button(PREVIEW_STYLE.open, say('url_preview_proceed_button'));
    const buttons = make('div', { style: PREVIEW_STYLE.buttons });
    buttons.append(copy, cancel, open);

    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(address);
        const label = copy.textContent;
        copy.textContent = say('copied');
        setTimeout(() => (copy.textContent = label), 2000);
      } catch (error) {
        // No clipboard: select the address so it can be copied by hand.
        console.error('Failed to copy URL:', error);
        raw.focus();
        const range = document.createRange();
        range.selectNodeContents(raw);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      }
    });
    cancel.addEventListener('click', () => close(false));
    open.addEventListener('click', () => close(true));

    function onKey(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        close(false);
        return;
      }
      if (event.key !== 'Tab') return;
      const stops = [...dialog.querySelectorAll(PREVIEW_FOCUSABLE)].filter(
        node => !node.hidden && node.getAttribute('aria-hidden') !== 'true'
      );
      if (!stops.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const outside = !dialog.contains(document.activeElement);
      const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
      if (document.activeElement !== edge && !outside) return;
      event.preventDefault();
      (event.shiftKey ? stops[stops.length - 1] : stops[0]).focus();
    }
    document.addEventListener('keydown', onKey);
    overlay.addEventListener('click', event => {
      if (event.target === overlay) close(false);
    });

    dialog.append(heading, warning, privacy, urls, notice, buttons);
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);
    for (const node of behind) node.inert = true;
    cancel.focus();
  });
}

// Hostname of the URL chosen in the form, for titles and searches.
function chosenHost() {
  const choice = pick('#address-chooser').value;
  if (choice === 'custom') return hostOf(typedUrl());
  if (!reported) return 'unknown-domain';
  return hostOf(choice === 'domain' ? reported.baseUrl : reported.originalUrl);
}

const nsfwChecked = () => Boolean(pick('#is-nsfw')?.checked);

async function sendReport() {
  if (!pick('#consent-checkbox')?.checked) {
    alert(say('consent_required'));
    return;
  }
  const kind = issueKind();
  if (kind === '[unknown]') {
    alert(say('issue_type_required'));
    return;
  }
  try {
    const issue = new URL(`${ISSUE_REPO}/new`);
    issue.searchParams.set('template', 'Issue.yaml');
    const aboutUrl = URL_ISSUES.includes(kind);
    let address = '';
    if (aboutUrl) {
      address = chosenUrl();
      if (!address) {
        alert(say('url_invalid'));
        return;
      }
      if (!isWebUrl(address)) {
        alert(say('url_invalid'));
        return;
      }
    }
    const comments = pick('#additional-info').value.trim();
    configParts ||= await readConfigParts();
    const config = sharedConfigText(configParts, chosenParts());

    let title = aboutUrl
      ? `${chosenHost()}: ${kind}`
      : kind
          .split('-')
          .map(part => part.charAt(0).toUpperCase() + part.slice(1))
          .join(' ');
    if (nsfwChecked()) title = `[nsfw] ${title}`;
    issue.searchParams.set('title', title);
    const [label, type] = ISSUE_LABELS[kind] || ['Needs triage', 'bug'];
    issue.searchParams.set('labels', label);
    issue.searchParams.set('type', type);

    const lines = [`Issue Type: ${kind}`];
    if (aboutUrl && address) {
      lines.push(`URL: ${address}`);
      if (reported?.cleanedUrl) lines.push(`Cleaned URL: ${reported.cleanedUrl}`);
    }
    if (nsfwChecked()) lines.push('Content Warning: This issue contains NSFW content.');
    if (comments) lines.push('', 'Additional Comments:', comments);
    issue.searchParams.set('description', `${lines.join('\n')}\n\nShared Configuration:\n${config}`);

    if (await confirmAddress(issue.href, 'issue')) await openOnGithub(issue.href);
    else console.log('User cancelled URL redirection');
  } catch (error) {
    console.error('Error creating GitHub issue:', error);
    alert(say('error_creating_issue') + error.message);
  }
}

async function searchIssues() {
  if (!pick('#find-existing-consent-checkbox').checked) {
    alert(say('find_existing_consent_required'));
    return;
  }
  const kind = issueKind();
  const choice = pick('#address-chooser').value;
  let host = '';
  if (choice === 'custom') {
    const address = typedUrl();
    if (address && isWebUrl(address)) host = hostOf(address);
  } else if (reported) {
    host = hostOf(choice === 'domain' ? reported.baseUrl : reported.originalUrl);
  }

  const terms = [];
  if (host && host !== 'unknown-domain') {
    terms.push(host);
    const labels = host.split('.');
    // Also search the registrable-looking last two labels.
    if (labels.length > 2 && labels.slice(-2).join('.') !== host) terms.push(labels.slice(-2).join('.'));
  }
  if (kind && kind !== '[unknown]') terms.push(kind);
  if (nsfwChecked()) terms.push('nsfw');

  try {
    const search = new URL(ISSUE_REPO);
    let query = 'is:issue';
    if (terms.length) {
      query += ` "${terms[0]}"`;
      const rest = terms
        .slice(1)
        .filter(Boolean)
        .map(term => (term.includes('.') ? `"${term}"` : term))
        .join(' ');
      if (rest) query += ' ' + rest;
    }
    search.searchParams.set('q', `${query} sort:updated-desc`);
    if (await confirmAddress(search.href, 'search')) await openOnGithub(search.href);
  } catch (error) {
    console.error('Error finding existing issues:', error);
    alert(say('error_finding_issues') + error.message);
  }
}

function isWebUrl(value) {
  try {
    const parsed = new URL(String(value || '').trim());
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

async function setUpForm() {
  try {
    configParts = await readConfigParts();
    showConfigPreview();
    for (const [id] of SHARE_PARTS) shareBox(id)?.addEventListener('change', showConfigPreview);
    fillUrlChoices();

    const context = [
      reported?.affectedUrl && `Affected resource URL: ${reported.affectedUrl}`,
      reported?.affectedRule && `Applied rule: ${reported.affectedRule}`,
      reported?.affectedProvider && `Provider: ${reported.affectedProvider}`,
      reported?.troubleshooterContext
    ].filter(Boolean);
    const comments = pick('#additional-info');
    if (context.length && comments) comments.value = `${context.join('\n')}\n\n`;

    pick('#issue-type-select').addEventListener('change', onIssueKind);
    pick('#address-chooser').addEventListener('change', onUrlChoice);
    pick('#report-issue-button').addEventListener('click', sendReport);
    pick('#find-existing-button')?.addEventListener('click', searchIssues);
    onIssueKind();
  } catch (error) {
    console.error('Error initializing report page:', error);
    document
      .querySelector('section')
      .prepend(make('p', { class: 'error' }, say('report_error_initializing_page', [error.message])));
  }
}

document.addEventListener('DOMContentLoaded', () => {
  globalThis.LinkumoriPageUtils.applyLanguageLayout();
  const themeButton = document.getElementById('theme-toggle');
  if (themeButton) {
    themeButton.addEventListener('click', () => globalThis.LinkumoriAppearance.toggleTheme());
    browser.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes['linkumori-theme']) {
        globalThis.LinkumoriAppearance.adoptTheme(changes['linkumori-theme'].newValue);
      }
    });
  }
  const nsfw = document.getElementById('is-nsfw');
  const wrap = nsfw?.closest('.checkbox');
  if (wrap) nsfw.addEventListener('change', () => wrap.classList.toggle('checked', nsfw.checked));
  setUpForm();
});

/*
 * Linkumori — src/pages/linkumori_popup_quick_settings.js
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
 * Linkumori popup quick settings: every switch of the Settings page, one
 * click from the toolbar. A change is saved and applied right away. A switch
 * that asks for a confirmation on the Settings page asks for the same here.
 */
(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const say = globalThis.LinkumoriPageUtils.translate;
  const call = (operation, ...args) => globalThis.LinkumoriBackground.call(operation, ...args);

  // The order of the Settings page. Each message holds the name, then the description.
  const ROWS = [
    ['providerBlockingEnabled', 'setting_domain_blocking'],
    ['skipLocalNetwork', 'setting_local_hosts_skipping'],
    ['historyCleaningEnabled', 'setting_history_listener'],
    ['searchLinkFixEnabled', 'setting_search_link_fix'],
    ['copyLinkMenuEnabled', 'setting_context_menu'],
    ['allowReferralMarketing', 'setting_referral_marketing'],
    ['pingBlockingEnabled', 'setting_ping_blocking'],
    ['redirectionEnabled', 'setting_redirection'],
    ['remoteRulesEnabled', 'setting_remote_rules'],
    ['disableGatekeeper', 'setting_disable_gatekeeper'],
    ['builtInRulesEnabled', 'setting_built_in_rules'],
    ['linkumoriCNAMEUncloakEnabled', 'setting_cname_uncloak'],
    ['cnameIgnoreRootDocument', 'setting_cname_ignore_root_document', 'sub'],
    ['cnameReplayFullURL', 'setting_cname_replay_full_url', 'sub'],
    ['overloadModeEnabled', 'setting_overload_mode'],
    ['unboundedCyclesEnabled', 'setting_unbounded_cycles'],
    ['etagReplacementEnabled', 'legal_option_etag']
  ];
  const KEYS = ROWS.map(([key]) => key);
  // Only one of these two can be on.
  const EXCLUSIVE = {
    cnameIgnoreRootDocument: 'cnameReplayFullURL',
    cnameReplayFullURL: 'cnameIgnoreRootDocument'
  };

  const panel = byId('quick-settings-panel');
  const list = byId('quick-settings-list');
  const opener = byId('settings');
  if (!panel || !list || !opener) return;
  const values = {};
  const rows = new Map();
  let saving = false;

  // What to agree to before a switch turns on: the same steps, in the same
  // order, as on the Settings page. `null`: nothing to agree to.
  const DOCUMENTS = [
    { title: 'privacy_policy_title', legal: 'privacy', yes: 'security_modal_continue' },
    { title: 'license_title', legal: 'license', yes: 'security_modal_continue' }
  ];
  function stepsFor(key) {
    if (key === 'redirectionEnabled')
      return [
        {
          title: 'redirection_warning_modal_title',
          html: 'redirect_warning',
          yes: 'disable_gatekeeper_modal_continue',
          audit: true
        }
      ];
    if (key === 'disableGatekeeper')
      return [
        {
          title: 'disable_gatekeeper_modal_title',
          html: 'gatekeeper_warning',
          yes: 'disable_gatekeeper_modal_continue'
        },
        ...DOCUMENTS,
        {
          title: 'confirmation_modal_title',
          text: 'confirmation_final_text',
          phrase: 'disable_gatekeeper_confirmation_phrase',
          yes: 'button_confirm'
        }
      ];
    // Without the gatekeeper, the Settings page asks for nothing here either.
    if (key === 'remoteRulesEnabled' && values.disableGatekeeper !== true)
      return [
        { title: 'security_modal_title', html: 'remote_rules_warning', yes: 'security_modal_continue' },
        ...DOCUMENTS,
        {
          title: 'confirmation_modal_title',
          text: 'security_modal_final_warning',
          phrase: 'security_confirmation_phrase',
          yes: 'button_confirm'
        }
      ];
    return null;
  }

  function status(message = '', kind = 'ok') {
    const line = byId('quick-settings-status');
    line.textContent = message;
    line.className = message && kind === 'error' ? 'allow-state error' : 'allow-state';
  }

  function buildRows() {
    for (const [key, message, kind] of ROWS) {
      const [name, ...description] = say(message).split('\n');
      const item = document.createElement('li');
      const row = document.createElement('label');
      row.className = kind === 'sub' ? 'quick-setting quick-setting-sub' : 'quick-setting';
      row.title = description.join('\n');
      const label = document.createElement('span');
      label.id = `quick-setting-${key}-name`;
      label.className = 'quick-setting-name';
      label.textContent = name;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'switchable-switch';
      button.setAttribute('role', 'switch');
      button.setAttribute('aria-labelledby', label.id);
      button.setAttribute('aria-description', row.title);
      button.addEventListener('click', () => void toggle(key));
      row.append(label, button);
      item.append(row);
      list.append(item);
      rows.set(key, button);
    }
  }

  function render() {
    for (const [key, button] of rows) {
      const on = values[key] === true;
      button.classList.toggle('active', on);
      button.setAttribute('aria-checked', String(on));
    }
  }

  async function reload() {
    Object.assign(values, await call('fetchSettings', KEYS));
    render();
  }

  function showCaution(visible) {
    byId('quick-settings-caution').hidden = !visible;
    byId('quick-settings-body').hidden = visible;
  }

  async function fillCaution({ html, text, legal }) {
    const body = byId('quick-settings-caution-text');
    const { setHTML, showLegalDocument } = globalThis.LinkumoriPageUtils;
    if (html) setHTML(body, say(html));
    else if (text) body.textContent = say(text);
    else await showLegalDocument(body, legal);
    body.scrollTop = 0;
  }

  // Shows one step. Resolves to true for Continue, false for Cancel.
  let answerCaution = null;
  async function ask(step) {
    await fillCaution(step);
    // Left for another tab while a document loaded.
    if (panel.hidden) return false;
    const title = byId('quick-settings-caution-title');
    const field = byId('quick-settings-phrase-input');
    const phrase = step.phrase ? say(step.phrase) : '';
    title.textContent = say(step.title);
    byId('quick-settings-caution-continue').textContent = say(step.yes);
    byId('quick-settings-caution-audit').hidden = !step.audit;
    byId('quick-settings-phrase').hidden = !phrase;
    byId('quick-settings-phrase-text').textContent = phrase;
    field.value = '';
    const typed = () => !phrase || field.value.trim() === phrase;
    field.oninput = () => (byId('quick-settings-caution-continue').disabled = !typed());
    field.oninput();
    showCaution(true);
    globalThis.scrollTo(0, 0);
    (phrase ? field : title).focus({ preventScroll: true });
    return new Promise(resolve => {
      answerCaution = choice => {
        if (choice && !typed()) return;
        answerCaution = null;
        resolve(choice);
      };
    });
  }
  async function agreed(steps) {
    try {
      for (const step of steps) if (panel.hidden || !(await ask(step))) return false;
      return true;
    } finally {
      showCaution(false);
    }
  }

  async function toggle(key) {
    if (saving) return;
    saving = true;
    try {
      const next = values[key] !== true;
      const steps = next && stepsFor(key);
      if (steps) {
        status();
        const accepted = await agreed(steps);
        if (!panel.hidden) rows.get(key).focus();
        if (!accepted) return;
      }
      const change = { [key]: next };
      if (next && EXCLUSIVE[key]) change[EXCLUSIVE[key]] = false;
      const before = Object.fromEntries(Object.keys(change).map(name => [name, values[name]]));
      Object.assign(values, change);
      render();
      status(say('status_saving'));
      try {
        // applySettings also loads the rules again when the setting needs it.
        await call('applySettings', change);
        status(say('status_saved'));
      } catch (error) {
        Object.assign(values, before);
        render();
        status(error.message, 'error');
      }
    } catch (error) {
      status(error.message, 'error');
    } finally {
      saving = false;
    }
  }

  function hide() {
    panel.hidden = true;
    answerCaution?.(false);
    opener.setAttribute('aria-expanded', 'false');
  }

  async function open() {
    for (const id of ['main-content-panel', 'license-content', 'troubleshooter-panel']) {
      const other = byId(id);
      if (!other) continue;
      other.hidden = true;
      other.style.display = 'none';
    }
    if (byId('whitelist-panel')) byId('whitelist-panel').hidden = true;
    document.querySelectorAll('.menu-entry').forEach(item => item.classList.remove('active'));
    panel.hidden = false;
    opener.setAttribute('aria-expanded', 'true');
    status();
    byId('popup-quick-settings-back').focus({ preventScroll: true });
    try {
      await reload();
    } catch (_) {
      status(say('load_failed'), 'error');
    }
  }

  function close() {
    document.querySelector('.menu-entry[data-target="main-content-panel"]')?.click();
    opener.focus({ preventScroll: true });
  }

  buildRows();
  render();
  opener.addEventListener('click', () => {
    if (panel.hidden) void open();
    else close();
  });
  byId('popup-quick-settings-back').addEventListener('click', close);
  byId('quick-settings-all').addEventListener('click', () => void browser.runtime.openOptionsPage());
  byId('quick-settings-caution-cancel').addEventListener('click', () => answerCaution?.(false));
  byId('quick-settings-caution-continue').addEventListener('click', () => answerCaution?.(true));
  byId('quick-settings-phrase-input').addEventListener('keydown', event => {
    if (event.key === 'Enter') answerCaution?.(true);
  });
  byId('quick-settings-caution-audit').addEventListener(
    'click',
    () => void browser.tabs.create({ url: browser.runtime.getURL('ui/html/settings.html#audit') })
  );
  document.querySelectorAll('.menu-entry').forEach(item => item.addEventListener('click', hide));
  panel.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if (answerCaution) answerCaution(false);
    else close();
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !KEYS.some(key => changes[key])) return;
    for (const key of KEYS) if (changes[key]) values[key] = changes[key].newValue;
    render();
  });
})();

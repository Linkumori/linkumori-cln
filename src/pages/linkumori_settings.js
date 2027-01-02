/*
 * Linkumori — src/pages/linkumori_settings.js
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
 * Linkumori options page controller for the restored settings interface.
 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const kebab = key =>
    key
      .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
      .replace(/_/g, '-')
      .toLowerCase();
  const switchNode = key => $(`${kebab(key)}-toggle`) || $(kebab(key));
  const fieldNode = key => $(kebab(key));
  const switches = [
    'providerBlockingEnabled',
    'skipLocalNetwork',
    'historyCleaningEnabled',
    'searchLinkFixEnabled',
    'copyLinkMenuEnabled',
    'allowReferralMarketing',
    'pingBlockingEnabled',
    'redirectionEnabled',
    'remoteRulesEnabled',
    'disableGatekeeper',
    'builtInRulesEnabled',
    'linkumoriCNAMEUncloakEnabled',
    'cnameIgnoreRootDocument',
    'cnameReplayFullURL',
    'overloadModeEnabled',
    'unboundedCyclesEnabled',
    'etagReplacementEnabled'
  ];
  const defaults = {
    cleaningEnabled: true,
    builtInRulesEnabled: true,
    remoteRulesEnabled: false,
    remoteRuleSets: [],
    primaryRuleURL: '',
    primaryHashURL: '',
    redirectionEnabled: false,
    providerBlockingEnabled: true,
    pingBlockingEnabled: true,
    etagReplacementEnabled: false,
    historyCleaningEnabled: true,
    copyLinkMenuEnabled: true,
    searchLinkFixEnabled: false,
    linkumoriCNAMEUncloakEnabled: true,
    cnameIgnoreRootDocument: true,
    cnameReplayFullURL: false,
    allowReferralMarketing: false,
    skipLocalNetwork: true,
    overloadModeEnabled: false,
    overloadModeStrategy: 'patch-and-merge',
    defaultRequestTypes: 'all',
    requestTypesOverride: false,
    unboundedCyclesEnabled: false,
    disableGatekeeper: false,
    activityLogLimit: 100,
    badgeColor: '#1f4e79',
    badgeEnabled: true,
    statisticsEnabled: true,
    loggingEnabled: false
  };
  const call = (operation, args = []) => globalThis.LinkumoriBackground.call(operation, ...args);
  const t = globalThis.LinkumoriPageUtils.translate;
  let saved = {},
    sessionConfirmed = false,
    picker = null,
    statusTimer = 0;

  function status(message, kind = 'success') {
    const node = $('status-message');
    if (!node) return;
    node.textContent = message;
    node.className = `status-message status-${kind}`;
    node.style.display = message ? 'block' : 'none';
    clearTimeout(statusTimer);
    if (message && (kind === 'success' || kind === 'info'))
      statusTimer = setTimeout(() => {
        node.style.display = 'none';
      }, 5000);
  }
  function showModal(id, visible = true) {
    const node = $(id);
    if (!node) return;
    node.style.removeProperty('display');
    node.classList.toggle('show', visible);
    node.hidden = !visible;
    node.setAttribute('aria-hidden', String(!visible));
  }
  // Resolves true for the yes button; Cancel, Escape and a click beside the
  // window are no. With `accept`, yes closes the window only once it returns true.
  function chooseModal(id, continueId, cancelId, accept = null) {
    return new Promise(resolve => {
      const overlay = $(id),
        yes = $(continueId),
        no = $(cancelId);
      if (!overlay || !yes || !no) {
        resolve(window.confirm(t('confirmation_modal_text')));
        return;
      }
      const finish = value => {
        yes.removeEventListener('click', onYes);
        no.removeEventListener('click', onNo);
        overlay.removeEventListener('click', onOverlay);
        document.removeEventListener('keydown', onKey);
        showModal(id, false);
        resolve(value);
      };
      const onYes = async () => {
        if (accept) {
          yes.disabled = true;
          let accepted = false;
          try {
            accepted = await accept();
          } catch (_) {
            // Not accepted: the window stays open to try again.
          } finally {
            yes.disabled = false;
          }
          if (!accepted) return;
        }
        finish(true);
      };
      const onNo = () => finish(false);
      const onOverlay = event => {
        if (event.target === overlay) finish(false);
      };
      const onKey = event => {
        if (event.key === 'Escape') finish(false);
      };
      yes.addEventListener('click', onYes);
      no.addEventListener('click', onNo);
      overlay.addEventListener('click', onOverlay);
      document.addEventListener('keydown', onKey);
      showModal(id, true);
      yes.focus({ preventScroll: true });
    });
  }
  async function requirePhrase(title, description, phraseKey) {
    const modal = $('confirmation-modal');
    if (!modal) return window.confirm(description || title);
    if ($('confirmation-modal-title')) $('confirmation-modal-title').textContent = title;
    if ($('confirmation-modal-text')) $('confirmation-modal-text').textContent = description;
    const phrase = t(phraseKey);
    $('confirmation-phrase-text').textContent = phrase;
    $('confirmation-input').value = '';
    $('confirmation-modal-confirm-btn').disabled = true;
    $('confirm-gate-fault').style.display = 'none';
    const input = $('confirmation-input');
    const confirm = $('confirmation-modal-confirm-btn'),
      cancel = $('confirmation-modal-cancel-btn');
    return new Promise(resolve => {
      const finish = value => {
        input.removeEventListener('input', validate);
        confirm.removeEventListener('click', onConfirm);
        cancel.removeEventListener('click', onCancel);
        modal.removeEventListener('click', onOverlay);
        showModal('confirmation-modal', false);
        resolve(value);
      };
      const validate = () => {
        confirm.disabled = input.value.trim() !== phrase;
      };
      const onConfirm = () =>
        input.value.trim() === phrase ? finish(true) : ($('confirm-gate-fault').style.display = 'block');
      const onCancel = () => finish(false);
      const onOverlay = event => {
        if (event.target === modal) finish(false);
      };
      input.addEventListener('input', validate);
      confirm.addEventListener('click', onConfirm);
      cancel.addEventListener('click', onCancel);
      modal.addEventListener('click', onOverlay);
      showModal('confirmation-modal', true);
      input.focus();
    });
  }
  async function riskConfirmation({ modal, yes, no, titleKey, bodyKey, phraseKey }) {
    if (titleKey && $('confirmation-modal-title')) $('confirmation-modal-title').textContent = t(titleKey);
    if (bodyKey && $('confirmation-modal-text')) $('confirmation-modal-text').textContent = t(bodyKey);
    if (!(await chooseModal(modal, yes, no))) return false;
    if (modal === 'disable-gatekeeper-risk-modal' && !(await reviewLegalDocuments())) return false;
    // Not a confirmation of remote rules: with the gatekeeper on again, they need their own.
    return requirePhrase(t('confirmation_modal_title'), t('confirmation_final_text'), phraseKey);
  }
  function setToggle(id, value) {
    const node = switchNode(id);
    if (!node) return;
    if (node instanceof HTMLInputElement && node.type === 'checkbox') node.checked = value === true;
    node.classList.toggle('active', value === true);
    node.setAttribute('role', 'switch');
    node.setAttribute('aria-checked', value === true ? 'true' : 'false');
    node.tabIndex = 0;
  }
  function toggleValue(id) {
    return switchNode(id)?.getAttribute('aria-checked') === 'true';
  }
  function showMergeChoice() {
    const active = toggleValue('overloadModeEnabled');
    $('merge-style-options').hidden = !active;
  }
  function fieldDescription(node, parts) {
    if (!node) return;
    node.replaceChildren();
    parts.forEach((part, index) => {
      if (!part) return;
      if (index && part.block) node.append(document.createElement('br'));
      const element = part.tag ? document.createElement(part.tag) : null;
      if (element) {
        element.className = part.className || '';
        element.textContent = part.text;
        node.append(element);
      } else node.append(document.createTextNode(`${index ? ' ' : ''}${part.text}`));
    });
  }
  const REMOTE_FIELDS = ['primaryRuleURL', 'primaryHashURL', 'remoteRuleSets'];
  const savedRemoteFieldValues = {};
  function updateRemoteFields() {
    const enabled = toggleValue('remoteRulesEnabled');
    const gatekeeperOff = toggleValue('disableGatekeeper');
    const confirmed = gatekeeperOff || sessionConfirmed;
    const alertState = gatekeeperOff && !enabled;
    const placeholders = {
      primaryRuleURL: 'https://example.com/rules.json',
      primaryHashURL: 'https://example.com/hash.txt',
      remoteRuleSets: 'https://example.com/rules-2.json | https://example.com/hash-2.txt'
    };
    for (const id of ['primaryRuleURL', 'primaryHashURL', 'remoteRuleSets']) {
      const input = fieldNode(id);
      if (!input) continue;
      const needsConfirmation = enabled && !confirmed && !input.value.trim();
      input.classList.toggle('safety-confirmation-required', needsConfirmation);
      input.disabled = !enabled;
      input.classList.toggle('feed-security-alert-state', alertState);
      input.placeholder = enabled
        ? needsConfirmation
          ? t('security_confirmation_required_placeholder')
          : placeholders[id]
        : alertState
          ? t('remote_rules_gatekeeper_disabled_enable_remote_rule_alert')
          : t('remote_rules_disabled_placeholder');
    }
    for (const id of ['primary-rule-url-label', 'primary-hash-url-label', 'remote-rule-sets-label'])
      if ($(id)) $(id).style.opacity = enabled ? '1' : '0.5';
    for (const id of ['export-remote-urls-btn', 'import-remote-urls-btn'])
      if ($(id)) {
        $(id).disabled = !enabled;
        $(id).style.opacity = enabled ? '1' : '0.5';
      }
    const disabledText = {
      tag: 'strong',
      className: 'feed-disabled-text',
      text: t('remote_rules_disabled_description')
    };
    for (const [id, basicKey, mandatoryKey] of [
      ['primary-rule-url-description', 'setting_rule_url_description', 'setting_rule_url_mandatory_hash'],
      ['primary-hash-url-description', 'setting_hash_url_description', 'setting_hash_url_mandatory']
    ]) {
      const node = $(id);
      if (!node) continue;
      node.style.opacity = enabled ? '1' : '0.7';
      if (!enabled) {
        fieldDescription(node, id === 'primary-rule-url-description' ? [disabledText] : []);
        continue;
      }
      fieldDescription(node, [
        { text: `${t(basicKey)} ${t(mandatoryKey)}`.trim() },
        {
          tag: 'small',
          className: 'feed-security-remark',
          text: t('remote_rules_security_notice'),
          block: true
        },
        !confirmed && {
          tag: 'strong',
          className: 'feed-restriction-remark',
          text: t('remote_rules_restriction_notice'),
          block: true
        }
      ]);
    }
    const setsDescription = $('remote-rule-sets-description');
    if (setsDescription) {
      setsDescription.style.opacity = enabled ? '1' : '0.7';
      if (enabled) globalThis.LinkumoriPageUtils.setHTML(setsDescription, t('setting_remote_rule_sets_description'));
      else fieldDescription(setsDescription, []);
    }
    const health = $('feed-health-card');
    if (health) {
      health.style.display = enabled ? '' : 'none';
      health.setAttribute('aria-hidden', String(!enabled));
    }
    if ($('refresh-remote-rules-btn')) $('refresh-remote-rules-btn').disabled = !enabled;
    $('feed-url-transfer-controls').style.display = confirmed ? '' : 'none';
  }
  // theme is the saved preference: "system", "light" or "dark".
  function applyTheme(theme) {
    const themes = globalThis.LinkumoriAppearance;
    const value = themes.adoptTheme(theme);
    document.querySelectorAll('.look-card').forEach(card => {
      const selected = card.dataset.themeOption === value;
      card.classList.toggle('active', selected);
      card.setAttribute('aria-checked', String(selected));
      card.tabIndex = selected ? 0 : -1;
    });
    const light = themes.themeIsLight(value);
    $('theme-toggle-sun-icon')?.classList.toggle('is-hidden', !light);
    $('theme-toggle-moon-icon')?.classList.toggle('is-hidden', light);
    const custom = Boolean(themes.findCustomTheme(value));
    if ($('custom-theme-edit-btn')) $('custom-theme-edit-btn').hidden = !custom;
    if ($('custom-theme-delete-btn')) $('custom-theme-delete-btn').hidden = !custom;
    return value;
  }
  async function persistTheme(value) {
    const theme = applyTheme(value);
    await browser.storage.local.set({ 'linkumori-theme': theme });
    saved['linkumori-theme'] = theme;
  }
  // Custom themes. Each one gets a card in the theme grid, drawn in its own
  // colours; the editor dialog makes or changes one with a colour picker per
  // colour. The four main colours are always set; the optional ones may be
  // left on Automatic, which works them out from the main four.
  const CUSTOM_COLOR_KEYS = ['page', 'surface', 'text', 'accent'];
  const CUSTOM_OPTIONAL_COLOR_KEYS = ['line', 'button', 'redirected', 'blocked', 'allowed', 'warning', 'danger'];
  const CUSTOM_ALL_COLOR_KEYS = [...CUSTOM_COLOR_KEYS, ...CUSTOM_OPTIONAL_COLOR_KEYS];
  const AUTOMATIC_COLOR_VARIABLE = { line: '--lg-line', button: '--lg-solid' };
  const customEditor = { id: '', colors: {}, start: {}, pickers: {}, opener: null, openKey: '' };
  // The same miniature popup the built-in theme cards show.
  function customThemePreview(colors) {
    const vars = globalThis.LinkumoriAppearance.derivePalette(colors).vars;
    return globalThis.LinkumoriUiIcons.themePreview(
      {
        page: vars['--lg-page'],
        surface: vars['--lg-surface'],
        raised: vars['--lg-raised'],
        line: vars['--lg-line'],
        text: vars['--lg-text'],
        text2: vars['--lg-text-2'],
        accent: vars['--lg-accent'],
        solid: vars['--lg-solid'],
        onSolid: vars['--lg-on-solid']
      },
      { class: 'look-sample', 'aria-hidden': 'true', focusable: 'false' }
    );
  }
  function renderCustomThemeCards() {
    const grid = document.querySelector('.look-grid');
    if (!grid) return;
    const themes = globalThis.LinkumoriAppearance;
    grid.querySelectorAll('.custom-theme-card').forEach(card => card.remove());
    for (const theme of themes.getCustomThemes()) {
      const card = document.createElement('div');
      card.className = 'look-card custom-theme-card';
      card.dataset.themeOption = `${themes.CUSTOM_PREFIX}${theme.id}`;
      card.setAttribute('role', 'radio');
      card.setAttribute('aria-labelledby', `theme-name-custom-${theme.id}`);
      const name = document.createElement('span');
      name.className = 'look-name';
      name.id = `theme-name-custom-${theme.id}`;
      name.textContent = theme.name;
      name.title = theme.name;
      card.append(customThemePreview(theme.colors), name);
      grid.append(card);
    }
    const create = $('custom-theme-create-btn');
    if (create) {
      const full = themes.getCustomThemes().length >= themes.MAX_CUSTOM_THEMES;
      create.disabled = full;
      create.title = full ? t('custom_theme_limit', [String(themes.MAX_CUSTOM_THEMES)]) : '';
    }
    applyTheme(themes.getThemePreference());
  }
  function showPreviewPart(key) {
    const preview = $('custom-theme-preview');
    if (!preview) return;
    const part = key || customEditor.openKey;
    if (part) preview.dataset.focus = part;
    else delete preview.dataset.focus;
  }
  // The colour an optional key has on Automatic, worked out from the rest.
  function automaticThemeColor(key) {
    const colors = { ...customEditor.colors };
    delete colors[key];
    const vars = globalThis.LinkumoriAppearance.derivePalette(colors).vars;
    return vars[AUTOMATIC_COLOR_VARIABLE[key] || `--lg-${key}`];
  }
  function shownThemeColor(key) {
    return customEditor.colors[key] || automaticThemeColor(key);
  }
  function renderCustomThemeDraft() {
    const vars = globalThis.LinkumoriAppearance.derivePalette(customEditor.colors).vars;
    const preview = $('custom-theme-preview');
    if (preview)
      for (const name of [
        'page',
        'surface',
        'raised',
        'line',
        'line-strong',
        'text',
        'text-3',
        'accent',
        'solid',
        'redirected',
        'blocked',
        'allowed',
        'warning',
        'danger-solid',
        'on-solid',
        'on-danger'
      ])
        preview.style.setProperty(`--ctp-${name}`, vars[`--lg-${name}`]);
    for (const key of CUSTOM_ALL_COLOR_KEYS) {
      const automatic = !customEditor.colors[key];
      const value = shownThemeColor(key);
      const swatch = $(`custom-theme-swatch-${key}`);
      if (swatch) swatch.style.backgroundColor = value;
      if ($(`custom-theme-swatch-${key}-value`))
        $(`custom-theme-swatch-${key}-value`).textContent = automatic
          ? t('custom_theme_color_auto_value', [value.toUpperCase()])
          : value.toUpperCase();
      const reset = $(`custom-theme-reset-${key}`);
      if (reset) reset.disabled = customEditor.colors[key] === customEditor.start[key];
    }
  }
  function ensureCustomThemePickers() {
    if (!globalThis.LinkumoriPicker) return;
    for (const key of CUSTOM_ALL_COLOR_KEYS) {
      if (customEditor.pickers[key] || !$(`custom-theme-swatch-${key}`)) continue;
      const picker = LinkumoriPicker.create({
        el: `#custom-theme-swatch-${key}`,
        theme: 'nano',
        appClass: 'linkumori-linkumori-picker',
        default: shownThemeColor(key),
        components: {
          preview: true,
          opacity: false,
          hue: true,
          interaction: { hex: true, input: true, save: true }
        },
        strings: { save: t('button_save'), cancel: t('button_cancel') }
      });
      const take = color => {
        const value = color?.toHEXA?.().toString().slice(0, 7).toLowerCase();
        if (!/^#[0-9a-f]{6}$/.test(value || '')) return;
        // An optional colour stays on Automatic until a different one is chosen.
        if (!customEditor.colors[key] && CUSTOM_OPTIONAL_COLOR_KEYS.includes(key) && value === automaticThemeColor(key))
          return;
        customEditor.colors[key] = value;
        renderCustomThemeDraft();
      };
      picker.on('change', take);
      picker.on('save', take);
      picker.on('cancel', () => take(picker.getColor()));
      picker.on('show', () => {
        customEditor.openKey = key;
        showPreviewPart(key);
      });
      picker.on('hide', () => {
        if (customEditor.openKey === key) customEditor.openKey = '';
        showPreviewPart('');
      });
      customEditor.pickers[key] = picker;
      // Pointing at or focusing a colour marks the part of the preview it
      // changes; while a picker is open, its colour stays marked.
      const row = $(`custom-theme-swatch-${key}`).closest('.custom-theme-color-row');
      if (row) {
        row.addEventListener('pointerenter', () => showPreviewPart(key));
        row.addEventListener('focusin', () => showPreviewPart(key));
        row.addEventListener('pointerleave', () => showPreviewPart(''));
        row.addEventListener('focusout', () => showPreviewPart(''));
      }
    }
    // Reset puts a colour back as it was when the editor opened; an optional
    // colour the theme did not have goes back to Automatic.
    for (const key of CUSTOM_ALL_COLOR_KEYS) {
      const reset = $(`custom-theme-reset-${key}`);
      if (!reset || reset.dataset.bound) continue;
      reset.dataset.bound = 'true';
      reset.addEventListener('click', () => {
        if (customEditor.start[key]) customEditor.colors[key] = customEditor.start[key];
        else delete customEditor.colors[key];
        customEditor.pickers[key]?.setColor(shownThemeColor(key), true);
        renderCustomThemeDraft();
        $(`custom-theme-swatch-${key}`)?.focus();
      });
    }
  }
  // The colours of the theme shown now, to start a new theme from.
  function currentThemeColors() {
    const style = getComputedStyle(document.documentElement);
    const read = (name, fallback) => {
      const value = style.getPropertyValue(name).trim().toLowerCase();
      return /^#[0-9a-f]{6}$/.test(value) ? value : fallback;
    };
    return {
      page: read('--lg-page', '#161616'),
      surface: read('--lg-surface', '#1b1b1a'),
      text: read('--lg-text', '#e8e5df'),
      accent: read('--lg-accent', '#8fb8e0')
    };
  }
  function openCustomThemeEditor(theme) {
    const themes = globalThis.LinkumoriAppearance;
    if (!theme && themes.getCustomThemes().length >= themes.MAX_CUSTOM_THEMES) {
      status(t('custom_theme_limit', [String(themes.MAX_CUSTOM_THEMES)]), 'error');
      return;
    }
    customEditor.id = theme?.id || '';
    customEditor.colors = { ...(theme?.colors || currentThemeColors()) };
    customEditor.start = { ...customEditor.colors };
    customEditor.opener = document.activeElement;
    $('custom-theme-modal-title').textContent = theme ? t('custom_theme_edit') : t('custom_theme_create_title');
    $('custom-theme-name-input').value =
      theme?.name || t('custom_theme_default_name', [String(themes.getCustomThemes().length + 1)]);
    for (const key of CUSTOM_ALL_COLOR_KEYS) {
      const label = $(`custom-theme-swatch-${key}-label`)?.textContent || key;
      $(`custom-theme-swatch-${key}`)?.setAttribute(
        'aria-label',
        t('custom_theme_color_choose', [label.toLowerCase()]) || label
      );
      $(`custom-theme-reset-${key}`)?.setAttribute(
        'aria-label',
        t('custom_theme_color_reset', [label.toLowerCase()]) || label
      );
    }
    ensureCustomThemePickers();
    for (const key of CUSTOM_ALL_COLOR_KEYS) customEditor.pickers[key]?.setColor(shownThemeColor(key), true);
    renderCustomThemeDraft();
    showModal('custom-theme-modal', true);
    $('custom-theme-name-input').focus();
    $('custom-theme-name-input').select();
  }
  function closeCustomThemeEditor() {
    for (const picker of Object.values(customEditor.pickers)) if (picker.isOpen?.()) picker.hide();
    customEditor.openKey = '';
    showPreviewPart('');
    showModal('custom-theme-modal', false);
    const opener = customEditor.opener;
    customEditor.opener = null;
    if (opener?.isConnected && !opener.hidden) opener.focus();
    else document.querySelector('.look-card.active')?.focus();
  }
  async function saveCustomTheme() {
    const themes = globalThis.LinkumoriAppearance;
    const list = themes.getCustomThemes();
    const name =
      $('custom-theme-name-input').value.replace(/\s+/g, ' ').trim() ||
      t('custom_theme_default_name', [String(list.length + 1)]);
    const id = customEditor.id || `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const theme = { id, name: name.slice(0, themes.MAX_THEME_NAME), colors: { ...customEditor.colors } };
    const index = list.findIndex(item => item.id === id);
    if (index >= 0) list[index] = theme;
    else list.push(theme);
    await themes.storeCustomThemes(list);
    renderCustomThemeCards();
    customEditor.opener = null;
    closeCustomThemeEditor();
    await persistTheme(`${themes.CUSTOM_PREFIX}${id}`);
    document.querySelector('.look-card.active')?.focus();
    status(t('status_saved'));
  }
  async function deleteCurrentCustomTheme() {
    const themes = globalThis.LinkumoriAppearance;
    const theme = themes.findCustomTheme(themes.getThemePreference());
    if (!theme) return;
    const message = t('custom_theme_delete_confirm', [theme.name]);
    const confirmed = globalThis.LinkumoriDialogs
      ? await globalThis.LinkumoriDialogs.ask(message, {
          title: t('custom_theme_delete'),
          okText: t('custom_theme_delete')
        })
      : window.confirm(message);
    if (!confirmed) return;
    const base = themes.resolveTheme(themes.getThemePreference());
    await themes.storeCustomThemes(themes.getCustomThemes().filter(item => item.id !== theme.id));
    await persistTheme(base);
    renderCustomThemeCards();
    document.querySelector('.look-card.active')?.focus();
    status(t('custom_theme_deleted'));
  }
  function setupThemeCards() {
    const grid = document.querySelector('.look-grid');
    if (!grid) return;
    const cards = () => [...grid.querySelectorAll('.look-card')];
    grid.addEventListener('click', event => {
      const card = event.target.closest('.look-card');
      if (card) void persistTheme(card.dataset.themeOption);
    });
    // A radio group: Space or Enter chooses, the arrow keys move and choose.
    grid.addEventListener('keydown', event => {
      const card = event.target.closest('.look-card');
      if (!card) return;
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        void persistTheme(card.dataset.themeOption);
        return;
      }
      const list = cards();
      const index = list.indexOf(card);
      const rtl = getComputedStyle(grid).direction === 'rtl';
      const step = {
        ArrowRight: rtl ? -1 : 1,
        ArrowDown: 1,
        ArrowLeft: rtl ? 1 : -1,
        ArrowUp: -1
      }[event.key];
      let next = -1;
      if (step) next = (index + step + list.length) % list.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = list.length - 1;
      if (next < 0) return;
      event.preventDefault();
      void persistTheme(list[next].dataset.themeOption).then(() => list[next].focus());
    });
    $('custom-theme-create-btn')?.addEventListener('click', () => openCustomThemeEditor(null));
    $('custom-theme-edit-btn')?.addEventListener('click', () => {
      const themes = globalThis.LinkumoriAppearance;
      const theme = themes.findCustomTheme(themes.getThemePreference());
      if (theme) openCustomThemeEditor(theme);
    });
    $('custom-theme-delete-btn')?.addEventListener('click', () => void deleteCurrentCustomTheme());
    $('custom-theme-form')?.addEventListener('submit', event => {
      event.preventDefault();
      void saveCustomTheme();
    });
    $('custom-theme-cancel-btn')?.addEventListener('click', closeCustomThemeEditor);
    const modal = $('custom-theme-modal');
    modal?.addEventListener('click', event => {
      if (event.target === modal) closeCustomThemeEditor();
    });
    // Esc closes the dialog unless a colour picker is open (Esc closes that),
    // and Tab stays inside the dialog.
    modal?.addEventListener('keydown', event => {
      if (modal.hidden) return;
      if (event.key === 'Escape') {
        if (Object.values(customEditor.pickers).some(picker => picker.isOpen?.())) return;
        event.preventDefault();
        closeCustomThemeEditor();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = [...modal.querySelectorAll('button, input')].filter(
        node => !node.disabled && node.offsetParent !== null
      );
      const first = focusable[0],
        last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
    renderCustomThemeCards();
  }
  function renderColor(color) {
    const value = /^#(?:[\da-f]{6}|[\da-f]{8})$/i.test(String(color || '')) ? color : defaults.badgeColor;
    const node = $('lk-badged-color-picker');
    node?.style.setProperty('--color-preview', value);
    if ($('color-value')) $('color-value').textContent = value.toUpperCase();
    const badge = $('counter-demo');
    if (!badge) return;
    badge.style.backgroundColor = value;
    badge.style.color = globalThis.linkumoriBadgeTextColor(value, document.documentElement.dataset.theme === 'dark');
  }
  // A see-through badge shows the page behind it, so its number follows the theme.
  new MutationObserver(() => renderColor($('color-value')?.textContent)).observe(document.documentElement, {
    attributeFilter: ['data-theme']
  });
  function initColorPicker(color) {
    renderColor(color);
    if (picker?.setColor) {
      picker.setColor(color || defaults.badgeColor, true);
      return;
    }
    if (!globalThis.LinkumoriPicker || !$('lk-badged-color-picker')) return;
    try {
      picker = LinkumoriPicker.create({
        el: '#lk-badged-color-picker',
        theme: 'nano',
        appClass: 'linkumori-linkumori-picker',
        default: color || defaults.badgeColor,
        components: {
          preview: true,
          opacity: true,
          hue: true,
          interaction: {
            hex: true,
            rgba: false,
            hsla: false,
            hsva: false,
            cmyk: false,
            input: true,
            clear: false,
            save: true
          }
        },
        strings: {
          save: t('button_save'),
          cancel: t('button_cancel'),
          clear: t('button_clear')
        }
      });
      picker.on('change', value => renderColor(value?.toHEXA?.().toString() || color));
      picker.on('save', value => {
        const next = value?.toHEXA?.().toString();
        if (next) {
          renderColor(next);
          void call('writeSetting', ['badgeColor', next]).then(() => {
            saved.badgeColor = next;
          });
        }
      });
    } catch (error) {
      console.warn('Could not initialize badge color picker', error);
    }
  }
  function setList(id, items, format) {
    const list = $(id);
    if (!list) return;
    list.replaceChildren();
    for (const item of items || []) {
      const li = document.createElement('li');
      li.textContent = format(item);
      list.append(li);
    }
    list.hidden = !items?.length;
  }
  function confirmRemoteCapabilities(capabilities) {
    $('settings-import-prompt-title').textContent = t('settings_remote_health_capabilities_label').replace(/:\s*$/, '');
    $('settings-import-prompt-message').textContent = t('settings_remote_health_capability_warning', [
      capabilities.join(', ')
    ]);
    $('settings-import-prompt-cancel').textContent = t('button_cancel');
    $('settings-import-prompt-confirm').textContent = t('button_confirm');
    return chooseModal(
      'settings-import-prompt-modal',
      'settings-import-prompt-confirm-btn',
      'settings-import-prompt-cancel-btn'
    );
  }
  let savedCapabilitySource = '';
  async function renderRemoteCapabilities(health) {
    const list = $('remote-health-capabilities-list');
    const sources = Array.isArray(health?.sources) ? health.sources : [];
    const sensitiveOf = source => (source.capabilities || []).filter(cap => cap === 'redirect' || cap === 'block');
    const sensitive = sources.filter(source => sensitiveOf(source).length);
    if (!list) return;
    list.replaceChildren();
    const pending = [
      ...new Set(sensitive.flatMap(source => sensitiveOf(source).filter(cap => !(source.accepted || []).includes(cap))))
    ];
    $('remote-health-capabilities').textContent = pending.length
      ? t('settings_remote_health_capabilities_pending', [pending.join(', ')])
      : sensitive.length
        ? t('settings_remote_health_capabilities_all_accepted')
        : t('label_none');
    for (const source of sensitive) {
      const accepted = sensitiveOf(source).filter(cap => (source.accepted || []).includes(cap));
      const row = document.createElement('li');
      const title = document.createElement('div');
      title.textContent = `${source.ruleURL} — ${source.capabilities.join(', ')}`;
      row.append(title);
      const inputs = [];
      for (const capability of sensitiveOf(source)) {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = accepted.includes(capability);
        input.disabled = !source.ok;
        input.dataset.capability = capability;
        label.append(
          input,
          document.createTextNode(capability === 'redirect' ? ' Allow redirects' : ' Allow provider blocking')
        );
        row.append(label);
        inputs.push(input);
      }
      const save = document.createElement('button');
      save.type = 'button';
      save.className = 'btn button-kind-secondary';
      const note = document.createElement('span');
      note.setAttribute('role', 'status');
      note.className = 'remote-capabilities-note';
      const selected = () => inputs.filter(input => input.checked).map(input => input.dataset.capability);
      const added = () => selected().filter(cap => !accepted.includes(cap));
      const refresh = () => {
        const chosen = selected();
        const changed = chosen.length !== accepted.length || chosen.some(cap => !accepted.includes(cap));
        const adding = added();
        save.textContent = adding.length
          ? t('settings_remote_health_capabilities_accept', [adding.join(', ')])
          : t('button_save');
        save.disabled = !source.ok || !changed;
        if (changed) note.textContent = '';
      };
      inputs.forEach(input => input.addEventListener('change', refresh));
      refresh();
      if (savedCapabilitySource === source.ruleURL) {
        note.textContent = ` ${t('status_saved')}`;
        savedCapabilitySource = '';
      }
      save.addEventListener('click', async () => {
        const adding = added();
        if (adding.length && !(await confirmRemoteCapabilities(adding))) return;
        save.disabled = true;
        try {
          await call('grantRemoteCapabilities', [source.ruleURL, selected()]);
          savedCapabilitySource = source.ruleURL;
          await loadHealth();
          status(t('status_saved'));
        } catch (error) {
          save.disabled = false;
          status(error.message, 'error');
        }
      });
      row.append(save, note);
      list.append(row);
    }
    list.hidden = !sensitive.length;
  }
  async function loadHealth() {
    const [health, rulesLoadState] = await Promise.all([
      call('remoteSourcesStatus').catch(() => ({})),
      call('fetchSetting', ['rulesLoadState']).catch(() => '')
    ]);
    $('remote-health-fetch-attempt').textContent = health?.lastFetchAttemptAt
      ? new Date(health.lastFetchAttemptAt).toLocaleString()
      : '—';
    $('remote-health-fetch-success').textContent = health?.lastFetchSuccessAt
      ? new Date(health.lastFetchSuccessAt).toLocaleString()
      : '—';
    $('remote-health-hash-verification').textContent = health?.lastHashVerificationAt
      ? new Date(health.lastHashVerificationAt).toLocaleString()
      : health?.sources?.some(source => source.ok)
        ? t('settings_remote_health_verified')
        : t('label_none');
    $('remote-health-failure-reason').textContent = health?.lastFailureReason || t('label_none');
    $('remote-health-hash-status').textContent = checksumLabel(rulesLoadState);
    const collisions = Array.isArray(health?.collisions) ? health.collisions : [];
    $('remote-health-rule-collisions').textContent = collisions.length ? `${collisions.length}` : t('label_none');
    setList(
      'remote-health-rule-collisions-list',
      collisions,
      item => `${item.source || ''} · ${item.provider || ''} · ${item.message || item.rule || ''}`
    );
    setList(
      'remote-health-rule-patches-list',
      health?.rulePatches || [],
      item => `${item.source || ''} · ${item.target || ''} · ${item.status || ''}: ${item.message || ''}`
    );
    $('remote-health-rule-patches').textContent = health?.rulePatches?.length
      ? `${health.rulePatches.length}`
      : t('label_none');
    await renderRemoteCapabilities(health);
  }
  async function load() {
    const keys = Object.keys(defaults);
    const [values, themeResult] = await Promise.all([
      call('fetchSettings', [keys]).catch(() =>
        Promise.all(keys.map(key => call('fetchSetting', [key]).catch(() => defaults[key]))).then(list =>
          Object.fromEntries(keys.map((key, index) => [key, list[index]]))
        )
      ),
      browser.storage.local.get(['linkumori-theme', 'linkumori-custom-themes']).catch(() => ({}))
    ]);
    saved = {};
    for (const key of keys) saved[key] = values?.[key] === undefined ? defaults[key] : values[key];
    if (saved.cnameIgnoreRootDocument === true && saved.cnameReplayFullURL === true) {
      saved.cnameReplayFullURL = false;
      await call('writeSetting', ['cnameReplayFullURL', false]).catch(() => {});
    }
    for (const id of switches) setToggle(id, saved[id] === true);
    showRemoteSources();
    $('activity-log-limit').value = Number(saved.activityLogLimit ?? 100);
    if (Array.isArray(themeResult?.['linkumori-custom-themes']))
      await globalThis.LinkumoriAppearance.storeCustomThemes(themeResult['linkumori-custom-themes'], true);
    applyTheme(themeResult?.['linkumori-theme']);
    renderCustomThemeCards();
    initColorPicker(saved.badgeColor || defaults.badgeColor);
    showMergeStrategy();
    showDefaultTypes();
    updateRemoteFields();
    await Promise.all([loadHealth().catch(() => {}), showShippedRulesInfo().catch(() => {})]);
  }
  const HASH_STATUS_KEYS = {
    remote_verified: 'hash_status_remote_verified',
    remote_built_in_merged: 'hash_status_remote_built_in_merged',
    remote_built_in_merged_custom: 'hash_status_remote_built_in_merged_custom',
    remote_failed: 'hash_status_remote_failed',
    hash_url_missing: 'hash_status_hash_url_missing',
    remote_rules_loaded: 'remote_rules_loaded',
    remote_custom_rules_merged: 'hash_status_remote_custom_merged',
    bundled_rules_loaded: 'status_builtin_only',
    bundled_rules_fallback: 'hash_status_bundled_rules_fallback',
    custom_only_loaded: 'hash_status_custom_only_loaded',
    custom_only_no_rules: 'hash_status_custom_only_no_rules',
    bundled_fallback_loaded: 'hash_status_bundled_fallback_loaded',
    fallback_rules_used: 'status_using_fallback',
    fallback_rules_used_after_remote_failure: 'status_using_fallback',
    fallback_rules_loaded: 'status_using_fallback',
    cached_rules_used: 'status_using_cached',
    cache_remote_rules_after_remote_failure: 'hash_status_cache_remote_rules',
    cache_remote_rules_after_bundled_failure: 'hash_status_cache_remote_rules',
    cache_remote_built_in_merged: 'hash_status_cache_remote_built_in_merged',
    cache_remote_custom_rules_after_remote_failure: 'hash_status_cache_remote_custom_rules',
    cache_remote_custom_rules_after_bundled_failure: 'hash_status_cache_remote_custom_rules',
    cache_remote_built_in_merged_custom: 'hash_status_cache_remote_built_in_merged_custom',
    custom_rules_merged: 'status_custom_merged',
    custom_rules_failed: 'status_custom_failed'
  };
  function checksumLabel(value) {
    if (!value || typeof value !== 'string') return t('settings_remote_health_unknown');
    return HASH_STATUS_KEYS[value] ? t(HASH_STATUS_KEYS[value]) : value;
  }
  const localNumber = globalThis.LinkumoriPageUtils.localizeDigits;
  async function showShippedRulesInfo() {
    const node = $('bundled-rules-status');
    if (!node) return;
    const get = (fn, params = []) => call(fn, params).catch(() => null);
    const [data, metadata, rulesLoadState, mergeStats, whitelist, snapshot, disabled] = await Promise.all([
      get('fetchSetting', ['LinkumoriRulesData']),
      get('fetchSetting', ['rulesMetadata']),
      get('fetchSetting', ['rulesLoadState']),
      get('mergeSummary'),
      get('fetchSetting', ['userWhitelist']),
      get('getProviderSnapshot'),
      get('fetchSetting', ['linkumori_disabled_rule_ids'])
    ]);
    node.replaceChildren();
    const line = (label, value, first = false, id = '') => {
      if (!first) node.append(document.createElement('br'));
      const strong = document.createElement('strong');
      strong.textContent = label;
      node.append(strong);
      if (value !== undefined && value !== null && value !== '') {
        const text = document.createTextNode(` ${value}`);
        if (id) {
          const valueNode = document.createElement('span');
          valueNode.id = id;
          valueNode.append(text);
          node.append(valueNode);
        } else node.append(text);
      } else if (id) {
        const valueNode = document.createElement('span');
        valueNode.id = id;
        node.append(document.createTextNode(' '), valueNode);
      }
    };
    if (!data?.providers) {
      line(t('rules_status_label'), t('rules_status_not_loaded'), true);
      node.style.color = 'var(--button-danger)';
      return;
    }
    const providers = Object.values(data.providers);
    const countRules = provider =>
      ['rules', 'rawRules', 'referral', 'redirections', 'paramRedirects', 'exceptions'].reduce(
        (total, key) => total + (Array.isArray(provider?.[key]) ? provider[key].length : 0),
        0
      );
    const ruleCount =
      snapshot?.ruleIds && typeof snapshot.ruleIds === 'object'
        ? Object.values(snapshot.ruleIds).reduce(
            (total, rule) => total + (Array.isArray(rule?.activationIds) ? rule.activationIds.length : 1),
            0
          )
        : providers.reduce((total, provider) => total + countRules(provider), 0);
    const stats = mergeStats || {};
    const disabledRuleCount = (() => {
      const ids = value =>
        Array.isArray(value)
          ? value.map(id => String(id || '').trim()).filter(Boolean)
          : typeof value === 'string'
            ? value
                .split(/\r?\n/)
                .map(id => id.trim())
                .filter(Boolean)
            : [];
      try {
        const parsed = typeof disabled === 'string' ? JSON.parse(disabled) : disabled;
        if (Array.isArray(parsed)) return new Set(ids(parsed)).size;
      } catch (_) {}
      return new Set(ids(disabled)).size;
    })();
    const providerTotal = Number.isFinite(stats.writtenProviders) ? stats.writtenProviders : providers.length;
    const ruleTotal = Number.isFinite(stats.writtenRules) ? stats.writtenRules : ruleCount;
    line(t('cln_json_rules_section'), '', true);
    line(t('rules_status_label'), t('status_active'));
    line(t('editor_custom'), localNumber(Number(stats.customProviders) || 0), false, 'custom-count');
    line(t('editor_builtin'), localNumber(Number(stats.builtInProviders) || 0), false, 'builtin-count');
    line(
      t('editor_total'),
      localNumber(Number.isFinite(stats.writtenProviders) ? stats.writtenProviders : providerTotal),
      false,
      'total-count'
    );
    line(
      t('editor_disabled'),
      localNumber((Number(stats.disabledProviders) || 0) + disabledRuleCount),
      false,
      'disabled-count'
    );
    line(t('rules_total_rules_label'), localNumber(ruleTotal));
    line(t('rules_whitelist_total_label'), localNumber(Array.isArray(whitelist) ? whitelist.length : 0));
    node.append(
      document.createElement('br'),
      document.createTextNode(`${t('rules_whitelist_manage_recommendation')} `)
    );
    const link = document.createElement('a');
    link.href = '#whitelist';
    link.id = 'lk-open-custom-rules-editor-link';
    link.textContent = t('rules_whitelist_open_editor');
    node.append(link);
    const source =
      stats.source === 'remote'
        ? t('rules_source_remote')
        : stats.source === 'custom'
          ? t('label_custom')
          : t('rules_source_bundled');
    line(t('rules_source_label'), source);
    if (metadata?.name) {
      node.append(document.createElement('br'));
      line(t('cln_json_rules_metadata_section'), '');
      line(t('rules_name_label'), metadata.name);
      line(t('rules_version_label'), metadata.version || t('status_unknown'));
      if (metadata.license) line(t('rules_license_label'), metadata.license);
      if (metadata.author) line(t('rules_author_label'), metadata.author);
      if (metadata.lastUpdated) line(t('rules_last_updated_label'), metadata.lastUpdated);
    }
    line(
      t('rules_hash_status_label'),
      rulesLoadState ? checksumLabel(rulesLoadState) : t('status_unknown'),
      false,
      'merge-status'
    );
    node.style.color = 'var(--text-primary)';
  }

  async function askProtectedRemoteChange() {
    if (toggleValue('disableGatekeeper') || sessionConfirmed) return true;
    if (!(await chooseModal('security-disclaimer-modal', 'security-modal-continue-btn', 'security-modal-cancel-btn')))
      return false;
    if (!(await reviewLegalDocuments())) return false;
    const accepted = await requirePhrase(
      t('confirmation_modal_title'),
      t('security_modal_final_warning'),
      'security_confirmation_phrase'
    );
    if (accepted) {
      sessionConfirmed = true;
      updateRemoteFields();
    }
    return accepted;
  }
  const askGatekeeperOff = () =>
    riskConfirmation({
      modal: 'disable-gatekeeper-risk-modal',
      yes: 'disable-gatekeeper-risk-continue',
      no: 'disable-gatekeeper-risk-cancel',
      titleKey: 'disable_gatekeeper_modal_title',
      bodyKey: 'disable_gatekeeper_modal_final_warning',
      phraseKey: 'disable_gatekeeper_confirmation_phrase'
    });
  function normalizeRemoteSource(entry, index = 0) {
    if (typeof entry === 'string') {
      const parts = entry.split('|').map(part => part.trim());
      if (parts.length !== 2 || !parts[0] || !parts[1]) {
        throw new Error(t('remote_rule_sets_error_expected_pair', index + 1));
      }
      entry = { ruleURL: parts[0], hashURL: parts[1] };
    }
    const ruleURL = typeof entry?.ruleURL === 'string' ? entry.ruleURL.trim() : '';
    const hashURL = typeof entry?.hashURL === 'string' ? entry.hashURL.trim() : '';
    if (!ruleURL || !hashURL) throw new Error(t('remote_rule_sets_error_expected_pair', index + 1));
    for (const value of [ruleURL, hashURL]) {
      let parsed;
      try {
        parsed = new URL(value);
      } catch (_) {
        parsed = null;
      }
      if (!parsed || parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
        throw new Error(t('remote_rule_sets_error_invalid_url', index + 1));
      }
    }
    return { ruleURL, hashURL };
  }
  function dedupeRemoteSources(sources, primary = null) {
    const seen = new Set(primary ? [`${primary.ruleURL}|||${primary.hashURL}`] : []);
    return sources.filter(source => {
      const key = `${source.ruleURL}|||${source.hashURL}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  function parseRemoteRuleSets(source) {
    const value = String(source || '').trim();
    if (!value) return [];
    let entries;
    if (value.startsWith('[') || value.startsWith('{')) {
      const parsed = JSON.parse(value);
      entries = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.additional)
          ? parsed.additional
          : Array.isArray(parsed.additionalRemoteRuleSets)
            ? parsed.additionalRemoteRuleSets
            : Array.isArray(parsed.remoteRuleSets)
              ? parsed.remoteRuleSets
              : parsed.ruleURL && parsed.hashURL
                ? [{ ruleURL: parsed.ruleURL, hashURL: parsed.hashURL }]
                : null;
      if (!Array.isArray(entries)) throw new Error(t('settings_remote_rule_sets_invalid'));
    } else {
      entries = value
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean);
    }
    return dedupeRemoteSources(entries.map((entry, index) => normalizeRemoteSource(entry, index)));
  }
  function confirmSettingsAction(action) {
    const reset = action === 'reset';
    $('settings-import-prompt-title').textContent = t(reset ? 'button_reset' : 'button_import');
    $('settings-import-prompt-message').textContent = t(reset ? 'confirm_reset_settings' : 'settings_import_confirm');
    $('settings-import-prompt-cancel').textContent = t('button_cancel');
    $('settings-import-prompt-confirm').textContent = t('button_confirm');
    return chooseModal(
      'settings-import-prompt-modal',
      'settings-import-prompt-confirm-btn',
      'settings-import-prompt-cancel-btn'
    );
  }
  function showImportInfo(message) {
    const modal = $('settings-import-prompt-modal'),
      cancel = $('settings-import-prompt-cancel-btn'),
      confirm = $('settings-import-prompt-confirm-btn');
    if (!modal || !confirm) {
      status(message, 'info');
      return Promise.resolve();
    }
    $('settings-import-prompt-title').textContent = t('confirmation_modal_title');
    $('settings-import-prompt-message').textContent = message;
    cancel.hidden = true;
    $('settings-import-prompt-confirm').textContent = t('button_close');
    return new Promise(resolve => {
      const finish = () => {
        confirm.removeEventListener('click', onConfirm);
        modal.removeEventListener('click', onOverlay);
        cancel.hidden = false;
        showModal('settings-import-prompt-modal', false);
        resolve();
      };
      const onConfirm = () => finish();
      const onOverlay = event => {
        if (event.target === modal) finish();
      };
      confirm.addEventListener('click', onConfirm);
      modal.addEventListener('click', onOverlay);
      showModal('settings-import-prompt-modal', true);
      confirm.focus();
    });
  }
  // Every setting saves by itself, one change at a time and in order.
  let lastSave = Promise.resolve();
  function save(change) {
    lastSave = lastSave.then(async () => {
      status(t('status_saving'), 'info');
      try {
        const result = await call('applySettings', [change]);
        Object.assign(saved, change);
        if (result?.rulesReloaded) {
          await Promise.all([loadHealth().catch(() => {}), showShippedRulesInfo().catch(() => {})]);
          document.dispatchEvent(new CustomEvent('linkumori:settings-applied', { detail: { replaced: false } }));
        }
        status(t('status_saved'));
        return true;
      } catch (error) {
        status(error.message, 'error');
        return false;
      }
    });
    return lastSave;
  }
  async function saveLogLimit() {
    const input = $('activity-log-limit');
    const limit = Math.max(0, Math.min(5000, Number(input.value) || 0));
    input.value = limit;
    if (limit === saved.activityLogLimit) return;
    if (!(await save({ activityLogLimit: limit }))) input.value = saved.activityLogLimit;
  }
  function showMergeStrategy() {
    const strategy = saved.overloadModeStrategy || 'patch-and-merge';
    const input = document.querySelector(`[name="overloadModeStrategy"][value="${CSS.escape(strategy)}"]`);
    if (input) input.checked = true;
    showMergeChoice();
  }
  async function saveMergeStrategy(strategy) {
    showMergeChoice();
    if (!(await save({ overloadModeStrategy: strategy }))) showMergeStrategy();
  }
  function showDefaultTypes({ defaultRequestTypes: types, requestTypesOverride: override } = saved) {
    const { TYPES_ON_OFFER } = globalThis.LinkumoriRuleValues;
    for (const input of document.querySelectorAll('[name="requestTypesOverride"]'))
      input.checked = input.value === (override === true ? 'override' : 'standard');
    globalThis.LinkumoriPageUtils.drawRequestTypes(
      $('default-types'),
      TYPES_ON_OFFER,
      Array.isArray(types) ? types : TYPES_ON_OFFER
    );
  }
  // `types` is a button's choice; without it the ticked boxes count.
  let latestTypesChange = null;
  async function saveDefaultTypes(types) {
    const ticked = [...$('default-types').querySelectorAll('input:checked')].map(box => box.value);
    const change = {
      defaultRequestTypes: globalThis.LinkumoriRuleValues.tidyDefaultTypes(types || ticked),
      requestTypesOverride: document.querySelector('[name="requestTypesOverride"]:checked')?.value === 'override'
    };
    latestTypesChange = change;
    showDefaultTypes(change);
    // A newer choice still on its way to storage stays on screen.
    if (!(await save(change)) && latestTypesChange === change) showDefaultTypes();
  }
  function showRemoteSources() {
    $('primary-rule-url').value = saved.primaryRuleURL || '';
    $('primary-hash-url').value = saved.primaryHashURL || '';
    const savedPairs = Array.isArray(saved.remoteRuleSets) ? saved.remoteRuleSets : [];
    const primaryIndex = savedPairs.findIndex(
      pair => pair.ruleURL === saved.primaryRuleURL && pair.hashURL === saved.primaryHashURL
    );
    const additionalPairs = primaryIndex >= 0 ? savedPairs.filter((_, index) => index !== primaryIndex) : savedPairs;
    $('remote-rule-sets').value = additionalPairs
      .map(pair => (pair.hashURL ? `${pair.ruleURL} | ${pair.hashURL}` : pair.ruleURL))
      .join('\n');
    for (const key of REMOTE_FIELDS) savedRemoteFieldValues[key] = fieldNode(key)?.value.trim() || '';
  }
  // The addresses are saved together, once the rule URL has its hash URL.
  // What does not fit yet stays in the fields, unsaved, with the reason shown.
  let savingSources = false;
  let changedAgain = false;
  async function saveRemoteSources() {
    if (savingSources) {
      changedAgain = true;
      return;
    }
    savingSources = true;
    const typed = () => REMOTE_FIELDS.map(key => fieldNode(key).value).join('\n\n');
    const before = typed();
    try {
      const ruleURL = $('primary-rule-url').value.trim();
      const hashURL = $('primary-hash-url').value.trim();
      if (!ruleURL !== !hashURL) {
        status(t('setting_remote_rule_url_pair_required'), 'info');
        return;
      }
      const primary = ruleURL ? normalizeRemoteSource({ ruleURL, hashURL }) : null;
      const others = dedupeRemoteSources(parseRemoteRuleSets($('remote-rule-sets').value), primary);
      const change = {
        primaryRuleURL: primary?.ruleURL || '',
        primaryHashURL: primary?.hashURL || '',
        remoteRuleSets: primary ? [primary, ...others] : others
      };
      if (
        change.primaryRuleURL === (saved.primaryRuleURL || '') &&
        change.primaryHashURL === (saved.primaryHashURL || '') &&
        JSON.stringify(change.remoteRuleSets) === JSON.stringify(saved.remoteRuleSets || [])
      )
        return;
      if (!(await askProtectedRemoteChange())) {
        showRemoteSources();
        updateRemoteFields();
        return;
      }
      if (!(await save(change)) || typed() !== before) return;
      showRemoteSources();
      updateRemoteFields();
    } catch (error) {
      status(error.message, 'error');
    } finally {
      savingSources = false;
      if (changedAgain) {
        changedAgain = false;
        void saveRemoteSources();
      }
    }
  }
  // Shows the page as it is after the background applied new settings.
  // `replaced`: custom rules and whitelists may be new too (import, reset).
  async function showApplied(replaced = false) {
    sessionConfirmed = false;
    await load();
    document.dispatchEvent(new CustomEvent('linkumori:settings-applied', { detail: { replaced } }));
  }
  async function updateToggle(id) {
    const next = !toggleValue(id),
      prior = !next;
    if (id === 'redirectionEnabled' && next && !(await warnAboutRedirects())) {
      setToggle(id, prior);
      return;
    }
    if (id === 'remoteRulesEnabled' && next && !(await askProtectedRemoteChange())) {
      setToggle(id, prior);
      return;
    }
    if (id === 'disableGatekeeper' && next) {
      if (!(await askGatekeeperOff())) {
        setToggle(id, false);
        return;
      }
    }
    // Remote rules off, or the gatekeeper on again: the next change needs its own confirmation.
    if (!next && ['remoteRulesEnabled', 'disableGatekeeper'].includes(id)) sessionConfirmed = false;
    const change = { [id]: next };
    if (next && CNAME_EXCLUSIVE[id]) change[CNAME_EXCLUSIVE[id]] = false;
    const show = values => {
      for (const key of Object.keys(change)) setToggle(key, values[key] === true);
      updateRemoteFields();
      showMergeChoice();
    };
    show(change);
    if (!(await save(change))) show(saved);
  }
  const CNAME_EXCLUSIVE = Object.freeze({
    cnameIgnoreRootDocument: 'cnameReplayFullURL',
    cnameReplayFullURL: 'cnameIgnoreRootDocument'
  });
  function download(name, value) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function downloadSettingsBackup() {
    download('linkumori-settings.json', await call('settingsBackup'));
  }
  function looksLikeTestSuite(value) {
    return !!(
      value &&
      typeof value === 'object' &&
      Array.isArray(value.cases) &&
      value.cases.length > 0 &&
      value.cases.every(
        testCase =>
          testCase &&
          typeof testCase.id === 'string' &&
          ['provider', 'providerWebRequest'].includes(testCase.dialect) &&
          typeof testCase.input === 'string' &&
          (typeof testCase.expectedOutput === 'string' || testCase.expectedBlocked === true)
      )
    );
  }
  function parseImportedValue(key, value) {
    const jsonKeys = new Set([
      'LinkumoriRulesData',
      'custom_rules',
      'activityLog',
      'remoteRulescache',
      'remoteRuleSets',
      'userWhitelist',
      'historyApiWhitelist',
      'customrules_import_exclusions',
      'linkumori_disabled_rule_ids',
      'linkumori_rule_id_pins'
    ]);
    if (jsonKeys.has(key) && typeof value === 'string') {
      try {
        return JSON.parse(value);
      } catch (_) {
        throw new Error(`${key} ${t('import_invalid_file')}`);
      }
    }
    return value;
  }
  async function restoreSettingsBackup(file) {
    let source;
    try {
      source = await file.text();
    } catch (_) {
      await showImportInfo(t('import_invalid_file'));
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(source);
    } catch (_) {
      await showImportInfo(t('import_invalid_file'));
      return;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      await showImportInfo(t('import_invalid_file'));
      return;
    }
    if (looksLikeTestSuite(parsed)) {
      $('settings-import-prompt-title').textContent = t('settings_import_regression_detected');
      $('settings-import-prompt-message').textContent = t('settings_import_regression_run_confirm');
      $('settings-import-prompt-cancel').textContent = t('button_cancel');
      $('settings-import-prompt-confirm').textContent = t('security_modal_continue');
      if (
        await chooseModal(
          'settings-import-prompt-modal',
          'settings-import-prompt-confirm-btn',
          'settings-import-prompt-cancel-btn'
        )
      ) {
        await call('queueSelfTest', [parsed]);
        await browser.tabs.create({ url: browser.runtime.getURL('ui/html/regression-tests.html') });
      }
      return;
    }

    const metadata = parsed.exportMetadata && typeof parsed.exportMetadata === 'object' ? parsed.exportMetadata : null;
    if (!metadata) {
      await showImportInfo(t('import_invalid_file'));
      return;
    }
    if (!metadata.ExtensionName || !metadata.extensionVersion || !metadata.exportDate) {
      await showImportInfo(t('import_invalid_file'));
      return;
    }
    if (!String(metadata.ExtensionName).includes('Linkumori')) {
      await showImportInfo(t('import_invalid_file'));
      return;
    }
    if (!(await confirmSettingsAction('import'))) return;

    const current = await call('settingsBackup');
    const knownKeys = new Set(Object.keys(current || {}));
    const skipped = new Set([
      'exportMetadata',
      'rulesHash',
      'rulesLoadState',
      'version',
      'checkedParameterCount',
      'cleanedUrlCount',
      'selfTestFailureCount',
      'rulesMetadata',
      'mergeStats',
      'hashValidationStatus',
      'remoteRulesHealth',
      'remoteRuleCapabilities',
      // Fetched again, so that rules from a file never pass as verified ones.
      'remoteRulescache',
      'popupConsentAccepted',
      'popupConsentPolicyVersionAccepted',
      'popupConsentAdultAccepted',
      'popupConsentPolicySignatureAccepted',
      'LinkumoriRulesData'
    ]);
    const values = new Map();
    for (const [key, value] of Object.entries(parsed)) {
      if (!knownKeys.has(key) || skipped.has(key)) continue;
      values.set(key, parseImportedValue(key, value));
    }
    if (!values.size) {
      await showImportInfo(t('import_nothing'));
      return;
    }

    // The background reads the text "true" as on, so it counts as on here too.
    const turnsOn = key => [true, 'true'].includes(values.get(key)) && saved[key] !== true;
    let urlsChanged = false;
    if (values.has('primaryRuleURL') || values.has('primaryHashURL') || values.has('remoteRuleSets')) {
      const ruleURL = String(values.get('primaryRuleURL') ?? saved.primaryRuleURL ?? '').trim();
      const hashURL = String(values.get('primaryHashURL') ?? saved.primaryHashURL ?? '').trim();
      if (ruleURL || hashURL) {
        try {
          normalizeRemoteSource({ ruleURL, hashURL });
        } catch (error) {
          await showImportInfo(error.message);
          return;
        }
      }
      try {
        const storedPairs = values.has('remoteRuleSets') ? values.get('remoteRuleSets') : saved.remoteRuleSets || [];
        const pairs = Array.isArray(storedPairs)
          ? storedPairs.map((entry, index) => normalizeRemoteSource(entry, index))
          : [];
        values.set('remoteRuleSets', dedupeRemoteSources(pairs, ruleURL && hashURL ? { ruleURL, hashURL } : null));
      } catch (error) {
        await showImportInfo(error.message);
        return;
      }
      urlsChanged =
        ruleURL !== (saved.primaryRuleURL || '') ||
        hashURL !== (saved.primaryHashURL || '') ||
        JSON.stringify(values.get('remoteRuleSets')) !== JSON.stringify(saved.remoteRuleSets || []);
    }
    if (turnsOn('disableGatekeeper')) {
      if (!(await askGatekeeperOff())) return;
    } else if ((urlsChanged || turnsOn('remoteRulesEnabled')) && !(await askProtectedRemoteChange())) return;

    await call('applySettings', [Object.fromEntries(values)]);
    await showApplied(true);
    await showImportInfo(t('import_done'));
  }
  async function resetSettings() {
    if (!(await confirmSettingsAction('reset'))) return;
    await call('applySettings', [defaults]);
    await browser.storage.local.set({ 'linkumori-theme': globalThis.LinkumoriAppearance.FIRST_THEME });
    await showApplied(true);
    status(t('status_reset_successful'));
  }
  function setupRemoteUrlTransfer() {
    $('export-remote-urls-btn')?.addEventListener('click', async () => {
      try {
        if (!(await askProtectedRemoteChange())) return;
        const primary =
          $('primary-rule-url').value.trim() || $('primary-hash-url').value.trim()
            ? normalizeRemoteSource({
                ruleURL: $('primary-rule-url').value.trim(),
                hashURL: $('primary-hash-url').value.trim()
              })
            : null;
        const additional = dedupeRemoteSources(parseRemoteRuleSets($('remote-rule-sets').value), primary);
        const hasSources = !!primary || additional.length > 0;
        const payload = hasSources
          ? { format: 'linkumori-remote-rules-v1', exportedAt: new Date().toISOString(), primary, additional }
          : {
              format: 'linkumori-remote-rules-v1',
              exportedAt: new Date().toISOString(),
              template: true,
              notes: t('remote_urls_template_notes').split('\n'),
              primary: {
                ruleURL: 'REPLACE_WITH_PRIMARY_RULE_URL',
                hashURL: 'REPLACE_WITH_PRIMARY_HASH_URL'
              },
              additional: [1, 2, 3].map(index => ({
                ruleURL: `REPLACE_WITH_ADDITIONAL_RULE_URL_${index}`,
                hashURL: `REPLACE_WITH_ADDITIONAL_HASH_URL_${index}`
              }))
            };
        download('linkumori-remote-rule-sources.json', payload);
        status(t(hasSources ? 'export_done' : 'remote_urls_template_export_success'), 'success');
      } catch (error) {
        status(error.message, 'error');
      }
    });
    $('import-remote-urls-btn')?.addEventListener('click', () => $('import-remote-urls').click());
    $('import-remote-urls')?.addEventListener('change', async event => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        if (!(await askProtectedRemoteChange())) return;
        const parsed = JSON.parse(await file.text());
        let primary = null,
          additional = [];
        if (Array.isArray(parsed)) {
          const pairs = parsed.map((entry, index) => normalizeRemoteSource(entry, index));
          primary = pairs.shift() || null;
          additional = pairs;
        } else if (
          parsed &&
          typeof parsed === 'object' &&
          (parsed.primary || parsed.additional || parsed.remoteRuleSets || (parsed.ruleURL && parsed.hashURL))
        ) {
          if (parsed.primary) primary = normalizeRemoteSource(parsed.primary);
          else if (parsed.ruleURL && parsed.hashURL) primary = normalizeRemoteSource(parsed);
          if (Array.isArray(parsed.additional))
            additional = parsed.additional.map((entry, index) => normalizeRemoteSource(entry, index));
          else if (Array.isArray(parsed.additionalRemoteRuleSets))
            additional = parsed.additionalRemoteRuleSets.map((entry, index) => normalizeRemoteSource(entry, index));
          else if (Array.isArray(parsed.remoteRuleSets)) {
            const pairs = parsed.remoteRuleSets.map((entry, index) => normalizeRemoteSource(entry, index));
            if (!primary) primary = pairs.shift() || null;
            additional = pairs;
          }
        } else throw new Error(t('import_invalid_file'));
        additional = dedupeRemoteSources(additional, primary);
        if (!primary && !additional.length) throw new Error(t('import_nothing'));
        $('primary-rule-url').value = primary?.ruleURL || '';
        $('primary-hash-url').value = primary?.hashURL || '';
        $('remote-rule-sets').value = JSON.stringify(additional, null, 2);
        const remoteRuleSets = primary ? [primary, ...additional] : additional;
        try {
          await call('applySettings', [
            { primaryRuleURL: primary?.ruleURL || '', primaryHashURL: primary?.hashURL || '', remoteRuleSets }
          ]);
          await showApplied();
          status(t('import_done'));
        } catch (_) {
          status(t('save_failed'), 'error');
        }
      } catch (error) {
        status(error.message, 'error');
      } finally {
        event.target.value = '';
      }
    });
  }
  let documentAsked = '';
  async function showDocument(path) {
    documentAsked = path;
    const response = await fetch(path);
    if (!response.ok) throw new Error('Document is unavailable.');
    const source = await response.text();
    if (path !== documentAsked) return; // another version was chosen meanwhile
    const { setHTML, escapeHtml } = globalThis.LinkumoriPageUtils;
    const node = $('document-review-text');
    setHTML(
      node,
      path.endsWith('.txt')
        ? `<pre class="plain-text-document">${escapeHtml(source)}</pre>`
        : LinkumoriMarkdown.render(source)
    );
    node.scrollTop = 0;
  }
  // Shows the privacy policy or the license and resolves true when the person
  // goes on. The Legal tab uses it too, with its own `intro`, `yes` text and
  // `accept` (see chooseModal); `version` is the policy version to start on
  // and `onVersion` hears of a change.
  async function reviewDocument(kind, { intro = '', yes = '', accept = null, version = '', onVersion = null } = {}) {
    const selector = $('document-review-version');
    const { versions = [], defaultVersion } = (kind === 'privacy' && globalThis.LinkumoriPrivacyPolicyMap) || {};
    const pathOf = key =>
      kind === 'license'
        ? '../../COPYRIGHT.txt'
        : (versions.find(item => item.key === key) || versions.find(item => item.key === defaultVersion))?.path;
    const show = async key => {
      const path = pathOf(key);
      if (!path) throw new Error('Privacy policy version list is unavailable.');
      await showDocument(path);
    };
    try {
      await show(version || defaultVersion);
    } catch (error) {
      status(error.message, 'error');
      return false;
    }
    $('document-review-title').textContent = t(kind === 'license' ? 'license_title' : 'privacy_policy_title');
    $('document-review-intro').textContent = intro;
    $('document-review-intro').hidden = !intro;
    $('document-review-continue').textContent = yes || t('security_modal_continue');
    $('document-review-version-row').hidden = kind !== 'privacy';
    selector.replaceChildren(
      ...versions.map(item => {
        const option = document.createElement('option');
        option.value = item.key;
        option.textContent = item.label || item.key;
        return option;
      })
    );
    selector.value = version || defaultVersion || '';
    selector.onchange = async () => {
      try {
        await show(selector.value);
        await onVersion?.(selector.value);
      } catch (error) {
        status(error.message, 'error');
      }
    };
    return chooseModal('document-review-modal', 'document-review-continue', 'document-review-cancel', accept);
  }
  const reviewLegalDocuments = async () => (await reviewDocument('privacy')) && (await reviewDocument('license'));
  const warnAboutRedirects = () =>
    chooseModal('redirection-warning-modal', 'redirection-warning-continue', 'redirection-warning-cancel');
  // For the Legal tab (linkumori_about.js).
  globalThis.LinkumoriSettingsWindows = Object.freeze({ reviewDocument, warnAboutRedirects });
  function bindEvents() {
    for (const id of switches) {
      switchNode(id)?.addEventListener('click', event => {
        // Not for a checkbox: that would undo its tick.
        if (!(event.currentTarget instanceof HTMLInputElement)) event.preventDefault();
        void updateToggle(id);
      });
      switchNode(id)?.addEventListener('keydown', event => {
        if (event.key === ' ' || event.key === 'Enter') {
          event.preventDefault();
          void updateToggle(id);
        }
      });
    }
    document
      .querySelectorAll('[name="overloadModeStrategy"]')
      .forEach(input => input.addEventListener('change', () => void saveMergeStrategy(input.value)));
    $('default-types-options')?.addEventListener('change', () => void saveDefaultTypes());
    // Read on a click: the shared scripts load after this one.
    const pick = name => () => void saveDefaultTypes(globalThis.LinkumoriRuleValues[name]);
    $('default-types-all')?.addEventListener('click', pick('TYPES_ON_OFFER'));
    $('default-types-pages')?.addEventListener('click', pick('STANDARD_TYPES'));
    $('activity-log-limit')?.addEventListener('change', () => void saveLogLimit());
    for (const key of REMOTE_FIELDS) fieldNode(key)?.addEventListener('change', () => void saveRemoteSources());
    $('reset-settings-btn')?.addEventListener(
      'click',
      () => void resetSettings().catch(error => status(error.message, 'error'))
    );
    $('export-settings-btn')?.addEventListener(
      'click',
      () => void downloadSettingsBackup().catch(error => status(error.message, 'error'))
    );
    $('import-settings-btn')?.addEventListener('click', () => $('import-settings').click());
    $('import-settings')?.addEventListener('change', async event => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        await restoreSettingsBackup(file);
      } catch (error) {
        status(error.message, 'error');
      } finally {
        event.target.value = '';
      }
    });
    $('refresh-remote-rules-btn')?.addEventListener('click', async () => {
      try {
        await call('fetchRemoteRulesNow');
        await loadHealth();
        await showShippedRulesInfo();
        status(t('settings_remote_health_refreshed'));
      } catch (error) {
        status(error.message, 'error');
      }
    });
    $('audit-settings-btn')?.addEventListener('click', event => {
      event.preventDefault();
      location.hash = '#audit';
      window.scrollTo({ top: 0 });
    });
    $('theme-toggle')?.addEventListener('click', async () => {
      await persistTheme(globalThis.LinkumoriAppearance.nextThemeSettings().nextTheme);
    });
    setupThemeCards();
    $('redirection-warning-audit')?.setAttribute('href', browser.runtime.getURL('ui/html/settings.html#audit'));
    for (const id of [
      'settings-import-prompt-modal',
      'security-disclaimer-modal',
      'disable-gatekeeper-risk-modal',
      'redirection-warning-modal',
      'confirmation-modal'
    ]) {
      $(id)?.addEventListener('click', event => {
        if (event.target === $(id)) showModal(id, false);
      });
    }
    setupRemoteUrlTransfer();
    guardRemoteFields();
  }
  function isRemoteFieldLocked(key, input) {
    return !input.disabled && !toggleValue('disableGatekeeper') && !sessionConfirmed && !savedRemoteFieldValues[key];
  }
  let unlockingRemoteField = false;
  async function unlockRemoteField(input, attempted = '') {
    if (unlockingRemoteField) return;
    unlockingRemoteField = true;
    try {
      if (!(await askProtectedRemoteChange())) return;
      input.focus();
      if (attempted) {
        input.value = attempted.length === 1 ? input.value + attempted : attempted;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    } finally {
      unlockingRemoteField = false;
    }
  }
  function guardRemoteFields() {
    for (const key of REMOTE_FIELDS) {
      const input = fieldNode(key);
      if (!input) continue;
      const block = (event, attempted = '') => {
        if (!isRemoteFieldLocked(key, input)) return;
        event.preventDefault();
        void unlockRemoteField(input, attempted);
      };
      input.addEventListener('mousedown', event => block(event));
      input.addEventListener('touchstart', event => block(event), { passive: false });
      input.addEventListener('keydown', event => {
        if (event.ctrlKey || event.metaKey || event.altKey || event.key === 'Tab' || event.key === 'Escape') return;
        block(event, event.key.length === 1 ? event.key : '');
      });
      input.addEventListener('paste', event => block(event, (event.clipboardData?.getData('text') || '').trim()));
    }
  }
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes['linkumori-custom-themes']) {
      globalThis.LinkumoriAppearance.storeCustomThemes(changes['linkumori-custom-themes'].newValue, true);
      renderCustomThemeCards();
    }
    if (changes['linkumori-theme']) applyTheme(changes['linkumori-theme'].newValue);
    if (changes.badgeColor) {
      saved.badgeColor = changes.badgeColor.newValue;
      renderColor(saved.badgeColor);
      picker?.setColor?.(saved.badgeColor, true);
    }
    if (changes.loggingEnabled) saved.loggingEnabled = changes.loggingEnabled.newValue;
    if (changes.remoteRulesEnabled?.newValue === false || changes.disableGatekeeper?.newValue === false)
      sessionConfirmed = false;
    // A switch changed elsewhere, such as in the popup. One changed here and still being saved stays.
    for (const id of switches) {
      if (!changes[id]) continue;
      const pending = toggleValue(id) !== (saved[id] === true);
      saved[id] = changes[id].newValue === true;
      if (!pending) setToggle(id, saved[id]);
    }
    if (switches.some(id => changes[id])) {
      updateRemoteFields();
      showMergeChoice();
    }
  });
  async function initialize() {
    for (const id of switches) setToggle(id, defaults[id] === true);
    bindEvents();
    await load();
  }
  void initialize().catch(error => status(error.message, 'error'));
})();

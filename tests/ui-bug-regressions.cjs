/*
 * Linkumori — focused UI regression checks.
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
 * Run with: node tests/ui-bug-regressions.cjs
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { setTimeout: delay } = require('node:timers/promises');
const ROOT = path.resolve(__dirname, '..');
const read = relative => fs.readFileSync(path.join(ROOT, relative), 'utf8');

function element(value = '') {
  const listeners = new Map();
  return {
    value,
    checked: false,
    disabled: false,
    style: {},
    dataset: {},
    textContent: '',
    listeners,
    addEventListener(type, callback) {
      listeners.set(type, callback);
    },
    append() {},
    appendChild() {},
    focus() {}
  };
}

function contextFor(nodes = {}) {
  const context = vm.createContext({
    console,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    document: {
      getElementById: id => nodes[id] || null,
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener() {},
      createElement: () => element(),
      createTextNode: text => ({ textContent: text })
    },
    LinkumoriAppearance: { initializeThemeToggle() {} },
    browser: { i18n: { getMessage: key => key } }
  });
  vm.runInContext(read('src/pages/linkumori_page_utils.js'), context);
  return context;
}

async function checkProviderEditing() {
  const nodes = {
    'provider-name': element('B'),
    'regex-pattern': element('^https://a\\.example/'),
    'host-hints': element(),
    'domain-patterns': element(),
    'provider-block': element(),
    'redirect-tab': element(),
    'lk-code-editor': element('{"rules": ["utm_source"]'),
    'code-validation': element()
  };
  const alerts = [];
  let saves = 0;
  Object.assign(globalThis, {
    window: globalThis,
    document: {
      documentElement: { setAttribute() {} },
      getElementById: id => nodes[id] || null,
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener() {},
      createElement: () => element(),
      createTextNode: text => ({ textContent: text })
    },
    LinkumoriAppearance: { initializeThemeToggle() {}, THEME_SETTING: 'linkumori-theme' },
    LinkumoriDialogs: { notify: async message => alerts.push(message), ask: async () => true },
    LinkumoriBackground: {
      call: async (operation, key) => {
        if (operation === 'writeSetting' && key === 'custom_rules') saves += 1;
        return null;
      }
    },
    browser: { i18n: { getMessage: key => key } },
    FormData: class {
      get(key) {
        return { 'provider-name': nodes['provider-name'].value, 'pattern-type': 'regexPattern' }[key];
      }
    }
  });
  vm.runInThisContext(read('src/pages/linkumori_page_utils.js'));
  vm.runInThisContext(read('src/shared/linkumori_cln.js'));
  vm.runInThisContext(read('src/shared/linkumori_rule_defaults.js'));
  const load = relative => import(pathToFileURL(path.join(ROOT, 'src/pages/custom-rules', relative)).href);
  const { state } = await load('state.js');
  const { submitProviderDialog } = await load('provider-actions.js');
  const { recheckEditor } = await load('json-fields.js');
  const { entryProblem } = await load('rule-syntax.js');

  const pipeProblem = pattern => entryProblem({ domainPatterns: ['||example.com^'], exceptions: [pattern] }, 'P');
  for (const pattern of ['|https://example.com/', '|http*://*/-/refs/switch*?*ref=.', '|http*://git.*?*ref=*/', '|*/x'])
    assert.equal(pipeProblem(pattern), null, `${pattern} must not be reported as a single "|" typo`);
  assert.match(pipeProblem('|example.com^'), /syntax_single_pipe/, '"|example.com^" is still a typo for "||"');

  nodes['source-dialog'] = { classList: { remove() {} } };
  nodes['source-form'] = { dataset: { editProvider: 'A' }, reset() {} };
  state.customRules = {
    providers: {
      A: { regexPattern: '^https://a\\.example/', rules: ['utm_source'] },
      B: { regexPattern: '^https://b\\.example/', rules: ['utm_medium'] }
    }
  };
  const before = JSON.stringify(state.customRules);
  await submitProviderDialog({ preventDefault() {} });
  assert.equal(JSON.stringify(state.customRules), before, 'A -> existing B must preserve both providers');
  assert.equal(saves, 0, 'A conflicting rename must not persist anything');
  assert.equal(alerts.length, 1);

  nodes['provider-name'].value = 'A';
  nodes['source-form'].dataset.editProvider = 'A';
  await submitProviderDialog({ preventDefault() {} });
  assert.equal(saves, 1, 'Editing without renaming must remain allowed');
  nodes['provider-name'].value = 'C';
  nodes['source-form'].dataset.editProvider = 'A';
  await submitProviderDialog({ preventDefault() {} });
  assert.equal(saves, 2, 'A -> unused C must remain allowed');
  assert.deepEqual(Object.keys(state.customRules.providers).sort().join(','), 'B,C');

  state.hasUnsavedChanges = false;
  recheckEditor();
  assert.equal(state.hasUnsavedChanges, true, 'An invalid first edit must trigger unsaved-change protection');
  assert.equal(nodes['code-validation'].style.display, 'block');
}

async function checkWhitelist() {
  const nodes = {
    'popup-whitelist-input': element(),
    'popup-whitelist-add': element(),
    'popup-whitelist-form': element()
  };
  const context = contextFor(nodes);
  vm.runInContext(read('src/shared/light-punycode.js'), context);
  context.userWhitelist = [];
  context.historyApiWhitelist = [];
  const added = [];
  context.LinkumoriBackground = {
    call: async (operation, value) => {
      if (operation === 'allowSite') {
        added.push(value);
        return true;
      }
      if (operation === 'fetchSetting') return [];
      throw new Error(`Unexpected operation: ${operation}`);
    }
  };
  vm.runInContext(read('src/pages/linkumori_popup_whitelist.js'), context);
  const submit = nodes['popup-whitelist-form'].listeners.get('submit');
  for (const domain of ['x.com', 'a.example.com', '*.x.com']) {
    nodes['popup-whitelist-input'].value = domain;
    await submit({ preventDefault() {} });
  }
  assert.deepEqual(added, ['x.com', 'a.example.com', '*.x.com']);
  for (const domain of ['-x.com', 'x-.com', 'a..com', `${'a'.repeat(64)}.com`]) {
    nodes['popup-whitelist-input'].value = domain;
    await submit({ preventDefault() {} });
  }
  assert.equal(added.length, 3, 'Invalid DNS labels must still be rejected');
}

async function checkBrowserRegressionRunner() {
  const nodes = Object.fromEntries(
    ['status', 'summary', 'results', 'run', 'export', 'page-title', 'sheet-heading'].map(id => [id, element()])
  );
  const context = contextFor(nodes);
  context.window = { location: { search: '?ci=1' } };
  context.setTimeout = (fn, milliseconds) => setTimeout(fn, milliseconds >= 10000 ? 300 : 0);
  const input = 'https://example.com/?utm_source=test';
  const output = 'https://example.com/';
  const testRules = { providers: { regression: { regexPattern: '^https://', rules: ['utm_source'] } } };
  const originalRules = { providers: { original: { regexPattern: '^https://original.example/', rules: [] } } };
  const settings = {
    builtInRulesEnabled: true,
    remoteRulesEnabled: false,
    allowReferralMarketing: false,
    LinkumoriRulesData: originalRules,
    linkumori_disabled_rule_ids: [],
    linkumori_rule_id_pins: [],
    userWhitelist: [],
    historyApiWhitelist: []
  };
  const suite = {
    ...testRules,
    cases: [
      { id: 'clean', dialect: 'provider', input, expectedOutput: output },
      { id: 'blocked', dialect: 'providerWebRequest', input: 'https://blocked.example/', expectedBlocked: true }
    ]
  };
  const updateListeners = new Set();
  let activeTabUrl = 'about:blank';
  let testApplications = 0;
  context.browser.tabs = {
    onUpdated: { addListener: fn => updateListeners.add(fn), removeListener: fn => updateListeners.delete(fn) },
    create: async () => ({ id: 1 }),
    get: async () => ({ id: 1, url: activeTabUrl }),
    update: async (id, { url }) => {
      activeTabUrl = `moz-extension://test/ui/html/site-blocked.html?url=${encodeURIComponent(url)}`;
      for (const fn of updateListeners) fn(id, { url: activeTabUrl, status: 'complete' });
    },
    remove: async () => {}
  };
  context.LinkumoriBackground = {
    call: async (operation, ...args) => {
      switch (operation) {
        case 'queuedSelfTest':
          return suite;
        case 'settingsBackup':
          return { ...settings };
        case 'fetchSetting':
          return settings[args[0]];
        case 'writeSetting':
          settings[args[0]] = args[1];
          return true;
        case 'beginCleaning':
          return true;
        case 'useSelfTestRules':
          settings.LinkumoriRulesData = args[0];
          if (args[0].providers.regression) testApplications += 1;
          return true;
        case 'tryRulesOnUrl':
          return { output: settings.LinkumoriRulesData.providers.regression ? output : input };
        case 'traceRequestForTest':
          return { cancel: true };
        default:
          throw new Error(`Unexpected operation: ${operation}`);
      }
    }
  };
  await vm.runInContext(read('src/pages/linkumori_regression_page.js'), context);
  for (let attempt = 0; nodes.run.disabled && attempt < 100; attempt++) await delay(10);
  assert.equal(nodes.run.disabled, false, 'Initial browser regression run must finish');
  assert.equal(context.window.linkumoriSelfTestReport.failed, 0, 'Current ?url= blocked-page navigation must pass');
  assert.equal(settings.LinkumoriRulesData, originalRules, 'The runner must restore original rules');
  await nodes.run.listeners.get('click')();
  assert.equal(context.window.linkumoriSelfTestReport.failed, 0, 'Run again must use suite rules after restoration');
  assert.equal(testApplications, 2, 'Each run must load its rules once');
  assert.equal(settings.LinkumoriRulesData, originalRules);
}

// Custom themes (theme_bootstrap.js): the derived colours stay readable
// whatever the user picks, bad saved data is dropped, a theme's colours are
// set on <html>, and the background keeps the theme and its list.
function checkCustomThemes() {
  const storage = new Map();
  const style = new Map();
  const root = {
    dataset: {},
    classList: { add() {}, remove() {}, [Symbol.iterator]: function* () {} },
    style: { setProperty: (name, value) => style.set(name, value), removeProperty: name => style.delete(name) },
    attributes: {},
    getAttribute(name) {
      return this.attributes[name] ?? null;
    },
    setAttribute(name, value) {
      this.attributes[name] = value;
    }
  };
  const context = vm.createContext({
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    document: { documentElement: root },
    setTimeout,
    clearTimeout
  });
  vm.runInContext(read('src/pages/theme_bootstrap.js'), context);
  const theme = context.LinkumoriAppearance;
  const ratio = (vars, a, b) => theme.contrast(vars[a], vars[b]);
  for (const colors of [
    { page: '#0f1f1a', surface: '#15302a', text: '#d8efe4', accent: '#f2a65a' },
    { page: '#ffffff', surface: '#fafafa', text: '#dddddd', accent: '#ffff00' },
    { page: '#808080', surface: '#888888', text: '#999999', accent: '#777777' },
    {
      page: '#1a1a1a',
      surface: '#222222',
      text: '#eeeeee',
      accent: '#f5d547',
      line: '#f0f0f0',
      button: '#f5d547',
      blocked: '#330000',
      allowed: '#ccffcc',
      danger: '#ff8a80',
      warning: '#fff3b0'
    }
  ]) {
    const { vars } = theme.derivePalette(colors);
    for (const name of [
      '--lg-text',
      '--lg-text-2',
      '--lg-text-3',
      '--lg-accent',
      '--lg-danger',
      '--lg-allowed',
      '--lg-warning'
    ])
      assert.ok(ratio(vars, name, '--lg-surface') >= 4.5, `${name} must be readable for ${JSON.stringify(colors)}`);
    for (const [fill, on] of [
      ['--lg-solid', '--lg-on-solid'],
      ['--lg-neutral-solid', '--lg-on-solid'],
      ['--lg-danger-solid', '--lg-on-danger'],
      ['--lg-warning-solid', '--lg-on-warning']
    ])
      assert.ok(ratio(vars, fill, on) >= 4.5, `Text on ${fill} must be readable for ${JSON.stringify(colors)}`);
  }
  // A chosen colour is used as it is when it is already readable.
  const chosen = theme.derivePalette({
    page: '#1a1a1a',
    surface: '#222222',
    text: '#eeeeee',
    accent: '#8fb8e0',
    button: '#f5d547',
    line: '#444444'
  }).vars;
  assert.equal(chosen['--lg-solid'], '#f5d547');
  assert.equal(chosen['--lg-on-solid'], '#111111');
  assert.equal(chosen['--lg-line'], '#444444');
  assert.equal(
    theme.derivePalette({ page: '#101010', surface: '#202020', text: '#eeeeee', accent: '#88aaff' }).base,
    'dark'
  );
  assert.equal(
    theme.derivePalette({ page: '#fafafa', surface: '#ffffff', text: '#111111', accent: '#224488' }).base,
    'light'
  );

  // Optional colours are kept when valid and dropped when not, without
  // losing the theme.
  const [optional] = theme.sanitizeCustomThemes([
    {
      id: 'opt',
      name: 'Optional',
      colors: {
        page: '#101010',
        surface: '#202020',
        text: '#eeeeee',
        accent: '#88aaff',
        button: '#AA0000',
        line: 'red'
      }
    }
  ]);
  assert.equal(optional.colors.button, '#aa0000');
  assert.equal(optional.colors.line, undefined);

  const list = theme.sanitizeCustomThemes([
    {
      id: 'ok',
      name: '  Night   sky ',
      colors: { page: '#101010', surface: '#202020', text: '#EEEEEE', accent: '#88aaff' }
    },
    {
      id: 'ok',
      name: 'duplicate',
      colors: { page: '#101010', surface: '#202020', text: '#eeeeee', accent: '#88aaff' }
    },
    { id: 'Bad id!', colors: { page: '#101010', surface: '#202020', text: '#eeeeee', accent: '#88aaff' } },
    { id: 'short', colors: { page: '#fff', surface: '#202020', text: '#eeeeee', accent: '#88aaff' } },
    { id: 'css', colors: { page: 'red;x', surface: '#202020', text: '#eeeeee', accent: '#88aaff' } }
  ]);
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'Night sky');
  assert.equal(list[0].colors.text, '#eeeeee');

  theme.storeCustomThemes(list, true);
  theme.adoptTheme('custom:ok');
  assert.equal(root.attributes['data-theme'], 'dark');
  assert.equal(root.dataset.customTheme, 'ok');
  assert.equal(style.get('--lg-page'), '#101010');
  theme.adoptTheme('light');
  assert.equal(root.attributes['data-theme'], 'light');
  assert.equal(root.dataset.customTheme, undefined);
  assert.equal(style.has('--lg-page'), false, 'A built-in theme must clear the custom colours');
  assert.equal(theme.resolveTheme('custom:missing'), 'dark', 'A deleted theme falls back to the system theme');

  const state = vm.createContext({ globalThis: {} });
  vm.runInContext(read('src/background/linkumori_storage_state.js'), state);
  const { normalize } = state.globalThis.LinkumoriStorageState;
  assert.equal(normalize('linkumori-theme', 'custom:ok'), 'custom:ok');
  assert.equal(normalize('linkumori-theme', 'custom:<x>'), 'system');
  assert.equal(normalize('linkumori-custom-themes', list).length, 1);
  assert.equal(normalize('linkumori-custom-themes', [{ id: 'x', colors: {} }]).length, 0);
  assert.equal(normalize('linkumori-custom-themes', 'nonsense').length, 0);
}

// The popup's quick settings: every switch of the Settings page, with the same safety steps.
async function checkQuickSettings() {
  const make = () => {
    const node = {
      ...element(),
      attributes: {},
      children: [],
      hidden: false,
      classList: { toggle() {}, remove() {} },
      setAttribute: (name, value) => (node.attributes[name] = value),
      removeAttribute: name => delete node.attributes[name],
      append: (...items) => node.children.push(...items),
      click: () => node.listeners.get('click')?.({}),
      focus() {}
    };
    return node;
  };
  const nodes = {};
  const saved = [];
  const opened = [];
  const stored = { overloadModeStrategy: 'patch-and-merge', cnameIgnoreRootDocument: true };
  let onChanged;
  let failure = null;
  const context = vm.createContext({
    scrollTo() {},
    document: {
      getElementById: id => (nodes[id] ||= make()),
      createElement: make,
      querySelector: () => null,
      querySelectorAll: () => []
    },
    LinkumoriPageUtils: {
      translate: key => `${key}\nabout`,
      setHTML() {},
      showLegalDocument: async (node, kind) => void opened.push(kind)
    },
    LinkumoriBackground: {
      call: async (operation, value) => {
        if (operation === 'fetchSettings') return Object.fromEntries(value.map(key => [key, stored[key] ?? false]));
        assert.equal(operation, 'applySettings', 'Rule settings only take effect through applySettings');
        if (failure) throw new Error(failure);
        saved.push(JSON.stringify(value));
      }
    },
    browser: {
      runtime: { getURL: page => page, openOptionsPage() {} },
      tabs: { create: async () => assert.fail('The confirmation must stay in the popup') },
      storage: { onChanged: { addListener: listener => (onChanged = listener) } }
    }
  });
  vm.runInContext(read('src/pages/linkumori_popup_quick_settings.js'), context);
  nodes['quick-settings-panel'].hidden = true;
  nodes.settings.click();
  await delay(0);

  const buttons = Object.fromEntries(
    nodes['quick-settings-list'].children.map(item => {
      const button = item.children[0].children[1];
      return [button.attributes['aria-labelledby'].split('-')[2], { button, item }];
    })
  );
  const settings = read('src/pages/linkumori_settings.js').match(/const switches = \[([^\]]*)\]/)[1];
  assert.deepEqual(
    Object.keys(buttons),
    settings.match(/\w+/g),
    'The popup must list every switch of the Settings page'
  );

  const isOn = key => buttons[key].button.attributes['aria-checked'] === 'true';
  const press = async key => {
    buttons[key].button.click();
    await delay(0);
  };

  await press('cnameReplayFullURL');
  assert.equal(saved.pop(), '{"cnameReplayFullURL":true,"cnameIgnoreRootDocument":false}');
  assert.equal(isOn('cnameIgnoreRootDocument'), false, 'Only one of the two CNAME options can be on');

  // The same steps as on the Settings page: warning, privacy policy, license, typed phrase.
  const proceed = nodes['quick-settings-caution-continue'];
  const title = () => nodes['quick-settings-caution-title'].textContent.split('\n')[0];
  for (const [key, warning, phrase] of [
    ['remoteRulesEnabled', 'security_modal_title', 'security_confirmation_phrase\nabout'],
    ['disableGatekeeper', 'disable_gatekeeper_modal_title', 'disable_gatekeeper_confirmation_phrase\nabout']
  ]) {
    for (const finish of [false, true]) {
      opened.length = 0;
      await press(key);
      const seen = [title()];
      for (let step = 0; step < 3; step++) {
        proceed.click();
        await delay(2);
        seen.push(title());
      }
      assert.deepEqual(seen, [warning, 'privacy_policy_title', 'license_title', 'confirmation_modal_title']);
      assert.deepEqual(opened, ['privacy', 'license']);
      assert.equal(proceed.disabled, true);
      proceed.click();
      await delay(2);
      assert.equal(saved.length, 0, 'Nothing may be saved without the phrase');
      if (finish) nodes['quick-settings-phrase-input'].value = phrase;
      nodes[finish ? 'quick-settings-caution-continue' : 'quick-settings-caution-cancel'].click();
      await delay(2);
      assert.equal(isOn(key), finish);
      if (finish) assert.equal(saved.pop(), `{"${key}":true}`);
      assert.equal(saved.length, 0);
    }
    // Off needs no confirmation, and on again needs a new one.
    await press(key);
    assert.equal(saved.pop(), `{"${key}":false}`);
    await press(key);
    assert.equal(title(), warning);
    nodes['quick-settings-caution-cancel'].click();
    await delay(2);
  }

  await press('redirectionEnabled');
  assert.equal(nodes['quick-settings-caution'].hidden, false);
  nodes['quick-settings-caution-cancel'].click();
  await delay(0);
  assert.equal(isOn('redirectionEnabled') || saved.length > 0, false, 'Cancel must leave redirect bypass off');
  await press('redirectionEnabled');
  nodes['quick-settings-caution-continue'].click();
  await delay(0);
  assert.equal(saved.pop(), '{"redirectionEnabled":true}');

  failure = 'No space';
  await press('pingBlockingEnabled');
  assert.equal(isOn('pingBlockingEnabled'), false, 'A failed save must put the switch back');
  assert.equal(nodes['quick-settings-status'].textContent, 'No space');

  onChanged({ overloadModeEnabled: { newValue: true } }, 'local');
  assert.equal(isOn('overloadModeEnabled'), true, 'A change made elsewhere must show');
}

// Neither a settings file nor a used-up confirmation may get past the gatekeeper.
async function checkGatekeeper() {
  const make = () => {
    const node = {
      ...element(),
      attributes: {},
      files: [],
      style: { setProperty() {}, removeProperty() {} },
      classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
      setAttribute: (name, value) => (node.attributes[name] = value),
      getAttribute: name => node.attributes[name] ?? null,
      removeAttribute: name => delete node.attributes[name],
      listeners: new Map(),
      addEventListener: (type, listener) => node.listeners.set(type, [...(node.listeners.get(type) || []), listener]),
      removeEventListener: (type, listener) =>
        node.listeners.set(
          type,
          (node.listeners.get(type) || []).filter(item => item !== listener)
        ),
      dispatchEvent() {},
      replaceChildren() {},
      querySelector: () => null,
      querySelectorAll: () => [],
      options: []
    };
    return node;
  };
  const fire = (node, type) =>
    [...(node.listeners.get(type) || [])].forEach(run => run({ target: node, preventDefault() {} }));
  const start = async () => {
    const nodes = {};
    const applied = [];
    const get = id => (nodes[id] ||= make());
    const state = vm.createContext({ globalThis: {} });
    vm.runInContext(read('src/background/linkumori_storage_state.js'), state);
    const stored = { ...state.globalThis.LinkumoriStorageState.defaults };
    const context = vm.createContext({
      console,
      URL,
      setTimeout: () => 0,
      clearTimeout() {},
      CSS: { escape: String },
      CustomEvent: class {},
      HTMLInputElement: class {},
      MutationObserver: class {
        observe() {}
      },
      location: {},
      addEventListener() {},
      fetch: async () => ({ ok: true, text: async () => '' }),
      linkumoriBadgeTextColor: () => '',
      document: {
        documentElement: { dataset: {} },
        getElementById: get,
        createElement: make,
        createTextNode: String,
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent() {}
      },
      LinkumoriPageUtils: {
        translate: key => key,
        localizeDigits: String,
        escapeHtml: String,
        setHTML() {},
        uiLanguage: () => 'en'
      },
      LinkumoriAppearance: new Proxy({}, { get: () => () => '' }),
      LinkumoriPrivacyPolicyMap: { versions: [{ key: 'v1', path: 'privacy.md' }], defaultVersion: 'v1' },
      LinkumoriMarkdown: { render: String },
      LinkumoriBackground: {
        call: async (operation, ...args) => {
          if (operation === 'fetchSettings') return Object.fromEntries(args[0].map(key => [key, stored[key]]));
          if (operation === 'settingsBackup') return { ...stored };
          if (operation === 'applySettings') applied.push(args[0]);
          if (operation === 'applySettings') Object.assign(stored, args[0]);
          if (operation === 'writeSetting') stored[args[0]] = args[1];
          return {};
        }
      },
      browser: {
        runtime: { getURL: page => page, getManifest: () => ({}), openOptionsPage() {} },
        storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } }
      }
    });
    context.window = context;
    vm.runInContext(read('src/pages/linkumori_settings.js'), context);
    await delay(10);
    const shown = id => (get(id).listeners.get('click') || []).length;
    const base = new Map(ASKS.map(([id]) => [id, shown(id)]));
    return {
      get,
      applied,
      stored,
      windows: context.LinkumoriSettingsWindows,
      click: async id => (fire(get(id), 'click'), delay(5)),
      // Which of the two warnings is waiting for an answer.
      asked: () => ASKS.filter(([id]) => shown(id) > base.get(id)).map(([, name]) => name),
      load: async values => {
        const file = {
          exportMetadata: { ExtensionName: 'Linkumori', extensionVersion: '1', exportDate: 'today' },
          ...values
        };
        get('import-settings').files = [{ text: async () => JSON.stringify(file) }];
        fire(get('import-settings'), 'change');
        await delay(5);
        fire(get('settings-import-prompt-confirm-btn'), 'click');
        await delay(5);
      }
    };
  };
  const ASKS = [
    ['security-modal-continue-btn', 'remote'],
    ['disable-gatekeeper-risk-continue', 'gatekeeper']
  ];

  for (const [values, warning] of [
    [{ disableGatekeeper: true }, 'gatekeeper'],
    [{ disableGatekeeper: 'true', remoteRulesEnabled: true }, 'gatekeeper'],
    [{ remoteRulesEnabled: true }, 'remote'],
    [{ remoteRulesEnabled: 'true' }, 'remote'],
    [{ remoteRuleSets: [{ ruleURL: 'https://a.example/r', hashURL: 'https://a.example/h' }] }, 'remote']
  ]) {
    const page = await start();
    await page.load(values);
    assert.deepEqual(page.asked(), [warning], `${JSON.stringify(values)} must ask first`);
    assert.equal(page.applied.length, 0, `${JSON.stringify(values)} must not apply before the answer`);
    await page.click(warning === 'remote' ? 'security-modal-cancel-btn' : 'disable-gatekeeper-risk-cancel');
    assert.equal(page.applied.length, 0, `${JSON.stringify(values)} must not apply after Cancel`);
  }

  const plain = await start();
  await plain.load({ pingBlockingEnabled: false, remoteRulescache: { rules: { providers: { x: {} } } } });
  assert.deepEqual(JSON.parse(JSON.stringify(plain.applied)), [{ pingBlockingEnabled: false }]);

  // Confirm turning the gatekeeper off, turn remote rules on and off, turn the gatekeeper on again.
  const page = await start();
  await page.click('disable-gatekeeper-toggle');
  await page.click('disable-gatekeeper-risk-continue');
  await delay(20);
  assert.equal(page.get('document-review-title').textContent, 'privacy_policy_title');
  await page.click('document-review-continue');
  await delay(20);
  assert.equal(page.get('document-review-title').textContent, 'license_title');
  await page.click('document-review-continue');
  page.get('confirmation-input').value = 'disable_gatekeeper_confirmation_phrase';
  await page.click('confirmation-modal-confirm-btn');
  assert.equal(page.stored.disableGatekeeper, true);
  await page.click('remote-rules-enabled-toggle');
  assert.equal(page.stored.remoteRulesEnabled, true, 'A switch must save by itself');
  await page.click('remote-rules-enabled-toggle');
  assert.equal(page.stored.remoteRulesEnabled, false);
  await page.click('disable-gatekeeper-toggle');
  assert.equal(page.stored.disableGatekeeper, false);
  // The Legal tab's policy window stays open until the consent is saved.
  let saved = false;
  let answer = null;
  page.windows.reviewDocument('privacy', { accept: async () => saved }).then(value => (answer = value));
  await delay(10);
  await page.click('document-review-continue');
  assert.equal(answer, null, 'A consent that was not saved must keep the window open');
  assert.equal(page.get('document-review-modal').hidden, false);
  saved = Promise.reject(new Error('storage'));
  await page.click('document-review-continue');
  assert.equal(answer, null, 'A failed save must keep the window open');
  assert.equal(page.get('document-review-continue').disabled, false, 'A failed save must leave the button usable');
  saved = true;
  await page.click('document-review-continue');
  assert.equal(answer, true);
  assert.equal(page.get('document-review-modal').hidden, true);
  page.applied.length = 0;
  await page.click('remote-rules-enabled-toggle');
  assert.deepEqual(page.asked(), ['remote'], 'With the gatekeeper on again, remote rules need their own confirmation');
  assert.equal(page.applied.length, 0);
  await page.click('security-modal-cancel-btn');

  // Without a Save button, each field saves only its own setting, and addresses only when complete.
  const fields = await start();
  assert.equal(read('ui/html/settings.html').includes('save-settings-btn'), false);
  const change = async (id, value) => {
    fields.get(id).value = value;
    fire(fields.get(id), 'change');
    await delay(5);
    return JSON.stringify(fields.applied.splice(0));
  };
  assert.equal(await change('activity-log-limit', '9000'), '[{"activityLogLimit":5000}]');
  assert.equal(await change('activity-log-limit', '5000'), '[]', 'An unchanged value is not saved again');
  assert.equal(await change('primary-rule-url', 'https://a.example/r'), '[]');
  assert.deepEqual(fields.asked(), [], 'Half a pair of addresses must wait for the other half');
  assert.equal(await change('primary-hash-url', 'https://a.example/h'), '[]');
  assert.deepEqual(fields.asked(), ['remote'], 'New addresses must ask before they are saved');
  await fields.click('security-modal-cancel-btn');
  assert.equal(fields.applied.length, 0);
  assert.equal(fields.get('primary-rule-url').value, '', 'Cancel must bring the saved addresses back');
}

// The link typed in the test window must reach the calculator, custom rules or not.
async function checkCalculatorLink() {
  class Node {
    constructor(tag) {
      Object.assign(this, { tag, children: [], attributes: {}, dataset: {}, value: '' });
    }
    append(...children) {
      this.children.push(...children);
      if (this.tag === 'select' && !this.value) this.value = children[0].value;
    }
    replaceChildren(...children) {
      this.children = children;
      if (this.tag === 'select') this.value = '';
    }
    setAttribute(name, value) {
      this.attributes[name] = value;
    }
    addEventListener() {}
    querySelectorAll() {
      return [];
    }
    all() {
      return [this, ...this.children.flatMap(child => (child instanceof Node ? child.all() : []))];
    }
  }
  const context = vm.createContext({
    Node,
    document: { createElement: tag => new Node(tag), createTextNode: () => new Node('#text') },
    LinkumoriPageUtils: { translate: key => key, formatNumber: String },
    LinkumoriRuleFormat: { sourceKeyProblems: () => [] },
    LinkumoriRuleValues: { updateOldFile: data => data, writeOutSource: data => data },
    setTimeout,
    clearTimeout
  });
  vm.runInContext(read('src/pages/linkumori_run_order_calculator.js'), context);
  const { mount, EXAMPLE } = context.LinkumoriRunOrderCalculator;
  const open = async (providers, url) => {
    const box = new Node('div');
    const calculator = mount(box, {
      call: async () => null,
      start: 'mine',
      readMine: async () => ({ providers }),
      url
    });
    await delay(5);
    const find = name => box.all().find(node => node.className === name);
    return { calculator, link: () => find('lk-roc-url').value, rules: () => find('lk-roc-file').value };
  };
  const typed = 'https://typed.example/?utm_source=a';
  const later = 'https://later.example/?utm_source=b';
  const empty = await open({}, typed);
  assert.equal(empty.link(), typed, 'With no custom rules the typed link must stay');
  assert.match(empty.rules(), /shop\.example/, 'With no custom rules the example rules are shown');
  await empty.calculator.reload(null, later);
  assert.equal(empty.link(), later, 'A later opening must bring the new link');
  await empty.calculator.reload(null, '');
  assert.equal(empty.link(), later);
  assert.equal((await open({}, '')).link(), EXAMPLE.url);
  const own = await open({ mine: { rules: ['a'] } }, typed);
  assert.equal(own.link(), typed);
  assert.match(own.rules(), /"mine"/);
}

function checkLinkedText() {
  const { linkedText } = contextFor().LinkumoriPageUtils;
  const link = address => `<a href="${address}" target="_blank" rel="noopener noreferrer">${address}</a>`;
  for (const [text, markup] of [
    ['see <https://example.com/a/>', `see &lt;${link('https://example.com/a/')}&gt;`],
    ['at https://example.com/a. Then', `at ${link('https://example.com/a')}. Then`],
    ['https://example.com/?a=1&b=2', link('https://example.com/?a=1&amp;b=2')],
    ['a < b & "c"', 'a &lt; b &amp; &quot;c&quot;']
  ])
    assert.equal(linkedText(text), markup);
}

// Only the background corrects the saved "accepted" flag. When the Legal tab did it too,
// the two undid each other's change forever and every round opened another tab.
async function checkLegalTabLeavesConsentFlag() {
  const nodes = { legal: element(), 'legal-consent-accept-btn': element(), 'open-settings-btn': element() };
  const context = contextFor(nodes);
  context.document.documentElement = { classList: { add() {}, remove() {} } };
  context.location = { search: '', href: 'moz-extension://test/ui/html/settings.html' };
  context.fetch = () => Promise.reject(new Error('no documents here'));
  for (const file of [
    'src/shared/linkumori_consent_config.js',
    'src/shared/linkumori_consent_state.js',
    'src/shared/linkumori_privacy_policy_map.js'
  ])
    vm.runInContext(read(file), context);
  const writes = [];
  const listeners = [];
  const stored = {
    popupConsentAccepted: false,
    popupConsentPolicyVersionAccepted: context.Linkumoriversion,
    popupConsentAdultAccepted: true
  };
  context.browser.storage = {
    local: {
      get: async keys => Object.fromEntries([keys].flat().map(key => [key, stored[key]])),
      set: async items => void writes.push(...Object.keys(items))
    },
    onChanged: { addListener: listener => listeners.push(listener) }
  };
  vm.runInContext(read('src/pages/linkumori_about.js'), context);
  await delay(50);
  assert.equal(nodes['legal-consent-accept-btn'].disabled, true, 'The page must see that the policy is accepted');
  assert.ok(listeners.length > 0);
  for (const listener of listeners) listener({ popupConsentAccepted: { newValue: false } }, 'local');
  await delay(20);
  assert.ok(!writes.includes('popupConsentAccepted'), 'An open Legal tab must not write the flag');
}

(async () => {
  checkCustomThemes();
  checkLinkedText();
  await checkGatekeeper();
  await checkLegalTabLeavesConsentFlag();
  await checkCalculatorLink();
  await checkQuickSettings();
  await checkProviderEditing();
  await checkWhitelist();
  await checkBrowserRegressionRunner();
  console.log('UI bug regression checks passed.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

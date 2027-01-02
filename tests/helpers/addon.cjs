/*
 * Linkumori — tests/helpers/addon.cjs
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
 * Test helper: loads the add-on's background scripts into Node with a fake
 * WebExtension browser API.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..', '..');
const ORIGIN = 'moz-extension://linkumori-test/';
const readJson = (...parts) => JSON.parse(fs.readFileSync(path.join(ROOT, ...parts), 'utf8'));

// A callable placeholder for any API the tests do not model: every property is
// another placeholder and every call resolves to undefined. It is not thenable.
function placeholder(name) {
  const fn = () => Promise.resolve(undefined);
  return new Proxy(fn, {
    get(target, key) {
      if (key === 'then') return undefined;
      if (key === Symbol.toPrimitive) return () => `[stub ${name}]`;
      if (!(key in target)) target[key] = placeholder(`${name}.${String(key)}`);
      return target[key];
    },
    apply: () => Promise.resolve(undefined)
  });
}

function eventTarget() {
  const listeners = new Set();
  return {
    addListener(fn) {
      listeners.add(fn);
    },
    removeListener(fn) {
      listeners.delete(fn);
    },
    hasListener: fn => listeners.has(fn),
    listeners
  };
}

// Values handed to the sandbox are copied with the sandbox's own JSON, so they
// carry its Object and Array prototypes.
let sandboxJson = JSON;
const intoSandbox = value => (value === undefined ? undefined : sandboxJson.parse(JSON.stringify(value)));

function storageArea(initial = {}) {
  const data = { ...initial };
  return {
    data,
    get(keys) {
      if (keys === null || keys === undefined) return Promise.resolve(intoSandbox(data));
      const withDefaults = !Array.isArray(keys) && typeof keys === 'object';
      const names = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
      const found = {};
      for (const name of names) {
        if (name in data) found[name] = intoSandbox(data[name]);
        else if (withDefaults) found[name] = keys[name];
      }
      return Promise.resolve(found);
    },
    set(items) {
      Object.assign(data, intoSandbox(items));
      return Promise.resolve();
    },
    remove(keys) {
      [].concat(keys).forEach(name => delete data[name]);
      return Promise.resolve();
    },
    clear() {
      Object.keys(data).forEach(name => delete data[name]);
      return Promise.resolve();
    },
    onChanged: eventTarget()
  };
}

// The repository path an extension URL (or a relative path) points at, or null for web URLs.
function repoPathOf(url) {
  const text = String(url);
  const strip = value => value.split(/[?#]/)[0];
  if (text.startsWith(ORIGIN)) return strip(text.slice(ORIGIN.length));
  if (/^[a-z][a-z0-9+.-]*:/i.test(text)) return null;
  return strip(text.replace(/^\/+/, ''));
}

function fileResponse(bytes, url) {
  return {
    ok: true,
    status: 200,
    url,
    headers: { get: () => null },
    text: () => Promise.resolve(bytes.toString('utf8')),
    json: () => Promise.resolve(sandboxJson.parse(bytes.toString('utf8'))),
    arrayBuffer: () => Promise.resolve(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  };
}

function fakeBrowser(savedLocal) {
  const messages = readJson('_locales', 'en', 'messages.json');
  const manifest = readJson('manifest.json');
  const message = (key, values) => {
    if (!messages[key]) return '';
    const list = [].concat(values === undefined ? [] : values).map(String);
    return messages[key].message.replace(/\$(\d+)/g, (_, index) => list[Number(index) - 1] ?? '');
  };
  const events = new Map();
  // An API namespace: given members, onXxx events, and placeholders for the rest.
  const api = (name, members = {}) =>
    new Proxy(members, {
      get(target, key) {
        if (key in target) return target[key];
        if (typeof key === 'string' && /^on[A-Z]/.test(key)) {
          const id = `${name}.${key}`;
          if (!events.has(id)) events.set(id, eventTarget());
          return events.get(id);
        }
        target[key] = placeholder(`${name}.${String(key)}`);
        return target[key];
      }
    });
  const plain = ['webRequest', 'webNavigation', 'contextMenus', 'menus', 'commands', 'alarms', 'action'];
  const modelled = {
    runtime: api('runtime', {
      id: 'linkumori-test',
      getURL: file => ORIGIN + String(file).replace(/^\/+/, ''),
      getManifest: () => intoSandbox(manifest),
      getPlatformInfo: () => Promise.resolve({ os: 'linux', arch: 'x86-64' }),
      getBrowserInfo: () => Promise.resolve({ name: 'Firefox', vendor: 'Mozilla', version: '140.0' }),
      sendMessage: () => Promise.resolve(undefined),
      lastError: null
    }),
    i18n: api('i18n', {
      getMessage: message,
      getUILanguage: () => 'en',
      getAcceptLanguages: () => Promise.resolve(['en'])
    }),
    storage: api('storage', {
      local: storageArea(savedLocal),
      session: storageArea(),
      sync: storageArea(),
      managed: storageArea()
    }),
    tabs: api('tabs', {
      query: () => Promise.resolve([]),
      get: () => Promise.reject(new Error('no tabs in the Node harness'))
    }),
    ...Object.fromEntries(plain.map(name => [name, api(name)])),
    browserAction: api('browserAction'),
    permissions: api('permissions', { contains: () => Promise.resolve(false) }),
    downloads: api('downloads'),
    dns: api('dns', { resolve: () => Promise.reject(new Error('no DNS in the Node harness')) }),
    scripting: api('scripting'),
    idle: api('idle')
  };
  const fallback = placeholder('browser');
  return new Proxy(fallback, { get: (target, key) => (key in modelled ? modelled[key] : target[key]) });
}

const CONSOLE_METHODS = [
  'log',
  'info',
  'debug',
  'warn',
  'error',
  'trace',
  'group',
  'groupEnd',
  'groupCollapsed',
  'table',
  'time',
  'timeEnd'
];

function sandboxDocument() {
  const node = () => placeholder('element');
  return {
    readyState: 'complete',
    documentElement: node(),
    head: node(),
    body: node(),
    addEventListener() {},
    removeEventListener() {},
    createElement: node,
    createTextNode: node,
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => []
  };
}

// Loads background.js (an ES module) with a fake browser API and waits until cleaning has started.
// `fetchRemote` answers requests to the network, which otherwise fail. `prepare` can change the fake
// browser before the background starts.
async function loadAddon({ storage = {}, quiet = true, fetchRemote = null, prepare = null } = {}) {
  const manifest = readJson('manifest.json');
  const browser = fakeBrowser(storage);
  prepare?.(browser);
  const mute = () => {};
  const sandbox = {
    browser,
    chrome: browser,
    console: quiet ? Object.fromEntries(CONSOLE_METHODS.map(name => [name, mute])) : console,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    AbortController,
    AbortSignal,
    Blob,
    atob,
    btoa,
    queueMicrotask,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    crypto: globalThis.crypto,
    performance: globalThis.performance,
    navigator: {
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
      language: 'en',
      languages: ['en'],
      onLine: false
    },
    async fetch(url, options) {
      const file = repoPathOf(url);
      if (file === null && fetchRemote) return fetchRemote(url, options);
      if (file === null) throw new TypeError(`network access is disabled in the Node harness: ${url}`);
      return fileResponse(fs.readFileSync(path.join(ROOT, file)), String(url));
    }
  };
  sandbox.document = sandboxDocument();
  sandbox.addEventListener = () => {};
  sandbox.removeEventListener = () => {};
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  sandbox.window = undefined;
  vm.createContext(sandbox);
  sandboxJson = vm.runInContext('JSON', sandbox);
  sandbox.structuredClone = intoSandbox;

  if (typeof vm.SourceTextModule !== 'function') {
    throw new Error('Run the regression suite with --experimental-vm-modules to load the ES module background');
  }
  const loaded = new Map();
  const moduleAt = file => {
    const full = path.resolve(file);
    if (!loaded.has(full)) {
      loaded.set(
        full,
        new vm.SourceTextModule(fs.readFileSync(full, 'utf8'), {
          context: sandbox,
          identifier: full,
          initializeImportMeta(meta) {
            meta.url = pathToFileURL(full).href;
          }
        })
      );
    }
    return loaded.get(full);
  };
  const entry = moduleAt(path.join(ROOT, manifest.background.scripts[0]));
  await entry.link((specifier, from) => moduleAt(path.resolve(path.dirname(from.identifier), specifier)));
  await entry.evaluate();
  await waitFor(
    () => vm.runInContext("typeof cleaningIsOn === 'function' && cleaningIsOn()", sandbox),
    'the cleaning core to start'
  );
  return sandbox;
}

async function waitFor(check, what, timeoutMs = 15000) {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error(`timed out waiting for ${what}`);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

module.exports = { ROOT, loadAddon, waitFor };

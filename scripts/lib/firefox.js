/*
 * Linkumori — scripts/lib/firefox.js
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
 * Starts a headless Firefox in a throwaway profile and drives it
 * over Marionette, the remote protocol built into Firefox. Used by
 * scripts/screenshots.js and scripts/docs-pdf.js, so neither needs
 * anything besides Node and Firefox.
 *
 * Set FIREFOX to the Firefox program if it is not in the usual place.
 * The profile sends Firefox's web traffic to a closed local port, and
 * is deleted when Firefox closes.
 */
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';

const COMMON_PATHS = {
  darwin: [
    '/Applications/Firefox.app/Contents/MacOS/firefox',
    '/Applications/Firefox Nightly.app/Contents/MacOS/firefox'
  ],
  linux: ['/usr/bin/firefox', '/usr/local/bin/firefox', '/snap/bin/firefox', '/usr/lib/firefox/firefox'],
  win32: ['C:\\Program Files\\Mozilla Firefox\\firefox.exe', 'C:\\Program Files (x86)\\Mozilla Firefox\\firefox.exe']
};

export function findFirefox() {
  const named = process.env.FIREFOX;
  if (named) {
    if (!fs.existsSync(named)) throw new Error(`FIREFOX points to ${named}, which does not exist.`);
    return named;
  }
  const found = (COMMON_PATHS[process.platform] || []).find(file => fs.existsSync(file));
  if (!found) throw new Error('Firefox was not found. Set FIREFOX to the Firefox program and try again.');
  return found;
}

export function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

const BASE_PREFS = {
  'browser.shell.checkDefaultBrowser': false,
  'browser.startup.page': 0,
  'browser.startup.homepage_override.mstone': 'ignore',
  'datareporting.policy.dataSubmissionEnabled': false,
  'toolkit.telemetry.enabled': false,
  'app.update.enabled': false,
  'app.normandy.enabled': false,
  'browser.discovery.enabled': false,
  'extensions.getAddons.cache.enabled': false,
  'network.captive-portal-service.enabled': false,
  'network.connectivity-service.enabled': false,
  'ui.prefersReducedMotion': 1,
  // Firefox's own web traffic goes to a closed local port, so nothing reaches the internet.
  // scripts/screenshots.js points HTTPS at its stand-in websites instead.
  'network.proxy.type': 1,
  'network.proxy.http': '127.0.0.1',
  'network.proxy.http_port': 9,
  'network.proxy.ssl': '127.0.0.1',
  'network.proxy.ssl_port': 9,
  'network.proxy.socks_remote_dns': true,
  'network.proxy.allow_hijacking_localhost': true,
  'network.dns.disablePrefetch': true,
  'network.trr.mode': 5
};

/**
 * Starts Firefox and opens a Marionette session.
 * @param {{ prefs?: object, size?: [number, number] }} options
 *   prefs: extra preferences for the throwaway profile
 *   size: the page area in CSS pixels, for example [1280, 800]
 */
export async function launchFirefox({ prefs = {}, size } = {}) {
  const binary = findFirefox();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'linkumori-firefox-'));
  const port = await freePort();
  const allPrefs = { ...BASE_PREFS, ...prefs, 'marionette.port': port };
  fs.writeFileSync(
    path.join(profile, 'user.js'),
    Object.entries(allPrefs)
      .map(([key, value]) => `user_pref(${JSON.stringify(key)}, ${JSON.stringify(value)});`)
      .join('\n')
  );
  const child = spawn(
    binary,
    ['-marionette', '-headless', '-no-remote', '-remote-allow-system-access', '-profile', profile],
    { stdio: 'ignore', env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' } }
  );
  let exited = false;
  child.on('exit', () => (exited = true));

  let socket = null;
  for (let attempt = 0; attempt < 200 && !socket && !exited; attempt++) {
    socket = await new Promise(resolve => {
      const s = net.connect(port, '127.0.0.1', () => resolve(s));
      s.on('error', () => setTimeout(() => resolve(null), 150));
    });
  }
  if (!socket) {
    child.kill('SIGKILL');
    fs.rmSync(profile, { recursive: true, force: true });
    throw new Error('Firefox did not start its remote protocol in time.');
  }

  // Marionette messages are "length:json"; replies are [1, id, error, result].
  let buffer = Buffer.alloc(0);
  let nextId = 0;
  const pending = new Map();
  socket.on('data', data => {
    buffer = Buffer.concat([buffer, data]);
    for (;;) {
      const colon = buffer.indexOf(58);
      if (colon < 0) return;
      const length = Number(buffer.subarray(0, colon));
      if (buffer.length < colon + 1 + length) return;
      const message = JSON.parse(buffer.subarray(colon + 1, colon + 1 + length));
      buffer = buffer.subarray(colon + 1 + length);
      if (Array.isArray(message)) pending.get(message[1])?.(message);
    }
  });

  const command = (name, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, ([, , error, result]) => {
        pending.delete(id);
        if (error) reject(new Error(`${name}: ${error.error} ${error.message}`));
        else resolve(result);
      });
      const body = Buffer.from(JSON.stringify([0, id, name, params]));
      socket.write(`${body.length}:`);
      socket.write(body);
    });

  let context = 'content';
  const setContext = async value => {
    if (value !== context) await command('Marionette:SetContext', { value });
    context = value;
  };

  /** Runs an async function body in the page (or in the browser with inChrome); `args` holds the arguments. */
  const run = async (body, ...args) => {
    const { value } = await command('WebDriver:ExecuteAsyncScript', {
      script:
        'const done = arguments[arguments.length - 1], args = [...arguments].slice(0, -1);' +
        `(async () => { ${body} })().then(v => done({ v }), e => done({ e: String(e && e.stack ? e.message + '\\n' + e.stack : e) }));`,
      args,
      newSandbox: false
    });
    if (value?.e) throw new Error(value.e);
    return value?.v;
  };
  const inChrome = async (body, ...args) => {
    const before = context;
    await setContext('chrome');
    try {
      return await run(body, ...args);
    } finally {
      await setContext(before);
    }
  };

  const close = async () => {
    try {
      await command('Marionette:Quit', { flags: ['eForceQuit'] });
    } catch {}
    socket.destroy();
    if (!exited) {
      await new Promise(resolve => {
        const force = setTimeout(() => child.kill('SIGKILL'), 5000);
        child.on('exit', () => {
          clearTimeout(force);
          resolve();
        });
        if (exited) resolve();
      });
    }
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  };

  try {
    await command('WebDriver:NewSession', {
      capabilities: {
        alwaysMatch: { acceptInsecureCerts: true, timeouts: { script: 120000, pageLoad: 60000 } }
      }
    });
    await inChrome(`
      const win = Services.wm.getMostRecentWindow('navigator:browser');
      const end = Date.now() + 10000;
      while (!win.gBrowser && Date.now() < end) await new Promise(r => win.setTimeout(r, 50));`);
    if (size) await resizePage(inChrome, size);
  } catch (error) {
    await close();
    throw error;
  }

  return {
    command,
    run,
    inChrome,
    close,
    navigate: url => command('WebDriver:Navigate', { url }),
    screenshot: async () =>
      Buffer.from((await command('WebDriver:TakeScreenshot', { full: false, hash: false })).value, 'base64'),
    resize: next => resizePage(inChrome, next),
    /** Installs an unpacked add-on folder or a .zip for this session only. */
    installAddon: async file => (await command('Addon:Install', { path: path.resolve(file), temporary: true })).value
  };
}

// Resizes the window until the page area is exactly the size asked for.
async function resizePage(inChrome, [width, height]) {
  const got = await inChrome(
    `const win = Services.wm.getMostRecentWindow('navigator:browser');
    for (let i = 0; i < 20; i++) {
      const box = win.gBrowser.selectedBrowser.getBoundingClientRect();
      const dx = args[0] - Math.round(box.width), dy = args[1] - Math.round(box.height);
      if (!dx && !dy) break;
      win.resizeBy(dx, dy);
      await new Promise(r => win.setTimeout(r, 60));
    }
    const box = win.gBrowser.selectedBrowser.getBoundingClientRect();
    return [Math.round(box.width), Math.round(box.height)];`,
    width,
    height
  );
  if (got[0] !== width || got[1] !== height)
    throw new Error(`The page area is ${got.join('x')}, not ${width}x${height}.`);
}

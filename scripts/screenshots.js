#!/usr/bin/env node
/*
 * Linkumori — scripts/screenshots.js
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
 * Takes the interface screenshots in docs/screenshots/ again from the
 * add-on in this folder, with the headline and caption around each one.
 * After a full set it also puts the version into docs/ui-screenshots.md.
 *
 *   npm run screenshots                         every screenshot, 1600x1000 WebP
 *   npm run screenshots -- --only popup,themes  only these
 *   npm run screenshots -- --store              also the six store images, 2400x1500 PNG,
 *                                               in web-ext-artifacts/store-screenshots/
 *   npm run screenshots -- --list               names and captions
 *
 * It needs Node, Firefox and the openssl command. Firefox runs headless
 * in a throwaway profile with the add-on installed for that session.
 * The websites in the pictures (*.example) are served by this script on
 * 127.0.0.1; nothing is sent to the internet on their behalf, and
 * certificate checks are switched off only in that throwaway profile.
 */
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchFirefox, freePort } from './lib/firefox.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADDON_ID = 'linkumori-cln@linkumori.2027';
const VERSION = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')).version;
const PAGE = [1280, 800];
const SCALE = 1.875; // 1280x800 CSS pixels -> 2400x1500 image pixels

// Links visited before the pictures are taken, so logs and counters have something to show.
const LINKS = [
  'https://news.example/world/ocean-survey?utm_source=newsletter&utm_medium=email&utm_campaign=weekly&id=2041',
  'https://shop.example/desks/oak-desk?gclid=Cj0KCQiA&color=oak&ref_page=home&campaign_id=88',
  'https://travel.example/hotels/lisbon?fbclid=IwAR0x9&nights=3&utm_source=social',
  'https://recipes.example/soups/tomato?utm_source=feed&utm_content=card&servings=4',
  'https://music.example/albums/blue-hour?utm_medium=referral&track=5',
  'https://books.example/novels?msclkid=a91f&sort=new',
  'https://garden.example/guides/roses?utm_campaign=spring&utm_term=roses&page=2',
  'https://news.example/science/comet?from_feed=1&utm_source=app&id=2077',
  'https://maps.example/route?utm_source=share&from=harbour&to=museum'
];
const PAGE_REQUESTS = ['/api/items?utm_source=page&limit=20', '/pixel?fbclid=IwAR0x9&v=1'];
const REMOTE_LISTS = {
  rules: {
    cln: '1.0',
    providers: {
      'Example forum': { domainPatterns: ['||forum.example^'], rules: ['visit_id', 'share_token'] },
      'Example video': { domainPatterns: ['||video.example^'], rules: ['player_ref'] }
    }
  },
  extra: {
    cln: '1.0',
    providers: { 'Example radio': { domainPatterns: ['||radio.example^'], rules: ['station_ref'] } }
  }
};

/*
 * Every picture: its file name, headline and caption. Popup pictures show
 * the popup in the Light and Dark themes side by side; the others show one
 * page. `store` names the picture's file among the store images.
 */
export const SHOTS = [
  {
    name: 'popup',
    layout: 'lead',
    title: 'Your links, minus the trackers.',
    text: 'Linkumori cleans tracking parameters out of the links you open.',
    store: '1-popup'
  },
  {
    name: 'popup-whitelist',
    layout: 'popup',
    title: 'Leave a site alone.',
    text: 'Add it to the whitelist from the popup, and its links stay as they are.'
  },
  {
    name: 'popup-troubleshooter',
    layout: 'popup',
    title: 'Find the rule that breaks a page.',
    text: 'Record a tab, then let Linkumori help you track down the rule.'
  },
  {
    name: 'popup-legal',
    layout: 'popup',
    title: 'Every licence, one click away.',
    text: 'The Legal tab links to the licences, notices and project pages.'
  },
  {
    name: 'activity-log',
    title: 'See exactly what was removed',
    text: 'Turn on the log to see the trackers taken out of each link. It stays on your device.',
    store: '2-activity-log'
  },
  {
    name: 'link-cleaner',
    title: 'Clean many links at once',
    text: 'Paste your links, one per line, and copy them back without the trackers.',
    store: '3-link-cleaner'
  },
  {
    name: 'features',
    title: 'Choose your protections',
    text: 'Turn each one on or off. Stronger options stay off until you want them.',
    store: '4-features'
  },
  {
    name: 'custom-rules-editor',
    title: 'Write your own rules',
    text: 'Add rules for any site in the built-in editor, which checks them as you type.',
    store: '5-custom-rules'
  },
  {
    name: 'themes',
    title: 'Make it look your way',
    text: 'Light, dark, or follow your system. You can also create themes with your own colours.',
    store: '6-themes'
  },
  {
    name: 'activity-dashboard',
    title: 'Your cleaning at a glance',
    text: 'Totals, activity over time, and the rules and domains that come up most.'
  },
  {
    name: 'activity-log-entry',
    title: 'Look inside one link',
    text: 'Compare it before and after, see the rule that matched, and switch that rule off.'
  },
  {
    name: 'custom-rules',
    title: 'Keep your own rules together',
    text: 'Search, edit, copy or delete the rule providers you add.'
  },
  {
    name: 'custom-rules-linter',
    title: 'Catch mistakes early',
    text: 'The linter points out errors and warnings while you edit a rule.'
  },
  {
    name: 'custom-rules-run-order',
    title: 'See the order rules run in',
    text: 'Move steps around and try them on a link, one step at a time.'
  },
  {
    name: 'rule-test-lab',
    title: 'Try a link before you trust a rule',
    text: '“Test a link” shows the cleaned link and which rule matched it.'
  },
  {
    name: 'provider-import',
    title: 'Start from a built-in rule',
    text: 'Pick providers to copy into your custom rules, or to switch off.'
  },
  {
    name: 'whitelist',
    title: 'Choose the sites to skip',
    text: 'Links on whitelisted domains and IP addresses are not cleaned.'
  },
  {
    name: 'rule-activation',
    title: 'Switch off a single rule',
    text: 'Search every active rule and turn off only the one you don’t want.'
  },
  {
    name: 'remote-rules',
    title: 'Use your own rule source',
    text: 'Remote rules are off by default. Each download is checked against its SHA-256 hash.'
  },
  {
    name: 'rules-information',
    title: 'Know which rules are running',
    text: 'See the rule version, how many are loaded and where they came from.'
  },
  {
    name: 'rules-audit',
    title: 'Nothing hidden in the rules',
    text: 'Read the bundled, custom, remote and final merged rules as plain JSON.'
  },
  {
    name: 'theme-editor',
    title: 'Create your own theme',
    text: 'Pick your colours and watch the preview change as you go.'
  },
  {
    name: 'accessibility-tools',
    title: 'Easier to read and use',
    text: 'Change contrast, colours, text size, fonts and spacing on Linkumori’s pages.'
  },
  {
    name: 'settings-backup',
    title: 'Take your settings with you',
    text: 'Export them to a file, import them again, or reset everything.'
  },
  {
    name: 'privacy-and-legal',
    title: 'Read the terms any time',
    text: 'The privacy policy, licences and your consent are all on one page.'
  },
  {
    name: 'blocked-page',
    title: 'Know when a page is blocked',
    text: 'Linkumori explains why it stopped the page and lets you open it anyway.'
  },
  {
    name: 'report-issue',
    title: 'Report a problem in a minute',
    text: 'Review what will be shared before anything goes to GitHub.'
  },
  {
    name: 'rules-guide',
    title: 'Learn to write rules',
    text: 'A searchable guide to the rules format, from basics to advanced options.'
  },
  {
    name: 'regression-tests',
    title: 'Test a whole set of links',
    text: 'Run an imported suite and see which links pass or fail.'
  }
];

// ---------------------------------------------------------------- the stand-in websites

function makeCertificate(dir) {
  const key = path.join(dir, 'key.pem');
  const cert = path.join(dir, 'cert.pem');
  try {
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '2',
        '-subj',
        '/CN=sites.example',
        '-keyout',
        key,
        '-out',
        cert
      ],
      { stdio: 'ignore' }
    );
  } catch {
    throw new Error('The openssl command is needed to serve the made-up websites over HTTPS.');
  }
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
}

async function startSites(dir) {
  const sites = https.createServer(makeCertificate(dir), (request, response) => {
    const host = String(request.headers.host || '');
    if (host.startsWith('rules.example')) {
      const list = JSON.stringify(request.url.startsWith('/extra') ? REMOTE_LISTS.extra : REMOTE_LISTS.rules);
      response.writeHead(200, { 'content-type': 'text/plain' });
      return response.end(
        request.url.endsWith('.sha256') ? createHash('sha256').update(list).digest('hex') + '\n' : list
      );
    }
    if (request.url.startsWith('/api') || request.url.startsWith('/pixel')) {
      response.writeHead(200, { 'content-type': 'application/json' });
      return response.end('{}');
    }
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end('<!doctype html><title>Sample page</title><link rel="icon" href="data:,"><p>Sample page</p>');
  });
  await new Promise(resolve => sites.listen(0, '127.0.0.1', resolve));
  // Firefox reaches every https://*.example address through this proxy, which sends it to the server above.
  const proxy = http.createServer((request, response) => response.writeHead(404).end());
  proxy.on('connect', (request, client) => {
    if (!/^[a-z0-9.-]+\.example:443$/i.test(request.url)) return client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    const upstream = net.connect(sites.address().port, '127.0.0.1', () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      upstream.pipe(client);
      client.pipe(upstream);
    });
    upstream.on('error', () => client.destroy());
    client.on('error', () => upstream.destroy());
  });
  const proxyPort = await freePort();
  await new Promise(resolve => proxy.listen(proxyPort, '127.0.0.1', resolve));
  return {
    proxyPort,
    close() {
      for (const server of [sites, proxy]) {
        server.closeAllConnections?.();
        server.close();
      }
    }
  };
}

// ---------------------------------------------------------------- captions

const escapeHtml = text =>
  String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function captionPage(shot, files) {
  const font = pathToFileURL(path.join(root, 'third-party/fonts/MFB-Oldstyle/MFBOldstyle-Regular.woff2')).href;
  const logo = pathToFileURL(path.join(root, 'ui/img/linkumori_logo_dark.svg')).href;
  const image = file => pathToFileURL(file).href;
  const base = `@font-face{font-family:MFB;src:url(${font})}*{box-sizing:border-box;margin:0}
body{width:1280px;height:800px;overflow:hidden;background:#1f4e79;color:#fff;font-family:MFB,serif}`;
  if (shot.layout === 'lead' || shot.layout === 'popup') {
    return `<!doctype html><meta charset="utf-8"><style>${base}
body{display:flex;align-items:center;padding:0 56px 0 72px;gap:56px}.t{flex:1}.t img{width:84px;display:block;margin-bottom:30px}
h1{font-weight:400;font-size:${shot.layout === 'lead' ? 52 : 46}px;line-height:1.14}p{font-size:21px;line-height:1.5;margin-top:24px;color:#dce8f3}
.p{width:340px;border-radius:14px;box-shadow:0 18px 44px rgba(0,0,0,.35);display:block}.g{display:flex;gap:28px}</style>
<div class="t"><img src="${logo}" alt=""><h1>${escapeHtml(shot.title)}</h1><p>${escapeHtml(shot.text)}</p></div>
<div class="g"><img class="p" src="${image(files.light)}" alt=""><img class="p" src="${image(files.dark)}" alt=""></div>`;
  }
  return `<!doctype html><meta charset="utf-8"><style>${base}
body{text-align:center}h1{font-weight:400;font-size:44px;line-height:1;padding-top:30px}
p{font-size:20px;line-height:1.3;margin:12px 0 22px;color:#dce8f3}
img{width:1080px;display:block;margin:0 auto;border-radius:14px 14px 0 0;box-shadow:0 18px 44px rgba(0,0,0,.35)}</style>
<h1>${escapeHtml(shot.title)}</h1><p>${escapeHtml(shot.text)}</p><img src="${image(files.page)}" alt="">`;
}

// ---------------------------------------------------------------- taking the pictures

async function main(argv) {
  if (argv.includes('--list')) {
    for (const shot of SHOTS) console.log(`${shot.name.padEnd(24)} ${shot.title}`);
    return;
  }
  const onlyAt = argv.indexOf('--only');
  const only =
    onlyAt >= 0
      ? String(argv[onlyAt + 1] || '')
          .split(',')
          .filter(Boolean)
      : [];
  const unknown = only.filter(name => !SHOTS.some(shot => shot.name === name));
  if (unknown.length) throw new Error(`Unknown screenshot: ${unknown.join(', ')}. See --list.`);
  const wanted = SHOTS.filter(shot => !only.length || only.includes(shot.name));
  const want = name => wanted.some(shot => shot.name === name);
  const store = argv.includes('--store');

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'linkumori-shots-'));
  const raw = path.join(work, 'raw');
  fs.mkdirSync(raw);
  const sites = await startSites(work);
  const firefox = await launchFirefox({
    size: PAGE,
    prefs: {
      'layout.css.devPixelsPerPx': String(SCALE),
      'ui.systemUsesDarkTheme': 0,
      'network.proxy.ssl': '127.0.0.1',
      'network.proxy.ssl_port': sites.proxyPort,
      'dom.security.https_only_mode': false,
      'security.fileuri.strict_origin_policy': false
    }
  });
  const failed = [];
  try {
    const { run, inChrome, navigate } = firefox;
    await inChrome(
      `Cc['@mozilla.org/security/certoverride;1'].getService(Ci.nsICertOverrideService).setDisableAllSecurityChecksAndLetAttackersInterceptMyData(true);`
    );
    await firefox.installAddon(root);
    const host = await inChrome(
      `
      const end = Date.now() + 15000;
      let policy;
      while (!(policy = WebExtensionPolicy.getByID(args[0])) && Date.now() < end) await new Promise(r => setTimeout(r, 50));
      return policy.mozExtensionHostname;`,
      ADDON_ID
    );
    const ui = file => `moz-extension://${host}/ui/html/${file}`;
    const helpers = `const $ = id => document.getElementById(id);
      const bg = (name, ...rest) => LinkumoriBackground.call(name, ...rest);
      const until = async (test, what) => {
        const start = Date.now();
        for (;;) {
          let value;
          try { value = await test(); } catch {}
          if (value) return value;
          if (Date.now() - start > 20000) throw new Error('timed out waiting for ' + what);
          await new Promise(r => setTimeout(r, 25));
        }
      };`;
    const page = (body, ...args) => run(helpers + body, ...args);
    const settle = () =>
      run(`await document.fonts.ready;
        let last = '', same = 0;
        const end = Date.now() + 8000;
        while (same < 4 && Date.now() < end) {
          const now = document.body.innerText;
          same = now === last && now.length > 20 ? same + 1 : 0;
          last = now;
          await new Promise(r => setTimeout(r, 80));
        }`);
    const save = (name, data) => fs.writeFileSync(path.join(raw, `${name}.png`), data);
    const shoot = async name => {
      // Scrollbars come and go with timing, so leave them out of every picture.
      await run(`document.activeElement?.blur();
        const style = document.createElement('style');
        style.textContent = '* { scrollbar-width: none !important; }';
        document.head.append(style);`);
      await settle();
      save(name, await firefox.screenshot());
    };
    const setTheme = async theme => {
      await navigate(ui('settings.html#general'));
      await page(
        `await browser.storage.local.set({ 'linkumori-theme': args[0] }); localStorage.setItem('linkumori-theme', args[0]);`,
        theme
      );
    };
    const open = async file => {
      await navigate('about:blank');
      await navigate(ui(file));
      await settle();
    };
    const click = selector =>
      page(
        `(await until(() => { const x = document.querySelector(args[0]); return x && x.offsetParent && x; }, args[0])).click();`,
        selector
      );
    const press = label =>
      page(
        `(await until(() => [...document.querySelectorAll('button,[role=tab]')].find(x => x.textContent.trim().startsWith(args[0]) && x.offsetParent), args[0])).click();`,
        label
      );
    const scrollTo = (selector, gap = 90) =>
      page(
        `const x = await until(() => document.querySelector(args[0]), args[0]); scrollTo(0, 0); scrollTo(0, x.getBoundingClientRect().top - args[1]);`,
        selector,
        gap
      );
    const editSecondProvider = () =>
      page(
        `(await until(() => [...document.querySelectorAll('button')].filter(x => x.textContent.trim() === 'Edit' && x.offsetParent)[1], 'the Edit button')).click();`
      );
    const visitLink = async link => {
      await navigate(link);
      await run('await Promise.all(args[0].map(p => fetch(p).catch(() => {})));', PAGE_REQUESTS);
    };

    // Opens the real popup from the toolbar over the current page, optionally does
    // something inside it, and returns a picture of it.
    const popup = async (theme, action = '', keepPage = false) => {
      if (!keepPage) {
        await setTheme(theme);
        await navigate(LINKS[1]);
      }
      const result = await inChrome(
        `const win = Services.wm.getMostRecentWindow('navigator:browser');
        const { ExtensionParent } = ChromeUtils.importESModule('resource://gre/modules/ExtensionParent.sys.mjs');
        const extension = WebExtensionPolicy.getByID(args[1]).extension;
        await ExtensionParent.apiManager.global.browserActionFor(extension).triggerAction(win);
        const start = Date.now();
        let view;
        while (Date.now() - start < 10000) {
          view = win.document.querySelector('browser.webextension-popup-browser');
          if (view && view.getBoundingClientRect().height > 200) break;
          await new Promise(r => win.setTimeout(r, 50));
        }
        if (!view) return { error: 'the popup did not open' };
        const steady = async rounds => {
          let last = 0, same = 0;
          while (same < rounds && Date.now() - start < 20000) {
            const height = view.getBoundingClientRect().height;
            same = height === last ? same + 1 : 0;
            last = height;
            await new Promise(r => win.setTimeout(r, 80));
          }
        };
        await steady(10);
        // Runs in the popup itself: does the action, then waits for its text and size to stop changing.
        const script = "(async () => { const d = content.document; " +
          "const wait = test => new Promise(done => { const end = Date.now() + 8000; (function check() { const v = test(); v || Date.now() > end ? done(v) : content.setTimeout(check, 50); })(); }); " +
          "let out = ''; try { const ready = await wait(() => { const b = d.getElementById('singledynamicwhitelistunwhitelistbutton'); return b && !b.disabled; }); " + args[0] + " } catch (e) { out = 'ERROR ' + e; } " +
          "let last = '', same = 0; const end = Date.now() + 6000; " +
          "while (same < 6 && Date.now() < end) { const now = d.body.innerText + d.documentElement.scrollHeight; same = now === last ? same + 1 : 0; last = now; await new Promise(r => content.setTimeout(r, 80)); } " +
          "d.documentElement.style.scrollbarWidth = 'none'; d.activeElement && d.activeElement.blur(); sendAsyncMessage('linkumori:shot', out); })()";
        const note = await new Promise(done => {
          view.messageManager.addMessageListener('linkumori:shot', message => done(message.data));
          view.messageManager.loadFrameScript('data:,' + encodeURIComponent(script), false);
        });
        if (note) return { error: note };
        await steady(6);
        const bitmap = await view.browsingContext.currentWindowGlobal.drawSnapshot(null, 2.8, 'white');
        const canvas = win.document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext('2d').drawImage(bitmap, 0, 0);
        view.closest('panel')?.hidePopup();
        return { data: canvas.toDataURL('image/png').split(',')[1] };`,
        action,
        ADDON_ID
      );
      if (result.error) throw new Error(result.error);
      return Buffer.from(result.data, 'base64');
    };

    // Starting state: consent given, a few custom rules, logging on, links visited.
    await inChrome(`
      const win = Services.wm.getMostRecentWindow('navigator:browser');
      const end = Date.now() + 10000;
      let first;
      while (!(first = win.gBrowser.tabs.find(t => t.linkedBrowser.currentURI.spec.includes('first_install'))) && Date.now() < end)
        await new Promise(r => win.setTimeout(r, 50));
      if (first && win.gBrowser.tabs.length > 1) win.gBrowser.removeTab(first);`);
    await firefox.resize(PAGE);
    await navigate(ui('settings.html#general'));
    await page(`
      await browser.storage.local.set({ popupConsentAccepted: true, popupConsentAdultAccepted: true, popupConsentPolicyVersionAccepted: Number(Linkumoriversion) });
      await until(async () => (await bg('mergeSummary'))?.providerCount > 10, 'the built-in rules');
      await bg('applySettings', {
        loggingEnabled: true,
        custom_rules: { providers: {
          'Example shop': { domainPatterns: ['||shop.example^'], rules: ['ref_page', 'campaign_id'] },
          'Example news': { domainPatterns: ['||news.example^'], rules: ['from_feed'] }
        } },
        userWhitelist: ['intranet.example']
      });`);
    for (const link of LINKS) await visitLink(link);

    const popupPair = {};
    const scenes = {
      popup: async () => {
        popupPair.popup = { light: await popup('light'), dark: await popup('dark') };
      },
      'popup-whitelist': async () => {
        const act = "d.getElementById('nav-main').click(); d.getElementById('allow-page').click();";
        popupPair['popup-whitelist'] = { light: await popup('light', act), dark: await popup('dark', act) };
      },
      'popup-legal': async () => {
        const act = "d.getElementById('nav-license').click(); d.getElementById('license-subtab-licenses').click();";
        popupPair['popup-legal'] = { light: await popup('light', act), dark: await popup('dark', act) };
      },
      'popup-troubleshooter': async () => {
        const pair = {};
        for (const theme of ['light', 'dark']) {
          // Start recording, load a page that sends tracked requests, then show what was found.
          await popup(
            theme,
            "d.getElementById('open-troubleshooter').click(); const on = () => !d.getElementById('troubleshooter-stop').hidden; " +
              "await wait(() => on() || !d.getElementById('troubleshooter-scan').disabled); if (!on()) d.getElementById('troubleshooter-scan').click(); " +
              "await wait(() => !d.getElementById('troubleshooter-stop').hidden);"
          );
          await visitLink(LINKS[1]);
          pair[theme] = await popup(
            theme,
            "d.getElementById('open-troubleshooter').click(); await wait(() => d.querySelector('#troubleshooter-results').children.length > 0);",
            true
          );
        }
        popupPair['popup-troubleshooter'] = pair;
      },
      themes: async () => {
        await setTheme('dark');
        await open('settings.html');
        await click('#settings-tab-1');
        await run('scrollTo(0, 0)');
      },
      features: async () => {
        await setTheme('dark');
        await open('settings.html');
        await click('#settings-tab-2');
        await run('scrollTo(0, 0)');
      },
      'link-cleaner': async () => {
        await setTheme('light');
        await open('settings.html');
        await click('#settings-tab-4');
        await page(
          `$('input-urls').value = args[0];
          $('input-urls').dispatchEvent(new Event('input', { bubbles: true }));
          $('clean-urls-button').click();
          await until(() => $('output-urls').value.split('\\n').length >= 4, 'the cleaned links');
          scrollTo(0, 0);`,
          LINKS.slice(0, 4).join('\n')
        );
      },
      'custom-rules-editor': async () => {
        await setTheme('light');
        await open('settings.html#custom-rules');
        await editSecondProvider();
        await press('Advanced JSON Editor');
        await run('scrollTo(0, 0)');
      },
      'activity-log': async () => {
        await setTheme('light');
        await open('activity-log.html');
        await click('#menu-logger');
        await settle();
        await run('for (const x of document.querySelectorAll("*")) if (x.scrollTop) x.scrollTop = 0; scrollTo(0, 0);');
      },
      'activity-dashboard': async () => {
        await setTheme('light');
        await open('activity-log.html');
        await click('#menu-dashboard');
        await settle();
      },
      'activity-log-entry': async () => {
        await setTheme('light');
        await open('activity-log.html');
        await click('#menu-logger');
        await settle();
        await page(
          `(await until(() => [...document.querySelectorAll('#records-view tbody tr, #records-view [role=row]')].find(x => x.textContent.includes('/desks/oak-desk')), 'the log row')).click();`
        );
      },
      'custom-rules': async () => {
        await setTheme('light');
        await open('settings.html#custom-rules');
      },
      'custom-rules-linter': async () => {
        await setTheme('light');
        await open('settings.html#custom-rules');
        await editSecondProvider();
        await press('Advanced JSON Editor');
        await page(`const editor = await until(() => [...document.querySelectorAll('textarea')].find(x => x.offsetParent && x.value.includes('domainPatterns')), 'the JSON editor');
          editor.value = JSON.stringify({ domainPatterns: ['||shop.example^'], rules: ['ref_page', 'campaign_(id', 'ref_page'], exeptions: [] }, null, 2);
          editor.dispatchEvent(new Event('input', { bubbles: true }));`);
        await press('Linter');
      },
      'custom-rules-run-order': async () => {
        await setTheme('light');
        await open('settings.html#custom-rules');
        await editSecondProvider();
        await press('Run order');
        await page(
          `const input = await until(() => [...document.querySelectorAll('input')].find(x => x.offsetParent && x.placeholder.startsWith('https://example.com')), 'the link field');
          input.value = args[0];
          input.dispatchEvent(new Event('input', { bubbles: true }));
          [...document.querySelectorAll('button')].find(x => x.offsetParent && x.textContent.trim() === 'Run').click();`,
          'https://shop.example/desks?ref_page=home&campaign_id=88&color=oak'
        );
        await settle();
        await page(
          `[...document.querySelectorAll('input')].find(x => x.offsetParent && x.placeholder.startsWith('https://example.com'))?.setSelectionRange?.(0, 0);`
        );
      },
      'rule-test-lab': async () => {
        await setTheme('light');
        await open('settings.html#custom-rules');
        await click('#cr-section-tab-tools');
        await click('#open-rule-test-lab-btn');
        await page(
          `$('test-lab-box').value = args[0]; $('rule-test-run-btn').click(); await until(() => $('test-lab-output').textContent.length > 20, 'the result'); $('test-lab-box').setSelectionRange(0, 0); $('test-lab-box').scrollLeft = 0;`,
          LINKS[1]
        );
      },
      'provider-import': async () => {
        await setTheme('light');
        await open('settings.html#custom-rules');
        await click('#cr-section-tab-tools');
        await click('#import-from-rules-btn');
        await page(`await until(() => $('source-find')?.offsetParent, 'the provider picker');`);
      },
      whitelist: async () => {
        await setTheme('light');
        await open('settings.html#whitelist');
      },
      'rule-activation': async () => {
        await setTheme('light');
        await open('settings.html#rule-activation');
        await click('#open-rule-switch-modal');
        await page(`await until(() => $('disable-rules-modal-content').textContent.length > 200, 'the rule list');`);
      },
      'remote-rules': async () => {
        await setTheme('light');
        await page(`const sources = [
            { ruleURL: 'https://rules.example/rules.json', hashURL: 'https://rules.example/rules.sha256' },
            { ruleURL: 'https://rules.example/extra.json', hashURL: 'https://rules.example/extra.sha256' }
          ];
          await bg('applySettings', { remoteRulesEnabled: true, primaryRuleURL: sources[0].ruleURL, primaryHashURL: sources[0].hashURL, remoteRuleSets: sources });
          await bg('fetchRemoteRulesNow');
          const health = await bg('remoteSourcesStatus');
          if (health?.sources?.length !== 2 || !health.sources.every(x => x.ok)) throw new Error('remote rules did not load: ' + JSON.stringify(health));`);
        await open('settings.html#general');
        await scrollTo('#primary-rule-url', 150);
      },
      'rules-information': async () => {
        await setTheme('light');
        await open('settings.html#rules-information');
      },
      'rules-audit': async () => {
        await setTheme('dark');
        await open('settings.html#audit');
      },
      'theme-editor': async () => {
        await setTheme('light');
        await open('settings.html#general');
        await click('#custom-theme-create-btn');
        await page(`$('custom-theme-name-input').value = 'Evening';`);
      },
      'accessibility-tools': async () => {
        await setTheme('light');
        await open('settings.html#general');
        await click('[data-lk-assist-trigger], #lk-assist-trigger');
      },
      'settings-backup': async () => {
        await setTheme('light');
        await open('settings.html#general');
        await scrollTo('#export-settings-btn', 600);
      },
      'privacy-and-legal': async () => {
        await setTheme('light');
        await open('settings.html#legal');
        await run('scrollTo(0, 0)');
      },
      'blocked-page': async () => {
        await setTheme('light');
        await open('site-blocked.html?url=' + encodeURIComponent('https://tracker.example/collect?id=1'));
      },
      'report-issue': async () => {
        await setTheme('light');
        await open('report-issue.html?url=' + encodeURIComponent('https://shop.example/desks/oak-desk?color=oak'));
        await page(
          `const s = $('issue-type-select'); s.value = 'tracking-not-removed'; s.dispatchEvent(new Event('change', { bubbles: true }));`
        );
      },
      'rules-guide': async () => {
        await setTheme('light');
        await open('rules-guide.html');
      },
      'regression-tests': async () => {
        await setTheme('light');
        const drop = [
          'utm_source',
          'utm_medium',
          'utm_campaign',
          'utm_term',
          'utm_content',
          'gclid',
          'fbclid',
          'msclkid',
          'ref_page',
          'campaign_id',
          'from_feed'
        ];
        const clean = link => {
          const url = new URL(link);
          drop.forEach(name => url.searchParams.delete(name));
          return url.href;
        };
        await page(`await bg('queueSelfTest', args[0]);`, {
          providers: { 'Example sites': { regexPattern: '^https://[a-z]+\\.example/', rules: drop } },
          cases: LINKS.slice(0, 8).map(link => ({
            id: `Cleans a ${new URL(link).hostname} link`,
            dialect: 'provider',
            input: link,
            expectedOutput: clean(link)
          }))
        });
        await open('regression-tests.html');
        await page(`await until(() => !$('run').disabled, 'the test run');`);
      }
    };

    // The remote rules scene changes settings, so it runs last.
    const order = [...wanted].sort((a, b) => (a.name === 'remote-rules') - (b.name === 'remote-rules'));
    for (const shot of order) {
      try {
        await scenes[shot.name]();
        if (!shot.layout) await shoot(shot.name);
        console.log('took', shot.name);
      } catch (error) {
        failed.push(shot.name);
        console.error(`could not take ${shot.name}: ${error.message.split('\n')[0]}`);
      }
    }

    // Put each picture into its caption, then save it.
    const docs = path.join(root, 'docs/screenshots');
    const storeDir = path.join(root, 'web-ext-artifacts/store-screenshots');
    if (store) fs.mkdirSync(storeDir, { recursive: true });
    await firefox.resize(PAGE);
    for (const shot of wanted.filter(s => !failed.includes(s.name))) {
      const files = {};
      if (shot.layout) {
        for (const theme of ['light', 'dark']) {
          files[theme] = path.join(raw, `${shot.name}-${theme}.png`);
          fs.writeFileSync(files[theme], popupPair[shot.name][theme]);
        }
      } else files.page = path.join(raw, `${shot.name}.png`);
      const html = path.join(work, `${shot.name}.html`);
      fs.writeFileSync(html, captionPage(shot, files));
      await navigate(pathToFileURL(html).href);
      await run('await document.fonts.ready; await Promise.all([...document.images].map(i => i.decode()));');
      const full = await firefox.screenshot();
      const fullFile = path.join(work, `${shot.name}-captioned.png`);
      fs.writeFileSync(fullFile, full);
      if (store && shot.store) fs.writeFileSync(path.join(storeDir, `${shot.store}.png`), full);
      const webp = await run(
        `const img = new Image();
        img.src = args[0];
        await img.decode();
        if (img.naturalWidth !== 2400 || img.naturalHeight !== 1500) throw new Error('the captioned picture is ' + img.naturalWidth + 'x' + img.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = 1600;
        canvas.height = 1000;
        const draw = canvas.getContext('2d');
        draw.imageSmoothingQuality = 'high';
        draw.drawImage(img, 0, 0, 1600, 1000);
        return canvas.toDataURL('image/webp', 0.9).split(',')[1];`,
        pathToFileURL(fullFile).href
      );
      fs.writeFileSync(path.join(docs, `${shot.name}.webp`), Buffer.from(webp, 'base64'));
    }
    // After a full set, the screenshots page names the version they show.
    if (!only.length && !failed.length) {
      const pageFile = path.join(root, 'docs/ui-screenshots.md');
      const text = fs.readFileSync(pageFile, 'utf8');
      const updated = text.replace(
        /Screenshots of Linkumori \S+ in Firefox/,
        `Screenshots of Linkumori ${VERSION} in Firefox`
      );
      if (updated !== text) fs.writeFileSync(pageFile, updated);
    }
    const done = wanted.length - failed.length;
    console.log(
      `Saved ${done} of ${wanted.length} screenshots in docs/screenshots/${store ? ', and the store images in web-ext-artifacts/store-screenshots/' : ''}.`
    );
  } finally {
    await firefox.close();
    sites.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
  if (failed.length) {
    console.error(`Not taken: ${failed.join(', ')}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

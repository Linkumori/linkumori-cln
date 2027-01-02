/*
 * Linkumori — background source and watchdog regression checks.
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
 */
'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ROOT, loadAddon, waitFor } = require('./helpers/addon.cjs');

async function main() {
  const consent = {};
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'src/shared/linkumori_consent_config.js'), 'utf8'), consent);
  const addon = await loadAddon({
    storage: {
      popupConsentAccepted: true,
      popupConsentPolicyVersionAccepted: consent.Linkumoriversion,
      popupConsentAdultAccepted: true
    }
  });
  let passed = 0;
  async function check(name, run) {
    await run();
    passed++;
    console.log(`PASS ${name}`);
  }
  const clean = async (url, type = 'main_frame') => (await addon.tidyLink(url, { type, method: 'GET' })).url;
  const set = (key, value) => addon.LinkumoriSettings.set(key, value);

  await check('the website demo cleans links as the add-on does with the built-in rules', async () => {
    const demo = { URL };
    demo.globalThis = demo;
    for (const file of [
      'src/shared/linkumori_removeparam.js',
      'src/shared/linkumori_cln.js',
      'src/shared/linkumori_rule_ids.js',
      'src/background/linkumori_rule_pipeline.js',
      'tools/website/demo.js'
    ])
      vm.runInNewContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), demo, { filename: file });
    const rules = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/linkumori-rules.json'), 'utf8'));
    const compiled = demo.LinkumoriDemo.compile(rules);
    for (const url of [
      'https://news.example.com/story/42?utm_source=newsletter&utm_medium=email&utm_campaign=launch&fbclid=IwAR2xYz&id=42',
      'https://www.amazon.com/dp/B0EXAMPLE?pd_rd_w=abc&pf_rd_p=xyz&qid=1700000000&th=1',
      'https://www.amazon.de/dp/B0EXAMPLE/ref=sxin_0_pb?__mk_de_DE=x&keywords=a&pd_rd_r=1&psc=1',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ&si=AbCdEf123&feature=share&pp=ygU',
      'https://www.google.com/search?q=linkumori&ei=abc&ved=0ah&sxsrf=xyz&oq=linkumori',
      'https://shop.example/item?gclid=1&msclkid=2&mc_eid=3&keep=yes#utm_source=x&part=2',
      'https://www.reddit.com/r/firefox/comments/abc/?share_id=xyz&utm_name=a&context=3',
      'https://twitter.com/user/status/1?s=20&t=abc&ref_src=twsrc'
    ])
      assert.equal(demo.LinkumoriDemo.clean(compiled, url, { blockOn: true }).url, await clean(url), url);
  });
  await check(
    'the run-order calculator starts with the worked example and the engine runs it as the guide says',
    async () => {
      const page = {};
      page.globalThis = page;
      vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'src/pages/linkumori_run_order_calculator.js'), 'utf8'), page);
      const example = page.LinkumoriRunOrderCalculator.EXAMPLE;
      const doc = fs.readFileSync(path.join(ROOT, 'docs/filter-syntax.md'), 'utf8');
      const section = doc.slice(doc.indexOf('### Worked example\n', doc.indexOf('## Processing order')));
      const [, json, table] = /```json\n([\s\S]*?)```[\s\S]*?(\| 1 \|[\s\S]*?)\n\n/.exec(section);
      assert.deepEqual(
        JSON.parse(JSON.stringify(example.file)),
        JSON.parse(json),
        'the calculator example is the worked example'
      );
      const expected = table.split('\n').map(row => /`([^`]+)` `([^`]+)` \|$/.exec(row).slice(1).join(' '));
      const order = addon.providerOrder('shop', example.file.providers.shop);
      assert.deepEqual(
        JSON.parse(
          JSON.stringify(
            order.withReferral.map(
              step => `${step.list}[${step.source.index}] ${step.idGenerated ? step.matchPattern : step.id}`
            )
          )
        ),
        expected,
        'the engine runs the example as the table under Processing order shows'
      );
      assert.equal(
        order.withoutReferral.length,
        expected.length - 2,
        'keeping referral parameters leaves out rows 6 and 7'
      );
      const run = addon.rehearseProviderOrder('shop', example.file.providers.shop, example.url, false);
      assert.equal(run.result, 'https://shop.example/item?token=clean-abc123');
    }
  );
  await check('a later rule replaces an earlier one with the same text, in its place', async () => {
    const run = (provider, referral = true) =>
      Array.from(
        addon.LinkumoriRulePipeline.entries(provider, referral),
        ({ section, index, activationIds }) => `${section}[${index}] ${activationIds.join('+')}`
      );
    const rule = (matchPattern, id, more = {}) => ({ matchPattern, id, ...more });
    const provider = {
      rawRules: [rule('tag', 'raw')],
      rules: [rule('a', 'a1'), rule('b', 'b1'), rule('a', 'a2'), rule('b', 'b2', { active: false }), rule('tag', 't1')],
      referral: [rule('tag', 't2')]
    };
    assert.deepEqual(run(provider), ['rawRules[0] raw', 'rules[2] a1+a2', 'rules[1] b1', 'referral[0] t1+t2']);
    assert.deepEqual(run(provider, false), ['rawRules[0] raw', 'rules[2] a1+a2', 'rules[1] b1', 'rules[4] t1']);
    const order = addon.providerOrder('p', { domainPatterns: ['||p.example^'], ...provider });
    assert.equal(order.withoutReferral.length, 4, 'the rule a referral rule replaces runs when referral rules do not');
  });
  await check('a file that still numbers its rules with "order" runs in the same sequence', async () => {
    const file = {
      cln: '1.0',
      providers: {
        p: {
          domainPatterns: ['||p.example^'],
          rules: [
            'c',
            { matchPattern: 'b', order: 5 },
            { matchPattern: 'a', order: -1 },
            { matchPattern: 'd', order: null }
          ]
        }
      },
      patches: [{ target: 'x::y', section: 'rules', replace: { matchPattern: 'z', order: 1 } }]
    };
    for (const sourceKind of ['remote', 'custom']) {
      const read = addon.LinkumoriRuleSources.parseFile(file, { sourceKind, sourceId: 'x' });
      assert.deepEqual(
        Array.from(read.providers.p.rules, rule => rule.matchPattern || rule),
        ['a', 'b', 'c', 'd']
      );
      assert.equal(JSON.stringify(read).includes('"order"'), false);
    }
  });
  await check('bundled Google ad redirects keep their parameters before and after provider import', async () => {
    const bundled = await addon.builtInRulesData();
    const query =
      'ai=sample&co=1&gclid=sample&sa=L&ved=abc&client=firefox&ei=token&oq=shop' +
      '&uact=5&aqs=chrome&fg=1&visit_id=sample&utm_source=google' +
      '&adurl=https%3A%2F%2Fshop.example%2F%3Futm_source%3Dgoogle';
    const urls = ['www.google.com', 'www.google.co.in', 'www.google.co.uk', 'ipv6.google.com'].flatMap(host =>
      ['/aclk', '/aclk/'].map(pathname => `https://${host}${pathname}?${query}`)
    );
    const verify = async () => {
      for (const url of urls) {
        for (const type of ['main_frame', 'sub_frame', 'xmlhttprequest', 'history']) {
          assert.equal(await clean(url, type), url, `${type}: ${url}`);
          if (type !== 'history')
            assert.equal(
              addon.traceRequestForTest({ url, type, method: 'GET', tabId: -1 }).output,
              url,
              `request ${type}: ${url}`
            );
        }
      }
    };
    const verifySearchCleaning = async () => {
      assert.equal(
        await clean('https://www.google.com/search?q=shop&client=firefox&sa=L&ved=abc&ei=token&utm_source=google'),
        'https://www.google.com/search?q=shop'
      );
      assert.equal(
        await clean('https://www.google.com/aclk-other?client=firefox&sa=L&ei=token'),
        'https://www.google.com/aclk-other'
      );
    };
    await verify();
    await verifySearchCleaning();
    await set('custom_rules', { providers: { 'linkumori-google.*': bundled.providers['linkumori-google.*'] } });
    await addon.reloadOwnRules();
    try {
      await verify();
      await verifySearchCleaning();
      const editURL = 'https://www.google.com/search?q=shop&gfe_test=1&client=firefox';
      assert.equal(await clean(editURL), 'https://www.google.com/search?q=shop');
      await set('custom_rules', {
        providers: { 'linkumori-google.*': { ...bundled.providers['linkumori-google.*'], rules: [] } }
      });
      await addon.reloadOwnRules();
      assert.equal(await clean(editURL), 'https://www.google.com/search?q=shop&gfe_test=1');
    } finally {
      await set('custom_rules', { providers: {} });
      await addon.reloadOwnRules();
    }
    await verify();
    await verifySearchCleaning();
  });

  await check('disabling both sources removes their previously loaded rules', async () => {
    assert.ok(Object.keys(addon.liveSettings.LinkumoriRulesData.providers).length > 0);
    await set('builtInRulesEnabled', false);
    await set('remoteRulesEnabled', false);
    await addon.readShippedRules();
    assert.equal(Object.keys(addon.liveSettings.LinkumoriRulesData.providers).length, 0);
    assert.equal(await clean('https://example.com/?utm_source=x'), 'https://example.com/?utm_source=x');
  });

  await check('deleting a custom-only provider does not restore its previous merged copy', async () => {
    await set('custom_rules', {
      providers: { custom: { domainPatterns: ['||custom.example^'], rules: ['marker'] } }
    });
    await addon.reloadOwnRules();
    assert.equal(await clean('https://custom.example/?marker=x'), 'https://custom.example/');
    await set('custom_rules', { providers: {} });
    await addon.reloadOwnRules();
    assert.equal(await clean('https://custom.example/?marker=x'), 'https://custom.example/?marker=x');
  });

  await check('merged providers keep each source History API setting in either source order', async () => {
    const enabled = {
      providers: { enabled: { domainPatterns: ['||example.com^'], cleanHistory: true, rules: ['one'] } }
    };
    const disabled = {
      providers: { disabled: { domainPatterns: ['||example.com^'], cleanHistory: false, rules: ['two'] } }
    };
    for (const files of [
      [enabled, disabled],
      [disabled, enabled]
    ]) {
      addon.liveSettings.LinkumoriRulesData = addon.LinkumoriRuleSources.merge(...files);
      addon.updateProviderData();
      assert.equal(await clean('https://example.com/?one=a&two=b', 'history'), 'https://example.com/?two=b');
      assert.equal(await clean('https://example.com/?one=a&two=b'), 'https://example.com/');
    }
  });

  await check('blocking providers with different History API settings remain separate', async () => {
    const merged = addon.LinkumoriRuleSources.merge(
      { providers: { enabled: { domainPatterns: ['||block.example^'], block: true } } },
      {
        providers: {
          disabled: { domainPatterns: ['||block.example^'], block: true, cleanHistory: false }
        }
      }
    );
    assert.equal(Object.keys(merged.providers).length, 2);
  });

  await check('custom providers replace only the same name and preserve providers sharing their pattern', async () => {
    const base = {
      providers: {
        edited: { domainPatterns: ['||shared.example^', '||old.example^'], rules: ['old'] },
        sibling: { domainPatterns: ['||shared.example^'], rules: ['sibling'] }
      }
    };
    const apply = custom => {
      addon.liveSettings.LinkumoriRulesData = addon.withCustomRules(base, custom);
      addon.updateProviderData();
    };
    const url = 'https://shared.example/?old=1&sibling=1&custom=1';
    apply({ providers: { edited: { domainPatterns: ['||shared.example^'], rules: ['custom'] } } });
    assert.equal(await clean(url), 'https://shared.example/?old=1');
    assert.equal(await clean('https://old.example/?old=1'), 'https://old.example/?old=1');
    apply({ providers: { added: { domainPatterns: ['||shared.example^'], rules: ['custom'] } } });
    assert.equal(await clean(url), 'https://shared.example/');
    apply({ providers: { edited: { domainPatterns: ['||shared.example^'], active: false, rules: ['custom'] } } });
    assert.equal(await clean(url), 'https://shared.example/?old=1&custom=1');
    apply({ providers: {} });
    assert.equal(await clean(url), 'https://shared.example/?custom=1');
  });

  await check(
    'named custom overrides preserve siblings through remote merges, overload strategies and patches',
    async () => {
      const originalFetch = addon.fetch;
      const keys = [
        'builtInRulesEnabled',
        'remoteRulesEnabled',
        'remoteRuleSets',
        'remoteRulescache',
        'overloadModeEnabled',
        'overloadModeStrategy',
        'custom_rules'
      ];
      const original = Object.fromEntries(keys.map(key => [key, addon.liveSettings[key]]));
      const provider = rules => ({ domainPatterns: ['||shared.example^'], rules });
      const builtIn = {
        cln: '1.0',
        providers: {
          edited: provider(['old']),
          sibling: provider(['sibling']),
          multi: { domainPatterns: ['||shared.example^', '||other.example^'], rules: ['multi'] },
          multi_1: { domainPatterns: ['||unrelated.example^'], rules: ['oldNamed'] }
        }
      };
      const sources = [
        { cln: '1.0', providers: { edited: provider(['remoteOld']), sibling: provider(['sibling']) } },
        {
          cln: '1.0',
          providers: { remotePeer: provider(['remote']) },
          patches: [
            { target: 'domainPattern:||shared.example^::field-sibling', section: 'rules', replace: 'patched' },
            { target: 'domainPattern:||shared.example^::field-custom', section: 'rules', replace: 'custom-patched' }
          ]
        }
      ];
      const responses = new Map();
      const pairs = sources.map((source, index) => {
        const ruleURL = `https://rules.example/override-${index}.json`;
        const hashURL = `${ruleURL}.sha256`;
        const raw = JSON.stringify(source);
        responses.set(ruleURL, raw);
        responses.set(hashURL, createHash('sha256').update(raw).digest('hex'));
        return { ruleURL, hashURL };
      });
      addon.fetch = async url => {
        if (String(url).endsWith('data/linkumori-rules-min.json.lz4')) {
          const bytes = addon.LinkumoriPack.pack(JSON.stringify(builtIn));
          return {
            ok: true,
            arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
          };
        }
        assert.ok(responses.has(String(url)), `unexpected fetch: ${url}`);
        return { ok: true, text: async () => responses.get(String(url)) };
      };
      try {
        await set('remoteRulesEnabled', true);
        await set('remoteRuleSets', pairs);
        for (const strategy of ['remote-only', 'merge-only', 'patch-and-merge', 'patch-only']) {
          await set('builtInRulesEnabled', strategy !== 'remote-only');
          await set('overloadModeEnabled', strategy !== 'remote-only');
          await set('overloadModeStrategy', strategy === 'remote-only' ? 'patch-and-merge' : strategy);
          await set('custom_rules', { providers: { edited: provider(['custom']) } });
          await addon.readShippedRules();
          const remaining = ['old=1', 'remoteOld=1'];
          if (strategy !== 'merge-only') remaining.push('sibling=1');
          if (strategy === 'patch-only') remaining.push('remote=1');
          if (strategy === 'merge-only') remaining.push('patched=1');
          assert.equal(
            await clean('https://shared.example/?old=1&remoteOld=1&sibling=1&remote=1&custom=1&patched=1'),
            `https://shared.example/?${remaining.join('&')}`,
            strategy
          );
          assert.equal(
            addon.liveSettings.mergeStats.overriddenProviders,
            strategy === 'merge-only' || strategy === 'patch-and-merge' ? 2 : 1
          );
          await set('custom_rules', { providers: {} });
          await addon.reloadOwnRules();
          const restored =
            strategy === 'remote-only'
              ? 'old=1&custom=1'
              : strategy === 'patch-only'
                ? 'remoteOld=1&custom=1'
                : 'custom=1';
          assert.equal(
            await clean('https://shared.example/?old=1&remoteOld=1&custom=1'),
            `https://shared.example/?${restored}`,
            strategy
          );
        }
        await set('overloadModeStrategy', 'merge-only');
        await set('custom_rules', {
          providers: { multi_1: { domainPatterns: ['||unrelated.example^'], rules: ['newNamed'] } }
        });
        await addon.readShippedRules();
        assert.equal(await clean('https://other.example/?multi=1'), 'https://other.example/');
        assert.equal(
          await clean('https://unrelated.example/?oldNamed=1&newNamed=1'),
          'https://unrelated.example/?oldNamed=1'
        );
      } finally {
        addon.fetch = originalFetch;
        for (const key of keys) await set(key, original[key]);
        await addon.readShippedRules();
      }
    }
  );

  const ruleURL = 'https://rules.example/source.json';
  const hashURL = 'https://rules.example/source.sha256';
  const raw = JSON.stringify({
    cln: '1.0',
    providers: {
      remote: {
        domainPatterns: ['||cache.example^'],
        rules: ['inherited', { matchPattern: 'explicit', active: false }]
      }
    }
  });
  await check('offline remote cache is used and keeps the rules it switches off', async () => {
    const hash = createHash('sha256').update(raw).digest('hex');
    addon.fetch = async url => ({ ok: true, text: async () => (String(url) === hashURL ? hash : raw) });
    await set('remoteRulesEnabled', true);
    await set('remoteRuleSets', [{ ruleURL, hashURL }]);
    await addon.readShippedRules();
    assert.equal(addon.liveSettings.remoteRulescache.sources[ruleURL].raw, raw);

    addon.fetch = async () => {
      throw new Error('offline');
    };
    await addon.readShippedRules();
    assert.equal(addon.liveSettings.remoteRulesHealth.sources[0].fromCache, true);
    assert.equal(await clean('https://cache.example/?inherited=x&explicit=y'), 'https://cache.example/?explicit=y');
  });

  await check('saved custom rules with an old "defaults" block keep what it did', async () => {
    const parse = data =>
      JSON.parse(JSON.stringify(addon.LinkumoriRuleSources.parseFile(data, { sourceKind: 'custom' })));
    const defaults = {
      active: true,
      resourceTypes: ['main_frame', 'ping'],
      exceptions: ['/keep'],
      cleanHistory: false
    };
    const own = { matchPattern: 'b', resourceTypes: ['script'], exceptions: [] };
    const saved = {
      defaults,
      ruleSets: { s: ['x'] },
      providers: {
        p: { domainPatterns: ['||p.example^'], rules: ['a', own, { include: 's' }], exceptions: [{ include: 's' }] },
        q: { domainPatterns: ['||q.example^'], cleanHistory: true, rules: ['a'] },
        blocked: { domainPatterns: ['||b.example^'], block: true, rules: [own], exceptions: ['/ok'] }
      }
    };
    const read = parse(saved);
    const filled = { resourceTypes: ['main_frame'], exceptions: ['/keep'] };
    assert.equal('defaults' in read, false);
    assert.deepEqual(read.providers.p.rules, [
      { matchPattern: 'a', ...filled, cleanHistory: false },
      { ...own, cleanHistory: false },
      { matchPattern: 'x', ...filled, cleanHistory: false }
    ]);
    assert.deepEqual(read.providers.p.exceptions, ['x'], 'provider exceptions get no values');
    assert.deepEqual(read.providers.q.rules, [{ matchPattern: 'a', ...filled }], "the provider's cleanHistory counts");
    assert.deepEqual(read.providers.blocked.resourceTypes, ['main_frame', 'script']);
    assert.deepEqual(read.providers.blocked.exceptions, ['/ok', '/keep']);
    const broken = { ...saved, ruleSets: {} };
    assert.deepEqual(addon.LinkumoriRuleValues.updateOldFile(broken), broken, 'rules with a broken set are not lost');
    assert.throws(() => parse({ ...saved, defaults: undefined, resourceTypes: ['main_frame'] }), /on each provider/);
  });

  await check('the rule sets of saved custom rules are written into the providers', async () => {
    const { updateOldFile, writeOutSource } = addon.LinkumoriRuleValues;
    const plain = value => JSON.parse(JSON.stringify(value));
    const at = { domainPatterns: ['||old.example^'] };
    const old = {
      ruleSets: { s: ['zx', { id: 'y', matchPattern: 'zy' }], unused: ['zu'] },
      providers: {
        one: { ...at, rules: ['za', { include: 's' }, 'zb'] },
        two: { ...at, exceptions: [{ include: 's' }] }
      }
    };
    assert.deepEqual(plain(updateOldFile(old)), {
      providers: {
        one: { ...at, rules: ['za', 'zx', { id: 'y', matchPattern: 'zy' }, 'zb'] },
        two: { ...at, exceptions: ['zx', { id: 'y', matchPattern: 'zy' }] }
      }
    });
    assert.deepEqual(
      plain(updateOldFile({ defaults: { resourceTypes: [' main_frame ', ' ping'] }, ...old })).providers.two,
      {
        ...at,
        exceptions: ['zx', { id: 'y', matchPattern: 'zy' }]
      }
    );
    await addon.applySettings({ custom_rules: { ...old, providers: { one: old.providers.one } } });
    assert.equal((await addon.tidyLink('https://old.example/?zx=1&zy=2&zb=3&q=4')).url, 'https://old.example/?q=4');
    await addon.applySettings({ custom_rules: { providers: {} } });

    const trimmed = updateOldFile({
      defaults: { resourceTypes: [' main_frame ', ' ping'] },
      providers: { p: { rules: ['a'] } }
    });
    const types = { resourceTypes: ['main_frame'] };
    assert.deepEqual(plain(trimmed.providers.p.rules), [{ matchPattern: 'a', ...types }]);

    const patch = { target: 'p::a', section: 'rules' };
    const own = { matchPattern: 'b', resourceTypes: ['image'] };
    const patches = [
      { ...patch, replace: 'a' },
      { ...patch, replace: own },
      { ...patch, section: 'exceptions', replace: '/x/' }
    ];
    assert.deepEqual(plain(writeOutSource({ cln: '1.0', ...types, patches })), {
      cln: '1.0',
      patches: [{ ...patch, replace: { matchPattern: 'a', ...types } }, patches[1], patches[2]]
    });
  });

  await check('default request types fill in what is not named, and with the override replace the rest', async () => {
    const { TYPES_ON_OFFER, useDefaultTypes, tidyDefaultTypes } = addon.LinkumoriRuleValues;
    const plain = value => JSON.parse(JSON.stringify(value));
    for (const value of [[], ['nonsense', 'ping'], 'standard', undefined, [...TYPES_ON_OFFER]])
      assert.equal(tidyDefaultTypes(value), 'all');
    assert.deepEqual(plain(tidyDefaultTypes(['image', 'main_frame', 'x'])), ['main_frame', 'image']);
    const providers = {
      a: {
        rules: [
          'n',
          { matchPattern: 'own', resourceTypes: ['script'] },
          { matchPattern: '@@||a.example^$removeparam=k', resourceTypes: ['script'] },
          '$removeparam=t,script'
        ],
        exceptions: ['/x/']
      },
      own: { resourceTypes: ['image'], rules: ['n'] },
      blocked: { block: true },
      ownBlocked: { block: true, resourceTypes: ['image'] }
    };
    const use = (choice, override) => plain(useDefaultTypes(providers, choice, override));
    assert.deepEqual(use('all', false), plain(providers));

    const font = { matchPattern: 'n', resourceTypes: ['font'] };
    const some = use(['font'], false);
    assert.deepEqual(some.a, { ...plain(providers.a), rules: [font, ...plain(providers.a.rules).slice(1)] });
    assert.deepEqual([some.own, some.ownBlocked], plain([providers.own, providers.ownBlocked]));
    assert.deepEqual(some.blocked.resourceTypes, ['font']);

    const over = use(['font'], true);
    assert.deepEqual(over.a.rules, [
      font,
      { matchPattern: 'own', resourceTypes: ['font'] },
      { matchPattern: '@@||a.example^$removeparam=k' },
      '$removeparam=t,script'
    ]);
    assert.deepEqual(over.own, { rules: [font] });
    assert.deepEqual(over.ownBlocked.resourceTypes, ['font']);
    const every = use('all', true);
    assert.deepEqual(
      [every.a.rules[1], every.own, every.ownBlocked],
      [{ matchPattern: 'own' }, { rules: ['n'] }, { block: true }]
    );

    const keys = ['custom_rules', 'defaultRequestTypes', 'requestTypesOverride'];
    const original = Object.fromEntries(keys.map(key => [key, addon.liveSettings[key]]));
    const rules = ['zq', { matchPattern: 'zs', resourceTypes: ['script'] }];
    const cleaned = async type =>
      (await addon.tidyLink('https://types.example/?zq=1&zs=1', { type })).url.replace(/^[^?]*\??/, '');
    const each = async () => [await cleaned('main_frame'), await cleaned('image'), await cleaned('script')];
    await addon.applySettings({
      custom_rules: { providers: { Types: { domainPatterns: ['||types.example^'], rules } } },
      defaultRequestTypes: 'all',
      requestTypesOverride: false
    });
    assert.deepEqual(await each(), ['zs=1', 'zs=1', '']);
    const result = await addon.applySettings({ defaultRequestTypes: ['main_frame'] });
    assert.equal(result.rulesReloaded, true, 'the choice works at once');
    assert.deepEqual(await each(), ['zs=1', 'zq=1&zs=1', 'zq=1']);
    await addon.applySettings({ requestTypesOverride: true });
    assert.deepEqual(await each(), ['', 'zq=1&zs=1', 'zq=1&zs=1']);
    const tried = await addon.rehearseProviderOrder(
      'Types',
      { domainPatterns: ['||types.example^'], rules },
      'https://types.example/?zq=1&zs=1'
    );
    assert.equal(tried.result, 'https://types.example/', "the editor's test uses the same request types");
    await addon.applySettings(original);
  });

  await check('a remote file that is not in the written form is rejected', async () => {
    const parse = text => addon.LinkumoriRuleSources.parseFile(text, { sourceKind: 'remote', sourceId: ruleURL });
    const file = extra =>
      JSON.stringify({ cln: '1.0', providers: { p: { domainPatterns: ['||p.example^'] } }, ...extra });
    assert.doesNotThrow(() => parse(file({})));
    assert.throws(() => parse(file({ defaults: { active: false } })), /unknown top-level key "defaults"/);
    assert.throws(() => parse(file({ resourceTypes: ['main_frame'] })), /cannot have "resourceTypes"/);
    assert.throws(() => parse(file({ ruleSets: { s: ['x'] } })), /unknown top-level key "ruleSets"/);
    assert.throws(() => parse(file({ shortFilters: true })), /cannot have "shortFilters"/);
    assert.throws(() => parse(JSON.stringify({ providers: {} })), /needs "cln"/);
    assert.throws(
      () => parse(JSON.stringify({ cln: '1.0', providers: { p: { domainPatterns: '||p.example^' } } })),
      /must be a list/
    );
    assert.throws(
      () =>
        parse(JSON.stringify({ cln: '1.0', providers: { p: { domainPatterns: ['||p.example^'], unknownField: [] } } })),
      /unknown provider field "unknownField"/
    );
  });

  await check('legacy parsed-only remote caches remain readable', async () => {
    delete addon.liveSettings.remoteRulescache.sources[ruleURL].raw;
    await addon.readShippedRules();
    assert.equal(addon.liveSettings.remoteRulesHealth.sources[0].fromCache, true);
  });

  // A server that takes the request and never answers.
  const silence = (_url, { signal }) =>
    new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));

  await check(
    'a rule server that never answers is given up on, and the saved copy and the reason are kept',
    async () => {
      const { fetch: originalFetch, AbortSignal: originalSignal } = addon;
      let limit = 0;
      addon.fetch = (url, options) => (url === ruleURL || url === hashURL ? silence(url, options) : originalFetch(url));
      addon.AbortSignal = {
        timeout(ms) {
          limit = ms;
          return AbortSignal.timeout(20);
        }
      };
      try {
        await addon.readShippedRules();
      } finally {
        Object.assign(addon, { fetch: originalFetch, AbortSignal: originalSignal });
      }
      assert.equal(limit, 15000);
      const health = addon.liveSettings.remoteRulesHealth;
      assert.equal(health.sources[0].fromCache, true);
      assert.equal(health.lastFailureReason, 'No answer within 15 seconds');
    }
  );

  await check('cleaning starts with the saved rules while remote rules are still downloading', async () => {
    let asked = 0;
    let answer = null;
    const saved = { providers: { kept: { domainPatterns: ['||kept.example^'], rules: ['old'] } } };
    // loadAddon returns once cleaning is on.
    const starting = await loadAddon({
      storage: {
        popupConsentAccepted: true,
        popupConsentPolicyVersionAccepted: consent.Linkumoriversion,
        popupConsentAdultAccepted: true,
        remoteRulesEnabled: true,
        remoteRuleSets: [{ ruleURL, hashURL }],
        LinkumoriRulesData: saved
      },
      fetchRemote: () => {
        asked++;
        return new Promise((_resolve, reject) => {
          const before = answer;
          answer = () => {
            before?.();
            reject(new Error('offline'));
          };
        });
      }
    });
    const url = 'https://kept.example/?old=1&id=2';
    assert.equal((await starting.tidyLink(url)).url, 'https://kept.example/?id=2');
    await waitFor(() => asked === 2, 'the downloads');
    answer();
    await starting.LinkumoriStartup.run();
    assert.equal((await starting.tidyLink(url)).url, url, 'the finished load replaces the saved rules');
  });

  const accepted = {
    popupConsentAccepted: true,
    popupConsentPolicyVersionAccepted: consent.Linkumoriversion,
    popupConsentAdultAccepted: true
  };
  await check('cleaning starts when the rules cannot be saved, and they are saved at the next load', async () => {
    let full = true;
    const starting = await loadAddon({
      storage: { ...accepted },
      prepare: ({ storage: { local } }) => {
        const write = local.set;
        local.set = items =>
          full && 'rulesHash' in items ? Promise.reject(new Error('disk full')) : write.call(local, items);
      }
    });
    await starting.LinkumoriStartup.run();
    assert.equal(starting.LinkumoriStartup.isStarted(), true);
    assert.equal((await starting.tidyLink('https://a.example/?utm_source=x&id=2')).url, 'https://a.example/?id=2');
    const { data } = starting.browser.storage.local;
    assert.ok(!data.LinkumoriRulesData);
    full = false;
    await starting.reloadOwnRules();
    assert.ok(Object.keys(data.LinkumoriRulesData.providers).length > 0);
  });

  // Saves the values as a page does, and tells the background.
  const saveFromPage = (fake, values) => {
    Object.assign(fake.storage.local.data, values);
    const changes = Object.fromEntries(Object.entries(values).map(([key, newValue]) => [key, { newValue }]));
    for (const listener of fake.storage.onChanged.listeners) listener(changes, 'local');
  };
  const watchConsent = (fake, tabs, writes) => {
    fake.tabs.create = async ({ url }) => void tabs.push(url);
    const write = fake.storage.local.set;
    fake.storage.local.set = items => {
      if ('popupConsentAccepted' in items) writes.push(items.popupConsentAccepted);
      return write.call(fake.storage.local, items);
    };
  };
  await check('a consent that wakes the background is kept, and opens no tab', async () => {
    const tabs = [];
    const writes = [];
    let fake = null;
    let readNow = null;
    // loadAddon returns once cleaning is on.
    const starting = loadAddon({
      storage: { ...accepted, popupConsentAccepted: false, popupConsentPolicyVersionAccepted: 1 },
      prepare: browser => {
        fake = browser;
        watchConsent(browser, tabs, writes);
        const { local } = browser.storage;
        const read = local.get;
        const slow = new Promise(resolve => (readNow = resolve));
        local.get = async keys => {
          if (keys === null) await slow;
          return read.call(local, keys);
        };
      }
    });
    await waitFor(() => fake.storage.onChanged.listeners.size > 1, 'the background to listen');
    // The page saves the age answer earlier, so the change does not include it.
    const { popupConsentAdultAccepted: _earlier, ...answer } = accepted;
    saveFromPage(fake, answer);
    saveFromPage(fake, { popupConsentAccepted: true });
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.deepEqual([tabs, writes], [[], []], 'nothing is decided before the settings are read');
    readNow();
    await starting;
    assert.deepEqual([tabs, writes], [[], []]);
    assert.equal(fake.storage.local.data.popupConsentAccepted, true);
  });

  await check('an update with a new policy asks for consent in one tab, once', async () => {
    const before = { ...accepted, popupConsentPolicyVersionAccepted: consent.Linkumoriversion - 1 };
    const start = storage => {
      const run = { tabs: [], writes: [] };
      run.starting = loadAddon({
        storage,
        prepare: browser => {
          run.fake = browser;
          watchConsent(browser, run.tabs, run.writes);
        }
      });
      return run;
    };
    const settle = () => new Promise(resolve => setTimeout(resolve, 100));
    const first = start(before);
    await waitFor(() => first.tabs.length > 0, 'the consent tab');
    // Whatever a page writes to the flag, without the new policy it stays off and no tab opens.
    for (let i = 0; i < 3; i++) saveFromPage(first.fake, { popupConsentAccepted: true });
    await settle();
    assert.deepEqual(first.tabs, ['ui/html/settings.html?source=consent_update#legal']);
    assert.equal(first.fake.storage.local.data.popupConsentAccepted, false);
    assert.equal(first.fake.webRequest.onBeforeRequest.listeners.size, 0);

    const second = start({ ...first.fake.storage.local.data });
    await waitFor(() => second.fake.storage.onChanged.listeners.size > 1, 'the background to listen');
    await settle();
    assert.deepEqual(second.tabs, [], 'the next start does not ask again');
    for (const run of [first, second]) {
      saveFromPage(run.fake, accepted);
      await run.starting;
      assert.equal(run.fake.storage.local.data.popupConsentAccepted, true);
    }
    assert.equal(first.tabs.length + second.tabs.length, 1);
  });

  await check('the watchdog finishes a startup that failed, without reloading the add-on', async () => {
    let broken = true;
    let restarts = 0;
    let fake = null;
    // loadAddon returns once cleaning is on.
    const starting = loadAddon({
      storage: { ...accepted },
      prepare: browser => {
        fake = browser;
        browser.runtime.reload = () => restarts++;
        const { local } = browser.storage;
        const read = local.get;
        local.get = keys => (broken ? Promise.reject(new Error('locked')) : read.call(local, keys));
      }
    });
    await waitFor(() => fake.alarms.onAlarm.listeners.size > 0, 'the watchdog');
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(fake.webRequest.onBeforeRequest.listeners.size, 0);
    broken = false;
    for (const listener of fake.alarms.onAlarm.listeners) listener({ name: 'watchdog' });
    const background = await starting;
    assert.equal((await background.tidyLink('https://a.example/?utm_source=x&id=2')).url, 'https://a.example/?id=2');
    assert.equal(restarts, 0);
  });

  await check('providers disabled on the custom rules page are left out, also when rules are merged', async () => {
    const file = JSON.stringify({
      cln: '1.0',
      providers: { far: { domainPatterns: ['||far.example^'], rules: ['f'] } }
    });
    const text = body => ({
      ok: true,
      status: 200,
      url: ruleURL,
      headers: { get: () => null },
      text: async () => body
    });
    const own = await loadAddon({
      storage: { ...accepted, remoteRuleSets: [{ ruleURL, hashURL }], overloadModeStrategy: 'merge-only' },
      fetchRemote: async url => text(url === hashURL ? createHash('sha256').update(file).digest('hex') : file)
    });
    const page = 'https://www.amazon.com/dp/B0EXAMPLE?pd_rd_w=abc&th=1';
    const output = async url => (await own.tidyLink(url)).url;
    await own.LinkumoriStartup.run();
    const builtIn = (await own.builtInRulesData()).providers;
    const amazon = Object.values(builtIn).filter(({ domainPatterns = [] }) =>
      domainPatterns.some(pattern => /amazon/.test(pattern))
    );
    assert.ok(amazon.some(({ domainPatterns }) => domainPatterns.length > 1));
    const signatures = amazon.map(own.LinkumoriIdentity.providerSignature);
    for (const merged of [false, true]) {
      await own.applySettings({ remoteRulesEnabled: merged, overloadModeEnabled: merged });
      assert.equal(
        await output('https://far.example/?f=1'),
        merged ? 'https://far.example/' : 'https://far.example/?f=1'
      );
      assert.notEqual(await output(page), page);
      const applied = await own.applySettings({ customrules_import_exclusions: { bundled: signatures } });
      assert.equal(applied.rulesReloaded, true);
      assert.equal(await output(page), page);
      assert.equal(own.liveSettings.mergeStats.disabledProviders, signatures.length);
      // The user's own provider for the same sites still works.
      const mine = { domainPatterns: amazon[0].domainPatterns, rules: ['th'] };
      await own.applySettings({ custom_rules: { providers: { mine } } });
      assert.ok('mine' in own.liveSettings.LinkumoriRulesData.providers);
      await own.applySettings({ customrules_import_exclusions: [], custom_rules: { providers: {} } });
    }
  });

  const storageChanged = changes => {
    for (const listener of addon.browser.storage.onChanged.listeners) listener(changes, 'local');
  };
  await check('settings take effect at once, without restarting the add-on', async () => {
    let restarts = 0;
    const { reload } = addon.browser.runtime;
    addon.browser.runtime.reload = () => restarts++;
    const before = { ...addon.liveSettings };
    try {
      const rule = { domainPatterns: ['||live.example^'], rules: ['live_param'] };
      const url = 'https://live.example/?live_param=1&id=2';
      assert.equal(await clean(url), url);
      const applied = await addon.applySettings({
        remoteRulesEnabled: false,
        custom_rules: { providers: { live: rule } }
      });
      assert.equal(applied.rulesReloaded, true);
      assert.equal(await clean(url), 'https://live.example/?id=2');
      assert.equal((await addon.applySettings({ skipLocalNetwork: false })).rulesReloaded, false);
      assert.equal(addon.browser.storage.local.data.skipLocalNetwork, false);
      await assert.rejects(addon.applySettings({ skipLocalNetwork: true, noSuchSetting: 1 }), /Unknown setting key/);
      assert.equal(addon.liveSettings.skipLocalNetwork, false);
      assert.equal(restarts, 0);
    } finally {
      addon.browser.runtime.reload = reload;
      const { remoteRulesEnabled, custom_rules, skipLocalNetwork } = before;
      await addon.applySettings({ remoteRulesEnabled, custom_rules, skipLocalNetwork });
    }
  });

  await check('a settings write that fails leaves the live settings as they were', async () => {
    const area = addon.browser.storage.local;
    const { set: write } = area;
    const before = addon.liveSettings.badgeColor;
    area.set = () => Promise.reject(new Error('disk full'));
    try {
      await assert.rejects(set('badgeColor', '#000000'), /disk full/);
    } finally {
      area.set = write;
    }
    assert.equal(addon.liveSettings.badgeColor, before);
  });

  await check('the badge number stays readable on light, dark and see-through badge colours', async () => {
    const number = addon.linkumoriBadgeTextColor;
    assert.equal(number('#1f4e79'), '#FFFFFF');
    assert.equal(number('#FFFFFF'), '#111111');
    assert.equal(number('#FFFFFF00', false), '#111111');
    assert.equal(number('#FFFFFF00', true), '#FFFFFF');
    const { action } = addon.browser;
    const { setBadgeTextColor } = action;
    const { badgeColor, badgeEnabled } = addon.liveSettings;
    const drawn = [];
    action.setBadgeTextColor = ({ color }) => drawn.push(color);
    try {
      addon.liveSettings.badgeEnabled = true;
      for (const color of ['#FFEE00', '#102030']) {
        addon.liveSettings.badgeColor = color;
        addon.LinkumoriToolbar.redrawBadge();
      }
    } finally {
      action.setBadgeTextColor = setBadgeTextColor;
      Object.assign(addon.liveSettings, { badgeColor, badgeEnabled });
    }
    assert.deepEqual(drawn, ['#111111', '#FFFFFF']);
  });

  await check('the late echo of a counter write does not undo newer counting', async () => {
    const { LinkumoriSettings: store, LinkumoriActivity: activity } = addon;
    const key = 'checkedParameterCount';
    await set(key, 10);
    activity.countChecked(3);
    storageChanged({ [key]: { oldValue: 0, newValue: 10 } });
    assert.equal(addon.liveSettings[key], 13);
    storageChanged({ [key]: { oldValue: 10, newValue: 99 } });
    assert.equal(addon.liveSettings[key], 99, 'a change from outside still counts');
    await set(key, 0);
    await store.flush();
  });

  await check('rule loads asked for together run one after another and end with the newest settings', async () => {
    const before = addon.liveSettings.custom_rules;
    const provider = name => ({ providers: { queued: { domainPatterns: ['||queued.example^'], rules: [name] } } });
    await Promise.all(['one', 'two', 'three'].map(name => addon.applySettings({ custom_rules: provider(name) })));
    assert.equal(await clean('https://queued.example/?one=1&two=2&three=3'), 'https://queued.example/?one=1&two=2');
    await addon.applySettings({ custom_rules: before });
  });

  await check('unchanged rules are not written to storage again', async () => {
    const area = addon.browser.storage.local;
    const { set: write } = area;
    const written = [];
    area.set = items => {
      written.push(...Object.keys(items));
      return write.call(area, items);
    };
    try {
      await addon.reloadOwnRules();
    } finally {
      area.set = write;
    }
    assert.ok(written.includes('rulesLoadState'));
    assert.ok(!written.includes('LinkumoriRulesData'));
  });

  const fireWatchdog = async () => {
    for (const listener of addon.browser.alarms.onAlarm.listeners) listener({ name: 'watchdog' });
    await new Promise(resolve => setImmediate(resolve));
  };
  const runtime = addon.LinkumoriRuntime;
  let reloads = 0;
  addon.LinkumoriRuntime = { ...runtime, restart: () => reloads++ };
  await check('watchdog accepts a healthy remote ruleset that intentionally leaves its URL unchanged', async () => {
    assert.equal(await clean('https://linkumori.com?utm_source=addon'), 'https://linkumori.com?utm_source=addon');
    await fireWatchdog();
    assert.equal(addon.liveSettings.selfTestFailureCount, 0);
    assert.equal(reloads, 0);
  });

  await check('watchdog restarts only the engine when that is enough', async () => {
    const { listeners } = addon.browser.webRequest.onBeforeRequest;
    addon.stopCleaning();
    assert.equal(listeners.size, 0);
    await fireWatchdog();
    await waitFor(() => listeners.size === 1, 'the engine restart');
    assert.equal(addon.cleaningIsOn(), true);
    assert.equal(addon.liveSettings.selfTestFailureCount, 0);
    assert.equal(reloads, 0);
  });

  await check('watchdog still detects a broken cleaner and limits automatic reloads', async () => {
    const cleaner = addon.LinkumoriProviderCleaner;
    addon.LinkumoriProviderCleaner = { ...cleaner, cleanProviderURL: (_provider, url) => ({ url, changed: false }) };
    try {
      await fireWatchdog();
      await waitFor(() => reloads === 1, 'the first watchdog reload');
      await fireWatchdog();
      await waitFor(() => reloads === 2, 'the second watchdog reload');
      await fireWatchdog();
      await waitFor(() => addon.liveSettings.selfTestFailureCount === 3, 'the third failed check');
      await new Promise(resolve => setTimeout(resolve, 50));
      assert.equal(reloads, 2);
    } finally {
      addon.LinkumoriProviderCleaner = cleaner;
    }
    await fireWatchdog();
    await waitFor(() => addon.liveSettings.selfTestFailureCount === 0, 'the count to be cleared');
  });
  addon.LinkumoriRuntime = runtime;

  await check('warm rule programs follow referral settings and disabled rule changes', async () => {
    addon.useSelfTestRules({
      providers: {
        cached: {
          domainPatterns: ['||cache.example^'],
          rules: [{ id: 'tracking', matchPattern: '$removeparam=track' }],
          referral: [{ id: 'affiliate', matchPattern: '$removeparam=ref' }]
        }
      }
    });
    const url = 'https://cache.example/?track=x&ref=y&keep=z';
    await set('allowReferralMarketing', false);
    assert.equal(await clean(url), 'https://cache.example/?keep=z');
    await set('allowReferralMarketing', true);
    assert.equal(await clean(url), 'https://cache.example/?ref=y&keep=z');
    await set('linkumori_disabled_rule_ids', ['cached::tracking']);
    assert.equal(await clean(url), url);
    await set('linkumori_disabled_rule_ids', []);
    assert.equal(await clean(url), 'https://cache.example/?ref=y&keep=z');
    await set('allowReferralMarketing', false);
  });

  await check('replacing rules refreshes warm programs and hostname candidates', async () => {
    const rules = field => ({
      providers: { cached: { domainPatterns: ['||cache.example^'], rules: [`$removeparam=${field}`] } }
    });
    const url = 'https://cache.example/?old=x&new=y';
    addon.useSelfTestRules(rules('old'));
    assert.equal(await clean(url), 'https://cache.example/?new=y');
    addon.useSelfTestRules(rules('new'));
    assert.equal(await clean(url), 'https://cache.example/?old=x');
    addon.useSelfTestRules({ providers: {} });
    assert.equal(await clean(url), url);
  });

  await check('hostname candidates preserve source order and still match each URL path', async () => {
    addon.useSelfTestRules({
      providers: {
        first: { domainPatterns: ['||cache.example/a'], rules: ['$removeparam=one'] },
        global: { domainPatterns: ['*'], rules: ['$removeparam=global'] },
        last: { domainPatterns: ['||cache.example/b'], rules: ['$removeparam=two'] },
        other: { domainPatterns: ['||other.example^'], rules: ['$removeparam=other'] }
      }
    });
    const registry = addon.LinkumoriProviderRegistry.build(addon.providers);
    for (const url of ['https://cache.example/a', 'http://cache.example/b', 'https://cache.example/c']) {
      assert.deepEqual(
        Array.from(addon.LinkumoriProviderRegistry.candidates(registry, url), p => p.name),
        ['first', 'global', 'last']
      );
    }
    assert.equal(await clean('https://cache.example/a?one=x&two=y&global=z'), 'https://cache.example/a?two=y');
    assert.equal(await clean('https://cache.example/b?one=x&two=y&global=z'), 'https://cache.example/b?one=x');
  });

  await check('indexed exact filters preserve precedence against regex filters and match-case', async () => {
    for (const first of ['$removeparam=/^token$/', '$removeparam=token']) {
      const second = first.includes('/^') ? '$removeparam=token' : '$removeparam=/^token$/';
      addon.useSelfTestRules({
        providers: {
          cached: {
            domainPatterns: ['||cache.example^'],
            rules: [
              { matchPattern: first, replacePattern: 'first-§1§' },
              { matchPattern: second, replacePattern: 'second-§1§' },
              '$removeparam=Case,match-case'
            ]
          }
        }
      });
      const url = 'https://cache.example/?token=x&Case=upper&case=lower';
      for (let warm = 0; warm < 2; warm++)
        assert.equal(await clean(url), 'https://cache.example/?case=lower&token=first-x');
    }
  });

  await check('warm page exceptions are scoped to the current page, method and rule state', async () => {
    addon.useSelfTestRules({
      providers: {
        page: {
          domainPatterns: ['||page.example^'],
          rules: [{ id: 'keep', matchPattern: '@@||page.example/allow$removeparam=track,method=GET' }]
        },
        resource: { domainPatterns: ['||resource.example^'], rules: ['$removeparam=track'] }
      }
    });
    const run = (page, method = 'GET') =>
      addon.traceRequestForTest({
        url: 'https://resource.example/?track=x',
        type: 'xmlhttprequest',
        method,
        documentUrl: `https://page.example/${page}`,
        tabId: -1
      }).output;
    assert.equal(run('allow'), 'https://resource.example/?track=x');
    assert.equal(run('deny'), 'https://resource.example/');
    assert.equal(run('allow', 'POST'), 'https://resource.example/');
    await set('linkumori_disabled_rule_ids', ['page::keep']);
    assert.equal(run('allow'), 'https://resource.example/');
    await set('linkumori_disabled_rule_ids', []);
    assert.equal(run('allow'), 'https://resource.example/?track=x');
  });

  await check('parameter-free URLs still run raw rewrites and retain simulation steps', async () => {
    const provider = {
      domainPatterns: ['||cache.example^'],
      rawRules: [{ matchPattern: '/start$', replacePattern: '/finish?track=x' }],
      rules: ['$removeparam=track']
    };
    addon.useSelfTestRules({ providers: { cached: provider } });
    assert.equal(await clean('https://cache.example/start'), 'https://cache.example/finish');
    const simulation = addon.rehearseProviderOrder(
      'cached',
      { domainPatterns: ['*'], rules: ['track'] },
      'https://cache.example/'
    );
    assert.ok(simulation.passes[0].steps.length > 0);
  });
  await check('cached global regex exceptions restart matching and still honor request types', async () => {
    addon.useSelfTestRules({
      providers: {
        cached: {
          domainPatterns: ['||cache.example^'],
          exceptions: [{ matchPattern: '/cache\\.example/g', resourceTypes: ['main_frame'] }],
          rules: ['$removeparam=track']
        }
      }
    });
    const url = 'https://cache.example/?track=x';
    for (let warm = 0; warm < 3; warm++) {
      assert.equal(await clean(url), url);
      assert.equal(await clean(url, 'xmlhttprequest'), 'https://cache.example/');
    }
  });
  await check('provider exception indexes retain path, scheme, request type and live rule gates', async () => {
    addon.useSelfTestRules({
      providers: {
        cached: {
          domainPatterns: ['*'],
          exceptions: [
            { id: 'path', matchPattern: '||only.example/allowed', resourceTypes: ['main_frame'] },
            '|http://only.example/plain'
          ],
          rules: ['$removeparam=track']
        }
      }
    });
    const allowed = 'https://only.example/allowed?track=x';
    assert.equal(await clean(allowed), allowed);
    assert.equal(await clean(allowed, 'xmlhttprequest'), 'https://only.example/allowed');
    assert.equal(await clean('https://only.example/other?track=x'), 'https://only.example/other');
    assert.equal(await clean('https://other.example/allowed?track=x'), 'https://other.example/allowed');
    assert.equal(await clean('https://only.example.evil/allowed?track=x'), 'https://only.example.evil/allowed');
    assert.equal(await clean('http://only.example/plain?track=x'), 'http://only.example/plain?track=x');
    assert.equal(await clean('https://only.example/plain?track=x'), 'https://only.example/plain');
    await set('linkumori_disabled_rule_ids', ['cached::path']);
    assert.equal(await clean(allowed), 'https://only.example/allowed');
    await set('linkumori_disabled_rule_ids', []);
    assert.equal(await clean(allowed), allowed);
  });

  await check('indexed page exceptions follow tracked tab context when explicit page URLs are absent', async () => {
    addon.useSelfTestRules({
      providers: {
        page: {
          domainPatterns: ['||page.example^'],
          rules: ['@@||page.example/allow$removeparam=track,to=resource.example']
        },
        resource: { domainPatterns: ['||resource.example^'], rules: ['$removeparam=track'] }
      }
    });
    const run = () =>
      addon.traceRequestForTest({
        url: 'https://resource.example/?track=x',
        type: 'xmlhttprequest',
        method: 'GET',
        tabId: 42,
        frameId: 0
      }).output;
    addon.requestContextManager.setTabURL(42, 'https://page.example/allow');
    assert.equal(run(), 'https://resource.example/?track=x');
    addon.requestContextManager.setTabURL(42, 'https://other.example/allow');
    assert.equal(run(), 'https://resource.example/');
    addon.requestContextManager.setTabURL(42, 'https://page.example/allow');
    assert.equal(run(), 'https://resource.example/?track=x');
  });
  await check('ETag replacement keeps the entity-tag form and randomises only the opaque part', async () => {
    const anonymize = addon.LinkumoriEntityTag.anonymize;
    const shape = /^(W\/)?"([0-9A-Za-z]*)"$/;
    for (const [sent, weak, size] of [
      ['"33a64df551425fcc55e4d42a148795d9f25f89d4"', false, 40],
      ['W/"0815"', true, 4],
      ['""', false, 0],
      ['  "abc"  ', false, 3]
    ]) {
      const result = anonymize(sent);
      const parts = shape.exec(result);
      assert.ok(parts, `${sent} keeps the entity-tag form: ${result}`);
      assert.equal(Boolean(parts[1]), weak, `${sent} keeps its weak marker`);
      assert.equal(parts[2].length, size, `${sent} keeps its opaque length`);
      if (size >= 4) assert.notEqual(result, sent.trim(), `${sent} is replaced`);
    }
    assert.match(
      anonymize('no-quotes'),
      /^"[0-9A-Za-z]{9}"$/,
      'an unquoted value becomes a strong tag of the same size'
    );
    assert.notEqual(anonymize('"abcdefghijkl"'), anonymize('"abcdefghijkl"'), 'each replacement is random');
  });
  await check('"Visit page" opens a blocked site in its own tab only and keeps cleaning it', async () => {
    await set('custom_rules', {
      providers: {
        'blocked-site': { domainPatterns: ['||blocked.example^'], block: true },
        'other-site': { domainPatterns: ['||other.example^'], block: true },
        'blocked-site-links': { domainPatterns: ['||blocked.example^'], rules: ['trackme'] }
      }
    });
    await addon.reloadOwnRules();
    try {
      const page = 'https://blocked.example/page?id=1&trackme=2';
      const run = (url, tabId, type = 'main_frame') => addon.traceRequestForTest({ url, tabId, type });
      assert.equal(run(page, 7).blocked, true);
      const ask = (...args) => addon.LinkumoriRequests.answer({ linkumori: 'openBlockedSite', args });
      assert.equal((await ask(7, 'not an address')).value, false);
      assert.equal((await ask(7, page)).value, true);
      assert.equal(run(page, 7).blocked, false);
      assert.equal(run(page, 7).output, 'https://blocked.example/page?id=1', 'its links are still cleaned');
      assert.equal(run('https://www.blocked.example/', 7).blocked, false, 'subdomains belong to the site');
      assert.equal(run('https://blocked.example/style.css', 7, 'stylesheet').blocked, false);
      assert.equal(run(page, 8).blocked, true, 'other tabs still block it');
      assert.equal(run('https://other.example/', 7).blocked, true, 'other sites stay blocked');
      assert.equal(run('https://notblocked.example/', 7).blocked, false);
    } finally {
      await set('custom_rules', { providers: {} });
      await addon.reloadOwnRules();
    }
  });
  await check('cleaning needs only the current privacy policy and the age confirmation', async () => {
    const context = {};
    context.globalThis = context;
    for (const file of ['src/shared/linkumori_consent_config.js', 'src/shared/linkumori_consent_state.js'])
      vm.runInNewContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), context);
    const state = context.LinkumoriConsentState;
    const { policyVersion } = state.currentVersions();
    const accepted = (acceptedPolicyVersion, adultAccepted) =>
      state.isCurrentAcceptance({ acceptedPolicyVersion, adultAccepted });
    assert.equal(accepted(undefined, true), false, 'never accepted');
    assert.equal(accepted(policyVersion - 1, true), false, 'an older policy');
    assert.equal(accepted(policyVersion, false), false, 'without the age confirmation');
    assert.equal(accepted(policyVersion, true), true, 'the current policy');
  });
  await check('URLs without parameters skip only the providers that need parameters', async () => {
    const actsOnlyOnParams = addon.LinkumoriProviderCleaner.actsOnlyOnParams;
    const redirectionBefore = addon.liveSettings.redirectionEnabled;
    const providers = {
      fields: { domainPatterns: ['||fields.example^'], rules: ['utm_source'] },
      blocks: { domainPatterns: ['||blocks.example^'], block: true },
      raws: { domainPatterns: ['||raws.example^'], rawRules: ['/ref=[^/?#]*'] },
      redirects: {
        domainPatterns: ['||redirects.example^'],
        redirections: ['^https?:\\/\\/redirects\\.example\\/(https?:\\/\\/.+)$']
      }
    };
    const run = url => addon.traceRequestForTest({ url, type: 'main_frame', tabId: -1 });
    try {
      await set('redirectionEnabled', true);
      await set('custom_rules', { providers });
      await addon.reloadOwnRules();
      const skipped = name => actsOnlyOnParams(addon.providers.find(provider => provider.name === name));
      assert.equal(skipped('fields'), true);
      for (const name of ['blocks', 'raws', 'redirects']) assert.equal(skipped(name), false, name);
      assert.equal(run('https://fields.example/a').changed, false);
      assert.equal(run('https://fields.example/a?utm_source=x&id=1').output, 'https://fields.example/a?id=1');
      assert.equal(run('https://fields.example/a#utm_source=x').output, 'https://fields.example/a');
      assert.equal(run('https://blocks.example/a').blocked, true);
      assert.equal(run('https://raws.example/a/ref=abc').output, 'https://raws.example/a');
      assert.equal(run('https://redirects.example/https://target.example/a').output, 'https://target.example/a');
    } finally {
      await set('redirectionEnabled', redirectionBefore);
      await set('custom_rules', { providers: {} });
      await addon.reloadOwnRules();
    }
  });
  console.log(`${passed} runtime bug regression checks passed`);
}

main().then(
  () => process.exit(0),
  error => {
    console.error(error);
    process.exit(1);
  }
);

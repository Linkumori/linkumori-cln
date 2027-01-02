<div align="center">

<img src="ui/img/linkumori_icons.svg" width="128" height="128" alt="Linkumori logo">

# Linkumori

**Your links, minus the trackers.**

A Firefox extension that removes tracking parameters from URLs before the request leaves your browser.

![Firefox 140+](https://img.shields.io/badge/Firefox-140%2B-FF7139?logo=firefoxbrowser&logoColor=white)
[![Regression tests](https://github.com/Linkumori/linkumori-cln/actions/workflows/regression-tests.yml/badge.svg)](https://github.com/Linkumori/linkumori-cln/actions/workflows/regression-tests.yml)
[![License: Logical Short License](https://img.shields.io/badge/license-Logical--Short--License-blue)](LICENSE)
![Manifest V3](https://img.shields.io/badge/manifest-V3-8A2BE2)
![Telemetry: none](https://img.shields.io/badge/telemetry-none-success)

[Install](#install) · [Features](#features) · [Privacy](#privacy) · [Rules](#rules) · [Development](#development) · [Contributing](#contributing)

</div>

```diff
- https://www.amazon.com/dp/exampleProduct?__mk_de_DE=%C3%85M%C3%85%C5%BD%C3%95%C3%91&keywords=tea
+ https://www.amazon.com/dp/exampleProduct
```

- **Automatic.** Accept the privacy policy once, and Linkumori cleans URLs in the background.
- **Private.** All cleaning happens on your device, with no telemetry or analytics.
- **Adjustable.** If a site breaks, whitelist it, pause cleaning or switch off the one rule responsible.

## Install

Linkumori needs **Firefox 140 or later**. It is not on Firefox Add-ons yet and there are no signed builds, so for now you run it from source:

1. Download the code:

   ```bash
   git clone https://github.com/Linkumori/linkumori-cln.git
   ```

2. Open `about:debugging#/runtime/this-firefox` in Firefox.
3. Choose **Load Temporary Add-on…** and pick `manifest.json` from the downloaded folder.
4. Read and accept the privacy policy on the page that opens. Cleaning starts after that.

> [!NOTE]
> Firefox removes temporary add-ons when it closes, so you need to load Linkumori again after a restart. The zip files under [Releases](https://github.com/Linkumori/linkumori-cln/releases/) are the unsigned packages sent to Mozilla, and they have the same limit.

## Features

### Cleaning and blocking

**On by default**

- Removes tracking parameters from every request
- Blocks requests to domains that a rule marks as tracking
- Blocks link-tracking pings (`ping` and `beacon`, hyperlink auditing)
- Cleans URLs that a page changes with the History API
- Uncloaks CNAME trackers with Firefox's local DNS API
- Skips localhost and private network addresses
- Adds *Copy clean link* to the context menu

**Opt-in**

- Skip tracking middlemen and go straight to the destination
- Replace ETag headers so they can't identify you
- Stop Google and Yandex rewriting search result links
- Keep referral and affiliate parameters

### When a site breaks

- **Whitelist** a domain everywhere, only from History API cleaning, or only in the current tab.
- **Pause** cleaning for a while or until the browser restarts.
- **Troubleshoot** a tab: record what Linkumori changed and narrow the problem down to the rule that caused it.
- **Disable** single rules or whole providers, and restore them any time.

Changes to settings and rules take effect at once, without restarting the add-on.

### When links are not cleaned

If the Link Cleaner in the settings cleans a link but opening it does not, another add-on is probably handling the request first.

Some add-ons redirect links with the browser's `declarativeNetRequest` rules. When such a rule matches a request, the browser ignores Linkumori's answer, even if the rule changes nothing. **[CleanURL](https://addons.mozilla.org/en-US/firefox/addon/clean-url/)** 1.0.16 has a rule like this for every link with a `?`, so Linkumori can't clean those links while CleanURL is on.

Linkumori is a Manifest V3 add-on that uses blocking `webRequest`, so don't use it alongside link cleaners or redirectors built on `declarativeNetRequest`. Turn them off in `about:addons`, then open the link again.

### Tools and interface

- A cleaning tool for pasting many URLs at once
- A per-tab badge with the number of changes, plus statistics
- An activity log with live updates, search, charts and export (off by default)
- Light and dark themes that can follow your system, and up to 12 custom themes
- Accessibility tools on every page

The interface is in English. [Translations are welcome](#contributing).

<details>
<summary><strong>Advanced rule controls</strong></summary>

- **Custom rules:** write your own providers in an editor with a test lab and a run-order view. They take priority over built-in and remote rules.
- **Filters:** use `$removeparam` with `@@` exceptions, and `$rawrule` for path rules.
- **Default request types:** choose in Feature Settings which requests rules run on, only where they don't name any or for every rule.
- **One value for many rules:** set request types, exceptions and more once on a provider, in the editor's Rule options tab, instead of in every rule.
- **Multiple remote sources:** load and merge several remote rule files. If a server is slow or down, the last verified copy keeps working and the settings show why the download failed.
- **Remote capabilities:** a remote file can only strip, rewrite and except until you accept its redirect and block rules, per source.
- **Remote patches:** a remote file can replace rules by id with a `patches` list.
- **Overload mode:** merge built-in and remote rules, patch the built-in rules from remote files, or both, before your custom rules apply.
- **Rules audit and regression pages:** inspect the loaded rules and check them against a test suite.

</details>

## Privacy

**No telemetry. No analytics. No usage data.**

- **Local cleaning:** all URL cleaning happens inside the extension.
- **Local logs:** the activity log is off by default and stays on your device. Troubleshooter recordings live in session storage and end with the browser session.
- **Remote rules are off by default:** turning them on, or changing their addresses, asks you to confirm and to read the privacy policy and licence first.
- **Verified downloads:** every remote rule file must come with a SHA-256 hash file. If the hash doesn't match, the download is refused and the last verified copy stays in use.

> [!WARNING]
> **Remote rules are for advanced users who run their own infrastructure, physical and virtual, end to end.** If you don't run your own server, leave this feature off.
>
> With remote rules on, your browser sends requests to the endpoint you configure. Whoever controls that server, and the hardware under it, can see your IP address, when you connected and how often.
>
> If you run your own endpoint, you decide what gets logged and when updates go out, and no third party sees the traffic. A local network address also works and keeps the rule list entirely inside your network.

Read more: [Extension privacy policy](privacy.md) · [CLI privacy policy](docs/legal/cli-privacy-policy.md) · [Permissions](docs/runtime-architecture.md#permissions) · [Security policy](SECURITY.md)

## Rules

Bundled, remote and custom rules all use one format, **CLN 1.0**, written as JSON or YAML. The built-in rules are built from [Linkumori-Rulesets](https://github.com/Linkumori/Linkumori-Rulesets); see [NOTICE.txt](NOTICE.txt).

| To… | Read |
|---|---|
| Look up the syntax on one page | [CLN 1.0 syntax summary](docs/cln-syntax-summary.md) |
| Learn to write rules, from beginner examples to the full reference | [Rules guide and CLN 1.0 reference](docs/filter-syntax.md) |
| Edit and check CLN files in the browser, outside the extension | [Standalone rules editor](tools/rules-editor/README.md) |

## Development

You need **Node.js 18 or later**. The maintainer tools also need **Bun 1.2 or later**. To try a change, load the add-on as described under [Install](#install).

| Task | Command |
|---|---|
| Run every test (regression suites, runtime, UI and tooling checks) | `npm test` |
| Check the rules source | `node linkumori.js lint-rules data/linkumori-rules.yaml` |
| Update the Public Suffix List and build the rule JSON and LZ4 bundle | `node linkumori.js build` |
| List every CLI command | `node linkumori.js help` |
| Package the extension (needs `web-ext`) | `npm run package` |
| Format the JavaScript | `npm run format` |

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. The [runtime and development guide](docs/runtime-architecture.md) explains startup, rule loading, request cleaning and messaging, and [tests/README.md](tests/README.md) covers the test harness.

<details>
<summary><strong>Project layout</strong></summary>

```text
background.js        Background entry module
src/background/      Runs in the background page: engine, rule loading, settings, startup, …
src/pages/           Extension page controllers and page-only helpers
src/shared/          Used by more than one of background, pages and the CLI
src/content/         Scripts that run inside web pages (search link fix, copy helper)
ui/                  Pages (ui/html), stylesheets and images
data/                Rule source (CLN YAML) and the built JSON and LZ4 bundles
third-party/         Bundled third-party files: Public Suffix List and MFB Oldstyle font
_locales/            Interface texts (English)
linkumori.js         Rules CLI
```

</details>

<details>
<summary><strong>Releasing (maintainers)</strong></summary>

The [Build and Sign Extension](.github/workflows/build-and-sign.yml) workflow publishes releases. It can be run by maintainers and also runs every Sunday at 00:00 UTC.

It checks the Mozilla key, raises the version, builds the package and sends it to Firefox Add-ons. Only after Mozilla has accepted the upload does it push the release commits and create the GitHub release.

It needs three repository secrets:

- `WEB_EXT_API_KEY`
- `WEB_EXT_API_SECRET`
- `WEB_EXT_CHANNEL` (`listed` or `unlisted`)

</details>

## Contributing

- **Report a broken site or suggest a rule:** [open an issue](https://github.com/Linkumori/linkumori-cln/issues/new). Rule suggestions are especially welcome.
- **Translate:** translate the values in [`_locales/en/messages.json`](_locales/en/messages.json) and open a pull request that adds `_locales/{language-code}/messages.json`.
- **Write code:** start with [Development](#development).

## License

Linkumori is released under the [Logical Short License](LICENSE) (`Logical-Short-License`). You may use, change, share, sublicense and sell it, also as part of a larger work, and put your own terms on your changes or on your adapted version as a whole. Include the license and its Licensor notice in every copy or substantial part, and keep the notices, including the ones in `NOTICE.txt` that apply to what you share. You don't have to provide the source code.

Third-party parts keep their own licenses. See [COPYRIGHT.txt](COPYRIGHT.txt) and [NOTICE.txt](NOTICE.txt).

Release history is in the [changelog](CHANGELOG.md).
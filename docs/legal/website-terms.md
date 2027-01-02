# Website Terms of Use

**Last updated:** January 1, 2027

## Definitions

"**Site**" means the Linkumori website and every page and file served with it.

"**Linkumori**" means the Linkumori browser extension.

"**GitHub**" means GitHub, Inc. and its parent companies, subsidiaries, affiliates, and any successors or assigns, together with any service provider, platform, or entity that hosts, operates, or takes over the GitHub Pages service or this site's hosting.

"**We**", "**us**", and "**our**" mean the owner of this site.

## Acceptance

By using the site you agree to these terms. If you do not agree, do not use the site.

## What the site is

The site describes Linkumori and publishes the CLN 1.0 rule format, its reference, and a description of how Linkumori works inside the browser. It is made automatically from the documentation in the Linkumori repository and is provided for information only. Its screenshots and descriptions may differ from the version you use and may be out of date; the documents in the repository and the add-on itself are the current reference.

Linkumori is distributed separately. Its use is governed by its own license and [privacy policy](../../privacy.md), not by these terms. Nothing in these terms changes the license of Linkumori or of its source code.

## Tools on the site

The URL cleaning demo, the run-order calculator, the source explorer, the rules editor and the filter list converter run entirely in your browser. They use parts of the add-on's code, but they are simplified tools: their results may differ from what Linkumori does, and you should not rely on them for any purpose. Check a rule file you made or converted before you use or share it, for example with `node linkumori.js lint-rules`.

## Content you fetch from other sites

The filter list converter fetches filter lists from addresses that you enter, and from addresses those lists name with `!#include`. Your browser makes these requests directly. We do not choose, host, review, check, or endorse those addresses, the sites behind them, or anything they return.

You are solely responsible for:

- the addresses you enter and the sites you fetch from;
- having the right to fetch, convert, use, and share each list, and following its license, including crediting its authors when you share a converted file;
- anything you do with the converted rule file, including loading it into Linkumori or any other software.

We are not responsible or liable for any content fetched from another site, including its accuracy, legality, safety, availability, or license, or for any harm, loss, or claim that results from fetching, converting, or using it. A fetched list is treated as plain text and is never run as code, but you should still only fetch lists from sources you trust.

## Licenses

Unless a file or this section says otherwise, the site's code and text are licensed under the [Logical Short License](../../LICENSE), the license of the Linkumori repository they are built from.

Some parts of the site are under other licenses or have a notice of their own:

| Component | Files | License |
| --- | --- | --- |
| MFB Oldstyle typeface | `assets/mfb-oldstyle.woff2` | CC0 1.0 Universal. See `assets/mfb-oldstyle-COPYING.txt` |
| YAML parser and serializer (`yaml` 2.8.0) | `assets/yaml.js` | ISC License. Copyright © Eemeli Aro. See [LICENSE-yaml](../../tools/rules-editor/yaml-src/LICENSE-yaml) |
| Linkumori icons | `assets/icon.svg`, `assets/logo.svg`, `assets/icon-32.png`, `assets/apple-touch-icon.png`, `editor/linkumori_ui_icons.js` | Logical Short License. See the repository's [NOTICE.txt](../../NOTICE.txt) |
| Built-in rules | `data/linkumori-rules.yaml`, `data/linkumori-rules.json` | Logical Short License. See the repository's [NOTICE.txt](../../NOTICE.txt) |

The diagrams are drawn by the site's own build script from the Mermaid source in each document; they are under the same license as the page they appear on. Third-party notices for the code the site uses are in the repository's [NOTICE.txt](../../NOTICE.txt).

## Trademarks

Firefox is a trademark of the Mozilla Foundation. The site is not affiliated with or endorsed by Mozilla or GitHub.

## Hosting by GitHub

The site is hosted on GitHub Pages. Your use of GitHub's service is also subject to the [GitHub Terms of Service](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service). How GitHub handles information from your visit is described in the [website privacy policy](website-privacy-policy.md).

## Links to other sites

The site links to sites we do not control, including GitHub, and its converter can fetch content from sites you choose. We are not responsible for their content, availability, or practices.

## No warranty

The site and everything on it are provided "as is" and "as available", without warranty of any kind, express or implied, including warranties of accuracy, merchantability, fitness for a particular purpose, and non-infringement. We do not warrant that the site will be available, error-free, or free of harmful components.

## Limitation of liability

To the fullest extent permitted by law, we are not liable for any direct, indirect, incidental, special, consequential, or exemplary damages, or any loss of data, use, or profit, arising out of or related to your use of, or inability to use, the site, even if we have been advised of the possibility of such damages.

## Changes to these terms

We reserve the right to change these terms at any time, for any reason, without prior notice. Changes take effect when posted on this page. Your continued use of the site means you accept the updated terms.

## Contact

Questions about these terms can be raised by [opening an issue](https://github.com/Linkumori/linkumori-cln/issues/new) on GitHub.

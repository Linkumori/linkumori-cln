# Linkumori CLI — Privacy Policy

**Last Updated:** January 1, 2027

This policy describes the data handling of `linkumori.js` and the build, packaging,
documentation, Git, and release scripts supplied with Linkumori 1.0.0. The
[extension privacy policy](../../privacy.md) separately describes the installed
browser extension.

---

## Data Collection and Local Processing

The supplied scripts do not include telemetry, analytics, or background reporting
to a Linkumori-operated service. Local rule and documentation commands read project
files or paths you supply and write their results locally. They do not read your
browser profile, browsing history, or installed extension settings.

Local processing can still involve personal information already present in those
inputs, such as URLs in rule files, contributor names and email addresses in Git
metadata, commit messages, and file paths. Generated documents and console output
can contain information from those inputs. Public Suffix List downloads, release
uploads, remote Git operations, and hosted workflows use the network as described
below.

---

## Local Commands and Generated Files

The current commands perform the following operations. Those that also use the
network say so:

| Command or script | Information read and output produced |
| --- | --- |
| `node linkumori.js` or `node linkumori.js build` | Tries to download the latest Public Suffix List into `third-party/public_suffix_list.dat` (uses the network). Then validates `data/linkumori-rules.yaml`, writes out request types and short filters, and writes `data/linkumori-rules.json` and `data/linkumori-rules-min.json.lz4`. |
| `lint-rules [file]` | Reads a local YAML, JSON, or LZ4 rule file and prints validation diagnostics. |
| `yaml-to-json [in] [out]` / `json-to-yaml [in] [out]` | Reads and validates a local rule file, writes out request types and short filters, and writes the requested output file. |
| `show-rule <text> [file]` | Reads a local rule file and prints matching rule entries. |
| `update-psl` | Only tries to download the latest Public Suffix List into `third-party/public_suffix_list.dat` (uses the network). |
| `commit-history` | Reads local Git history and writes `COMMIT_HISTORY.md`, including file paths, author names, commit dates, hashes, and subjects. |
| `npm run changelog:auto` / `bun run changelog:auto` | Reads local Git history, tags, and configuration to generate `CHANGELOG.md`. Author email addresses are processed for bot detection; commit text, dates, and hashes can appear in the output. |
| `node scripts/build-license.js` | Reads `Template.txt` and local licence texts and writes `COPYRIGHT.txt`. |
| `npm run package` / `bun run package` | Runs `node linkumori.js build`, including its Public Suffix List download (uses the network), then invokes the installed `web-ext build` command to write an extension ZIP under `web-ext-artifacts/`. |
| `npm run screenshots` / `bun run screenshots` | Starts the installed Firefox headless in a temporary profile, installs the add-on from the local folder for that session, and writes pictures to `docs/screenshots/` (and with `--store`, to `web-ext-artifacts/store-screenshots/`). The made-up `*.example` websites in the pictures are served on your own computer (127.0.0.1) with a temporary self-signed certificate made by the installed `openssl` command; certificate checks are switched off only in that profile. Firefox's other web traffic goes to a closed local port. The profile and temporary files are deleted afterwards. |
| `npm run docs:pdf` / `bun run docs:pdf` | Reads `docs/ui-screenshots.md`, `docs/cln-syntax-summary.md`, `docs/filter-syntax.md` and the pictures, and has the installed Firefox, started headless in a temporary profile whose web traffic goes to a closed local port, print them to `docs/linkumori-interface-and-cln.pdf`. The profile and temporary files are deleted afterwards. |
| `npm run website` / `bun run website` | Reads the documents, the screenshots, the built-in rules, the font and logo files and the scripts the site's tools run, and writes a static website to `site/` (or the folder given with `--out`, which it replaces only if it made it). It does not use the network. The pages it writes load nothing from other servers; only the converter page fetches the filter lists a visitor gives it the address of. With `--images` it also starts the Firefox installed on your computer with a new, empty profile to draw `docs/website/og-image.png` from local files, then deletes the profile. |
| `npm test` / `bun run test` | Runs the repository's local test suite and prints results and diagnostics. |

`build`, `update-psl`, and packaging request the Public Suffix List from
publicsuffix.org. The other rule CLI commands, the documentation generators, and the
screenshot, PDF and website tools do not issue network requests. The history and changelog generator may read a
configured Git remote URL to create links in the output; reading that local
configuration does not contact the remote.

Packaging uses the exclusions in [`.build-ignore`](../../.build-ignore) and passes
`--no-config-discovery` to `web-ext`. It does not invoke the Mozilla uploader.
`web-ext` is an external dependency; its behavior depends on the installed version
and applicable settings. See the
[`web-ext build` documentation](https://extensionworkshop.com/documentation/develop/web-ext-command-reference/#web-ext-build).

---

## Rules, Public Suffix List, and URL Configuration

The build uses the existing local CLN YAML source. It does not clone or download
the Linkumori-Rulesets repository, convert DNR rules, or download and merge older
rule sources.

Each build, and the `update-psl` command, reads the list address from
`data/url-config.json` (by default
`https://publicsuffix.org/list/public_suffix_list.dat`) and tries to download the
latest Public Suffix List, up to three times. The request is an ordinary download
of that file. It contains no rule files, URLs you have supplied, Git information,
or credentials.

If the download succeeds and looks complete, it replaces
`third-party/public_suffix_list.dat`, which is then included in the extension package.
Otherwise the command prints a warning and keeps the bundled copy. There is no
prompt before the download. To build the rule JSON without it, run
`node linkumori.js yaml-to-json`; to prevent it in a full build, disconnect from
the network first. The installed extension does not download this list; it uses the
copy in its package.

---

## Network Actions and Recipients

The following actions can communicate with external services:

| Action | Recipient and information involved |
| --- | --- |
| Installing dependencies or development tools, including commands using `npx` | The configured package registries and download hosts may receive package requests and normal connection information. This is handled by the package manager or installer. |
| Running `node linkumori.js` (or `build`), `update-psl`, or `npm run package` / `bun run package` | publicsuffix.org, or the address set in `data/url-config.json`, receives a request for the Public Suffix List and normal connection information. |
| Running `scripts/amo-upload.js` | Mozilla Add-ons receives the extension ZIP, channel, add-on identifier, authentication token, release notes, and a separate source archive, and for a new add-on also its name, summary, page address, category, and licence, as described below. With `--check`, it receives only the add-on identifier and authentication token. |
| Selecting push, pull, or remote branch deletion in `scripts/git-workflow.js` | The selected Git remote receives the relevant Git requests. Pushes can send committed files and author/committer metadata. Git and its configured credential helpers handle authentication. |
| Running the supplied GitHub Actions workflows | GitHub hosts the checkout, execution, logs, and uploaded artifacts. The release workflow also downloads the Public Suffix List while packaging, pushes commits, creates a GitHub release, and invokes the Mozilla uploader. |

Network recipients may receive normal connection information, including the
connecting IP address and request timing. Their handling of submitted data is
governed by their own policies, including
[Mozilla's website privacy notice](https://www.mozilla.org/en-US/privacy/websites/)
and the
[GitHub privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

---

## Mozilla Submission and Credentials

The separate [Mozilla uploader](../../scripts/amo-upload.js) uses HTTPS requests
directly to the Mozilla Add-ons v5 API on `addons.mozilla.org`. It does not call
`web-ext sign`.

When invoked with the required environment variables, the uploader:

1. Reads `manifest.json` and selects a prebuilt ZIP in `web-ext-artifacts/` whose
   filename ends with `-<manifest-version>.zip`.
2. Reads that version's release notes from `CHANGELOG.md`, and asks Mozilla for
   the account the credentials belong to and whether the add-on exists. The
   account details are used only for that check and are not stored or printed.
3. Uploads the ZIP and selected channel to Mozilla, and polls for validation
   results.
4. Creates an add-on version using the upload identifier, release notes, and the
   Logical Short License text. If Mozilla does not have the add-on yet, creates it
   with that version, its name and summary from `manifest.json`, a page address,
   and a category.
5. Creates `source-code.zip` with `git archive --format=zip HEAD` and uploads it
   separately as source code for that version.

With `--check`, the uploader only does the two lookups in step 2 and then stops.

The source archive contains files from the committed `HEAD` tree. The extension
package's `.build-ignore` exclusions do **not** apply to this archive. Review the
committed files and release notes before submission. The script attempts to
remove `source-code.zip` in a `finally` block after the source upload step; the
extension ZIP and other local build outputs remain.

The uploader reads these environment variables:

- `WEB_EXT_API_KEY`: the Mozilla API key, included as the issuer in an
  authentication token.
- `WEB_EXT_API_SECRET`: the secret used locally to sign that token.
- `WEB_EXT_CHANNEL`: the requested distribution channel.

It creates a JWT in memory with a random identifier, issue time, and 60-second
expiry, signs it using HMAC-SHA256, and sends it in the request's `Authorization`
header. The raw API secret is not included in the request. This follows
[Mozilla's API authentication scheme](https://mozilla.github.io/addons-server/topics/api/auth.html).

The script does not write a credential configuration file or explicitly print the
API key or secret. It does print the add-on identifier, version, channel, artifact
path, release notes, upload/version identifiers, progress, and error responses
from Mozilla. Those details can therefore appear in terminal or CI logs. The
release workflow supplies the environment values through GitHub Actions secrets.

Mozilla handles submission processing, review, and signing. Local packaging alone
does not submit the extension. Deleting a local archive does not withdraw data
already sent to Mozilla.

---

## Hosted Workflows and Retention

The release workflow can run on its configured schedule or by manual dispatch on
`main`. It installs tools, builds the package, commits and pushes release files,
generates history and changelog documents, submits to Mozilla, uploads artifacts
to GitHub, and creates a GitHub release. The regression workflow installs
dependencies and runs tests and rule validation. The commit-history workflow
generates and pushes `COMMIT_HISTORY.md` only when it is started by hand.

Local rule outputs, generated documents, and extension ZIPs remain until you
replace or delete them. Terminal history, redirected output, and CI logs may
retain command details or diagnostics according to your environment. Remote
submissions, releases, artifacts, and logs follow the recipient's retention rules
and the repository's configured settings; these scripts do not impose a separate
remote deletion schedule.

---

## Your Control

You choose which local inputs to process, which tools to install, which Git remote
to use, whether to run a command that downloads the Public Suffix List, and
whether to run the uploader or enable hosted workflows. Review generated
documents, extension packages, source archives, and release notes before sharing
them. You can delete local outputs and use the relevant service's controls
to manage credentials, releases, artifacts, or submissions already held there.

---

## Scope and Policy Updates

This policy describes the supplied repository scripts. Modified scripts,
repackaged versions, and external tools may behave differently. The policy may be
updated as those scripts change; the "Last Updated" date records the revision.

---

## Related Documents and Implementation

- [Build and contribution instructions](../../CONTRIBUTING.md)
- [Rule syntax](../filter-syntax.md)
- [Runtime architecture](../runtime-architecture.md)
- [Extension privacy policy](../../privacy.md)
- [Notices](../../NOTICE.txt) and [licences](../../COPYRIGHT.txt)
- [Rule CLI](../../linkumori.js), [packaging script](../../scripts/build-extension.js),
  and [Mozilla uploader](../../scripts/amo-upload.js)
- [Release workflow](../../.github/workflows/build-and-sign.yml)

---

## Applicability & Licences

This policy applies to the fullest extent permitted by law and must remain compatible with the software licence. If any conflict exists between this policy and the software licence, the licence prevails.

All first-party and third-party licences applicable to this CLI or its components remain in full effect and are not superseded or waived by this policy.

---

## Disclaimer of Warranty

THIS CLI TOOL IS PROVIDED "AS IS." ALL EXPRESS OR IMPLIED WARRANTIES — INCLUDING MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE — ARE DISCLAIMED. THE DEVELOPER AND CONTRIBUTORS ARE NOT LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING LOSS OF DATA, LOSS OF USE, OR BUSINESS INTERRUPTION) ARISING FROM USE OF THIS TOOL, EVEN IF WARNED OF THE POSSIBILITY.

This disclaimer applies to the fullest extent permitted by law.

---

## Translations

This policy is written in English. If any translation conflicts with the English version, English prevails, subject to local law.

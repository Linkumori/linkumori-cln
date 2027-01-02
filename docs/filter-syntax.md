# Linkumori rules guide and CLN 1.0 reference

Linkumori CLN (Clean Link Notation) describes which URLs a provider handles and
which parameters or URL text it removes, rewrites, or redirects. The extension
loads JSON. The CLI also accepts YAML and exports the same data model as JSON
and the compressed runtime bundle.

Use this document for rule authoring, exact matching and processing behavior,
YAML examples, and validation. For source loading, settings, permissions and
accessibility, see the [runtime and development guide](runtime-architecture.md).
The [CLI privacy policy](legal/cli-privacy-policy.md) covers the command-line tool.
For a one-page overview of the format, see the [CLN 1.0 syntax summary](cln-syntax-summary.md).

- [Quick start](#quick-start), [file structure](#file-structure) and [the written form](#written-form)
- [Provider fields](#provider-fields) and [patterns](#patterns)
- [Parameter rules](#rules--referral), [filters](#removeparam-filters),
  [raw rules](#rawrules) and [exceptions](#exceptions)
- [Redirects](#redirects): [`redirections`](#redirections),
  [`paramRedirects`](#paramredirects) and [what a target must be](#redirect-targets)
- [Rule objects](#rule-objects), [preprocessors](#preprocessors), [one value for many rules](#one-value-for-many-rules)
  and [short filters](#shortfilters)
- [Processing order](#processing-order), [capabilities](#remote-file-capabilities),
  and [patches](#rule-patches)
- [Writing CLN in YAML](#writing-cln-in-yaml) and [validation](#validation-and-testing)

## Quick start

~~~json
{
  "cln": "1.0",
  "providers": {
    "shop": {
      "domainPatterns": ["||shop.example^"],
      "rules": ["utm_source", "utm_medium", "fbclid"]
    }
  }
}
~~~

This example says: “When a URL is for `shop.example` or one of its subdomains,
remove the `utm_source`, `utm_medium` and `fbclid` parameters.”

For example:

~~~text
Before: https://shop.example/item?color=blue&utm_source=email&fbclid=abc
After:  https://shop.example/item?color=blue
~~~

The address still has `color=blue` because the rules do not mention it.

## How to read the file

Think of the file as a set of website groups. Each group is called a
**provider**.

~~~text
Rule file
└── providers
    └── shop                    A name for this group; choose any name
        ├── domainPatterns      Which websites it applies to
        └── rules               Which URL parameters to remove
~~~

| Part | What it means |
| --- | --- |
| `cln` | The Linkumori format version. `"1.0"` is the current value, and every rule file must have it. |
| `providers` | The required object containing the rule groups. |
| `shop` | A label for this provider. You can choose a descriptive name. |
| `domainPatterns` | The websites Linkumori should check. |
| `rules` | The URL parameters Linkumori should remove on those websites. |

## JSON basics

- Put double quotes around property names and text values.
- Separate items with commas, but do not put a comma after the final item.
- Keep `providers` at the top level, and put each provider's options inside its braces.
- The format version key is `cln`, not `version`.

For example, this is a valid rules list:

~~~json
"rules": ["utm_source", "fbclid"]
~~~

This version is missing the comma between its items:

~~~json
"rules": ["utm_source" "fbclid"]
~~~

## File structure

A rule file is one object. Its `cln` marker is required and must be the string
`"1.0"`; a file without it, or with any other value, is rejected. Use `cln` for
the format marker and `metadata.version` for a rule list's own version.

| Top-level field | Meaning |
| --- | --- |
| `cln` | Required format marker: `"1.0"`. |
| `providers` | Object mapping provider names to provider definitions. Required for ordinary bundled and custom rule files. |
| `metadata` | Optional descriptive metadata for the rule file. |
| `resourceTypes` | Optional: the request types of every rule that sets none itself (§One value for many rules). Source files only. |
| `shortFilters` | Optional: `$removeparam` filters are written without `$removeparam=` (§shortFilters). Source files only. |
| `patches` | Optional remote replacements for existing rules; a patch-only remote file can omit `providers`. |

JSON and YAML use the same field names and data types. Rule list order matters;
property order does not replace an explicit rule list.

### Written form

The extension reads a rule file as it is written and converts nothing. Every
field has one spelling and one shape, and a file that uses another is rejected
as a whole, wherever it comes from (built-in, remote, imported in the custom
rules editor), with the same message from `lint-rules`:

| Rule | Instead of |
| --- | --- |
| `cln` is present and `"1.0"` | leaving it out |
| `domainPatterns`, `hostHints`, `methods`, `resourceTypes` and every rule list are lists, even for one entry | `"domainPatterns": "\|\|shop.example^"` |
| A provider has only the fields in §Provider fields; its request types are `resourceTypes`, as on a rule | any other field |
| For the default request types, leave `resourceTypes` out | `"resourceTypes": "all"` or `["all"]` |
| A preprocessor step on every value: leave `inputs` out | `"inputs": "all"` |
| A remote file is written out: no top-level `resourceTypes` and no `shortFilters`, so each rule carries its own request types and every filter is written in full | a remote file with one of them |

A top-level `resourceTypes`, `shortFilters` and YAML are for writing a source file. The CLI turns
such a file into the written form (`node linkumori.js yaml-to-json`, or `build`
for the built-in rules), and that output is what a remote server publishes.
`node linkumori.js lint-rules file.json --remote` checks a file as the extension
checks a remote one.

Custom rules are not a file: the custom rules editor saves them without `cln`.
They cannot have
`shortFilters` or a top-level `resourceTypes`: importing a source file that uses
them writes them out.
Everything else about them follows the rules above; custom rules in another
shape are not loaded, and an export in another shape is not imported.

## Provider fields

| Field | What it holds |
| --- | --- |
| `domainPatterns` | which URLs this provider handles — an array of patterns, even for one (§Patterns below). Use this or `regexPattern`, never both. Example: `"domainPatterns": ["\|\|amazon.*^"]` |
| `regexPattern` | does the same job as `domainPatterns`, but as one regex string tested against the full URL, case-insensitive. Example: `"regexPattern": "^https?:\\/\\/(?:[a-z0-9-]+\\.)*?google\\."` |
| `hostHints` | only meaningful alongside `regexPattern` — an array of `\|\|host^`-style hints so the engine only checks this provider against matching hosts, instead of testing the regex on every URL. Example: `"hostHints": ["\|\|google.com^"]` |
| `rules` | array of query/fragment parameters to strip. Example: `"rules": ["utm_source", "fbclid"]` |
| `referral` | same entry syntax as `rules`, but this array only runs while the person has *not* turned on "keep referral marketing parameters" in settings. Example: `"referral": ["ref", "tag"]` |
| `rawRules` | array of regexes run against the whole URL string; every match is deleted outright. Example: `"rawRules": ["\\/ref=[^/?]*"]` |
| `exceptions` | array of URLs (regex or domain pattern) this provider leaves completely alone — none of its other fields run when one matches. Example: `"exceptions": ["\|\|accounts.google.com^"]` |
| `redirections` | array sending matching requests to a different URL instead of editing them. Example: `"redirections": ["\|\|go.example.com^$redirect=https://example.com/"]` |
| `paramRedirects` | array naming a parameter whose own value becomes the new URL — used for "click-through" redirect links. Example: `"paramRedirects": ["redirect", "continue_url"]` |
| `block` | boolean; `true` blocks every request this provider matches outright (a full domain/URL block, not just parameter stripping) |
| `redirectTab` | boolean; `true` means a redirect on a page load (`main_frame`) navigates the whole browser tab, not just the underlying network request |
| `methods` | array restricting this provider to specific HTTP methods. Example: `"methods": ["GET"]` |
| `resourceTypes` | array restricting this provider to specific request types, with the same names as a rule's `resourceTypes`. Example: `"resourceTypes": ["main_frame", "xmlhttprequest"]`. Left out, the provider handles every request type |
| `cleanHistory` | boolean, default `true`; `false` makes rules skip same-page URL changes made via the History API (`pushState`/`replaceState`) unless a rule explicitly opts in. Ordinary network requests still apply |
| `active` | boolean; `false` disables the entire provider without deleting it from the file |

## Patterns

Used in `domainPatterns`, and in front of `exceptions`, `redirections`, `$removeparam`, and raw rules.

| Pattern | Matches |
| --- | --- |
| `\|\|example.com^` | `example.com` and every subdomain |
| `\|\|example.*^` | `example` on any suffix — `.de`, `.co.uk`, … |
| `\|\|example.com^/path` | that host when the path starts with `/path` |
| `\|https://example.com/` | URLs starting with exactly this text |
| `\|https://`, `\|http://`, `\|http*://` | every URL with that scheme; `http*` is both `http` and `https` |
| `…\|` | URLs ending with exactly this text |
| `/regex/i` | the full URL as a regex; without `i` the match is case-sensitive |
| `example.com/path` (no leading `\|`) | contains this text anywhere |
| `*` | everything |

`^` means end-of-host or any separator (`/ ? :` or end of URL). `*` is a wildcard. A single `\|` needs a scheme after it (`\|https://…`) — for a domain you always want `\|\|`.

Patterns are matched by Linkumori's own URL matcher (the same syntax as uBlock Origin), with Linkumori's own readings kept:

- After `\|\|host`, the rest of the pattern must follow the host directly: `\|\|example.com^foo/` matches `example.com/foo/` but not `/xfoo/` or `/a/foo/`. A port is not skipped: `\|\|example.com/go` does not match `example.com:8080/go` (a host-only `\|\|example.com^` does).
- `^` right before `/` takes no character: `\|\|example.com^/path` is "that host, path starting with `/path`". (uBlock Origin reads it as a separator and then a `/`.)
- `\|\|example.com` with nothing after the host ends at the host, like `\|\|example.com^`: it does not match `example.com.evil.org`. "Nothing after the host" means only host characters, `*` and maybe a port: text such as `\|\|amazon.*&tag=` is matched as written, with nothing added after it.
- `\|\|www.amazon.` (a trailing dot) is a host that starts with those labels, as in uBlock Origin: it matches `www.amazon.de` and `www.amazon.co.uk` (and `www.amazon.example.com`), not `www.amazonx.de`.
- `\|\|example.*` is `example` on a public suffix, then the rest of the pattern right after it. The suffix comes from Linkumori's Public Suffix List; while it is still loading, the pattern is a plain wildcard (`example.` then anything).
- A `*` elsewhere in the host (`\|\|ipv6.example.com*/search?`) is a plain wildcard.
- Hosts written in Unicode (`\|\|bücher.example^`) are matched in their punycode form.

### Worked example

```
||smile.amazon.*^
```

| Piece | Meaning |
| --- | --- |
| `\|\|` | domain anchor — matches the host and every subdomain |
| `smile.amazon` | the literal label required |
| `.*` | any public suffix — `.com`, `.co.jp`, `.de`, … |
| `^` | end of host — nothing else may follow directly |

## rules / referral

Each entry removes a parameter, from the query (`?a=1`) or fragment (`#a=1`):

| Entry | Removes |
| --- | --- |
| `"utm_source"` | that exact parameter |
| `"utm_[a-z]+"` | any parameter whose whole name matches |
| `"$removeparam=fbclid"` | see below — lets you add domain/method/party limits |

Names are matched after percent-decoding, in the fragment as in the query, so `"utm_source"` also removes `#%75tm_source=x`. The same holds for `$removeparam` filters and their `@@` exceptions; the decoded name is tried first, then the name as written. A fragment name is left as written when it has no `=` (a page anchor such as `#section-2`), starts with `?`, doesn't decode, or still holds an escape after one decode. Only the matching uses the decoded name: the rest of the fragment keeps its original spelling.

To strip a parameter on only *some* of a provider's URLs, put a pattern in front of `$removeparam`:

```json
"rules": ["qid", "||amazon.de^$removeparam=tag"]
```

`referral` uses the exact same syntax, but only runs while the person hasn't turned on "keep referral marketing parameters."

## $removeparam filters

### Syntax

`[@@][pattern]$removeparam[=value][,modifier,modifier,…]`

Five pieces, four of them optional:

- **`@@`** (optional) — turns this into an *exception*: it keeps a parameter instead of removing it, rather than matching anything itself. See "Exceptions" below.
- **`pattern`** (optional) — a domain pattern (§Patterns) narrowing the filter to only some of the provider's URLs, e.g. `||amazon.de^`. Leave it out and the filter applies to every URL the provider already matches — it can only narrow, never widen, what the provider covers.
- **`$removeparam`** — the keyword itself; always required.
- **`=value`** (optional) — which parameter(s) to target. Leave it out entirely (just `$removeparam`) to remove *every* parameter.
- **`,modifier,modifier,…`** (optional) — comma-separated conditions narrowing *when* the filter fires. Every modifier listed must hold; there's no "or" between them.

### Value

The first character after `=` decides what's targeted:

| Value | Removes |
| --- | --- |
| *(nothing after `=`, or no `=` at all)* | every parameter |
| `~name` | every parameter *except* `name` |
| `/regex/i` | any parameter whose name — or `name=value` together — matches; add `i` for case-insensitive |
| `\|prefix` | any parameter whose name starts with `prefix` |
| `name` | just that one parameter, by exact name |
| `\~name`, `\\|name`, `\/name/` | the parameter with that exact name, `~`, `\|` or `/` included |

A backslash makes the next character literal, so any parameter name can be targeted:

| Value | Removes the parameter named |
| --- | --- |
| `\~foo` | `~foo` |
| `\\|foo` | `\|foo` |
| `\/foo/` | `/foo/` |
| `a\,b` | `a,b` — the comma doesn't start the modifier list |
| `\\foo` | `\foo` |

- **Only these five.** `\~`, `\|`, `\/`, `\,` and `\\` are the escapes in a name value; a backslash before any other character is a `lint-rules` error.
- **Regex values** keep the backslash's regex meaning. A comma after a backslash never starts the modifier list, in any value form.
- **Everywhere a value is read:** `rules`, `referral`, `paramRedirects` and `@@` entries.
- **In JSON** each backslash is written twice: `"$removeparam=\\~foo"`.

### Modifiers

Everything after the first comma — one comma-separated condition per modifier. Every modifier listed must hold; there's no "or" between them. `~` in front of a domain, method, or request-type value excludes it instead of requiring it. Opposite `*-party` modifiers can't be combined: `first-party` or `strict-first-party` together with `third-party` or `strict-third-party` is rejected. A plain and a strict modifier of the same side can be combined, and the narrower one decides.

| Modifier | Group | Meaning |
| --- | --- | --- |
| `domain=a.com\|~b.com` | Where from/to | the *page* that made the request must (or, with `~`, must not) be one of these — a `\|`-separated list, regex values allowed |
| `to=a.com\|~b.com` | Where from/to | the request's own *target* must (or must not) be one of these, independent of what page made it |
| `method=get\|~post` | Where from/to | the HTTP method must (or must not) be one of `get`, `head`, `options`, `post`, `put`, `patch`, `delete`, `connect` |
| `first-party` | Party | request target shares the page's *registrable* domain — `a.example.com` and `b.example.com` count as the same party |
| `third-party` | Party | request target has a *different* registrable domain than the page |
| `strict-first-party` | Party | request target is the *exact same hostname* as the page |
| `strict-third-party` | Party | request target is any different hostname than the page — even a subdomain counts as third-party here |
| `document` | Request type | the top-level page load itself |
| `subdocument` | Request type | an iframe's own document |
| `script` | Request type | a JavaScript file |
| `stylesheet` | Request type | a CSS file |
| `image` | Request type | an image file |
| `imageset` | Request type | one candidate of an `<img srcset>` set |
| `media` | Request type | an audio or video file |
| `font` | Request type | a web font file |
| `object` | Request type | embedded plugin content (`<object>`, `<embed>`) |
| `xmlhttprequest` | Request type | an XHR or `fetch()` call made by page script |
| `websocket` | Request type | a WebSocket connection |
| `ping` | Request type | a `navigator.sendBeacon()` or link-ping request |
| `other` | Request type | anything not covered by the types above |
| `match-case` | Misc | parameter-name comparison becomes case-sensitive (default: case-folded) |
| `clean-history=false` | Misc | this filter is skipped on same-page URL changes (`pushState`/`replaceState`), though it still applies to normal network requests. Accepts `true`/`false`, `1`/`0`, or `yes`/`no` |

Any request-type row above can be written with a leading `~` (e.g. `~xmlhttprequest`) to exclude that type instead of requiring it.

### Worked example

```
||example.com^$removeparam=sid,domain=~partner.com,method=get,third-party
```

| Piece | Meaning |
| --- | --- |
| `\|\|example.com^` | pattern — only on `example.com` |
| `$removeparam=sid` | value — strip the `sid` parameter |
| `domain=~partner.com` | modifier — but not when the page making the request is `partner.com` |
| `method=get` | modifier — and only for GET requests |
| `third-party` | modifier — and only when that page is a different registrable domain than `example.com` |

All four conditions must hold at once for `sid` to be stripped.

### Exceptions (`@@`)

A filter beginning with `@@` keeps the parameter instead of removing it — the pattern and modifiers work exactly the same way, they just flip the outcome:

```json
"rules": ["$removeparam=ref", "@@||github.com^$removeparam=ref"]
```

Here every provider-matched URL loses `ref`, except on `github.com`, where it's kept. An `@@` entry also reaches into *other* providers' filters when the request comes from a page this provider matches — handy for carving out one site from a site-wide rule defined elsewhere.

An `@@` entry isn't a step with a place in the run order — where you list it doesn't matter. For each parameter, the provider checks its `@@` entries first and its `$removeparam` filters second, and a matching `@@` entry keeps the parameter. It only guards against `$removeparam` filters: a plain `rules` entry such as `"ref"` still removes `ref` (use a rule object's `exceptions` for that), and raw rules have their own `@@…$rawrule=` entries. Its pattern and modifiers are checked against the URL as the provider received it at the start of the current cycle — before the provider's raw rules run — so an `@@` entry scoped to a path that a raw rule deletes still matches:

```json
"rawRules": ["\\/ref=[^/?]*"],
"rules": ["$removeparam=tag", "@@||shop.example^/ref=$removeparam=tag"]
```

For `https://shop.example/ref=abc?tag=1` the raw rule deletes `/ref=abc`, and `tag` is kept: the `@@` pattern is checked against the URL that still has `/ref=abc`.

## rawRules

Regexes run against the whole URL — every match gets deleted:

```json
"rawRules": ["\\/ref=[^/?]*"]
```

They run *before* `rules`, so they can strip things that aren't `name=value` pairs — like Amazon's `/ref=…` path segment. A raw rule can also carry a pattern and `$removeparam`-style options, with `rawrule=` last: `\|\|amazon.*^/dp/$rawrule=\\/ref=[^/?]*`. An `@@…$rawrule=` entry stops raw rules from running instead of matching anything itself. With nothing after `rawrule=` it stops every raw rule of the provider where its pattern matches; with a regex it stops the raw rules with that regex; as a rule object with a `targetId` it stops only the raw rule with that id or alias.

### Worked example

```
||amazon.*^/dp/$rawrule=\/ref=[^/?]*
```

| Piece | Meaning |
| --- | --- |
| `\|\|amazon.*^/dp/` | pattern — only on Amazon URLs whose path starts with `/dp/` |
| `$rawrule=` | switches this from a plain regex into a pattern-scoped one |
| `\/ref=[^/?]*` | the regex — deletes `/ref=` and everything after it, up to the next `/` or `?` |

## exceptions

Each entry is a regex against the full URL, or a domain pattern starting with `\|`:

```json
"exceptions": ["^https?:\\/\\/mail\\.google\\.com\\/mail\\/u\\/", "||accounts.google.com^"]
```

If the URL matches, none of the provider's rules run for that request.

### Worked example

```
^https?:\/\/mail\.google\.com\/mail\/u\/
```

| Piece | Meaning |
| --- | --- |
| `^https?:\/\/` | start of the URL, http or https |
| `mail\.google\.com` | the literal host |
| `\/mail\/u\/` | the literal path prefix that must follow |

Any URL matching this stops the whole provider — Gmail keeps its tracking-looking parameters intact.

## Redirects

A redirect sends the request to another URL instead of cleaning it. A provider has two lists for them:

| List | Target |
| --- | --- |
| [`redirections`](#redirections) | what a regex captures (or its `replacePattern` builds), or a fixed `$redirect=` URL |
| [`paramRedirects`](#paramredirects) | the value of a named parameter |

Both run before any cleaning (§Processing order), and every target they produce passes the same checks (§Redirect targets): an absolute `http` or `https` URL, decoded as described under [Decoding](#decoding), optionally completed by [`defaultScheme`](#targets-without-a-scheme), with no [control characters](#control-characters). A remote file can only redirect once its `redirect` capability is accepted (§Remote file capabilities).

### redirections

Either a regex with exactly one capture group — the request goes to whatever that group captures:

```
^https?:\/\/(?:[a-z0-9-]+\.)*?google(?:\.[a-z]{2,}){1,}\/url\?.*?(?:url|q)=(https?[^&]+)
```

Or a fixed domain redirect:

```json
"||go.example.com^$redirect=https://example.com/"
```

#### Worked example

```
^https?:\/\/(?:[a-z0-9-]+\.)*?google(?:\.[a-z]{2,}){1,}\/url\?.*?(?:url|q)=(https?[^&]+)
```

| Piece | Meaning |
| --- | --- |
| `(?:[a-z0-9-]+\.)*?` | any subdomains in front of `google` |
| `google(?:\.[a-z]{2,}){1,}` | `google` on any public suffix |
| `\/url\?` | the redirect endpoint's path |
| `(?:url\|q)=` | either a `url=` or `q=` parameter introduces the target |
| `(https?[^&]+)` | the one capture group — its contents become the redirect URL |

### paramRedirects

Names a parameter directly — its own value becomes the new URL, no regex needed:

```json
"paramRedirects": ["redirect", "continue_url"]
```

Same entry types as `rules` (name, name regex, or `$removeparam` filter used just to pick the parameter). Whichever matching parameter comes first in the URL wins.

#### Worked example

Given `https://site.example/away?redirect=https://real-destination.example/page`:

| Piece | Meaning |
| --- | --- |
| `redirect` | the parameter name listed in `paramRedirects` |
| `https://real-destination.example/page` | its value — becomes the entire new request URL, verbatim, as long as it is a valid redirect target (§Redirect targets) |

### Redirect targets

A redirect only happens to an absolute `http` or `https` URL with a host. This holds for every kind of target — the capture group (or `replacePattern`) of a `redirections` regex, the fixed target of a `$redirect=` entry, and the parameter value a `paramRedirects` entry picks — and is checked after the entry's preprocessors (and after percent-decoding). An invalid target makes the entry count as not matching: no redirect happens, and the provider's later stages run on the unchanged URL. `lint-rules` rejects a `$redirect=` entry whose fixed target isn't `http` or `https`.

| Target | Redirects? |
| --- | --- |
| `https://real.example/page` | yes |
| `https%3A%2F%2Freal.example%2Fpage` | yes, to `https://real.example/page` |
| `javascript:alert(1)`, `ftp://files.example/x` | no — scheme is not `http` or `https` |
| `//real.example/page`, `real.example/page` | no — not an absolute URL; yes with `"defaultScheme": "https"`, to `https://real.example/page` |
| `/local/page` | no — not an absolute URL, with or without `defaultScheme` |
| `https://real.example/%0Apage` decoded to a raw line feed | no — the target holds a control character |

#### Decoding

An entry with `"decodeTarget": false` skips all of the decoding in this paragraph: its target is used as assembled. Otherwise, percent-decoding stops once the target is an absolute `http` or `https` URL, so escapes that belong to the target stay as they are. Every target gets one standard decode for where it sits: a value in the query string is form-decoded, as browsers read query parameters (`%xx` escapes, and `+` is a space), and text in the path or fragment is percent-decoded (`+` stays a plus). That holds for a `redirections` capture (judged by where its capture group sits) and for a `paramRedirects` value, from the query or the fragment. After that the target is decoded again only while it is not yet an absolute URL (`https%253A%252F%252F…` still unwraps). For example, `?q=https://click.example/CL0/https:%252F%252Fsite.example%252F%253Fa%253D1` redirects to `https://click.example/CL0/https:%2F%2Fsite.example%2F%3Fa%3D1`: the link the tracker carries in its path stays encoded, and its `%3F` does not turn into a query string.

#### Targets without a scheme

Some trackers drop the scheme from the URL they carry. A `redirections` or `paramRedirects` rule object can set `defaultScheme` to `"https"` or `"http"` to complete such a target, after decoding and before the target is checked:

- `//real.example/page` becomes `https://real.example/page`;
- `real.example/page` becomes `https://real.example/page`, when the text before the first `/`, `?` or `#` is a host with a dot (or a bracketed IPv6 address), with or without a port;
- a target with a scheme of its own (`https:`, `javascript:`, `mailto:`) is left as it is, and so is a path such as `/local/page`, so they are still accepted or refused as above.

A target that `defaultScheme` can complete counts as absolute for the decoding rule above, so the escapes inside it stay. `defaultScheme` has no effect anywhere else: `lint-rules` and the custom rules editor reject it on an entry outside `redirections` and `paramRedirects`, and a fixed `$redirect=` target must always be absolute.

#### Control characters

A capture is invalid when it holds a raw control character (U+0000 to U+001F, or U+007F). That covers every capture group of a `redirections` regex, the parameter value a `paramRedirects` entry picks, and the capture groups a raw rule's `replacePattern` uses. An invalid capture makes that match count as not matching: a redirect entry is skipped, and a raw rule leaves that match as it was. A redirect target that holds a raw control character once it is decoded is invalid too, so `%0A` or `%09` decoded into the host or path never reaches the browser, which would otherwise drop those characters silently.

#### Raw rules that change the site

A raw rule whose result has a different scheme, host or port from its input is a redirect too, whether it rewrites with a `replacePattern` or only deletes text (`secure-` deleted from `https://secure-bank.example/` lands on another site): it needs a valid target, and in a remote file the `redirect` capability (§Remote file capabilities). Otherwise the rule leaves the URL as it was.

### Redirect test cases

For a provider matching `site.example` with `"paramRedirects": ["redirect"]`:

| Request URL | Expected result |
| --- | --- |
| `https://site.example/away?redirect=https://real.example/page` | Redirect to `https://real.example/page`. |
| `https://site.example/away?redirect=javascript:alert(1)` | No redirect. |
| `https://site.example/away?redirect=ftp://files.example/x` | No redirect. |
| `https://site.example/away?redirect=//real.example/page` | No redirect; with `"defaultScheme": "https"`, redirect to `https://real.example/page`. |
| `https://site.example/away?redirect=/local/page` | No redirect. |
| `https://site.example/away?redirect=https://real.example/%0Apage` | No redirect: the decoded target holds a line feed. |

For each no-redirect case, later cleaning stages still run. The
[regression test guide](../tests/README.md) explains how to add URL cases and
run them in Node or in the browser. The [contribution guide](../CONTRIBUTING.md)
explains rebuilding and packaging.

## Rule objects

Any entry, in any list above, can be an object instead of a string — for a stable id, or a rewrite instead of a delete:

```json
{
  "id": "token-rewrite",
  "matchPattern": "token",
  "replacePattern": "clean-§1§",
  "resourceTypes": ["main_frame"],
  "exceptions": ["^https:\\/\\/example\\.com\\/keep"],
  "active": true
}
```

| Key | Does |
| --- | --- |
| `matchPattern` | required — the exact string that would otherwise be written as a plain entry (a parameter name, a name regex, a `$removeparam` filter, a raw regex, a domain pattern, etc., depending which list this object sits in) |
| `id` | a stable identifier of your choosing (letters, digits, `-`, `_`) that the on/off toggle keys off. Leave it out and one is generated from the list and `matchPattern` text — fine until you edit that text, which changes the generated id and loses anyone's toggle setting |
| `aliases` | array of this rule's previous `id` values. When you rename `id`, add the old one here so a setting someone saved under the old id keeps applying |
| `replacePattern` | present → rewrite the matched text instead of deleting it. Reference capture groups from `matchPattern` (or, for a parameter-based rewrite, the parameter's value) as `§1§`, `§2§`, … Example: `"replacePattern": "clean-§1§"` |
| `preprocessors` | up to 16 steps that transform captured values before a rewrite or redirect uses them, such as `{"type": "base64UrlDecode", "inputs": [1]}`. The steps and limits are under [Preprocessors](#preprocessors) |
| `defaultScheme` | `"https"` or `"http"`, only on a `redirections` or `paramRedirects` entry: completes a redirect target that has no scheme ([Targets without a scheme](#targets-without-a-scheme)) |
| `decodeTarget` | boolean, default `true`, only on a `redirections` or `paramRedirects` entry. `false` uses the redirect target exactly as the capture (or `replacePattern`) assembles it, after the entry's preprocessors: no automatic decoding, so escapes such as `%3D` stay in the target. Decode what you need with `preprocessors` ([Decoding](#decoding)) |
| `resourceTypes` | array restricting this one rule to specific request types (same names as the `$removeparam` request-type option above). Cleaning without a request — *Copy link without tracking*, the link cleaner, a page changing its URL with the History API — counts as `main_frame` |
| `exceptions` | array of URLs (regex) this specific rule skips, independent of the provider's own `exceptions` |
| `referral` | `true`, set on an entry inside `rules`, makes it also behave as a referral-marketing rule without moving it into the separate `referral` array |
| `active` | `false` disables just this one rule, leaving it in the file for later re-enabling |
| `flags` | regex flags for this entry's `matchPattern`, as a string. Left out, an entry uses `i` (case-insensitive); a raw rule uses `gi`, or `g` with `match-case`. A rule's own `flags` always wins, `""` included: `"flags": ""` means no flags, so the match is case-sensitive. Example: `"flags": "g"` |
| `cleanHistory` | boolean; the same switch as the provider key above, for this one rule. It beats the provider's value and the file default |
| `description` | a note for people reading the file; the engine ignores it. It must be a string |
| `targetId` | only on an `@@…$rawrule=` exception: stops just the raw rule whose `id` or one of whose `aliases` equals this value, instead of every raw rule with that regex. Example: `{ "matchPattern": "@@\|\|amazon.*^$rawrule=", "targetId": "strip-ref" }` |

### Worked example

Using the `token-rewrite` object above, against a URL containing `?token=abc123`:

| Piece | Meaning |
| --- | --- |
| `matchPattern: "token"` | selects the `token` parameter, same as a plain entry in `rules` |
| `replacePattern: "clean-§1§"` | `§1§` is the parameter's *current value*; the new value becomes `clean-` followed by it |

Result: `?token=abc123` becomes `?token=clean-abc123`.

## Preprocessors

`preprocessors` run in order on the captured values, before a `replacePattern` uses them or before a capture becomes a redirect target. Leaving `inputs` out runs a step on every value; a list such as `[1, 3]` runs it on those capture groups only. A step that fails, such as invalid base64 or a broken `%` escape, leaves its value as it was.

| Type | Does |
| --- | --- |
| `urlEncode` | percent-encodes the value (`encodeURIComponent`) |
| `urlDecode` | percent-decodes the value; `+` stays a plus |
| `formDecode` | decodes the value as a form or query value: `+` becomes a space, then percent-decoding. The redirect check does this once on its own for a query capture (§Redirect targets); this step lets a chain do it anywhere, for example after `base64UrlDecode` |
| `doubleUrlEncode` | `urlEncode` twice |
| `doubleUrlDecode` | `urlDecode` twice |
| `base64Encode` | encodes the value's UTF-8 bytes as standard base64 |
| `base64Decode` | decodes standard base64 (`+` and `/`) to UTF-8 text. Missing `=` padding is added |
| `base64UrlDecode` | decodes base64url (RFC 4648 §5: `-` and `_` instead of `+` and `/`, padding optional) to UTF-8 text. Use it for targets that `base64Decode` cannot read because they hold `-` or `_` |

A rule may have **at most 16** preprocessors. A longer list makes the rule invalid: it never runs, wherever it comes from, so a broken or hostile remote file cannot chain decodes without limit. `lint-rules` and the custom rules editor reject such a rule.

```json
{
  "matchPattern": "^https?:\\/\\/track\\.example\\/r\\/([A-Za-z0-9_-]+)",
  "preprocessors": [{ "type": "base64UrlDecode", "inputs": [1] }],
  "defaultScheme": "https"
}
```

In `redirections`, this decodes `track.example/r/cmVhbC5leGFtcGxlL3BhZ2U_eD0x` to `real.example/page?x=1` and, because the target has no scheme, redirects to `https://real.example/page?x=1`.

## One value for many rules

A value doesn't have to be repeated in every rule. Set it once:

| For | Set |
| --- | --- |
| every rule of a provider | `resourceTypes`, `methods`, `exceptions`, `cleanHistory` or `active` on the provider (§Provider fields). In your custom rules, the editor's **Rule options** tab sets all of these except `methods` without JSON |
| every rule of a source file | `resourceTypes` once, at the top of the file |
| every rule that names no request types, or every rule at all | **Default request types** in Feature Settings |

```json
{
  "cln": "1.0",
  "resourceTypes": ["main_frame", "sub_frame"],
  "providers": { … }
}
```

- **Source files only.** The CLI writes the line into every rule of `rules`, `rawRules`, `referral`, `redirections` and `paramRedirects` that has no `resourceTypes` of its own, so built-in and remote files arrive without it (§Written form). Importing a source file as custom rules does the same.
- **A rule's own value wins.** A provider's `resourceTypes` is a limit instead: a rule runs when both the provider and the rule allow the request.
- **The user's choice.** *Default request types* in Feature Settings is a list of request types (every request at first) and a mode. It is applied last, after merging, so rule ids and which rules merge don't depend on it.
  - **Standard:** the list is used for each rule that names no types, in a provider that names none. The built-in rules name theirs, so they keep them.
  - **Override:** the list replaces the `resourceTypes` of every provider and rule, wherever it comes from.
  - In both modes, an `@@` exception that gets the choice covers every request, so it still stops every filter it is there for. A filter that names a type in its text, such as `$removeparam=x,script`, keeps it.
- **Blocking providers.** A provider with `block: true` blocks before any rule is looked at, so the line, together with its rules' own types, becomes its `resourceTypes` unless it sets some.
- **Files with `defaults`.** Older files could have a `defaults` block, and the extension could replace a file's defaults with your own. Both are gone. Saved custom rules, exports and source files with a `defaults` block still work: its values are written into the rules, and `lint-rules` warns about it. A remote file with one is rejected, as before.
- **Files with `ruleSets`.** Older files could name lists in `ruleSets` and use them in several providers with `{ "include": "<name>" }`. That is gone. Saved custom rules, exports and source files with them still work: the rules are written into each provider, in the place of the `include`, and `lint-rules` warns about it. A remote file with them is rejected.

## shortFilters

A source file made mostly of `$removeparam` filters can leave `$removeparam=` out:

```yaml
cln: "1.0"
shortFilters: match-case
providers:
  shop:
    domainPatterns: ["||shop.example^"]
    rules:
      - qid
      - share_id,~match-case
      - /^pf_rd_[a-z]*=/
      - "||shop.example/list$removeparam=page"
```

The CLI writes each entry out as the filter it stands for:

| Entry | With `shortFilters: match-case` | With `shortFilters: true` |
| --- | --- | --- |
| `qid` | `$removeparam=qid,match-case` | `$removeparam=qid` |
| `share_id,~match-case` | `$removeparam=share_id` | `$removeparam=share_id` |
| `qid,domain=a.example` | `$removeparam=qid,domain=a.example,match-case` | `$removeparam=qid,domain=a.example` |
| `/^pf_rd_[a-z]*=/` | `$removeparam=/^pf_rd_[a-z]*=/` | the same |
| `\|\|shop.example/list$removeparam=page` | unchanged | unchanged |

- **Which entries:** those of `rules` and `referral`, as text or as a rule object's `matchPattern`. An entry with `$removeparam` in it, or one that starts with `@@`, is already in full and means exactly what it says; `match-case` is not added to it.
- **A short entry is a filter value**, not a plain rule: `utm_[a-z]+` is one parameter with that exact name, and a regex needs its slashes, `/^utm_[a-z]+$/i`. A plain rule can't be written in such a file.
- **`~match-case`** only exists in short entries, and makes one ignore upper and lower case. A `/regex/` has its own `i` flag, so `match-case` is never added to it.
- **Ids** come from the written-out text, so shortening a file changes no rule's id or saved toggle.
- **Source files only:** the extension never sees `shortFilters`. A remote file or saved custom rules with it are rejected (§Written form).

## Processing order

For each matching provider: `exceptions` (skip if matched) → `redirections` → `paramRedirects` → `block` → `rawRules` → `rules`/`referral` → `$removeparam` filters. First provider to change, redirect, or block the URL wins, then the cycle repeats on the new URL (§Termination).

### Run order

A provider's rules run from top to bottom:

1. `rawRules`,
2. `rules`,
3. referral-marketing rules: `rules` objects with `"referral": true`, then `referral`,
4. `$removeparam` filters, wherever they are listed (§Exceptions).

To run a rule earlier, move it up in its list. A cleanup that must happen before a raw rule is written as a raw rule, higher up: a raw rule is a regex against the whole URL, so it can express any parameter removal. Rules that are off, and referral-marketing rules while the person allows referral marketing, are left out.

**Files with `order`.** Earlier CLN 1.0 files could number rules with an `order` key. It is no longer part of the format, but such files still load: when one is read, each list is put in that order once (numbered rules first, lowest first) and the numbers are dropped. `yaml-to-json` writes the file out that way, and `lint-rules` warns about it. The custom rules editor shows your rules already moved, and doesn't accept a new `order`.

### Same text twice

**A later rule replaces an earlier one with the same `matchPattern` text, in the earlier one's place.** It replaces it whole: nothing of the earlier rule is kept, except that its `id` and `aliases` switch the new rule on and off too (§Rule ids and toggles).

- `rawRules` is one group; `rules` and `referral` together are the other. A raw rule and a parameter rule with the same text both run.
- A rule that is off replaces nothing.
- `referral` counts as later than `rules`. While the person allows referral marketing, referral rules don't run, so the `rules` entry does.
- `$removeparam` filters don't count here: each one runs.

This is what merges rules from several files. In one list, `lint-rules` and the editor reject two different entries with the same text, and warn about an exact copy.

#### Overload mode

In **Patch mode + merge** and **No patch mode + merge**, built-in rules and
remote rule files load together, and one site can have a provider in more
than one of them. Provider merging in either mode follows these rules:

The overload settings offer three strategies: **Patch mode only** applies
remote patches to the built-in rules and omits remote provider rules;
**Patch mode + merge** merges built-in and remote providers, then applies
patches; **No patch mode + merge** merges the providers and skips remote patches.
The strategy is used only
while overload mode is enabled. If built-in rules are disabled, patch-only
mode has no built-in rules to patch.

1. **Load order.** Your remote files are merged with each other first, in the order you list them. The result is then merged with the built-in rules: built-in providers first, remote ones after.
2. **Which providers merge.** Only providers with the same `domainPatterns` (or the same `regexPattern`) *and* the same `methods`, `resourceTypes`, `block` and `redirectTab`. Any other provider stays separate and keeps its own rules. A built-in provider that lists several domains counts as one provider per domain here: a remote provider for exactly one of those domains merges with a copy of the built-in provider for that domain, and the other domains keep the built-in provider as it is.
3. **Joining the lists.** Each of `rules`, `rawRules` and `referral` is joined in load order — built-in entries first, then each remote file's.
4. **Same text twice.** A remote rule replaces a built-in one with the same text, in the built-in one's place. With several remote files, the last-listed file's rule wins. New rules go to the end of their list.

| Built-in | Remote | What runs |
| --- | --- | --- |
| `a`, `token`, `b` | `token` with a `replacePattern`, `c` | `a`, the remote `token`, `b`, `c` |
| `token` | file 1: `token`; file 2: `token` | `token` from file 2 |
| `token` on `\|\|site.example^` | `token` on `\|\|other.example^` | not merged — two providers |
| `rules`: `"tag"` | `referral`: `"tag"` | the `referral` entry replaces the `rules` one while referral-marketing rules run |

Remote Rules Health lists each rule a merge replaces as a **notice** naming the file whose definition won; an **error** is reserved for a file or entry that did not load. It also warns when a merge puts the same text in `rules` from one file and in `referral` (or a `rules` entry with `"referral": true`) from another.

### Custom provider replacement

A custom provider replaces built-in and remote provider definitions with the
**same provider name**, including their original patterns and rules. Other
providers sharing its domain or URL pattern keep running. A custom provider
with a new name adds another provider. Renaming an imported provider therefore
restores its original source definition and adds the renamed custom provider.

Source definitions are removed by name before pattern splitting and overload
merging. Remote patches still apply to the remaining source rules before the
custom rules run. An inactive custom provider (`"active": false`) suppresses
its same-name source definition; deleting it restores that source definition.
Importing one Google provider therefore leaves the other Google providers
active. The import dialog and provider editor describe this replacement rule.

### Worked example

```json
{
  "cln": "1.0",
  "providers": {
    "shop": {
      "domainPatterns": ["||shop.example^"],
      "rawRules": [
        { "id": "strip-jsessionid", "matchPattern": ";jsessionid=[^/?#]*" },
        "\\/ref=[^/?]*"
      ],
      "rules": [
        { "id": "token-rewrite", "matchPattern": "token", "replacePattern": "clean-§1§" },
        "utm_source",
        { "id": "aff-id", "matchPattern": "aff_id", "referral": true },
        "fbclid",
        "$removeparam=/^pk_/"
      ],
      "referral": ["tag"]
    }
  }
}
```

With "keep referral marketing parameters" off, the provider runs:

| # | Entry |
| --- | --- |
| 1 | `rawRules[0]` `strip-jsessionid` |
| 2 | `rawRules[1]` `\/ref=[^/?]*` |
| 3 | `rules[0]` `token-rewrite` |
| 4 | `rules[1]` `utm_source` |
| 5 | `rules[3]` `fbclid` |
| 6 | `rules[2]` `aff-id` |
| 7 | `referral[0]` `tag` |

Then `rules[4]` `"$removeparam=/^pk_/"`, with the provider's other `$removeparam` filters. With "keep referral marketing parameters" on, 6 and 7 are left out.

### Rule ids and toggles

A rule's on/off toggle is keyed by provider and rule together, `providerKey::id` (for example `shop::token-rewrite`), so two providers can use the same rule id without sharing a switch. The custom rules editor may also save it under the provider's match pattern (`domainPattern:||shop.example^::token-rewrite`); both forms work. An `id` can't contain a colon, so a key splits at its last `::`.

- **Unique in a provider.** Within one provider of one file, every `id` and every alias is distinct; a repeat is a `lint-rules` error. Generated ids count.
- **Replaced definitions.** When one definition replaces another (§Same text twice), the `id` and `aliases` of each replaced definition switch the winner. Toggling any of them switches the one rule that runs.
- **No bare ids.** A toggle saved under a bare `id`, without its provider, switches nothing; switch the rule off again in the custom rules editor.
- **Shared keys.** Two providers that share a key but do not merge also share toggles for equal ids. Remote Rules Health warns about each such pair.
- **Generated ids** are unchanged: an id is generated from the list and the `matchPattern` text when left out, and changes when that text is edited.

The built-in rules define `token` with `"id": "token-rewrite"` in provider `shop`, and the person switches `shop::token-rewrite` off. A remote file then replaces that rule with a definition whose `id` is `tok`: the remote definition runs, the saved toggle keeps it off, and both `shop::tok` and `shop::token-rewrite` switch it.

### Termination

Processing a request always ends:

- **Cycle cap.** At most 10 cycles run per request — a cycle being one pass of the providers over the URL, repeated after each change or redirect. At the cap, processing stops and the URL is used as it stands.
- **Unbounded mode.** Settings → *Unbounded cleaning cycles* (off by default) removes the cycle cap, for rule chains that need more than 10 cycles. Rewrites still run once and no-op steps still don't count, so processing ends when a cycle changes nothing. But two rules that redirect to each other then loop until the browser gives up on the redirect chain, and the page doesn't load. Cleaning a copied link, the context menu and the rule tester have no browser redirect limit, so there cleaning also stops when the URL comes back to one it already produced. Turn it on only for rules you trust.
- **Rewrites run once.** An entry with a `replacePattern` applies at most once per request. `token-rewrite` above turns `https://shop.example/?token=abc123` into `https://shop.example/?token=clean-abc123`, and that does not change on any later cycle.
- **No-op steps.** A step whose output equals its input is not a change and does not start a new cycle.

### Remote file capabilities

A remote file's capabilities are derived from its content when it loads; a file does not declare them.

| Capability | A file has it when it contains | Active on load |
| --- | --- | --- |
| `strip` | a `rules`, `rawRules` or `referral` entry, or a `$removeparam` filter | yes |
| `rewrite` | an entry with a `replacePattern` | yes |
| `except` | a provider `exceptions` entry or an `@@` entry | yes |
| `redirect` | a `redirections` or `paramRedirects` entry, or `redirectTab` | after acceptance |
| `block` | a provider with `"block": true` | after acceptance |

- **Built-in and custom rules** hold every capability.
- **Acceptance** is given per remote file and per capability, in Remote Rules Health. Until then that file's redirect or block entries stay inactive — and its raw rules can't take a URL to another origin, by a rewrite or a deletion — while the rest of the file loads.
- **Updates.** When an update gives a file a capability it did not have, the new capability's entries stay inactive until accepted.
- **Old merged cache.** A cached copy of the remote rules saved before files were cached one by one can't be traced to its files. Until the next refresh, its `redirect` and `block` entries stay inactive unless every configured remote file has accepted that capability.
- **No carry-over.** Every remote file starts with only `strip`, `rewrite` and `except`, including files configured before capabilities existed; accept `redirect` and `block` in Remote Rules Health.
- **Visibility.** Remote Rules Health lists each remote file's capabilities.

### Rule patches

A remote rule file can replace rules that are already loaded, from the built-in rules or from another remote file, without publishing a whole copy of them. It lists the replacements in a top-level `patches` array:

```json
{
  "cln": "1.0",
  "patches": [
    {
      "target": "amazon::field-qid",
      "section": "rules",
      "replace": { "matchPattern": "qid", "resourceTypes": ["main_frame"] },
      "description": "Only strip qid on page loads"
    },
    {
      "target": "domainPattern:||amazon.*^::strip-ref",
      "section": "rawRules",
      "replace": "\\/ref=[^/?#]*"
    }
  ]
}
```

| Key | Does |
| --- | --- |
| `target` | required — the rule to replace, written like its on/off toggle key (§Rule ids and toggles): `providerKey::id`, `domainPattern:<pattern>::id` or `regexPattern:<regex>::id`. The id can be the rule's `id`, one of its `aliases`, or its generated id |
| `section` | required — the list the rule is in: `rules`, `referral`, `rawRules`, `exceptions`, `redirections` or `paramRedirects` |
| `replace` | required — the new rule: a plain entry or a rule object, as it would be written in that list |
| `description` | a note for people reading the file; it must be a string |

- **What it patches.** Patches run after the remote files are merged (and, in overload mode, merged with the built-in rules), and before custom rules, so a custom provider still overrides a patched one. A file of only `patches` needs no `providers`; when every loaded remote file is such a file, the patches apply to the built-in rules. Without overload mode the built-in rules are not loaded next to remote files that have providers, so patches then only reach those remote files' rules. In overload **No patch mode + merge**, patch files are validated and loaded but their patches are not applied; in **Patch mode only**, remote provider rules are omitted and patches target the built-in rules.
- **Matching.** A patch replaces the rule in every loaded provider whose key or match pattern equals the target's provider part. Merging can rename providers (in overload mode, or when two files have the same pattern), so the `domainPattern:` / `regexPattern:` form is the one that always finds them.
- **Ids and toggles.** The replacement keeps the replaced rule's id unless it sets its own `id`; then the old id becomes one of its `aliases`. Either way, an on/off setting saved for the old rule keeps applying.
- **Capabilities.** A file's patches count toward its capabilities (§Remote file capabilities). A patch for a `redirections` or `paramRedirects` rule is skipped until the file's `redirect` capability is accepted, and a patched raw rule can't take a URL to another origin until then.
- **Order.** Patches run in the order of the configured remote files, then in array order, so a later patch can replace an earlier patch's replacement (it kept the id).
- **Checked.** An invalid `patches` array (unknown keys, a malformed `target`, a missing `section` or `replace`) rejects the whole file; `lint-rules` reports the same problems. A patch whose target matches no loaded rule changes nothing.
- **Visibility.** Remote Rules Health lists each patch as applied, unmatched or skipped.

## User whitelist

Separate from a provider's `exceptions` — this is a site the person has told the extension to leave alone entirely, no rule file involved. Entries look like `example.com`, `*.example.com` (root + subdomains), or `example.*` (any suffix). Whitelisting a page also covers everything it loads.

## Writing CLN in YAML

YAML represents the same maps, lists, strings, numbers, and booleans as JSON.
It changes how the rule source is written, not what the rules do. The canonical
bundled source is `data/linkumori-rules.yaml`.

```sh
node linkumori.js lint-rules data/linkumori-rules.yaml
node linkumori.js yaml-to-json data/linkumori-rules.yaml
node linkumori.js build
```

`yaml-to-json` writes `data/linkumori-rules.json` by default. `build` validates
the source, writes JSON, and rebuilds `data/linkumori-rules-min.json.lz4` without
rewriting the YAML source. Use `npm run package` to also create the extension ZIP.

### YAML basics

- Indent mappings and sequences with spaces, not tabs.
- A mapping is a set of named fields. A sequence is a list introduced by `-`.
- Quote rule strings, regexes, URLs, patterns, IDs, and parameter names. This
  prevents values such as `yes`, `no`, `on`, dates, or number-like names from
  being read as another YAML type.
- Use YAML booleans for boolean fields.
- Single-quoted strings keep backslashes literal. To include a single quote,
  double it. Double-quoted strings interpret escapes, so write backslashes as
  `\\` there.
- Quote any rule containing `#`; otherwise YAML may read the rest as a comment.

### Complete YAML example

This example shows request types for the whole file, provider settings, and the main rule lists. It uses
`domainPatterns`; use `regexPattern` instead when matching by regular expression.
Do not use both. `hostHints` is only available with `regexPattern`.

```yaml
cln: "1.0"
metadata:
  name: "Example Linkumori rules"
  version: "1.0.0"
  description: "Example CLN rules in YAML"
resourceTypes:
  - main_frame
  - xmlhttprequest
providers:
  shop:
    domainPatterns:
      - "||shop.example^"
    rules:
      - "utm_source"
      - id: "token-rewrite"
        aliases:
          - "old-token-rule"
        matchPattern: "token"
        replacePattern: "clean-§1§"
        preprocessors:
          - type: urlDecode
        resourceTypes:
          - main_frame
        exceptions:
          - '^https://shop\.example/keep-token'
        active: true
        flags: "i"
        cleanHistory: true
        description: "Rewrite the token parameter value"
      - matchPattern: "aff_id"
        referral: true
    rawRules:
      - '\/ref=[^/?#]*'
      - id: "strip-session-path"
        matchPattern: ';jsessionid=[^/?#]*'
        flags: "gi"
    referral:
      - "tag"
    exceptions:
      - "||accounts.shop.example^"
    redirections:
      - "||go.shop.example^$redirect=https://shop.example/"
      - '^https://redirect\.shop\.example/\?url=(https?[^&]+)'
    paramRedirects:
      - "redirect"
      - "continue_url"
    block: false
    redirectTab: false
    methods:
      - GET
      - POST
    resourceTypes:
      - main_frame
      - xmlhttprequest
    cleanHistory: true
    active: true
```

### Remote patches in YAML

```yaml
cln: "1.0"
providers: {}
patches:
  - target: "shop::token-rewrite"
    section: rules
    replace:
      matchPattern: "token"
      replacePattern: "safe-§1§"
```

A patch targets an existing rule and keeps its identity and saved toggle. See
[Rule patches](#rule-patches) for target syntax, capabilities, and order.

## Validation and testing

Run commands from the repository root:

```sh
node linkumori.js lint-rules path/to/rules.yaml
node linkumori.js yaml-to-json path/to/rules.yaml path/to/rules.json
node linkumori.js lint-rules path/to/rules.json
npm test
```

Before publishing a source, check its provider fields, rule types, regexes,
identifiers and aliases, fixed redirect targets, shared sets, patches,
and rules with the same text. The linter reports errors and warnings; use the
editor's rule tester and regression suites to verify the resulting behavior.
`lint-rules` and the custom rules editor's linter share one provider check
(`src/shared/linkumori_cln.js`). It also catches what the engine reads but
never applies:

- **Errors:**
  - `block`, `redirectTab`, `cleanHistory` or `active` that is not `true`/`false`.
  - Empty entries.
  - `"resourceTypes": ["all"]`.
  - A name expression in `rules`/`referral`/`paramRedirects` that does not
    compile.
  - An invalid `$removeparam` value, `exceptions` regex or `/regex/` domain
    pattern.
- **Warnings:**
  - A method or request type that matches no request.
  - `hostHints` without `regexPattern`, or a hint with no `||host`.
  - A provider that changes nothing.
  - Rules on a `block` provider.
  - `redirectTab` without redirects.
An invalid remote source is rejected rather than partially loaded.

### Required behavior

An implementation of CLN 1.0 must behave as these sections describe; the regression suites test each of them:

| Behavior | Defined in |
| --- | --- |
| Raw rules run before parameter rules; each list runs from top to bottom; whole-number names keep their place | [Run order](#run-order), [Same text twice](#same-text-twice) |
| `@@` exceptions are checked against the provider's input URL, before raw rules change it | [Exceptions (`@@`)](#exceptions-) |
| Redirects need an absolute `http` or `https` target; an invalid one leaves later stages to run on the unchanged URL | [Redirect targets](#redirect-targets), [Redirect test cases](#redirect-test-cases) |
| A rewrite runs once per request, within the cleaning limit and loop detection | [Termination](#termination) |
| A remote file cannot redirect or block until that capability is accepted | [Remote file capabilities](#remote-file-capabilities) |
| A file is read as written; one in another shape is rejected | [Written form](#written-form) |
| A patch keeps the replaced rule's identity; an unmatched patch changes nothing | [Rule patches](#rule-patches) |

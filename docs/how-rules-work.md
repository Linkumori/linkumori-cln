# How rules work

Linkumori can take rules from several places at once. Before any request is cleaned, it picks the sources to use, merges them, puts your custom rules on top, and leaves out what you switched off. This page walks through each step. The exact format of a rule file is in the [CLN 1.0 syntax summary](cln-syntax-summary.md) and the [rules guide and CLN 1.0 reference](filter-syntax.md).

## The pipeline

Rules load when the add-on starts, and again whenever a setting they are built from changes: saving custom rules, switching a source on or off, changing a remote address, accepting a capability, disabling a provider, refreshing remote rules, or changing overload mode or the default request types. Nothing reloads on a timer. Each load runs these steps in order, and the engine then uses the result for every request until the next load.

1. **Pick the sources.** Built-in rules, remote rule files, their verified copies, or none.
2. **Assemble the rules.** Merge the remote files with each other, merge them with the built-in rules if overload mode says so, and apply remote patches.
3. **Put custom rules on top.** A custom provider replaces the provider of the same name; any other custom provider is added.
4. **Leave out what is switched off.** Switched-off rules and providers are skipped when the providers are built.
5. **Clean requests.** Matching providers run in turn, cycle after cycle, until the URL stops changing.

## Where rules come from

| Source | What it is | Default |
| --- | --- | --- |
| Built-in rules | The rules that ship with each release, in `data/linkumori-rules-min.json.lz4` | On. Switch them off in settings to run only remote or custom rules |
| Remote rule files | Rule files from servers you name. Each is a pair of addresses: the rule file and a hash file | Off |
| Verified copies | The last copy of each remote file that passed its hash check | Used for a file whose download fails |
| Custom rules | The providers you write in the custom rules editor | Always applied last, on top of whatever else loaded |

**Safety net.** If the built-in rules can't be read, Linkumori uses a cached copy of the remote rules if remote rules are on, and otherwise a small fallback list, so cleaning doesn't stop entirely.

### How a remote file is checked

1. The hash file is fetched. It must hold a hexadecimal SHA-256 digest (32 to 128 hexadecimal characters).
2. The rule file is fetched and its SHA-256 is compared with the hash. A mismatch rejects the file.
3. The file is read as CLN 1.0. A file with errors is rejected; a remote file must be written out, with no top-level `resourceTypes` or `shortFilters` left in it.
4. The file is saved as that address's verified copy.
5. The capabilities you have not accepted for that file are taken out of the rules it adds (see [What a remote file may do](#what-a-remote-file-may-do)).

Both requests skip the browser cache and are sent without cookies or redirects, so a file and its hash come from the same server at the same moment. Files are fetched in parallel, and one failing file doesn't stop the others: it falls back to its own verified copy, if it has one. Remote Rules Health in settings shows why a download failed.

## Which sources load

The built-in and remote switches, the result of each remote file, overload mode and your custom rules decide which rules load. Change the settings below to see the path Linkumori takes; it follows the add-on's own loading code.

## Overload mode: patching and merging

Without overload mode, remote providers **replace** the built-in rules: when at least one remote file (or its verified copy) loads, the built-in rules are not used. The one exception is a set of remote files that hold only `patches`: those patch the built-in rules.

With overload mode on, you choose what happens to remote providers and patches:

| Strategy | Built-in providers | Remote providers | Remote patches |
| --- | --- | --- | --- |
| Patch mode only | Kept | Left out | Applied to the built-in rules |
| Patch mode + merge | Merged with the remote ones | Merged with the built-in ones | Applied after the merge |
| No patch mode + merge | Merged with the remote ones | Merged with the built-in ones | Checked and loaded, but not applied |

With built-in rules switched off, Patch mode only has no built-in rules to patch.

### Order and matching

- **Remote files merge first**, with each other, in the order you list them.
- **Then with the built-in rules:** built-in providers first, remote providers after.
- **Which providers merge:** only providers with the same `domainPatterns` (or the same `regexPattern`) *and* the same `methods`, `resourceTypes`, `block` and `redirectTab`. A built-in provider that lists several domains counts as one provider per domain here. Any other provider stays separate and keeps its own rules.
- **Lists join in load order:** `rules`, `rawRules` and `referral`, built-in entries first. Entries that are exactly alike count once.
- **The same text twice:** the remote rule replaces the built-in one whole, in its place. With several remote files, the last-listed one wins. The details are in [Same text twice](filter-syntax.md#same-text-twice).

### Example: one site in both sources

| Built-in `\|\|amazon.*^` | Remote `\|\|amazon.*^` | Merged provider runs |
| --- | --- | --- |
| raw rule `\/ref=[^/?]*` | | `\/ref=[^/?]*`, from built-in |
| `qid` | | `qid`, from built-in |
| `token` | `token` | `token` from the remote file, in the built-in one's place |
| | `psc` | `psc`, from the remote file |

### Provider-merge cases

| Built-in | Remote | What runs |
| --- | --- | --- |
| `a`, `token`, `b` | `token` with a `replacePattern`, `c` | `a`, the remote `token`, `b`, `c` |
| `token` | file 1: `token`; file 2: `token` | `token` from file 2 |
| `token` on `\|\|site.example^` | `token` on `\|\|other.example^` | not merged: two providers |
| `rules`: `"tag"` | `referral`: `"tag"` | the `referral` entry replaces the `rules` one while referral-marketing rules run |

Remote Rules Health lists each rule a merge replaced as a **notice**, naming the file whose definition won. **Errors** are kept for files and entries that didn't load.

## Remote rule patches

A remote file can replace single rules that are already loaded, from the built-in rules or from another remote file, without publishing a copy of them. It lists the replacements in a top-level `patches` array:

```json
{
  "cln": "1.0",
  "patches": [
    {
      "target": "amazon::field-qid",
      "section": "rules",
      "replace": { "matchPattern": "qid", "resourceTypes": ["main_frame"] }
    }
  ]
}
```

| Key | What it holds |
| --- | --- |
| `target` | The rule to replace, written like its on/off key: `providerKey::id`, `domainPattern:<pattern>::id` or `regexPattern:<regex>::id`. The id can be the rule's `id`, one of its `aliases`, or its generated id |
| `section` | The list the rule is in: `rules`, `referral`, `rawRules`, `exceptions`, `redirections` or `paramRedirects` |
| `replace` | The new rule, a plain entry or a rule object, as it would be written in that list |
| `description` | A note for people reading the file |

- **When they run.** After the remote files merge (and, in overload mode, after the merge with the built-in rules), before custom rules. A custom provider still replaces a patched one.
- **Patch-only files.** A file of only `patches` needs no `providers`. When every loaded remote file is such a file, the patches apply to the built-in rules.
- **Finding the rule.** Merging can rename providers, so the `domainPattern:` and `regexPattern:` forms are the ones that always match.
- **Toggles stay.** The replacement keeps the replaced rule's id unless it sets its own; then the old id becomes an alias. A rule you switched off stays off.
- **Same limits as the file.** A patch for a `redirections` or `paramRedirects` rule is skipped until you accept `redirect` for that file.
- **Checked.** An invalid `patches` array rejects the whole file. Remote Rules Health lists each patch as applied, unmatched or skipped.

The full syntax is in [Rule patches](filter-syntax.md#rule-patches).

## Custom rules: replace or add

Custom rules go on top of whatever loaded. Unlike overload mode, they don't join lists: each custom provider either **replaces** the built-in and remote providers with the **same provider name**, or is **added** next to them.

- **Only the name decides.** A custom provider named like a built-in or remote provider replaces it, including its original patterns and rules. Other providers that share its domain keep running.
- **A new name adds a provider.** Renaming an imported provider brings back the original and adds yours next to it.
- **Switched off still replaces.** An inactive custom provider (`"active": false`) keeps its same-name provider out; deleting the custom provider brings the original back.
- **Patches come first.** Remote patches apply to the remaining source rules before custom rules go on top.

A custom provider with the same name replaces the whole provider: its rules are not combined with the built-in ones. To add one rule to a built-in provider, copy that provider into the editor and add your rule to the copy.

When a built-in provider and a custom provider both match a request, both get to clean it. The first provider that changes, redirects or blocks the URL ends that cycle, and the cleaned URL starts the next one, so the other provider runs then.

## Switching rules off

You can switch off a single rule or a whole provider without editing any file. Switched-off rules are left out when the providers are built.

| Scope | Saved as | Switches off |
| --- | --- | --- |
| Provider | `providerKey::id` | That rule everywhere in that provider |
| Pattern | `domainPattern:\|\|shop.example^::id` | That rule for the provider with that one pattern |

- **Toggles survive merges.** When a merge replaces a rule, the replaced rule's id still switches the rule that runs.
- **Toggles survive edits.** Switching off a rule that has no `id` pins its generated id, so the setting keeps working when the rule's text changes a little. A pin that no longer matches any rule shows as an orphaned toggle in the editor.
- **Renames.** When a rule's `id` changes, its old ids in `aliases` keep saved toggles working.

## One value for many rules

A value that many rules share is set once. On a provider, `resourceTypes`, `methods`, `exceptions`, `cleanHistory` and `active` count for all its rules. The **Rule options** tab of the custom rules editor sets all of these except `methods`, and can copy the request types, the `cleanHistory` choice and the text exceptions, but not `active`, to your other providers. A source file can also set `resourceTypes` once at the top; the CLI writes it into every rule that sets none itself.

**Default request types** in Feature Settings is your own choice for rules that name no types, or in *Override* mode for every rule. It is applied after everything is merged, so it never changes which rules merge.

A loaded file has no request types for the whole file: they are named on a rule, or on its provider, or not at all. When rules merge, a rule that names its own keeps them, and one merged provider can hold rules with different request types:

| Built-in `\|\|shop.example^` | Remote `\|\|shop.example^` | Merged provider runs |
| --- | --- | --- |
| `qid` | | `qid` on every request type |
| `token` | `token` on `main_frame` | `token` on page loads only: the remote copy wins |
| | `psc` on `main_frame` | `psc` on page loads only |

The details are in [One value for many rules](filter-syntax.md#one-value-for-many-rules).

## What a remote file may do

A remote file gets capabilities from what it contains. Removing, rewriting and excepting work as soon as it loads. Redirecting and blocking wait until you accept them for that file in Remote Rules Health.

| Capability | The file contains | Active |
| --- | --- | --- |
| `strip` | `rules`, `rawRules` or `referral` entries, or `$removeparam` filters | On load |
| `rewrite` | An entry with a `replacePattern` | On load |
| `except` | Provider `exceptions` or `@@` entries | On load |
| `redirect` | `redirections` or `paramRedirects` entries, or `redirectTab` | After you accept it |
| `block` | A provider with `"block": true` | After you accept it |

Built-in and custom rules hold every capability. A file that gains a capability in an update waits for acceptance again, and until then its raw rules can't send a URL to another site.

## At run time

- **Providers run in turn.** For each request, every provider whose pattern matches is tried. The first that changes, redirects or blocks the URL ends the cycle.
- **Cycles repeat.** A changed URL starts a new cycle, up to 10 per request. Settings → *Unbounded cleaning cycles* removes the cap; use it only for rules you trust, since two rules that redirect to each other then loop until the browser gives up.
- **Inside a provider,** rules run from top to bottom: see [Processing order](filter-syntax.md#processing-order) and the run-order calculator on that page.

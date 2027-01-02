# Linkumori interface

Screenshots of Linkumori 1.0.1 in Firefox, with a headline added around each
one. The websites shown in links and logs are made up. To take them again
from the add-on in this repository, run `npm run screenshots`.

The release workflow takes these pictures again for every version, but they
may still differ from the version you use and may be out of date.

- [Popup](#popup)
- [Settings](#settings)
- [Activity log](#activity-log)
- [Custom rules and whitelist](#custom-rules-and-whitelist)
- [Rule sources](#rule-sources)
- [Other pages](#other-pages)

## Popup

The toolbar popup, in the Light and Dark themes.

### Main tab

Switch cleaning, the badge, logging and statistics on or off, pause for 15
minutes, or whitelist the current site.

![Main tab](screenshots/popup.webp)

### Whitelist

Add, search and remove whitelisted sites without leaving the page.

![Whitelist](screenshots/popup-whitelist.webp)

### Troubleshoot tab

Record a tab, see which rules ran on it, and find the one that breaks the
page.

![Troubleshoot tab](screenshots/popup-troubleshooter.webp)

### Legal tab

**About** shows the version, signature status and project links. **Licenses**,
shown here, has the licence and notice links.

![Legal tab](screenshots/popup-legal.webp)

## Settings

### Feature Settings

Each protection has its own switch.

![Feature Settings](screenshots/features.webp)

### Themes

General Settings lists System, Light, Dark and every custom theme as a card.

![Themes](screenshots/themes.webp)

### Theme editor

Choose the page background, cards, text and accent. Colours left on Automatic
are worked out from these four, and all colours are adjusted where needed to
keep text readable.

![Theme editor](screenshots/theme-editor.webp)

### Link Cleaner

Paste links, one per line, and copy the cleaned ones.

![Link Cleaner](screenshots/link-cleaner.webp)

### Export, import and reset

The buttons at the bottom of the settings page save, export, import or reset
all settings.

![Export, import and reset](screenshots/settings-backup.webp)

### Accessibility tools

Opened from the person icon on every page. They change Linkumori’s own pages
only.

![Accessibility tools](screenshots/accessibility-tools.webp)

### Legal

The privacy policy, the licences and your consent.

![Legal](screenshots/privacy-and-legal.webp)

## Activity log

Logging is off by default.

### Logs

Every logged change, with the removed parameters crossed out.

![Logs](screenshots/activity-log.webp)

### Entry detail

The link before and after, the rule that matched, and buttons to switch off or
report that rule.

![Entry detail](screenshots/activity-log-entry.webp)

### Dashboard

Totals, activity over time, top rules and top domains.

![Dashboard](screenshots/activity-dashboard.webp)

## Custom rules and whitelist

### Custom providers

Your own rule providers, with search, edit, copy and delete.

![Custom providers](screenshots/custom-rules.webp)

### Rule editor

The Advanced JSON Editor adds fields and templates and checks the JSON while
you type.

![Rule editor](screenshots/custom-rules-editor.webp)

### Linter

Errors and warnings for the provider being edited.

![Linter](screenshots/custom-rules-linter.webp)

### Run order

The order the provider’s rules run in, with a step-by-step simulation.

![Run order](screenshots/custom-rules-run-order.webp)

### Test a link

Tries one link against all active rules and shows what matched, or runs it through one provider step by step.

![Test a link](screenshots/rule-test-lab.webp)

### Import or disable providers

Copy active providers into your custom rules, or switch them off.

![Import or disable providers](screenshots/provider-import.webp)

### Whitelist

Domains and IP addresses that are not cleaned.

![Whitelist](screenshots/whitelist.webp)

### Rule activation

Search the active rules and switch them off one by one.

![Rule activation](screenshots/rule-activation.webp)

## Rule sources

### Remote rules

Optional and off by default. Each rules file needs a SHA-256 hash file, and
the health panel shows the result of the last download.

![Remote rules](screenshots/remote-rules.webp)

### Rules information

The rules version, counts and source.

![Rules information](screenshots/rules-information.webp)

### Rules audit

The bundled, final, custom and cached remote rules as JSON.

![Rules audit](screenshots/rules-audit.webp)

## Other pages

### Blocked page

Shown when a blocking rule stops a page from loading.

![Blocked page](screenshots/blocked-page.webp)

### Report an issue

Builds a GitHub report and shows what it will contain first.

![Report an issue](screenshots/report-issue.webp)

### Rules guide

The rules format, with examples and search.

![Rules guide](screenshots/rules-guide.webp)

### Regression tests

Runs an imported test suite and lists the result of each link.

![Regression tests](screenshots/regression-tests.webp)

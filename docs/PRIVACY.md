# Privacy Policy

History Ghost runs entirely inside your browser. This page lists exactly what the extension reads, what it stores and what it sends.

**Last updated:** 2026-12-12 · **Applies to:** History Ghost 6.2.0 and later

## Summary

- Your browsing data is never sent anywhere.
- There is no analytics code, no telemetry, no account and no remote configuration.
- The only network request the extension can make is the optional download of the community domain list, and only after you turn that option on.

## What the extension reads

| Data | Where it is read | What happens to it |
| --- | --- | --- |
| Page addresses and titles | Background service worker | Checked against the site list and the word list, then discarded. Never stored, never sent. |
| Visible page text | Content script, inside the page | Scored locally. Only a yes/no answer is passed to the extension; the text itself is never stored or sent. Runs only while **Scan page content** is on. |
| Your browsing history | Browser history API | Read to find matching entries; the matching entries are deleted. |

The content script is injected into `http://` and `https://` pages so that the optional text check can run. While **Scan page content** is off, it reads only your settings and stops before touching the page.

## What the extension stores

Everything is kept in the browser's local extension storage (`storage.local`) on your device:

- your settings
- the word list, site list and allow list
- the optional community domain list, if you enabled it
- counters for entries removed today and in total
- the result of the last full history scan

Uninstalling the extension removes all of it.

## What the extension sends

Nothing, with one exception:

**Optional community domain list.** If you turn on **Community site list**, the extension downloads `meta.json` and the domain list from `raw.githubusercontent.com/Bon-Appetit/porn-domains` and refreshes them once a week. The download is validated before it is used: the address must be HTTPS, on `raw.githubusercontent.com`, inside the `Bon-Appetit/porn-domains` repository, and the list must contain at least 50,000 domains. Turning the option off deletes the downloaded list from your device.

These requests tell GitHub that someone using History Ghost fetched the list. They do not contain any information about your browsing.

## Permissions

| Permission | Why it is needed |
| --- | --- |
| `history` | Read history entries and delete the matching ones |
| `storage`, `unlimitedStorage` | Keep settings, lists and counters locally (the community list is a few megabytes) |
| `tabs` | See the address and title of the tab you are on when they change |
| `webNavigation` | Notice navigations and address changes inside single-page apps |
| `alarms` | Refresh the optional community list once a week |
| `https://raw.githubusercontent.com/*` | Download the optional community list |

## The website

The landing page at [hsoofi82.github.io/history-ghost](https://hsoofi82.github.io/history-ghost/) has an interactive detector. Anything you type into it is processed inside your browser and is never sent anywhere. The page loads the word list from the site itself and asks `api.github.com` for the latest release and the star count, which is the same public information GitHub shows to everyone.

## Changes

If this policy changes, the new version is published in this file and the version number in the extension and on the website is updated.

## Contact

Questions about privacy can be opened as an [issue](https://github.com/Hsoofi82/history-ghost/issues).

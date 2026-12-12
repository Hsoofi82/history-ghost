<div align="center">

<img src="site/assets/icon128.png" width="96" height="96" alt="History Ghost icon">

# History Ghost

**A free, open-source browser extension that removes adult-content pages and sites from your browsing history in real time — entirely on your device.**

Works in Chrome, Edge, Brave, Opera, Vivaldi and Firefox · Manifest V3 · No account, no tracking, no ads

[![Website](https://img.shields.io/badge/website-hsoofi82.github.io-8b8cf9)](https://hsoofi82.github.io/history-ghost/)
[![Latest release](https://img.shields.io/github/v/release/Hsoofi82/history-ghost?label=release)](https://github.com/Hsoofi82/history-ghost/releases/latest)
[![Tests](https://img.shields.io/github/actions/workflow/status/Hsoofi82/history-ghost/ci.yml?branch=main&label=tests)](https://github.com/Hsoofi82/history-ghost/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/Hsoofi82/history-ghost)](LICENSE)

[**Download**](https://github.com/Hsoofi82/history-ghost/releases/latest) · [**Website**](https://hsoofi82.github.io/history-ghost/) · [**Try the detector live**](https://hsoofi82.github.io/history-ghost/#demo) · [فارسی](README.fa.md)

</div>

---

## Why

Clearing history by hand is slow, private windows only hide what you do in them, and scheduled cleaners either wipe everything or run too late. History Ghost removes **only** the adult entries, the moment they appear, and leaves the rest of your history alone.

It does not block, hide or change any page you visit. It only keeps your history clean.

## Screenshots

| The popup | The interactive detector on the website |
| --- | --- |
| ![History Ghost popup](docs/screenshots/popup.png) | ![Interactive detector](docs/screenshots/demo.png) |

![History Ghost website](docs/screenshots/site.png)

## Install

Download the package for your browser from the [latest release](https://github.com/Hsoofi82/history-ghost/releases/latest) and unzip it.

**Chrome, Edge, Brave, Opera, Vivaldi** (any Chromium browser)

1. Download `history-ghost-<version>-chromium.zip` and unzip it.
2. Open `chrome://extensions` (`edge://extensions`, `brave://extensions`, `opera://extensions`, `vivaldi://extensions`) and turn on **Developer mode**.
3. Press **Load unpacked** and choose the unzipped folder.

**Firefox** (and Firefox-based browsers such as LibreWolf and Waterfox)

1. Download `history-ghost-<version>-firefox.zip` and unzip it.
2. Open `about:debugging#/runtime/this-firefox`.
3. Press **Load Temporary Add-on…** and choose the `manifest.json` inside the unzipped folder.

A temporary add-on is removed when Firefox closes. To keep it, use Firefox Developer Edition or Nightly with signature checks turned off, or submit the package to [addons.mozilla.org](https://addons.mozilla.org), which is free.

**From source**

```bash
git clone https://github.com/Hsoofi82/history-ghost.git
# Chromium: load the src folder as an unpacked extension
# Firefox:  load src/manifest.json as a temporary add-on
```

Safari is not supported, because Safari extensions can only be built on macOS.

## How detection works

Every page you visit is checked in this order. The first rule that matches decides.

| # | Rule | Result |
| --- | --- | --- |
| 1 | The host is on the **allow list** | Kept, always |
| 2 | The host, or a parent domain, is on the **site list** | Removed, together with every stored page of that domain |
| 3 | A **strong** word or phrase appears in the address or title | Removed |
| 4 | Two different **contextual** words appear in the address or title | Removed |
| 5 | The visible **page text** crosses a threshold (optional) | Removed |

Details that matter:

- **Two tiers of words.** A strong word removes a page on a single match. A contextual word such as “adult” only counts when a second, different contextual word appears, so ordinary pages survive.
- **Three languages.** English, Persian and Finglish terms are matched, including the Arabic letter forms used in Persian text.
- **Obfuscation is undone first.** Leet digits (`a55`), symbols inside words (`b!tch`), spaced-out letters (`f u c k`), zero-width characters, Arabic/Persian letter variants and percent-encoding are all normalised before matching.
- **Page text stays in the page.** The content script scores the visible text locally and sends the extension a yes or no answer — never the text itself.
- **Whole sites go.** When a domain matches, every stored page of that domain and its subdomains is removed, not just the page you visited.

The built-in list ships with **3,055 words and phrases** (2,409 strong, 646 contextual) and **423 sites**. The optional community list adds about **400,000 domains** and refreshes weekly.

You can edit the list: **Export** it from the popup, change the JSON, and **Import** it again. **Reset** restores the built-in list.

## Features

- Real-time removal as you browse — no nightly job
- Full history scan for entries that are already stored
- Optional local scan of the visible page text
- Optional community domain list, off by default
- Counters for entries removed today and in total
- Word list export, import and reset
- Same code for every browser through one small API shim (`lib/api.js`)

## Privacy

Nothing about your browsing leaves your device. The only network request the extension ever makes is the optional download of the community domain list from `raw.githubusercontent.com`, and only after you turn that option on. There is no analytics code, no telemetry and no account.

See [docs/PRIVACY.md](docs/PRIVACY.md) for the full list of permissions and what each one is used for.

## Project layout

```
src/              extension source — load this folder as an unpacked extension
  manifest.json   Chromium manifest (the Firefox variant is generated at build time)
  background.js   service worker: detection, history removal, settings, full scan
  inject.js       content script: local page-text check
  popup.html/.js  the popup
  database.json   word list, site list and allow list
  lib/api.js      one API namespace for Chromium and Firefox
  lib/text.js     normalisation and phrase matching
tools/            build, tests and the social-preview template
site/             landing page published with GitHub Pages
docs/             privacy policy and screenshots
```

## Development

No dependencies — Node 18 or newer is enough.

```bash
npm test          # matcher and service-worker tests
npm run build     # writes dist/chromium, dist/firefox and the two zip packages
npm run site      # refreshes the generated assets used by the landing page
npm run all       # all of the above
```

The tests cover the normaliser, the phrase matcher, the decision rules, domain matching, the history split logic and the community-list validation.

## Frequently asked

**A normal page was removed.** A strong word in the address or title is enough. Export the list, add the site to `allowDomains`, import it again, and that site is never touched.

**Does it slow the browser down?** No measurable cost: the matcher is compiled once, a text check takes about two milliseconds, and nothing runs while no page is loading.

**Does it block pages?** No. It only removes history entries.

More questions are answered on the [website](https://hsoofi82.github.io/history-ghost/#faq).

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Word-list additions are the easiest way to help: edit `src/database.json` and open a pull request.

## Credits and license

- The optional community domain list comes from [Bon-Appetit/porn-domains](https://github.com/Bon-Appetit/porn-domains) (CC BY-SA 4.0).
- History Ghost is released under the [MIT license](LICENSE).

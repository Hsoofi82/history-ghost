# Contributing

Thanks for helping. History Ghost has no dependencies and no build step for the extension itself, so getting started takes a minute.

## Requirements

- Node.js 18 or newer
- A Chromium browser and/or Firefox for manual testing

## Getting started

```bash
git clone https://github.com/Hsoofi82/history-ghost.git
cd history-ghost
npm test          # matcher and service-worker tests
npm run build     # dist/chromium, dist/firefox and the two zip packages
npm run site      # refreshes the generated assets of the landing page
```

Load `src/` as an unpacked extension in a Chromium browser, or `src/manifest.json` as a temporary add-on in Firefox, to try your changes.

## Pull requests

1. Open an issue first for anything larger than a word-list change.
2. Keep one change per pull request.
3. Run `npm test` before pushing. A pull request that breaks the tests will not be merged.
4. Describe what you changed and how you checked it.

## Adding words or sites

The whole list lives in `src/database.json`:

```jsonc
{
  "keywords": {
    "strong":     { "en": [], "fa": [], "finglish": [] },  // one match removes a page
    "contextual": { "en": [], "fa": [], "finglish": [] }   // two different matches remove a page
  },
  "domains":      [],  // blocked sites, with all subdomains
  "allowDomains": []   // sites that are never touched
}
```

Rules of thumb:

- Put a term in **strong** only when it cannot appear on an ordinary page. If it can, put it in **contextual**.
- Add the site to **allowDomains** when a legitimate site keeps getting removed.
- Write terms in lower case. Multi-word phrases are fine; they are matched as a phrase.
- Persian terms go in `fa`, Finglish (Persian written in Latin letters) in `finglish`.
- Do not add duplicates. The tests check the list loads and the matcher builds.

After editing the file, run `npm test`. To try a term before opening a pull request, paste an address into the [live detector](https://hsoofi82.github.io/history-ghost/#demo).

## Code style

- Plain JavaScript, no frameworks, no dependencies. Please keep it that way.
- Keep the code compatible with both Chromium service workers and Firefox event pages; use the `HG.*` namespace from `lib/api.js` instead of `chrome.*` or `browser.*`.
- Comment the reason, not the mechanism.
- Anything that touches history must be conservative: when in doubt, keep the entry.

## Reporting bugs

Use the issue templates and include your browser, its version and what you expected to happen. If a page was removed that should not have been, the address pattern and the title are the most useful details — please do not paste explicit content.

Security problems should be reported privately; see [SECURITY.md](SECURITY.md).

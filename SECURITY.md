# Security Policy

## Supported versions

Only the latest release is supported. Please update before reporting a problem.

| Version | Supported |
| --- | --- |
| 6.2.x | yes |
| older | no |

## Reporting a vulnerability

Please report security problems privately through [GitHub Security Advisories](https://github.com/Hsoofi82/history-ghost/security/advisories/new). Do not open a public issue for a vulnerability.

Include, as far as you can:

- what the problem is and what an attacker could achieve
- the steps needed to reproduce it
- the browser and version you used

You can expect an acknowledgement within a few days and a fix or a clear explanation of why the report is not considered a vulnerability.

## What is in scope

History Ghost holds broad permissions, so the following are treated as security problems:

- any way to make the extension remove history entries that do not match its rules
- any way to make it send browsing data somewhere
- any way to inject code into the extension or the landing page
- any way to make the community-list download read from an address other than the intended GitHub repository

## What is out of scope

- pages that are removed because the word list matches them; that is a list-quality issue, not a vulnerability. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to improve the list.
- the fact that a local attacker with access to your computer can read your browser profile

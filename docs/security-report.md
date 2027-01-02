# Security report, version 1.2.0

Checked 26 December 2026. "Test" means an automated test in `test/tilewright.test.js` covers it.

| Item | State |
|---|---|
| Authentication | One owner password. Everything except the login page and its static files needs a session. Test |
| API keys hidden | Kept on the server, never in the YAML or any response, bound to the address they were saved for. Private calendar links are handled the same way. Not encrypted on disk. Test |
| Database locked down | No database. Data files are written with owner-only permissions on Linux. On Windows they get the permissions of their folder. Test |
| HTTPS | Built in; plain HTTP only redirects. Test for proxy mode, tests and a browser check for built-in mode |
| Password hashing | scrypt, N=2^17, random salt, one at a time. Test |
| Server-side validation | Every config save and hand edit goes through one strict schema. Test |
| XSS | No innerHTML anywhere; strict Content Security Policy without unsafe-inline; link addresses must be http or https. Test |
| Logging | Failed logins, bad codes, rate limits, blocked cross-site requests, refused uploads: `data/security.log`. Test |
| Admin locked down | The owner is the only role; first-run setup needs a code from the server log. Test |
| Parameterized queries | Not applicable, no database |
| Environment variables | Ports, proxy IP, host names and Docker address are checked at start |
| Rate limiting | 10 failed logins per 15 minutes; 1,500 requests per minute overall. Test |
| CORS | No cross-origin access is granted. Test |
| Security headers | Helmet defaults plus the policy above. HSTS is optional because it would affect every port on the same host name. Test |
| Session cookies | `__Host-` prefix, Secure, HttpOnly, SameSite=Strict, 14 days, stored hashed. Test |
| CSRF | Required custom header, Origin check and SameSite. Test |
| Password reset | Command on the server prints a single-use code that lasts 15 minutes and signs out all devices. Test |
| Uploads | PNG, JPG and WebP only, checked by content, 8 MB each, 200 files. Test |
| Prices verified on server | Not applicable |
| Debug off in production | Errors show a plain message; stack traces go only to the server log |
| Dependencies | `npm audit` found 0 vulnerabilities; all six packages that ship are in use. esbuild and postject are only used to build. CI fails on a high-severity finding |
| Exposed files | Requests for config, keys, `.env` and path traversal are refused. Test |
| Leaked secrets | None in the repository. `data/` and `.env` are ignored by git |

**Executables:** built by GitHub Actions from this repository. They are not code-signed. The Linux service runs as its own user and can only write to its data folder.

**Outside services (new in 1.1.0):** Open-Meteo receives the place in a Weather tile and Finnhub receives the symbols in a Stocks tile. Calendar files are limited to 10 MB and two seconds of work for repeating events, redirects are checked at every hop, and event titles are shown as plain text.

**Connected apps (new in 1.2.0):** tiles only read. Sign-in details go to the one address they were saved for, and sessions stay in memory. A refused key is not retried for 10 minutes, so a wrong password cannot lock the owner out of an app. SABnzbd and Tautulli only accept their key in the web address, so it may appear in those apps' own logs.

**Accepted risks:** `data/secrets.json` is readable to anyone with root on the machine or a copy of its backups.
A signed-in owner can point tiles at any address on the network, which is the purpose; link-local and metadata addresses are refused.
The review was done by the same author as the code, not an independent party.

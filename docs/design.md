# Tilewright: design and build plan

**Why:** Homarr looks right but restyling one widget needs CSS. Homepage is file-driven but has no visual editing.
Tilewright does both: click any tile to restyle it, and keep everything in one readable YAML file. Replaces the Lantern idea.

**Approaches considered**
1. Own app, Node + Express + plain front end (picked): full control of the editor, small, matches earlier choices.
2. Fork Homarr: 100+ integrations for free, but a large React/tRPC codebase to carry.
3. A visual editor on top of Homepage: bound to its layout model.

**Decisions**
- `shared/schema.js` defines every style setting and widget option once. The server validates with it; the browser builds the edit forms from it.
- `data/config.yaml` is the source of truth. Browser saves merge into the file so hand-written comments survive. Stale saves get 409.
- Secrets never enter the YAML or a response. They live in `data/secrets.json`, tied to the address they were entered for.
- One owner, one password. First-run and reset codes are printed on the server and expire.
- HTTPS on by default with a generated certificate, or behind a reverse proxy.
- Docker is reached only through a socket proxy that refuses writes.

**Not in v1:** multiple users, Kubernetes, 100+ built-in integrations, editing layout on a phone (styling works there).

**Build order, each with tests:** schema > config store > auth and security > outbound requests and widgets > HTTP app > front end > packaging > browser check.

# Tilewright

A self-hosted home dashboard. Click any tile to restyle it, drag to arrange, and keep it all in one YAML file.

## Install with Docker

Run this on the Linux VM or container that runs Docker (on Proxmox, a VM or LXC rather than the host itself).

```bash
cd tilewright
cp .env.example .env            # put this machine's IP address in it
mkdir -p data && sudo chown 1000:1000 data
docker compose up -d --build
docker compose logs tilewright  # shows your setup code
```

Open `https://YOUR-IP:7443`, accept the certificate warning, and enter the setup code to choose a password.
The warning appears because the certificate is made on your own machine. To use your own, replace `data/tls/key.pem` and `cert.pem` and restart.

**Without Docker:** Node 22 or newer and openssl, then `npm ci && npm start`. The setup code prints in the terminal.

## Use

- **Edit** turns on editing. Drag tiles, pull the corner to resize, click one to change its content and look.
- With the keyboard: Tab to a tile, arrows move it, Shift and arrows resize it, Enter opens it.
- **Undo** is Ctrl+Z. Changes save by themselves.
- Press `/` to find an app or search the web.
- **Look** has themes and board-wide settings. "Save as theme file" makes one to share.
- Moving tiles needs a window wider than 900 px. Styling works on a phone.

## The config file

`data/config.yaml` holds every board. Edit it by hand and open pages update within 10 seconds. Your comments are kept.
If the file has a mistake, Tilewright shows what is wrong and keeps the last version that worked. Older copies are in `data/backups`.

```yaml
version: 1
title: Tilewright
boards:
  - id: home
    name: Home
    style: { bgColor: "#1a222e", bgPattern: scales }
    tiles:
      - id: plex
        type: app            # app, media, docker, system, clock, search, bookmarks, api
        title: Plex
        x: 0                 # the board is 12 columns wide
        y: 0
        w: 2
        h: 2
        style: { tile: "#3a2f1c", radius: 24 }
        options: { url: "http://192.168.1.20:32400", icon: plex }
```

`shared/schema.js` lists every setting and its limits.

## Docker labels

Edit > Add > Find containers offers a tile for each container that publishes a port. Labels improve the result:

```yaml
labels:
  tilewright.name: Plex
  tilewright.url: http://192.168.1.20:32400
  tilewright.icon: plex
```

Existing `homepage.name`, `homepage.href` and `homepage.icon` labels work too.

## Proxmox

"This machine" in the System tile means the VM Tilewright runs in. To show the Proxmox host, choose "A Proxmox node" and add an API token:
Datacenter > Permissions > API Tokens, then give the token the `PVEAuditor` role on `/`. Enter it as `user@realm!tokenid=secret`.

## Settings

| Variable | Default | Use |
|---|---|---|
| `TILEWRIGHT_HOSTS` | host name | Addresses for the certificate. Delete `data/tls` after changing it |
| `TILEWRIGHT_HTTPS_PORT` / `TILEWRIGHT_HTTP_PORT` | 7443 / 7080 | Ports. HTTP only redirects |
| `TILEWRIGHT_PUBLIC_HTTPS_PORT` | HTTPS port | If Docker publishes HTTPS on another port |
| `TILEWRIGHT_DOCKER_API` | none | Address of the read-only Docker proxy |
| `TILEWRIGHT_PROXY` | none | IP of your reverse proxy. Turns off built-in HTTPS and serves HTTP on 7080 for the proxy only; block that port from everyone else |
| `TILEWRIGHT_HSTS` | off | `1` turns on HSTS. It affects every port on the same host name |
| `TILEWRIGHT_DATA` | `data` | Where everything is stored |

## Forgot the password

```bash
docker compose exec tilewright node server/index.js reset-password
```

Then open `/login?reset`. The code works for 15 minutes and signs out every device.

## Security

One owner password, hashed with scrypt. API keys are kept in `data/secrets.json`, readable only by the app's user, never sent to the browser and never sent to a different address than the one they were saved for. They are not encrypted on disk, so protect `data` and its backups. Failed logins and blocked requests go to `data/security.log`.

Icons come from the [dashboard-icons](https://github.com/homarr-labs/dashboard-icons) project, fetched once by the server. Font: Schibsted Grotesk (SIL Open Font License).

`npm test` runs the tests.

# Tilewright

A self-hosted homelab dashboard you restyle by clicking. Drag tiles where you want them, change how any of them looks, and keep it all in one YAML file.

![A Tilewright board with app tiles, a clock, Proxmox and Docker stats, and Plex activity](docs/images/dashboard.png)

## Features

- **Click to restyle.** Change the color, transparency, blur, corners, border, text and icon of any tile and see it live. No CSS.
- **Drag and resize**, with undo and redo, by mouse or keyboard.
- **Live tiles** for apps with up/down status, weather, stocks, calendars, Plex, Jellyfin, Proxmox, Docker, system stats and any JSON API, plus clock, search and bookmarks.
- **20 apps ready to connect,** including Sonarr, Radarr, qBittorrent, Pi-hole, AdGuard Home, Immich and Home Assistant.
- **Themes.** Start from six, use your own background image, and save a look as a file to share.
- **One readable config file.** Edit it in the browser or by hand. Your comments are kept.
- **Private by default.** Password login, built-in HTTPS, and API keys that never reach the browser.
- **One program.** Windows and Linux builds with nothing else to install.

Click a tile to edit it:

![Editing a Plex tile, with its address, icon and colors in a side panel](docs/images/editing.png)

Weather, stocks and calendars:

![Tiles for the weather forecast, stock prices, upcoming events and a month calendar](docs/images/daily.png)

Connected apps and Proxmox guests:

![Tiles for Sonarr, Pi-hole, qBittorrent and a list of Proxmox virtual machines and containers](docs/images/apps.png)

Or change the whole board at once:

![The Porcelain theme applied to the same board, with the theme picker open](docs/images/themes.png)

The screenshots use sample data.

## Install

Get the download for your system from the [latest release](https://github.com/xavlios/Tilewright/releases/latest). Everything is inside one program, so nothing else has to be installed.

### Linux (64-bit Intel or AMD)

```bash
tar xzf Tilewright-linux-x64.tar.gz
cd tilewright
sudo ./install.sh        # on a Proxmox host or container, log in as root and leave out sudo
```

This installs Tilewright as a service that starts with the computer, then prints the address and your setup code.
Everything lives in `/opt/tilewright`, with your data in `/opt/tilewright/data`.
To update, unpack a newer download somewhere else and run its `install.sh`. Your data is kept.

To try it without installing, run `./tilewright`.

Remove it with `systemctl disable --now tilewright`, then delete `/opt/tilewright` and `/etc/systemd/system/tilewright.service`.

### Windows

Unzip `Tilewright-windows-x64.zip` and open `Tilewright.exe`. The window shows the address and your setup code; closing it stops Tilewright.
The program is not signed, so Windows may show a SmartScreen warning the first time. Your data is in the `data` folder next to it.

### First visit

Open the address, accept the certificate warning, and enter the setup code to choose a password.
The warning appears because the certificate is made on your own machine. To use your own, replace `data/tls/key.pem` and `cert.pem` and restart.

### Other ways to run it

- **From source:** Node 22 or newer, then `npm ci && npm start`.
- **Docker:** `cp .env.example .env` and put the machine's IP in it, `mkdir -p data && sudo chown 1000:1000 data`, then `docker compose up -d --build`. The setup code is in `docker compose logs tilewright`.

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
        type: app            # app, service, proxmox, weather, stocks, calendar, media, docker, system, clock, search, bookmarks, api
        title: Plex
        x: 0                 # the board is 12 columns wide
        y: 0
        w: 2
        h: 2
        style: { tile: "#3a2f1c", radius: 24 }
        options: { url: "http://192.168.1.20:32400", icon: plex }
```

`shared/schema.js` lists every setting and its limits.

## Connected apps

Edit, then Add, then pick your app under "Connect an app". Enter its address and key, and press Save key. Each tile explains where to find the key.

| App | Shows |
|---|---|
| Sonarr, Radarr, Lidarr | Queue with progress, missing items, releases this week |
| Prowlarr, Bazarr | Indexer searches and grabs; missing subtitles |
| qBittorrent, Transmission, SABnzbd, NZBGet | Downloads with progress, and speeds |
| Pi-hole 6, AdGuard Home | Queries, blocked share, and a warning when blocking is off |
| Seerr, Overseerr, Jellyseerr | Requests by state |
| Tautulli | Who is watching Plex |
| Immich, Paperless-ngx, Audiobookshelf, Nextcloud | Library and storage totals |
| Home Assistant | People home, lights and switches, or up to 15 entities you choose |
| Uptime Kuma | Every monitor on a published status page |
| Speedtest Tracker | The latest result |

Tiles only read; they cannot pause, delete or switch anything. If an app refuses a key, Tilewright waits 10 minutes before trying again, because some apps lock you out after a few wrong tries. Saving the key again tries at once.

Your app isn't listed? The Custom API tile can show values from any JSON address.

## Weather, stocks and calendars

**Weather** needs only a city or postal code. Adding the state or country picks the right one, like `Boston, Massachusetts`. Forecasts come from [Open-Meteo](https://open-meteo.com), which is free for non-commercial use and receives the place you enter.

**Stocks** needs a free key from [Finnhub](https://finnhub.io/register). The free plan covers US stocks and funds and allows 60 lookups a minute. Each symbol is one lookup a minute, so keep it under about 50 symbols across all your tiles. Prices are for information only.

**Calendar** reads iCal links, up to eight per tile, as an upcoming list or a month. Add one under Calendars, paste its link and press Save link.

- **Google:** on a computer, open Calendar settings, pick the calendar, and copy "Secret address in iCal format".
- **Outlook:** in Settings, open Shared calendars, publish the calendar, and copy the ICS link.
- **iCloud:** share the calendar as a public calendar and copy its link.

Anyone with one of these links can read that calendar, so Tilewright treats it like a password: it is never written to the config file or shown again. Calendars refresh every 10 minutes, though Google and others can take hours to put new events in the link. Tilewright only reads calendars; it cannot change them.

## Docker

The Docker tile and container search appear once `TILEWRIGHT_DOCKER_API` is set. The Docker Compose setup does this for you.

Edit > Add > Find containers offers a tile for each container that publishes a port. Labels improve the result:

```yaml
labels:
  tilewright.name: Plex
  tilewright.url: http://192.168.1.20:32400
  tilewright.icon: plex
```

Existing `homepage.name`, `homepage.href` and `homepage.icon` labels work too.

## Proxmox

The Proxmox guests tile lists your virtual machines and containers with their CPU and memory use. The System tile can show the host itself. Both need an API token.

"This machine" in the System tile means the machine Tilewright runs on. If that is a VM or container and you want the Proxmox host, choose "A Proxmox node" in its settings.

Create one under Datacenter > Permissions > API Tokens, then give it the `PVEAuditor` role on `/` (Permissions > Add > API Token Permission). Enter it as `user@realm!tokenid=secret`.

## Settings

Put these in a file named `.env` next to the program (`/opt/tilewright/.env`) and restart it.

| Variable | Default | Use |
|---|---|---|
| `TILEWRIGHT_HOSTS` | none | Extra names for the certificate. The host name and current IP addresses are always included. Delete `data/tls` after changing it |
| `TILEWRIGHT_HTTPS_PORT` / `TILEWRIGHT_HTTP_PORT` | 7443 / 7080 | Ports. HTTP only redirects |
| `TILEWRIGHT_PUBLIC_HTTPS_PORT` | HTTPS port | If Docker publishes HTTPS on another port |
| `TILEWRIGHT_DOCKER_API` | none | Address of the read-only Docker proxy |
| `TILEWRIGHT_PROXY` | none | IP of your reverse proxy. Turns off built-in HTTPS and serves HTTP on 7080 for the proxy only; block that port from everyone else |
| `TILEWRIGHT_HSTS` | off | `1` turns on HSTS. It affects every port on the same host name |
| `TILEWRIGHT_DATA` | `data` | Where everything is stored. The Linux service can only write to `/opt/tilewright/data` |

## Forgot the password

```bash
sudo /opt/tilewright/tilewright reset-password     # Linux service
Tilewright.exe reset-password                      # Windows, in a terminal
```

Then open `/login?reset`. The code works for 15 minutes and signs out every device.

## Security

One owner password, hashed with scrypt. API keys are kept in `data/secrets.json`, readable only by the app's user, never sent to the browser and never sent to a different address than the one they were saved for. They are not encrypted on disk, so protect `data` and its backups. On Windows the files get the permissions of the folder they are in, so keep Tilewright inside your user folder. Failed logins and blocked requests go to `data/security.log`.

Icons come from the [dashboard-icons](https://github.com/homarr-labs/dashboard-icons) project, fetched once by the server. Font: Schibsted Grotesk (SIL Open Font License).

## Builds

Every push to `main` tests Tilewright and builds the Windows and Linux programs; they are under the run's Artifacts on the Actions tab.
Publishing a release attaches both to it. A separate Real apps run checks the connected-app tiles against real copies of 13 of them. `npm test` runs the tests, and `npm run build` builds for the system you are on.

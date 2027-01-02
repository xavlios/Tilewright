// One definition of every setting: the server validates with it, the browser builds forms from it.
const color = (label, def) => ({ type: 'color', label, default: def });
const num = (label, def, min, max, unit = '', step = 1) => ({ type: 'number', label, default: def, min, max, unit, step });
const text = (label, def = '', hint) => ({ type: 'text', label, default: def, hint });
const url = (label, hint) => ({ type: 'url', label, default: '', hint });
const bool = (label, def = false, hint) => ({ type: 'bool', label, default: def, hint });
const pick = (label, def, options) => ({ type: 'select', label, default: def, options });
const secret = (label, hint) => ({ type: 'secret', label, hint });
const insecure = bool('Allow self-signed certificate', false, 'Only for servers on your own network.');

export const TILE_STYLE = {
  tile: color('Tile color', '#2b3647'),
  accent: color('Accent', '#6fc3b2'),
  text: color('Text', '#edf1f7'),
  opacity: num('Tile opacity', 78, 0, 100, '%'),
  blur: num('Glass blur', 12, 0, 40, 'px'),
  radius: num('Corner radius', 16, 0, 48, 'px'),
  border: num('Border', 1, 0, 6, 'px'),
  textSize: num('Text size', 100, 60, 220, '%', 5),
  iconSize: num('Icon size', 100, 40, 220, '%', 5),
  align: pick('Align', 'center', { center: 'Center', left: 'Left' }),
};
export const BOARD_STYLE = {
  bgColor: color('Background', '#1a222e'),
  bgPattern: pick('Pattern', 'scales', { scales: 'Scales', brick: 'Brick', hex: 'Hexagon', none: 'None' }),
  bgImage: { type: 'image', label: 'Background image', default: '' },
  bgDim: num('Darken image', 35, 0, 90, '%'),
  gap: num('Gap', 6, 0, 24, 'px'),
  rowHeight: num('Row height', 88, 50, 160, 'px'),
  ...TILE_STYLE,
};

export const ENGINES = {
  duckduckgo: ['DuckDuckGo', 'https://duckduckgo.com/?q='],
  google: ['Google', 'https://www.google.com/search?q='],
  brave: ['Brave', 'https://search.brave.com/search?q='],
  bing: ['Bing', 'https://www.bing.com/search?q='],
  startpage: ['Startpage', 'https://www.startpage.com/do/search?q='],
};

// Apps with a ready-made tile. `key` is the hint for its key; without one the app needs no key.
const arrKey = 'In the app: Settings, General, API Key.';
export const SERVICES = {
  sonarr: { name: 'Sonarr', icon: 'sonarr', key: arrKey }, radarr: { name: 'Radarr', icon: 'radarr', key: arrKey }, lidarr: { name: 'Lidarr', icon: 'lidarr', key: arrKey },
  prowlarr: { name: 'Prowlarr', icon: 'prowlarr', key: arrKey }, bazarr: { name: 'Bazarr', icon: 'bazarr', key: arrKey },
  qbittorrent: { name: 'qBittorrent', icon: 'qbittorrent', key: 'Your sign-in as username:password, or an API key. Leave empty if it lets this machine in without one.', optional: true },
  transmission: { name: 'Transmission', icon: 'transmission', key: 'Your sign-in as username:password. Leave empty if it has none.', optional: true },
  sabnzbd: { name: 'SABnzbd', icon: 'sabnzbd', key: 'In SABnzbd: Config, General, API Key.' },
  nzbget: { name: 'NZBGet', icon: 'nzbget', key: 'Your sign-in as username:password.' },
  pihole: { name: 'Pi-hole', icon: 'pi-hole', key: 'An app password from Settings, Web interface / API. Needs Pi-hole 6. Leave empty if it has no password.', optional: true },
  adguard: { name: 'AdGuard Home', icon: 'adguard-home', key: 'Your sign-in as username:password. Leave empty if it has none.', optional: true },
  seerr: { name: 'Seerr, Overseerr or Jellyseerr', icon: 'overseerr', key: 'In the app: Settings, General, API Key.' },
  tautulli: { name: 'Tautulli', icon: 'tautulli', key: 'In Tautulli: Settings, Web Interface, API key.' },
  immich: { name: 'Immich', icon: 'immich', key: 'Made by an admin under Account Settings, API Keys.' },
  homeassistant: { name: 'Home Assistant', icon: 'home-assistant', key: 'A long-lived access token from your profile, Security.', detail: ['Entities', 'Up to 15, separated by commas, for example sensor.outdoor_temperature. Empty shows people, lights and switches.'] },
  uptimekuma: { name: 'Uptime Kuma', icon: 'uptime-kuma', detail: ['Status page', 'The part after /status/ in its address. The page must be published.'] },
  paperless: { name: 'Paperless-ngx', icon: 'paperless-ngx', key: 'A token from your profile.' },
  audiobookshelf: { name: 'Audiobookshelf', icon: 'audiobookshelf', key: 'In Audiobookshelf: Settings, API Keys.' },
  nextcloud: { name: 'Nextcloud', icon: 'nextcloud', key: 'The serverinfo token. Set one with: occ config:app:set serverinfo token --value yourtoken' },
  speedtest: { name: 'Speedtest Tracker', icon: 'speedtest-tracker', key: 'In the app: API Tokens, with permission to read results.' },
};

export const WIDGETS = {
  app: { name: 'App', about: 'A link with an icon and up/down status', w: 2, h: 2, refresh: 30, live: true, options: {
    url: url('Address'),
    icon: { type: 'icon', label: 'Icon', default: '' },
    status: bool('Check if it is up', true),
    ping: url('Check a different address', 'Leave empty to check the address above.'),
    newTab: bool('Open in a new tab', true),
    insecure } },
  media: { name: 'Plex or Jellyfin', about: 'Who is watching, and library counts', w: 4, h: 3, refresh: 15, live: true, options: {
    server: pick('Server', 'plex', { plex: 'Plex', jellyfin: 'Jellyfin' }),
    url: url('Address', 'For example http://192.168.1.20:32400'),
    token: secret('API key', 'Plex: your X-Plex-Token. Jellyfin: Dashboard, then API Keys.'),
    insecure } },
  service: { name: 'Connected app', about: 'Live numbers from an app you run', w: 4, h: 2, refresh: 15, live: true, options: {
    service: pick('App', 'sonarr', Object.fromEntries(Object.entries(SERVICES).map(([k, s]) => [k, s.name]))),
    url: url('Address', 'What you type to open it, for example http://192.168.1.20:8989'),
    token: secret('Key'),
    detail: text('Details'),
    insecure } },
  proxmox: { name: 'Proxmox guests', about: 'Your virtual machines and containers', w: 4, h: 4, title: 'Proxmox', refresh: 10, live: true, options: {
    url: url('Proxmox address', 'For example https://192.168.1.10:8006'),
    token: secret('Proxmox API token', 'user@realm!tokenid=secret, with the PVEAuditor role'),
    show: pick('Show', 'all', { all: 'All', running: 'Running only', stopped: 'Stopped only' }),
    insecure } },
  docker: { name: 'Docker', about: 'Containers and their state', w: 4, h: 3, refresh: 10, live: true, options: {
    show: pick('Show', 'all', { all: 'All containers', running: 'Running only', stopped: 'Stopped only' }) } },
  system: { name: 'System', about: 'CPU, memory and disk', w: 4, h: 2, refresh: 5, live: true, options: {
    source: pick('Read from', 'local', { local: 'This machine', proxmox: 'A Proxmox node' }),
    url: url('Proxmox address', 'For example https://192.168.1.10:8006'),
    node: text('Node name', 'pve'),
    token: secret('Proxmox API token', 'user@realm!tokenid=secret, with the PVEAuditor role'),
    insecure } },
  clock: { name: 'Clock', about: 'Time and date', w: 3, h: 2, options: {
    zone: text('Time zone', '', 'For example America/New_York. Empty uses this device.'),
    hour12: bool('12-hour clock', true),
    seconds: bool('Show seconds'),
    date: bool('Show date', true) } },
  search: { name: 'Search', about: 'Search the web', w: 5, h: 1, options: {
    engine: pick('Search engine', 'duckduckgo', Object.fromEntries(Object.entries(ENGINES).map(([k, v]) => [k, v[0]]))) } },
  bookmarks: { name: 'Bookmarks', about: 'A list of links', w: 3, h: 3, options: {
    links: { type: 'list', label: 'Links', default: [], max: 60, item: { name: text('Name'), url: url('Address') } } } },
  weather: { name: 'Weather', about: 'Conditions now and the days ahead', w: 4, h: 3, refresh: 900, live: true, options: {
    place: text('Place', '', 'A city or postal code, for example Boston, Massachusetts'),
    units: pick('Units', 'us', { us: 'Fahrenheit, mph', metric: 'Celsius, km/h' }),
    days: num('Days ahead', 5, 0, 7) } },
  stocks: { name: 'Stocks', about: 'Prices and the change today', w: 3, h: 3, refresh: 60, live: true, host: 'https://finnhub.io', options: {
    symbols: text('Symbols', '', 'Up to 20, separated by commas, for example AAPL, MSFT, SPY'),
    token: secret('Finnhub API key', 'Free at finnhub.io/register. The free plan covers US stocks and funds.') } },
  calendar: { name: 'Calendar', about: 'Upcoming events from Google, Outlook, iCloud or any iCal link', w: 4, h: 4, refresh: 600, live: true, options: {
    view: pick('Show', 'agenda', { agenda: 'Upcoming list', month: 'This month' }),
    days: num('Days ahead', 7, 1, 30),
    calendars: { type: 'list', label: 'Calendars', default: [], max: 8, item: {
      id: { type: 'id' }, name: text('Name'), color: color('Color', '#6fc3b2'),
      link: secret('Private iCal link', 'Google: Settings, your calendar, Secret address in iCal format. Outlook and iCloud: share or publish the calendar and copy the ICS link.') } } } },
  api: { name: 'Custom API', about: 'Show values from any JSON address', w: 3, h: 2, refresh: 30, live: true, options: {
    url: url('JSON address'),
    header: text('Key header', '', 'For example X-Api-Key or Authorization'),
    token: secret('Key'),
    fields: { type: 'list', label: 'Values', default: [], max: 12, item: {
      label: text('Label'), path: text('Path', '', 'For example data.items[0].name'), unit: text('Unit') } },
    insecure } },
};

const HEX = /^#[0-9a-f]{6}$/i;
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const UPLOAD = /^upload:[a-f0-9]{24}\.(png|jpg|webp)$/;
export const ICON = /^[a-z0-9][a-z0-9-]{0,79}$/;
export function isHttpUrl(v) {
  try { const u = new URL(v); return /^https?:$/.test(u.protocol) && !u.username && !u.password; } catch { return false; }
}

const checks = {
  color: v => HEX.test(v) || 'must be a color like #6fc3b2, in quotes',
  number: (v, f) => (typeof v === 'number' && v >= f.min && v <= f.max) || `must be a number from ${f.min} to ${f.max}`,
  bool: v => typeof v === 'boolean' || 'must be true or false',
  text: v => (typeof v === 'string' && v.length <= 300) || 'must be text up to 300 characters',
  url: v => v === '' || (typeof v === 'string' && v.length <= 2000 && isHttpUrl(v)) || 'must be a full http:// or https:// address without a username or password',
  select: (v, f) => (typeof v === 'string' && Object.hasOwn(f.options, v)) || `must be one of: ${Object.keys(f.options).join(', ')}`,
  icon: v => v === '' || (typeof v === 'string' && (ICON.test(v) || UPLOAD.test(v))) || 'must be an icon name like plex',
  image: v => v === '' || (typeof v === 'string' && UPLOAD.test(v)) || 'must be an uploaded image',
  id: v => (typeof v === 'string' && ID.test(v)) || 'must be lowercase letters, numbers and dashes',
  secret: () => 'must not be in this file. Enter keys in the browser editor',
};
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);

export function checkFields(value, fields, path, errors) {
  if (value === undefined) return;
  if (!isObj(value)) return void errors.push(`${path} must be a group of settings`);
  for (const [k, v] of Object.entries(value)) {
    const f = Object.hasOwn(fields, k) ? fields[k] : null;
    if (!f) { errors.push(`${path}.${k} is not a known setting`); continue; }
    if (f.type === 'list') {
      if (!Array.isArray(v) || v.length > f.max) errors.push(`${path}.${k} must be a list of up to ${f.max}`);
      else v.forEach((item, i) => checkFields(item ?? null, f.item, `${path}.${k}[${i}]`, errors));
      continue;
    }
    const ok = checks[f.type](v, f);
    if (ok !== true) errors.push(`${path}.${k} ${ok}`);
  }
}

function keys(value, allowed, path, errors) {
  if (!isObj(value)) { errors.push(`${path} must be a group of settings`); return false; }
  for (const k of Object.keys(value)) if (!allowed.includes(k)) errors.push(`${path}.${k} is not a known setting`);
  return true;
}

export function validate(cfg) {
  const errors = [];
  if (!keys(cfg, ['version', 'title', 'boards'], 'config', errors)) return errors;
  if (cfg.version !== 1) errors.push('version must be 1');
  if (typeof cfg.title !== 'string' || cfg.title.length > 60) errors.push('title must be text up to 60 characters');
  if (!Array.isArray(cfg.boards) || !cfg.boards.length || cfg.boards.length > 20) return [...errors, 'boards must be a list of 1 to 20 boards'];
  const seen = new Set();
  const id = (v, path) => {
    if (typeof v !== 'string' || !ID.test(v)) errors.push(`${path}.id must be lowercase letters, numbers and dashes`);
    else if (seen.has(v)) errors.push(`${path}.id "${v}" is used twice`);
    seen.add(v);
  };
  cfg.boards.forEach((b, i) => {
    const p = `boards[${i}]`;
    if (!keys(b, ['id', 'name', 'style', 'tiles'], p, errors)) return;
    id(b.id, p);
    if (typeof b.name !== 'string' || !b.name.trim() || b.name.length > 40) errors.push(`${p}.name must be text up to 40 characters`);
    checkFields(b.style, BOARD_STYLE, `${p}.style`, errors);
    if (!Array.isArray(b.tiles) || b.tiles.length > 200) return void errors.push(`${p}.tiles must be a list of up to 200 tiles`);
    b.tiles.forEach((t, j) => {
      const q = `${p}.tiles[${j}]`;
      if (!keys(t, ['id', 'type', 'title', 'x', 'y', 'w', 'h', 'style', 'options'], q, errors)) return;
      id(t.id, q);
      if (typeof t.type !== 'string' || !Object.hasOwn(WIDGETS, t.type)) return void errors.push(`${q}.type must be one of: ${Object.keys(WIDGETS).join(', ')}`);
      if (t.title !== undefined && (typeof t.title !== 'string' || t.title.length > 80)) errors.push(`${q}.title must be text up to 80 characters`);
      for (const [k, min, max] of [['x', 0, 11], ['y', 0, 999], ['w', 1, 12], ['h', 1, 24]])
        if (!Number.isInteger(t[k]) || t[k] < min || t[k] > max) errors.push(`${q}.${k} must be a whole number from ${min} to ${max}`);
      if (t.x + t.w > 12) errors.push(`${q} is wider than the 12 columns`);
      checkFields(t.style, TILE_STYLE, `${q}.style`, errors);
      checkFields(t.options, WIDGETS[t.type].options, `${q}.options`, errors);
    });
  });
  return errors;
}

export const defaults = fields => Object.fromEntries(Object.entries(fields).filter(([, f]) => f.type !== 'secret').map(([k, f]) => [k, f.default]));
export const optionsOf = t => ({ ...defaults(WIDGETS[t.type].options), ...t.options });

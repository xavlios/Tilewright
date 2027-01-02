import { request, getJson } from './request.js';
import { fail } from './config.js';

// Each app returns { stats: [{ label, value, as? }], rows: [{ text, note?, progress?, state? }] }.
// Calls run one after another so a wrong key costs one failed sign-in, not several.
const join = (base, p) => base.replace(/\/+$/, '') + p;
const basic = key => (key ? { authorization: `Basic ${Buffer.from(key).toString('base64')}` } : {});
const stat = (label, value, as) => ({ label, value: value ?? 0, as });
const percent = (done, total) => (total > 0 ? Math.max(0, Math.min(100, Math.round(done / total * 100))) : 0);
const refused = () => Object.assign(fail(502, 'The key was refused. Correct it in the tile settings'), { refused: true });

// Sign-ins that hand out a session are reused until the app says they are over.
const sessions = new Map();
async function signedIn(id, login, use) {
  const old = sessions.get(id);
  if (old) try { return await use(await old); } catch (e) { if (!e.refused) throw e; }
  const fresh = login();
  if (sessions.size > 200) sessions.clear();
  sessions.set(id, fresh);
  try { return await use(await fresh); } catch (e) { sessions.delete(id); throw e; }
}

const arr = (version, upcoming) => async c => {
  const get = p => c.get(`/api/${version}${p}`, { 'x-api-key': c.key });
  const queue = await get('/queue?pageSize=8'), missing = await get('/wanted/missing?pageSize=1');
  const day = d => new Date(Date.now() + d * 86400_000).toISOString(), soon = await get(`/calendar?start=${day(0)}&end=${day(7)}&includeSeries=true&includeArtist=true`);
  return { stats: [stat('In queue', queue.totalRecords), stat('Missing', missing.totalRecords), stat('This week', soon.length)],
    rows: [...queue.records.map(r => ({ text: r.title, progress: percent(r.size - r.sizeleft, r.size), state: ['warning', 'error'].includes(r.trackedDownloadStatus) ? 'warn' : undefined })),
      ...soon.slice(0, 8).map(upcoming)] };
};
const date = (...options) => options.find(d => d && Date.parse(d) > Date.now() - 86400_000) ?? options.find(Boolean);

const APPS = {
  sonarr: arr('v3', e => ({ text: `${e.series?.title ?? ''} ${e.seasonNumber}x${String(e.episodeNumber).padStart(2, '0')}`.trim(), date: e.airDateUtc })),
  radarr: arr('v3', m => ({ text: m.title, date: date(m.digitalRelease, m.physicalRelease, m.inCinemas) })),
  lidarr: arr('v1', a => ({ text: [a.artist?.artistName, a.title].filter(Boolean).join(': '), date: a.releaseDate })),
  async prowlarr(c) {
    const head = { 'x-api-key': c.key }, list = await c.get('/api/v1/indexer', head), { indexers = [] } = await c.get('/api/v1/indexerstats', head);
    const sum = k => indexers.reduce((n, i) => n + (i[k] ?? 0), 0);
    return { stats: [stat('Indexers', list.filter(i => i.enable).length), stat('Searches', sum('numberOfQueries')), stat('Grabs', sum('numberOfGrabs')), stat('Failed', sum('numberOfFailedQueries'))] };
  },
  async bazarr(c) {
    const head = { 'x-api-key': c.key }, movies = await c.get('/api/movies/wanted?start=0&length=1', head), episodes = await c.get('/api/episodes/wanted?start=0&length=1', head);
    return { stats: [stat('Movies missing subtitles', movies.total), stat('Episodes missing subtitles', episodes.total)] };
  },
  async qbittorrent(c) {
    const load = async head => {
      const t = await c.get('/api/v2/transfer/info', head), list = await c.get('/api/v2/torrents/info?filter=downloading&limit=30', head);
      return { stats: [stat('Downloading', list.length), stat('Down', t.dl_info_speed, 'rate'), stat('Up', t.up_info_speed, 'rate')], rows: list.map(x => ({ text: x.name, progress: percent(x.progress, 1) })) };
    };
    if (!c.key.includes(':')) return load(c.key ? { authorization: `Bearer ${c.key}` } : {}); // an API key, or no sign-in needed on this network
    return signedIn(`qb ${c.url} ${c.key}`, async () => {
      const [username, ...rest] = c.key.split(':');
      const r = await c.send('/api/v2/auth/login', { 'content-type': 'application/x-www-form-urlencoded', referer: new URL(c.url).origin }, new URLSearchParams({ username, password: rest.join(':') }).toString());
      const cookie = (r.headers['set-cookie'] ?? []).map(s => s.split(';')[0]).join('; ');
      if (!cookie) throw refused();
      return { cookie };
    }, load);
  },
  async transmission(c) {
    const body = JSON.stringify({ method: 'torrent-get', arguments: { fields: ['name', 'percentDone', 'status', 'rateDownload', 'rateUpload'] } });
    const ask = id => c.send('/transmission/rpc', { ...basic(c.key), 'content-type': 'application/json', ...(id ? { 'x-transmission-session-id': id } : {}) }, body);
    let r = await ask();
    if (r.status === 409) r = await ask(r.headers['x-transmission-session-id']);
    const list = c.parse(r).arguments?.torrents ?? [], sum = k => list.reduce((n, t) => n + t[k], 0), active = list.filter(t => t.status === 4);
    return { stats: [stat('Downloading', active.length), stat('Seeding', list.filter(t => t.status === 6).length), stat('Down', sum('rateDownload'), 'rate'), stat('Up', sum('rateUpload'), 'rate')],
      rows: active.slice(0, 30).map(t => ({ text: t.name, progress: percent(t.percentDone, 1) })) };
  },
  async sabnzbd(c) {
    const { queue: q } = await c.get(`/api?mode=queue&output=json&limit=30&apikey=${encodeURIComponent(c.key)}`).catch(e => { throw /not JSON/.test(e.message) ? refused() : e; });
    if (!q) throw refused();
    return { stats: [stat('In queue', q.noofslots), stat('Down', Number(q.kbpersec) * 1024, 'rate'), stat('Time left', q.paused ? 'Paused' : q.timeleft)], rows: q.slots.map(s => ({ text: s.filename, progress: Number(s.percentage) })) };
  },
  async nzbget(c) {
    const { result: s } = await c.get('/jsonrpc/status', basic(c.key)), { result: list } = await c.get('/jsonrpc/listgroups', basic(c.key));
    return { stats: [stat('In queue', list.length), stat('Down', s.DownloadRate, 'rate'), stat('Left', s.RemainingSizeMB * 1048576, 'bytes')], rows: list.slice(0, 30).map(g => ({ text: g.NZBName, progress: percent(g.FileSizeMB - g.RemainingSizeMB, g.FileSizeMB) })) };
  },
  async pihole(c) {
    const load = async head => {
      const d = await c.get('/api/stats/summary', head), b = await c.get('/api/dns/blocking', head);
      return { stats: [stat('Queries', d.queries.total), stat('Blocked', d.queries.blocked), stat('Share blocked', d.queries.percent_blocked, 'percent'), stat('On the list', d.gravity.domains_being_blocked)], rows: b.blocking === 'enabled' ? [] : [{ text: 'Blocking is off', state: 'warn' }] };
    };
    if (!c.key) return load({});
    return signedIn(`pihole ${c.url} ${c.key}`, async () => {
      const r = await c.send('/api/auth', { 'content-type': 'application/json' }, JSON.stringify({ password: c.key }));
      if (r.status === 404) throw fail(502, 'This needs Pi-hole 6 or newer');
      const { session } = c.parse(r);
      if (!session?.valid) throw refused();
      return { 'x-ftl-sid': session.sid };
    }, load);
  },
  async adguard(c) {
    const s = await c.get('/control/stats', basic(c.key)), { protection_enabled: on } = await c.get('/control/status', basic(c.key));
    return { stats: [stat('Queries', s.num_dns_queries), stat('Blocked', s.num_blocked_filtering), stat('Share blocked', percent(s.num_blocked_filtering, s.num_dns_queries), 'percent'), stat('Answer time', s.avg_processing_time * 1000, 'ms')], rows: on ? [] : [{ text: 'Protection is off', state: 'warn' }] };
  },
  async seerr(c) {
    const n = await c.get('/api/v1/request/count', { 'x-api-key': c.key });
    return { stats: [stat('Waiting', n.pending), stat('Approved', n.approved), stat('Processing', n.processing), stat('Available', n.available)] };
  },
  async tautulli(c) {
    const { response: r } = await c.get(`/api/v2?cmd=get_activity&apikey=${encodeURIComponent(c.key)}`);
    if (r?.result !== 'success') throw refused();
    return { stats: [stat('Watching', Number(r.data.stream_count ?? 0)), stat('Bandwidth', Number(r.data.total_bandwidth ?? 0) * 1000, 'bits')], rows: (r.data.sessions ?? []).map(s => ({ text: s.full_title, note: s.state === 'paused' ? `${s.friendly_name}, paused` : s.friendly_name, progress: Number(s.progress_percent) })) };
  },
  async immich(c) {
    const s = await c.get('/api/server/statistics', { 'x-api-key': c.key });
    return { stats: [stat('Photos', s.photos), stat('Videos', s.videos), stat('Used', s.usage, 'bytes')] };
  },
  async homeassistant(c) {
    const head = { authorization: `Bearer ${c.key}` }, ids = c.detail.split(/[\s,]+/).filter(Boolean);
    if (ids.length > 15 || ids.some(i => !/^[a-z0-9_]+\.[a-z0-9_]+$/.test(i))) throw fail(400, 'Use up to 15 entity names like sensor.living_room_temperature');
    if (ids.length) {
      const rows = [];
      for (const id of ids) {
        const r = await c.raw(`/api/states/${id}`, head);
        if (r.status === 404) { rows.push({ text: id, note: 'Not found' }); continue; }
        const e = c.parse(r);
        rows.push({ text: e.attributes?.friendly_name ?? id, note: [e.state, e.attributes?.unit_of_measurement].filter(Boolean).join(' ') });
      }
      return { stats: [], rows };
    }
    const count = (domain, state) => `{{ states.${domain}|selectattr('state','eq','${state}')|list|count }}`;
    const r = await c.send('/api/template', { ...head, 'content-type': 'application/json' }, JSON.stringify({ template: `[${count('person', 'home')},${count('light', 'on')},${count('switch', 'on')}]` }));
    const [people, lights, switches] = c.parse(r);
    return { stats: [stat('People home', people), stat('Lights on', lights), stat('Switches on', switches)] };
  },
  async uptimekuma(c) {
    if (!/^[a-z0-9-]+$/i.test(c.detail)) throw fail(400, 'Add the name of a status page, the part after /status/');
    const page = await c.get(`/api/status-page/${c.detail}`), { heartbeatList: beats, uptimeList: up } = await c.get(`/api/status-page/heartbeat/${c.detail}`);
    const rows = page.publicGroupList.flatMap(g => g.monitorList).map(m => {
      const s = beats[m.id]?.at(-1)?.status, day = up[`${m.id}_24`];
      return { text: m.name, note: s === 0 ? 'Down' : s === 3 ? 'Maintenance' : day === undefined ? undefined : `${(day * 100).toFixed(1)}%`, state: s === 1 ? 'up' : s === 0 ? 'down' : 'warn' };
    }).sort((a, b) => (a.state === 'up') - (b.state === 'up'));
    return { stats: [stat('Up', rows.filter(r => r.state === 'up').length), stat('Down', rows.filter(r => r.state === 'down').length)], rows };
  },
  async paperless(c) {
    const s = await c.get('/api/statistics/', { authorization: `Token ${c.key}` });
    return { stats: [stat('Documents', s.documents_total), stat('In inbox', s.documents_inbox)] };
  },
  async audiobookshelf(c) {
    const head = { authorization: `Bearer ${c.key}` }, { libraries } = await c.get('/api/libraries', head), stats = [];
    for (const l of libraries.slice(0, 6)) stats.push(stat(l.name, (await c.get(`/api/libraries/${encodeURIComponent(l.id)}/stats`, head)).totalItems));
    return { stats };
  },
  async nextcloud(c) {
    const { nextcloud: n, activeUsers: a } = (await c.get('/ocs/v2.php/apps/serverinfo/api/v1/info?format=json', { 'nc-token': c.key, 'ocs-apirequest': 'true' })).ocs.data;
    return { stats: [stat('Files', n.storage.num_files), stat('Free', n.system.freespace, 'bytes'), stat('Active today', a.last24hours)] };
  },
  async speedtest(c) {
    const { data: d } = await c.get('/api/v1/results/latest', { authorization: `Bearer ${c.key}` });
    return { stats: [stat('Down', d.download * 8, 'bits'), stat('Up', d.upload * 8, 'bits'), stat('Ping', Number(d.ping), 'ms')] };
  },
};

export async function service(o, key) {
  const opt = headers => ({ insecure: o.insecure, max: 10_000_000, timeout: 10_000, headers: { accept: 'application/json', ...headers } });
  const c = {
    url: o.url, key, detail: o.detail.trim(),
    get: (p, headers) => getJson(join(o.url, p), opt(headers)),
    raw: (p, headers) => request(join(o.url, p), opt(headers)),
    send: (p, headers, body) => request(join(o.url, p), { ...opt(headers), method: 'POST', body }),
    parse(r) {
      if (r.status === 401 || r.status === 403) throw refused();
      if (r.status >= 300) throw fail(502, `It answered with an error (${r.status})`);
      try { return JSON.parse(r.body); } catch { throw fail(502, 'The answer was not JSON'); }
    },
  };
  let d;
  try { d = await APPS[o.service](c); } catch (e) {
    if (e.expose) throw e;
    throw fail(502, 'That app sent an answer Tilewright does not understand. Check the address and the app version'); // a different app, or a changed API
  }
  return { stats: d.stats, rows: (d.rows ?? []).slice(0, 40).map(r => ({ ...r, text: String(r.text ?? '').slice(0, 200) })) };
}

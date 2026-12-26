export const $ = (s, el = document) => el.querySelector(s);

// Builds elements without innerHTML, so names and API values can never become markup.
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'vars') for (const [n, x] of Object.entries(v)) el.style.setProperty(n, x);
    else if (k === 'value' || k === 'checked') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter(k => k !== null && k !== undefined && k !== false));
  return el;
}

export function svgUse(href, label) {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), use = document.createElementNS(ns, 'use');
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label); use.setAttribute('href', href); svg.append(use);
  return svg;
}

export async function api(method, url, body) {
  let r;
  try {
    r = await fetch(url, { method, headers: { 'x-tilewright': '1', ...(body && !(body instanceof Blob) ? { 'content-type': 'application/json' } : {}) },
      body: body instanceof Blob ? body : body && JSON.stringify(body) });
  } catch { throw new Error('Tilewright is not answering. Check that it is running'); }
  if (r.status === 401 && !url.startsWith('/api/login')) { location.href = '/login'; await new Promise(() => {}); }
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(json.error ?? `Something went wrong (${r.status})`), { status: r.status });
  return json;
}

let timer;
export function toast(text, action) {
  const t = $('#toast');
  t.replaceChildren(text, action ? h('button', { onclick: () => { t.hidden = true; action.run(); } }, action.label) : '');
  t.hidden = false; clearTimeout(timer); timer = setTimeout(() => { t.hidden = true; }, 5000);
}

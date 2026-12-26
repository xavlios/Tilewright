import ICAL from 'ical.js';

// Wall-clock time in a named zone, for feeds that name a zone without defining it.
function fromZone(t, timeZone) {
  const wall = Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second);
  const f = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  const offset = ms => { const p = Object.fromEntries(f.formatToParts(ms).map(x => [x.type, Number(x.value)])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms; };
  const guess = wall - offset(wall);
  return wall - offset(guess);
}
const day = t => `${String(t.year).padStart(4, '0')}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`;

// Events between two times. All-day events stay plain dates, so they never shift with the viewer's time zone.
export function parseCalendar(text, from, to, budgetMs = 2000) {
  const root = new ICAL.Component(ICAL.parse(text));
  if (root.name !== 'vcalendar') throw new Error('not a calendar');
  const events = root.getAllSubcomponents('vevent').map(c => new ICAL.Event(c));
  const moved = new Map(); // uid -> occurrences that were edited on their own
  for (const e of events) if (e.isRecurrenceException()) moved.set(e.uid, (moved.get(e.uid) ?? new Set()).add(e.recurrenceId.toString()));
  const stop = Date.now() + budgetMs, out = [];

  for (const e of events) {
    if (!e.startDate || String(e.component.getFirstPropertyValue('status')).toUpperCase() === 'CANCELLED') continue;
    const tzid = e.component.getFirstProperty('dtstart').getFirstParameter('tzid');
    let named = null;
    if (tzid && !root.getTimeZoneByID(tzid)) try { new Intl.DateTimeFormat('en-US', { timeZone: tzid }); named = tzid; } catch { /* unknown name: treat as local time */ }
    const ms = t => (named ? fromZone(t, named) : t.toJSDate().getTime());
    const length = Math.max(0, e.duration.toSeconds() * 1000);
    // Returns false once occurrences are past the window.
    const add = t => {
      const begin = t.isDate ? Date.UTC(t.year, t.month - 1, t.day) : ms(t);
      if (begin >= to) return false;
      if (begin + Math.max(length, 1) > from) {
        const title = String(e.summary ?? '').slice(0, 200) || 'Busy';
        out.push(t.isDate ? { title, allDay: true, start: day(t), end: new Date(begin + Math.max(length, 86400_000) - 86400_000).toISOString().slice(0, 10), at: begin }
          : { title, start: new Date(begin).toISOString(), end: new Date(begin + length).toISOString(), at: begin });
      }
      return true;
    };
    if (!e.isRecurring() || e.isRecurrenceException()) { add(e.startDate); continue; }
    const edited = moved.get(e.uid), it = e.iterator();
    for (let t; (t = it.next()) && Date.now() < stop;) if (!edited?.has(t.toString()) && !add(t)) break;
  }
  return { name: String(root.getFirstPropertyValue('x-wr-calname') ?? '').slice(0, 60), events: out };
}

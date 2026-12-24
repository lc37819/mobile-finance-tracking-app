/* Odds engine: prices questions about your money by replaying your own spending days.
   Pure functions, no DOM. Days are integers (days since 1970-01-01, calendar days, no time zone). */
(function (root) {
const CATS = [
  ['groceries', 'Groceries', .24], ['eating', 'Eating out', .22], ['transport', 'Transport', .14],
  ['shopping', 'Shopping', .14], ['fun', 'Fun', .10], ['health', 'Health', .06], ['home', 'Home', .05],
  ['bills', 'Rent and bills', 0], ['subs', 'Subscriptions', 0], ['other', 'Everything else', .05]
];
const CI = Object.fromEntries(CATS.map((c, i) => [c[0], i])), C = CATS.length, OTHER = CI.other;
const ci = c => c in CI ? CI[c] : OTHER, BILLS = [CI.bills, CI.subs];   // 'every' means everyday spending: all but these
const dn = iso => { const [y, m, d] = iso.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
const iso = n => new Date(n * 864e5).toISOString().slice(0, 10);
const dow = n => (n + 4) % 7;                       // 0 = Sunday
const weekStart = n => n - (dow(n) + 6) % 7;        // Monday
const ymd = n => { const d = new Date(n * 864e5); return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]; };
const monthStart = n => { const [y, m] = ymd(n); return Math.round(Date.UTC(y, m, 1) / 864e5); };
const monthEnd = n => { const [y, m] = ymd(n); return Math.round(Date.UTC(y, m + 1, 0) / 864e5); };
const period = (kind, n) => kind === 'week' ? [weekStart(n), weekStart(n) + 6] : [monthStart(n), monthEnd(n)];

/* Every date a repeating item lands on, from a to b inclusive. */
function occurrences(r, a, b) {
  const lo = Math.max(a, dn(r.from)), hi = r.until ? Math.min(b, dn(r.until)) : b, out = [];
  if (hi < lo) return out;
  const an = dn(r.anchor);
  if (r.freq === 'weekly' || r.freq === 'biweekly') {
    const s = r.freq === 'weekly' ? 7 : 14;
    for (let d = lo + (((an - lo) % s) + s) % s; d <= hi; d += s) out.push(d);
  } else {
    const day = ymd(an)[2];
    for (let m = monthStart(lo); m <= hi; m = monthEnd(m) + 1) {
      const last = monthEnd(m);
      const days = r.freq === 'semimonthly' ? [m + 14, last] : [Math.min(m + day - 1, last)];
      for (const d of days) if (d >= lo && d <= hi) out.push(d);
    }
  }
  return out;
}

/* Turn stored documents into lists. */
function unpack(docs) {
  const tx = [], rec = [], markets = [], bets = [];
  for (const id in docs) {
    const b = docs[id]; if (!b) continue;
    if (id.startsWith('m-')) { for (const k in b.t || {}) { const t = b.t[k]; if (t && !t.del && /^\d{4}-\d\d-\d\d$/.test(t.date) && isFinite(t.amt)) tx.push({ ...t, id: k, day: dn(t.date) }); } }
    else if (id.startsWith('r-') && b.from && b.anchor && b.amt >= 0) rec.push({ ...b, id });
    else if (id.startsWith('k-') && b.type && b.start && b.end) markets.push({ ...b, id, s: dn(b.start), e: dn(b.end) });
    else if (id.startsWith('b-') && b.stake && b.price) bets.push({ ...b, id });
  }
  tx.sort((a, b) => b.day - a.day || b.at - a.at);
  return { settings: docs.settings || null, tx, rec, markets, bets };
}

/* Facts known at the end of day `asOf` (or part-way through it when live). */
function facts(data, asOf, live) {
  const st = data.settings, anchor = dn(st.anchorDate);
  const sign = t => t.dir === 'in' ? t.amt : t.dir === 'out' ? -t.amt : t.dir === 'adj' ? t.amt : 0;   // adj: a signed balance correction
  const net = {};                                    // money in or out by day
  const fixes = data.tx.filter(t => t.dir === 'adj').sort((a, b) => a.day - b.day || a.at - b.at);
  const add = (d, v) => { net[d] = (net[d] || 0) + v; };
  let late = 0;                                      // logged on the anchor day, after the balance was typed in
  for (const t of data.tx) {
    if (t.day > asOf && t.day > anchor) continue;
    if (t.day === anchor && t.at > st.anchorAt) late += sign(t);   // logged after the balance was typed in
    else add(t.day, sign(t));
    if (t.day > anchor || t.day === anchor && t.at > st.anchorAt) {  // logged after a later correction: the bank balance typed in then already had it
      const fix = fixes.find(a => a.day > t.day && a.at < t.at); if (fix && fix.day <= asOf) add(fix.day, -sign(t));
    }
  }
  const first = Math.min(anchor, asOf, dn(st.start), ...data.markets.map(m => m.s)) - 1;
  for (const r of data.rec) for (const d of occurrences(r, first, Math.max(asOf, anchor))) add(d, r.dir === 'in' ? r.amt : -r.amt);
  const balanceAt = d => {
    let b = st.balance;
    if (d >= anchor) b += late;
    if (d >= anchor) for (let x = anchor + 1; x <= d; x++) b += net[x] || 0;
    else for (let x = anchor; x > d; x--) b -= net[x] || 0;
    return b;
  };
  // everyday spending by day; a payment that matches a repeating item is not a habit
  const c100 = x => Math.round(x * 100), repeats = t => data.rec.some(r => r.dir === 'out' && (c100(r.amt) === c100(t.amt) || r.cat === t.cat && Math.abs(r.amt - t.amt) <= r.amt * .01));
  const byDay = {};
  for (const t of data.tx) if (t.dir === 'out' && t.day <= asOf) (byDay[t.day] = byDay[t.day] || []).push([ci(t.cat), t.amt, !!t.once || repeats(t)]);
  // how far back the record is continuous (no gap over 10 days)
  let start = dn(st.start);
  for (const d of Object.keys(byDay).map(Number).sort((a, b) => b - a)) if (d < start && start - d <= 10) start = d;
  return { asOf, live: !!live, balanceAt, byDay, start, sav: data.sav || (() => 0), rec: data.rec, st };
}

/* Actual spending in a scope between two days. */
function spent(f, scope, a, b) {
  let s = 0;
  for (let d = a; d <= Math.min(b, f.asOf); d++) for (const [c, v] of f.byDay[d] || []) if (scope === 'every' || CATS[c][0] === scope) s += scope === 'every' && BILLS.includes(c) ? 0 : v;
  if (scope !== 'every') for (const r of f.rec) if (r.dir === 'out' && CATS[ci(r.cat)][0] === scope) s += r.amt * occurrences(r, a, Math.min(b, f.asOf)).length;
  return s;
}
function quietDays(f, a, b) { let n = 0; for (let d = Math.max(a, f.start); d <= b; d++) if (!(f.byDay[d] || []).length) n++; return n; }
function lowest(f, a, b) { let m = Infinity; for (let d = a; d <= Math.min(b, f.asOf); d++) m = Math.min(m, f.balanceAt(d)); return m; }

/* What a market stands at now. known: true/false once nothing can change it. */
function status(f, m) {
  const done = f.asOf > m.e || (!f.live && f.asOf === m.e), cents = x => Math.round(x * 100);
  let now, known = null;
  if (m.type === 'budget') { now = spent(f, m.scope, m.s, m.e); if (cents(now) > cents(m.amount)) known = false; else if (done) known = true; }
  else if (m.type === 'quiet') { now = quietDays(f, m.s, Math.min(m.e, f.asOf - (f.live ? 1 : 0))); if (now >= m.amount) known = true; else if (done || now + (m.e - f.asOf + (f.live && !(f.byDay[f.asOf] || []).length ? 1 : 0)) < m.amount) known = false; }
  else if (m.type === 'target') { now = f.balanceAt(Math.min(f.asOf, m.e)) + (m.acc ? f.sav(Math.min(f.asOf, m.e)) : 0); if (done) known = cents(now) >= cents(m.amount); }
  else { now = lowest(f, m.s, Math.min(m.e, f.asOf - (f.live ? 1 : 0))); if (cents(now) < cents(m.amount)) known = false; else if (done) known = true; now = f.balanceAt(Math.min(f.asOf, m.e)); }
  return { now, known, done };
}

function habit(f) {
  const lo = Math.max(f.start, f.asOf - 90), all = [], by = [[], [], [], [], [], [], []];
  for (let d = lo; d < f.asOf; d++) {
    const items = (f.byDay[d] || []).filter(x => !x[2]);
    all.push(items); by[dow(d)].push(items);
  }
  const w = Math.min(1, all.length / 28), priorDay = (f.st.weekly || 0) / 7;
  const mean = CATS.map((c, i) => { let s = 0; for (const it of all) for (const [k, v] of it) if (k === i) s += v; return w * (all.length ? s / all.length : 0) + (1 - w) * priorDay * c[2]; });
  return { all, by: by.map(x => x.length > 3 ? x : all), w, n: all.length, priorDay, mean };
}

const cum = []; CATS.reduce((a, c, i) => cum[i] = a + c[2], 0);
function hash(p, d, k) {
  let h = Math.imul(p + 1, 0x9E3779B1) ^ Math.imul(d + 11, 0x85EBCA6B) ^ Math.imul(k + 3, 0xC2B2AE35);
  h = Math.imul(h ^ h >>> 15, 0x2C1B3C6D); h = Math.imul(h ^ h >>> 12, 0x297A2D39);
  return ((h ^ h >>> 15) >>> 0) / 4294967296;
}

/* Play the future forward `paths` times.
   f.live: the rest of today is still to come. opt: horizon, keep (store balances), mul (per-category spending multiplier) */
function simulate(f, markets, opt = {}) {
  const N = opt.paths || 2000, K = opt.horizon || 90, t0 = f.asOf;
  const open = markets.map(m => ({ m, st: status(f, m), hits: 0 }));
  const live = open.filter(o => o.st.known === null && o.m.s <= t0 && !o.st.done);
  const H = Math.max(K, 1, ...live.map(o => o.m.e - t0));
  const hb = habit(f), start = f.balanceAt(t0);
  // repeating items ahead
  const recNet = new Float64Array(H + 1), recCat = [];
  for (const r of f.rec) for (const d of occurrences(r, t0 + 1, t0 + H)) {
    const j = d - t0;
    if (r.dir === 'in') { recNet[j] += r.amt; }
    else { recNet[j] -= r.amt; recCat.push([j, ci(r.cat), r.amt]); }
  }
  const ends = Array.from({ length: H + 1 }, () => []);
  for (const o of live) {
    const m = o.m, T = m.e - t0; ends[T].push(o);
    o.c = m.scope === 'every' ? -1 : ci(m.scope);
    if (m.type === 'budget') o.base = o.st.now + (o.c < 0 ? 0 : recCat.reduce((a, r) => a + (r[0] <= T && r[1] === o.c ? r[2] : 0), 0));
    o.floor = m.type === 'floor'; o.add = m.acc ? f.sav(t0) : 0;
  }
  const floors = live.filter(o => o.floor);
  const sigma = .10 + .5 / Math.sqrt(Math.max(7, hb.n));
  const mul = new Float64Array(C).fill(1); if (opt.mul) for (let i = 0; i < C; i++) mul[i] *= opt.mul[i];
  const todayBy = new Float64Array(C); let todayAny = false;
  for (const [c, v] of f.byDay[t0] || []) { todayBy[c] += v; todayAny = true; }
  const keep = opt.keep ? new Float32Array(N * (K + 1)) : null;
  const mins = new Float64Array(N), minPay = new Float64Array(N), broke = new Int32Array(N);
  const cat = new Float64Array(C), today = new Float64Array(C);
  for (let p = 0; p < N; p++) {
    let bal = start, tot = 0, quiet = 0, lo = f.live ? Infinity : bal, lp = lo, dead = -1;
    cat.fill(0);
    const z = Math.sqrt(-2 * Math.log(1 - hash(p, 0, 7))) * Math.cos(6.283185307 * hash(p, 0, 8));
    const scale = Math.exp(sigma * z - sigma * sigma / 2);
    for (const o of floors) o.low = Infinity;
    for (let j = f.live ? 0 : 1; j <= H; j++) {
      const d = t0 + j, u = hash(p, d, 1); let day = 0, any = false;
      {
        if (u < hb.w) {
          const pool = hb.by[dow(d)], items = pool[Math.floor(u / hb.w * pool.length)];
          if (j) for (const [c, v] of items) { const x = v * scale * mul[c]; cat[c] += x; day += x; any = any || x > 0; }
          else { today.fill(0); for (const [c, v] of items) today[c] += v * scale * mul[c]; }
        } else {
          if (!j) today.fill(0);
          const u2 = hash(p, d, 2);
          if (u2 < .75 && hb.priorDay) {
            const x0 = hb.priorDay / .75 * -Math.log(1 - hash(p, d, 3)) * scale, q = hash(p, d, 4);
            let c = 0; while (c < C - 1 && q >= cum[c]) c++;
            const x = x0 * mul[c];
            if (j) { cat[c] += x; day += x; any = x > 0; } else today[c] = x;
          }
        }
      }
      if (!j) {                                      // the rest of today: only what is not already logged
        any = todayAny;
        for (let c = 0; c < C; c++) { if (today[c] > 0) any = true; const x = Math.max(0, today[c] - todayBy[c]); cat[c] += x; day += x; }
      }
      if (!any) quiet++;
      tot += day; bal += recNet[j] - day;
      if (j <= K) { if (bal < lo) lo = bal; if (j <= 30 && bal < lp) lp = bal; if (bal < 0 && dead < 0) dead = j; if (keep) keep[p * (K + 1) + j] = bal; }
      for (const o of floors) if (bal < o.low && j <= o.m.e - t0) o.low = bal;
      for (const o of ends[j]) {
        const m = o.m;
        if (m.type === 'budget' ? o.base + (o.c < 0 ? tot - cat[BILLS[0]] - cat[BILLS[1]] : cat[o.c]) <= m.amount + .004
          : m.type === 'quiet' ? o.st.now + quiet >= m.amount
          : m.type === 'target' ? bal + o.add >= m.amount - .004 : o.low >= m.amount - .004) o.hits++;
      }
    }
    if (keep && !f.live) keep[p * (K + 1)] = start;
    mins[p] = lo; minPay[p] = lp === Infinity ? bal : lp; broke[p] = dead;
  }
  const prices = {};
  for (const o of open) prices[o.m.id] = { known: o.st.known, done: o.st.done, now: o.st.now, p: o.st.known === null ? Math.min(99, Math.max(1, Math.round(100 * o.hits / N))) : o.st.known ? 100 : 0 };
  const q = (arr, x) => { const s = Float64Array.from(arr).sort(); return s[Math.min(s.length - 1, Math.floor(x * s.length))]; };
  const sunk = broke.reduce((a, x) => a + (x >= 0), 0);
  const out = { prices, start, N, K, keep, broke, sunk, safe: 1 - sunk / N, free: q(minPay, .1), cushion: -q(mins, .1), habit: hb };
  if (keep) { out.band = []; const col = new Float64Array(N); for (let j = 0; j <= K; j++) { for (let p = 0; p < N; p++) col[p] = keep[p * (K + 1) + j]; col.sort(); out.band.push([col[N * .1 | 0], col[N * .5 | 0], col[N * .9 | 0]]); } }
  return out;
}

/* How much spending would have to change, from tomorrow's habits on, for a market to reach `goal` cents. */
function steer(f, m, goal = 80) {
  const at = x => { const mul = new Float64Array(C).fill(1); if (m.scope && m.scope !== 'every') mul[ci(m.scope)] = x; else mul.fill(x); return simulate(f, [m], { paths: m.e - f.asOf > 60 ? 1000 : 2000, horizon: 1, mul }).prices[m.id].p; };
  if (m.type === 'quiet') return null;
  if (m.e - f.asOf > 60) goal += 2;                 // fewer paths, so leave a margin
  if (at(0) < goal) return { possible: false, best: at(0) };
  if (at(3) >= goal) return { possible: true, mul: 3 };
  let lo = 0, hi = 3;
  for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2; if (at(mid) >= goal) lo = mid; else hi = mid; }
  return { possible: true, mul: lo };
}
root.Odds = { CATS, ci, dn, iso, dow, ymd, period, monthStart, monthEnd, weekStart, occurrences, unpack, facts, spent, status, habit, simulate, steer };
})(typeof window === 'undefined' ? module.exports : window);

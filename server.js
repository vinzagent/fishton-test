// FishTON backend v2 — leaderboard + referral + full persistence + server-authoritative casting
// Run: BOT_TOKEN=123:ABC BOT_USERNAME=YourBot node server.js  (PORT default 3000)
const http = require('http'), crypto = require('crypto'), fs = require('fs'), path = require('path'), zlib = require('zlib');

const BOT_TOKEN = process.env.BOT_TOKEN || '';
const BOT_USERNAME = (process.env.BOT_USERNAME || 'YourBot').replace(/^@+/, '');
const PORT = process.env.PORT || 3000;
const REF_BONUS = 10000;
const JOIN_BONUS = 5000;
const MILESTONES = [5, 10, 25, 50, 100];
const CAST_COOLDOWN_MS = 2500;   // bite wait is >=2s client-side
const DB_FILE = path.join(__dirname, 'db.json');
const PUBLIC_DIR = __dirname;

// ---- game constants (ported 1:1 from client) ----
const FISH = [['Lake Trout','Common',60],['Golden Koi','Rare',2000],['Rainbow Trout','Uncommon',250],['Catfish','Common',90],['Sturgeon','Epic',10000]];
const FISH_W = [40, 12, 22, 22, 4];
const LUCK_UP = {0:2, 3:2, 2:1, 1:4, 4:4};
const RODSTATS = [[2.5,1,30,3.0,13],[3.5,2,28,2.8,14],[4.5,3,26,2.6,15],[5.5,4,24,2.4,16],[6.5,5,22,2.2,17],[7.5,6,20,2.0,18],[8.5,7,18,1.8,19],[9.5,8,15,1.6,20],[10,10,12,1.4,21],[10.5,12,10,1.2,22]];
const BAITS = [{luck:1,zonk:0},{luck:3,zonk:3},{luck:5,zonk:8}];
const BAIT_CASTS = [10, 10, 5];
const xpNeedFor = lv => lv * lv * 100;
const energyMax = lv => 50 + Math.floor(lv / 10) * 5;

let db = { users: {} };
try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch (e) {}
function save() { fs.writeFileSync(DB_FILE, JSON.stringify(db)); }

// ---- Telegram initData validation ----
function validateInitData(initData) {
  if (!BOT_TOKEN) {
    const data = parseInitData(initData);
    if (!data.user) {
      const devId = (initData.match(/dev_user=([^&]+)/) || [])[1] || 'dev_anon';
      data.user = { id: devId, first_name: 'Dev ' + devId.replace('dev_', ''), username: devId };
    }
    return { ok: true, dev: true, data };
  }
  const secret = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const pairs = initData.split('&').filter(p => !p.startsWith('hash='))
    .sort().map(p => p.replace(/\+/g, ' ').replace(/%([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));
  const checkStr = pairs.join('\n');
  const hash = (initData.match(/hash=([0-9a-f]{64})/) || [])[1];
  const calc = crypto.createHmac('sha256', secret).update(checkStr).digest('hex');
  if (!hash || calc !== hash) return { ok: false };
  return { ok: true, data: parseInitData(initData) };
}
function parseInitData(initData) {
  const params = new URLSearchParams(initData);
  let user = null;
  try { user = JSON.parse(params.get('user') || 'null'); } catch (e) {}
  return { user, start_param: params.get('start_param') || '' };
}

function defaultState() {
  return {
    fish: 0, xp: 0, lv: 1,
    energy: 50, nextEnergyAt: 0, energyAdsLeft: 10,
    rodLv: Array(10).fill(1), boatLv: Array(8).fill(1),
    rodOwn: [1,0,0,0,0,0,0,0,0,0], boatOwn: [1,0,0,0,0,0,0,0],
    activeBait: -1, baitLeft: 0, baitStock: [12, 3, 1],
    bookCaught: {}, pityCount: 0, casts: 0, pending: null, ts: 0,
    fph: 0, lastFph: 0, resetV2: 0, og: 0,
  };
}
function sanitizeState(st) {
  const d = defaultState();
  const num = (v, lo, hi, def) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, Math.round(+v))) : def);
  st.fish = num(st.fish, 0, 9999999999, 0);
  st.xp = num(st.xp, 0, 1e9, 0);
  st.lv = num(st.lv, 1, 100, 1);
  st.energy = num(st.energy, 0, energyMax(st.lv), 50);
  st.energyAdsLeft = num(st.energyAdsLeft, 0, 10, 10);
  st.fph = num(st.fph, 0, 200000, 0);
  st.lastFph = num(st.lastFph, 0, 2e13, 0);
  st.resetV2 = st.resetV2 ? 1 : 0; st.og = st.og ? 1 : 0;
  ['rodLv','boatLv','rodOwn','boatOwn','baitStock'].forEach(k => {
    if (!Array.isArray(st[k])) st[k] = d[k];
    st[k] = st[k].slice(0, d[k].length).map(v => num(v, 0, k === 'baitStock' ? 999 : 10, d[k][st[k].indexOf(v)] ?? 1));
  });
  st.activeBait = num(st.activeBait, -1, 2, -1);
  st.baitLeft = num(st.baitLeft, 0, 99, 0);
  st.pityCount = num(st.pityCount, 0, 50, 0);
  st.catches = num(st.catches, 0, 1e7, 0);
  st.bestFish = num(st.bestFish, 0, 1e8, 0);
  st.casts = num(st.casts, 0, 1e7, 0);
  st.onboarded = num(st.onboarded, 0, 1, 0);
  st.name = String(st.name == null ? '' : st.name).trim().slice(0, 10);
  // anti-cheat bound: 1 cast can yield at most 100,000,000 FISH (Megalodon sell price)
  const fishCap = st.casts * 1e8 + 5e7;
  if (st.fish > fishCap) st.fish = Math.round(fishCap);
  st.nextEnergyAt = num(st.nextEnergyAt, 0, Date.now() + 864e5, 0);
  if (st.bookCaught && typeof st.bookCaught === 'object') {
    const keys = Object.keys(st.bookCaught).filter(k => /^\d{1,3}$/.test(k) && +k >= 1 && +k <= 100).slice(0, 100);
    st.bookCaught = {}; keys.forEach(k => st.bookCaught[k] = 1);
  } else st.bookCaught = {};
  st.pending = null;
  st.ts = Date.now();
  return st;
}
function userSummary(u) {
  return { id: u.id, name: u.name, username: u.username, fish: u.state ? u.state.fish : u.fish || 0, level: u.state ? u.state.lv : u.level || 1, invited: u.invited.length };
}

function regenEnergy(st) {
  const mx = energyMax(st.lv);
  if (st.energy >= mx) { st.nextEnergyAt = Date.now() + 30000; return; }
  if (st.nextEnergyAt && Date.now() >= st.nextEnergyAt) {
    st.energy = Math.min(mx, st.energy + 1);
    st.nextEnergyAt = Date.now() + 30000;
  }
}

const server = http.createServer((req, res) => {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', ...cors }); res.end(JSON.stringify(obj)); };

  if (req.method === 'GET' && !req.url.startsWith('/api/')) {
    let f = req.url.split('?')[0];
    if (f === '/') f = '/index.html';
    f = path.join(PUBLIC_DIR, path.normalize(f).replace(/^(\.\.[/\\])+/, ''));
    if (!f.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(f) && fs.statSync(f).isFile()) {
      const ext = path.extname(f);
      const type = { '.html': 'text/html', '.webp': 'image/webp', '.js': 'text/javascript' }[ext] || 'application/octet-stream';
      const cache = ext === '.html' ? 'no-cache' : 'public, max-age=86400';
      if (ext === '.html' || ext === '.js') {
        const raw = fs.readFileSync(f);
        zlib.gzip(raw, (err, buf) => {
          if (err) { res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache }); return res.end(raw); }
          res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache, 'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding' });
          res.end(buf);
        });
        return;
      }
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache });
      return fs.createReadStream(f).pipe(res);
    }
    res.writeHead(404); return res.end('Not found');
  }

  let body = '';
  req.on('data', c => { body += c; if (body.length > 1e6) req.destroy(); });
  req.on('end', async () => {
    let b = {}; try { b = JSON.parse(body || '{}'); } catch (e) {}

    if (req.url === '/api/auth' && req.method === 'POST') {
      const v = validateInitData(b.initData || '');
      if (!v.ok) return send(401, { error: 'bad initData signature' });
      const u = v.data && v.data.user;
      if (!u) return send(400, { error: 'no user in initData' });
      const id = String(u.id);
      let me = db.users[id];
      const isNew = !me;
      if (!me) {
        me = db.users[id] = { id, name: [u.first_name, u.last_name].filter(Boolean).join(' ') || 'Angler', username: u.username || '', invited: [], refBy: null, created: Date.now(), state: defaultState() };
      }
      me.name = [u.first_name, u.last_name].filter(Boolean).join(' ') || me.name;
      me.username = u.username || me.username;
      if (!me.state) me.state = defaultState();
      // one-time economy v2 reset: everyone to 50,000 FISH, existing players get OG title
      if (!me.state.resetV2) {
        if (!me.state.og) me.state.og = 1;
        me.state.fish = Math.min(me.state.fish || 0, 50000);
        me.state.resetV2 = 1;
        save();
      }

      let joinBonus = 0;
      const startRef = b.ref || v.data.start_param || '';
      if (isNew && startRef && db.users[startRef] && startRef !== id && !me.refBy) {
        me.refBy = startRef;
        me.state.fish += JOIN_BONUS; joinBonus = JOIN_BONUS;
        db.users[startRef].invited.push(id);
        db.users[startRef].state.fish += REF_BONUS;
        const n = db.users[startRef].invited.length;
        const MS_REWARDS = { 5: 100000, 10: 300000, 25: 1000000, 50: 3000000, 100: 25000000 };
        if (MS_REWARDS[n]) db.users[startRef].state.fish += MS_REWARDS[n];
        save();
      }
      regenEnergy(me.state);
      save();
      return send(200, { user: userSummary(me), state: me.state, joinBonus, refCode: id, botUsername: BOT_USERNAME, isNew });
    }

    if (req.url === '/api/state/save' && req.method === 'POST') {
      const v = validateInitData(b.initData || '');
      if (!v.ok) return send(401, { error: 'bad initData signature' });
      const u = v.data && v.data.user; if (!u) return send(400, {});
      const me = db.users[String(u.id)]; if (!me) return send(404, { error: 'auth first' });
      if (b.state && typeof b.state === 'object' && Object.keys(b.state).length <= 60) {
        const keepPending = me.state.pending;
        me.state = sanitizeState({ ...me.state, ...b.state });
        me.state.pending = keepPending; // never wipe an in-flight cast
      }
      regenEnergy(me.state);
      save();
      return send(200, { ok: true, state: me.state });
    }

    if (req.url === '/api/cast' && req.method === 'POST') {
      const v = validateInitData(b.initData || '');
      if (!v.ok) return send(401, { error: 'bad initData signature' });
      const u = v.data && v.data.user; if (!u) return send(400, {});
      const me = db.users[String(u.id)]; if (!me) return send(404, { error: 'auth first' });
      const st = me.state;
      const now = Date.now();
      if (st.pending && now - st.pending.at < 120000 && now - st.pending.at < CAST_COOLDOWN_MS) return send(429, { error: 'too fast' });
      if (!st.pending && now - (st.lastCastAt || 0) < CAST_COOLDOWN_MS) return send(429, { error: 'cooldown' });
      regenEnergy(st);
      const eqRod = Math.min(9, Math.max(0, Math.round(+b.eqRod || 0)));
      const eqBoat = Math.min(7, Math.max(0, Math.round(+b.eqBoat || 0)));
      const activeBait = Math.min(2, Math.max(-1, Math.round(+b.activeBait !== undefined ? +b.activeBait : st.activeBait)));
      if (!st.rodOwn[eqRod]) return send(400, { error: 'rod not owned' });
      if (!st.boatOwn[eqBoat]) return send(400, { error: 'boat not owned' });
      if (activeBait >= 0 && st.baitStock[activeBait] <= 0) return send(400, { error: 'no bait' });
      if (st.energy <= 0) return send(400, { error: 'no energy' });

      st.energy--;
      if (activeBait >= 0) { st.baitStock[activeBait]--; st.baitLeft = Math.min(st.baitLeft + 1, BAIT_CASTS[activeBait]); }
      st.lastCastAt = now; st.casts++;
      const pityArmed = st.pityCount >= 50;

      // server-side roll (ported from client pickFish + hidden zonk)
      let zonk = false, fishIdx = -1, luckUp = false;
      const _zonkChance = Math.max(8, RODSTATS[eqRod][2] - (st.rodLv[eqRod] - 1) * 0.5 - (activeBait >= 0 ? BAITS[activeBait].zonk : 0));
      if (!pityArmed && Math.random() * 100 < _zonkChance) zonk = true;
      else {
        if (pityArmed) { fishIdx = Math.random() < 0.75 ? 1 : 4; }
        else {
          const tot = FISH_W.reduce((a, c) => a + c, 0);
          let r = Math.random() * tot, idx = 0;
          for (let i = 0; i < FISH.length; i++) { r -= FISH_W[i]; if (r <= 0) { idx = i; break; } }
          const luck = Math.min(15, RODSTATS[eqRod][1] + (st.rodLv[eqRod] - 1) * 0.33) + Math.min(2, (st.boatLv[eqBoat] - 1) * 0.2) + (activeBait >= 0 ? BAITS[activeBait].luck : 0);
          if (Math.random() * 100 < luck) { const up = LUCK_UP[idx]; if (up !== idx) { idx = up; luckUp = true; } }
          fishIdx = idx;
        }
      }
      st.pending = { at: now, zonk, fishIdx, luckUp, pityArmed, eqRod, eqBoat, activeBait };
      save();
      return send(200, { ok: true, pityArmed, energy: st.energy, baitStock: st.baitStock, baitLeft: st.baitLeft, activeBait, casts: st.casts,
        roll: { zonk, luckUp, pityArmed, fish: fishIdx >= 0 ? { name: FISH[fishIdx][0], tier: FISH[fishIdx][1], value: FISH[fishIdx][2] } : null } });
    }

    if (req.url === '/api/cast/result' && req.method === 'POST') {
      const v = validateInitData(b.initData || '');
      if (!v.ok) return send(401, { error: 'bad initData signature' });
      const u = v.data && v.data.user; if (!u) return send(400, {});
      const me = db.users[String(u.id)]; if (!me) return send(404, {});
      const st = me.state;
      const win = !!b.win;
      const p = st.pending;
      st.pending = null;
      let out = { ok: true, fishValue: 0, xp: 0, lvUp: false, lv: st.lv, fish: null, zonk: false, luckUp: false, pityCount: st.pityCount, fishBalance: st.fish, bookCaught: st.bookCaught };
      if (win && p) {
        if (p.zonk) {
          st.fish += 5; st.pityCount = Math.min(50, st.pityCount + 1);
          out.zonk = true;
        } else if (p.fishIdx >= 0) {
          const f = FISH[p.fishIdx];
          const xp = Math.round(f[2] / 5);
          st.fish += f[2]; st.xp += xp;
          while (st.xp >= xpNeedFor(st.lv) && st.lv < 100) { st.xp -= xpNeedFor(st.lv); st.lv++; out.lvUp = true; }
          st.bookCaught = st.bookCaught || {};
          out.fish = { idx: p.fishIdx, name: f[0], tier: f[1], value: f[2] };
          out.xp = xp; out.fishValue = f[2]; out.luckUp = p.luckUp;
          out.fishId = p.fishIdx + 1; // book numbering = lake fish idx+1 range 1..5 area
          st.catches = (st.catches || 0) + 1;
          st.bestFish = Math.max(st.bestFish || 0, f[2]);
          st.pityCount = (f[1] === 'Rare' || f[1] === 'Epic') ? 0 : Math.min(50, st.pityCount + 1);
        }
      } else if (!win) {
        st.pityCount = Math.min(50, st.pityCount + 1);
      }
      out.pityCount = st.pityCount; out.fishBalance = st.fish; out.lv = st.lv; out.xp = st.xp;
      out.catches = st.catches; out.bestFish = st.bestFish; out.casts = st.casts;
      out.bookCaught = st.bookCaught; out.energy = st.energy;
      save();
      return send(200, out);
    }

    if (req.url === '/api/fph/claim' && req.method === 'POST') {
      const v = validateInitData(b.initData || '');
      if (!v.ok) return send(401, { error: 'bad initData signature' });
      const u = v.data && v.data.user; if (!u) return send(400, {});
      const me = db.users[String(u.id)]; if (!me) return send(404, {});
      const st = me.state;
      const now = Date.now();
      const last = st.lastFph || now;
      const elapsed = Math.min(now - last, 3 * 3600 * 1000);
      const amount = Math.floor((st.fph || 0) * elapsed / 3600000);
      if (amount > 0) st.fish += amount;
      st.lastFph = now;
      save();
      return send(200, { ok: true, amount, fish: st.fish });
    }
    if (req.url === '/api/sync' && req.method === 'POST') {
      const v = validateInitData(b.initData || '');
      if (!v.ok) return send(401, { error: 'bad initData signature' });
      const u = v.data && v.data.user; if (!u) return send(400, {});
      const me = db.users[String(u.id)]; if (!me) return send(404, { error: 'auth first' });
      regenEnergy(me.state);
      save();
      return send(200, { user: userSummary(me) });
    }

    if (req.url === '/api/leaderboard' && req.method === 'GET') {
      const top = Object.values(db.users).sort((a, b2) => (b2.state ? b2.state.fish : b2.fish) - (a.state ? a.state.fish : a.fish)).slice(0, 50);
      return send(200, { board: top.map(userSummary) });
    }

    if (req.url === '/api/stars/invoice' && req.method === 'POST') {
      const v = validateInitData(b.initData || '');
      if (!v.ok) return send(401, { error: 'bad initData signature' });
      const u = v.data && v.data.user; if (!u) return send(400, {});
      const me = db.users[String(u.id)]; if (!me) return send(404, {});
      const rodIdx = Math.round(+b.rodIdx);
      const STARS_PRICES = [0, 0, 0, 0, 0, 0, 0, 300, 800, 2500];
      const BOAT_STARS = [0, 0, 0, 0, 0, 0, 700, 1500];
      const BOAT_NAMES = ["Bamboo Raft","Explorer Rowboat","Fishing Boat","Sail Boat","Crimson Speedboat","Pirate Galleon","Obsidian Ship","Phoenix Yacht"];
      const kind = b.kind === 'boat' ? 'boat' : 'rod';
      const ROD_NAMES = ["Bamboo Rod","Wooden Rod","Fiberglass Rod","Carbon Rod","Pro Carbon Rod","Titanium Rod","Golden Rod","Diamond Rod","TON Rod","Legendary Rod"];
      if (kind === 'boat' ? !(rodIdx >= 6 && rodIdx <= 7) : !(rodIdx >= 7 && rodIdx <= 9)) return send(400, { error: 'not purchasable' });
      if (!BOT_TOKEN) return send(503, { error: 'stars_unavailable', note: 'Set BOT_TOKEN on the server to enable Stars payments' });
      if ((kind === 'boat' ? me.state.boatOwn : me.state.rodOwn)[rodIdx]) return send(200, { ok: true, alreadyOwned: true });
      const amount = kind === 'boat' ? BOAT_STARS[rodIdx] : STARS_PRICES[rodIdx];
      const label = kind === 'boat' ? BOAT_NAMES[rodIdx] : ROD_NAMES[rodIdx];
      const payload = `${kind}:${rodIdx}:${me.id}`;
      me.state.starsOrder = payload;
      save();
      try {
        const r = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/createInvoiceLink`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: label, description: `FishTON premium ${kind} — ${label}`,
            payload, currency: 'XTR', prices: [{ label: label, amount }],
          }),
        });
        const j = await r.json();
        if (!j.ok || !j.result) return send(502, { error: 'invoice_failed', detail: j.description });
        return send(200, { ok: true, url: j.result, amount });
      } catch (e) { return send(502, { error: 'telegram_unreachable' }); }
    }

    if (req.url === '/api/tg/webhook' && req.method === 'POST') {
      const secret = process.env.WEBHOOK_SECRET || crypto.createHash('sha256').update(BOT_TOKEN).digest('hex');
      if ((req.headers['x-telegram-bot-api-secret-token'] || '') !== secret) { res.writeHead(403); return res.end(); }
      try {
        const upd = b;
        const pay = upd.message && upd.message.successful_payment;
        if (pay && typeof pay.invoice_payload === 'string') {
          const m = pay.invoice_payload.match(/^(rod|boat):(\d):(\d+)$/);
          if (m && db.users[m[3]]) {
            const key = m[1] === 'boat' ? 'boatOwn' : 'rodOwn';
            if (db.users[m[3]].state[key] && db.users[m[3]].state[key][+m[2]] !== undefined) db.users[m[3]].state[key][+m[2]] = 1;
            db.users[m[3]].state.starsOrder = null;
            save();
          }
        }
      } catch (e) {}
      res.writeHead(200); return res.end('OK');
    }

    send(404, { error: 'not found' });
  });
});
server.listen(PORT, () => {
  console.log(`FishTON backend v2 on :${PORT} (bot=@${BOT_USERNAME}${BOT_TOKEN ? '' : ', DEV MODE: initData NOT validated — set BOT_TOKEN in prod!'})`);
  if (BOT_TOKEN && process.env.APP_URL) {
    const secret = process.env.WEBHOOK_SECRET || crypto.createHash('sha256').update(BOT_TOKEN).digest('hex');
    fetch(`https://api.telegram.org/bot${BOT_TOKEN}/setWebhook`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: process.env.APP_URL.replace(/\/$/, '') + '/api/tg/webhook', secret_token: secret, allowed_updates: ['message'] }),
    }).then(r => r.json()).then(j => console.log('setWebhook:', j.ok ? 'OK' : j.description)).catch(e => console.warn('setWebhook failed:', e.message));
  }
});

// FishTON backend — leaderboard + referral (no deps, Node 18+)
// Run: BOT_TOKEN=123:ABC BOT_USERNAME=YourBot node server.js  (PORT default 3000)
const http = require('http'), crypto = require('crypto'), fs = require('fs'), path = require('path');

const BOT_TOKEN = process.env.BOT_TOKEN || '';
const BOT_USERNAME = process.env.BOT_USERNAME || 'YourBot';
const PORT = process.env.PORT || 3000;
const REF_BONUS = 5000;            // FISH for referrer per friend
const JOIN_BONUS = 1000;           // FISH for new referred user
const MILESTONES = [5, 10, 25, 50, 100];
const DB_FILE = path.join(__dirname, 'db.json');
const PUBLIC_DIR = __dirname;

let db = { users: {} };
try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch (e) {}
function save() { fs.writeFileSync(DB_FILE, JSON.stringify(db)); }

// --- Telegram initData validation (spec: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app) ---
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

function userSummary(u) {
  return { id: u.id, name: u.name, username: u.username, fish: u.fish, level: u.level, invited: u.invited.length };
}

const server = http.createServer(async (req, res) => {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', ...cors }); res.end(JSON.stringify(obj)); };

  // static files (serve the mini app from same origin in prod)
  if (req.method === 'GET' && !req.url.startsWith('/api/')) {
    let f = req.url === '/' ? '/index.html' : req.url.split('?')[0];
    f = path.join(PUBLIC_DIR, path.normalize(f).replace(/^(\.\.[/\\])+/, ''));
    if (!f.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(f) && fs.statSync(f).isFile()) {
      const ext = path.extname(f);
      res.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.webp': 'image/webp', '.js': 'text/javascript' }[ext] || 'application/octet-stream' });
      return fs.createReadStream(f).pipe(res);
    }
    res.writeHead(404); return res.end('Not found');
  }

  let body = '';
  req.on('data', c => { body += c; if (body.length > 1e6) req.destroy(); });
  req.on('end', () => {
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
        me = db.users[id] = {
          id, name: [u.first_name, u.last_name].filter(Boolean).join(' ') || 'Angler',
          username: u.username || '', fish: 0, level: 1, invited: [], refBy: null,
          created: Date.now(),
        };
      }
      me.name = [u.first_name, u.last_name].filter(Boolean).join(' ') || me.name;
      me.username = u.username || me.username;

      let joinBonus = 0;
      const startRef = b.ref || v.data.start_param || '';
      if (isNew && startRef && db.users[startRef] && startRef !== id && !me.refBy) {
        me.refBy = startRef;
        me.fish += JOIN_BONUS; joinBonus = JOIN_BONUS;
        db.users[startRef].invited.push(id);
        db.users[startRef].fish += REF_BONUS;
        const n = db.users[startRef].invited.length;
        if (MILESTONES.includes(n)) db.users[startRef].fish += n * 1000; // milestone bonus
        save();
      }
      save();
      return send(200, { user: userSummary(me), joinBonus, refCode: id, botUsername: BOT_USERNAME, isNew });
    }

    if (req.url === '/api/sync' && req.method === 'POST') {
      const v = validateInitData(b.initData || '');
      if (!v.ok) return send(401, { error: 'bad initData signature' });
      const u = v.data && v.data.user; if (!u) return send(400, {});
      const me = db.users[String(u.id)]; if (!me) return send(404, { error: 'auth first' });
      if (Number.isFinite(+b.fish)) me.fish = Math.max(me.fish, Math.round(+b.fish));
      if (Number.isFinite(+b.level)) me.level = Math.max(me.level, Math.round(+b.level));
      save();
      return send(200, { user: userSummary(me) });
    }

    if (req.url === '/api/leaderboard' && req.method === 'GET') {
      const top = Object.values(db.users).sort((a, b2) => b2.fish - a.fish || b2.level - a.level).slice(0, 50);
      return send(200, { board: top.map(userSummary) });
    }

    send(404, { error: 'not found' });
  });
});
server.listen(PORT, () => console.log(`FishTON backend on :${PORT} (bot=@${BOT_USERNAME}${BOT_TOKEN ? '' : ', DEV MODE: initData NOT validated — set BOT_TOKEN in prod!'})`));

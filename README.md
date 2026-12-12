# FishTON — Leaderboard + Referral

Backend kecil (Node, zero-dependency) + patch frontend untuk Telegram Mini App.

## Fitur
- **Leaderboard** (top 50 by FISH): screen 🏔 baru di menu Earn. Balance lo di-sync ke server tiap 10 detik.
- **Referral**: link `https://t.me/<BOT>?startapp=<userId>`. Teman yang join lewat link:
  - +1,000 FISH buat dia (join bonus)
  - +5,000 FISH buat lo, + milestone bonus n*1,000 di 5/10/25/50/100 invites
- **Keamanan**: `initData` dari Telegram divalidasi pakai HMAC signature (standar Telegram). Tanpa token valid, request ditolak.

## Menjalankan lokal
```
node server.js                # dev mode (initData TIDAK divalidasi — hanya untuk testing!)
```
Prod wajib:
```
BOT_TOKEN=<token dari @BotFather> BOT_USERNAME=<username bot tanpa @> node server.js
```
Buka http://localhost:3000 — di browser biasa (di luar Telegram) otomatis masuk mode dev user acak.

## Deploy (pilih satu)
Semua butuh HTTPS publik (wajib untuk Mini App):
1. **Railway / Render / Fly.io**: push repo ini, start command `node server.js`, set env `BOT_TOKEN` & `BOT_USERNAME`.
2. **VPS**: `node server.js` + reverse proxy Caddy/Nginx untuk HTTPS.

Setelah dapat URL (mis. `https://xxx.up.railway.app`):
1. Buka @BotFather → /newapp atau Bot Settings → Menu Button → set URL-nya.
2. Selesai — leaderboard & referral langsung aktif di Telegram.

## File
- `server.js` — backend (auth + referral + leaderboard + static hosting)
- `index.html` — game + bootstrap (tag `<script>` terakhir, cari `FishTON Online`)
- `db.json` — dibuat otomatis saat runtime (data pemain)

## Catatan
- Leaderboard pakai `max(clientFish, serverFish)` anti-regres; cheat client masih mungkin (logic game masih di frontend) — kalau mau anti-cheat beneran, logic cast/ikan harus pindah ke server.
- Milestone claim di screen Invite masih client-side; bonus server sudah otomatis saat invite masuk.

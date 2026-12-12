# FishTON — Leaderboard + Referral + Persistence + Server-authoritative Casting

Backend kecil (Node, zero-dependency) + patch frontend untuk Telegram Mini App.

## Fitur v2
- **Leaderboard** (top 50 by FISH): screen 🏆 di menu Earn, sync tiap 10 detik.
- **Referral**: link `t.me/<BOT>?startapp=<userId>` · join bonus 1,000 FISH · referrer 5,000/teman + milestone 5/10/25/50/100.
- **Persistence penuh**: fish balance, XP/level, energy + regen timer, rods/boats (level & ownership), bait stock, fish book, pity counter — semua tersimpan di server, restore otomatis saat buka app.
- **Server-authoritative casting**: roll ikan (odds, luck, pity, hidden zonk) dijalankan di server, bukan client. Energy, bait stock, & ownership divalidasi server. Cooldown 2.5s/cast.
- **Anti-cheat**: `initData` divalidasi HMAC (standar Telegram) · balance di-cap maksimal `casts × 100,000,000` FISH (harga sell Megalodon) · input rod/boat/bait divalidasi kepemilikan.
- **Stars payment**: masih mock (butuh `BOT_TOKEN` untuk invoice API — phase 3).

## Menjalankan lokal
```
node server.js                # dev mode (initData TIDAK divalidasi — hanya untuk testing!)
```
Prod wajib:
```
BOT_TOKEN=<token dari @BotFather> BOT_USERNAME=<username bot tanpa @> node server.js
```

## Deploy (wajib HTTPS untuk Mini App)
1. **Railway / Render / Fly.io**: push repo, start `node server.js`, env `BOT_TOKEN` + `BOT_USERNAME`.
2. **VPS**: `node server.js` + reverse proxy Caddy/Nginx.

Setelah dapat URL → @BotFather → Bot Settings → Menu Button / Web App → set URL.

## API
- `POST /api/auth` {initData, ref} → user + state lengkap
- `POST /api/state/save` {initData, state} → persist progress
- `POST /api/cast` {initData, eqRod, eqBoat, activeBait} → roll server-side
- `POST /api/cast/result` {initData, win} → apply reward, sync pity/fish
- `GET /api/leaderboard` → top 50

## File
- `server.js` — backend
- `index.html` — game (patch ada di `<script>` akhir, cari `FishTON`)
- `db.json` — auto-created player data

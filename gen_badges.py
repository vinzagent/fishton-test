import html

TIERS = [
    (1,   "Newbie Fisher", "🪱", "#8c5a2b", "#d9a464", "#3d2412"),
    (10,  "Rookie Angler", "🐟", "#8c5a2b", "#e5b878", "#3d2412"),
    (20,  "Casual Fisher", "🎣", "#9aa5b1", "#e8eef4", "#2b333c"),
    (30,  "Boat Fisher",   "🛶", "#9aa5b1", "#e8eef4", "#2b333c"),
    (40,  "Skilled Fisher","🐠", "#b8860b", "#ffe08a", "#3d2c00"),
    (50,  "Pro Angler",    "🎯", "#c9a10d", "#ffdf6b", "#3a2a00"),
    (60,  "Shark Slayer",  "🦈", "#c9a10d", "#ffef9e", "#3a2a00"),
    (70,  "Ocean Master",  "🌊", "#1565c0", "#7ec8ff", "#06234a"),
    (85,  "Legend Angler", "👑", "#c2185b", "#ff7fa8", "#4a0518"),
    (100, "FishTON Legend","🐋", "#0aa6b8", "#8ff3ff", "#03333a"),
]

def badge_svg(lv, name, emblem, dark, light, ink):
    # hexagonal badge with metal gradient, emblem, ribbon
    gid = "g%d" % lv
    svg = f'''<svg viewBox="0 0 120 132" width="120" height="132" xmlns="http://www.w3.org/2000/svg">
<defs>
 <linearGradient id="{gid}a" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="{light}"/><stop offset="0.5" stop-color="{dark}"/><stop offset="1" stop-color="{dark}"/>
 </linearGradient>
 <linearGradient id="{gid}b" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="#ffffff" stop-opacity="0.55"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
 </linearGradient>
</defs>
<polygon points="60,6 106,32 106,84 60,110 14,84 14,32" fill="url(#{gid}a)" stroke="{light}" stroke-width="3"/>
<polygon points="60,16 97,37 97,79 60,100 23,79 23,37" fill="#0d1f30" opacity="0.85"/>
<polygon points="60,6 106,32 106,50 60,24 14,32 14,50" fill="url(#{gid}b)" opacity="0.7"/>
<text x="60" y="72" font-size="40" text-anchor="middle" dominant-baseline="middle">{emblem}</text>
<rect x="8" y="104" width="104" height="20" rx="10" fill="{dark}" stroke="{light}" stroke-width="1.5"/>
<text x="60" y="118" font-size="10.5" font-weight="900" text-anchor="middle" fill="#ffffff" font-family="Arial,Helvetica,sans-serif">{html.escape(name.upper())}</text>
<text x="60" y="30" font-size="11" font-weight="900" text-anchor="middle" fill="{light}" font-family="Arial,Helvetica,sans-serif">Lv {lv}</text>
</svg>'''
    return svg

svgs = [badge_svg(*t) for t in TIERS]
cells = "".join('<div class="c">%s</div>' % s for s in svgs)
page = """<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<style>body{background:#0a1622;margin:0;padding:24px;display:flex;flex-wrap:wrap;gap:18px;justify-content:center}
.c{filter:drop-shadow(0 8px 18px rgba(0,0,0,.5))}</style>
<title>tier-badges</title>""" + cells
open("badges-preview.html","w").write(page)
open("badges.js","w").write("var FT_TIER_BADGES={" + ",".join('%d:%s' % (t[0], "'" + svgs[i].replace("\n","").replace("'","\\'") + "'") for i,t in enumerate(TIERS)) + "};\nvar FT_TIER_LIST=[" + ",".join(str(t[0]) for t in TIERS) + "];\nfunction ftBadgeFor(lv){var best=FT_TIER_LIST[0];FT_TIER_LIST.forEach(function(l){if(lv>=l)best=l;});return FT_TIER_BADGES[best];}")
print("done")

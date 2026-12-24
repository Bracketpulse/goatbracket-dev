const SEED_PLAYERS = [
  { id: "messi", name: "Lionel Messi", tag: "ARG • FW", image_url: "" },
  { id: "ronaldo", name: "Cristiano Ronaldo", tag: "POR • FW", image_url: "" },
  { id: "pele", name: "Pelé", tag: "BRA • FW", image_url: "" },
  { id: "maradona", name: "Diego Maradona", tag: "ARG • AM", image_url: "" },
  { id: "zidane", name: "Zinedine Zidane", tag: "FRA • MF", image_url: "" },
  { id: "r9", name: "Ronaldo Nazário", tag: "BRA • FW", image_url: "" },
  { id: "cruyff", name: "Johan Cruyff", tag: "NED • FW", image_url: "" },
  { id: "maldini", name: "Paolo Maldini", tag: "ITA • DF", image_url: "" },
  { id: "beckenbauer", name: "Franz Beckenbauer", tag: "GER • DF", image_url: "" },
  { id: "ronaldinho", name: "Ronaldinho", tag: "BRA • AM", image_url: "" },
  { id: "xavi", name: "Xavi Hernández", tag: "ESP • MF", image_url: "" },
  { id: "iniesta", name: "Andrés Iniesta", tag: "ESP • MF", image_url: "" },
  { id: "modric", name: "Luka Modrić", tag: "CRO • MF", image_url: "" },
  { id: "mbappe", name: "Kylian Mbappé", tag: "FRA • FW", image_url: "" },
  { id: "haaland", name: "Erling Haaland", tag: "NOR • FW", image_url: "" },
  { id: "neymar", name: "Neymar Jr.", tag: "BRA • FW", image_url: "" },
  { id: "buffon", name: "Gianluigi Buffon", tag: "ITA • GK", image_url: "" },
  { id: "yashin", name: "Lev Yashin", tag: "URS • GK", image_url: "" },
  { id: "henry", name: "Thierry Henry", tag: "FRA • FW", image_url: "" },
  { id: "kaka", name: "Kaká", tag: "BRA • AM", image_url: "" },
  { id: "ramos", name: "Sergio Ramos", tag: "ESP • DF", image_url: "" },
  { id: "cafu", name: "Cafu", tag: "BRA • DF", image_url: "" },
  { id: "pirlo", name: "Andrea Pirlo", tag: "ITA • MF", image_url: "" },
  { id: "platini", name: "Michel Platini", tag: "FRA • MF", image_url: "" },
  { id: "puskas", name: "Ferenc Puskás", tag: "HUN • FW", image_url: "" },
  { id: "eusebio", name: "Eusébio", tag: "POR • FW", image_url: "" },
  { id: "bellingham", name: "Jude Bellingham", tag: "ENG • MF", image_url: "" },
  { id: "vini", name: "Vinícius Jr.", tag: "BRA • FW", image_url: "" },
  { id: "debruyne", name: "Kevin De Bruyne", tag: "BEL • MF", image_url: "" },
  { id: "neuer", name: "Manuel Neuer", tag: "GER • GK", image_url: "" },
  { id: "robben", name: "Arjen Robben", tag: "NED • FW", image_url: "" },
  { id: "gerrard", name: "Steven Gerrard", tag: "ENG • MF", image_url: "" }
];

const json = (data, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders }
  });

async function sha256Hex(input) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function getCookie(req, name) {
  const raw = req.headers.get("Cookie") || "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return "";
}

async function getVoterIdentity(req) {
  let vid = getCookie(req, "goat_vid");
  let setCookie = null;
  if (!vid) {
    vid = crypto.randomUUID();
    setCookie = "goat_vid=" + encodeURIComponent(vid) + "; Path=/; Max-Age=31536000; SameSite=Lax; Secure";
  }
  const ip = req.headers.get("CF-Connecting-IP") || req.headers.get("X-Forwarded-For") || "0.0.0.0";
  const ua = req.headers.get("User-Agent") || "";
  const hash = await sha256Hex(vid + "|" + ip + "|" + ua);
  return { hash, setCookie };
}

async function ensureSeeded(env) {
  const endsAt = Date.now() + 24 * 60 * 60 * 1000;
  await env.DB.prepare("INSERT OR IGNORE INTO rounds (id, round_number, ends_at, last_eliminated) VALUES (1, 1, ?, NULL)").bind(endsAt).run();
  const existing = await env.DB.prepare("SELECT COUNT(*) AS cnt FROM entries").first();
  if (!existing || existing.cnt === 0) {
    await env.DB.batch(SEED_PLAYERS.map((p) =>
      env.DB.prepare("INSERT OR IGNORE INTO entries (id, name, tag, image_url, status, votes_current, eliminated_round) VALUES (?, ?, ?, ?, 'alive', 0, NULL)")
        .bind(p.id, p.name, p.tag, p.image_url)
    ));
  }
}

async function advanceRound(env) {
  await ensureSeeded(env);
  const round = await env.DB.prepare("SELECT * FROM rounds WHERE id = 1").first();
  const aliveRes = await env.DB.prepare("SELECT * FROM entries WHERE status = 'alive' ORDER BY votes_current DESC, RANDOM() ASC").all();
  const alive = aliveRes.results || [];
  let eliminatedName = null;
  if (alive.length > 1) {
    const target = alive[0];
    await env.DB.prepare("UPDATE entries SET status = 'eliminated', eliminated_round = ? WHERE id = ?").bind(round.round_number, target.id).run();
    eliminatedName = target.name + " (Round " + round.round_number + ")";
  }
  await env.DB.batch([
    env.DB.prepare("UPDATE entries SET votes_current = 0 WHERE status = 'alive'"),
    env.DB.prepare("DELETE FROM vote_locks"),
    env.DB.prepare("UPDATE rounds SET round_number = ?, ends_at = ?, last_eliminated = ? WHERE id = 1")
      .bind(round.round_number + 1, Date.now() + 24 * 60 * 60 * 1000, eliminatedName)
  ]);
}
function renderHTML() {
  return [
    "<!doctype html><html lang='en'><head><meta charset='utf-8'/><meta name='viewport' content='width=device-width,initial-scale=1,maximum-scale=1'/>",
    "<title>GOAT Elimination</title><style>body{margin:0;background:#0b0f17;color:#eef3fa;font-family:system-ui,sans-serif}",
    ".wrap{max-width:760px;margin:0 auto;padding:16px}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}",
    ".card{background:#131a26;border:1px solid #222c3d;border-radius:12px;padding:12px}",
    ".btn{width:100%;margin-top:8px;border:0;border-radius:8px;padding:8px;font-weight:700;background:#ef4444;color:#fff;cursor:pointer}",
    ".locked{background:#1f2937;color:#9ca3af}</style></head><body><div class='wrap'>",
    "<h2 id='roundLbl'>Round 1</h2><div id='timerLbl'></div><div id='grid' class='grid'></div></div><script>",
    "let STATE=null;async function load(){const r=await fetch('/api/state');STATE=await r.json();render();}",
    "function render(){const {round,entries,myVote}=STATE;document.getElementById('roundLbl').textContent='Round '+round.round_number;",
    "document.getElementById('grid').innerHTML=entries.map(e=>{const dis=e.status!=='alive'||!!myVote;",
    "return '<div class=\"card\"><b>'+e.name+'</b><div>'+e.votes_current+' votes</div>'+",
    "'<button class=\"btn '+(dis?'locked':'')+'\"'+(dis?' disabled':'')+' onclick=\"vote(\\''+e.id+'\\')\">'+(e.status!=='alive'?'OUT':(myVote===e.id?'VOTED':'Vote Out'))+'</button></div>';}).join('');}",
    "async function vote(id){const r=await fetch('/api/vote',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({entry_id:id})});",
    "const d=await r.json();if(!r.ok)return alert(d.error||'Vote failed');load();}",
    "setInterval(()=>{if(!STATE)return;const rem=Math.max(0,STATE.round.ends_at-Date.now());",
    "const h=String(Math.floor(rem/3600000)).padStart(2,'0'),m=String(Math.floor((rem%3600000)/60000)).padStart(2,'0'),s=String(Math.floor((rem%60000)/1000)).padStart(2,'0');",
    "document.getElementById('timerLbl').textContent='Next: '+h+':'+m+':'+s;},1000);load();</script></body></html>"
  ].join("\n");
}

export default {
  async fetch(req, env) {
    if (!env.DB) return json({ error: "Missing DB binding" }, 500);
    await ensureSeeded(env);
    const url = new URL(req.url);
    const { hash, setCookie } = await getVoterIdentity(req);
    const cookieHeaders = setCookie ? { "Set-Cookie": setCookie } : {};
    if (req.method === "GET" && url.pathname === "/api/state") {
      const round = await env.DB.prepare("SELECT * FROM rounds WHERE id = 1").first();
      const entriesRes = await env.DB.prepare("SELECT * FROM entries ORDER BY CASE WHEN status='alive' THEN 0 ELSE 1 END, votes_current DESC, name ASC").all();
      const entries = entriesRes.results || [];
      const lock = await env.DB.prepare("SELECT voted_entry_id FROM vote_locks WHERE voter_hash = ? AND round_number = ?").bind(hash, round.round_number).first();
      return json({ round, entries, myVote: lock ? lock.voted_entry_id : null, totalVotes: entries.reduce((s, e) => s + (e.votes_current || 0), 0) }, 200, cookieHeaders);
    }
    if (req.method === "POST" && url.pathname === "/api/vote") {
      const body = await req.json().catch(() => ({}));
      const entryId = String(body.entry_id || "");
      const round = await env.DB.prepare("SELECT * FROM rounds WHERE id = 1").first();
      const entry = await env.DB.prepare("SELECT * FROM entries WHERE id = ?").bind(entryId).first();
      if (!entry || entry.status !== "alive") return json({ error: "Not eligible" }, 400, cookieHeaders);
      const existing = await env.DB.prepare("SELECT voted_entry_id FROM vote_locks WHERE voter_hash = ? AND round_number = ?").bind(hash, round.round_number).first();
      if (existing) return json({ error: "Already voted" }, 409, cookieHeaders);
      await env.DB.batch([
        env.DB.prepare("INSERT INTO vote_locks (voter_hash, round_number, voted_entry_id, voted_at) VALUES (?, ?, ?, ?)").bind(hash, round.round_number, entryId, Date.now()),
        env.DB.prepare("UPDATE entries SET votes_current = votes_current + 1 WHERE id = ?").bind(entryId)
      ]);
      return json({ ok: true, voted_entry_id: entryId }, 200, cookieHeaders);
    }
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      return new Response(renderHTML(), { headers: { "Content-Type": "text/html; charset=utf-8", ...cookieHeaders } });
    }
    return json({ error: "Not found" }, 404, cookieHeaders);
  },
  async scheduled(_event, env) { await advanceRound(env); }
};

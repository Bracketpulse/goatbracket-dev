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
  { id: "debrunye", name: "Kevin De Bruyne", tag: "BEL • MF", image_url: "" },
  { id: "neuer", name: "Manuel Neuer", tag: "GER • GK", image_url: "" },
  { id: "robben", name: "Arjen Robben", tag: "NED • FW", image_url: "" },
  { id: "gerrard", name: "Steven Gerrard", tag: "ENG • MF", image_url: "" }
];

const json = (data, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders
    }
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
    setCookie = `goat_vid=${encodeURIComponent(vid)}; Path=/; Max-Age=31536000; SameSite=Lax; Secure`;
  }
  const ip = req.headers.get("CF-Connecting-IP") || req.headers.get("X-Forwarded-For") || "0.0.0.0";
  const ua = req.headers.get("User-Agent") || "";
  const hash = await sha256Hex(`${vid}|${ip}|${ua}`);
  return { hash, setCookie };
}

async function ensureSeeded(env) {
  const now = Date.now();
  const endsAt = now + 24 * 60 * 60 * 1000;
  await env.DB.prepare(
    `INSERT OR IGNORE INTO rounds (id, round_number, ends_at, last_eliminated) VALUES (1, 1, ?, NULL)`
  ).bind(endsAt).run();

  const existing = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM entries`).first();
  if (!existing || existing.cnt === 0) {
    const stmts = SEED_PLAYERS.map((p) =>
      env.DB.prepare(
        `INSERT OR IGNORE INTO entries (id, name, tag, image_url, status, votes_current, eliminated_round)
         VALUES (?, ?, ?, ?, 'alive', 0, NULL)`
      ).bind(p.id, p.name, p.tag, p.image_url)
    );
    await env.DB.batch(stmts);
  }
}

async function advanceRound(env) {
  await ensureSeeded(env);
  const round = await env.DB.prepare(`SELECT * FROM rounds WHERE id = 1`).first();
  const aliveRes = await env.DB.prepare(
    `SELECT * FROM entries WHERE status = 'alive' ORDER BY votes_current DESC, RANDOM() ASC`
  ).all();
  const alive = aliveRes.results || [];

  let eliminatedName = null;
  if (alive.length > 1) {
    const target = alive[0];
    await env.DB.prepare(
      `UPDATE entries SET status = 'eliminated', eliminated_round = ? WHERE id = ?`
    ).bind(round.round_number, target.id).run();
    eliminatedName = `${target.name} (Round ${round.round_number})`;
  }

  const nextRound = round.round_number + 1;
  const nextEndsAt = Date.now() + 24 * 60 * 60 * 1000;

  await env.DB.batch([
    env.DB.prepare(`UPDATE entries SET votes_current = 0 WHERE status = 'alive'`),
    env.DB.prepare(`DELETE FROM vote_locks`),
    env.DB.prepare(
      `UPDATE rounds SET round_number = ?, ends_at = ?, last_eliminated = ? WHERE id = 1`
    ).bind(nextRound, nextEndsAt, eliminatedName)
  ]);
}

function renderHTML() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1" />
<meta name="theme-color" content="#0b0f17" />
<title>GOAT Daily Elimination</title>
<style>
  :root{--bg:#0b0f17;--card:#131a26;--muted:#8fa0b8;--text:#eef3fa;--accent:#22c55e;--danger:#ef4444;--line:#222c3d}
  *{box-sizing:border-box} body{margin:0;background:var(--bg);color:var(--text);font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
  .wrap{max-width:760px;margin:0 auto;padding:16px 14px 48px}
  .top{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px}
  .pill{background:var(--card);border:1px solid var(--line);padding:6px 12px;border-radius:999px;font-size:13px;color:var(--muted)}
  .banner{background:rgba(239,68,68,.12);border:1px solid rgba(239,68,68,.35);padding:10px 12px;border-radius:12px;font-size:13px;margin-bottom:12px}
  .controls{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px}
  input{flex:1;min-width:180px;background:var(--card);border:1px solid var(--line);color:var(--text);padding:10px 12px;border-radius:10px;font-size:14px}
  .tabs{display:flex;gap:6px}
  .tab{background:var(--card);border:1px solid var(--line);color:var(--muted);padding:9px 12px;border-radius:10px;font-size:13px;cursor:pointer}
  .tab.active{background:var(--text);color:var(--bg);font-weight:700;border-color:var(--text)}
  .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
  @media(min-width:600px){.grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
  .card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:8px}
  .card.elim{opacity:.52}
  .name{font-weight:700;font-size:15px}
  .tag{font-size:12px;color:var(--muted)}
  .bar{height:6px;background:#1e293b;border-radius:999px;overflow:hidden}
  .bar>i{display:block;height:100%;background:var(--danger)}
  .row{display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--muted)}
  .btn{width:100%;border:0;border-radius:10px;padding:9px;font-weight:700;cursor:pointer;font-size:13px}
  .vote{background:var(--danger);color:#fff}
  .locked{background:#1f2937;color:#9ca3af;cursor:default}
  .footer{margin-top:18px;display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between}
  .share{background:var(--accent);color:#06210f;text-decoration:none;padding:10px 14px;border-radius:10px;font-weight:700;font-size:13px}
</style>
</head>
<body>
<div class="wrap">
  <div class="top">
    <div>
      <div id="roundLbl" style="font-size:20px;font-weight:800">Round 1</div>
      <div id="timerLbl" class="pill" style="margin-top:6px">Loading timer...</div>
    </div>
    <div id="lockLbl" class="pill">1 vote / round</div>
  </div>
  <div id="elimBanner" class="banner" style="display:none"></div>
  <div class="controls">
    <input id="search" placeholder="Search legend or country..." />
    <div class="tabs">
      <button class="tab active" data-f="all">All</button>
      <button class="tab" data-f="alive">Alive</button>
      <button class="tab" data-f="eliminated">Out</button>
    </div>
  </div>
  <div id="grid" class="grid"></div>
  <div class="footer">
    <span id="totalLbl" class="pill">0 votes</span>
    <a id="shareBtn" class="share" target="_blank" rel="noopener">Share Today's Vote on X</a>
  </div>
</div>
<script>
let STATE = null, FILTER = "all", Q = "";
async function load(){
  const r = await fetch("/api/state");
  STATE = await r.json();
  render();
}
function render(){
  const { round, entries, myVote, totalVotes } = STATE;
  document.getElementById("roundLbl").textContent = "GOAT Elimination • Round " + round.round_number;
  document.getElementById("lockLbl").textContent = myVote ? "Voted: " + myVote : "1 vote left";
  document.getElementById("totalLbl").textContent = totalVotes + " votes this round";
  const b = document.getElementById("elimBanner");
  if(round.last_eliminated){ b.style.display="block"; b.textContent="Last eliminated: " + round.last_eliminated; }
  const maxV = Math.max(1, ...entries.map(e => e.votes_current));
  const list = entries.filter(e =>
    (FILTER === "all" || e.status === FILTER) &&
    (!Q || (e.name + " " + e.tag).toLowerCase().includes(Q))
  );
  const g = document.getElementById("grid");
  g.innerHTML = list.map(e => {
    const pct = Math.round((e.votes_current / maxV) * 100);
    const disabled = e.status !== "alive" || !!myVote;
    const label = e.status !== "alive" ? "ELIMINATED" : (myVote === e.id ? "VOTED" : "Vote Out");
    const elimCls = e.status !== "alive" ? " elim" : "";
    const btnCls = disabled ? "locked" : "vote";
    const disAttr = disabled ? " disabled" : "";
    return '<div class="card' + elimCls + '">' +
      '<div><div class="name">' + e.name + '</div><div class="tag">' + e.tag + '</div></div>' +
      '<div class="bar"><i style="width:' + pct + '%"></i></div>' +
      '<div class="row"><span>' + e.votes_current + ' votes</span><span>' + e.status.toUpperCase() + '</span></div>' +
      '<button class="btn ' + btnCls + '"' + disAttr + ' onclick="vote(\'' + e.id + '\')">' + label + '</button>' +
      '</div>';
  }).join("");
  const txt = encodeURIComponent("I voted to eliminate " + (myVote || "a legend") + " in Round " + round.round_number + " of GOAT Daily Elimination!");
  document.getElementById("shareBtn").href = "https://x.com/intent/tweet?text=" + txt;
}


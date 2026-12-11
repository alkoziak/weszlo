const SUPABASE_URL = "https://ikuiaqrblmhxerqvefdm.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlrdWlhcXJibG1oeGVycXZlZmRtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY5MTEyODAsImV4cCI6MjExMjQ4NzI4MH0.Hs-gegDr4920GPZlNkYF_cvjLZUVqLH7hCnx7Sx8A_M";

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const state = {
  user: null,
  profile: null,
  sessionRowId: sessionStorage.getItem("weszlo_sid") || null,
  posts: [],
  categories: [],
  teams: [],
  matches: [],
  likes: [],
  comments: [],
  profilesList: [],
  charts: {},
  currentPage: 1,
  perPage: 12,
  openComments: new Set(),
};

const PALETTE = ["#e11d48", "#3b82f6", "#10b981", "#f59e0b", "#8b5cf6", "#06b6d4", "#ec4899", "#84cc16", "#f97316", "#6366f1", "#14b8a6", "#64748b"];

function esc(str) {
  if (str == null) return "";
  const d = document.createElement("div");
  d.textContent = String(str);
  return d.innerHTML;
}

function safeUrl(u) {
  return u && (u.startsWith("http://") || u.startsWith("https://")) ? u : "";
}

function fmtDate(iso) {
  if (!iso) return "Brak daty";
  return new Date(iso).toLocaleString("pl-PL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function sentimentLabel(s) {
  if (s === "pozytywny") return "Pozytywny";
  if (s === "negatywny") return "Negatywny";
  return "Suchy fakt";
}

function closeModal(id) {
  document.getElementById(id).classList.add("hidden");
}
window.closeModal = closeModal;

// ============ AUTH & SESJE ============
async function startSessionTracking(user) {
  if (!state.sessionRowId) {
    const { data } = await sb.from("user_sessions").insert({
      user_id: user.id,
      device_info: navigator.userAgent.slice(0, 160),
    }).select("id").single();
    if (data?.id) {
      state.sessionRowId = data.id;
      sessionStorage.setItem("weszlo_sid", data.id);
    }
  }
}

setInterval(async () => {
  if (!state.user || !state.sessionRowId) return;
  const { data: sRow } = await sb.from("user_sessions").select("is_revoked").eq("id", state.sessionRowId).maybeSingle();
  const { data: pRow } = await sb.from("profiles").select("is_active").eq("id", state.user.id).maybeSingle();
  if (sRow?.is_revoked || pRow?.is_active === false) {
    alert("Twoja sesja została zamknięta lub konto zostało zablokowane przez administratora.");
    await logoutUser();
    return;
  }
  await sb.from("user_sessions").update({ last_seen_at: new Date().toISOString() }).eq("id", state.sessionRowId);
}, 25000);

async function logoutUser() {
  if (state.sessionRowId) {
    await sb.from("user_sessions").update({ is_revoked: true }).eq("id", state.sessionRowId);
  }
  sessionStorage.removeItem("weszlo_sid");
  state.sessionRowId = null;
  await sb.auth.signOut();
  location.reload();
}

async function initAuth() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    document.getElementById("login-screen").classList.remove("hidden");
    document.getElementById("app-shell").classList.add("hidden");
    return;
  }

  state.user = session.user;
  const { data: profile } = await sb.from("profiles").select("*").eq("id", state.user.id).single();
  if (!profile || !profile.is_active) {
    await sb.auth.signOut();
    document.getElementById("login-error").textContent = "Konto jest nieaktywne lub zablokowane.";
    return;
  }
  state.profile = profile;
  await startSessionTracking(state.user);

  document.getElementById("login-screen").classList.add("hidden");
  document.getElementById("app-shell").classList.remove("hidden");
  document.getElementById("current-user-label").textContent = `${profile.display_name || profile.email} (${profile.role})`;
  if (profile.role === "admin") {
    document.getElementById("admin-tab-btn").classList.remove("hidden");
  }

  await loadAllData();
}

document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = document.getElementById("login-error");
  errEl.textContent = "Logowanie...";
  const email = document.getElementById("login-email").value.trim();
  const password = document.getElementById("login-password").value;
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) {
    errEl.textContent = "Nieprawidłowy e-mail lub hasło.";
    return;
  }
  sessionStorage.removeItem("weszlo_sid");
  state.sessionRowId = null;
  await initAuth();
});

document.getElementById("logout-btn").addEventListener("click", logoutUser);

// ============ ŁADOWANIE WSZYSTKICH DANYCH BEZ LIMITU 1000 ============
async function fetchAllPosts(onProgress) {
  const cols = "post_id,url,published_at,post_type,message,external_url,external_title,media_urls,ai_analyzed,ai_analyzed_at,ai_model,sport_discipline,football_league,ekstraklasa_club,ekstraklasa_clubs,matched_match_id,sentiment,ai_reasoning,admin_override,site_likes_count";
  const all = [];
  const step = 1000;
  let from = 0;

  while (true) {
    const { data, error } = await sb
      .from("posts")
      .select(cols)
      .order("published_at", { ascending: false, nullsFirst: false })
      .order("post_id", { ascending: false })
      .range(from, from + step - 1);

    if (error) throw error;
    if (!data || data.length === 0) break;
    all.push(...data);
    if (onProgress) onProgress(all.length);
    if (data.length < step) break;
    from += step;
  }
  return all;
}

async function fetchAllRows(table, orderCol = "id", ascending = true) {
  const all = [];
  const step = 1000;
  let from = 0;
  while (true) {
    let q = sb.from(table).select("*").range(from, from + step - 1);
    if (orderCol) q = q.order(orderCol, { ascending });
    const { data, error } = await q;
    if (error) throw error;
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < step) break;
    from += step;
  }
  return all;
}

async function loadAllData() {
  const kpiEl = document.getElementById("kpi-grid");
  kpiEl.innerHTML = `<div class="kpi-box"><div class="kpi-label">Ładowanie bazy danych...</div><div class="kpi-val" id="load-progress-val">0 postów</div></div>`;

  try {
    const [posts, catRes, teamsRes, matches, likes, comments] = await Promise.all([
      fetchAllPosts((count) => {
        const el = document.getElementById("load-progress-val");
        if (el) el.textContent = `${count} postów...`;
      }),
      sb.from("categories").select("*").order("name"),
      sb.from("ekstraklasa_teams").select("*").order("position"),
      fetchAllRows("ekstraklasa_matches", "match_date", true),
      fetchAllRows("likes", "id", true),
      fetchAllRows("comments", "created_at", true),
    ]);

    if (catRes.error) throw catRes.error;
    if (teamsRes.error) throw teamsRes.error;

    state.posts = posts;
    state.categories = catRes.data || [];
    state.teams = teamsRes.data || [];
    state.matches = matches;
    state.likes = likes;
    state.comments = comments;

    populateFilterDropdowns();
    renderDashboard();
    renderPosts();
    renderEkstraklasa();
    if (state.profile.role === "admin") await loadAdminData();
  } catch (err) {
    console.error("Błąd ładowania danych:", err);
    kpiEl.innerHTML = `<div class="card error-text">Błąd podczas ładowania danych z Supabase: ${esc(err.message || String(err))}</div>`;
  }
}

// ============ NAWIGACJA ============
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.add("hidden"));
    btn.classList.add("active");
    document.getElementById(`tab-${btn.dataset.tab}`).classList.remove("hidden");
  });
});

// ============ WYKRESY + EKSPORT PNG ============
function renderDashboard() {
  const analyzed = state.posts.filter((p) => p.ai_analyzed);
  const football = analyzed.filter((p) => p.sport_discipline === "Piłka nożna");
  const ekstra = football.filter((p) => p.football_league === "Ekstraklasa");
  const negCount = analyzed.filter((p) => p.sentiment === "negatywny").length;
  const posCount = analyzed.filter((p) => p.sentiment === "pozytywny").length;

  document.getElementById("kpi-grid").innerHTML = `
    <div class="kpi-box"><div class="kpi-label">Wszystkie wpisy Weszło</div><div class="kpi-val">${state.posts.length}</div></div>
    <div class="kpi-box"><div class="kpi-label">Przeanalizowane przez AI</div><div class="kpi-val">${analyzed.length} (${state.posts.length ? Math.round((analyzed.length / state.posts.length) * 100) : 0}%)</div></div>
    <div class="kpi-box"><div class="kpi-label">Udział Piłki Nożnej</div><div class="kpi-val">${analyzed.length ? Math.round((football.length / analyzed.length) * 100) : 0}%</div></div>
    <div class="kpi-box"><div class="kpi-label">Ekstraklasa w Piłce</div><div class="kpi-val">${football.length ? Math.round((ekstra.length / football.length) * 100) : 0}%</div></div>
    <div class="kpi-box"><div class="kpi-label">Pozytywne / Negatywne</div><div class="kpi-val">${posCount} / ${negCount}</div></div>
  `;

  const clubSel = document.getElementById("sentiment-club-filter");
  const prevClub = clubSel.value;
  const clubs = [...new Set([...state.teams.map((t) => t.team_name), ...ekstra.map((p) => p.ekstraklasa_club).filter(Boolean)])].sort();
  clubSel.innerHTML = `<option value="__ALL__">Wszystkie kluby (porównanie)</option>` + clubs.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
  if ([...clubSel.options].some((o) => o.value === prevClub)) clubSel.value = prevClub;

  drawChart("disciplines");
  drawChart("leagues");
  drawChart("clubs");
  drawChart("sentiment");

  ["chart_disciplines", "chart_ekstraklasa_share", "chart_clubs", "chart_club_sentiment"].forEach((cid) => {
    renderEngageBar(`engage-${cid}`, "chart", cid);
  });
}

function getChartData(key) {
  const analyzed = state.posts.filter((p) => p.ai_analyzed);

  if (key === "disciplines") {
    const counts = {};
    analyzed.forEach((p) => { const k = p.sport_discipline || "Nieokreślona"; counts[k] = (counts[k] || 0) + 1; });
    const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    return {
      labels: entries.map(([k, v]) => `${k} (${analyzed.length ? Math.round((v / analyzed.length) * 100) : 0}%)`),
      datasets: [{ label: "Liczba postów", data: entries.map((e) => e[1]), backgroundColor: PALETTE }],
    };
  }

  if (key === "leagues") {
    const fb = analyzed.filter((p) => p.sport_discipline === "Piłka nożna");
    const counts = {};
    fb.forEach((p) => { const k = p.football_league || "Inne"; counts[k] = (counts[k] || 0) + 1; });
    const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    return {
      labels: entries.map(([k, v]) => `${k} (${fb.length ? Math.round((v / fb.length) * 100) : 0}%)`),
      datasets: [{ label: "Posty piłkarskie", data: entries.map((e) => e[1]), backgroundColor: PALETTE }],
    };
  }

  if (key === "clubs") {
    const ek = analyzed.filter((p) => p.football_league === "Ekstraklasa" && p.ekstraklasa_club);
    const counts = {};
    ek.forEach((p) => { counts[p.ekstraklasa_club] = (counts[p.ekstraklasa_club] || 0) + 1; });
    const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    return {
      labels: entries.map(([k, v]) => `${k} (${ek.length ? Math.round((v / ek.length) * 100) : 0}%)`),
      datasets: [{ label: "Wzmianki", data: entries.map((e) => e[1]), backgroundColor: PALETTE }],
    };
  }

  if (key === "sentiment") {
    const selectedClub = document.getElementById("sentiment-club-filter").value;
    const ek = analyzed.filter((p) => p.football_league === "Ekstraklasa");

    if (selectedClub !== "__ALL__") {
      const sub = ek.filter((p) => p.ekstraklasa_club === selectedClub || (p.ekstraklasa_clubs || []).includes(selectedClub));
      const pos = sub.filter((p) => p.sentiment === "pozytywny").length;
      const neu = sub.filter((p) => p.sentiment === "suchy_fakt").length;
      const neg = sub.filter((p) => p.sentiment === "negatywny").length;
      return {
        labels: ["Pozytywny", "Suchy fakt", "Negatywny"],
        datasets: [{ label: selectedClub, data: [pos, neu, neg], backgroundColor: ["#10b981", "#3b82f6", "#ef4444"] }],
      };
    }

    const byClub = {};
    ek.forEach((p) => {
      const c = p.ekstraklasa_club;
      if (!c || c.includes("Ogólne")) return;
      if (!byClub[c]) byClub[c] = { pos: 0, neu: 0, neg: 0 };
      if (p.sentiment === "pozytywny") byClub[c].pos++;
      else if (p.sentiment === "negatywny") byClub[c].neg++;
      else byClub[c].neu++;
    });
    const labels = Object.keys(byClub).sort();
    return {
      labels,
      datasets: [
        { label: "Pozytywny", data: labels.map((c) => byClub[c].pos), backgroundColor: "#10b981" },
        { label: "Suchy fakt", data: labels.map((c) => byClub[c].neu), backgroundColor: "#3b82f6" },
        { label: "Negatywny", data: labels.map((c) => byClub[c].neg), backgroundColor: "#ef4444" },
      ],
    };
  }
}

function drawChart(key) {
  const selectEl = document.querySelector(`.chart-type-select[data-chart="${key}"]`);
  const mode = selectEl ? selectEl.value : "pie";
  const chartType = mode === "hbar" ? "bar" : mode;
  const isHorizontal = mode === "hbar";

  const canvas = document.getElementById(`canvas-${key}`);
  if (state.charts[key]) state.charts[key].destroy();

  const data = getChartData(key);
  const isPie = chartType === "pie" || chartType === "doughnut";

  state.charts[key] = new Chart(canvas, {
    type: chartType,
    data,
    options: {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: isHorizontal ? "y" : "x",
      plugins: {
        legend: { display: isPie || data.datasets.length > 1, labels: { color: "#cbd5e1", font: { size: 11 } } },
      },
      scales: isPie ? {} : {
        x: { stacked: data.datasets.length > 1, ticks: { color: "#94a3b8" }, grid: { color: "#1e2430" } },
        y: { stacked: data.datasets.length > 1, ticks: { color: "#94a3b8", precision: 0 }, grid: { color: "#1e2430" } },
      },
    },
  });
}

document.querySelectorAll(".chart-type-select").forEach((sel) => {
  sel.addEventListener("change", () => drawChart(sel.dataset.chart));
});
document.getElementById("sentiment-club-filter").addEventListener("change", () => drawChart("sentiment"));

document.querySelectorAll(".download-png-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const key = btn.dataset.chart;
    let title = btn.dataset.title;
    if (key === "sentiment") {
      const club = document.getElementById("sentiment-club-filter").value;
      if (club !== "__ALL__") title = `Stosunek Weszło do: ${club}`;
    }
    const src = document.getElementById(`canvas-${key}`);
    const out = document.createElement("canvas");
    out.width = src.width;
    out.height = src.height + 70;
    const ctx = out.getContext("2d");
    ctx.fillStyle = "#141821";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.fillStyle = "#eef2f6";
    ctx.font = "bold 18px Inter, sans-serif";
    ctx.fillText(title, 20, 32);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "12px Inter, sans-serif";
    ctx.fillText(`Analizator Weszło FB • ${new Date().toLocaleDateString("pl-PL")}`, 20, 52);
    ctx.drawImage(src, 0, 70);

    const a = document.createElement("a");
    a.download = `weszlo-${key}.png`;
    a.href = out.toDataURL("image/png");
    a.click();
  });
});

// ============ BAZA POSTÓW (FILTRY, SORTOWANIE, PAGINACJA) ============
function populateFilterDropdowns() {
  const discs = [...new Set(state.posts.map((p) => p.sport_discipline).filter(Boolean))].sort();
  const leagues = [...new Set(state.posts.map((p) => p.football_league).filter(Boolean))].sort();
  const clubs = [...new Set(state.posts.map((p) => p.ekstraklasa_club).filter(Boolean))].sort();

  const fill = (id, label, arr) => {
    const el = document.getElementById(id);
    const prev = el.value;
    el.innerHTML = `<option value="all">${label}</option>` + arr.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join("");
    if ([...el.options].some((o) => o.value === prev)) el.value = prev;
  };
  fill("filter-discipline", "Wszystkie dyscypliny", discs);
  fill("filter-league", "Wszystkie ligi", leagues);
  fill("filter-club", "Wszystkie kluby", clubs);
}

function renderPosts() {
  const q = document.getElementById("search-input").value.trim().toLowerCase();
  const fd = document.getElementById("filter-discipline").value;
  const fl = document.getElementById("filter-league").value;
  const fc = document.getElementById("filter-club").value;
  const fs = document.getElementById("filter-sentiment").value;
  const sortMode = document.getElementById("sort-posts").value;

  let list = state.posts.filter((p) => {
    if (fd !== "all" && p.sport_discipline !== fd) return false;
    if (fl !== "all" && p.football_league !== fl) return false;
    if (fc !== "all" && p.ekstraklasa_club !== fc && !(p.ekstraklasa_clubs || []).includes(fc)) return false;
    if (fs !== "all" && p.sentiment !== fs) return false;
    if (q) {
      const hay = `${p.message || ""} ${p.external_title || ""} ${p.ai_reasoning || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  list.sort((a, b) => {
    if (sortMode === "date_asc") return (a.published_at || "").localeCompare(b.published_at || "");
    if (sortMode === "site_likes_desc") return (b.site_likes_count || 0) - (a.site_likes_count || 0);
    return (b.published_at || "").localeCompare(a.published_at || "");
  });

  const totalPages = Math.max(1, Math.ceil(list.length / state.perPage));
  if (state.currentPage > totalPages) state.currentPage = totalPages;
  const start = (state.currentPage - 1) * state.perPage;
  const pageItems = list.slice(start, start + state.perPage);

  document.getElementById("posts-summary").textContent = `Znaleziono ${list.length} wpisów (z ${state.posts.length} w bazie) • Strona ${state.currentPage} z ${totalPages}`;
  const isAdmin = state.profile?.role === "admin";
  const matchMap = Object.fromEntries(state.matches.map((m) => [m.match_id, m]));

  document.getElementById("posts-list").innerHTML = pageItems.length
    ? pageItems.map((p) => {
        const thumb = Array.isArray(p.media_urls) && p.media_urls.length ? safeUrl(p.media_urls[0]) : "";
        const ext = safeUrl(p.external_url);
        const fb = safeUrl(p.url);
        const matchObj = p.matched_match_id ? matchMap[p.matched_match_id] : null;
        return `
          <article class="post-card">
            <div class="post-top">
              <span class="muted">${fmtDate(p.published_at)}</span>
              ${isAdmin ? `
                <div style="display:flex;gap:6px;">
                  <button class="btn btn-sm btn-secondary" onclick="openEditTags('${esc(p.post_id)}')">🏷️ Edytuj tagi</button>
                  <button class="btn btn-sm btn-danger" onclick="deletePost('${esc(p.post_id)}')">🗑 Usuń</button>
                </div>` : ""}
            </div>
            <div class="tags-row">
              ${p.sport_discipline ? `<span class="tag">${esc(p.sport_discipline)}</span>` : `<span class="tag">Oczekuje na AI</span>`}
              ${p.football_league ? `<span class="tag">${esc(p.football_league)}</span>` : ""}
              ${p.ekstraklasa_club ? `<span class="tag">⚽ ${esc(p.ekstraklasa_club)}</span>` : ""}
              ${p.sentiment ? `<span class="tag tag-${esc(p.sentiment)}">${sentimentLabel(p.sentiment)}</span>` : ""}
              ${matchObj ? `<span class="tag">🏟️ Kol. ${matchObj.round}: ${esc(matchObj.home_team)} - ${esc(matchObj.away_team)}</span>` : ""}
              ${p.admin_override ? `<span class="tag">✍️ Edytowano ręcznie</span>` : ""}
            </div>
            ${p.message ? `<p class="post-msg">${esc(p.message)}</p>` : ""}
            ${ext ? `<a class="ext-card" href="${ext}" target="_blank" rel="noopener noreferrer"><strong>${esc(p.external_title || "Zobacz artykuł")}</strong><div class="muted">${esc(ext)}</div></a>` : ""}
            ${thumb ? `<img class="post-media" src="${thumb}" alt="Obraz posta" loading="lazy" onerror="this.style.display='none'" />` : ""}
            ${p.ai_reasoning ? `<div class="ai-reason">🤖 <strong>AI:</strong> ${esc(p.ai_reasoning)}</div>` : ""}
            ${fb ? `<div class="post-metrics"><a href="${fb}" target="_blank" rel="noopener noreferrer" style="color:#fda4af;">Zobacz na Facebooku →</a></div>` : ""}
            <div class="engage-bar" id="engage-post-${esc(p.post_id)}"></div>
          </article>
        `;
      }).join("")
    : `<div class="card muted">Brak postów spełniających wybrane filtry.</div>`;

  pageItems.forEach((p) => renderEngageBar(`engage-post-${p.post_id}`, "post", p.post_id));

  // Paginacja z przyciskami Poprzednia / Następna
  const pag = document.getElementById("pagination-bar");
  pag.innerHTML = "";
  const goTo = (page) => { state.currentPage = page; renderPosts(); window.scrollTo({ top: 0, behavior: "smooth" }); };

  if (state.currentPage > 1) {
    const prevBtn = document.createElement("button");
    prevBtn.className = "btn btn-sm btn-secondary";
    prevBtn.textContent = "« Poprzednia";
    prevBtn.onclick = () => goTo(state.currentPage - 1);
    pag.appendChild(prevBtn);
  }

  let lastShown = 0;
  for (let i = 1; i <= totalPages; i++) {
    if (totalPages > 9 && Math.abs(i - state.currentPage) > 2 && i !== 1 && i !== totalPages) continue;
    if (i - lastShown > 1) {
      const dots = document.createElement("span");
      dots.className = "muted";
      dots.style.padding = "4px 6px";
      dots.textContent = "...";
      pag.appendChild(dots);
    }
    const b = document.createElement("button");
    b.className = `btn btn-sm ${i === state.currentPage ? "btn-primary" : "btn-secondary"}`;
    b.textContent = i;
    b.onclick = () => goTo(i);
    pag.appendChild(b);
    lastShown = i;
  }

  if (state.currentPage < totalPages) {
    const nextBtn = document.createElement("button");
    nextBtn.className = "btn btn-sm btn-secondary";
    nextBtn.textContent = "Następna »";
    nextBtn.onclick = () => goTo(state.currentPage + 1);
    pag.appendChild(nextBtn);
  }
}

["search-input", "filter-discipline", "filter-league", "filter-club", "filter-sentiment", "sort-posts"].forEach((id) => {
  document.getElementById(id).addEventListener("input", () => { state.currentPage = 1; renderPosts(); });
  document.getElementById(id).addEventListener("change", () => { state.currentPage = 1; renderPosts(); });
});

// ============ EKSTRAKLASA: TABELA I MECZE ============
function renderEkstraklasa() {
  const tbody = document.querySelector("#ekstraklasa-table tbody");
  const ekPosts = state.posts.filter((p) => p.football_league === "Ekstraklasa");

  tbody.innerHTML = state.teams.map((t) => {
    const tp = ekPosts.filter((p) => p.ekstraklasa_club === t.team_name || (p.ekstraklasa_clubs || []).includes(t.team_name));
    const pos = tp.filter((p) => p.sentiment === "pozytywny").length;
    const neu = tp.filter((p) => p.sentiment === "suchy_fakt").length;
    const neg = tp.filter((p) => p.sentiment === "negatywny").length;
    return `
      <tr>
        <td>${t.position}</td>
        <td><strong>${esc(t.team_name)}</strong></td>
        <td>${t.matches_played}</td>
        <td><strong>${t.points}</strong></td>
        <td>${t.wins}</td><td>${t.draws}</td><td>${t.losses}</td>
        <td>${t.goals_for}-${t.goals_against}</td>
        <td><strong>${tp.length}</strong></td>
        <td><span style="color:#6ee7b7">+${pos}</span> / <span style="color:#93c5fd">${neu}</span> / <span style="color:#fca5a5">-${neg}</span></td>
      </tr>
    `;
  }).join("");

  renderEngageBar("engage-table_ekstraklasa", "table", "ekstraklasa_table");

  const roundFilterEl = document.getElementById("match-round-filter");
  if (roundFilterEl.options.length === 2) {
    const rounds = [...new Set(state.matches.map((m) => m.round))].sort((a, b) => b - a);
    rounds.forEach((r) => {
      const opt = document.createElement("option");
      opt.value = String(r);
      opt.textContent = `Kolejka ${r}`;
      roundFilterEl.appendChild(opt);
    });
  }

  const mode = roundFilterEl.value;
  let visibleMatches = state.matches;
  if (mode === "with_posts") {
    visibleMatches = state.matches.filter((m) => state.posts.some((p) => p.matched_match_id === m.match_id));
  } else if (mode !== "all") {
    visibleMatches = state.matches.filter((m) => String(m.round) === mode);
  }

  const listEl = document.getElementById("matches-list");
  listEl.innerHTML = visibleMatches.length
    ? visibleMatches.map((m) => {
        const mPosts = state.posts.filter((p) => p.matched_match_id === m.match_id);
        const score = m.home_score !== null ? `${m.home_score} : ${m.away_score}` : "vs";
        return `
          <div class="match-card">
            <div class="match-header">
              <span>Kolejka ${m.round} • ${fmtDate(m.match_date)}</span>
              <span>${esc(m.home_team)} <span class="match-score">${score}</span> ${esc(m.away_team)}</span>
            </div>
            ${mPosts.length ? `
              <div class="match-posts">
                ${mPosts.map((mp) => `
                  <div class="mini-post">
                    <span class="tag tag-${esc(mp.sentiment)}">${sentimentLabel(mp.sentiment)}</span>
                    ${esc((mp.message || mp.external_title || "").slice(0, 160))}...
                  </div>
                `).join("")}
              </div>` : `<div class="muted" style="margin-top:6px;">Brak przypiętych postów Weszło dla tego meczu.</div>`}
            <div class="engage-bar" id="engage-match-${esc(m.match_id)}"></div>
          </div>
        `;
      }).join("")
    : `<p class="muted">Brak meczów do wyświetlenia dla wybranego filtra.</p>`;

  visibleMatches.forEach((m) => renderEngageBar(`engage-match-${m.match_id}`, "match", m.match_id));
}
document.getElementById("match-round-filter").addEventListener("change", renderEkstraklasa);

// ============ LAJKI I KOMENTARZE DRZEWIASTE ============
function renderEngageBar(containerId, targetType, targetId) {
  const el = document.getElementById(containerId);
  if (!el) return;

  const targetLikes = state.likes.filter((l) => l.target_type === targetType && l.target_id === targetId);
  const myLike = targetLikes.find((l) => l.user_id === state.user.id);
  const targetComments = state.comments.filter((c) => c.target_type === targetType && c.target_id === targetId);
  const key = `${targetType}::${targetId}`;
  const isOpen = state.openComments.has(key);

  el.innerHTML = `
    <div class="engage-controls">
      <button class="btn btn-sm like-btn ${myLike ? "liked" : ""}" onclick="toggleLike('${targetType}','${esc(targetId)}','${containerId}')">
        ❤️ Polub (${targetLikes.length})
      </button>
      <button class="btn btn-sm btn-secondary" onclick="toggleCommentBox('${targetType}','${esc(targetId)}','${containerId}')">
        💬 Komentarze (${targetComments.length})
      </button>
    </div>
    <div class="comments-box ${isOpen ? "" : "hidden"}">
      <div class="comments-tree">${buildCommentTreeHtml(targetComments, null, targetType, targetId, containerId)}</div>
      <form class="comment-form" onsubmit="submitComment(event,'${targetType}','${esc(targetId)}',null,'${containerId}')">
        <input type="text" required placeholder="Napisz komentarz..." />
        <button type="submit" class="btn btn-sm btn-primary">Wyślij</button>
      </form>
    </div>
  `;
}

function buildCommentTreeHtml(all, parentId, targetType, targetId, containerId) {
  const children = all.filter((c) => c.parent_id === parentId);
  if (!children.length) return "";
  const isAdmin = state.profile?.role === "admin";

  return children.map((c) => `
    <div class="comment-node">
      <div class="comment-meta">
        <strong>${esc(c.author_name)}</strong>
        <span>${fmtDate(c.created_at)}</span>
      </div>
      <div class="comment-body">${esc(c.content)}</div>
      <div class="comment-actions">
        <button class="link-btn" onclick="this.parentElement.nextElementSibling.classList.toggle('hidden')">Odpowiedz</button>
        ${(c.user_id === state.user.id || isAdmin) ? `<button class="link-btn" style="color:#fca5a5" onclick="deleteComment('${c.id}','${targetType}','${esc(targetId)}','${containerId}')">Usuń</button>` : ""}
      </div>
      <form class="comment-form hidden" onsubmit="submitComment(event,'${targetType}','${esc(targetId)}','${c.id}','${containerId}')">
        <input type="text" required placeholder="Odpowiedz dla ${esc(c.author_name)}..." />
        <button type="submit" class="btn btn-sm btn-primary">Odpowiedz</button>
      </form>
      ${buildCommentTreeHtml(all, c.id, targetType, targetId, containerId)}
    </div>
  `).join("");
}

window.toggleCommentBox = (targetType, targetId, containerId) => {
  const key = `${targetType}::${targetId}`;
  if (state.openComments.has(key)) state.openComments.delete(key);
  else state.openComments.add(key);
  renderEngageBar(containerId, targetType, targetId);
};

window.toggleLike = async (targetType, targetId, containerId) => {
  const existing = state.likes.find((l) => l.target_type === targetType && l.target_id === targetId && l.user_id === state.user.id);
  if (existing) {
    await sb.from("likes").delete().eq("id", existing.id);
    state.likes = state.likes.filter((l) => l.id !== existing.id);
    if (targetType === "post") {
      const p = state.posts.find((x) => x.post_id === targetId);
      if (p) p.site_likes_count = Math.max(0, (p.site_likes_count || 0) - 1);
    }
  } else {
    const { data } = await sb.from("likes").insert({ target_type: targetType, target_id: targetId, user_id: state.user.id }).select().single();
    if (data) state.likes.push(data);
    if (targetType === "post") {
      const p = state.posts.find((x) => x.post_id === targetId);
      if (p) p.site_likes_count = (p.site_likes_count || 0) + 1;
    }
  }
  renderEngageBar(containerId, targetType, targetId);
};

window.submitComment = async (e, targetType, targetId, parentId, containerId) => {
  e.preventDefault();
  const inp = e.target.querySelector("input");
  const content = inp.value.trim();
  if (!content) return;
  const authorName = state.profile.display_name || state.profile.email;

  const { data } = await sb.from("comments").insert({
    parent_id: parentId,
    target_type: targetType,
    target_id: targetId,
    user_id: state.user.id,
    author_name: authorName,
    content,
  }).select().single();

  if (data) {
    state.comments.push(data);
    state.openComments.add(`${targetType}::${targetId}`);
    renderEngageBar(containerId, targetType, targetId);
  }
};

window.deleteComment = async (id, targetType, targetId, containerId) => {
  await sb.from("comments").delete().eq("id", id);
  state.comments = state.comments.filter((c) => c.id !== id && c.parent_id !== id);
  renderEngageBar(containerId, targetType, targetId);
};

// ============ PANEL ADMINA ============
async function callAdminEdge(payload) {
  const { data: { session } } = await sb.auth.getSession();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/admin-users`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`,
      apikey: SUPABASE_ANON_KEY,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function loadAdminData() {
  const [profRes, sessRes, logsRes] = await Promise.all([
    sb.from("profiles").select("*").order("created_at"),
    sb.from("user_sessions").select("*").order("last_seen_at", { ascending: false }).limit(50),
    sb.from("ai_logs").select("*").order("created_at", { ascending: false }).limit(200),
  ]);

  state.profilesList = profRes.data || [];
  const profMap = Object.fromEntries(state.profilesList.map((u) => [u.id, u]));
  const logs = logsRes.data || [];

  const totalPosts = state.posts.length;
  const donePosts = state.posts.filter((p) => p.ai_analyzed).length;
  const okLogs = logs.filter((l) => l.status === "ok");
  const avgMs = okLogs.length ? Math.round(okLogs.reduce((s, l) => s + (l.latency_ms || 0), 0) / okLogs.length) : 0;
  const errLogs = logs.filter((l) => l.status !== "ok").length;

  document.getElementById("admin-ai-kpis").innerHTML = `
    <div class="kpi-box"><div class="kpi-label">Postęp AI</div><div class="kpi-val">${donePosts} / ${totalPosts} (${totalPosts ? Math.round((donePosts / totalPosts) * 100) : 0}%)</div></div>
    <div class="kpi-box"><div class="kpi-label">Śr. czas odpowiedzi AI</div><div class="kpi-val">${avgMs} ms</div></div>
    <div class="kpi-box"><div class="kpi-label">Skuteczność (ostatnie ${logs.length} logów)</div><div class="kpi-val">${logs.length ? Math.round((okLogs.length / logs.length) * 100) : 100}%</div></div>
    <div class="kpi-box"><div class="kpi-label">Błędy / Limity AI</div><div class="kpi-val">${errLogs}</div></div>
  `;

  document.querySelector("#admin-users-table tbody").innerHTML = state.profilesList.map((u) => `
    <tr>
      <td><strong>${esc(u.display_name)}</strong><br><span class="muted">${esc(u.email)}</span></td>
      <td>${esc(u.role)}</td>
      <td>${u.is_active ? `<span class="status-ok">Aktywny</span>` : `<span class="status-err">Zablokowany</span>`}</td>
      <td style="display:flex;gap:5px;flex-wrap:wrap;">
        <button class="btn btn-sm btn-secondary" onclick="openEditUser('${u.id}')">Edytuj</button>
        ${u.id !== state.user.id ? `<button class="btn btn-sm btn-danger" onclick="deleteUser('${u.id}','${esc(u.email)}')">Usuń</button>` : ""}
      </td>
    </tr>
  `).join("");

  document.querySelector("#admin-sessions-table tbody").innerHTML = (sessRes.data || []).map((s) => {
    const u = profMap[s.user_id];
    return `
      <tr>
        <td>${esc(u?.display_name || u?.email || s.user_id)}</td>
        <td style="max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(s.device_info)}">${esc(s.device_info)}</td>
        <td>${fmtDate(s.last_seen_at)}</td>
        <td>${s.is_revoked ? `<span class="status-err">Zamknięta</span>` : `<span class="status-ok">Aktywna</span>`}</td>
        <td>${!s.is_revoked ? `<button class="btn btn-sm btn-danger" onclick="revokeSession('${s.id}')">Zamknij sesję</button>` : "-"}</td>
      </tr>
    `;
  }).join("");

  document.getElementById("admin-categories-list").innerHTML = state.categories.map((c) => `
    <span class="tag">${esc(c.category_type)}: ${esc(c.name)} <button class="link-btn" onclick="deleteCategory(${c.id})">✕</button></span>
  `).join("");

  document.querySelector("#admin-ai-logs-table tbody").innerHTML = logs.map((l) => `
    <tr>
      <td>${fmtDate(l.created_at)}</td>
      <td>${esc(l.model)}</td>
      <td class="${l.status === "ok" ? "status-ok" : "status-err"}">${esc(l.status)}</td>
      <td>${l.latency_ms ?? "-"}</td>
      <td>${(l.prompt_tokens || 0) + (l.output_tokens || 0)}</td>
      <td style="max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(l.error_message || "")}">${esc(l.error_message || l.post_id || "")}</td>
    </tr>
  `).join("");
}

document.getElementById("refresh-sessions-btn").addEventListener("click", loadAdminData);
document.getElementById("refresh-logs-btn").addEventListener("click", loadAdminData);

document.getElementById("add-category-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const type = document.getElementById("new-cat-type").value;
  const name = document.getElementById("new-cat-name").value.trim();
  if (!name) return;
  await sb.from("categories").upsert({ category_type: type, name }, { onConflict: "category_type,name" });
  document.getElementById("new-cat-name").value = "";
  await loadAllData();
});

window.deleteCategory = async (id) => {
  await sb.from("categories").delete().eq("id", id);
  await loadAllData();
};

window.deletePost = async (postId) => {
  if (!confirm("Na pewno usunąć ten wpis Weszło z bazy?")) return;
  await sb.from("posts").delete().eq("post_id", postId);
  state.posts = state.posts.filter((p) => p.post_id !== postId);
  renderDashboard();
  renderPosts();
  renderEkstraklasa();
};

window.openEditTags = (postId) => {
  const post = state.posts.find((p) => p.post_id === postId);
  if (!post) return;
  document.getElementById("edit-post-id").value = postId;
  document.getElementById("edit-new-discipline").value = "";

  const fillSel = (selId, type, currentVal, allowEmpty = false) => {
    const opts = state.categories.filter((c) => c.category_type === type).map((c) => c.name);
    if (currentVal && !opts.includes(currentVal)) opts.unshift(currentVal);
    document.getElementById(selId).innerHTML = (allowEmpty ? `<option value="">-- brak --</option>` : "") +
      opts.map((v) => `<option value="${esc(v)}" ${v === currentVal ? "selected" : ""}>${esc(v)}</option>`).join("");
  };

  fillSel("edit-discipline", "discipline", post.sport_discipline);
  fillSel("edit-league", "league", post.football_league, true);
  fillSel("edit-club", "club", post.ekstraklasa_club, true);

  document.getElementById("edit-match").innerHTML = `<option value="">-- brak --</option>` +
    state.matches.map((m) => `<option value="${esc(m.match_id)}" ${m.match_id === post.matched_match_id ? "selected" : ""}>Kol. ${m.round}: ${esc(m.home_team)} - ${esc(m.away_team)}</option>`).join("");
  document.getElementById("edit-sentiment").value = post.sentiment || "suchy_fakt";
  document.getElementById("edit-tags-modal").classList.remove("hidden");
};

document.getElementById("edit-tags-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const postId = document.getElementById("edit-post-id").value;
  const newDisc = document.getElementById("edit-new-discipline").value.trim();
  const discipline = newDisc || document.getElementById("edit-discipline").value;
  const league = document.getElementById("edit-league").value || null;
  const club = document.getElementById("edit-club").value || null;
  const matchId = document.getElementById("edit-match").value || null;
  const sentiment = document.getElementById("edit-sentiment").value;

  if (newDisc) {
    await sb.from("categories").upsert({ category_type: "discipline", name: newDisc }, { onConflict: "category_type,name" });
  }

  await sb.from("posts").update({
    sport_discipline: discipline,
    football_league: league,
    ekstraklasa_club: club,
    matched_match_id: matchId,
    sentiment,
    ai_analyzed: true,
    admin_override: true,
  }).eq("post_id", postId);

  closeModal("edit-tags-modal");
  await loadAllData();
});

document.getElementById("open-add-user-btn").addEventListener("click", () => {
  document.getElementById("user-modal-title").textContent = "Dodaj nowego użytkownika";
  document.getElementById("um-user-id").value = "";
  document.getElementById("um-email").value = "";
  document.getElementById("um-email").disabled = false;
  document.getElementById("um-name").value = "";
  document.getElementById("um-password").value = "";
  document.getElementById("um-password").required = true;
  document.getElementById("um-role").value = "user";
  document.getElementById("um-active").checked = true;
  document.getElementById("um-active-wrap").classList.add("hidden");
  document.getElementById("user-modal").classList.remove("hidden");
});

window.openEditUser = (uid) => {
  const u = state.profilesList.find((x) => x.id === uid);
  if (!u) return;
  document.getElementById("user-modal-title").textContent = "Edytuj użytkownika";
  document.getElementById("um-user-id").value = u.id;
  document.getElementById("um-email").value = u.email;
  document.getElementById("um-email").disabled = true;
  document.getElementById("um-name").value = u.display_name || "";
  document.getElementById("um-password").value = "";
  document.getElementById("um-password").required = false;
  document.getElementById("um-role").value = u.role;
  document.getElementById("um-active").checked = u.is_active;
  document.getElementById("um-active-wrap").classList.remove("hidden");
  document.getElementById("user-modal").classList.remove("hidden");
};

document.getElementById("user-modal-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const uid = document.getElementById("um-user-id").value;
  try {
    if (!uid) {
      await callAdminEdge({
        action: "create_user",
        email: document.getElementById("um-email").value.trim(),
        password: document.getElementById("um-password").value,
        display_name: document.getElementById("um-name").value.trim(),
        role: document.getElementById("um-role").value,
      });
    } else {
      await callAdminEdge({
        action: "update_user",
        user_id: uid,
        display_name: document.getElementById("um-name").value.trim(),
        role: document.getElementById("um-role").value,
        is_active: document.getElementById("um-active").checked,
        password: document.getElementById("um-password").value || undefined,
      });
    }
    closeModal("user-modal");
    await loadAdminData();
  } catch (err) {
    alert("Błąd: " + err.message);
  }
});

window.deleteUser = async (uid, email) => {
  if (!confirm(`Usunąć konto ${email}?`)) return;
  try {
    await callAdminEdge({ action: "delete_user", user_id: uid });
    await loadAdminData();
  } catch (err) {
    alert("Błąd: " + err.message);
  }
};

window.revokeSession = async (sid) => {
  try {
    await callAdminEdge({ action: "revoke_session", session_id: sid });
    await loadAdminData();
  } catch (err) {
    alert("Błąd: " + err.message);
  }
};

initAuth();

const SUPABASE_URL = "https://ikuiaqrblmhxerqvefdm.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlrdWlhcXJibG1oeGVycXZlZmRtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY5MTEyODAsImV4cCI6MjExMjQ4NzI4MH0.Hs-gegDr4920GPZlNkYF_cvjLZUVqLH7hCnx7Sx8A_M";

const WESZLO_AVATAR_URL = "https://yt3.googleusercontent.com/gQkgdp7bCaWy4ixffgCslv6CTGKqTdI4MEwDK_Y2ykptdZAU80c407CeLVtlK5zhvM1uWLAgkw=s900-c-k-c0x00ffffff-no-rj";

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
  sessionsList: [],
  aiLogsList: [],
  charts: {},
  perPage: 12,
  tableSort: { col: "position", asc: true },
  lastBaseViewKey: null,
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

function domSafeKey(str) {
  return String(str).replace(/[^a-zA-Z0-9_-]/g, "_");
}

function avatarHtml() {
  return `<div class="social-avatar"><img class="social-avatar-img" src="${WESZLO_AVATAR_URL}" alt="Weszło" onerror="this.remove(); this.parentElement.textContent='W!';" /></div>`;
}

function showToast(msg) {
  const t = document.getElementById("toast-msg");
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => t.classList.add("hidden"), 2500);
}

function copyText(url, msg = "🔗 Skopiowano link do schowka!") {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(() => showToast(msg));
  } else {
    const ta = document.createElement("textarea");
    ta.value = url;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    showToast(msg);
  }
}

function sharePostUrl(postId) {
  const base = window.location.href.split("#")[0];
  copyText(`${base}#/post/${encodeURIComponent(postId)}`, "🔗 Skopiowano link do posta!");
}

function shareChartUrl(chartKey, club = "") {
  const base = window.location.href.split("#")[0];
  const suffix = club && club !== "__ALL__" ? `?club=${encodeURIComponent(club)}` : "";
  copyText(`${base}#/wykres/${encodeURIComponent(chartKey)}${suffix}`, "🔗 Skopiowano link do wykresu!");
}

function setLoadingProgress(pct, txt) {
  const bar = document.getElementById("loading-progress-bar");
  const pctEl = document.getElementById("loading-percent");
  const txtEl = document.getElementById("loading-status-text");
  if (bar) bar.style.width = `${Math.min(100, Math.max(0, pct))}%`;
  if (pctEl) pctEl.textContent = `${Math.round(pct)}%`;
  if (txtEl) txtEl.textContent = txt;
}

// ============ ROUTING URL (#/...) ============
function parseHash() {
  let raw = window.location.hash || "#/wykresy";
  if (!raw.startsWith("#/")) raw = "#/wykresy";
  const withoutHash = raw.slice(1);
  const qIdx = withoutHash.indexOf("?");
  const path = qIdx >= 0 ? withoutHash.slice(0, qIdx) : withoutHash;
  const query = new URLSearchParams(qIdx >= 0 ? withoutHash.slice(qIdx + 1) : "");
  return { path, query };
}

function buildHash(path, queryParams) {
  const qStr = queryParams ? queryParams.toString() : "";
  return `#${path}${qStr ? `?${qStr}` : ""}`;
}

function navigate(path, paramsObj = {}) {
  const q = new URLSearchParams();
  Object.entries(paramsObj).forEach(([k, v]) => {
    if (v !== null && v !== undefined && v !== "") q.set(k, String(v));
  });
  const target = buildHash(path, q);
  if (window.location.hash !== target) window.location.hash = target;
  else applyRouteFromHash();
}
window.navigate = navigate;

function updateHashQuery(updates) {
  const { path, query } = parseHash();
  Object.entries(updates).forEach(([k, v]) => {
    if (v === null || v === undefined || v === "") query.delete(k);
    else query.set(k, String(v));
  });
  const target = buildHash(path, query);
  if (window.location.hash !== target) window.location.hash = target;
}

window.openModalRoute = (modalCode) => updateHashQuery({ modal: modalCode });
window.closeModalRoute = () => updateHashQuery({ modal: null });

window.addEventListener("hashchange", () => {
  if (state.user && state.profile) applyRouteFromHash();
});

function hideAllModals() {
  document.getElementById("comments-modal").classList.add("hidden");
  document.getElementById("edit-tags-modal").classList.add("hidden");
  document.getElementById("user-modal").classList.add("hidden");
}

function applyRouteFromHash() {
  const { path, query } = parseHash();
  const isAdmin = state.profile?.role === "admin";
  const baseKey = `${path}?page=${query.get("page") || "1"}&view=${query.get("view") || ""}&club=${query.get("club") || ""}`;

  if (state.lastBaseViewKey !== baseKey) {
    state.lastBaseViewKey = baseKey;
    document.querySelectorAll(".view-panel").forEach((v) => v.classList.add("hidden"));
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));

    if (path === "/wykresy" || path === "/") {
      document.getElementById("view-wykresy").classList.remove("hidden");
      document.querySelector('.tab-btn[data-route="/wykresy"]').classList.add("active");
      renderDashboard();
    } else if (path.startsWith("/wykres/")) {
      document.getElementById("view-wykres").classList.remove("hidden");
      document.querySelector('.tab-btn[data-route="/wykresy"]').classList.add("active");
      const chartKey = decodeURIComponent(path.slice("/wykres/".length));
      renderSingleChartPage(chartKey, query.get("club") || "__ALL__");
    } else if (path === "/posty") {
      document.getElementById("view-posty").classList.remove("hidden");
      document.querySelector('.tab-btn[data-route="/posty"]').classList.add("active");
      const pageNum = Math.max(1, parseInt(query.get("page") || "1", 10) || 1);
      renderPosts(pageNum);
    } else if (path === "/ekstraklasa") {
      document.getElementById("view-ekstraklasa").classList.remove("hidden");
      document.querySelector('.tab-btn[data-route="/ekstraklasa"]').classList.add("active");
      renderEkstraklasa();
    } else if (path.startsWith("/klub/")) {
      document.getElementById("view-klub").classList.remove("hidden");
      document.querySelector('.tab-btn[data-route="/ekstraklasa"]').classList.add("active");
      const clubName = decodeURIComponent(path.slice("/klub/".length));
      renderClubProfile(clubName, query.get("view") || "recent");
    } else if (path.startsWith("/post/")) {
      document.getElementById("view-post").classList.remove("hidden");
      document.querySelector('.tab-btn[data-route="/posty"]').classList.add("active");
      renderSinglePostPage(decodeURIComponent(path.slice("/post/".length)));
    } else if (path === "/admin" || path.startsWith("/admin/")) {
      document.getElementById("view-admin").classList.remove("hidden");
      if (isAdmin) {
        document.getElementById("admin-tab-btn").classList.add("active");
        document.getElementById("admin-access-denied").classList.add("hidden");
        document.getElementById("admin-panel-inner").classList.remove("hidden");
        renderAdminRoute(path);
      } else {
        document.getElementById("admin-access-denied").classList.remove("hidden");
        document.getElementById("admin-panel-inner").classList.add("hidden");
      }
    } else {
      navigate("/wykresy");
      return;
    }
  }

  const modalParam = query.get("modal");
  hideAllModals();
  if (!modalParam) return;

  if (modalParam.startsWith("comments:")) {
    const parts = modalParam.split(":");
    const tType = parts[1];
    const tId = decodeURIComponent(parts.slice(2).join(":"));
    openCommentsModalUI(tType, tId);
  } else if (modalParam.startsWith("editTags:")) {
    if (!isAdmin) { alert("⛔ Brak uprawnień administratora."); closeModalRoute(); return; }
    openEditTagsUI(decodeURIComponent(modalParam.slice("editTags:".length)));
  } else if (modalParam.startsWith("user:")) {
    if (!isAdmin) { alert("⛔ Brak uprawnień administratora."); closeModalRoute(); return; }
    openUserModalUI(decodeURIComponent(modalParam.slice("user:".length)));
  }
}

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => navigate(btn.dataset.route));
});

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
  if (error) { errEl.textContent = "Nieprawidłowy e-mail lub hasło."; return; }
  sessionStorage.removeItem("weszlo_sid");
  state.sessionRowId = null;
  await initAuth();
});

document.getElementById("logout-btn").addEventListener("click", logoutUser);

// ============ RÓWNOLEGŁE ŁADOWANIE DANYCH Z ANIMACJĄ POSTĘPU ============
async function fetchAllPostsParallel() {
  const cols = "post_id,url,published_at,post_type,message,external_url,external_title,media_urls,ai_analyzed,ai_analyzed_at,ai_model,sport_discipline,football_league,ekstraklasa_club,ekstraklasa_clubs,matched_match_id,sentiment,ai_reasoning,admin_override,site_likes_count";
  setLoadingProgress(12, "Sprawdzanie liczby wpisów w bazie...");
  const { count, error: cntErr } = await sb.from("posts").select("post_id", { count: "exact", head: true });
  if (cntErr) throw cntErr;

  const total = count || 0;
  if (total === 0) return [];

  const step = 1000;
  const pages = Math.ceil(total / step);
  let loaded = 0;

  const promises = Array.from({ length: pages }, (_, i) => {
    const from = i * step;
    const to = from + step - 1;
    return sb
      .from("posts")
      .select(cols)
      .order("published_at", { ascending: false, nullsFirst: false })
      .order("post_id", { ascending: false })
      .range(from, to)
      .then((res) => {
        if (res.error) throw res.error;
        const rows = res.data || [];
        loaded += rows.length;
        const pct = 15 + Math.round((loaded / Math.max(1, total)) * 60);
        setLoadingProgress(pct, `Pobrano ${loaded} z ${total} wpisów Weszło...`);
        return rows;
      });
  });

  const chunks = await Promise.all(promises);
  return chunks.flat();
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
  const overlay = document.getElementById("loading-overlay");
  const mainEl = document.getElementById("main-content");
  overlay.classList.remove("hidden");
  mainEl.classList.add("hidden");
  setLoadingProgress(5, "Inicjalizacja połączenia z Supabase...");

  try {
    const [posts, catRes, teamsRes, matches, likes, comments] = await Promise.all([
      fetchAllPostsParallel(),
      sb.from("categories").select("*").order("name"),
      sb.from("ekstraklasa_teams").select("*").order("position"),
      fetchAllRows("ekstraklasa_matches", "match_date", true),
      fetchAllRows("likes", "id", true),
      fetchAllRows("comments", "created_at", true),
    ]);

    if (catRes.error) throw catRes.error;
    if (teamsRes.error) throw teamsRes.error;

    setLoadingProgress(90, "Przygotowywanie wykresów i tabeli Ekstraklasy...");
    state.posts = posts;
    state.categories = catRes.data || [];
    state.teams = teamsRes.data || [];
    state.matches = matches;
    state.likes = likes;
    state.comments = comments;

    populateFilterDropdowns();
    setLoadingProgress(100, "Gotowe!");
    overlay.classList.add("hidden");
    mainEl.classList.remove("hidden");

    state.lastBaseViewKey = null;
    if (!window.location.hash) window.location.hash = "#/wykresy";
    applyRouteFromHash();
  } catch (err) {
    console.error("Błąd ładowania danych:", err);
    setLoadingProgress(100, "Błąd ładowania: " + (err.message || String(err)));
  }
}

// ============ WYKRESY (Z POPRAWKĄ PODPISÓW NA TELEFONACH + OSOBNE STRONY) ============
const CHART_META = {
  disciplines: { title: "Dyscypliny sportowe na profilu Weszło (%)", targetId: "chart_disciplines", defaultMode: "pie" },
  leagues: { title: "Piłka nożna: Ekstraklasa vs inne ligi (%)", targetId: "chart_ekstraklasa_share", defaultMode: "doughnut" },
  clubs: { title: "Kluby Ekstraklasy (% wzmianek)", targetId: "chart_clubs", defaultMode: "pie" },
  sentiment: { title: "Stosunek Weszło do klubów", targetId: "chart_club_sentiment", defaultMode: "bar" },
};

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

  populateSentimentClubSelect("sentiment-club-filter");

  drawChart("disciplines");
  drawChart("leagues");
  drawChart("clubs");
  drawChart("sentiment");

  Object.values(CHART_META).forEach((m) => {
    renderModalTriggerBar(`engage-${m.targetId}`, "chart", m.targetId);
  });
}

function populateSentimentClubSelect(selectId, selectedVal = null) {
  const clubSel = document.getElementById(selectId);
  if (!clubSel) return;
  const prevClub = selectedVal !== null ? selectedVal : clubSel.value;
  const ekstra = state.posts.filter((p) => p.football_league === "Ekstraklasa");
  const clubs = [...new Set([...state.teams.map((t) => t.team_name), ...ekstra.map((p) => p.ekstraklasa_club).filter(Boolean)])].sort();
  clubSel.innerHTML = `<option value="__ALL__">Wszystkie kluby (porównanie)</option>` + clubs.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
  if ([...clubSel.options].some((o) => o.value === prevClub)) clubSel.value = prevClub;
}

function getChartData(key, selectedClub = "__ALL__") {
  const analyzed = state.posts.filter((p) => p.ai_analyzed);

  if (key === "disciplines") {
    const counts = {};
    analyzed.forEach((p) => { const k = p.sport_discipline || "Nieokreślona"; counts[k] = (counts[k] || 0) + 1; });
    const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    return {
      rows: entries.map(([k, v]) => ({ label: k, count: v, pct: analyzed.length ? ((v / analyzed.length) * 100).toFixed(1) : "0" })),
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
      rows: entries.map(([k, v]) => ({ label: k, count: v, pct: fb.length ? ((v / fb.length) * 100).toFixed(1) : "0" })),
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
      rows: entries.map(([k, v]) => ({ label: k, count: v, pct: ek.length ? ((v / ek.length) * 100).toFixed(1) : "0" })),
      labels: entries.map(([k, v]) => `${k} (${ek.length ? Math.round((v / ek.length) * 100) : 0}%)`),
      datasets: [{ label: "Wzmianki", data: entries.map((e) => e[1]), backgroundColor: PALETTE }],
    };
  }

  if (key === "sentiment") {
    const ek = analyzed.filter((p) => p.football_league === "Ekstraklasa");
    if (selectedClub !== "__ALL__") {
      const sub = ek.filter((p) => p.ekstraklasa_club === selectedClub || (p.ekstraklasa_clubs || []).includes(selectedClub));
      const pos = sub.filter((p) => p.sentiment === "pozytywny").length;
      const neu = sub.filter((p) => p.sentiment === "suchy_fakt").length;
      const neg = sub.filter((p) => p.sentiment === "negatywny").length;
      return {
        rows: [
          { label: "Pozytywny", count: pos, pct: sub.length ? ((pos / sub.length) * 100).toFixed(1) : "0" },
          { label: "Suchy fakt", count: neu, pct: sub.length ? ((neu / sub.length) * 100).toFixed(1) : "0" },
          { label: "Negatywny", count: neg, pct: sub.length ? ((neg / sub.length) * 100).toFixed(1) : "0" },
        ],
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
      rows: labels.map((c) => {
        const tot = byClub[c].pos + byClub[c].neu + byClub[c].neg;
        return { label: c, count: `+${byClub[c].pos} / ${byClub[c].neu} / -${byClub[c].neg}`, pct: `${tot} postów` };
      }),
      labels,
      datasets: [
        { label: "Pozytywny", data: labels.map((c) => byClub[c].pos), backgroundColor: "#10b981" },
        { label: "Suchy fakt", data: labels.map((c) => byClub[c].neu), backgroundColor: "#3b82f6" },
        { label: "Negatywny", data: labels.map((c) => byClub[c].neg), backgroundColor: "#ef4444" },
      ],
    };
  }
}

function renderChartToCanvas(canvasId, mode, data) {
  const chartType = mode === "hbar" ? "bar" : mode;
  const isHorizontal = mode === "hbar";
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  if (state.charts[canvasId]) state.charts[canvasId].destroy();

  const isPie = chartType === "pie" || chartType === "doughnut";
  const isMobile = window.innerWidth < 640;

  const xScale = isHorizontal
    ? { stacked: data.datasets.length > 1, ticks: { color: "#94a3b8", precision: 0, font: { size: isMobile ? 10 : 11 } }, grid: { color: "#1e2430" } }
    : {
        stacked: data.datasets.length > 1,
        ticks: {
          color: "#cbd5e1",
          autoSkip: false, // KLUCZOWE: Wymusza wyświetlenie KAŻDEGO podpisu słupka także na telefonie!
          maxRotation: 75,
          minRotation: isMobile ? 55 : 25,
          font: { size: isMobile ? 9 : 11 },
        },
        grid: { color: "#1e2430" },
      };

  const yScale = isHorizontal
    ? {
        stacked: data.datasets.length > 1,
        ticks: { color: "#cbd5e1", autoSkip: false, font: { size: isMobile ? 10 : 11 } },
        grid: { color: "#1e2430" },
      }
    : { stacked: data.datasets.length > 1, ticks: { color: "#94a3b8", precision: 0, font: { size: isMobile ? 10 : 11 } }, grid: { color: "#1e2430" } };

  state.charts[canvasId] = new Chart(canvas, {
    type: chartType,
    data: { labels: data.labels, datasets: data.datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: isHorizontal ? "y" : "x",
      plugins: {
        legend: { display: isPie || data.datasets.length > 1, labels: { color: "#cbd5e1", font: { size: isMobile ? 10 : 11 }, boxWidth: 12 } },
      },
      scales: isPie ? {} : { x: xScale, y: yScale },
    },
  });
}

function drawChart(key) {
  const selectEl = document.querySelector(`.chart-type-select[data-chart="${key}"]`);
  const mode = selectEl ? selectEl.value : CHART_META[key].defaultMode;
  const club = key === "sentiment" ? (document.getElementById("sentiment-club-filter")?.value || "__ALL__") : "__ALL__";
  renderChartToCanvas(`canvas-${key}`, mode, getChartData(key, club));
}

function exportCanvasPng(canvasId, title, filename) {
  const src = document.getElementById(canvasId);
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
  ctx.fillText(`Weszło FB Analiza • ${new Date().toLocaleDateString("pl-PL")}`, 20, 52);
  ctx.drawImage(src, 0, 70);
  const a = document.createElement("a");
  a.download = filename;
  a.href = out.toDataURL("image/png");
  a.click();
}
window.exportCanvasPng = exportCanvasPng;

document.querySelectorAll(".chart-type-select").forEach((sel) => sel.addEventListener("change", () => drawChart(sel.dataset.chart)));
document.getElementById("sentiment-club-filter").addEventListener("change", () => drawChart("sentiment"));
document.querySelectorAll(".download-png-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const key = btn.dataset.chart;
    let title = btn.dataset.title;
    if (key === "sentiment") {
      const club = document.getElementById("sentiment-club-filter").value;
      if (club !== "__ALL__") title = `Stosunek Weszło do: ${club}`;
    }
    exportCanvasPng(`canvas-${key}`, title, `weszlo-${key}.png`);
  });
});

// ============ OSOBNA STRONA WYKRESU (#/wykres/{key}) ============
function renderSingleChartPage(chartKey, clubParam = "__ALL__") {
  const meta = CHART_META[chartKey];
  const container = document.getElementById("single-chart-content");
  if (!meta) {
    container.innerHTML = `<div class="card"><h2>Nieznany wykres</h2><button class="btn btn-primary" onclick="navigate('/wykresy')">Wróć</button></div>`;
    return;
  }

  const likesCount = state.likes.filter((l) => l.target_type === "chart" && l.target_id === meta.targetId).length;
  const myLike = state.likes.find((l) => l.target_type === "chart" && l.target_id === meta.targetId && l.user_id === state.user.id);

  container.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:8px;">
      <button class="btn btn-sm btn-secondary" onclick="navigate('/wykresy')">← Wróć do wszystkich wykresów</button>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="btn btn-sm btn-secondary" data-action="share-chart" data-chart-key="${esc(chartKey)}" id="single-chart-share-btn">🔗 Udostępnij link</button>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h2 id="single-chart-heading">${esc(meta.title)}</h2>
        <div class="chart-actions">
          ${chartKey === "sentiment" ? `<select id="single-sentiment-club"></select>` : ""}
          <select id="single-chart-mode">
            <option value="pie" ${meta.defaultMode === "pie" ? "selected" : ""}>Kołowy</option>
            <option value="doughnut" ${meta.defaultMode === "doughnut" ? "selected" : ""}>Pierścieniowy</option>
            <option value="bar" ${meta.defaultMode === "bar" ? "selected" : ""}>Słupkowy</option>
            <option value="hbar" ${meta.defaultMode === "hbar" ? "selected" : ""}>Poziomy</option>
          </select>
          <button class="btn btn-sm btn-secondary" id="single-chart-png">📥 PNG</button>
        </div>
      </div>

      <div class="canvas-wrap-lg"><canvas id="single-chart-canvas"></canvas></div>

      <div class="table-wrap" style="margin-top:18px;">
        <table class="data-table">
          <thead><tr><th>Kategoria</th><th>Liczba / Bilans</th><th>Udział / Suma</th></tr></thead>
          <tbody id="single-chart-table-body"></tbody>
        </table>
      </div>

      <div class="engage-bar" style="border-top:1px solid var(--border);margin-top:18px;padding-top:14px;">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;">
          <button class="btn btn-sm like-btn ${myLike ? "liked" : ""}" data-action="like" data-target-type="chart" data-target-id="${esc(meta.targetId)}">❤️ Polub wykres (${likesCount})</button>
          <span class="muted">Komentarze do wykresu</span>
        </div>
        <div id="single-chart-comments"></div>
      </div>
    </div>
  `;

  if (chartKey === "sentiment") {
    populateSentimentClubSelect("single-sentiment-club", clubParam);
  }

  const refreshSingleChart = () => {
    const mode = document.getElementById("single-chart-mode").value;
    const club = chartKey === "sentiment" ? (document.getElementById("single-sentiment-club")?.value || "__ALL__") : "__ALL__";
    const chartData = getChartData(chartKey, club);
    renderChartToCanvas("single-chart-canvas", mode, chartData);

    const shareBtn = document.getElementById("single-chart-share-btn");
    if (shareBtn) shareBtn.dataset.club = club;

    document.getElementById("single-chart-table-body").innerHTML = chartData.rows.map((r) => `
      <tr><td><strong>${esc(r.label)}</strong></td><td>${esc(r.count)}</td><td class="muted">${esc(r.pct)}${typeof r.pct === "string" && !r.pct.includes("post") ? "%" : ""}</td></tr>
    `).join("");
  };

  document.getElementById("single-chart-mode").addEventListener("change", refreshSingleChart);
  if (chartKey === "sentiment") {
    document.getElementById("single-sentiment-club").addEventListener("change", (e) => {
      updateHashQuery({ club: e.target.value === "__ALL__" ? null : e.target.value });
      refreshSingleChart();
    });
  }
  document.getElementById("single-chart-png").addEventListener("click", () => {
    const club = chartKey === "sentiment" ? (document.getElementById("single-sentiment-club")?.value || "__ALL__") : "__ALL__";
    const t = club !== "__ALL__" ? `Stosunek Weszło do: ${club}` : meta.title;
    exportCanvasPng("single-chart-canvas", t, `weszlo-${chartKey}.png`);
  });

  refreshSingleChart();
  renderCommentsTreeInto("single-chart-comments", "chart", meta.targetId);
}

// ============ BAZA POSTÓW ============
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

function buildSocialCardHtml(p, isAdmin) {
  const thumb = Array.isArray(p.media_urls) && p.media_urls.length ? safeUrl(p.media_urls[0]) : "";
  const ext = safeUrl(p.external_url);
  const myLike = state.likes.find((l) => l.target_type === "post" && l.target_id === p.post_id && l.user_id === state.user.id);
  const likesCount = state.likes.filter((l) => l.target_type === "post" && l.target_id === p.post_id).length;
  const commentsCount = state.comments.filter((c) => c.target_type === "post" && c.target_id === p.post_id).length;

  return `
    <article class="social-card">
      <div>
        <div class="social-card-head">
          <div class="social-author social-clickable" onclick="navigate('/post/${encodeURIComponent(p.post_id)}')">
            ${avatarHtml()}
            <div>
              <div class="social-name">Weszło</div>
              <div class="social-date">${fmtDate(p.published_at)}</div>
            </div>
          </div>
          ${isAdmin ? `
            <div style="display:flex;gap:4px;">
              <button class="btn btn-sm btn-secondary" title="Edytuj tagi" onclick="openModalRoute('editTags:${encodeURIComponent(p.post_id)}')">🏷️</button>
              <button class="btn btn-sm btn-danger" title="Usuń post" onclick="deletePost('${esc(p.post_id)}')">🗑</button>
            </div>` : ""}
        </div>

        <div class="tags-row">
          ${p.sport_discipline ? `<span class="tag">${esc(p.sport_discipline)}</span>` : `<span class="tag">Oczekuje na AI</span>`}
          ${p.football_league ? `<span class="tag">${esc(p.football_league)}</span>` : ""}
          ${p.ekstraklasa_club ? `<a href="#/klub/${encodeURIComponent(p.ekstraklasa_club)}" class="tag tag-link">⚽ ${esc(p.ekstraklasa_club)}</a>` : ""}
          ${p.sentiment ? `<span class="tag tag-${esc(p.sentiment)}">${sentimentLabel(p.sentiment)}</span>` : ""}
        </div>

        <div class="social-clickable" onclick="navigate('/post/${encodeURIComponent(p.post_id)}')">
          ${p.message ? `<p class="social-msg">${esc(p.message)}</p>` : `<p class="social-msg muted">(Wpis bez tekstu — kliknij, aby zobaczyć szczegóły)</p>`}
        </div>

        ${ext ? `<a class="ext-card" href="${ext}" target="_blank" rel="noopener noreferrer"><strong>${esc(p.external_title || "Zobacz artykuł")}</strong></a>` : ""}
        ${thumb ? `<div class="social-media-wrap" onclick="navigate('/post/${encodeURIComponent(p.post_id)}')"><img class="social-media-img" src="${thumb}" alt="Obraz posta" loading="lazy" onerror="this.parentElement.style.display='none'" /></div>` : ""}
      </div>

      <div class="social-actions-bar">
        <div class="social-actions-left">
          <button class="btn btn-sm like-btn ${myLike ? "liked" : ""}" data-action="like" data-target-type="post" data-target-id="${esc(p.post_id)}">❤️ ${likesCount}</button>
          <button class="btn btn-sm btn-secondary" data-action="open-comments" data-target-type="post" data-target-id="${esc(p.post_id)}">💬 ${commentsCount}</button>
          <button class="btn btn-sm btn-secondary" data-action="share-post" data-post-id="${esc(p.post_id)}">🔗 Udostępnij</button>
        </div>
        <button class="btn btn-sm btn-primary" onclick="navigate('/post/${encodeURIComponent(p.post_id)}')">Otwórz →</button>
      </div>
    </article>
  `;
}

function renderPosts(pageNum = 1) {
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
  const safePage = Math.min(Math.max(1, pageNum), totalPages);
  const start = (safePage - 1) * state.perPage;
  const pageItems = list.slice(start, start + state.perPage);
  const isAdmin = state.profile?.role === "admin";

  document.getElementById("posts-summary").textContent = `Znaleziono ${list.length} wpisów (z ${state.posts.length} w bazie) • Strona ${safePage} z ${totalPages}`;
  document.getElementById("posts-grid").innerHTML = pageItems.length
    ? pageItems.map((p) => buildSocialCardHtml(p, isAdmin)).join("")
    : `<div class="card muted">Brak postów spełniających wybrane filtry.</div>`;

  const pag = document.getElementById("pagination-bar");
  pag.innerHTML = "";
  const goTo = (pg) => { navigate("/posty", { page: pg }); window.scrollTo({ top: 0, behavior: "smooth" }); };

  if (safePage > 1) {
    const prevBtn = document.createElement("button");
    prevBtn.className = "btn btn-sm btn-secondary";
    prevBtn.textContent = "« Poprzednia";
    prevBtn.onclick = () => goTo(safePage - 1);
    pag.appendChild(prevBtn);
  }

  let lastShown = 0;
  for (let i = 1; i <= totalPages; i++) {
    if (totalPages > 9 && Math.abs(i - safePage) > 2 && i !== 1 && i !== totalPages) continue;
    if (i - lastShown > 1) {
      const dots = document.createElement("span");
      dots.className = "muted";
      dots.style.padding = "4px 6px";
      dots.textContent = "...";
      pag.appendChild(dots);
    }
    const b = document.createElement("button");
    b.className = `btn btn-sm ${i === safePage ? "btn-primary" : "btn-secondary"}`;
    b.textContent = i;
    b.onclick = () => goTo(i);
    pag.appendChild(b);
    lastShown = i;
  }

  if (safePage < totalPages) {
    const nextBtn = document.createElement("button");
    nextBtn.className = "btn btn-sm btn-secondary";
    nextBtn.textContent = "Następna »";
    nextBtn.onclick = () => goTo(safePage + 1);
    pag.appendChild(nextBtn);
  }
}

["search-input", "filter-discipline", "filter-league", "filter-club", "filter-sentiment", "sort-posts"].forEach((id) => {
  const handler = () => { state.lastBaseViewKey = null; navigate("/posty", { page: 1 }); };
  document.getElementById(id).addEventListener("input", handler);
  document.getElementById(id).addEventListener("change", handler);
});

// ============ OSOBNA STRONA POSTA ============
function renderSinglePostPage(postId) {
  const container = document.getElementById("single-post-content");
  const post = state.posts.find((p) => p.post_id === postId);

  if (!post) {
    container.innerHTML = `<div class="card"><h2>Nie znaleziono posta</h2><p class="muted">Wpis o ID ${esc(postId)} nie istnieje w bazie.</p><button class="btn btn-primary" onclick="navigate('/posty')">Wróć do bazy postów</button></div>`;
    return;
  }

  const isAdmin = state.profile?.role === "admin";
  const thumb = Array.isArray(post.media_urls) && post.media_urls.length ? safeUrl(post.media_urls[0]) : "";
  const ext = safeUrl(post.external_url);
  const fb = safeUrl(post.url);
  const matchObj = post.matched_match_id ? state.matches.find((m) => m.match_id === post.matched_match_id) : null;
  const likesCount = state.likes.filter((l) => l.target_type === "post" && l.target_id === post.post_id).length;
  const myLike = state.likes.find((l) => l.target_type === "post" && l.target_id === post.post_id && l.user_id === state.user.id);

  container.innerHTML = `
    <div class="single-post-wrap">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:8px;">
        <button class="btn btn-sm btn-secondary" onclick="history.back()">← Wróć</button>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn btn-sm btn-secondary" data-action="share-post" data-post-id="${esc(post.post_id)}">🔗 Udostępnij link</button>
          ${isAdmin ? `
            <button class="btn btn-sm btn-secondary" onclick="openModalRoute('editTags:${encodeURIComponent(post.post_id)}')">🏷️ Edytuj tagi</button>
            <button class="btn btn-sm btn-danger" onclick="deletePost('${esc(post.post_id)}', true)">🗑 Usuń</button>
          ` : ""}
        </div>
      </div>

      <article class="card">
        <div class="social-card-head">
          <div class="social-author">
            ${avatarHtml()}
            <div>
              <div class="social-name">Weszło</div>
              <div class="social-date">Opublikowano: ${fmtDate(post.published_at)}</div>
            </div>
          </div>
          ${fb ? `<a class="btn btn-sm btn-ghost" href="${fb}" target="_blank" rel="noopener noreferrer">Oryginał na FB →</a>` : ""}
        </div>

        <div class="tags-row">
          ${post.sport_discipline ? `<span class="tag">${esc(post.sport_discipline)}</span>` : `<span class="tag">Oczekuje na AI</span>`}
          ${post.football_league ? `<span class="tag">${esc(post.football_league)}</span>` : ""}
          ${post.ekstraklasa_club ? `<a href="#/klub/${encodeURIComponent(post.ekstraklasa_club)}" class="tag tag-link">⚽ ${esc(post.ekstraklasa_club)}</a>` : ""}
          ${post.sentiment ? `<span class="tag tag-${esc(post.sentiment)}">${sentimentLabel(post.sentiment)}</span>` : ""}
          ${post.ai_model ? `<span class="tag">🤖 ${esc(post.ai_model)}</span>` : ""}
          ${post.admin_override ? `<span class="tag">✍️ Edytowano ręcznie</span>` : ""}
        </div>

        ${post.message ? `<p class="post-msg" style="font-size:1.05rem;">${esc(post.message)}</p>` : ""}
        ${ext ? `<a class="ext-card" href="${ext}" target="_blank" rel="noopener noreferrer"><strong>${esc(post.external_title || "Zobacz artykuł")}</strong><div class="muted">${esc(ext)}</div></a>` : ""}
        ${thumb ? `<img class="single-post-img" src="${thumb}" alt="Obraz posta" onerror="this.style.display='none'" />` : ""}
        ${post.ai_reasoning ? `<div class="ai-reason">🤖 <strong>Analiza AI (${fmtDate(post.ai_analyzed_at)}):</strong> ${esc(post.ai_reasoning)}</div>` : ""}

        ${matchObj ? `
          <div class="match-card" style="margin-bottom:14px;">
            <div class="match-header">
              <span>🏟️ Powiązany mecz: Kolejka ${matchObj.round} • ${fmtDate(matchObj.match_date)}</span>
              <span>
                <a class="club-link" href="#/klub/${encodeURIComponent(matchObj.home_team)}">${esc(matchObj.home_team)}</a>
                <span class="match-score">${matchObj.home_score !== null ? `${matchObj.home_score} : ${matchObj.away_score}` : "vs"}</span>
                <a class="club-link" href="#/klub/${encodeURIComponent(matchObj.away_team)}">${esc(matchObj.away_team)}</a>
              </span>
            </div>
          </div>` : ""}

        <div class="engage-bar" style="border-top:1px solid var(--border); padding-top:14px;">
          <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;">
            <button class="btn btn-sm like-btn ${myLike ? "liked" : ""}" data-action="like" data-target-type="post" data-target-id="${esc(post.post_id)}">❤️ Polub (${likesCount})</button>
            <span class="muted">Komentarze użytkowników (${state.comments.filter((c) => c.target_type === "post" && c.target_id === post.post_id).length})</span>
          </div>
          <div id="inline-post-comments"></div>
        </div>
      </article>
    </div>
  `;

  renderCommentsTreeInto("inline-post-comments", "post", post.post_id);
}

// ============ EKSTRAKLASA + PROFIL KLUBU ============
function getTeamLast5(teamName) {
  return state.matches
    .filter((m) => m.status === "finished" && m.home_score !== null && m.away_score !== null && (m.home_team === teamName || m.away_team === teamName))
    .sort((a, b) => (a.round - b.round) || (a.match_date || "").localeCompare(b.match_date || ""))
    .slice(-5);
}

function renderLast5Pills(teamName) {
  const last5 = getTeamLast5(teamName);
  if (!last5.length) return `<span class="muted">-</span>`;
  return `<div class="form-pills">` + last5.map((m) => {
    const isHome = m.home_team === teamName;
    const gf = isHome ? m.home_score : m.away_score;
    const ga = isHome ? m.away_score : m.home_score;
    const res = gf > ga ? "W" : (gf === ga ? "D" : "L");
    const sym = res === "W" ? "✓" : (res === "D" ? "–" : "✕");
    const tip = `Kol. ${m.round}: ${m.home_team} ${m.home_score}:${m.away_score} ${m.away_team}`;
    return `<span class="form-dot form-${res}" title="${esc(tip)}">${sym}</span>`;
  }).join("") + `</div>`;
}

function renderEkstraklasa() {
  const ekPosts = state.posts.filter((p) => p.football_league === "Ekstraklasa");

  const enriched = state.teams.map((t) => {
    const tp = ekPosts.filter((p) => p.ekstraklasa_club === t.team_name || (p.ekstraklasa_clubs || []).includes(t.team_name));
    return {
      ...t,
      goal_diff: (t.goals_for || 0) - (t.goals_against || 0),
      mentions: tp.length,
      pos_count: tp.filter((p) => p.sentiment === "pozytywny").length,
      neu_count: tp.filter((p) => p.sentiment === "suchy_fakt").length,
      neg_count: tp.filter((p) => p.sentiment === "negatywny").length,
    };
  });

  const { col, asc } = state.tableSort;
  enriched.sort((a, b) => {
    const va = a[col] ?? 0;
    const vb = b[col] ?? 0;
    if (typeof va === "string") return asc ? va.localeCompare(vb, "pl") : vb.localeCompare(va, "pl");
    return asc ? va - vb : vb - va;
  });

  document.querySelectorAll("#ekstraklasa-table th[data-sort]").forEach((th) => {
    th.classList.remove("sort-active");
    const baseTxt = th.textContent.replace(/ [▲▼]$/, "");
    if (th.dataset.sort === col) {
      th.classList.add("sort-active");
      th.textContent = `${baseTxt} ${asc ? "▲" : "▼"}`;
    } else {
      th.textContent = baseTxt;
    }
  });

  document.querySelector("#ekstraklasa-table tbody").innerHTML = enriched.map((t) => `
    <tr>
      <td>${t.position}</td>
      <td><a class="club-link" href="#/klub/${encodeURIComponent(t.team_name)}">${esc(t.team_name)}</a></td>
      <td>${t.matches_played}</td>
      <td><strong>${t.points}</strong></td>
      <td>${t.wins}</td><td>${t.draws}</td><td>${t.losses}</td>
      <td>${t.goals_for}-${t.goals_against}</td>
      <td>${renderLast5Pills(t.team_name)}</td>
      <td><strong>${t.mentions}</strong></td>
      <td style="color:#6ee7b7">+${t.pos_count}</td>
      <td style="color:#93c5fd">${t.neu_count}</td>
      <td style="color:#fca5a5">-${t.neg_count}</td>
    </tr>
  `).join("");

  renderModalTriggerBar("engage-table_ekstraklasa", "table", "ekstraklasa_table");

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
  if (mode === "with_posts") visibleMatches = state.matches.filter((m) => state.posts.some((p) => p.matched_match_id === m.match_id));
  else if (mode !== "all") visibleMatches = state.matches.filter((m) => String(m.round) === mode);

  document.getElementById("matches-list").innerHTML = visibleMatches.length
    ? visibleMatches.map((m) => buildMatchCardHtml(m)).join("")
    : `<p class="muted">Brak meczów do wyświetlenia dla wybranego filtra.</p>`;
}

function buildMatchCardHtml(m) {
  const mPosts = state.posts.filter((p) => p.matched_match_id === m.match_id);
  const score = m.home_score !== null ? `${m.home_score} : ${m.away_score}` : "vs";
  const likesCount = state.likes.filter((l) => l.target_type === "match" && l.target_id === m.match_id).length;
  const myLike = state.likes.find((l) => l.target_type === "match" && l.target_id === m.match_id && l.user_id === state.user.id);
  const commentsCount = state.comments.filter((c) => c.target_type === "match" && c.target_id === m.match_id).length;

  return `
    <div class="match-card">
      <div class="match-header">
        <span class="muted">Kolejka ${m.round} • ${fmtDate(m.match_date)}</span>
        <span>
          <a class="club-link" href="#/klub/${encodeURIComponent(m.home_team)}">${esc(m.home_team)}</a>
          <span class="match-score">${score}</span>
          <a class="club-link" href="#/klub/${encodeURIComponent(m.away_team)}">${esc(m.away_team)}</a>
        </span>
      </div>
      ${mPosts.length ? `
        <div class="match-posts">
          ${mPosts.map((mp) => `
            <a href="#/post/${encodeURIComponent(mp.post_id)}" class="mini-post">
              <span class="tag tag-${esc(mp.sentiment)}">${sentimentLabel(mp.sentiment)}</span>
              <span style="margin-left:6px;">${esc((mp.message || mp.external_title || "Zobacz wpis").slice(0, 170))}...</span>
              <span class="muted" style="margin-left:6px;">(Otwórz wpis →)</span>
            </a>
          `).join("")}
        </div>` : `<div class="muted" style="margin-top:6px;">Brak przypiętych postów Weszło dla tego meczu.</div>`}
      <div class="engage-bar" style="border-top:1px dashed var(--border);margin-top:10px;padding-top:8px;">
        <button class="btn btn-sm like-btn ${myLike ? "liked" : ""}" data-action="like" data-target-type="match" data-target-id="${esc(m.match_id)}">❤️ Polub (${likesCount})</button>
        <button class="btn btn-sm btn-secondary" data-action="open-comments" data-target-type="match" data-target-id="${esc(m.match_id)}">💬 Komentarze (${commentsCount})</button>
      </div>
    </div>
  `;
}

document.querySelectorAll("#ekstraklasa-table th[data-sort]").forEach((th) => {
  th.addEventListener("click", () => {
    const col = th.dataset.sort;
    if (state.tableSort.col === col) state.tableSort.asc = !state.tableSort.asc;
    else { state.tableSort.col = col; state.tableSort.asc = col === "position" || col === "team_name"; }
    renderEkstraklasa();
  });
});
document.getElementById("match-round-filter").addEventListener("change", renderEkstraklasa);

// ============ PROFIL KLUBU + LAJKI I KOMENTARZE POD WYKRESAMI KLUBOWYMI ============
function renderClubProfile(clubName, subView = "recent") {
  const container = document.getElementById("club-profile-content");
  const team = state.teams.find((t) => t.team_name === clubName);
  const clubPosts = state.posts.filter((p) => p.ekstraklasa_club === clubName || (p.ekstraklasa_clubs || []).includes(clubName));
  const clubMatches = state.matches.filter((m) => m.home_team === clubName || m.away_team === clubName);

  const recentMatches = clubMatches.filter((m) => m.status === "finished").sort((a, b) => (b.round - a.round) || (b.match_date || "").localeCompare(a.match_date || ""));
  const upcomingMatches = clubMatches.filter((m) => m.status !== "finished").sort((a, b) => (a.round - b.round) || (a.match_date || "").localeCompare(b.match_date || ""));

  const pos = clubPosts.filter((p) => p.sentiment === "pozytywny").length;
  const neu = clubPosts.filter((p) => p.sentiment === "suchy_fakt").length;
  const neg = clubPosts.filter((p) => p.sentiment === "negatywny").length;
  const isAdmin = state.profile?.role === "admin";

  const chart1TargetId = `club_sentiment:${clubName}`;
  const chart2TargetId = `club_trend:${clubName}`;

  let bodyHtml = "";
  if (subView === "recent") {
    bodyHtml = recentMatches.length ? `<div class="matches-list">${recentMatches.map(buildMatchCardHtml).join("")}</div>` : `<div class="card muted">Brak rozegranych meczów w bazie.</div>`;
  } else if (subView === "upcoming") {
    bodyHtml = upcomingMatches.length ? `<div class="matches-list">${upcomingMatches.map(buildMatchCardHtml).join("")}</div>` : `<div class="card muted">Brak nadchodzących meczów w bazie.</div>`;
  } else if (subView === "posts") {
    bodyHtml = clubPosts.length ? `<div class="posts-social-grid">${clubPosts.map((p) => buildSocialCardHtml(p, isAdmin)).join("")}</div>` : `<div class="card muted">Brak postów Weszło dla tego klubu.</div>`;
  } else if (subView === "charts") {
    bodyHtml = `
      <div class="charts-grid">
        <div class="card">
          <div class="card-head">
            <h3>Stosunek Weszło do: ${esc(clubName)}</h3>
            <div class="chart-actions">
              <select id="club-chart-type-1" onchange="drawClubCharts('${esc(clubName)}')">
                <option value="doughnut">Pierścieniowy</option>
                <option value="pie">Kołowy</option>
                <option value="bar">Słupkowy</option>
                <option value="hbar">Poziomy</option>
              </select>
              <button class="btn btn-sm btn-secondary" onclick="exportCanvasPng('club-canvas-1', 'Stosunek Weszło do: ${esc(clubName)}', 'weszlo-klub-sentyment.png')">📥 PNG</button>
            </div>
          </div>
          <div class="canvas-wrap"><canvas id="club-canvas-1"></canvas></div>
          <div class="engage-bar" id="engage-club-chart-1"></div>
        </div>
        <div class="card">
          <div class="card-head">
            <h3>Sentyment w kolejnych miesiącach</h3>
            <div class="chart-actions">
              <button class="btn btn-sm btn-secondary" onclick="exportCanvasPng('club-canvas-2', 'Trend sentymentu Weszło: ${esc(clubName)}', 'weszlo-klub-trend.png')">📥 PNG</button>
            </div>
          </div>
          <div class="canvas-wrap"><canvas id="club-canvas-2"></canvas></div>
          <div class="engage-bar" id="engage-club-chart-2"></div>
        </div>
      </div>
    `;
  }

  container.innerHTML = `
    <div style="margin-bottom:14px;">
      <button class="btn btn-sm btn-secondary" onclick="navigate('/ekstraklasa')">← Wróć do tabeli Ekstraklasy</button>
    </div>
    <div class="club-hero">
      <div class="card-head" style="margin-bottom:12px;">
        <div>
          <span class="brand-badge">PROFIL KLUBU EKSTRAKLASY</span>
          <h2 style="margin:4px 0 0; font-size:1.6rem;">${esc(clubName)}</h2>
        </div>
        <div>${renderLast5Pills(clubName)}</div>
      </div>
      <div class="kpi-grid" style="margin-bottom:0;">
        <div class="kpi-box"><div class="kpi-label">Pozycja / Punkty</div><div class="kpi-val">${team ? `${team.position}. miejsce (${team.points} pkt)` : "Brak w tabeli"}</div></div>
        <div class="kpi-box"><div class="kpi-label">Bilans meczów (Z-R-P)</div><div class="kpi-val">${team ? `${team.wins}-${team.draws}-${team.losses}` : "-"}</div></div>
        <div class="kpi-box"><div class="kpi-label">Wzmianki Weszło</div><div class="kpi-val">${clubPosts.length}</div></div>
        <div class="kpi-box"><div class="kpi-label">Sentyment (+ / Fakt / -)</div><div class="kpi-val"><span style="color:#6ee7b7">+${pos}</span> / <span style="color:#93c5fd">${neu}</span> / <span style="color:#fca5a5">-${neg}</span></div></div>
      </div>
    </div>

    <div class="club-tabs">
      <button class="btn ${subView === "recent" ? "btn-primary" : "btn-secondary"}" onclick="navigate('/klub/${encodeURIComponent(clubName)}', { view: 'recent' })">⏮️ Ostatnie mecze (${recentMatches.length})</button>
      <button class="btn ${subView === "upcoming" ? "btn-primary" : "btn-secondary"}" onclick="navigate('/klub/${encodeURIComponent(clubName)}', { view: 'upcoming' })">⏭️ Następne mecze (${upcomingMatches.length})</button>
      <button class="btn ${subView === "posts" ? "btn-primary" : "btn-secondary"}" onclick="navigate('/klub/${encodeURIComponent(clubName)}', { view: 'posts' })">📰 Posty Weszło (${clubPosts.length})</button>
      <button class="btn ${subView === "charts" ? "btn-primary" : "btn-secondary"}" onclick="navigate('/klub/${encodeURIComponent(clubName)}', { view: 'charts' })">📊 Wykresy stosunku</button>
    </div>

    ${bodyHtml}
  `;

  if (subView === "charts") {
    drawClubCharts(clubName);
    renderModalTriggerBar("engage-club-chart-1", "chart", chart1TargetId);
    renderModalTriggerBar("engage-club-chart-2", "chart", chart2TargetId);
  }
}

window.drawClubCharts = (clubName) => {
  const clubPosts = state.posts.filter((p) => p.ekstraklasa_club === clubName || (p.ekstraklasa_clubs || []).includes(clubName));
  const mode1 = document.getElementById("club-chart-type-1")?.value || "doughnut";
  const pos = clubPosts.filter((p) => p.sentiment === "pozytywny").length;
  const neu = clubPosts.filter((p) => p.sentiment === "suchy_fakt").length;
  const neg = clubPosts.filter((p) => p.sentiment === "negatywny").length;

  renderChartToCanvas("club-canvas-1", mode1, {
    labels: ["Pozytywny", "Suchy fakt", "Negatywny"],
    datasets: [{ label: clubName, data: [pos, neu, neg], backgroundColor: ["#10b981", "#3b82f6", "#ef4444"] }],
  });

  const byMonth = {};
  clubPosts.forEach((p) => {
    const m = (p.published_at || "").slice(0, 7) || "Nieznana";
    if (!byMonth[m]) byMonth[m] = { pos: 0, neu: 0, neg: 0 };
    if (p.sentiment === "pozytywny") byMonth[m].pos++;
    else if (p.sentiment === "negatywny") byMonth[m].neg++;
    else byMonth[m].neu++;
  });
  const months = Object.keys(byMonth).sort();
  renderChartToCanvas("club-canvas-2", "bar", {
    labels: months,
    datasets: [
      { label: "Pozytywny", data: months.map((m) => byMonth[m].pos), backgroundColor: "#10b981" },
      { label: "Suchy fakt", data: months.map((m) => byMonth[m].neu), backgroundColor: "#3b82f6" },
      { label: "Negatywny", data: months.map((m) => byMonth[m].neg), backgroundColor: "#ef4444" },
    ],
  });
};

// ============ LAJKI, KOMENTARZE I DELEGACJA ZDARZEŃ ============
function renderModalTriggerBar(containerId, targetType, targetId) {
  const el = document.getElementById(containerId);
  if (!el) return;
  const likesCount = state.likes.filter((l) => l.target_type === targetType && l.target_id === targetId).length;
  const myLike = state.likes.find((l) => l.target_type === targetType && l.target_id === targetId && l.user_id === state.user.id);
  const commentsCount = state.comments.filter((c) => c.target_type === targetType && c.target_id === targetId).length;

  el.innerHTML = `
    <div class="engage-controls">
      <button class="btn btn-sm like-btn ${myLike ? "liked" : ""}" data-action="like" data-target-type="${esc(targetType)}" data-target-id="${esc(targetId)}">❤️ Polub (${likesCount})</button>
      <button class="btn btn-sm btn-secondary" data-action="open-comments" data-target-type="${esc(targetType)}" data-target-id="${esc(targetId)}">💬 Komentarze (${commentsCount})</button>
    </div>
  `;
}

document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const action = btn.dataset.action;

  if (action === "like") {
    toggleLike(btn.dataset.targetType, btn.dataset.targetId);
  } else if (action === "open-comments") {
    openModalRoute(`comments:${btn.dataset.targetType}:${encodeURIComponent(btn.dataset.targetId)}`);
  } else if (action === "share-post") {
    sharePostUrl(btn.dataset.postId);
  } else if (action === "share-chart") {
    const key = btn.dataset.chartKey;
    let club = btn.dataset.club || "";
    if (!club && key === "sentiment") club = document.getElementById("sentiment-club-filter")?.value || "";
    shareChartUrl(key, club);
  }
});

function openCommentsModalUI(targetType, targetId) {
  const titles = { post: "Komentarze do posta", match: "Komentarze do meczu", chart: "Komentarze do wykresu", table: "Komentarze do tabeli Ekstraklasy" };
  document.getElementById("comments-modal-title").textContent = titles[targetType] || "Komentarze";
  document.getElementById("comments-modal-body").innerHTML = `<div id="modal-comments-tree"></div>`;
  renderCommentsTreeInto("modal-comments-tree", targetType, targetId);
  document.getElementById("comments-modal").classList.remove("hidden");
}

function renderCommentsTreeInto(containerId, targetType, targetId) {
  const el = document.getElementById(containerId);
  if (!el) return;
  const targetComments = state.comments.filter((c) => c.target_type === targetType && c.target_id === targetId);
  el.innerHTML = `
    <div class="comments-tree">${targetComments.length ? buildCommentTreeHtml(targetComments, null, targetType, targetId, containerId) : `<p class="muted">Brak komentarzy — bądź pierwszy!</p>`}</div>
    <form class="comment-form" data-target-type="${esc(targetType)}" data-target-id="${esc(targetId)}" data-parent-id="" data-container-id="${esc(containerId)}">
      <input type="text" required placeholder="Napisz komentarz..." />
      <button type="submit" class="btn btn-sm btn-primary">Wyślij</button>
    </form>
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
        ${(c.user_id === state.user.id || isAdmin) ? `<button class="link-btn" style="color:#fca5a5" data-del-comment="${c.id}" data-target-type="${esc(targetType)}" data-target-id="${esc(targetId)}" data-container-id="${esc(containerId)}">Usuń</button>` : ""}
      </div>
      <form class="comment-form hidden" data-target-type="${esc(targetType)}" data-target-id="${esc(targetId)}" data-parent-id="${c.id}" data-container-id="${esc(containerId)}">
        <input type="text" required placeholder="Odpowiedz dla ${esc(c.author_name)}..." />
        <button type="submit" class="btn btn-sm btn-primary">Odpowiedz</button>
      </form>
      ${buildCommentTreeHtml(all, c.id, targetType, targetId, containerId)}
    </div>
  `).join("");
}

document.addEventListener("submit", async (e) => {
  if (!e.target.classList.contains("comment-form")) return;
  e.preventDefault();
  const form = e.target;
  const inp = form.querySelector("input");
  const content = inp.value.trim();
  if (!content) return;
  const targetType = form.dataset.targetType;
  const targetId = form.dataset.targetId;
  const parentId = form.dataset.parentId || null;
  const containerId = form.dataset.containerId;

  const { data } = await sb.from("comments").insert({
    parent_id: parentId,
    target_type: targetType,
    target_id: targetId,
    user_id: state.user.id,
    author_name: state.profile.display_name || state.profile.email,
    content,
  }).select().single();

  if (data) {
    state.comments.push(data);
    renderCommentsTreeInto(containerId, targetType, targetId);
    updateCommentCountersUI(targetType, targetId);
  }
});

document.addEventListener("click", async (e) => {
  const delBtn = e.target.closest("[data-del-comment]");
  if (!delBtn) return;
  const id = delBtn.dataset.delComment;
  await sb.from("comments").delete().eq("id", id);
  state.comments = state.comments.filter((c) => c.id !== id && c.parent_id !== id);
  renderCommentsTreeInto(delBtn.dataset.containerId, delBtn.dataset.targetType, delBtn.dataset.targetId);
  updateCommentCountersUI(delBtn.dataset.targetType, delBtn.dataset.targetId);
});

function updateCommentCountersUI(targetType, targetId) {
  const cnt = state.comments.filter((c) => c.target_type === targetType && c.target_id === targetId).length;
  document.querySelectorAll(`[data-action="open-comments"]`).forEach((btn) => {
    if (btn.dataset.targetType === targetType && btn.dataset.targetId === targetId) {
      btn.textContent = btn.textContent.includes("Komentarze") ? `💬 Komentarze (${cnt})` : `💬 ${cnt}`;
    }
  });
}

async function toggleLike(targetType, targetId) {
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
  const likesCount = state.likes.filter((l) => l.target_type === targetType && l.target_id === targetId).length;
  const nowLiked = !existing;
  document.querySelectorAll(`[data-action="like"]`).forEach((btn) => {
    if (btn.dataset.targetType === targetType && btn.dataset.targetId === targetId) {
      btn.classList.toggle("liked", nowLiked);
      btn.textContent = btn.textContent.includes("Polub") ? (btn.textContent.includes("wykres") ? `❤️ Polub wykres (${likesCount})` : `❤️ Polub (${likesCount})`) : `❤️ ${likesCount}`;
    }
  });
}

// ============ PANEL ADMINA (PULPIT + OSOBNE PODSTRONY) ============
async function callAdminEdge(payload) {
  const { data: { session } } = await sb.auth.getSession();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/admin-users`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, apikey: SUPABASE_ANON_KEY },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function loadAdminData() {
  const [profRes, sessRes, logsRes] = await Promise.all([
    sb.from("profiles").select("*").order("created_at"),
    sb.from("user_sessions").select("*").order("last_seen_at", { ascending: false }).limit(80),
    sb.from("ai_logs").select("*").order("created_at", { ascending: false }).limit(250),
  ]);

  state.profilesList = profRes.data || [];
  state.sessionsList = sessRes.data || [];
  state.aiLogsList = logsRes.data || [];
  renderAdminSubView(parseHash().path);
}

function renderAdminRoute(path) {
  if (!state.profilesList.length && !state.aiLogsList.length) {
    loadAdminData();
    return;
  }
  renderAdminSubView(path);
}

function renderAdminSubView(path) {
  ["admin-home-view", "admin-users-view", "admin-sessions-view", "admin-tags-view", "admin-logs-view"].forEach((id) => {
    document.getElementById(id).classList.add("hidden");
  });

  const totalPosts = state.posts.length;
  const donePosts = state.posts.filter((p) => p.ai_analyzed).length;
  const logs = state.aiLogsList;
  const okLogs = logs.filter((l) => l.status === "ok");
  const avgMs = okLogs.length ? Math.round(okLogs.reduce((s, l) => s + (l.latency_ms || 0), 0) / okLogs.length) : 0;
  const errLogs = logs.filter((l) => l.status !== "ok").length;
  const activeSessions = state.sessionsList.filter((s) => !s.is_revoked && (Date.now() - new Date(s.last_seen_at).getTime()) < 15 * 60 * 1000).length;

  if (path === "/admin" || path === "/admin/") {
    document.getElementById("admin-home-view").classList.remove("hidden");
    document.getElementById("admin-overview-kpis").innerHTML = `
      <div class="kpi-box"><div class="kpi-label">Postęp analizy AI</div><div class="kpi-val">${donePosts} / ${totalPosts} (${totalPosts ? Math.round((donePosts / totalPosts) * 100) : 0}%)</div></div>
      <div class="kpi-box"><div class="kpi-label">Sprawność AI (ostatnie logi)</div><div class="kpi-val">${logs.length ? Math.round((okLogs.length / logs.length) * 100) : 100}% • ${avgMs} ms</div></div>
      <div class="kpi-box"><div class="kpi-label">Użytkownicy / Aktywne sesje</div><div class="kpi-val">${state.profilesList.length} / ${activeSessions}</div></div>
      <div class="kpi-box"><div class="kpi-label">Komentarze / Lajki / Kategorie</div><div class="kpi-val">${state.comments.length} / ${state.likes.length} / ${state.categories.length}</div></div>
      <div class="kpi-box"><div class="kpi-label">Mecze Ekstraklasy w bazie</div><div class="kpi-val">${state.matches.length}</div></div>
    `;
    return;
  }

  if (path === "/admin/uzytkownicy") {
    document.getElementById("admin-users-view").classList.remove("hidden");
    document.querySelector("#admin-users-table tbody").innerHTML = state.profilesList.map((u) => `
      <tr>
        <td><strong>${esc(u.display_name)}</strong><br><span class="muted">${esc(u.email)}</span></td>
        <td>${esc(u.role)}</td>
        <td>${u.is_active ? `<span class="status-ok">Aktywny</span>` : `<span class="status-err">Zablokowany</span>`}</td>
        <td class="muted">${fmtDate(u.created_at)}</td>
        <td style="display:flex;gap:5px;flex-wrap:wrap;">
          <button class="btn btn-sm btn-secondary" onclick="openModalRoute('user:${esc(u.id)}')">Edytuj</button>
          ${u.id !== state.user.id ? `<button class="btn btn-sm btn-danger" onclick="deleteUser('${u.id}','${esc(u.email)}')">Usuń</button>` : ""}
        </td>
      </tr>
    `).join("");
    return;
  }

  if (path === "/admin/sesje") {
    document.getElementById("admin-sessions-view").classList.remove("hidden");
    const profMap = Object.fromEntries(state.profilesList.map((u) => [u.id, u]));
    document.querySelector("#admin-sessions-table tbody").innerHTML = state.sessionsList.map((s) => {
      const u = profMap[s.user_id];
      return `
        <tr>
          <td>${esc(u?.display_name || u?.email || s.user_id)}</td>
          <td style="max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(s.device_info)}">${esc(s.device_info)}</td>
          <td>${fmtDate(s.created_at)}</td>
          <td>${fmtDate(s.last_seen_at)}</td>
          <td>${s.is_revoked ? `<span class="status-err">Zamknięta</span>` : `<span class="status-ok">Aktywna</span>`}</td>
          <td>${!s.is_revoked ? `<button class="btn btn-sm btn-danger" onclick="revokeSession('${s.id}')">Zamknij sesję</button>` : "-"}</td>
        </tr>
      `;
    }).join("");
    return;
  }

  if (path === "/admin/tagi") {
    document.getElementById("admin-tags-view").classList.remove("hidden");
    document.getElementById("admin-categories-list").innerHTML = state.categories.map((c) => `
      <span class="tag">${esc(c.category_type)}: ${esc(c.name)} <button class="link-btn" onclick="deleteCategory(${c.id})">✕</button></span>
    `).join("");
    return;
  }

  if (path === "/admin/logi") {
    document.getElementById("admin-logs-view").classList.remove("hidden");
    document.getElementById("admin-ai-kpis").innerHTML = `
      <div class="kpi-box"><div class="kpi-label">Przeanalizowane posty</div><div class="kpi-val">${donePosts} / ${totalPosts}</div></div>
      <div class="kpi-box"><div class="kpi-label">Śr. czas odpowiedzi AI</div><div class="kpi-val">${avgMs} ms</div></div>
      <div class="kpi-box"><div class="kpi-label">Skuteczność</div><div class="kpi-val">${logs.length ? Math.round((okLogs.length / logs.length) * 100) : 100}%</div></div>
      <div class="kpi-box"><div class="kpi-label">Błędy / Limity</div><div class="kpi-val">${errLogs}</div></div>
    `;
    const filterVal = document.getElementById("admin-logs-filter").value;
    const filteredLogs = logs.filter((l) => filterVal === "all" ? true : (filterVal === "ok" ? l.status === "ok" : l.status !== "ok"));
    document.querySelector("#admin-ai-logs-table tbody").innerHTML = filteredLogs.map((l) => `
      <tr>
        <td>${fmtDate(l.created_at)}</td>
        <td>${esc(l.model)}</td>
        <td class="${l.status === "ok" ? "status-ok" : "status-err"}">${esc(l.status)}</td>
        <td>${l.latency_ms ?? "-"}</td>
        <td>${(l.prompt_tokens || 0) + (l.output_tokens || 0)}</td>
        <td style="max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(l.error_message || "")}">${esc(l.error_message || l.post_id || "")}</td>
      </tr>
    `).join("");
  }
}

document.getElementById("refresh-sessions-btn").addEventListener("click", loadAdminData);
document.getElementById("refresh-logs-btn").addEventListener("click", loadAdminData);
document.getElementById("admin-logs-filter").addEventListener("change", () => renderAdminSubView("/admin/logi"));
window.loadAdminData = loadAdminData;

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

window.deletePost = async (postId, redirectBack = false) => {
  if (!confirm("Na pewno usunąć ten wpis Weszło z bazy?")) return;
  await sb.from("posts").delete().eq("post_id", postId);
  state.posts = state.posts.filter((p) => p.post_id !== postId);
  state.lastBaseViewKey = null;
  if (redirectBack) navigate("/posty");
  else applyRouteFromHash();
};

function openEditTagsUI(postId) {
  const post = state.posts.find((p) => p.post_id === postId);
  if (!post) { closeModalRoute(); return; }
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
}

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

  closeModalRoute();
  await loadAllData();
});

document.getElementById("open-add-user-btn").addEventListener("click", () => openModalRoute("user:new"));

function openUserModalUI(uid) {
  if (uid === "new") {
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
    return;
  }

  const u = state.profilesList.find((x) => x.id === uid);
  if (!u) { closeModalRoute(); return; }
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
}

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
    closeModalRoute();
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

};

initAuth();

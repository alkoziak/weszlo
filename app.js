// === UZUPEŁNIJ PONIŻSZE DANE Z SUPABASE (Project Settings -> API) ===
const SUPABASE_URL = "https://ikuiaqrblmhxerqvefdm.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlrdWlhcXJibG1oeGVycXZlZmRtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY5MTEyODAsImV4cCI6MjExMjQ4NzI4MH0.Hs-gegDr4920GPZlNkYF_cvjLZUVqLH7hCnx7Sx8A_M";
// ===================================================================

let allPosts = [];

function escapeHtml(text) {
  if (!text) return "";
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function safeUrl(url) {
  if (!url) return "";
  return url.startsWith("http://") || url.startsWith("https://") ? url : "";
}

function formatDate(iso) {
  if (!iso) return "Brak daty";
  return new Date(iso).toLocaleString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function renderPosts() {
  const grid = document.getElementById("posts-grid");
  const query = document.getElementById("search-input").value.trim().toLowerCase();
  const typeFilter = document.getElementById("type-filter").value;

  const filtered = allPosts.filter((p) => {
    if (typeFilter !== "all" && p.post_type !== typeFilter) return false;
    if (query) {
      const hay = `${p.message || ""} ${p.external_title || ""}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    grid.innerHTML = `<p class="loading">Brak postów pasujących do filtrów.</p>`;
    return;
  }

  grid.innerHTML = filtered
    .map((post) => {
      const extUrl = safeUrl(post.external_url);
      const fbUrl = safeUrl(post.url);
      const thumb = Array.isArray(post.media_urls) && post.media_urls.length > 0 ? safeUrl(post.media_urls[0]) : "";

      const breakdownEntries = Object.entries(post.reactions_breakdown || {})
        .map(([k, v]) => `${escapeHtml(k)}: ${v}`)
        .join(", ");

      return `
        <article class="post-card">
          <div class="post-header">
            <span>${formatDate(post.published_at)}</span>
            <span class="badge">${escapeHtml(post.post_type)}</span>
          </div>
          ${post.message ? `<p class="post-message">${escapeHtml(post.message)}</p>` : ""}
          ${
            extUrl
              ? `<a class="external-box" href="${extUrl}" target="_blank" rel="noopener noreferrer">
                   <div class="external-title">${escapeHtml(post.external_title || "Zobacz link")}</div>
                   <div class="external-url">${escapeHtml(extUrl)}</div>
                 </a>`
              : ""
          }
          ${
            thumb
              ? `<img class="post-thumb" src="${thumb}" alt="Miniatura posta" loading="lazy" onerror="this.style.display='none'" />`
              : ""
          }
          <div class="post-footer">
            <div class="metrics" title="${breakdownEntries}">
              <span>👍 Reakcje: <strong>${post.reactions_count ?? 0}</strong></span>
              <span>💬 Komentarze: <strong>${post.comments_count ?? 0}</strong></span>
              <span>🔁 Udostępnienia: <strong>${post.shares_count ?? 0}</strong></span>
            </div>
            ${fbUrl ? `<a class="fb-link" href="${fbUrl}" target="_blank" rel="noopener noreferrer">Otwórz na FB →</a>` : ""}
          </div>
        </article>
      `;
    })
    .join("");
}

async function fetchPosts() {
  const pill = document.getElementById("stats-pill");
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/posts?select=*&order=published_at.desc.nullslast&limit=200`,
      {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
      }
    );

    if (!res.ok) throw new Error(`Błąd HTTP ${res.status}`);
    allPosts = await res.json();

    const newestUpdate = allPosts.length
      ? formatDate(allPosts.reduce((a, b) => (a.updated_at > b.updated_at ? a : b)).updated_at)
      : "brak";
    pill.textContent = `Postów: ${allPosts.length} • Ostatnia aktualizacja: ${newestUpdate}`;

    renderPosts();
  } catch (err) {
    console.error(err);
    pill.textContent = "Błąd połączenia";
    document.getElementById("posts-grid").innerHTML =
      `<p class="loading">Nie udało się pobrać danych. Sprawdź klucze w app.js.</p>`;
  }
}

document.getElementById("search-input").addEventListener("input", renderPosts);
document.getElementById("type-filter").addEventListener("change", renderPosts);

fetchPosts();

import { MAX_ENRICH_PER_SEARCH } from "./rest.js";
import { GH_HOURLY_LIMIT } from "./storage.js";

/** Escape text before inserting into HTML to prevent XSS from API strings. */
function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Format large download counts as compact human-readable strings. */
export function formatCount(n) {
  const num = Number(n) || 0;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}

/** Format an ISO date for display, or return a dash when missing. */
function formatDate(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** Build badge HTML chips for an extension. */
function badgeHtml(badges = []) {
  return badges
    .map((b) => `<span class="badge badge--${escapeHtml(b.tone)}">${escapeHtml(b.text)}</span>`)
    .join("");
}

/** Update the header quota meter and estimated searches remaining this hour. */
export function renderQuota(rate) {
  const remaining = rate?.remaining ?? GH_HOURLY_LIMIT;
  const limit = rate?.limit ?? GH_HOURLY_LIMIT;
  const searchesLeft = Math.floor(remaining / MAX_ENRICH_PER_SEARCH);
  const pct = Math.max(0, Math.min(100, (remaining / limit) * 100));

  const countEl = document.getElementById("quota-count");
  const fillEl = document.getElementById("quota-fill");
  const barEl = document.getElementById("quota-bar");
  const metaEl = document.getElementById("quota-meta");
  const quotaEl = document.getElementById("quota");

  countEl.textContent = `${remaining}/${limit}`;
  fillEl.style.width = `${pct}%`;
  barEl.setAttribute("aria-valuenow", String(remaining));
  barEl.setAttribute("aria-valuemax", String(limit));

  const resetText = rate?.resetAt
    ? `Resets ${new Date(rate.resetAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
    : "Hourly GitHub limit";

  metaEl.textContent = `~${searchesLeft} enrich searches left · ${resetText}`;

  quotaEl.classList.toggle("quota--low", remaining <= 15);
  quotaEl.classList.toggle("quota--empty", remaining <= 0);
}

/** Show a short status message above the listings grid. */
export function renderStatus(message, tone = "info") {
  const el = document.getElementById("status");
  el.textContent = message || "";
  el.dataset.tone = tone;
}

/** Render the 3-column extension card grid from the current result list. */
export function renderListings(extensions, { compareIds = new Set() } = {}) {
  const root = document.getElementById("listings");

  if (!extensions.length) {
    root.innerHTML = `<p class="empty">No extensions found. Try another keyword or category.</p>`;
    return;
  }

  root.innerHTML = extensions
    .map((ext) => {
      const selected = compareIds.has(ext.id);
      const rating = ext.averageRating != null ? `★ ${ext.averageRating.toFixed(1)}` : "★ —";
      const icon = ext.icon || "assets/icon.png";

      return `
        <article class="extension-card" data-id="${escapeHtml(ext.id)}" tabindex="0">
          <img class="extension-card__icon" src="${escapeHtml(icon)}" alt="" width="48" height="48" loading="lazy">
          <div class="extension-card__body">
            <h2 class="extension-card__name">${escapeHtml(ext.displayName)}</h2>
            <p class="extension-card__meta mono">${escapeHtml(ext.namespace)}.${escapeHtml(ext.name)} · v${escapeHtml(ext.version)}</p>
            <p class="extension-card__desc">${escapeHtml(ext.description)}</p>
            <div class="extension-card__stats">
              <span>↓ ${formatCount(ext.downloadCount)}</span>
              <span>${rating}</span>
              ${badgeHtml(ext.badges)}
            </div>
            <div class="extension-card__actions">
              <button type="button" class="btn-ghost btn-small" data-action="details">Details</button>
              <button type="button" class="btn-small ${selected ? "is-selected" : ""}" data-action="compare">
                ${selected ? "Selected" : "Compare"}
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join("");
}

/** Fill the detail modal with expanded VSX + GitHub metrics for one extension. */
export function renderDetail(ext) {
  const panel = document.getElementById("detail-panel");
  const gh = ext.github;
  const icon = ext.icon || "assets/icon.png";

  panel.innerHTML = `
    <button type="button" class="modal__close" data-close aria-label="Close">&times;</button>
    <header class="detail-header">
      <img src="${escapeHtml(icon)}" alt="" width="64" height="64">
      <div>
        <h2>${escapeHtml(ext.displayName)}</h2>
        <p class="mono">${escapeHtml(ext.namespace)}.${escapeHtml(ext.name)} · v${escapeHtml(ext.version)}</p>
        <div class="extension-card__stats">${badgeHtml(ext.badges)}</div>
      </div>
    </header>
    <p>${escapeHtml(ext.description)}</p>
    <dl class="detail-grid">
      <div><dt>Downloads</dt><dd>${formatCount(ext.downloadCount)}</dd></div>
      <div><dt>Rating</dt><dd>${ext.averageRating != null ? ext.averageRating.toFixed(1) : "—"}</dd></div>
      <div><dt>Updated</dt><dd>${formatDate(ext.timestamp)}</dd></div>
      <div><dt>Health</dt><dd>${escapeHtml(ext.health?.label || "Unknown")}</dd></div>
      <div><dt>Stars</dt><dd>${gh ? formatCount(gh.stargazers_count) : "—"}</dd></div>
      <div><dt>Forks</dt><dd>${gh ? formatCount(gh.forks_count) : "—"}</dd></div>
      <div><dt>Open issues</dt><dd>${gh ? formatCount(gh.open_issues_count) : "—"}</dd></div>
      <div><dt>Last push</dt><dd>${gh ? formatDate(gh.pushed_at) : "—"}</dd></div>
      <div><dt>License</dt><dd>${escapeHtml(gh?.license || "—")}</dd></div>
      <div><dt>Archived</dt><dd>${gh ? (gh.archived ? "Yes" : "No") : "—"}</dd></div>
    </dl>
    <div class="detail-links">
      ${gh?.html_url ? `<a href="${escapeHtml(gh.html_url)}" target="_blank" rel="noopener">GitHub repo</a>` : "<span class='muted'>No GitHub repo linked</span>"}
      <a href="https://open-vsx.org/extension/${escapeHtml(ext.namespace)}/${escapeHtml(ext.name)}" target="_blank" rel="noopener">Open VSX page</a>
    </div>
  `;
}

/** Render the floating compare tray with selected extension chips. */
export function renderCompareTray(selected) {
  const tray = document.getElementById("compare-tray");
  const items = document.getElementById("compare-items");
  const count = document.getElementById("compare-count");
  const openBtn = document.getElementById("compare-open");

  count.textContent = String(selected.length);
  openBtn.disabled = selected.length !== 2;
  tray.hidden = selected.length === 0;

  items.innerHTML = selected
    .map(
      (ext) => `
      <span class="compare-chip">
        ${escapeHtml(ext.displayName)}
        <button type="button" data-remove="${escapeHtml(ext.id)}" aria-label="Remove">&times;</button>
      </span>`
    )
    .join("");
}

/** Render a side-by-side comparison of two extensions inside the compare modal. */
export function renderCompare(a, b) {
  const panel = document.getElementById("compare-panel");

  /** Build one column of the compare grid for a single extension. */
  function column(ext) {
    const gh = ext.github;
    return `
      <section class="compare-col">
        <h2>${escapeHtml(ext.displayName)}</h2>
        <p class="mono">${escapeHtml(ext.id)}</p>
        <div class="extension-card__stats">${badgeHtml(ext.badges)}</div>
        <p>${escapeHtml(ext.description)}</p>
        <ul class="compare-list">
          <li><span>Downloads</span><strong>${formatCount(ext.downloadCount)}</strong></li>
          <li><span>Rating</span><strong>${ext.averageRating != null ? ext.averageRating.toFixed(1) : "—"}</strong></li>
          <li><span>Health</span><strong>${escapeHtml(ext.health?.label || "Unknown")}</strong></li>
          <li><span>Stars</span><strong>${gh ? formatCount(gh.stargazers_count) : "—"}</strong></li>
          <li><span>Forks</span><strong>${gh ? formatCount(gh.forks_count) : "—"}</strong></li>
          <li><span>Issues</span><strong>${gh ? formatCount(gh.open_issues_count) : "—"}</strong></li>
          <li><span>Last push</span><strong>${gh ? formatDate(gh.pushed_at) : "—"}</strong></li>
          <li><span>License</span><strong>${escapeHtml(gh?.license || "—")}</strong></li>
        </ul>
      </section>
    `;
  }

  panel.innerHTML = `
    <button type="button" class="modal__close" data-close aria-label="Close">&times;</button>
    <div class="compare-grid">${column(a)}${column(b)}</div>
  `;
}

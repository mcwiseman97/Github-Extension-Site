import { MAX_GITHUB_LOOKUPS_PER_SEARCH } from "./rest.js";
import { GITHUB_CALLS_PER_HOUR } from "./storage.js";

/** Escape text before inserting into HTML so API strings can't break the page. */
function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Format large download counts as short readable strings. */
export function formatCount(count) {
  const num = Number(count) || 0;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}

/** Format a date for display, or return a dash when missing. */
function formatDate(dateValue) {
  if (!dateValue) return "—";
  return new Date(dateValue).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** Turn badge data into HTML chips. */
function badgeHtml(badges = []) {
  return badges
    .map(
      (badge) =>
        `<span class="badge badge--${escapeHtml(badge.tone)}">${escapeHtml(badge.text)}</span>`
    )
    .join("");
}

/** Update the header quota meter and estimated searches left this hour. */
export function renderQuota(rateLimit) {
  const remaining = rateLimit?.remaining ?? GITHUB_CALLS_PER_HOUR;
  const limit = rateLimit?.limit ?? GITHUB_CALLS_PER_HOUR;
  const searchesLeft = Math.floor(remaining / MAX_GITHUB_LOOKUPS_PER_SEARCH);
  const percentFull = Math.max(0, Math.min(100, (remaining / limit) * 100));

  const countEl = document.getElementById("quota-count");
  const fillEl = document.getElementById("quota-fill");
  const barEl = document.getElementById("quota-bar");
  const metaEl = document.getElementById("quota-meta");
  const quotaEl = document.getElementById("quota");

  countEl.textContent = `${remaining}/${limit}`;
  fillEl.style.width = `${percentFull}%`;
  barEl.setAttribute("aria-valuenow", String(remaining));
  barEl.setAttribute("aria-valuemax", String(limit));

  const resetText = rateLimit?.resetAt
    ? `Resets ${new Date(rateLimit.resetAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
    : "Hourly GitHub limit";

  metaEl.textContent = `~${searchesLeft} enrich searches left · ${resetText}`;

  quotaEl.classList.toggle("quota--low", remaining <= 15);
  quotaEl.classList.toggle("quota--empty", remaining <= 0);
}

/** Show a short status message above the listings grid. */
export function renderStatus(message, tone = "info") {
  const statusEl = document.getElementById("status");
  statusEl.textContent = message || "";
  statusEl.dataset.tone = tone;
}

/** Draw the extension card grid from the current result list. */
export function renderListings(extensions, { compareIds = new Set() } = {}) {
  const root = document.getElementById("listings");

  if (!extensions.length) {
    root.innerHTML = `<p class="empty">No extensions found. Try another keyword or category.</p>`;
    return;
  }

  root.innerHTML = extensions
    .map((extension) => {
      const selected = compareIds.has(extension.id);
      const rating =
        extension.averageRating != null
          ? `★ ${extension.averageRating.toFixed(1)}`
          : "★ —";
      const icon = extension.icon || "assets/icon.png";

      return `
        <article class="extension-card" data-id="${escapeHtml(extension.id)}" tabindex="0">
          <img class="extension-card__icon" src="${escapeHtml(icon)}" alt="" width="48" height="48" loading="lazy">
          <div class="extension-card__body">
            <h2 class="extension-card__name">${escapeHtml(extension.displayName)}</h2>
            <p class="extension-card__meta mono">${escapeHtml(extension.namespace)}.${escapeHtml(extension.name)} · v${escapeHtml(extension.version)}</p>
            <p class="extension-card__desc">${escapeHtml(extension.description)}</p>
            <div class="extension-card__stats">
              <span>↓ ${formatCount(extension.downloadCount)}</span>
              <span>${rating}</span>
              ${badgeHtml(extension.badges)}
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

/** Fill the detail modal with Open VSX + GitHub info for one extension. */
export function renderDetail(extension) {
  const panel = document.getElementById("detail-panel");
  const github = extension.github;
  const icon = extension.icon || "assets/icon.png";

  panel.innerHTML = `
    <button type="button" class="modal__close" data-close aria-label="Close">&times;</button>
    <header class="detail-header">
      <img src="${escapeHtml(icon)}" alt="" width="64" height="64">
      <div>
        <h2>${escapeHtml(extension.displayName)}</h2>
        <p class="mono">${escapeHtml(extension.namespace)}.${escapeHtml(extension.name)} · v${escapeHtml(extension.version)}</p>
        <div class="extension-card__stats">${badgeHtml(extension.badges)}</div>
      </div>
    </header>
    <p>${escapeHtml(extension.description)}</p>
    <dl class="detail-grid">
      <div><dt>Downloads</dt><dd>${formatCount(extension.downloadCount)}</dd></div>
      <div><dt>Rating</dt><dd>${extension.averageRating != null ? extension.averageRating.toFixed(1) : "—"}</dd></div>
      <div><dt>Updated</dt><dd>${formatDate(extension.timestamp)}</dd></div>
      <div><dt>Health</dt><dd>${escapeHtml(extension.health?.label || "Unknown")}</dd></div>
      <div><dt>Stars</dt><dd>${github ? formatCount(github.stargazers_count) : "—"}</dd></div>
      <div><dt>Forks</dt><dd>${github ? formatCount(github.forks_count) : "—"}</dd></div>
      <div><dt>Open issues</dt><dd>${github ? formatCount(github.open_issues_count) : "—"}</dd></div>
      <div><dt>Last push</dt><dd>${github ? formatDate(github.pushed_at) : "—"}</dd></div>
      <div><dt>License</dt><dd>${escapeHtml(github?.license || "—")}</dd></div>
      <div><dt>Archived</dt><dd>${github ? (github.archived ? "Yes" : "No") : "—"}</dd></div>
    </dl>
    <div class="detail-links">
      ${github?.html_url ? `<a href="${escapeHtml(github.html_url)}" target="_blank" rel="noopener">GitHub repo</a>` : "<span class='muted'>No GitHub repo linked</span>"}
      <a href="https://open-vsx.org/extension/${escapeHtml(extension.namespace)}/${escapeHtml(extension.name)}" target="_blank" rel="noopener">Open VSX page</a>
    </div>
  `;
}

/** Draw the floating compare tray with the selected extensions. */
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
      (extension) => `
      <span class="compare-chip">
        ${escapeHtml(extension.displayName)}
        <button type="button" data-remove="${escapeHtml(extension.id)}" aria-label="Remove">&times;</button>
      </span>`
    )
    .join("");
}

/** Draw a side-by-side comparison of two extensions. */
export function renderCompare(left, right) {
  const panel = document.getElementById("compare-panel");

  /** Build one column of the compare grid for a single extension. */
  function column(extension) {
    const github = extension.github;
    return `
      <section class="compare-col">
        <h2>${escapeHtml(extension.displayName)}</h2>
        <p class="mono">${escapeHtml(extension.id)}</p>
        <div class="extension-card__stats">${badgeHtml(extension.badges)}</div>
        <p>${escapeHtml(extension.description)}</p>
        <ul class="compare-list">
          <li><span>Downloads</span><strong>${formatCount(extension.downloadCount)}</strong></li>
          <li><span>Rating</span><strong>${extension.averageRating != null ? extension.averageRating.toFixed(1) : "—"}</strong></li>
          <li><span>Health</span><strong>${escapeHtml(extension.health?.label || "Unknown")}</strong></li>
          <li><span>Stars</span><strong>${github ? formatCount(github.stargazers_count) : "—"}</strong></li>
          <li><span>Forks</span><strong>${github ? formatCount(github.forks_count) : "—"}</strong></li>
          <li><span>Issues</span><strong>${github ? formatCount(github.open_issues_count) : "—"}</strong></li>
          <li><span>Last push</span><strong>${github ? formatDate(github.pushed_at) : "—"}</strong></li>
          <li><span>License</span><strong>${escapeHtml(github?.license || "—")}</strong></li>
        </ul>
      </section>
    `;
  }

  panel.innerHTML = `
    <button type="button" class="modal__close" data-close aria-label="Close">&times;</button>
    <div class="compare-grid">${column(left)}${column(right)}</div>
  `;
}

import { maxLookupsPerSearch } from "./rest.js";
import { callsPerHour } from "./storage.js";

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatCount(count) {
  const num = Number(count) || 0;
  if (num >= 1000000) return (num / 1000000).toFixed(1) + "M";
  if (num >= 1000) return (num / 1000).toFixed(1) + "K";
  return String(num);
}

function formatDate(dateValue) {
  if (!dateValue) return "—";
  return new Date(dateValue).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function badgeHtml(badges) {
  return (badges || [])
    .map(function (badge) {
      return (
        '<span class="badge badge-' +
        escapeHtml(badge.tone) +
        '">' +
        escapeHtml(badge.text) +
        "</span>"
      );
    })
    .join("");
}

function packageLine(extension) {
  return (
    escapeHtml(extension.namespace) +
    "." +
    escapeHtml(extension.name) +
    " · v" +
    escapeHtml(extension.version)
  );
}

function detailRow(label, value) {
  return "<div><dt>" + label + "</dt><dd>" + value + "</dd></div>";
}

function compareRow(label, value) {
  return "<li><span>" + label + "</span><strong>" + value + "</strong></li>";
}

function githubOrDash(github, formatter) {
  return github ? formatter(github) : "—";
}

export function renderQuota(rateLimit) {
  const remaining =
    rateLimit && rateLimit.remaining != null ? rateLimit.remaining : callsPerHour;
  const limit = rateLimit && rateLimit.limit != null ? rateLimit.limit : callsPerHour;
  const searchesLeft =
    remaining <= 0 ? 0 : Math.ceil(remaining / maxLookupsPerSearch);
  const percentFull = Math.max(0, Math.min(100, (remaining / limit) * 100));

  document.getElementById("quota-count").textContent = remaining + "/" + limit;
  document.getElementById("quota-fill").style.width = percentFull + "%";

  const barEl = document.getElementById("quota-bar");
  barEl.setAttribute("aria-valuenow", String(remaining));
  barEl.setAttribute("aria-valuemax", String(limit));

  let resetText = "resets each hour";
  if (rateLimit && rateLimit.resetAt) {
    resetText =
      "resets at " +
      new Date(rateLimit.resetAt).toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      });
  }

  document.getElementById("quota-meta").textContent =
    "About " + searchesLeft + " searches left, " + resetText;

  const quotaEl = document.getElementById("quota");
  quotaEl.classList.toggle("quota-low", remaining <= 15);
  quotaEl.classList.toggle("quota-empty", remaining <= 0);
}

export function renderStatus(message, tone) {
  const statusEl = document.getElementById("status");
  statusEl.textContent = message || "";
  statusEl.dataset.tone = tone || "info";
}

export function renderListings(extensions, options) {
  const root = document.getElementById("listings");
  const compareIds = (options && options.compareIds) || new Set();

  if (!extensions.length) {
    root.innerHTML =
      '<p class="empty">No extensions found. Try another keyword or category.</p>';
    return;
  }

  let html = "";
  for (let i = 0; i < extensions.length; i++) {
    const extension = extensions[i];
    const selected = compareIds.has(extension.id);
    const rating =
      extension.averageRating != null
        ? "★ " + extension.averageRating.toFixed(1)
        : "★ —";
    const icon = extension.icon || "assets/icon.png";

    html +=
      '<article class="extension-card" data-id="' +
      escapeHtml(extension.id) +
      '" tabindex="0">' +
      '<img class="card-icon" src="' +
      escapeHtml(icon) +
      '" alt="" width="48" height="48" loading="lazy">' +
      '<div class="card-body">' +
      '<h2 class="card-name">' +
      escapeHtml(extension.displayName) +
      "</h2>" +
      '<p class="card-meta mono">' +
      packageLine(extension) +
      "</p>" +
      '<p class="card-desc">' +
      escapeHtml(extension.description) +
      "</p>" +
      '<div class="card-stats"><span>↓ ' +
      formatCount(extension.downloadCount) +
      "</span><span>" +
      rating +
      "</span>" +
      badgeHtml(extension.badges) +
      "</div>" +
      '<div class="card-actions">' +
      '<button type="button" class="btn-ghost btn-small" data-action="details">Details</button>' +
      '<button type="button" class="btn-small ' +
      (selected ? "is-selected" : "") +
      '" data-action="compare">' +
      (selected ? "Selected" : "Compare") +
      "</button></div></div></article>";
  }

  root.innerHTML = html;
}

export function renderDetail(extension) {
  const github = extension.github;
  const icon = extension.icon || "assets/icon.png";
  const rating =
    extension.averageRating != null ? extension.averageRating.toFixed(1) : "—";
  const healthLabel =
    (extension.health && extension.health.label) || "Unknown";

  const githubLink =
    github && github.html_url
      ? '<a href="' +
        escapeHtml(github.html_url) +
        '" target="_blank" rel="noopener">GitHub repo</a>'
      : "<span class='muted'>No GitHub repo linked</span>";

  document.getElementById("detail-panel").innerHTML =
    '<button type="button" class="modal-close" data-close aria-label="Close">&times;</button>' +
    '<header class="detail-header">' +
    '<img src="' +
    escapeHtml(icon) +
    '" alt="" width="64" height="64"><div>' +
    "<h2>" +
    escapeHtml(extension.displayName) +
    '</h2><p class="mono">' +
    packageLine(extension) +
    '</p><div class="card-stats">' +
    badgeHtml(extension.badges) +
    "</div></div></header><p>" +
    escapeHtml(extension.description) +
    '</p><dl class="detail-grid">' +
    detailRow("Downloads", formatCount(extension.downloadCount)) +
    detailRow("Rating", rating) +
    detailRow("Updated", formatDate(extension.timestamp)) +
    detailRow("Health", escapeHtml(healthLabel)) +
    detailRow("Stars", githubOrDash(github, function (g) {
      return formatCount(g.stargazers_count);
    })) +
    detailRow("Forks", githubOrDash(github, function (g) {
      return formatCount(g.forks_count);
    })) +
    detailRow("Open issues", githubOrDash(github, function (g) {
      return formatCount(g.open_issues_count);
    })) +
    detailRow("Last push", githubOrDash(github, function (g) {
      return formatDate(g.pushed_at);
    })) +
    detailRow("License", escapeHtml((github && github.license) || "—")) +
    detailRow("Archived", github ? (github.archived ? "Yes" : "No") : "—") +
    '</dl><div class="detail-links">' +
    githubLink +
    '<a href="https://open-vsx.org/extension/' +
    escapeHtml(extension.namespace) +
    "/" +
    escapeHtml(extension.name) +
    '" target="_blank" rel="noopener">Open VSX page</a></div>';
}

export function renderCompareTray(selected) {
  const tray = document.getElementById("compare-tray");
  document.getElementById("compare-count").textContent = String(selected.length);
  document.getElementById("compare-open").disabled = selected.length !== 2;
  tray.hidden = selected.length === 0;

  let html = "";
  for (let i = 0; i < selected.length; i++) {
    const extension = selected[i];
    html +=
      '<span class="compare-chip">' +
      escapeHtml(extension.displayName) +
      '<button type="button" data-remove="' +
      escapeHtml(extension.id) +
      '" aria-label="Remove">&times;</button></span>';
  }
  document.getElementById("compare-items").innerHTML = html;
}

export function renderCompare(left, right) {
  function column(extension) {
    const github = extension.github;
    const rating =
      extension.averageRating != null
        ? extension.averageRating.toFixed(1)
        : "—";
    const healthLabel =
      (extension.health && extension.health.label) || "Unknown";

    return (
      '<section class="compare-col"><h2>' +
      escapeHtml(extension.displayName) +
      '</h2><p class="mono">' +
      escapeHtml(extension.id) +
      '</p><div class="card-stats">' +
      badgeHtml(extension.badges) +
      "</div><p>" +
      escapeHtml(extension.description) +
      '</p><ul class="compare-list">' +
      compareRow("Downloads", formatCount(extension.downloadCount)) +
      compareRow("Rating", rating) +
      compareRow("Health", escapeHtml(healthLabel)) +
      compareRow(
        "Stars",
        githubOrDash(github, function (g) {
          return formatCount(g.stargazers_count);
        })
      ) +
      compareRow(
        "Forks",
        githubOrDash(github, function (g) {
          return formatCount(g.forks_count);
        })
      ) +
      compareRow(
        "Issues",
        githubOrDash(github, function (g) {
          return formatCount(g.open_issues_count);
        })
      ) +
      compareRow(
        "Last push",
        githubOrDash(github, function (g) {
          return formatDate(g.pushed_at);
        })
      ) +
      compareRow("License", escapeHtml((github && github.license) || "—")) +
      "</ul></section>"
    );
  }

  document.getElementById("compare-panel").innerHTML =
    '<button type="button" class="modal-close" data-close aria-label="Close">&times;</button>' +
    '<div class="compare-grid">' +
    column(left) +
    column(right) +
    "</div>";
}

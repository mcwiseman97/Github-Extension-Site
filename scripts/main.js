import { searchExtensions } from "./vsx.js";
import {
  addGithubDetails,
  checkRateLimit,
  MAX_GITHUB_LOOKUPS_PER_SEARCH,
} from "./rest.js";
import { getRateLimit } from "./storage.js";
import {
  renderQuota,
  renderStatus,
  renderListings,
  renderDetail,
  renderCompareTray,
  renderCompare,
} from "./render.js";

const state = {
  query: "",
  category: "",
  sort: "relevance",
  extensions: [],
  compare: [],
  loading: false,
};

/** Map UI sort choices to Open VSX sort params and/or a local reorder function. */
function getSortOptions(sort) {
  switch (sort) {
    case "downloads-desc":
      return { api: { sortBy: "downloadCount", sortOrder: "desc" }, local: null };
    case "downloads-asc":
      return { api: { sortBy: "downloadCount", sortOrder: "asc" }, local: null };
    case "rating-desc":
      return { api: { sortBy: "rating", sortOrder: "desc" }, local: null };
    case "name-asc":
      return {
        api: { sortBy: "relevance", sortOrder: "desc" },
        local: (a, b) => a.displayName.localeCompare(b.displayName),
      };
    case "name-desc":
      return {
        api: { sortBy: "relevance", sortOrder: "desc" },
        local: (a, b) => b.displayName.localeCompare(a.displayName),
      };
    case "health-desc":
      return {
        api: { sortBy: "relevance", sortOrder: "desc" },
        local: (a, b) => (b.health?.score || 0) - (a.health?.score || 0),
      };
    default:
      return { api: { sortBy: "relevance", sortOrder: "desc" }, local: null };
  }
}

/** Pick a local reorder function so sort changes can reshuffle without a new search. */
function localSortFn(sort) {
  switch (sort) {
    case "downloads-desc":
      return (a, b) => (b.downloadCount || 0) - (a.downloadCount || 0);
    case "downloads-asc":
      return (a, b) => (a.downloadCount || 0) - (b.downloadCount || 0);
    case "rating-desc":
      return (a, b) => (b.averageRating || 0) - (a.averageRating || 0);
    case "name-asc":
      return (a, b) => a.displayName.localeCompare(b.displayName);
    case "name-desc":
      return (a, b) => b.displayName.localeCompare(a.displayName);
    case "health-desc":
      return (a, b) => (b.health?.score || 0) - (a.health?.score || 0);
    default:
      return null;
  }
}

/** Reorder the current result list using the active local sort. */
function sortCurrentResults(list) {
  const compare = localSortFn(state.sort) || getSortOptions(state.sort).local;
  if (!compare) return list;
  return [...list].sort(compare);
}

/** Find an extension in the current results by id. */
function findExtension(id) {
  return state.extensions.find((extension) => extension.id === id);
}

/** Refresh the listings and compare tray from current state. */
function updateScreen() {
  const compareIds = new Set(state.compare.map((extension) => extension.id));
  renderListings(sortCurrentResults(state.extensions), { compareIds });
  renderCompareTray(state.compare);
}

/** Search Open VSX, add GitHub info (from cache when possible), then show results. */
async function runSearch() {
  if (state.loading) return;

  const rateLimit = getRateLimit();
  if (rateLimit.remaining <= 0) {
    renderStatus(
      "GitHub hourly limit reached. Cached health data still works; try again after reset.",
      "warn"
    );
  }

  state.loading = true;
  document.getElementById("search-btn").disabled = true;
  renderStatus("Searching Open VSX…", "info");
  document.getElementById("listings").innerHTML = `<p class="empty">Loading extensions…</p>`;

  try {
    const { api } = getSortOptions(state.sort);
    const { extensions, totalSize } = await searchExtensions({
      query: state.query,
      category: state.category,
      size: 18,
      ...api,
    });

    renderStatus(
      `Enriching up to ${MAX_GITHUB_LOOKUPS_PER_SEARCH} repos with GitHub (cache skips repeats for 24h)…`,
      "info"
    );

    const { extensions: withGithub, freshLookups } = await addGithubDetails(extensions, {
      maxLookups: Math.min(MAX_GITHUB_LOOKUPS_PER_SEARCH, Math.max(0, getRateLimit().remaining)),
      onRateLimitChange: renderQuota,
    });

    state.extensions = withGithub;
    updateScreen();
    renderQuota(getRateLimit());

    const pending = withGithub.filter((extension) => extension.health?.label === "Pending").length;
    renderStatus(
      `Showing ${withGithub.length} of ${totalSize} · ${freshLookups} GitHub calls this search` +
        (pending ? ` · ${pending} pending (quota/cache)` : ""),
      "info"
    );
  } catch (error) {
    console.error(error);
    state.extensions = [];
    updateScreen();
    renderStatus(error.message || "Search failed.", "error");
  } finally {
    state.loading = false;
    document.getElementById("search-btn").disabled = false;
  }
}

/** Add or remove an extension from the compare tray (max 2). */
function toggleCompare(extension) {
  const alreadyIn = state.compare.find((item) => item.id === extension.id);
  if (alreadyIn) {
    state.compare = state.compare.filter((item) => item.id !== extension.id);
  } else if (state.compare.length < 2) {
    state.compare = [...state.compare, extension];
  } else {
    renderStatus("Compare is limited to 2 extensions. Clear one first.", "warn");
    return;
  }
  updateScreen();
}

/** Open the detail modal for one extension. */
function openDetails(extension) {
  renderDetail(extension);
  document.getElementById("detail-modal").showModal();
}

/** Open the side-by-side compare modal when two extensions are selected. */
function openCompare() {
  if (state.compare.length !== 2) return;
  renderCompare(state.compare[0], state.compare[1]);
  document.getElementById("compare-modal").showModal();
}

/** Hook up search, filters, sort, listings, and modals. */
function setupControls() {
  document.getElementById("search-form").addEventListener("submit", (event) => {
    event.preventDefault();
    state.query = document.getElementById("search-input").value.trim();
    runSearch();
  });

  document.getElementById("filters").addEventListener("click", (event) => {
    const button = event.target.closest(".filter");
    if (!button) return;

    document.querySelectorAll(".filter").forEach((el) => el.classList.remove("is-active"));
    button.classList.add("is-active");
    state.category = button.dataset.category || "";
    renderStatus(
      `Category set to “${button.textContent.trim()}” — press Search to apply (saves API usage).`,
      "info"
    );
  });

  document.getElementById("sort-select").addEventListener("change", (event) => {
    state.sort = event.target.value;
    // Reorder the current page locally — no Open VSX / GitHub calls.
    updateScreen();
    renderStatus(
      `Sort set to “${event.target.selectedOptions[0].text}” on current results. Press Search to fetch a fresh sorted page.`,
      "info"
    );
  });

  document.getElementById("listings").addEventListener("click", (event) => {
    const card = event.target.closest(".extension-card");
    if (!card) return;
    const extension = findExtension(card.dataset.id);
    if (!extension) return;

    const action = event.target.closest("[data-action]")?.dataset.action;
    if (action === "compare") {
      toggleCompare(extension);
      return;
    }
    openDetails(extension);
  });

  document.getElementById("listings").addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const card = event.target.closest(".extension-card");
    if (!card) return;
    event.preventDefault();
    const extension = findExtension(card.dataset.id);
    if (extension) openDetails(extension);
  });

  document.getElementById("compare-open").addEventListener("click", openCompare);
  document.getElementById("compare-clear").addEventListener("click", () => {
    state.compare = [];
    updateScreen();
  });

  document.getElementById("compare-items").addEventListener("click", (event) => {
    const id = event.target.closest("[data-remove]")?.dataset.remove;
    if (!id) return;
    state.compare = state.compare.filter((item) => item.id !== id);
    updateScreen();
  });

  for (const id of ["detail-modal", "compare-modal"]) {
    const modal = document.getElementById(id);
    modal.addEventListener("click", (event) => {
      if (event.target === modal || event.target.closest("[data-close]")) {
        modal.close();
      }
    });
  }
}

/** Start the app: show the quota meter and wait for Search before spending API calls. */
async function init() {
  setupControls();
  renderQuota(getRateLimit());
  await checkRateLimit();
  renderQuota(getRateLimit());

  state.sort = "relevance";
  document.getElementById("sort-select").value = "relevance";
  renderStatus("Pick a category/sort if you want, then press Search.", "info");
  document.getElementById("listings").innerHTML =
    `<p class="empty">Choose filters and press Search to load extensions.</p>`;
}

init();

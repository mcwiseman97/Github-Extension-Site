import { searchExtensions } from "./vsx.js";
import {
  enrichWithGithub,
  refreshRateLimit,
  MAX_ENRICH_PER_SEARCH,
} from "./rest.js";
import { getRateState } from "./storage.js";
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

/** Map UI sort values to Open VSX sort params and/or client-side comparators. */
function resolveSort(sort) {
  switch (sort) {
    case "downloads-desc":
      return { api: { sortBy: "downloadCount", sortOrder: "desc" }, client: null };
    case "downloads-asc":
      return { api: { sortBy: "downloadCount", sortOrder: "asc" }, client: null };
    case "rating-desc":
      return { api: { sortBy: "rating", sortOrder: "desc" }, client: null };
    case "name-asc":
      return {
        api: { sortBy: "relevance", sortOrder: "desc" },
        client: (a, b) => a.displayName.localeCompare(b.displayName),
      };
    case "name-desc":
      return {
        api: { sortBy: "relevance", sortOrder: "desc" },
        client: (a, b) => b.displayName.localeCompare(a.displayName),
      };
    case "health-desc":
      return {
        api: { sortBy: "relevance", sortOrder: "desc" },
        client: (a, b) => (b.health?.score || 0) - (a.health?.score || 0),
      };
    default:
      return { api: { sortBy: "relevance", sortOrder: "desc" }, client: null };
  }
}

/** Build a client-side comparator so sort changes can reorder results without an API call. */
function clientComparator(sort) {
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

/** Apply the active client-side sort comparator to the in-memory result list. */
function applyClientSort(list) {
  const compare = clientComparator(state.sort) || resolveSort(state.sort).client;
  if (!compare) return list;
  return [...list].sort(compare);
}

/** Find an extension in the current results by id. */
function findById(id) {
  return state.extensions.find((ext) => ext.id === id);
}

/** Refresh listings and compare tray from current state. */
function paint() {
  const compareIds = new Set(state.compare.map((e) => e.id));
  renderListings(applyClientSort(state.extensions), { compareIds });
  renderCompareTray(state.compare);
}

/** Run a search against Open VSX, enrich with GitHub (cached when possible), then render. */
async function runSearch() {
  if (state.loading) return;

  const rate = getRateState();
  if (rate.remaining <= 0) {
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
    const { api } = resolveSort(state.sort);
    const { extensions, totalSize } = await searchExtensions({
      query: state.query,
      category: state.category,
      size: 18,
      ...api,
    });

    renderStatus(
      `Enriching up to ${MAX_ENRICH_PER_SEARCH} repos with GitHub (cache skips repeats for 24h)…`,
      "info"
    );

    const { extensions: enriched, liveCalls } = await enrichWithGithub(extensions, {
      maxLive: Math.min(MAX_ENRICH_PER_SEARCH, Math.max(0, getRateState().remaining)),
      onRate: renderQuota,
    });

    state.extensions = enriched;
    paint();
    renderQuota(getRateState());

    const pending = enriched.filter((e) => e.health?.label === "Pending").length;
    renderStatus(
      `Showing ${enriched.length} of ${totalSize} · ${liveCalls} GitHub calls this search` +
        (pending ? ` · ${pending} pending (quota/cache)` : ""),
      "info"
    );
  } catch (error) {
    console.error(error);
    state.extensions = [];
    paint();
    renderStatus(error.message || "Search failed.", "error");
  } finally {
    state.loading = false;
    document.getElementById("search-btn").disabled = false;
  }
}

/** Toggle an extension into the compare tray (max 2 selections). */
function toggleCompare(ext) {
  const exists = state.compare.find((e) => e.id === ext.id);
  if (exists) {
    state.compare = state.compare.filter((e) => e.id !== ext.id);
  } else if (state.compare.length < 2) {
    state.compare = [...state.compare, ext];
  } else {
    renderStatus("Compare is limited to 2 extensions. Clear one first.", "warn");
    return;
  }
  paint();
}

/** Open the detail modal for a single extension. */
function openDetails(ext) {
  renderDetail(ext);
  document.getElementById("detail-modal").showModal();
}

/** Open the side-by-side compare modal when two extensions are selected. */
function openCompare() {
  if (state.compare.length !== 2) return;
  renderCompare(state.compare[0], state.compare[1]);
  document.getElementById("compare-modal").showModal();
}

/** Wire DOM events for search, filters, sort, listings, and modals. */
function bindEvents() {
  document.getElementById("search-form").addEventListener("submit", (event) => {
    event.preventDefault();
    state.query = document.getElementById("search-input").value.trim();
    runSearch();
  });

  document.getElementById("filters").addEventListener("click", (event) => {
    const btn = event.target.closest(".filter");
    if (!btn) return;

    document.querySelectorAll(".filter").forEach((el) => el.classList.remove("is-active"));
    btn.classList.add("is-active");
    state.category = btn.dataset.category || "";
    renderStatus(
      `Category set to “${btn.textContent.trim()}” — press Search to apply (saves API usage).`,
      "info"
    );
  });

  document.getElementById("sort-select").addEventListener("change", (event) => {
    state.sort = event.target.value;
    // Reorder the current page locally — no Open VSX / GitHub calls.
    paint();
    renderStatus(
      `Sort set to “${event.target.selectedOptions[0].text}” on current results. Press Search to fetch a fresh sorted page.`,
      "info"
    );
  });

  document.getElementById("listings").addEventListener("click", (event) => {
    const card = event.target.closest(".extension-card");
    if (!card) return;
    const ext = findById(card.dataset.id);
    if (!ext) return;

    const action = event.target.closest("[data-action]")?.dataset.action;
    if (action === "compare") {
      toggleCompare(ext);
      return;
    }
    openDetails(ext);
  });

  document.getElementById("listings").addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const card = event.target.closest(".extension-card");
    if (!card) return;
    event.preventDefault();
    const ext = findById(card.dataset.id);
    if (ext) openDetails(ext);
  });

  document.getElementById("compare-open").addEventListener("click", openCompare);
  document.getElementById("compare-clear").addEventListener("click", () => {
    state.compare = [];
    paint();
  });

  document.getElementById("compare-items").addEventListener("click", (event) => {
    const id = event.target.closest("[data-remove]")?.dataset.remove;
    if (!id) return;
    state.compare = state.compare.filter((e) => e.id !== id);
    paint();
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

/** Boot the app: restore quota UI and wait for an explicit Search before spending API calls. */
async function init() {
  bindEvents();
  renderQuota(getRateState());
  await refreshRateLimit();
  renderQuota(getRateState());

  state.sort = "relevance";
  document.getElementById("sort-select").value = "relevance";
  renderStatus("Pick a category/sort if you want, then press Search.", "info");
  document.getElementById("listings").innerHTML =
    `<p class="empty">Choose filters and press Search to load extensions.</p>`;
}

init();

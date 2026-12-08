import { searchExtensions } from "./vsx.js";
import {
  addGithubDetails,
  checkRateLimit,
  maxLookupsPerSearch,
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
  lastFocusedCardId: null,
};

function getSortOptions(sort) {
  if (sort === "downloads-desc") {
    return { api: { sortBy: "downloadCount", sortOrder: "desc" }, local: null };
  }
  if (sort === "downloads-asc") {
    return { api: { sortBy: "downloadCount", sortOrder: "asc" }, local: null };
  }
  if (sort === "rating-desc") {
    return { api: { sortBy: "rating", sortOrder: "desc" }, local: null };
  }
  if (sort === "name-asc") {
    return {
      api: { sortBy: "relevance", sortOrder: "desc" },
      local: function (a, b) {
        return a.displayName.localeCompare(b.displayName);
      },
    };
  }
  if (sort === "name-desc") {
    return {
      api: { sortBy: "relevance", sortOrder: "desc" },
      local: function (a, b) {
        return b.displayName.localeCompare(a.displayName);
      },
    };
  }
  if (sort === "health-desc") {
    return {
      api: { sortBy: "relevance", sortOrder: "desc" },
      local: function (a, b) {
        const scoreA = (a.health && a.health.score) || 0;
        const scoreB = (b.health && b.health.score) || 0;
        return scoreB - scoreA;
      },
    };
  }
  return { api: { sortBy: "relevance", sortOrder: "desc" }, local: null };
}

function sortCurrentResults(list) {
  const options = getSortOptions(state.sort);
  if (!options.local) return list;
  return list.slice().sort(options.local);
}

function findExtension(id) {
  for (let i = 0; i < state.extensions.length; i++) {
    if (state.extensions[i].id === id) return state.extensions[i];
  }
  return null;
}

function updateScreen() {
  const compareIds = new Set();
  for (let i = 0; i < state.compare.length; i++) {
    compareIds.add(state.compare[i].id);
  }
  renderListings(sortCurrentResults(state.extensions), { compareIds: compareIds });
  renderCompareTray(state.compare);
}

function friendlyErrorMessage(error) {
  if (!navigator.onLine) {
    return "You look offline. Check your connection and try again.";
  }
  if (error && error.message) return error.message;
  return "Something went wrong. Please try again.";
}

async function runSearch() {
  if (state.loading) return;

  if (getRateLimit().remaining <= 0) {
    renderStatus(
      "GitHub hourly limit reached. Cached health data still works; try again after reset.",
      "warn"
    );
  }

  state.loading = true;
  document.getElementById("search-btn").disabled = true;
  renderStatus("Searching Open VSX…", "info");
  document.getElementById("listings").innerHTML =
    '<p class="empty">Loading extensions…</p>';

  try {
    const sortOptions = getSortOptions(state.sort);
    const result = await searchExtensions({
      query: state.query,
      category: state.category,
      size: 18,
      sortBy: sortOptions.api.sortBy,
      sortOrder: sortOptions.api.sortOrder,
    });

    renderStatus(
      "Adding GitHub info for up to " +
        maxLookupsPerSearch +
        " repos (saved copies skip repeats for 24h)…",
      "info"
    );

    const remaining = getRateLimit().remaining;
    const githubResult = await addGithubDetails(result.extensions, {
      maxLookups: Math.min(maxLookupsPerSearch, Math.max(0, remaining)),
      onRateUpdate: renderQuota,
    });

    state.extensions = githubResult.extensions;
    updateScreen();
    renderQuota(getRateLimit());

    let pending = 0;
    for (let i = 0; i < githubResult.extensions.length; i++) {
      const health = githubResult.extensions[i].health;
      if (health && health.label === "Pending") pending += 1;
    }

    let message =
      "Showing " +
      githubResult.extensions.length +
      " of " +
      result.totalSize +
      " · " +
      githubResult.freshLookups +
      " GitHub calls this search";

    if (pending > 0) message += " · " + pending + " pending (quota/cache)";

    if (githubResult.failedLookups > 0) {
      message +=
        " · " +
        githubResult.failedLookups +
        " GitHub lookup" +
        (githubResult.failedLookups === 1 ? "" : "s") +
        " failed";
      renderStatus(message, "warn");
    } else {
      renderStatus(message, "info");
    }
  } catch (error) {
    console.error(error);
    state.extensions = [];
    updateScreen();
    renderStatus(friendlyErrorMessage(error), "error");
  } finally {
    state.loading = false;
    document.getElementById("search-btn").disabled = false;
  }
}

function toggleCompare(extension) {
  let index = -1;
  for (let i = 0; i < state.compare.length; i++) {
    if (state.compare[i].id === extension.id) {
      index = i;
      break;
    }
  }

  if (index >= 0) {
    state.compare.splice(index, 1);
  } else if (state.compare.length < 2) {
    state.compare.push(extension);
  } else {
    renderStatus("Compare is limited to 2 extensions. Clear one first.", "warn");
    return;
  }

  updateScreen();
}

function openDetails(extension) {
  state.lastFocusedCardId = extension.id;
  renderDetail(extension);
  document.getElementById("detail-modal").showModal();
}

function openCompare() {
  if (state.compare.length !== 2) return;
  renderCompare(state.compare[0], state.compare[1]);
  document.getElementById("compare-modal").showModal();
}

function cardsPerRow() {
  if (window.innerWidth <= 600) return 1;
  if (window.innerWidth <= 900) return 2;
  return 3;
}

function moveCardFocus(currentCard, key) {
  const cardList = Array.from(document.querySelectorAll(".extension-card"));
  const index = cardList.indexOf(currentCard);
  if (index < 0) return;

  const columns = cardsPerRow();
  let nextIndex = index;
  if (key === "ArrowRight") nextIndex = index + 1;
  if (key === "ArrowLeft") nextIndex = index - 1;
  if (key === "ArrowDown") nextIndex = index + columns;
  if (key === "ArrowUp") nextIndex = index - columns;

  if (nextIndex >= 0 && nextIndex < cardList.length) {
    cardList[nextIndex].focus();
  }
}

function restoreCardFocus() {
  if (!state.lastFocusedCardId) return;
  const card = document.querySelector(
    '.extension-card[data-id="' + state.lastFocusedCardId + '"]'
  );
  if (card) card.focus();
}

function setupControls() {
  document.getElementById("search-form").addEventListener("submit", function (event) {
    event.preventDefault();
    state.query = document.getElementById("search-input").value.trim();
    runSearch();
  });

  document.getElementById("filters").addEventListener("click", function (event) {
    const button = event.target.closest(".filter");
    if (!button) return;

    const allFilters = document.querySelectorAll(".filter");
    for (let i = 0; i < allFilters.length; i++) {
      allFilters[i].classList.remove("is-active");
    }
    button.classList.add("is-active");
    state.category = button.dataset.category || "";
    renderStatus(
      'Category set to “' +
        button.textContent.trim() +
        "” — press Search to apply (saves API usage).",
      "info"
    );
  });

  document.getElementById("sort-select").addEventListener("change", function (event) {
    state.sort = event.target.value;
    updateScreen();
    renderStatus(
      'Sort set to “' +
        event.target.selectedOptions[0].text +
        "” on current results. Press Search to fetch a fresh sorted page.",
      "info"
    );
  });

  document.getElementById("listings").addEventListener("click", function (event) {
    const card = event.target.closest(".extension-card");
    if (!card) return;

    const extension = findExtension(card.dataset.id);
    if (!extension) return;

    const actionButton = event.target.closest("[data-action]");
    if (actionButton && actionButton.dataset.action === "compare") {
      toggleCompare(extension);
      return;
    }

    openDetails(extension);
  });

  document.getElementById("listings").addEventListener("keydown", function (event) {
    const card = event.target.closest(".extension-card");
    if (!card) return;
    if (event.target.closest("[data-action]")) return;

    if (
      event.key === "ArrowRight" ||
      event.key === "ArrowLeft" ||
      event.key === "ArrowDown" ||
      event.key === "ArrowUp"
    ) {
      event.preventDefault();
      moveCardFocus(card, event.key);
      return;
    }

    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    const extension = findExtension(card.dataset.id);
    if (extension) openDetails(extension);
  });

  document.getElementById("compare-open").addEventListener("click", openCompare);

  document.getElementById("compare-clear").addEventListener("click", function () {
    state.compare = [];
    updateScreen();
  });

  document.getElementById("compare-items").addEventListener("click", function (event) {
    const removeButton = event.target.closest("[data-remove]");
    if (!removeButton) return;

    const id = removeButton.dataset.remove;
    const next = [];
    for (let i = 0; i < state.compare.length; i++) {
      if (state.compare[i].id !== id) next.push(state.compare[i]);
    }
    state.compare = next;
    updateScreen();
  });

  const modalIds = ["detail-modal", "compare-modal"];
  for (let i = 0; i < modalIds.length; i++) {
    const modal = document.getElementById(modalIds[i]);
    modal.addEventListener("click", function (event) {
      if (event.target === modal || event.target.closest("[data-close]")) {
        modal.close();
      }
    });
    modal.addEventListener("close", restoreCardFocus);
  }
}

async function init() {
  setupControls();
  renderQuota(getRateLimit());

  try {
    await checkRateLimit();
    renderQuota(getRateLimit());
  } catch (error) {
    console.error(error);
    renderStatus(
      "Could not refresh the GitHub quota meter. You can still search.",
      "warn"
    );
  }

  state.sort = "relevance";
  document.getElementById("sort-select").value = "relevance";
  renderStatus("Pick a category/sort if you want, then press Search.", "info");
  document.getElementById("listings").innerHTML =
    '<p class="empty">Choose filters and press Search to load extensions.</p>';
}

init();

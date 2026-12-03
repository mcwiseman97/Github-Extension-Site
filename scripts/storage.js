const GITHUB_CACHE_KEY = "gh-ext-cache-v1";
const DETAIL_CACHE_KEY = "gh-ext-vsx-cache-v1";
const RATE_LIMIT_KEY = "gh-ext-rate-v1";
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const GITHUB_CALLS_PER_HOUR = 60;

/** Read a JSON value from localStorage, or return the fallback. */
function loadFromStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

/** Save a JSON value to localStorage. */
function saveToStorage(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

/** Load the GitHub repo cache and drop anything older than a day. */
export function loadGithubCache() {
  const cache = loadFromStorage(GITHUB_CACHE_KEY, {});
  const now = Date.now();
  let changed = false;

  for (const [key, entry] of Object.entries(cache)) {
    if (!entry?.savedAt || now - entry.savedAt > ONE_DAY_MS) {
      delete cache[key];
      changed = true;
    }
  }

  if (changed) saveToStorage(GITHUB_CACHE_KEY, cache);
  return cache;
}

/** Return a saved GitHub repo if it is still less than a day old. */
export function getSavedGithubRepo(repoKey) {
  const cache = loadGithubCache();
  const entry = cache[repoKey];
  if (!entry) return null;
  if (Date.now() - entry.savedAt > ONE_DAY_MS) {
    delete cache[repoKey];
    saveToStorage(GITHUB_CACHE_KEY, cache);
    return null;
  }
  return entry.data;
}

/** Remember GitHub repo data so later searches can skip a live call. */
export function saveGithubRepo(repoKey, data) {
  const cache = loadGithubCache();
  cache[repoKey] = { savedAt: Date.now(), data };
  saveToStorage(GITHUB_CACHE_KEY, cache);
}

/** Load saved Open VSX detail fields and drop anything older than a day. */
export function loadDetailCache() {
  const cache = loadFromStorage(DETAIL_CACHE_KEY, {});
  const now = Date.now();
  let changed = false;

  for (const [key, entry] of Object.entries(cache)) {
    if (!entry?.savedAt || now - entry.savedAt > ONE_DAY_MS) {
      delete cache[key];
      changed = true;
    }
  }

  if (changed) saveToStorage(DETAIL_CACHE_KEY, cache);
  return cache;
}

/** Return saved Open VSX extras for an extension, if still fresh. */
export function getSavedExtensionDetail(extensionId) {
  const cache = loadDetailCache();
  const entry = cache[extensionId];
  if (!entry) return null;
  if (Date.now() - entry.savedAt > ONE_DAY_MS) {
    delete cache[extensionId];
    saveToStorage(DETAIL_CACHE_KEY, cache);
    return null;
  }
  return entry.data;
}

/** Remember Open VSX extras (especially the repository URL) for a day. */
export function saveExtensionDetail(extensionId, data) {
  const cache = loadDetailCache();
  cache[extensionId] = { savedAt: Date.now(), data };
  saveToStorage(DETAIL_CACHE_KEY, cache);
}

/** Load how many GitHub calls are left this hour, and when the count resets. */
export function getRateLimit() {
  const state = loadFromStorage(RATE_LIMIT_KEY, {
    remaining: GITHUB_CALLS_PER_HOUR,
    limit: GITHUB_CALLS_PER_HOUR,
    resetAt: null,
  });

  if (state.resetAt && Date.now() >= state.resetAt) {
    return { remaining: GITHUB_CALLS_PER_HOUR, limit: GITHUB_CALLS_PER_HOUR, resetAt: null };
  }

  return state;
}

/** Save the latest GitHub call budget from an API response. */
export function saveRateLimit({ remaining, limit, resetAt }) {
  const next = {
    remaining: Number.isFinite(remaining) ? remaining : GITHUB_CALLS_PER_HOUR,
    limit: Number.isFinite(limit) ? limit : GITHUB_CALLS_PER_HOUR,
    resetAt: resetAt || null,
  };
  saveToStorage(RATE_LIMIT_KEY, next);
  return next;
}

export { GITHUB_CALLS_PER_HOUR, ONE_DAY_MS };

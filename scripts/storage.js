const githubCacheKey = "gh-ext-cache-v1";
const detailCacheKey = "gh-ext-vsx-cache-v1";
const rateLimitKey = "gh-ext-rate-v1";
const oneDayMs = 24 * 60 * 60 * 1000;
export const callsPerHour = 60;

function loadFromStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (error) {
    return fallback;
  }
}

function saveToStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    // storage full or blocked
  }
}

/* Drop cache entries older than one day. */
function loadCache(storageKey) {
  const cache = loadFromStorage(storageKey, {});
  const now = Date.now();
  let changed = false;

  for (const key of Object.keys(cache)) {
    const entry = cache[key];
    if (!entry || !entry.savedAt || now - entry.savedAt > oneDayMs) {
      delete cache[key];
      changed = true;
    }
  }

  if (changed) saveToStorage(storageKey, cache);
  return cache;
}

function getCachedItem(storageKey, id) {
  const cache = loadCache(storageKey);
  const entry = cache[id];
  if (!entry) return null;

  if (Date.now() - entry.savedAt > oneDayMs) {
    delete cache[id];
    saveToStorage(storageKey, cache);
    return null;
  }

  return entry.data;
}

function setCachedItem(storageKey, id, data) {
  const cache = loadCache(storageKey);
  cache[id] = { savedAt: Date.now(), data: data };
  saveToStorage(storageKey, cache);
}

export function getSavedGithubRepo(repoKey) {
  return getCachedItem(githubCacheKey, repoKey);
}

export function saveGithubRepo(repoKey, data) {
  setCachedItem(githubCacheKey, repoKey, data);
}

export function getSavedExtensionDetail(extensionId) {
  return getCachedItem(detailCacheKey, extensionId);
}

export function saveExtensionDetail(extensionId, data) {
  setCachedItem(detailCacheKey, extensionId, data);
}

export function getRateLimit() {
  const state = loadFromStorage(rateLimitKey, {
    remaining: callsPerHour,
    limit: callsPerHour,
    resetAt: null,
  });

  if (state.resetAt && Date.now() >= state.resetAt) {
    return { remaining: callsPerHour, limit: callsPerHour, resetAt: null };
  }

  return state;
}

export function saveRateLimit(info) {
  const next = {
    remaining: Number.isFinite(info.remaining) ? info.remaining : callsPerHour,
    limit: Number.isFinite(info.limit) ? info.limit : callsPerHour,
    resetAt: info.resetAt || null,
  };
  saveToStorage(rateLimitKey, next);
  return next;
}

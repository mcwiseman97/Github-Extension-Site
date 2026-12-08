import {
  getSavedGithubRepo,
  saveGithubRepo,
  getSavedExtensionDetail,
  saveExtensionDetail,
  getRateLimit,
  saveRateLimit,
  callsPerHour,
} from "./storage.js";
import { getExtensionDetail } from "./vsx.js";

const githubApi = "https://api.github.com";
export const maxLookupsPerSearch = 10;

function useSavedDetail(extension) {
  if (extension.repository) return true;

  const saved = getSavedExtensionDetail(extension.id);
  if (!saved || saved.repository === undefined) return false;

  extension.repository = saved.repository || "";
  if (saved.categories) extension.categories = saved.categories;
  return true;
}

async function findRepositoryUrl(extension) {
  if (useSavedDetail(extension) || extension.repository) {
    return extension.repository;
  }

  try {
    const detail = await getExtensionDetail(extension.namespace, extension.name);
    const payload = {
      repository: detail.repository || "",
      categories: detail.categories || [],
    };
    saveExtensionDetail(extension.id, payload);
    extension.repository = payload.repository;
    extension.categories = payload.categories;
    return extension.repository;
  } catch (error) {
    saveExtensionDetail(extension.id, { repository: "", categories: [] });
    extension.repository = "";
    return "";
  }
}

function finishExtension(extension, github) {
  extension.github = github;
  extension.health = getHealth(github);
  extension.badges = makeBadges(extension);
}

/* Pull owner/repo out of a GitHub URL. */
export function getRepoFromUrl(url) {
  if (!url || typeof url !== "string") return null;

  try {
    let cleaned = url.trim().replace(/^git\+/, "").replace(/\.git$/i, "");
    const parsed = new URL(cleaned);
    const host = parsed.hostname.toLowerCase();

    if (host !== "github.com" && !host.endsWith(".github.com")) return null;

    const parts = parsed.pathname.split("/").filter(Boolean);
    if (parts.length < 2) return null;

    return {
      owner: parts[0],
      repo: parts[1],
      key: (parts[0] + "/" + parts[1]).toLowerCase(),
    };
  } catch (error) {
    return null;
  }
}

function saveRateLimitFromResponse(response) {
  const remaining = Number(response.headers.get("X-RateLimit-Remaining"));
  const limit = Number(response.headers.get("X-RateLimit-Limit"));
  const resetSec = Number(response.headers.get("X-RateLimit-Reset"));
  const current = getRateLimit();

  return saveRateLimit({
    remaining: Number.isFinite(remaining) ? remaining : current.remaining,
    limit: Number.isFinite(limit) ? limit : callsPerHour,
    resetAt: Number.isFinite(resetSec) ? resetSec * 1000 : current.resetAt,
  });
}

/* This endpoint does not spend core quota. */
export async function checkRateLimit() {
  try {
    const response = await fetch(githubApi + "/rate_limit", {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!response.ok) return getRateLimit();

    const data = await response.json();
    const core = data.resources && data.resources.core;
    if (!core) return getRateLimit();

    return saveRateLimit({
      remaining: core.remaining,
      limit: core.limit,
      resetAt: core.reset * 1000,
    });
  } catch (error) {
    return getRateLimit();
  }
}

/* Returns { score, label, tone } for badges and sorting. */
export function getHealth(github) {
  if (!github) return { score: 0, label: "Unknown", tone: "muted" };
  if (github.archived) return { score: 0, label: "Dead", tone: "dead" };

  let daysSincePush = 9999;
  if (github.pushed_at) {
    daysSincePush =
      (Date.now() - new Date(github.pushed_at).getTime()) / (1000 * 60 * 60 * 24);
  }

  if (daysSincePush > 365) return { score: 15, label: "Dead", tone: "dead" };
  if (daysSincePush > 180) return { score: 40, label: "Stale", tone: "warning" };
  if (daysSincePush > 90) return { score: 65, label: "Quiet", tone: "warning" };

  let score = 80;
  if (github.stargazers_count >= 500) score += 10;
  if (github.forks_count >= 50) score += 5;
  if ((github.open_issues_count || 0) < 100) score += 5;

  return { score: Math.min(score, 100), label: "Active", tone: "positive" };
}

export function makeBadges(extension) {
  const badges = [];
  const health = extension.health || getHealth(extension.github);
  const rating = extension.averageRating || 0;
  const downloads = extension.downloadCount || 0;

  if (health.label === "Dead") {
    badges.push({ text: "Dead", tone: "dead" });
  } else if (health.label === "Stale" || health.label === "Quiet") {
    badges.push({ text: health.label, tone: "warning" });
  } else if (health.label === "Active") {
    badges.push({ text: "Active", tone: "positive" });
  }

  if (rating >= 4.5 && downloads >= 100000) {
    badges.push({ text: "Most Loved", tone: "loved" });
  }
  if (downloads >= 1000000 && rating >= 4) {
    badges.push({ text: "Top Pick", tone: "pick" });
  }

  return badges;
}

export async function getGithubRepo(githubRepo) {
  const saved = getSavedGithubRepo(githubRepo.key);
  if (saved) {
    return { data: saved, usedCache: true, rateLimit: getRateLimit() };
  }

  const rateLimit = getRateLimit();
  if (rateLimit.remaining <= 0) {
    return { data: null, usedCache: false, rateLimit: rateLimit, skipped: true };
  }

  let response;
  try {
    response = await fetch(
      githubApi + "/repos/" + githubRepo.owner + "/" + githubRepo.repo,
      { headers: { Accept: "application/vnd.github+json" } }
    );
  } catch (error) {
    return { data: null, usedCache: false, rateLimit: getRateLimit(), error: "network" };
  }

  const nextRateLimit = saveRateLimitFromResponse(response);

  if (response.status === 404) {
    const missing = { missing: true };
    saveGithubRepo(githubRepo.key, missing);
    return { data: missing, usedCache: false, rateLimit: nextRateLimit };
  }

  if (!response.ok) {
    return { data: null, usedCache: false, rateLimit: nextRateLimit, error: response.status };
  }

  try {
    const raw = await response.json();
    const data = {
      stargazers_count: raw.stargazers_count || 0,
      open_issues_count: raw.open_issues_count || 0,
      forks_count: raw.forks_count || 0,
      pushed_at: raw.pushed_at || null,
      archived: Boolean(raw.archived),
      license: raw.license && raw.license.spdx_id ? raw.license.spdx_id : null,
      html_url:
        raw.html_url ||
        "https://github.com/" + githubRepo.owner + "/" + githubRepo.repo,
    };
    saveGithubRepo(githubRepo.key, data);
    return { data: data, usedCache: false, rateLimit: nextRateLimit };
  } catch (error) {
    return { data: null, usedCache: false, rateLimit: nextRateLimit, error: "bad-json" };
  }
}

/* Add GitHub info. Uses cache first; only makes fresh calls up to maxLookups. */
export async function addGithubDetails(extensions, options) {
  options = options || {};
  const maxLookups =
    options.maxLookups != null ? options.maxLookups : maxLookupsPerSearch;
  const onRateUpdate = options.onRateUpdate;

  let freshLookups = 0;
  let failedLookups = 0;
  let rateLimit = getRateLimit();
  const waitingForLookup = [];

  for (let i = 0; i < extensions.length; i++) {
    const extension = extensions[i];
    useSavedDetail(extension);

    const githubRepo = getRepoFromUrl(extension.repository);
    if (githubRepo) {
      const saved = getSavedGithubRepo(githubRepo.key);
      if (saved) {
        finishExtension(extension, saved.missing ? null : saved);
        continue;
      }
    }

    if (extension.repository && !getRepoFromUrl(extension.repository)) {
      finishExtension(extension, null);
      continue;
    }

    waitingForLookup.push(extension);
  }

  for (let i = 0; i < waitingForLookup.length; i++) {
    const extension = waitingForLookup[i];

    if (freshLookups >= maxLookups || rateLimit.remaining <= 0) {
      extension.github = null;
      extension.health = { score: 0, label: "Pending", tone: "muted" };
      extension.badges = makeBadges(extension);
      continue;
    }

    try {
      await findRepositoryUrl(extension);
      const githubRepo = getRepoFromUrl(extension.repository);

      if (!githubRepo) {
        finishExtension(extension, null);
        continue;
      }

      const result = await getGithubRepo(githubRepo);
      rateLimit = result.rateLimit;
      if (onRateUpdate) onRateUpdate(rateLimit);
      if (!result.usedCache && !result.skipped) freshLookups += 1;

      if (result.error) {
        failedLookups += 1;
        finishExtension(extension, null);
        continue;
      }

      finishExtension(extension, result.data && result.data.missing ? null : result.data);
    } catch (error) {
      console.error("GitHub lookup failed:", error);
      failedLookups += 1;
      finishExtension(extension, null);
    }
  }

  return {
    extensions: extensions,
    rateLimit: rateLimit,
    freshLookups: freshLookups,
    failedLookups: failedLookups,
  };
}

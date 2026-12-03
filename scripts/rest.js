import {
  getSavedGithubRepo,
  saveGithubRepo,
  getSavedExtensionDetail,
  saveExtensionDetail,
  getRateLimit,
  saveRateLimit,
  GITHUB_CALLS_PER_HOUR,
} from "./storage.js";
import { getExtensionDetail } from "./vsx.js";

const GITHUB_API = "https://api.github.com";
export const MAX_GITHUB_LOOKUPS_PER_SEARCH = 10;

/** Copy a saved Open VSX detail onto an extension when we already have it. */
function useSavedDetail(extension) {
  if (extension.repository) return true;
  const saved = getSavedExtensionDetail(extension.id);
  if (!saved || saved.repository === undefined) return false;
  extension.repository = saved.repository || "";
  if (saved.categories) extension.categories = saved.categories;
  return true;
}

/** Look up an extension's repository URL, using today's saved copy when possible. */
async function findRepositoryUrl(extension) {
  if (useSavedDetail(extension) || extension.repository) return extension.repository;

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
  } catch {
    saveExtensionDetail(extension.id, { repository: "", categories: [] });
    extension.repository = "";
    return "";
  }
}

/** Attach GitHub health and badges once we know (or don't know) the repo data. */
function attachHealthAndBadges(extension, github) {
  extension.github = github;
  extension.health = judgeRepoHealth(github);
  extension.badges = makeBadges(extension);
}

/** Pull owner/repo out of a GitHub URL; return null for anything else. */
export function readGithubRepoFromUrl(url) {
  if (!url || typeof url !== "string") return null;

  try {
    const cleaned = url
      .trim()
      .replace(/^git\+/, "")
      .replace(/\.git$/i, "");
    const parsed = new URL(cleaned);

    if (!/(^|\.)github\.com$/i.test(parsed.hostname)) return null;

    const parts = parsed.pathname.split("/").filter(Boolean);
    if (parts.length < 2) return null;

    return {
      owner: parts[0],
      repo: parts[1],
      key: `${parts[0]}/${parts[1]}`.toLowerCase(),
    };
  } catch {
    return null;
  }
}

/** Read rate-limit headers from a GitHub response and remember them. */
function saveRateLimitFromResponse(response) {
  const remaining = Number(response.headers.get("X-RateLimit-Remaining"));
  const limit = Number(response.headers.get("X-RateLimit-Limit"));
  const resetSec = Number(response.headers.get("X-RateLimit-Reset"));

  return saveRateLimit({
    remaining: Number.isFinite(remaining) ? remaining : getRateLimit().remaining,
    limit: Number.isFinite(limit) ? limit : GITHUB_CALLS_PER_HOUR,
    resetAt: Number.isFinite(resetSec) ? resetSec * 1000 : getRateLimit().resetAt,
  });
}

/** Ask GitHub how many calls are left (this endpoint does not spend core quota). */
export async function checkRateLimit() {
  try {
    const response = await fetch(`${GITHUB_API}/rate_limit`, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!response.ok) return getRateLimit();

    const data = await response.json();
    const core = data.resources?.core;
    if (!core) return getRateLimit();

    return saveRateLimit({
      remaining: core.remaining,
      limit: core.limit,
      resetAt: core.reset * 1000,
    });
  } catch {
    return getRateLimit();
  }
}

/**
 * Judge how healthy a repo looks from GitHub fields.
 * Returns { score, label, tone } used for badges and sorting.
 */
export function judgeRepoHealth(github) {
  if (!github) {
    return { score: 0, label: "Unknown", tone: "muted" };
  }

  if (github.archived) {
    return { score: 0, label: "Dead", tone: "dead" };
  }

  const daysSincePush = github.pushed_at
    ? (Date.now() - new Date(github.pushed_at).getTime()) / (1000 * 60 * 60 * 24)
    : Infinity;

  if (daysSincePush > 365) {
    return { score: 15, label: "Dead", tone: "dead" };
  }
  if (daysSincePush > 180) {
    return { score: 40, label: "Stale", tone: "warning" };
  }
  if (daysSincePush > 90) {
    return { score: 65, label: "Quiet", tone: "warning" };
  }

  let score = 80;
  if (github.stargazers_count >= 500) score += 10;
  if (github.forks_count >= 50) score += 5;
  if ((github.open_issues_count || 0) < 100) score += 5;

  return { score: Math.min(score, 100), label: "Active", tone: "positive" };
}

/** Build the little status chips shown on cards and detail views. */
export function makeBadges(extension) {
  const badges = [];
  const health = extension.health || judgeRepoHealth(extension.github);

  if (health.label === "Dead") {
    badges.push({ text: "Dead", tone: "dead" });
  } else if (health.label === "Stale" || health.label === "Quiet") {
    badges.push({ text: health.label, tone: "warning" });
  } else if (health.label === "Active") {
    badges.push({ text: "Active", tone: "positive" });
  }

  if ((extension.averageRating || 0) >= 4.5 && (extension.downloadCount || 0) >= 100000) {
    badges.push({ text: "Most Loved", tone: "loved" });
  }

  if ((extension.downloadCount || 0) >= 1000000 && (extension.averageRating || 0) >= 4) {
    badges.push({ text: "Top Pick", tone: "pick" });
  }

  return badges;
}

/** Fetch one GitHub repo, preferring today's saved copy when we have it. */
export async function getGithubRepo(githubRepo) {
  const saved = getSavedGithubRepo(githubRepo.key);
  if (saved) {
    return { data: saved, usedCache: true, rateLimit: getRateLimit() };
  }

  const rateLimit = getRateLimit();
  if (rateLimit.remaining <= 0) {
    return { data: null, usedCache: false, rateLimit, skipped: true };
  }

  const response = await fetch(`${GITHUB_API}/repos/${githubRepo.owner}/${githubRepo.repo}`, {
    headers: { Accept: "application/vnd.github+json" },
  });

  const nextRateLimit = saveRateLimitFromResponse(response);

  if (response.status === 404) {
    const missing = { missing: true };
    saveGithubRepo(githubRepo.key, missing);
    return { data: missing, usedCache: false, rateLimit: nextRateLimit };
  }

  if (!response.ok) {
    return { data: null, usedCache: false, rateLimit: nextRateLimit, error: response.status };
  }

  const raw = await response.json();
  const data = {
    stargazers_count: raw.stargazers_count ?? 0,
    open_issues_count: raw.open_issues_count ?? 0,
    forks_count: raw.forks_count ?? 0,
    pushed_at: raw.pushed_at || null,
    archived: Boolean(raw.archived),
    license: raw.license?.spdx_id || null,
    html_url: raw.html_url || `https://github.com/${githubRepo.owner}/${githubRepo.repo}`,
  };

  saveGithubRepo(githubRepo.key, data);
  return { data, usedCache: false, rateLimit: nextRateLimit };
}

/**
 * Add GitHub health info to Open VSX results.
 * Uses today's saved copies first; only makes fresh calls up to maxLookups.
 */
export async function addGithubDetails(
  extensions,
  { maxLookups = MAX_GITHUB_LOOKUPS_PER_SEARCH, onRateLimitChange } = {}
) {
  let freshLookups = 0;
  let rateLimit = getRateLimit();
  const waitingForLookup = [];

  for (const extension of extensions) {
    useSavedDetail(extension);

    const githubRepo = readGithubRepoFromUrl(extension.repository);
    if (githubRepo) {
      const saved = getSavedGithubRepo(githubRepo.key);
      if (saved) {
        attachHealthAndBadges(extension, saved.missing ? null : saved);
        continue;
      }
    }

    if (extension.repository && !readGithubRepoFromUrl(extension.repository)) {
      attachHealthAndBadges(extension, null);
      continue;
    }

    waitingForLookup.push(extension);
  }

  for (const extension of waitingForLookup) {
    if (freshLookups >= maxLookups || rateLimit.remaining <= 0) {
      extension.github = null;
      extension.health = { score: 0, label: "Pending", tone: "muted" };
      extension.badges = makeBadges(extension);
      continue;
    }

    await findRepositoryUrl(extension);
    const githubRepo = readGithubRepoFromUrl(extension.repository);

    if (!githubRepo) {
      attachHealthAndBadges(extension, null);
      continue;
    }

    const result = await getGithubRepo(githubRepo);
    rateLimit = result.rateLimit;
    if (onRateLimitChange) onRateLimitChange(rateLimit);
    if (!result.usedCache && !result.skipped) freshLookups += 1;

    attachHealthAndBadges(extension, result.data?.missing ? null : result.data);
  }

  return { extensions, rateLimit, freshLookups };
}

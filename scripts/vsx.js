const VSX_SEARCH = "https://open-vsx.org/api/-/search";
const VSX_API = "https://open-vsx.org/api";
const DEFAULT_SIZE = 18;

/** Build a normalized extension object from an Open VSX search hit. */
function mapExtension(entry) {
  return {
    id: `${entry.namespace}.${entry.name}`,
    name: entry.name,
    namespace: entry.namespace,
    displayName: entry.displayName || entry.name,
    version: entry.version || "",
    description: entry.description || "No description provided.",
    downloadCount: entry.downloadCount ?? 0,
    averageRating: entry.averageRating ?? null,
    timestamp: entry.timestamp || null,
    icon: entry.files?.icon || "",
    repository: entry.repository || "",
    categories: entry.categories || [],
    github: null,
    health: null,
    badges: [],
  };
}

/**
 * Fetch one extension's full Open VSX record (includes repository URL).
 * Search hits omit repository, so this is required before GitHub enrichment.
 */
export async function fetchExtensionDetail(namespace, name) {
  const response = await fetch(`${VSX_API}/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`);
  if (!response.ok) {
    throw new Error(`Open VSX detail failed (${response.status})`);
  }
  return response.json();
}

/**
 * Search the Open VSX registry by keyword, category, and sort options.
 * Returns { extensions, totalSize } or throws on network/API failure.
 */
export async function searchExtensions({
  query = "",
  category = "",
  size = DEFAULT_SIZE,
  offset = 0,
  sortBy = "relevance",
  sortOrder = "desc",
} = {}) {
  const params = new URLSearchParams({
    size: String(size),
    offset: String(offset),
    sortBy,
    sortOrder,
  });

  if (query.trim()) params.set("query", query.trim());
  if (category) params.set("category", category);

  const response = await fetch(`${VSX_SEARCH}?${params}`);
  if (!response.ok) {
    throw new Error(`Open VSX search failed (${response.status})`);
  }

  const data = await response.json();
  return {
    extensions: (data.extensions || []).map(mapExtension),
    totalSize: data.totalSize ?? 0,
  };
}

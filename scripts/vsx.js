const vsxSearchUrl = "https://open-vsx.org/api/-/search";
const vsxApiUrl = "https://open-vsx.org/api";
const defaultPageSize = 18;

function toExtension(entry) {
  return {
    id: entry.namespace + "." + entry.name,
    name: entry.name,
    namespace: entry.namespace,
    displayName: entry.displayName || entry.name,
    version: entry.version || "",
    description: entry.description || "No description provided.",
    downloadCount: entry.downloadCount || 0,
    averageRating: entry.averageRating != null ? entry.averageRating : null,
    timestamp: entry.timestamp || null,
    icon: entry.files && entry.files.icon ? entry.files.icon : "",
    repository: entry.repository || "",
    categories: entry.categories || [],
    github: null,
    health: null,
    badges: [],
  };
}

/* Full Open VSX record — search hits leave out the repository URL. */
export async function getExtensionDetail(namespace, name) {
  const url =
    vsxApiUrl + "/" + encodeURIComponent(namespace) + "/" + encodeURIComponent(name);

  let response;
  try {
    response = await fetch(url);
  } catch (error) {
    throw new Error("Could not reach Open VSX for extension details.");
  }

  if (!response.ok) {
    throw new Error("Open VSX detail failed (" + response.status + ")");
  }

  return response.json();
}

/* Search Open VSX. Returns { extensions, totalSize }. */
export async function searchExtensions(options) {
  options = options || {};
  const params = new URLSearchParams({
    size: String(options.size || defaultPageSize),
    offset: String(options.offset || 0),
    sortBy: options.sortBy || "relevance",
    sortOrder: options.sortOrder || "desc",
  });

  if (options.query && options.query.trim()) {
    params.set("query", options.query.trim());
  }
  if (options.category) {
    params.set("category", options.category);
  }

  let response;
  try {
    response = await fetch(vsxSearchUrl + "?" + params);
  } catch (error) {
    throw new Error("Could not reach Open VSX. Check your connection and try again.");
  }

  if (!response.ok) {
    throw new Error(
      "Open VSX search failed (" + response.status + "). Try again in a moment."
    );
  }

  let data;
  try {
    data = await response.json();
  } catch (error) {
    throw new Error("Open VSX returned a bad response. Try again.");
  }

  return {
    extensions: (data.extensions || []).map(toExtension),
    totalSize: data.totalSize || 0,
  };
}

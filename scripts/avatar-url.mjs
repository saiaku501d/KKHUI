/**
 * Approved public avatar locations. Do not treat this allowlist as a license.
 * No network requests, external dependencies, or image downloads.
 */
const imageExtension = /\.(?:jpe?g|png|webp|gif)$/i;

export function isAllowedDeveloperAvatar(value) {
  if (typeof value !== "string" || !value || value !== value.trim() || value.length > 1800) {
    return false;
  }

  if (value.startsWith("/avatars/")) {
    return /^\/avatars\/(?!.*(?:\.\.|%2f|%5c))[a-z0-9_./-]+\.(?:jpe?g|png|webp|gif)$/i.test(value) &&
      !value.includes("//");
  }

  let url;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== "https:" || url.hostname !== "i.postimg.cc" ||
      url.username || url.password || url.port || url.hash || url.origin !== "https://i.postimg.cc") {
    return false;
  }
  if (!/^\/[a-z0-9_-]{4,}\/[^/]+$/i.test(url.pathname) || !imageExtension.test(url.pathname)) {
    return false;
  }
  // Avoid encoded slashes/backslashes and dot-segment path tricks.
  if (/%(?:2f|5c|2e)/i.test(url.pathname)) return false;
  // Postimages may use a timestamp query to refresh cached assets.
  if (url.search && ([...url.searchParams.keys()].some(key => key !== "t") ||
      url.searchParams.getAll("t").length !== 1 ||
      !/^\d{1,16}$/.test(url.searchParams.get("t") ?? ""))) {
    return false;
  }
  return true;
}

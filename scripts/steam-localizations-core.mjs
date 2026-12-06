// ELanguage values used by the Steam storefront.
export const steamCatalogLanguages = {
  uk: {id:26,name:"ukrainian"},
  ru: {id:8,name:"russian"},
};

export function supportedLanguageIds(item, expectedAppId) {
  if (!item || Number(item.appid) !== expectedAppId ||
      (item.success !== undefined && item.success !== 1)) return null;

  const rows = item.supported_languages;
  if (!Array.isArray(rows) || !rows.length) return null;
  const flags = ["supported","full_audio","subtitles"];
  const isLanguageId = value => Number.isInteger(value) && value >= 0;
  const validRows = rows.every(row => row &&
    (isLanguageId(row.elanguage) || isLanguageId(row.eadditionallanguage)) &&
    flags.every(flag => row[flag] === undefined || typeof row[flag] === "boolean"));
  if (!validRows) return null;

  // Mirror the storefront's language filter and count a language only once.
  const supported = rows.filter(row => flags.some(flag => row[flag] === true));
  if (!supported.length) return null;

  const ids = supported.map(row => row.elanguage).filter(isLanguageId);
  return [...new Set(ids)].sort((a,b) => a-b);
}

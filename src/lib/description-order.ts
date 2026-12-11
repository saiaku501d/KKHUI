/**
 * Description tabs keep their fixed order, except that the first one in Ukrainian comes first: the page opens on a
 * text the reader understands whenever there is one.
 */
export function ukrainianFirst<T>(tabs: T[], languageOf: (tab: T) => string | undefined): T[] {
  const first = tabs.findIndex(tab => languageOf(tab) === 'uk');
  return first > 0 ? [tabs[first], ...tabs.filter((_, i) => i !== first)] : tabs;
}

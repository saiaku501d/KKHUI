// The site's icons, in one place: each a set of paths on a 24×24 grid, drawn with a line in the colour of the text (a
// few are filled). The pages draw them with src/components/Icon.astro, the scripts that build rows in the browser with
// iconSvg — both from here, so an icon changed here changes everywhere. No icon font, no emoji. The logos of other
// services (Telegram, GitHub) are their own files in public/platform-icons, drawn by Icon.astro.

type IconDef = { paths: string[]; fill?: true };

export const icons = {
  // Actions.
  plus: { paths: ['M12 5v14', 'M5 12h14'] },
  pencil: { paths: ['M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17v3z', 'M14.5 7.5l2 2'] },
  'user-plus': { paths: ['M2.5 20.5c0-3.9 2.9-6.5 6.5-6.5s6.5 2.6 6.5 6.5', 'M9 11.5a3.75 3.75 0 1 0 0-7.5 3.75 3.75 0 0 0 0 7.5z', 'M19 8v6', 'M16 11h6'] },
  download: { paths: ['M12 4v11', 'M7.5 10.5 12 15l4.5-4.5', 'M5 20h14'] },
  history: { paths: ['M3.5 12a8.5 8.5 0 1 0 2.5-6', 'M3 4v4.5h4.5', 'M12 7.5V12l3 2'] },
  refresh: { paths: ['M19.5 12a7.5 7.5 0 1 1-2.2-5.3', 'M20 4v5h-5'] },
  // Directions.
  'arrow-left': { paths: ['M19 12H5', 'M11 6l-6 6 6 6'] },
  'arrow-right': { paths: ['M5 12h14', 'M13 6l6 6-6 6'] },
  'arrow-down': { paths: ['M12 5v14', 'M6 13l6 6 6-6'] },
  'chevron-down': { paths: ['M6 9l6 6 6-6'] },
  'chevron-up': { paths: ['M6 15l6-6 6 6'] },
  'chevron-right': { paths: ['M9 6l6 6-6 6'] },
  // Marks.
  check: { paths: ['M5 12.5l4.5 4.5L19 7.5'] },
  x: { paths: ['M6 6l12 12', 'M18 6L6 18'] },
  star: { paths: ['M12 3.2l2.7 5.5 6 .9-4.35 4.25 1.03 6L12 17l-5.38 2.85 1.03-6L3.3 9.6l6-.9z'], fill: true },
  // Sections of the site (the header).
  gamepad: { paths: ['M7 8h10a5 5 0 0 1 4.8 6.3l-.9 3.3a2.4 2.4 0 0 1-4.2.8L14.5 16h-5l-2.2 2.4a2.4 2.4 0 0 1-4.2-.8l-.9-3.3A5 5 0 0 1 7 8z', 'M7.5 10.5v4', 'M5.5 12.5h4', 'M15.5 12h.01', 'M17.5 14h.01'] },
  users: { paths: ['M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', 'M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6', 'M16 4.3a3.5 3.5 0 0 1 0 6.4', 'M18 14.4c2 .8 3.5 2.8 3.5 5.6'] },
  newspaper: { paths: ['M4 5h13v14H6a2 2 0 0 1-2-2z', 'M17 9h3v8a2 2 0 0 1-2 2h-1', 'M7.5 9h6', 'M7.5 12.5h6', 'M7.5 16h4'] },
  'plus-circle': { paths: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 8v8', 'M8 12h8'] },
  'alert-triangle': { paths: ['M10.3 4.2 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z', 'M12 9.5v4.5', 'M12 17.2v.3'] },
  search: { paths: ['M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15z', 'M16 16l4.5 4.5'] },
  // Things: what a page or an edit is about.
  book: { paths: ['M3 5.5c3-1.2 6-1 9 1 3-2 6-2.2 9-1v13.5c-3-1.2-6-1-9 1-3-2-6-2.2-9-1z', 'M12 6.5v14'] },
  question: { paths: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M9.6 9.3a2.5 2.5 0 1 1 3.4 2.6c-.6.3-1 .8-1 1.6', 'M12 16.8v.2'] },
  image: { paths: ['M3 5h18v14H3z', 'M21 16l-5-5-8 8', 'M8 9.5h.01'] },
  user: { paths: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7'] },
  link: { paths: ['M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1', 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'] },
  text: { paths: ['M4 6h16', 'M4 10h16', 'M4 14h11', 'M4 18h7'] },
  calendar: { paths: ['M4 6h16v14H4z', 'M4 10h16', 'M8 3v4', 'M16 3v4'] },
  globe: { paths: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M3 12h18', 'M12 3c2.4 2.5 3.6 5.5 3.6 9s-1.2 6.5-3.6 9', 'M12 3c-2.4 2.5-3.6 5.5-3.6 9s1.2 6.5 3.6 9'] },
  chart: { paths: ['M6 20v-6', 'M12 20V8', 'M18 20V4'] },
  shield: { paths: ['M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z'] },
  'shield-alert': { paths: ['M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', 'M12 8v5', 'M12 16v.5'] },
  file: { paths: ['M6 3h8l4 4v14H6z', 'M14 3v4h4', 'M9 12h6', 'M9 16h6'] },
  megaphone: { paths: ['M4 10v4h3l6 4V6l-6 4z', 'M16.5 9a4 4 0 0 1 0 6'] },
  message: { paths: ['M4 5h16v11H9l-5 4z'] },
  // The war context of a person or a studio (src/components/WarBadge.astro): service, remembrance, the wounded.
  'war-service': { paths: ['M12 2.8 19.5 6v5.4c0 4.6-3.2 8.4-7.5 9.8-4.3-1.4-7.5-5.2-7.5-9.8V6z'], fill: true },
  'war-remembrance': { paths: ['M12 2.5c.6 3 3.9 4.9 3.9 9.1a3.9 3.9 0 0 1-7.8 0c0-1.9.9-3.2 1.9-4.2.1 1.6.9 2.6 1.8 2.9-.3-2.8-.6-5.2.2-7.8z', 'M8 17.5h8l-1 4h-6z'], fill: true },
  'war-affected': { paths: ['M12 20.3s-7.5-4.6-7.5-10.4A4.2 4.2 0 0 1 12 7.4a4.2 4.2 0 0 1 7.5 2.5c0 5.8-7.5 10.4-7.5 10.4z'], fill: true },
  // Privacy («Про каталог»): what the site does not keep.
  'no-cookies': { paths: ['M12 3a9 9 0 1 0 9 9 3 3 0 0 1-3-3 3 3 0 0 1-3-3 3 3 0 0 1-3-3Z', 'M8.5 11.5h.01', 'M15 15.5h.01', 'M10 16h.01', 'M4 4l16 16'] },
  visits: { paths: ['M4 20V10', 'M10 20V4', 'M16 20v-7', 'M22 20H2'] },
  'user-x': { paths: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M4 21a8 8 0 0 1 12.5-6.6', 'M17 17l4 4m0-4-4 4'] },
  'browser-check': { paths: ['M3 5h18v14H3z', 'M3 9h18', 'M7 7h.01', 'M10 7h.01', 'M9.5 14.5l2 2 3.5-4'] },
  inbox: { paths: ['M4 13h4l1.5 2.5h5L16 13h4', 'M5.5 5h13L20 13v6H4v-6Z'] },
  // Something came in: a game proposed to the catalog.
  'inbox-in': { paths: ['M4 13h4l1.5 2.5h5L16 13h4', 'M4 13v7h16v-7', 'M12 3v8.5', 'M8.5 8 12 11.5 15.5 8'] },
  fingerprint: { paths: ['M12 11v4', 'M8.5 7.5a5 5 0 0 1 8.5 3.5c0 3-.5 5.5-1.5 7.5', 'M7 11c0 2.5-.5 4.5-1.5 6', 'M12 3a8 8 0 0 1 8 8c0 1.5-.1 3-.4 4.4', 'M4 11a8 8 0 0 1 1.4-4.5'] },
} satisfies Record<string, IconDef>;

export type IconName = keyof typeof icons;

/**
 * An icon as SVG markup, for the scripts that build rows in the browser (the pages use Icon.astro, which draws the
 * same). `size` in pixels; the class `ui-icon` and any given carry the look (src/styles/icon.css).
 */
export function iconSvg(name: IconName, { size = 18, className = '' }: { size?: number; className?: string } = {}): string {
  const icon: IconDef = icons[name];
  const paint = icon.fill ? 'fill="currentColor" stroke="none"'
    : 'fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"';
  return `<svg class="${['ui-icon', className].filter(Boolean).join(' ')}" data-icon="${name}" viewBox="0 0 24 24" width="${size}" height="${size}" `
    + `aria-hidden="true" focusable="false" ${paint}>${icon.paths.map(d => `<path d="${d}"/>`).join('')}</svg>`;
}

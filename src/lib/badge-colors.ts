// Colours of the release status and engine badges, shared by game cards and the game page poster.
// Close to the colours readers know from game forums: finished games blue, abandoned orange, each engine its own.
type Colors = { bg: string; fg: string };

export const statusColors: Record<string, Colors> = {
  released: { bg: '#1f6fd1', fg: '#ffffff' },
  cancelled: { bg: '#e07b16', fg: '#1d1206' },
  in_development: { bg: '#2e7d4f', fg: '#ffffff' },
  early_access: { bg: '#18808a', fg: '#ffffff' },
  announced: { bg: '#5b5f8f', fg: '#ffffff' },
};
const unknownStatus: Colors = { bg: '#515a68', fg: '#f6f7f9' };

export const engineColors: Record<string, Colors> = {
  renpy: { bg: '#9b4fd1', fg: '#ffffff' },
  unity: { bg: '#e8562a', fg: '#ffffff' },
  unreal: { bg: '#1d4ea8', fg: '#ffffff' },
  rpgmaker: { bg: '#2b7de0', fg: '#ffffff' },
  web: { bg: '#5f9e3a', fg: '#ffffff' },
  godot: { bg: '#2f8f9d', fg: '#ffffff' },
  gamemaker: { bg: '#3f8f5f', fg: '#ffffff' },
  construct: { bg: '#3f8f5f', fg: '#ffffff' },
  twine: { bg: '#b24a6e', fg: '#ffffff' },
  other: { bg: '#8bc34a', fg: '#14240a' },
};

const style = ({ bg, fg }: Colors) => `--badge-bg:${bg};--badge-fg:${fg}`;
export const statusStyle = (status: string) => style(statusColors[status] ?? unknownStatus);
export const engineStyle = (tone: string) => style(engineColors[tone] ?? engineColors.other);

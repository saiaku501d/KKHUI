// Один рушій на гру. Пізніше за потреби можна перейти до масиву рушіїв.
// Невідомі значення показуються нейтрально — не вгадуємо рушій за жанром.
export function getEngineBadge(value?: string | null): { label: string; tone: string } | null {
  const name = String(value ?? '').trim();
  if (!name) return null;
  const key = name.toLocaleLowerCase('uk-UA').replace(/[\s_-]+/g,' ').trim();
  if (/^(ren'py|renpy|ren py)$/.test(key)) return { label: "Ren'Py", tone: 'renpy' };
  if (key === 'unity') return { label:'Unity',tone:'unity' };
  if (key === 'unreal engine' || /^unreal engine [345]$/.test(key) || key === 'unreal') {
    return { label:name.replace(/^unreal/i,'Unreal'), tone:'unreal' };
  }
  if (key === 'godot' || key === 'godot engine') return { label:'Godot',tone:'godot' };
  if (key.startsWith('rpg maker') || key === 'rpgm') return { label:name, tone:'rpgmaker' };
  if (key === 'gamemaker' || key === 'game maker' || key.startsWith('gamemaker studio')) {
    return {label:name,tone:'gamemaker'};
  }
  if (key === 'construct' || /^construct [23]$/.test(key)) return {label:name,tone:'construct'};
  if (key === 'twine') return {label:'Twine',tone:'twine'};
  if (key === 'web' || key === 'html' || key === 'html5') return {label:name,tone:'web'};
  return {label:name,tone:'other'};
}

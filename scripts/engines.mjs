// Game engines: the names the catalog shows and filters by, the spellings they are known by, and the version a name
// may carry («Unreal Engine 4.27» → «Unreal Engine» and «4.27»). The version is kept apart (field engineVersion), so
// that every version of an engine is one choice in the catalog's filter and one colour of badge. An engine the list
// does not know keeps the name it was given, with no version taken out of it.

/**
 * Known engines: the name shown, the badge colour (src/lib/badge-colors.ts), spellings, and — for an engine whose
 * editions are not numbers — what may follow the name as its version (a regular expression's source).
 */
export const engines = [
  {name: "Ren'Py", tone: "renpy", aliases: ["ren'py", "renpy", "ren py"]},
  {name: "Unity", tone: "unity", aliases: ["unity", "unity3d", "unity engine"]},
  {name: "Unreal Engine", tone: "unreal", aliases: ["unreal engine", "unreal", "ue"]},
  {name: "Godot", tone: "godot", aliases: ["godot engine", "godot"]},
  {name: "RPG Maker", tone: "rpgmaker", aliases: ["rpg maker", "rpgmaker", "rpgm"], versions: "^(mv|mz|vx ace|vx|xp|2000|2003|\\d+)$"},
  {name: "GameMaker", tone: "gamemaker", aliases: ["gamemaker studio", "game maker studio", "gamemaker", "game maker", "gms"]},
  {name: "Construct", tone: "construct", aliases: ["construct"]},
  {name: "Twine", tone: "twine", aliases: ["twine"]},
  {name: "HTML", tone: "web", aliases: ["html5", "html", "web"]},
  {name: "UNIGINE", tone: "other", aliases: ["unigine engine", "unigine"]},
];

/** The longest a version may be: a version, not a description. */
export const engineVersionLimit = 20;

/**
 * The engine tools for a list of engines. Self-contained, so that the local panel's page runs the same code in the
 * browser (it is sent there as text, with the list).
 */
export function makeEngineTools(list) {
  // What a version looks like when nothing else is said: digits with dots and a suffix — 4.27, 5, 8.2.1, 2022.3.10f1.
  const genericVersion = /^v?\d+(?:\.\d+)*[a-z]?\d*$/i;
  const keyOf = text => String(text ?? "").replace(/[’ʼ`]/g, "'").toLocaleLowerCase("en").replace(/[\s_-]+/g, " ").trim();
  const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Longest spellings first, so that «gamemaker studio 2» is GameMaker 2, not GameMaker «studio 2».
  const spellings = list.flatMap(engine => engine.aliases.map(alias => ({engine, alias, rest: new RegExp(`^${escape(alias)} ?(.+)$`)})))
    .sort((a, b) => b.alias.length - a.alias.length);

  // A known engine and the version after its name, or null. A version must look like one: «Unreal Engine 4.27»,
  // «UE5», «RPG Maker MZ» — not «Unity Hub» or «Godot something».
  const match = text => {
    const key = keyOf(text);
    if (!key) return null;
    for (const {engine, alias, rest} of spellings) {
      if (key === alias) return {engine, version: null};
      const tail = rest.exec(key)?.[1]?.trim().replace(/^(version|ver\.?) /, "");
      if (tail && (engine.versions ? new RegExp(engine.versions, "i") : genericVersion).test(tail)) {
        return {engine, version: engine.versions ? tail.toUpperCase() : tail.replace(/^v/i, "")};
      }
    }
    return null;
  };

  /** The engine's name to show and filter by: a known one in its own spelling, any other as written. Null for none. */
  const engineName = text => {
    const name = String(text ?? "").trim();
    return name ? match(name)?.engine.name ?? name : null;
  };

  /**
   * An engine as typed, split into its name and version: «Unreal Engine 4.27» → {engine: "Unreal Engine",
   * version: "4.27"}. A version given apart wins over one in the name. Without a version in the name the name stays
   * as typed, so that saving a game does not rewrite an engine nobody touched.
   */
  const splitEngine = (text, versionText = "") => {
    const name = String(text ?? "").trim();
    const given = String(versionText ?? "").trim();
    if (!name) return {engine: null, version: given || null};
    const found = match(name);
    if (found?.version) return {engine: found.engine.name, version: given || found.version};
    return {engine: name, version: given || null};
  };

  return {
    engineName, splitEngine,
    /** The badge colour of an engine: its own for a known one, a neutral one for any other. */
    engineTone: text => match(text)?.engine.tone ?? "other",
    /** Whether a name carries a version that belongs apart: «Unreal Engine 4.27». */
    hasVersionInName: text => Boolean(match(text)?.version),
  };
}

export const {engineName, splitEngine, engineTone, hasVersionInName} = makeEngineTools(engines);

/** An engine with its version, as the game's page shows it: «Unreal Engine 4.27». */
export const engineWithVersion = (engine, version) =>
  [engineName(engine), String(version ?? "").trim()].filter(Boolean).join(" ") || null;

/** The panel's script: the same tools in the browser, as `engineTools`. */
export const engineToolsScript = () => `const engineTools = (${makeEngineTools})(${JSON.stringify(engines).replaceAll("<", "\\u003c")});`;

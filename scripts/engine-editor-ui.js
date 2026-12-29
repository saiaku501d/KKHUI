// The engine fields of the game editor: an engine typed with its version («Unreal Engine 4.27») is split into the
// engine and its version as soon as it is typed, so the editor sees what will be saved. The server splits it again.
import {splitEngine} from "/admin/engines.mjs";

const engine = document.getElementById("engine");
const version = document.getElementById("engineVersion");
if (engine && version) {
  engine.addEventListener("change", () => {
    const split = splitEngine(engine.value, "");
    if (!split.version || split.engine === engine.value.trim()) return;
    engine.value = split.engine;
    // A version typed by hand stays; the one from the name fills an empty field.
    if (!version.value.trim()) version.value = split.version;
    engine.dispatchEvent(new Event("input", {bubbles: true}));
    version.dispatchEvent(new Event("input", {bubbles: true}));
  });
}

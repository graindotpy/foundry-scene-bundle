import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { countScripts, linksOf, lost, modulesIn, prepareImport, readManifest, tidyForExport } from "../scripts/bundle.mjs";

const id = letter => letter.repeat(16);
const world = { has: () => false, user: id("u"), newId: () => id("n"), sameSystem: true, isActive: () => true, extensions: ["webp"] };

test("everything that a scene points at is found", () => {
  const links = linksOf({
    _id: id("s"), journal: id("a"), playlist: id("b"), notes: [{ entryId: id("c") }, { entryId: null }], tokens: [{ actorId: id("d") }, { actorId: id("d") }],
    regions: [{ behaviors: [{ system: { uuid: `Macro.${id("e")}`, destinations: [`Scene.${id("f")}.Region.${id("r")}`, `Scene.${id("s")}.Region.${id("r")}`] } }] }],
    flags: { x: { from: `Compendium.world.things.Item.${id("g")}` } }, _stats: { duplicateSource: `Scene.${id("h")}` }
  });
  assert.deepEqual(links.map(({ type, id }) => type + id[0]), ["JournalEntrya", "Playlistb", "JournalEntryc", "Actord", "Macroe", "Scenef"]);
});

test("the modules that a scene uses are found", () => {
  const scene = { flags: { "grainserver-parallax": { areas: [1] }, fxmaster: { effects: {} }, empty: {}, core: { a: 1 }, dnd5e: { a: 1 } },
    tiles: [{ _id: id("t"), flags: { "tile-module": { on: true } } }], regions: [{ behaviors: [{ _id: id("b"), type: "rain.stop" }, { _id: id("c"), type: "suppressWeather" }] }] };
  assert.deepEqual([...modulesIn([scene], "dnd5e")].sort(), ["fxmaster", "grainserver-parallax", "rain", "tile-module"]);
});

test("what only means something in the old world stays behind", () => {
  const scene = { _id: id("s"), folder: id("f"), sort: 5, active: true, navOrder: 3, tokens: [{ _movementHistory: [1] }], flags: { foundrykeeper: { exclude: true, page: "x" }, other: { folder: 1 } } };
  assert.deepEqual(tidyForExport(scene), { _id: id("s"), tokens: [{}], flags: { foundrykeeper: { exclude: true }, other: { folder: 1 } } });
  assert.deepEqual(tidyForExport({ pages: [{ flags: { foundrykeeper: { page: "x" } } }] }), { pages: [{ flags: {} }] });
  assert.equal(scene.active, true);
});

test("in a new world everything keeps its id, belongs to the Gamemaster and is hidden", () => {
  const { scenes: [scene], linked, copies } = prepareImport({
    scenes: [{ _id: id("s"), name: "Hall", active: true, ownership: { default: 2, [id("p")]: 3 }, drawings: [{ _id: id("d"), author: id("p") }], notes: [{ _id: id("e"), author: null }], flags: { x: { author: "me" } } }],
    linked: { JournalEntry: [{ _id: id("j"), ownership: { default: 2, [id("p")]: 3 } }] }
  }, world);
  assert.equal(scene._id, id("s"));
  assert.deepEqual([scene.active, scene.navigation, scene.ownership], [false, false, { default: 0, [id("u")]: 3 }]);
  assert.deepEqual([scene.drawings[0].author, scene.notes[0].author, scene.flags.x.author], [id("u"), null, "me"]);
  assert.deepEqual(linked.JournalEntry[0].ownership, { default: 2, [id("u")]: 3 });
  assert.deepEqual(copies, []);
});

test("a scene that is there already is copied, and ways to it lead to the copy", () => {
  const taken = new Set([`Scene.${id("s")}`, `JournalEntry.${id("j")}`]);
  const { scenes, linked, reused, copies } = prepareImport({
    scenes: [{ _id: id("s"), name: "Hall" }, { _id: id("t"), name: "Upstairs", regions: [{ behaviors: [{ system: { destinations: [`Scene.${id("s")}.Region.${id("r")}`] } }] }] }],
    linked: { JournalEntry: [{ _id: id("j") }, { _id: id("k") }] }
  }, { ...world, has: (type, id) => taken.has(`${type}.${id}`) });
  assert.deepEqual(scenes.map(({ _id }) => _id), [id("n"), id("t")]);
  assert.deepEqual(scenes[1].regions[0].behaviors[0].system.destinations, [`Scene.${id("n")}.Region.${id("r")}`]);
  assert.deepEqual([linked.JournalEntry.map(({ _id }) => _id), reused, copies], [[id("k")], 1, ["Hall"]]);
});

test("what can't work in this world stays out", () => {
  const bundle = { scenes: [{ _id: id("s"), tokens: [{}], regions: [{ behaviors: [{ type: "rain.stop" }, { type: "teleportToken" }] }] }], linked: { Actor: [{ _id: id("a") }], Macro: [{ _id: id("m") }] } };
  const { scenes: [scene], linked, leftOut } = prepareImport(bundle, { ...world, sameSystem: false, isActive: () => false });
  assert.deepEqual([scene.tokens, scene.regions[0].behaviors, Object.keys(linked), leftOut], [[], [{ type: "teleportToken" }], ["Macro"], ["system", "rain"]]);
});

test("macros and scripts are counted", () => {
  assert.equal(countScripts({ scenes: [{ regions: [{ behaviors: [{ type: "executeScript" }, { type: "pauseGame" }] }] }], linked: { Macro: [{}, {}] } }), 3);
});

test("what went missing is noticed", () => {
  const made = { _source: { tiles: [], walls: [] }, tiles: new Map([[1, 1]]), walls: new Map(), get templates() { throw new Error("Foundry 14 warns about this one"); } };
  assert.deepEqual(lost({ tiles: [1, 2, 3], walls: [], templates: [1] }, made), [{ key: "tiles", missing: 2 }]);
});

test("only a bundle is read as a bundle", () => {
  const good = { module: "grainserver-scene-bundle", format: 1, scenes: [{}] };
  assert.equal(readManifest(JSON.stringify(good)).format, 1);
  for ( const text of ["", "[]", "null", JSON.stringify({ ...good, scenes: [] }), JSON.stringify({ ...good, module: "x" })] ) assert.throws(() => readManifest(text), /isn't a scene bundle/);
  assert.throws(() => readManifest(JSON.stringify({ ...good, format: 2 })), /newer version/);
});

test("every text that the code asks for exists, and every text is used", () => {
  const read = file => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const flat = (data, path = "") => Object.entries(data).flatMap(([key, value]) => (typeof value === "string") ? [path + key] : flat(value, `${path}${key}.`));
  const have = new Set(flat(JSON.parse(read("lang/en.json")).GSSB)), code = ["main", "export", "import"].map(name => read(`scripts/${name}.mjs`)).join("\n");
  const asked = new Set([...code.matchAll(/GSSB\.([A-Za-z.]+[A-Za-z])["'`]/g), ...code.matchAll(/\bsay\("([A-Za-z.]+)"/g)].map(([, key]) => key));
  const inImport = new Set([...read("scripts/import.mjs").matchAll(/\bsay\("([A-Za-z]+)"/g)].map(([, key]) => key));
  const keys = [...asked].map(key => (inImport.has(key) && !have.has(key)) ? `Import.${key}` : key);
  assert.deepEqual(keys.filter(key => !have.has(key)), []);
  assert.deepEqual([...have].filter(key => !keys.includes(key) && !key.startsWith("Kinds.")), []);
});

test("a copy keeps the paths of its files, also when they have the scene's id in them", () => {
  const thumb = `files/1-scenes/${id("s")}-thumb.webp`, page = `files/2-it's/a ${id("s")}.png`.replace(" ", "%20");
  const { scenes: [scene], linked } = prepareImport({
    scenes: [{ _id: id("s"), name: "Hall", thumb, flags: { x: { [id("s")]: { picture: page }, web: `https://example.com/${id("s")}.webp` } } }],
    linked: { JournalEntry: [{ _id: id("j"), text: `<img src="${page}">@UUID[Scene.${id("s")}]{Hall}` }] }
  }, { ...world, has: type => type === "Scene", extensions: ["webp", "png"] });
  assert.deepEqual([scene._id, scene.thumb, scene.flags.x], [id("n"), thumb, { [id("n")]: { picture: page }, web: `https://example.com/${id("s")}.webp` }]);
  assert.equal(linked.JournalEntry[0].text, `<img src="${page}">@UUID[Scene.${id("n")}]{Hall}`);
});

/**
 * What goes into a bundle and what has to change before it can go into another world. Nothing here needs Foundry.
 */

import { mapPaths } from "./paths.mjs";

export const MOD = "grainserver-scene-bundle";
export const FORMAT = 1;

/** Kinds of things that a scene can point at, in the order in which they are made in the other world. */
export const LINKED = ["Playlist", "JournalEntry", "Macro", "Item", "RollTable", "Cards", "Actor"];

/** The collections in a scene. A scene from Foundry 13 has no levels, one from 14 no templates. */
export const EMBEDDED = ["levels", "tiles", "walls", "lights", "sounds", "drawings", "regions", "notes", "tokens", "templates"];

/** Settings that belong to nobody's module. */
const NOT_MODULES = new Set(["core", "world", "exportSource"]);

/** Do something with every object in saved data, except where modules and game systems keep their own things. */
function everyRecord(data, visit) {
  if ( Array.isArray(data) ) data.forEach(item => everyRecord(item, visit));
  else if ( data && (typeof data === "object") ) {
    visit(data);
    for ( const [key, value] of Object.entries(data) ) if ( !["flags", "system"].includes(key) ) everyRecord(value, visit);
  }
}

/** Every text in saved data, but for the notes that Foundry keeps on where a thing came from. */
function* texts(data) {
  if ( typeof data === "string" ) yield data;
  else if ( data && (typeof data === "object") ) for ( const [key, value] of Object.entries(data) ) if ( key !== "_stats" ) yield* texts(value);
}

/**
 * What does a scene point at in its world?
 * @param {object} scene    As it is saved
 * @returns {{type: string, id: string}[]}    Scenes too, but not the scene itself
 */
export function linksOf(scene) {
  const links = new Map();
  const add = (type, id) => { if ( id && !((type === "Scene") && (id === scene._id)) ) links.set(`${type}.${id}`, { type, id }); };
  add("JournalEntry", scene.journal);
  add("Playlist", scene.playlist);
  for ( const { entryId } of scene.notes ?? [] ) add("JournalEntry", entryId);
  for ( const { actorId } of scene.tokens ?? [] ) add("Actor", actorId);
  const uuid = new RegExp(`(?<!\\bCompendium\\.[\\w-]+\\.[\\w-]+\\.)\\b(Scene|${LINKED.join("|")})\\.([A-Za-z0-9]{16})\\b`, "g");
  for ( const text of texts(scene) ) for ( const [, type, id] of text.matchAll(uuid) ) add(type, id);
  return [...links.values()];
}

/**
 * Which modules does this data need?
 * @param {object[]} documents    As they are saved
 * @param {string} system         The game system, whose own settings don't count
 * @returns {Set<string>}         Their ids. Some may be long gone from this world.
 */
export function modulesIn(documents, system) {
  const found = new Set();
  const look = data => {
    if ( Array.isArray(data) ) return data.forEach(look);
    if ( !data || (typeof data !== "object") ) return;
    for ( const [key, value] of Object.entries(data) ) {
      if ( (key === "flags") && value && (typeof value === "object") ) {
        for ( const [id, flags] of Object.entries(value) ) if ( flags && ((typeof flags !== "object") || Object.keys(flags).length) ) found.add(id);
      }
      else if ( key !== "system" ) look(value);
    }
    // Things of a kind that a module adds, such as a region's behaviour, are called "module.kind".
    if ( ("_id" in data) && (typeof data.type === "string") && data.type.includes(".") ) found.add(data.type.split(".")[0]);
  };
  look(documents);
  for ( const id of [...NOT_MODULES, system, MOD] ) found.delete(id);
  return found;
}

/** Take out what only means something in the world where it was saved. */
export function tidyForExport(document) {
  const data = structuredClone(document);
  for ( const key of ["folder", "sort", "active", "navOrder"] ) delete data[key];
  everyRecord(data, record => {
    // FoundryKeeper's settings tie a page to its page in LegendKeeper. Two worlds must not both keep that one up to date.
    const keeper = record.flags?.foundrykeeper;
    if ( keeper ) {
      if ( keeper.exclude ) record.flags.foundrykeeper = { exclude: keeper.exclude };
      else delete record.flags.foundrykeeper;
    }
    // Where tokens have walked, with who moved them.
    delete record._movementHistory;
  });
  return data;
}

/**
 * Give scenes new ids, and change everything that points at them along.
 * @param {object} documents
 * @param {Map<string, string>} ids    The new ids by the old ones
 * @param {string[]} extensions        Of media files. Their paths stay as they are: a scene's thumbnail has the scene's id in its name.
 */
function changeIds(documents, ids, extensions) {
  const text = JSON.stringify(documents);
  if ( !ids.size ) return JSON.parse(text);
  const old = [...ids.keys()], paths = new Set();
  mapPaths(documents, path => { if ( old.some(id => path.includes(id)) ) paths.add(path); }, extensions);
  // Whichever comes first at a spot is taken, so a path is passed over whole, with the ids in it.
  const escape = part => JSON.stringify(part).slice(1, -1).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = [...[...paths].sort((a, b) => b.length - a.length), ...old].map(escape);
  return JSON.parse(text.replace(new RegExp(parts.join("|"), "g"), part => ids.get(part) ?? part));
}

/**
 * Get a bundle's documents ready for this world.
 * @param {{scenes: object[], linked: Record<string, object[]>}} documents
 * @param {object} world
 * @param {(type: string, id: string) => boolean} world.has    Is there a thing with this id?
 * @param {string} world.user                                  Who will own everything
 * @param {() => string} world.newId
 * @param {boolean} world.sameSystem                           Does this world have the bundle's game system?
 * @param {(id: string) => boolean} world.isActive             Is this module turned on?
 * @param {string[]} world.extensions                          Of media files, without their dots
 * @returns {{scenes: object[], linked: Record<string, object[]>, reused: number, copies: string[], leftOut: string[]}}
 */
export function prepareImport({ scenes, linked }, { has, user, newId, sameSystem, isActive, extensions }) {
  // A scene that is here already gets a copy with an id of its own. Whatever pointed at the scene then points at the copy.
  const copies = scenes.filter(({ _id }) => has("Scene", _id));
  const ready = changeIds({ scenes, linked }, new Map(copies.map(({ _id }) => [_id, newId()])), extensions), leftOut = [];

  // Actors and items only work in the game system that they were made for.
  if ( !sameSystem ) {
    const count = (ready.linked.Actor?.length ?? 0) + (ready.linked.Item?.length ?? 0);
    delete ready.linked.Actor;
    delete ready.linked.Item;
    for ( const scene of ready.scenes ) scene.tokens = [];
    if ( count ) leftOut.push("system");
  }

  // What is here already is used as it is, so nothing in this world changes.
  let reused = 0;
  for ( const [type, documents] of Object.entries(ready.linked) ) {
    ready.linked[type] = documents.filter(({ _id }) => !has(type, _id));
    reused += documents.length - ready.linked[type].length;
  }

  for ( const scene of ready.scenes ) {
    // Foundry refuses a scene with behaviours that it doesn't know.
    for ( const region of scene.regions ?? [] ) {
      region.behaviors = (region.behaviors ?? []).filter(({ type }) => {
        const module = type?.includes(".") ? type.split(".")[0] : null;
        if ( !module || isActive(module) ) return true;
        if ( !leftOut.includes(module) ) leftOut.push(module);
        return false;
      });
    }
    Object.assign(scene, { active: false, navigation: false, ownership: { default: 0 } });
  }
  everyRecord([ready.scenes, ready.linked], record => {
    if ( record.author ) record.author = user;
    if ( record.ownership && (typeof record.ownership === "object") ) {
      const everyone = record.ownership.default;
      record.ownership = { ...(everyone === undefined ? {} : { default: everyone }), ...("_id" in record ? { [user]: 3 } : {}) };
    }
  });
  return { ...ready, reused, copies: copies.map(({ name }) => name), leftOut };
}

/** How many macros and scripts would come along? They can do anything that their owner can. */
export function countScripts({ scenes, linked }) {
  const behaviours = scenes.flatMap(({ regions }) => regions ?? []).flatMap(({ behaviors }) => behaviors ?? []);
  return (linked.Macro?.length ?? 0) + behaviours.filter(({ type }) => type === "executeScript").length;
}

/**
 * Which things didn't make it?
 * @param {object} wanted    The scene as it is in the bundle
 * @param {object} made      The scene in this world. Templates of Foundry 13 are regions in 14, so what it has no place for doesn't count.
 */
export function lost(wanted, made) {
  return EMBEDDED.filter(key => key in made._source).flatMap(key => {
    const missing = (wanted[key]?.length ?? 0) - made[key].size;
    return missing > 0 ? [{ key, missing }] : [];
  });
}

/** Read what a bundle says about itself, and refuse what isn't one. */
export function readManifest(text) {
  let manifest;
  try { manifest = JSON.parse(text); } catch { /* Handled below. */ }
  if ( (manifest?.module !== MOD) || !Array.isArray(manifest.scenes) || !manifest.scenes.length ) throw new Error("This file isn't a scene bundle.");
  if ( manifest.format > FORMAT ) throw new Error("This bundle was made with a newer version of Scene Bundle. Update the module first.");
  return manifest;
}

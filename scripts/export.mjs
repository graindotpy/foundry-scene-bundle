/** Collects everything that belongs to scenes and puts it in one file. */
import { FORMAT, LINKED, MOD, linksOf, modulesIn, tidyForExport } from "./bundle.mjs";
import { KIND, decode, encode, folderOf, mapPaths, nameOf, placer, readPath } from "./paths.mjs";
import { crc32, writeZip } from "./zip.mjs";

/** Folders that come with Foundry. People can have folders with these names too. */
const FOUNDRY_FOLDERS = new Set(["canvas", "cards", "css", "docs", "fonts", "icons", "lang", "nue", "scripts", "sounds", "toolclips", "tours", "ui"]);

export const extensions = () => Object.keys(CONST.UPLOADABLE_FILE_EXTENSIONS);
export const filePicker = () => foundry.applications.apps.FilePicker.implementation;
const collectionOf = type => game.collections.get(type);

/** Scenes that these scenes lead to, and that aren't among them. */
export function linkedScenes(scenes) {
  const ids = new Set(scenes.flatMap(scene => linksOf(scene.toObject())).filter(({ type }) => type === "Scene").map(({ id }) => id));
  return [...ids].map(id => game.scenes.get(id)).filter(scene => scene && !scenes.includes(scene));
}

/** Get the scenes and what they point at. */
function gather(scenes, { tokens, journals, playlists }) {
  const linked = {}, leftOut = { players: [], scenes: linkedScenes(scenes).map(({ name }) => name) };
  const data = scenes.map(scene => tidyForExport(scene.toObject()));
  for ( const scene of data ) {
    scene.tokens = scene.tokens.filter(({ actorId, name }) => {
      if ( !tokens ) return false;
      if ( !game.actors.get(actorId)?.hasPlayerOwner ) return true;
      leftOut.players.push(name);
      return false;
    });
    if ( !journals ) Object.assign(scene, { journal: null, journalEntryPage: null });
    if ( !playlists ) Object.assign(scene, { playlist: null, playlistSound: null });
  }
  const wanted = { Actor: tokens, JournalEntry: journals, Playlist: playlists };
  for ( const { type, id } of data.flatMap(linksOf) ) {
    const document = (LINKED.includes(type) && (wanted[type] !== false)) ? collectionOf(type)?.get(id) : null;
    if ( !document || linked[type]?.some(({ _id }) => _id === id) ) continue;
    if ( (type === "Actor") && document.hasPlayerOwner ) continue;
    (linked[type] ??= []).push(tidyForExport(document.toObject()));
  }
  return { documents: { scenes: data, linked }, leftOut };
}

/** Looks in folders on the server, and in each of them only once. */
function browser() {
  const seen = new Map();
  return (source, folder, options) => {
    const key = `${source}:${folder}`;
    if ( !seen.has(key) ) {
      seen.set(key, filePicker().browse(source, encode(folder), options).then(({ files }) => files.map(decode), () => []));
    }
    return seen.get(key);
  };
}

/**
 * Find every file that is mentioned.
 * @returns {Promise<{places: Map<string, {from: string, place: string}>, files: Map<string, string>, modules: Set<string>, web: string[], missing: string[]}>}
 *   places: what goes where, by the path as it is written. files: every file to pack, by its path on the server.
 */
async function findFiles(documents) {
  const written = new Set();
  mapPaths(documents, path => { written.add(path); }, extensions());
  const home = `${location.origin}${foundry.utils.getRoute("")}`.replace(/\/+$/, "");
  const placeOf = placer(), filesIn = browser();
  const places = new Map(), files = new Map(), modules = new Set(), web = new Set(), missing = new Set();
  for ( const text of written ) {
    const { kind, path, id } = readPath(text, home);
    if ( kind === KIND.module ) modules.add(id);
    else if ( kind === KIND.web ) web.add(path);
    if ( kind !== KIND.file ) continue;
    if ( FOUNDRY_FOLDERS.has(path.split("/")[0]) && (await filesIn("public", folderOf(path))).includes(path) ) continue;
    const place = placeOf(path);
    if ( path.includes("*") ) {
      // One of several pictures, picked when a token is made.
      const matching = folderOf(path).includes("*") ? [] : await filesIn("data", path, { wildcard: true });
      if ( !matching.length ) { missing.add(path); continue; }
      for ( const file of matching ) files.set(file, placeOf(file));
    }
    else files.set(path, place);
    places.set(text, { from: path, place });
  }
  return { places, files, modules, web: [...web], missing: [...missing] };
}

/** Get a file from the server, or null if it isn't there. */
async function download(path) {
  const response = await fetch(foundry.utils.getRoute(encode(path)), { cache: "no-cache" }); // The map may have been redrawn a moment ago.
  if ( response.status === 404 ) return null;
  if ( !response.ok ) throw new Error(game.i18n.format("GSSB.Export.Unreadable", { file: path, status: response.status }));
  return response.blob();
}

/**
 * Put scenes in one file.
 * @param {(Scene|string)[]|Scene|string} scenes    Scenes, or their ids or names
 * @param {object} [options]
 * @param {boolean} [options.tokens=true]       Bring tokens and their actors. Characters of players always stay behind.
 * @param {boolean} [options.journals=true]     Bring the journal entries behind the map's pins
 * @param {boolean} [options.playlists=true]    Bring the scene's playlist
 * @param {(share: number, message: string) => void} [options.onProgress]
 * @returns {Promise<{blob: Blob, filename: string, manifest: object, report: {missing: string[], web: string[], players: string[], scenes: string[]}}>}
 */
export async function exportScenes(scenes, { tokens = true, journals = true, playlists = true, onProgress = () => {} } = {}) {
  if ( !game.user.isGM ) throw new Error(game.i18n.localize("GSSB.OnlyGM"));
  scenes = [scenes].flat().map(scene => {
    const found = (typeof scene === "string") ? (game.scenes.get(scene) ?? game.scenes.getName(scene)) : scene;
    if ( !found ) throw new Error(game.i18n.format("GSSB.Export.NoScene", { scene }));
    return found;
  });
  if ( !scenes.length ) throw new Error(game.i18n.localize("GSSB.Export.Nothing"));
  onProgress(0, game.i18n.localize("GSSB.Export.Looking"));
  const { documents, leftOut } = gather(scenes, { tokens, journals, playlists });
  const { places, files, modules, web, missing } = await findFiles(documents);

  const packed = [], gone = new Set();
  let done = 0;
  for ( const [path, place] of files ) {
    onProgress(done++ / files.size, game.i18n.format("GSSB.Export.Packing", { file: nameOf(path) }));
    const blob = await download(path);
    if ( !blob ) { gone.add(path); continue; }
    packed.push({ name: place, blob, crc: crc32(new Uint8Array(await blob.arrayBuffer())) });
  }
  const here = path => path.includes("*") || !gone.has(path);
  const moved = mapPaths(documents, text => {
    const { from, place } = places.get(text) ?? {};
    return from && here(from) ? encode(place) : undefined;
  }, extensions());

  // A module that this world doesn't have on any more can't have mattered to how the scene looks.
  const used = [...modulesIn([...documents.scenes, ...Object.values(documents.linked).flat()], game.system.id)].filter(id => game.modules.get(id)?.active);
  const needed = [...new Set([...modules, ...used])].sort().map(id => ({ id, title: game.modules.get(id)?.title ?? id, version: game.modules.get(id)?.version ?? null }));
  // A scene without its thumbnail is no loss: Foundry makes another.
  const thumbs = new Set(documents.scenes.map(({ thumb }) => thumb && readPath(thumb).path));
  for ( const [i, { thumb }] of documents.scenes.entries() ) if ( thumb && gone.has(readPath(thumb).path) ) delete moved.scenes[i].thumb;
  const report = { missing: [...missing, ...gone].filter(path => !thumbs.has(path)), web, players: [...new Set(leftOut.players)], scenes: leftOut.scenes };
  const title = scenes.length === 1 ? scenes[0].name : (scenes.every(({ folder }) => folder && (folder === scenes[0].folder)) ? scenes[0].folder.name
    : game.i18n.format("GSSB.Export.Several", { name: scenes[0].name, count: scenes.length - 1 }));
  const manifest = {
    module: MOD, format: FORMAT, version: game.modules.get(MOD).version, title,
    foundry: game.version, system: { id: game.system.id, title: game.system.title, version: game.system.version },
    scenes: scenes.map(({ id, name }) => ({ id, name })), modules: needed,
    files: packed.map(({ name, blob, crc }) => ({ name, size: blob.size, crc })), report
  };
  const text = (name, data) => {
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    return { name, blob: new Blob([bytes]), crc: crc32(bytes) };
  };
  const blob = writeZip([text("bundle.json", manifest), text("documents.json", moved), ...packed]);
  onProgress(1, game.i18n.localize("GSSB.Export.Done"));
  return { blob, filename: `${title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").trim() || "scene"}.zip`, manifest, report };
}

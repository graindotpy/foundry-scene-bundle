/** Adds the scenes in a bundle to this world. Nothing that is here already is changed. */
import { LINKED, countScripts, lost, prepareImport, readManifest } from "./bundle.mjs";
import { extensions, filePicker } from "./export.mjs";
import { decode, encode, folderOf, isSafePlace, mapPaths, nameOf, slug } from "./paths.mjs";
import { crc32, readZip } from "./zip.mjs";

/**
 * Look inside a bundle, without changing anything.
 * @param {Blob} blob
 * @returns {Promise<{manifest: object, documents: object, entries: Map, warnings: string[], scripts: number}>}
 */
export async function openBundle(blob) {
  const entries = await readZip(blob);
  const read = async name => entries.has(name) ? new TextDecoder().decode(await entries.get(name).read()) : "";
  const manifest = readManifest(await read("bundle.json"));
  const documents = JSON.parse(await read("documents.json"));
  for ( const { name } of manifest.files ) {
    const media = extensions().includes(name.split(".").at(-1).toLowerCase());
    if ( !isSafePlace(name) || !media || !entries.has(name) ) throw new Error(game.i18n.format("GSSB.Import.BadFile", { file: name }));
  }
  if ( foundry.utils.isNewerVersion(manifest.foundry, game.version) ) {
    throw new Error(game.i18n.format("GSSB.Import.NewerFoundry", { theirs: manifest.foundry, ours: game.version }));
  }
  const say = (key, data) => game.i18n.format(`GSSB.Import.${key}`, data), warnings = [];
  for ( const { id, title, version } of manifest.modules ) {
    const mod = game.modules.get(id);
    if ( !mod ) warnings.push(say("ModuleMissing", { title }));
    else if ( !mod.active ) warnings.push(say("ModuleOff", { title }));
    else if ( version && foundry.utils.isNewerVersion(version, mod.version) ) warnings.push(say("ModuleOld", { title, version }));
  }
  if ( manifest.system.id !== game.system.id ) warnings.push(say("OtherSystem", { title: manifest.system.title }));
  else if ( foundry.utils.isNewerVersion(manifest.system.version, game.system.version) ) warnings.push(say("OldSystem", manifest.system));
  return { manifest, documents, entries, warnings, scripts: countScripts(documents) };
}

/** Make a folder with all the folders it is in. */
async function makeFolder(path) {
  const parts = path.split("/");
  for ( let i = 1; i <= parts.length; i++ ) {
    const folder = parts.slice(0, i).join("/");
    // Making a folder that is there already is refused, and so is looking into one that isn't.
    const there = await filePicker().browse("data", folder).then(() => true, () => false);
    if ( !there ) await filePicker().createDirectory("data", folder);
  }
}

/** Put the files on the server. Returns where each of them ended up. */
async function uploadFiles({ manifest, entries }, onProgress) {
  // The name of the folder says what is in it, so the same bundle finds its files there the next time, and another one never touches them.
  const contents = crc32(new TextEncoder().encode(JSON.stringify(manifest.files))).toString(16).padStart(8, "0");
  const root = `worlds/${game.world.id}/scene-bundles/${slug(manifest.title)}-${contents}`;
  const at = new Map(), folders = new Map();
  let done = 0;
  for ( const { name } of manifest.files ) {
    onProgress(0.9 * (done++ / manifest.files.length), game.i18n.format("GSSB.Import.Uploading", { file: nameOf(name) }));
    const folder = `${root}/${folderOf(name).slice("files/".length)}`;
    if ( !folders.has(folder) ) {
      await makeFolder(folder);
      const { files } = await filePicker().browse("data", folder);
      folders.set(folder, new Map(files.map(file => [nameOf(decode(file)), file])));
    }
    let path = folders.get(folder).get(nameOf(name));
    if ( !path ) {
      const type = CONST.UPLOADABLE_FILE_EXTENSIONS[name.split(".").at(-1).toLowerCase()];
      const file = new File([await entries.get(name).read()], nameOf(name), { type });
      const answer = await filePicker().upload("data", folder, file, {}, { notify: false });
      if ( !answer?.path ) throw new Error(game.i18n.format("GSSB.Import.NoUpload", { file: nameOf(name) }));
      path = answer.path;
    }
    at.set(name, path);
  }
  return text => {
    const place = decode(text);
    if ( !place.startsWith("files/") ) return undefined;
    if ( place.includes("*") ) return `${root}/${encode(place.slice("files/".length))}`;
    return at.get(place);
  };
}

/** A folder in the sidebar for things that came along. */
async function sidebarFolder(type, name) {
  const Folder = getDocumentClass("Folder");
  return game.folders.find(folder => (folder.type === type) && (folder.name === name) && !folder.folder) ?? Folder.create({ type, name });
}

/**
 * Add the scenes in a bundle to this world.
 * @param {Blob|object} bundle    The file, or what openBundle made of it
 * @param {object} [options]
 * @param {(share: number, message: string) => void} [options.onProgress]
 * @returns {Promise<{scenes: Scene[], made: number, reused: number, warnings: string[]}>}
 */
export async function importBundle(bundle, { onProgress = () => {} } = {}) {
  if ( !game.user.isGM ) throw new Error(game.i18n.localize("GSSB.OnlyGM"));
  if ( bundle instanceof Blob ) bundle = await openBundle(bundle);
  const { manifest } = bundle, warnings = [...bundle.warnings];
  const ready = prepareImport(bundle.documents, {
    has: (type, id) => !!game.collections.get(type)?.has(id), user: game.user.id, newId: () => foundry.utils.randomID(),
    sameSystem: manifest.system.id === game.system.id, isActive: id => !!game.modules.get(id)?.active, extensions: extensions()
  });
  const placeOf = await uploadFiles(bundle, onProgress);
  const { scenes, linked } = mapPaths({ scenes: ready.scenes, linked: ready.linked }, placeOf, extensions());

  onProgress(0.9, game.i18n.localize("GSSB.Import.Adding"));
  const made = [], folders = [];
  const add = async (type, data) => {
    const Document = getDocumentClass(type);
    // This also brings data from an older version of Foundry up to date, which only the server can do.
    const source = (await Document.fromImport(data)).toObject();
    const document = await Document.create(source, { keepId: true });
    if ( !document ) throw new Error(game.i18n.format("GSSB.Import.Refused", { name: data.name }));
    made.push(document);
    return document;
  };
  try {
    for ( const type of LINKED ) {
      if ( !linked[type]?.length ) continue;
      const count = game.folders.size, folder = await sidebarFolder(type, manifest.title);
      if ( game.folders.size > count ) folders.push(folder);
      for ( const data of linked[type] ) await add(type, { ...data, folder: folder.id });
    }
    const added = [];
    for ( const data of scenes ) {
      const scene = await add("Scene", data);
      added.push(scene);
      for ( const { key, missing } of lost(data, scene) ) {
        warnings.push(game.i18n.format("GSSB.Import.Lost", { scene: scene.name, missing, kind: game.i18n.localize(`GSSB.Kinds.${key}`) }));
      }
    }
    onProgress(1, game.i18n.localize("GSSB.Import.Done"));
    return { scenes: added, made: made.length - added.length, reused: ready.reused, warnings };
  }
  catch ( error ) {
    // Half a scene is worse than none. The pictures stay, for the next try.
    for ( const document of [...made.reverse(), ...folders] ) await document.delete().catch(console.error);
    throw error;
  }
}

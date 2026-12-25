/** The menu items, the button and the windows. */
import { MOD } from "./bundle.mjs";
import { exportScenes, linkedScenes } from "./export.mjs";
import { importBundle, openBundle } from "./import.mjs";

const say = (key, data) => data ? game.i18n.format(`GSSB.${key}`, data) : game.i18n.localize(`GSSB.${key}`);
const megabytes = bytes => Math.max(0.1, bytes / 1048576).toLocaleString(game.i18n.lang, { maximumFractionDigits: 1 });

/** Make an element. Texts go in as text, so a scene's name can't do anything. */
function make(tag, { text, children = [], ...attributes } = {}) {
  const element = document.createElement(tag);
  for ( const [name, value] of Object.entries(attributes) ) if ( value !== false ) element.setAttribute(name, value === true ? "" : value);
  if ( text !== undefined ) element.textContent = text;
  element.append(...children);
  return element;
}
const list = (title, items) => items.length ? [make("p", { children: [make("strong", { text: title })] }), make("ul", { children: items.map(text => make("li", { text })) })] : [];
const tick = (name, text, checked = true) => make("label", { class: "gssb-tick", children: [make("input", { type: "checkbox", name, checked }), make("span", { text })] });

const ask = (title, children, action, icon) => foundry.applications.api.DialogV2.wait({
  window: { title, icon }, position: { width: 480 }, classes: ["gssb"], content: make("div", { children }),
  buttons: [
    { action: "ok", label: action, icon, default: true, callback: (event, button) => button.form.elements },
    { action: "cancel", label: say("Cancel"), icon: "fa-solid fa-xmark", callback: () => null }
  ]
});
const tell = (title, children) => foundry.applications.api.DialogV2.wait({
  window: { title }, position: { width: 480 }, classes: ["gssb"], content: make("div", { children }), buttons: [{ action: "ok", label: say("Close"), default: true }]
});

/** Run something long with a bar at the top of the screen, and say so if it goes wrong. */
async function withProgress(title, run) {
  const bar = ui.notifications.info(title, { progress: true });
  try { return await run((pct, message) => bar.update({ pct, message })); }
  catch ( error ) {
    console.error(error);
    ui.notifications.error(error.message, { permanent: true });
    return null;
  }
  finally { ui.notifications.remove(bar); }
}

function save(blob, filename) {
  const url = URL.createObjectURL(blob);
  make("a", { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Ask what to bring, then save the file. */
async function exportWindow(scenes) {
  const others = linkedScenes(scenes);
  const answer = await ask(say("Export.Title"), [
    make("p", { text: scenes.length === 1 ? say("Export.One", { name: scenes[0].name }) : say("Export.Many", { count: scenes.length }) }),
    ...(others.length ? [make("p", { text: say("Export.Linked") }), ...others.map(({ id, name }) => tick(`scene.${id}`, name))] : []),
    make("p", { text: say("Export.Bring") }),
    tick("tokens", say("Export.Tokens")), tick("journals", say("Export.Journals")), tick("playlists", say("Export.Playlists"))
  ], say("Export.Action"), "fa-solid fa-box-archive");
  if ( !answer || (answer === "cancel") ) return;
  const chosen = [...scenes, ...others.filter(({ id }) => answer[`scene.${id}`].checked)];
  const options = Object.fromEntries(["tokens", "journals", "playlists"].map(name => [name, answer[name].checked]));
  const result = await withProgress(say("Export.Looking"), onProgress => exportScenes(chosen, { ...options, onProgress }));
  if ( !result ) return;
  save(result.blob, result.filename);
  const { manifest, report, blob } = result;
  const about = say("Export.Saved", { file: result.filename, size: megabytes(blob.size), count: manifest.files.length });
  const notes = [
    ...list(say("Export.Missing"), report.missing), ...list(say("Export.Web"), report.web),
    ...list(say("Export.Players"), report.players), ...list(say("Export.OtherScenes"), report.scenes)
  ];
  if ( notes.length ) await tell(say("Export.Title"), [make("p", { text: about }), ...notes]);
  else ui.notifications.info(about);
}

/** Ask for a file, show what is in it, then add it. */
async function importWindow() {
  const picked = await ask(say("Import.Title"), [
    make("p", { text: say("Import.Pick") }), make("input", { type: "file", name: "bundle", accept: ".zip", required: true })
  ], say("Import.Open"), "fa-solid fa-box-open");
  const file = picked?.bundle?.files[0];
  if ( !file ) return;
  const bundle = await withProgress(say("Import.Reading"), () => openBundle(file));
  if ( !bundle ) return;
  const { manifest, warnings, scripts } = bundle, size = manifest.files.reduce((sum, { size }) => sum + size, 0);
  const again = manifest.scenes.filter(({ id }) => game.scenes.has(id)).map(({ name }) => name);
  const answer = await ask(say("Import.Title"), [
    ...list(say("Import.Scenes"), manifest.scenes.map(({ name }) => name)),
    make("p", { text: say("Import.Size", { count: manifest.files.length, size: megabytes(size) }) }),
    ...list(say("Import.Warnings"), warnings),
    ...(again.length ? [make("p", { text: say("Import.Again", { names: again.join(", ") }) })] : []),
    ...(scripts ? [make("p", { text: say("Import.Scripts", { count: scripts }) })] : []),
    make("p", { text: say("Import.Hidden") })
  ], say("Import.Action"), "fa-solid fa-box-open");
  if ( !answer || (answer === "cancel") ) return;
  const result = await withProgress(say("Import.Adding"), onProgress => importBundle(bundle, { onProgress }));
  if ( !result ) return;
  const about = say("Import.Added", { names: result.scenes.map(({ name }) => name).join(", ") });
  const news = result.warnings.filter(text => !warnings.includes(text));
  if ( news.length ) await tell(say("Import.Title"), [make("p", { text: about }), ...list(say("Import.Warnings"), news)]);
  else ui.notifications.info(about);
}

/** A menu item, in the words of both Foundry 13 and 14. */
function menuItem(label, visible, run) {
  const icon = "fa-solid fa-box-archive";
  return (game.release.generation >= 14) ? { label, icon, visible, onClick: (event, target) => run(target) }
    : { name: label, icon: `<i class="${icon}"></i>`, condition: visible, callback: run };
}

Hooks.once("init", () => {
  game.modules.get(MOD).api = { exportScenes, openBundle, importBundle };
});

const sceneOf = target => { const at = target.closest("[data-entry-id], [data-scene-id]"); return game.scenes.get(at?.dataset.entryId ?? at?.dataset.sceneId); };
Hooks.on("getSceneContextOptions", (app, items) => {
  items.push(menuItem("GSSB.Export.Menu", target => game.user.isGM && !!sceneOf(target), target => exportWindow([sceneOf(target)])));
});

/** The scenes in a folder and in the folders in it. */
function scenesIn(target) {
  const folder = game.folders.get(target.closest("[data-folder-id]")?.dataset.folderId);
  if ( folder?.type !== "Scene" ) return [];
  const folders = [folder, ...folder.getSubfolders(true)];
  return game.scenes.filter(scene => folders.includes(scene.folder)).sort((a, b) => a.sort - b.sort);
}
Hooks.on("getFolderContextOptions", (app, items) => {
  items.push(menuItem("GSSB.Export.FolderMenu", target => game.user.isGM && (scenesIn(target).length > 0), target => exportWindow(scenesIn(target))));
});

Hooks.on("renderSceneDirectory", (app, html) => {
  if ( !game.user.isGM || html.querySelector(".gssb-import") ) return;
  const button = make("button", { type: "button", class: "gssb-import", children: [make("i", { class: "fa-solid fa-box-open", inert: true }), make("span", { text: say("Import.Button") })] });
  button.addEventListener("click", importWindow);
  html.querySelector(".directory-header .header-actions")?.after(make("div", { class: "action-buttons flexrow", children: [button] }));
});

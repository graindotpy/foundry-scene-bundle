/**
 * Live test of [Grainserver] Scene Bundle on a private Foundry instance managed by FoundryKeeper's fk-live tool
 * (Adam-PC: ~/Documents/FoundryKeeper/live-test). Needs no LegendKeeper access.
 *
 *   node tests/live/run-live.mjs [instance=sb1]
 *
 * Makes a scene with one of everything, saves it through the menu, then deletes the scene, all that it points at and every
 * file of it from the disk, and imports the bundle through the button. What comes back has to be the same, also on the screen.
 *
 * It runs on Foundry v13 and v14: FK_LIVE_HOME says which of the test homes to use. Each run leaves its bundle in SHOTS. If
 * OTHER_BUNDLE names one of the other version, that is imported too.
 *
 * Env: FK_LIVE_HOME, FOUNDRY_USER (default claude2), HEADED=1, KEEP_UP=1 (leave the server running and the scenes there),
 *      SHOTS (screenshot folder, default <FK_LIVE_HOME>/scene-bundle-shots), OTHER_BUNDLE.
 */
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mark, paint } from "./pictures.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MODULE_DIR = resolve(HERE, "../..");
const HOME = resolve(process.env.FK_LIVE_HOME ?? join(homedir(), "Documents/FoundryKeeper/live-test"));
const FK = join(HOME, "repo/tools/live/fk-live.mjs");
const NAME = process.argv[2] ?? "sb1";
const INST = join(HOME, "instances", NAME);
const SHOTS = resolve(process.env.SHOTS ?? join(HOME, "scene-bundle-shots"));
const USER = process.env.FOUNDRY_USER ?? "claude2";
const PLAYER = "GSSB Player";
const MOD = "grainserver-scene-bundle", PARALLAX = "grainserver-parallax";
const FILES = "gssb-test";
const win = process.platform === "win32";

const fk = (...args) => {
  const r = spawnSync(process.execPath, [FK, ...args], { stdio: "inherit", env: process.env });
  if ( r.status !== 0 ) throw new Error(`fk-live ${args.join(" ")} failed (${r.status})`);
};
const unlink = at => { try { if ( lstatSync(at) ) rmSync(at, { recursive: false, force: true }); } catch {} };
function link(target, at) { unlink(at); symlinkSync(resolve(target), at, win ? "junction" : "dir"); }

// 1. Instance: create once, swap FoundryKeeper out for this module, and for Parallax if there is a checkout of it.
if ( !existsSync(join(INST, "instance.json")) ) fk("init", NAME);
const modules = join(INST, "Data/modules");
unlink(join(modules, "foundrykeeper"));
link(MODULE_DIR, join(modules, MOD));
const withParallax = existsSync(join(HOME, "parallax-git/module.json"));
if ( withParallax ) link(join(HOME, "parallax-git"), join(modules, PARALLAX));
const meta = JSON.parse(readFileSync(join(INST, "instance.json"), "utf8"));
const URL_ = `http://127.0.0.1:${meta.port}`;

// 2. Lock (same format as fk-live, so fk-live and the idle timer respect it).
const lockFile = join(INST, "test.lock");
const lockText = () => `scene bundle live test pid ${process.pid} ${new Date().toISOString()}\n`;
try { writeFileSync(lockFile, lockText(), { flag: "wx" }); }
catch ( e ) {
  if ( e.code !== "EEXIST" ) throw e;
  const pid = Number(/pid (\d+)/.exec(readFileSync(lockFile, "utf8"))?.[1]);
  let alive = false; try { process.kill(pid, 0); alive = true; } catch {}
  if ( alive ) { console.error(`instance ${NAME} is in use: ${readFileSync(lockFile, "utf8")}`); process.exit(1); }
  writeFileSync(lockFile, lockText());
}
const DATA = join(INST, "Data", FILES);
let cleaned = false;
const cleanUp = () => {
  if ( cleaned ) return; cleaned = true;
  rmSync(lockFile, { force: true });
  if ( process.env.KEEP_UP ) { console.log(`KEEP_UP set: server left running (stop with fk-live stop ${NAME})`); return; }
  rmSync(DATA, { recursive: true, force: true });
  try { fk("stop", NAME); } catch ( e ) { console.error(e.message); }
};
process.on("exit", cleanUp);
process.on("SIGINT", () => process.exit(130));

/** One second of a quiet tone. */
function tone() {
  const rate = 8000, wav = Buffer.alloc(44 + rate, 128);
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + rate, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write("data", 36); wav.writeUInt32LE(rate, 40);
  for ( let i = 0; i < rate; i++ ) wav[44 + i] = 128 + Math.round(8 * Math.sin(i / 3));
  return wav;
}

/** The files of the test scene. One has a name with everything in it that needs care in an address. */
const MAP = "Light's Hammer é #1.png", HALL = "k".repeat(16);
function writeFiles() {
  rmSync(DATA, { recursive: true, force: true });
  mkdirSync(join(DATA, "maps"), { recursive: true });
  mkdirSync(join(DATA, "more maps"), { recursive: true });
  const put = (name, bytes) => writeFileSync(join(DATA, name), bytes);
  put(`maps/${MAP}`, paint(20, 15, "grey", [["purple", "box", 3, 2, 3, 3], ["white", "box", 12, 8, 4, 4], mark("magenta", 4.5, 3.5)], 50));
  put("maps/upstairs.png", paint(20, 15, "clear", [["yellow", "box", 9, 1, 3, 2]], 50));
  // The same name in another folder, but another picture.
  put("more maps/upstairs.png", paint(20, 15, "cyan", [], 50));
  put("maps/crate.png", paint(2, 2, "orange"));
  // Some modules name a picture after the scene that it is for.
  put(`maps/${HALL}.png`, paint(2, 2, "purple"));
  put("maps/door.png", paint(2, 1, "red"));
  put("maps/page.png", paint(1, 1, "green"));
  put("maps/pin.png", paint(1, 1, "yellow"));
  put("maps/goblin-1.png", paint(1, 1, "green"));
  put("maps/goblin-2.png", paint(1, 1, "blue"));
  put("maps/hero.png", paint(1, 1, "white"));
  put("maps/hum.wav", tone());
  put("maps/song.wav", tone());
}
const count = folder => existsSync(folder) ? readdirSync(folder, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).length : 0;

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  ${detail}` : ""}`);
};

/** Runs in the page: tools for the checks. */
function tools() {
  const src = (folder, name) => `gssb-test/${folder}/${name.split("/").map(encodeURIComponent).join("/")}`;
  window.gssb = {
    /** Make the scenes and all that they point at. */
    async build({ MAP, PLAYER, PARALLAX, parallax }) {
      const levels = !!foundry.documents.Level, player = game.users.getName(PLAYER), D6 = letter => letter.repeat(16);
      const folder = await Folder.create({ name: "GSSB Maps", type: "Scene" });
      const journal = await JournalEntry.create({ name: "GSSB Journal", pages: [
        { name: "Text", type: "text", text: { content: `<p>Look: <img src="${src("maps", "page.png")}"></p>` } }, { name: "Picture", type: "image", src: src("maps", "page.png") }
      ] });
      const playlist = await Playlist.create({ name: "GSSB Playlist", sounds: [{ name: "Song", path: src("maps", "song.wav") }] });
      const macro = await Macro.create({ name: "GSSB Macro", type: "script", command: `const picture = "${src("maps", "page.png")}";` });
      const type = Object.keys(CONFIG.Actor.dataModels).includes("npc") ? "npc" : game.documentTypes.Actor.find(t => t !== "base");
      const goblin = await Actor.create({ name: "GSSB Goblin", type, prototypeToken: { randomImg: true, texture: { src: "gssb-test/maps/goblin-*.png" } } });
      const hero = await Actor.create({ name: "GSSB Hero", type, img: src("maps", "hero.png"), ownership: { [player.id]: 3 } });
      const map = src("maps", MAP), up = src("maps", "upstairs.png");
      const make = (name, more) => Scene.create({ ...more, name, folder: folder.id, width: 1000, height: 750, padding: 0, tokenVision: false, ownership: { default: 2 }, navigation: true,
        grid: { size: 50, distance: 5, units: "ft", alpha: 0.2 }, environment: { globalLight: { enabled: true } } }, { keepId: true });
      const rect = (x, y, width, height) => [{ type: "rectangle", x, y, width, height, rotation: 0 }];
      const upstairs = await make("GSSB Upstairs", {
        ...(levels ? { levels: [{ _id: "defaultLevel0000", name: "Map", background: { src: src("more maps", "upstairs.png") } }] } : { background: { src: src("more maps", "upstairs.png") } }),
        regions: [{ _id: D6("r"), name: "Landing", shapes: rect(50, 50, 100, 100) }]
      });
      const hall = await make("GSSB Hall", {
        _id: D6("k"),
        ...(levels ? { levels: [{ _id: "defaultLevel0000", name: "Ground", background: { src: map }, elevation: { bottom: 0, top: 10 } }, { _id: D6("l"), name: "Roof", background: { src: up }, elevation: { bottom: 10, top: 20 } }] }
          : { background: { src: map }, foreground: up }),
        journal: journal.id, playlist: playlist.id, playlistSound: playlist.sounds.contents[0].id, weather: "rain",
        flags: { fxmaster: { effects: { core_fog: { type: "fog", options: { density: 0.5 } } } }, "some-module": { picture: src("maps", "crate.png"), web: "https://example.com/a/b.webp", named: src("maps", `${D6("k")}.png`) } },
        tiles: [
          { _id: D6("t"), texture: { src: src("maps", "crate.png") }, x: 500, y: 100, width: 100, height: 100, rotation: 30 },
          { _id: D6("u"), texture: { src: "icons/svg/chest.svg" }, x: 700, y: 100, width: 100, height: 100 },
          { _id: D6("v"), texture: { src: "gssb-test/maps/gone.png" }, x: 800, y: 600, width: 50, height: 50, hidden: true }
        ],
        walls: [{ c: [100, 400, 300, 400] }, { c: [300, 400, 400, 400], door: 2, ds: 0, animation: { type: "swing", texture: src("maps", "door.png") } }],
        lights: [{ x: 600, y: 500, config: { dim: 20, bright: 10, color: "#ff8800", animation: { type: "torch", speed: 2 } } }],
        sounds: [{ x: 100, y: 100, radius: 20, path: src("maps", "hum.wav"), hidden: true }],
        drawings: [{ x: 50, y: 550, shape: { type: "r", width: 100, height: 100 }, fillType: 2, texture: src("maps", "crate.png"), text: "GSSB", author: game.user.id }],
        notes: [{ entryId: journal.id, pageId: journal.pages.contents[0].id, x: 850, y: 400, text: "C1", texture: { src: src("maps", "pin.png") } }],
        tokens: [
          { _id: D6("g"), name: "Goblin", actorId: goblin.id, actorLink: false, x: 300, y: 550, texture: { src: src("maps", "goblin-1.png") }, delta: { name: "GSSB Boss" } },
          { _id: D6("h"), name: "Hero", actorId: hero.id, actorLink: true, x: 400, y: 550, texture: { src: src("maps", "hero.png") } }
        ],
        regions: [{ _id: D6("s"), name: "Stairs", shapes: rect(850, 50, 100, 100), behaviors: [
          { name: "Up", type: "teleportToken", system: levels ? { destinations: [`${upstairs.uuid}.Region.${D6("r")}`] } : { destination: `${upstairs.uuid}.Region.${D6("r")}` } },
          { name: "Dry", type: "suppressWeather", system: {} }, { name: "Macro", type: "executeMacro", system: { uuid: macro.uuid, everyone: false } }
        ] }]
      });
      if ( parallax ) await game.modules.get(PARALLAX).api.apply(hall, { areas: [{ name: "Pillar", height: 30, box: [3, 2, 3, 3] }] });
      return { hall: hall.id, upstairs: upstairs.id };
    },
    /** A scene as text, without what is allowed to differ: whose it is, when it was saved and which folder its files are in. */
    plain(scene) {
      const walk = (value, key) => {
        if ( ["_stats", "ownership", "folder", "sort", "active", "navigation", "navOrder", "thumb", "author", "_movementHistory"].includes(key) ) return undefined;
        if ( typeof value === "string" ) return /\.(png|wav)$/.test(value) && !value.includes("gone") ? decodeURIComponent(value).split("/").at(-1) : value;
        if ( Array.isArray(value) ) return value.map(v => walk(v, ""));
        if ( value && (typeof value === "object") ) return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : 1).map(([k, v]) => [k, walk(v, k)]));
        return value;
      };
      const data = walk(scene.toObject(), "");
      for ( const value of Object.values(data) ) if ( Array.isArray(value) && value[0]?._id ) value.sort((a, b) => a._id < b._id ? -1 : 1);
      return data;
    },
    differences(a, b, path = "") {
      if ( (a && b) && (typeof a === "object") && (typeof b === "object") ) return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => gssb.differences(a[k], b[k], `${path}.${k}`));
      return (a ?? null) === (b ?? null) ? [] : [`${path}: ${JSON.stringify(a)} is now ${JSON.stringify(b)}`];
    },
    /** Every file that this mentions, and whether the server has it. */
    async files(data) {
      const all = [...new Set([...JSON.stringify(data).matchAll(/(?:worlds|gssb-test)\/[^"\\]+?\.(?:png|wav|webp)/g)].map(([path]) => path))].filter(path => !path.includes("*") && !path.includes("gone"));
      return Promise.all(all.map(async path => ({ path, ok: (await fetch(`/${path}`)).ok })));
    },
    async wipe() {
      for ( const name of ["scenes", "actors", "journal", "playlists", "macros", "folders"] ) for ( const d of game[name].filter(d => d.name.startsWith("GSSB")) ) await d.delete();
    },
    counts: () => Object.fromEntries(["scenes", "actors", "journal", "playlists", "macros", "folders"].map(name => [name, game[name].filter(d => d.name.startsWith("GSSB")).length])),
    /** The share of pixels that differ clearly between two screenshots. */
    async differ(a, b) {
      const [x, y] = await Promise.all([a, b].map(async png => {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
        const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
        context.drawImage(bitmap, 0, 0);
        return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
      }));
      let off = 0;
      for ( let i = 0; i < x.length; i += 4 ) if ( Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2])) > 40 ) off++;
      return off / (x.length / 4);
    }
  };
}

let browser;
try {
  writeFiles();
  fk("start", NAME);
  mkdirSync(SHOTS, { recursive: true });
  const { chromium } = await import(pathToFileURL(join(HOME, "node_modules/playwright-core/index.mjs")).href);
  browser = await chromium.launch({ channel: "chrome", headless: !process.env.HEADED, args: ["--enable-gpu", "--ignore-gpu-blocklist"] });
  const errors = [];
  let phase = "login";
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
  const page = await context.newPage();
  page.on("pageerror", e => errors.push(`[${phase}] ${e.stack ?? e}`));
  // Foundry warns when something uses a part of it that is on its way out, with where that was.
  page.on("console", m => { if ( ["warning", "error"].includes(m.type()) && m.text().includes(`modules/${MOD}/`) ) errors.push(`[${phase}] ${m.text()}`); });
  const enter = async () => {
    await page.goto(`${URL_}/join`);
    await page.selectOption('select[name="userid"], select[name="userId"]', { label: USER }); // v13, v14
    await page.click('button[name="join"]');
    await page.waitForFunction(() => window.game?.ready === true, null, { timeout: 120000 });
    await page.mouse.click(580, 570);
    await page.evaluate(tools);
    await page.addStyleTag({ content: ".gssb-bare * { visibility: hidden !important } .gssb-bare #board { visibility: visible !important }" });
  };
  await enter();
  const wanted = { [MOD]: true, foundrykeeper: false, ...(withParallax ? { [PARALLAX]: true } : {}) };
  const reload = await page.evaluate(async wanted => {
    const conf = foundry.utils.deepClone(game.settings.get("core", "moduleConfiguration"));
    if ( Object.entries(wanted).every(([id, on]) => !!conf[id] === on) ) return false;
    await game.settings.set("core", "moduleConfiguration", { ...conf, ...wanted });
    return true;
  }, wanted);
  if ( reload ) { await page.waitForTimeout(1000); await enter(); }

  const about = await page.evaluate(MOD => {
    const { gl } = canvas.app.renderer, info = gl.getExtension("WEBGL_debug_renderer_info"), mod = game.modules.get(MOD);
    return { graphics: gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER), foundry: game.version, active: mod?.active, world: game.world.id,
      api: Object.keys(mod?.api ?? {}), title: mod?.title, modules: game.modules.filter(m => m.active).map(m => m.id) };
  }, MOD);
  console.log(`graphics: ${about.graphics}\nFoundry ${about.foundry}, modules: ${about.modules.join(", ")}`);
  check("Chrome draws on the graphics card", !/SwiftShader|llvmpipe|Basic Render/i.test(about.graphics), about.graphics);
  check("module active with API", about.active && (about.api.join() === "exportScenes,openBundle,importBundle"), about.api.join());
  check("title has the [Grainserver] prefix", about.title === "[Grainserver] Scene Bundle", about.title);
  const BUNDLES = join(INST, "Data/worlds", about.world, "scene-bundles"), parallax = about.modules.includes(PARALLAX);
  rmSync(BUNDLES, { recursive: true, force: true });

  const saveShot = name => page.screenshot({ path: join(SHOTS, `${name}.png`) });
  const group = async (name, run) => {
    phase = name;
    try { await run(); }
    catch ( e ) { check(`${name}: ran to the end`, false, e.message); await saveShot(`broken - ${name}`).catch(() => {}); }
  };
  const show = async id => {
    await page.evaluate(async id => { await game.scenes.get(id).view(); }, id);
    await page.waitForFunction(id => canvas.ready && (canvas.scene?.id === id), id, { timeout: 60000 });
    await page.waitForTimeout(1500);
  };
  /** The map on its own. Rain and flickering lights are never the same twice, so they are off for this. */
  const picture = async (id, name) => {
    await show(id);
    await page.evaluate(async () => {
      ui.notifications.clear();
      canvas.weather.visible = false;
      canvas.app.ticker.stop();
      canvas.lighting.placeables.forEach(l => l.lightSource && (l.lightSource.animation = {}));
      canvas.app.ticker.start();
      canvas.pan({ x: 450, y: 300, scale: 1 });
      document.body.classList.add("gssb-bare");
    });
    await page.waitForTimeout(700);
    const png = await page.screenshot({ path: join(SHOTS, `${name}.png`) });
    await page.evaluate(() => document.body.classList.remove("gssb-bare"));
    return png.toString("base64");
  };
  const openSidebar = async () => {
    await page.evaluate(() => { ui.sidebar.expand?.(); ui.sidebar.changeTab("scenes", "primary"); });
    await page.evaluate(() => game.folders.filter(f => f.name.startsWith("GSSB") && (f.type === "Scene")).forEach(f => { game.folders._expanded[f.uuid] = true; }));
    await page.evaluate(() => ui.scenes.render());
    await page.waitForTimeout(500);
  };
  const dialog = page.locator("dialog.gssb, .application.gssb").last();
  const press = action => dialog.locator(`button[data-action="${action}"]`).click();

  phase = "getting ready";
  const activeBefore = await page.evaluate(async PLAYER => {
    if ( game.paused ) await game.togglePause(false, { broadcast: true });
    await gssb.wipe();
    if ( !game.users.getName(PLAYER) ) await User.create({ name: PLAYER, role: 1 });
    return game.scenes.active?.id ?? null;
  }, PLAYER);

  let ids, before, bundle, shot;
  await group("export", async () => {
    ids = await page.evaluate(options => gssb.build(options), { MAP, PLAYER, PARALLAX, parallax });
    before = await page.evaluate(ids => ({ hall: gssb.plain(game.scenes.get(ids.hall)), upstairs: gssb.plain(game.scenes.get(ids.upstairs)), goblin: game.actors.getName("GSSB Goblin").id }), ids);
    delete before.hall.tokens[before.hall.tokens.findIndex(({ name }) => name === "Hero")];
    before.hall.tokens = before.hall.tokens.filter(Boolean);
    // The player's token stays behind, so it must not be in the picture either.
    await page.evaluate(id => game.scenes.get(id).tokens.getName("Hero").update({ hidden: true, alpha: 0 }), ids.hall);
    shot = await picture(ids.hall, "1 the scene before");
    await openSidebar();
    await page.locator(`#scenes [data-entry-id="${ids.hall}"]`).click({ button: "right" });
    await page.locator("#context-menu, .context-menu").getByText("Export whole scene").click();
    await page.waitForTimeout(500);
    await saveShot("2 export window");
    check("the window offers the scene that the stairs lead to", await dialog.getByText("GSSB Upstairs").count() === 1);
    await dialog.locator(`input[name="scene.${ids.upstairs}"]`).check();
    const [download] = await Promise.all([page.waitForEvent("download"), press("ok")]);
    bundle = join(SHOTS, `bundle-v${about.foundry.split(".")[0]}.zip`);
    await download.saveAs(bundle);
    check("the file is called after the folder that the scenes share", download.suggestedFilename() === "GSSB Maps.zip", download.suggestedFilename());
    await page.waitForTimeout(500);
    await saveShot("3 what stayed behind");
    const said = await dialog.innerText();
    check("it says what isn't in the bundle", ["gssb-test/maps/gone.png", "https://example.com/a/b.webp", "Hero"].every(text => said.includes(text)) && !said.includes("chest.svg"), said.replaceAll("\n", " | "));
    await press("ok");
  });

  /** Read a bundle in the page, by the name it is given there. */
  const give = async (name, file) => page.evaluate(async ([name, data]) => { window[name] = await (await fetch(`data:application/zip;base64,${data}`)).blob(); }, [name, readFileSync(file).toString("base64")]);

  await group("import where nothing is left of it", async () => {
    await page.evaluate(async active => {
      if ( game.scenes.get(active) ) await game.scenes.get(active).view();
      await gssb.wipe();
    }, activeBefore);
    rmSync(DATA, { recursive: true, force: true });
    await openSidebar();
    await page.locator("#scenes .gssb-import").click();
    await dialog.locator('input[type="file"]').setInputFiles(bundle);
    await press("ok");
    await dialog.getByText("GSSB Upstairs").waitFor();
    await saveShot("4 import window");
    const said = await dialog.innerText();
    check("the window says what is in the file", said.includes("GSSB Hall") && said.includes("macros or scripts (1)") && !said.includes("isn't installed"), said.replaceAll("\n", " | "));
    await press("ok");
    await page.waitForFunction(() => game.scenes.getName("GSSB Hall") && game.scenes.getName("GSSB Upstairs"), null, { timeout: 60000 });
    await page.waitForTimeout(1500);
    await saveShot("5 imported");
    const after = await page.evaluate(async ([ids, before, PLAYER, MOD]) => {
      const hall = game.scenes.get(ids.hall), upstairs = game.scenes.get(ids.upstairs), player = game.users.getName(PLAYER);
      const goblin = game.actors.getName("GSSB Goblin");
      const everything = [hall, upstairs, ...["actors", "journal", "playlists", "macros"].flatMap(name => game[name].filter(d => d.name.startsWith("GSSB")))].map(d => d.toObject());
      return {
        hall: gssb.differences(before.hall, gssb.plain(hall)), upstairs: gssb.differences(before.upstairs, gssb.plain(upstairs)),
        files: await gssb.files(everything), old: JSON.stringify(everything).includes("gssb-test/maps/page"), counts: gssb.counts(),
        hidden: !hall.testUserPermission(player, "LIMITED") && !hall.active && !hall.navigation,
        links: { note: hall.notes.contents[0].entry?.name, page: !!hall.notes.contents[0].page, playlist: hall.playlist?.name, journal: hall.journal?.name, actor: hall.tokens.contents[0].actor?.name },
        images: await goblin.getTokenImages()
      };
    }, [ids, before, PLAYER, MOD]);
    check("the scene is the same in every setting, with all that is on it", !after.hall.length, after.hall.slice(0, 8).join("; "));
    check("so is the scene that came along", !after.upstairs.length, after.upstairs.slice(0, 8).join("; "));
    check("every file is there, in the world's own folder", (after.files.length >= 10) && after.files.every(({ path, ok }) => ok && path.startsWith(`worlds/${about.world}/scene-bundles/`)), after.files.filter(f => !f.ok || !f.path.startsWith("worlds")).map(f => f.path).join() || `${after.files.length} files`);
    check("a macro's pictures moved too", !after.old);
    check("map pins, the playlist and the tokens' actors work", JSON.stringify(after.links) === JSON.stringify({ note: "GSSB Journal", page: true, playlist: "GSSB Playlist", journal: "GSSB Journal", actor: "GSSB Boss" }), JSON.stringify(after.links));
    check("a random picture for a token still has all its choices", after.images.length === 2, after.images.join());
    check("players don't see the new scenes", after.hidden);
    check("the player's character stayed behind", after.counts.actors === 1, JSON.stringify(after.counts));
    const again = await picture(ids.hall, "6 the scene after");
    const off = await page.evaluate(([a, b]) => gssb.differ(a, b), [shot, again]);
    check("it looks the same", off < 0.002, `${(100 * off).toFixed(3)}% of the pixels differ`);
    if ( parallax ) check("Parallax raises the same pillar", await page.evaluate(([id, P]) => game.modules.get(P).api.read(game.scenes.get(id)).areas?.[0]?.height === 30, [ids.hall, PARALLAX]));
  });

  await group("import again", async () => {
    await give("bundle", bundle);
    const files = count(BUNDLES);
    const copy = await page.evaluate(async ([MOD, ids]) => {
      const was = JSON.stringify(game.scenes.get(ids.hall).toObject()), { scenes, made, reused } = await game.modules.get(MOD).api.importBundle(window.bundle);
      const system = scenes[0].regions.contents[0].behaviors.getName("Up").toObject().system;
      const all = scenes.map(s => s.toObject()), files = await gssb.files(all);
      return { lost: [...files.filter(f => !f.ok).map(f => f.path), ...JSON.stringify(all).match(/"files\/[^"]*/g) ?? []], named: scenes[0].flags["some-module"].named, same: was === JSON.stringify(game.scenes.get(ids.hall).toObject()), ids: scenes.map(s => s.id), made, reused, to: (system.destinations ?? [system.destination])[0], counts: gssb.counts() };
    }, [MOD, ids]);
    check("a scene that is there already stays as it is, next to a copy", copy.same && (copy.counts.scenes === 4) && !copy.ids.includes(ids.hall), JSON.stringify(copy.counts));
    check("the stairs in the copy lead to the other copy", copy.to.includes(copy.ids[1]), copy.to);
    check("the copy has all its pictures, also one with the scene's id in its name", !copy.lost.length && copy.named.endsWith(`${HALL}.png`), copy.lost.join() || copy.named);
    check("journals, actors and the rest aren't doubled", (copy.made === 0) && (copy.reused === 4), `${copy.made} made, ${copy.reused} used again`);
    check("neither are the files", count(BUNDLES) === files, `${files} before, ${count(BUNDLES)} after`);
  });

  await group("without the extras", async () => {
    const bare = await page.evaluate(async ([MOD, ids]) => {
      const { blob, manifest } = await game.modules.get(MOD).api.exportScenes("GSSB Upstairs"), { api } = game.modules.get(MOD);
      const small = await api.openBundle((await api.exportScenes(ids.hall, { tokens: false, journals: false, playlists: false })).blob);
      return { one: manifest.files.length, size: blob.size, tokens: small.documents.scenes[0].tokens.length, linked: Object.keys(small.documents.linked), other: small.manifest.report.scenes };
    }, [MOD, ids]);
    check("a scene on its own only has its own picture", bare.one <= 2, `${bare.one} files`);
    check("tokens, journals and the playlist stay behind when asked", !bare.tokens && (bare.linked.join() === "Macro"), `${bare.tokens} tokens, ${bare.linked.join()}`);
    check("it says that the way up leads nowhere", bare.other.join() === "GSSB Upstairs", bare.other.join());
  });

  await group("things that go wrong", async () => {
    const wrong = await page.evaluate(async MOD => {
      const { api } = game.modules.get(MOD), was = JSON.stringify(gssb.counts()), said = {};
      const attempt = async (name, run) => { try { await run(); said[name] = "nothing"; } catch ( e ) { said[name] = e.message; } said[`${name} left nothing`] = JSON.stringify(gssb.counts()) === was; };
      const bytes = new Uint8Array(await window.bundle.arrayBuffer());
      await attempt("not a bundle", () => api.importBundle(new Blob(["hello"])));
      await attempt("half a bundle", () => api.importBundle(new Blob([bytes.slice(0, bytes.length / 2)])));
      // Something goes wrong at the very last moment, when the journal and the rest are in already.
      await gssb.wipe();
      const empty = JSON.stringify(gssb.counts()), Scenes = getDocumentClass("Scene"), create = Scenes.create;
      Scenes.create = async () => { throw new Error("no room"); };
      try { await api.importBundle(window.bundle); said.late = "nothing"; } catch ( e ) { said.late = e.message; }
      finally { Scenes.create = create; }
      said["late left nothing"] = JSON.stringify(gssb.counts()) === empty;
      return said;
    }, MOD);
    check("a file that isn't a whole bundle is refused", wrong["not a bundle left nothing"] && wrong["half a bundle left nothing"] && /bundle/.test(wrong["not a bundle"]) && /bundle/.test(wrong["half a bundle"]), JSON.stringify(wrong));
    check("an import that fails halfway takes back what it added", (wrong.late === "no room") && wrong["late left nothing"], wrong.late);
  });

  if ( process.env.OTHER_BUNDLE ) await group("a bundle from another version of Foundry", async () => {
    await give("other", process.env.OTHER_BUNDLE);
    const other = await page.evaluate(async MOD => {
      await gssb.wipe();
      try {
        const { api } = game.modules.get(MOD), { manifest } = await api.openBundle(window.other), { scenes: [hall], warnings } = await api.importBundle(window.other);
        const crate = hall.tiles.get("t".repeat(16));
        return { from: manifest.foundry, id: hall.id, warnings, counts: [hall.tiles.size, hall.walls.size, hall.lights.size, hall.regions.size, hall.tokens.size], levels: hall.levels?.map(l => l.background.src),
          crate: [crate.x, crate.y, crate.texture.anchorX], files: (await gssb.files(hall.toObject())).every(f => f.ok) };
      }
      catch ( e ) { return { error: e.message }; }
    }, MOD);
    const older = Number(readdirSync(dirname(process.env.OTHER_BUNDLE)) && /v(\d+)/.exec(process.env.OTHER_BUNDLE)?.[1]) < Number(about.foundry.split(".")[0]);
    if ( older ) {
      check("a scene from an older Foundry comes in whole", (other.counts?.join() === "3,2,1,1,1") && other.files && !other.warnings?.some(text => !text.includes("is older here")), JSON.stringify(other));
      // The crate turned round its middle, at 550, 150.
      check("its tiles are still in their places", (other.crate?.[2] === 0.5) && (other.crate[0] === 550) && (other.crate[1] === 150), JSON.stringify(other.crate));
      if ( other.id ) await picture(other.id, "7 from the older Foundry");
    }
    else check("a scene from a newer Foundry is refused, with the reason", /Update Foundry first/.test(other.error), other.error);
  });

  phase = "at the end";
  check("no page errors", errors.length === 0, errors.join("\n"));
  if ( !process.env.KEEP_UP ) {
    await page.evaluate(async ([PLAYER, active]) => {
      if ( game.scenes.get(active) ) await game.scenes.get(active).activate();
      await gssb.wipe();
      await game.users.getName(PLAYER)?.delete();
    }, [PLAYER, activeBefore]);
    rmSync(BUNDLES, { recursive: true, force: true });
  }
  await page.evaluate(() => game.logOut()).catch(() => {});
}
catch ( e ) {
  console.error(e);
  check("run completed", false, e.message);
}
finally {
  await browser?.close();
}

const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed. Screenshots: ${SHOTS}`);
process.exitCode = failed.length ? 1 : 0;

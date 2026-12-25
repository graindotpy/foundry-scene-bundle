# [Grainserver] Scene Bundle

A Foundry VTT module that saves whole scenes as one zip file, with every picture, video and sound they use, and adds them to
any other world.

- Foundry VTT v13 or v14, any game system
- GM-facing guide: [GUIDE.md](GUIDE.md) (shown on the Grainserver module docs site)

## Install

Paste this manifest URL into Foundry's **Install Module** dialog, and turn the module on in both worlds:

```
https://github.com/graindotpy/foundry-scene-bundle/releases/latest/download/module.json
```

## API

Everything needs a Gamemaster. It works for any scene in the world, on screen or not.

```js
const { api } = game.modules.get("grainserver-scene-bundle");

// Scenes, or their ids or names. The options are all true unless you say otherwise.
const { blob, filename, manifest, report } = await api.exportScenes(["Crimson Hall", "Crimson Hall 2"], { tokens: true, journals: true, playlists: true });
report; // { missing, web, players, scenes }: files that are gone, files on other websites, tokens left behind, scenes that are linked but not included

const { manifest, warnings, scripts } = await api.openBundle(blob); // looks, and changes nothing
const { scenes, made, reused, warnings } = await api.importBundle(blob);
```

Both `exportScenes` and `importBundle` take `onProgress(share, message)`.

## How it works

A bundle is a zip with `bundle.json` (what is in it, where it was made, the modules it needs), `documents.json` (the scenes and
what they point at, as Foundry saves them) and `files/`.

- **Files** are found by looking at every text in the saved data, not just at the fields that Foundry knows, so pictures in
  other modules' settings, journal text and macros come along. Files that share a folder stay together and keep their names,
  because pictures like `goblin-*.webp` and some modules rely on that. Files of Foundry itself, modules and systems aren't packed.
- **On import** the files go to `worlds/<world>/scene-bundles/<name>-<checksum of the contents>/`. The same bundle finds its files there
  the second time, and a different one never touches them. Every file's checksum is checked.
- **Ids** stay the same, so links between things keep working. Only a scene whose id is taken gets a new one, and everything in
  the bundle that pointed at it is changed along. Other documents whose id is taken are not imported: the one in the world is used.
- **Older data** goes through Foundry's own `fromImport`, in which the server brings it up to date.
- The parts that need no Foundry are in `scripts/zip.mjs`, `scripts/paths.mjs` and `scripts/bundle.mjs`, and have unit tests.

Not packed: fog exploration, characters that players own, compendium entries, things that journal entries link to, and paths that a
macro puts together while it runs.

## Development

Plain ES modules: no build step and no dependencies.

- `npm test` runs the unit tests (Node 22).
- `node tests/live/run-live.mjs [instance]` runs the live test on a private Foundry on Adam-PC. It saves a scene with one of
  everything, deletes it with all its files, imports it and compares, also on the screen. `FK_LIVE_HOME` picks the test home for
  v13 or v14, and `OTHER_BUNDLE` names a bundle that the other version made (`<home>/scene-bundle-shots/bundle-v13.zip`).

Each push to `main` makes a release: MAJOR.MINOR comes from `module.json`, and the patch is the number of the workflow run.

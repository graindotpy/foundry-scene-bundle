import test from "node:test";
import assert from "node:assert/strict";
import { isSafePlace, mapPaths, placer, readPath, slug } from "../scripts/paths.mjs";

const EXT = ["webp", "png", "webm", "ogg", "pdf"];
const found = data => { const all = new Set(); mapPaths(data, path => { all.add(path); }, EXT); return [...all]; };

test("paths are found in fields, module settings, lists, web text, Markdown and macros", () => {
  assert.deepEqual(found({
    levels: [{ background: { src: "maps/Final%20Maps/a.webp" } }], flags: { some: { "module": { picture: "b.png", list: ["x/c.webm?123"] } } },
    text: "<p><img src=\"d/e.webp\"> <a href='f/g.pdf'>x</a> <b style=\"background: url(h/i.png)\"></b></p>", markdown: "Look:\n![map](j/k.webp)",
    command: "new Sequence().effect('l/m.webm').play();\nconst a = 1;"
  }), ["maps/Final%20Maps/a.webp", "b.png", "x/c.webm?123", "d/e.webp", "f/g.pdf", "h/i.png", "j/k.webp", "l/m.webm"]);
});

test("names and other text are left alone", () => {
  assert.deepEqual(found({ name: "label-C1.webp", text: "A picture (webp).", thumb: "data:image/webp;base64,AA/x.webp", id: "abc", n: 3, none: null }), []);
});

test("paths are changed in place, and nothing else is", () => {
  const data = { src: "a/b.webp", other: "c/d.webp", text: "<img src=\"a/b.webp\" alt=\"a\"> <img src=\"a/x&amp;y.webp\">", n: [1, null, true] };
  const to = { "a/b.webp": "files/1-a/b.webp", "a/x&y.webp": "files/1-a/x&y.webp" };
  assert.deepEqual(mapPaths(data, path => to[path], EXT), {
    src: "files/1-a/b.webp", other: "c/d.webp", text: "<img src=\"files/1-a/b.webp\" alt=\"a\"> <img src=\"files/1-a/x&amp;y.webp\">", n: [1, null, true]
  });
  assert.equal(data.src, "a/b.webp");
});

test("a path says where its file comes from", () => {
  const home = "https://foundry.example";
  assert.deepEqual(readPath("maps/Final%20Maps/a.webp?12", home), { kind: "file", path: "maps/Final Maps/a.webp" });
  assert.deepEqual(readPath("https://foundry.example/maps/a.webp", home), { kind: "file", path: "maps/a.webp" });
  assert.equal(readPath("https://elsewhere.example/a.webp", home).kind, "web");
  assert.deepEqual(readPath("modules/jb2a/fire.webm", home), { kind: "module", path: "modules/jb2a/fire.webm", id: "jb2a" });
  assert.equal(readPath("modules/maker/storage/a.webp", home).kind, "file");
  assert.equal(readPath("systems/dnd5e/icons/a.webp", home).kind, "system");
  assert.equal(readPath("100%/a.webp", home).path, "100%/a.webp");
});

test("files that share a folder keep sharing one, also when they are packed again", () => {
  const place = placer();
  assert.equal(place("worlds/a/maps/x.webp"), "files/1-maps/x.webp");
  assert.equal(place("worlds/b/maps/x.webp"), "files/2-maps/x.webp");
  assert.equal(place("worlds/a/maps/goblin-*.webp"), "files/1-maps/goblin-*.webp");
  assert.equal(place("x.webp"), "files/3-files/x.webp");
  assert.equal(slug("Light's Hammer (new map)"), "lights-hammer-new-map");
  assert.equal(slug("???"), "scene");
});

test("a bundle can't put files anywhere else", () => {
  assert.ok(isSafePlace("files/1-maps/Light's Hammer.webp"));
  for ( const name of ["files/../a.webp", "files/1-maps/..", "files/a/../b.webp", "../a.webp", "files/a.webp", "files/1-a\\..\\b/c.webp"] ) assert.ok(!isSafePlace(name), name);
});

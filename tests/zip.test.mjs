import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, readZip, writeZip } from "../scripts/zip.mjs";

const file = (name, text) => { const bytes = new TextEncoder().encode(text); return { name, blob: new Blob([bytes]), crc: crc32(bytes) }; };
const textOf = async entry => new TextDecoder().decode(await entry.read());

test("the checksum is the one that everybody uses", () => assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926));

test("what goes in comes out", async () => {
  const zip = await readZip(writeZip([file("bundle.json", "{}"), file("files/1-maps/Crimson Hall é.webp", "picture"), file("files/1-maps/empty.webp", "")]));
  assert.deepEqual([...zip.keys()], ["bundle.json", "files/1-maps/Crimson Hall é.webp", "files/1-maps/empty.webp"]);
  assert.equal(await textOf(zip.get("files/1-maps/Crimson Hall é.webp")), "picture");
  assert.equal(await textOf(zip.get("files/1-maps/empty.webp")), "");
});

test("damage is noticed", async () => {
  const bytes = new Uint8Array(await writeZip([file("a.webp", "picture")]).arrayBuffer());
  bytes[37] ^= 1;
  await assert.rejects((await readZip(new Blob([bytes]))).get("a.webp").read(), /damaged/);
  await assert.rejects(readZip(new Blob([bytes.slice(0, 60)])), /isn't a scene bundle/);
  await assert.rejects(readZip(new Blob(["hello"])), /isn't a scene bundle/);
});

test("other programs can read it, and it reads what they compressed", async t => {
  const folder = mkdtempSync(join(tmpdir(), "gssb-")), ours = join(folder, "ours.zip"), theirs = join(folder, "theirs.zip");
  writeFileSync(ours, new Uint8Array(await writeZip([file("files/a.txt", "abc".repeat(500))]).arrayBuffer()));
  try { execFileSync("python3", ["-c", `
import sys, zipfile
a = zipfile.ZipFile(sys.argv[1]); assert a.testzip() is None
with zipfile.ZipFile(sys.argv[2], "w", zipfile.ZIP_DEFLATED) as b: b.writestr("files/a.txt", a.read("files/a.txt"))`, ours, theirs]); }
  catch ( e ) { if ( e.code === "ENOENT" ) return t.skip("no Python here"); throw e; }
  assert.equal(await textOf((await readZip(new Blob([readFileSync(theirs)]))).get("files/a.txt")), "abc".repeat(500));
});

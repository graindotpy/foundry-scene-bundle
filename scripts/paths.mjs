/**
 * Finds the pictures, videos and sounds that saved data mentions, wherever they are in it: in Foundry's own fields, in the
 * settings of other modules and in the text of journals. The same search changes the paths on the way in.
 */

/** Fields that hold a path even if it has no folder in it. Elsewhere "map.webp" is more likely a name. */
const PATH_KEYS = new Set(["src", "img", "path", "thumb", "texture", "foreground", "overlay", "picture"]);

/** Where a file comes from decides what to do with it. */
export const KIND = { file: "file", module: "module", system: "system", web: "web", inline: "inline" };

export const decode = path => { try { return decodeURIComponent(path); } catch { return path; } };
export const encode = path => path.split("/").map(encodeURIComponent).join("/");
export const folderOf = path => path.slice(0, Math.max(0, path.lastIndexOf("/")));
export const nameOf = path => path.slice(path.lastIndexOf("/") + 1);

/** Something that fits in a folder's name on any computer. */
export const slug = (text, spare = "scene") => (text ?? "").normalize("NFKD").replace(/[\u0300-\u036f'’]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").slice(0, 40).replace(/^-+|-+$/g, "") || spare;

/**
 * Read a path as it stands in saved data.
 * @param {string} text
 * @param {string} [home]    The address of this Foundry server, which some paths start with
 * @returns {{kind: string, path: string, id?: string}}    The path from the data folder, readable and without what follows a "?"
 */
export function readPath(text, home = "") {
  if ( /^(data|blob):/i.test(text) ) return { kind: KIND.inline, path: text };
  if ( home && text.startsWith(`${home}/`) ) text = text.slice(home.length);
  if ( /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(text) ) return { kind: KIND.web, path: text };
  const path = decode(text.replace(/[?#].*$/, "")).replace(/^\/+/, "");
  const [, type, id, rest] = /^(modules|systems)\/([^/]+)\/(.*)$/.exec(path) ?? [];
  // What a module or system stores for its users isn't part of the module itself.
  if ( type && !rest.startsWith("storage/") ) return { kind: (type === "modules") ? KIND.module : KIND.system, path, id };
  return { kind: KIND.file, path };
}

/**
 * Go through saved data and look at, or change, every path to a media file.
 * @param {any} data
 * @param {(path: string) => string|void} visit    Gets the path as it is written. What it returns takes the path's place.
 * @param {string[]} extensions                    Without their dots
 * @returns {any}                                  A copy with the changes
 */
export function mapPaths(data, visit, extensions) {
  const media = new RegExp(`\\.(${extensions.join("|")})([?#][^\\s"'<>]*)?$`, "i");
  const change = path => visit(path) ?? path;
  const quoted = (all, start, quote, path) => {
    const plain = path.replaceAll("&amp;", "&"), changed = (media.test(plain) && !plain.includes("${")) ? change(plain) : plain;
    return (changed === plain) ? all : `${start}${quote}${(plain === path) ? changed : changed.replaceAll("&", "&amp;")}${quote}`;
  };
  const inText = text => text
    .replace(/(\b(?:src|href|poster|data-src)\s*=\s*)(["'])(.*?)\2/gi, quoted)
    // In a macro's code. What was changed just now is a path that nobody knows, so it stays as it is.
    .replace(/()(["'`])([^"'`<>\n]*\/[^"'`<>\n]*)\2/g, quoted)
    .replace(/(\burl\(\s*)(["']?|&quot;)([^"'()]+?)\2(\s*\))/gi, (all, start, quote, path, end) => media.test(path) ? `${start}${quote}${change(path)}${quote}${end}` : all)
    .replace(/(!?\[[^\]\n]*\]\()([^()\s]+)(\s*(?:"[^"]*"\s*)?\))/g, (all, start, path, end) => media.test(path) ? `${start}${change(path)}${end}` : all);
  const walk = (value, key) => {
    if ( typeof value === "string" ) {
      if ( value.startsWith("data:") ) return value;
      if ( !/[<>\n"]/.test(value) && !/\]\(|\burl\(/.test(value) && media.test(value) ) {
        return (value.includes("/") || PATH_KEYS.has(key)) ? change(value) : value;
      }
      return inText(value);
    }
    if ( Array.isArray(value) ) return value.map(item => walk(item, key));
    if ( value && (typeof value === "object") ) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, k)]));
    return value;
  };
  return walk(data, "");
}

/**
 * Give files their places in a bundle. Files that share a folder keep sharing one, under a short name, and they keep their own
 * names, because "goblin-*.webp" and some modules go by those.
 */
export function placer() {
  const folders = new Map();
  return path => {
    const folder = folderOf(path);
    if ( !folders.has(folder) ) folders.set(folder, `files/${folders.size + 1}-${slug(nameOf(folder), "files")}`);
    return `${folders.get(folder)}/${nameOf(path)}`;
  };
}

/** May a file with this name be unpacked? Only in the bundle's own folders, and only one deep. */
export const isSafePlace = name => /^files\/[a-z0-9-]+\/[^/\\]+$/.test(name) && !/\/\.{1,2}$/.test(name);

import * as fs from 'fs';
import * as path from 'path';

/**
 * Where the built React app (web/dist) is. WEB_DIST_DIR, when set, is the
 * only place looked at (tests, unusual deploys); otherwise the repository's
 * web/dist, found from the working directory (Render runs from the repo
 * root) or from this file (dist/modules/web-app → repo root).
 */
export function resolveWebDistDir(): string | null {
  const candidates = process.env.WEB_DIST_DIR
    ? [process.env.WEB_DIST_DIR]
    : [path.resolve(process.cwd(), 'web', 'dist'), path.resolve(__dirname, '..', '..', '..', 'web', 'dist')];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) return path.resolve(dir);
  }
  return null;
}

/**
 * The file types the built apps actually ship (and the ones a browser or a
 * crawler asks for on its own: robots.txt, sitemap.xml, a favicon). Only a
 * missing path ending in one of these is a missing file (404). Any other dot
 * belongs to a screen's address: request refs look like
 * "leave.<id>" or "correction.<uuid>", and a pasted or reloaded link to one
 * must open the app, not a raw "File not found" (Team Lead browser test B2, 5 Dec).
 */
const ASSET_EXTENSIONS = new Set([
  'js', 'mjs', 'cjs', 'map', 'css', 'html', 'htm', 'json', 'webmanifest', 'txt', 'xml', 'wasm',
  'png', 'jpg', 'jpeg', 'gif', 'svg', 'ico', 'webp', 'avif', 'bmp',
  'woff', 'woff2', 'ttf', 'otf', 'eot',
  'mp3', 'mp4', 'webm', 'ogg', 'wav', 'pdf', 'zip', 'gz', 'br',
]);

/** True when the path ends in a real file extension (see ASSET_EXTENSIONS). */
export function hasAssetExtension(relative: string): boolean {
  const ext = path.extname(relative).slice(1).toLowerCase();
  return ext !== '' && ASSET_EXTENSIONS.has(ext);
}

export type WebAppFile =
  | { kind: 'file'; absolutePath: string; immutable: boolean }
  | { kind: 'index'; absolutePath: string }
  | { kind: 'missing' };

/**
 * Maps a request path (the app is served at the site root) to what should be sent:
 * - an existing file inside web/dist (hashed files under assets/ are cached forever);
 * - a path that looks like a file (ends in a real file extension, hasAssetExtension) but
 *   does not exist → missing (404), so a broken script tag never receives HTML;
 * - anything else is a screen of the single-page app → index.html.
 * Paths that escape web/dist (../) are refused.
 */
export function resolveWebAppFile(distDir: string, requestPath: string): WebAppFile {
  let relative: string;
  try {
    relative = decodeURIComponent(requestPath.replace(/^\/+/, ''));
  } catch {
    return { kind: 'missing' };
  }
  if (relative.includes('\0')) return { kind: 'missing' };
  const target = path.resolve(distDir, relative);
  const inside = target === distDir || target.startsWith(distDir + path.sep);
  if (!inside) return { kind: 'missing' };

  if (relative !== '' && fs.existsSync(target) && fs.statSync(target).isFile()) {
    const isIndex = path.basename(target) === 'index.html' && path.dirname(target) === distDir;
    if (isIndex) return { kind: 'index', absolutePath: target };
    return { kind: 'file', absolutePath: target, immutable: relative.startsWith('assets/') };
  }
  if (relative.startsWith('assets/') || hasAssetExtension(relative)) return { kind: 'missing' };
  return { kind: 'index', absolutePath: path.join(distDir, 'index.html') };
}

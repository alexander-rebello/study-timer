import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface StaticFile {
  body: Buffer;
  contentType: string;
  etag: string;
}

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

/** Files served from the site root: the service worker needs root scope. Everything else lives in assets/. */
const ROOT_FILES: readonly string[] = ['sw.js', 'manifest.webmanifest'];

function read(file: string): StaticFile {
  const body = fs.readFileSync(file);
  return {
    body,
    contentType: CONTENT_TYPES[path.extname(file)] ?? 'application/octet-stream',
    etag: `"${crypto.createHash('sha1').update(body).digest('base64url').slice(0, 20)}"`,
  };
}

/**
 * Loads the app shell and every file under `assets/` into memory once at startup.
 * Requests are matched against this fixed map, so path traversal is impossible by construction.
 */
export function loadStatic(dir: string): {
  index: StaticFile;
  assets: Map<string, StaticFile>;
  rootFiles: Map<string, StaticFile>;
} {
  const assets = new Map<string, StaticFile>();
  const assetsDir = path.join(dir, 'assets');
  if (fs.existsSync(assetsDir)) {
    for (const entry of fs.readdirSync(assetsDir, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const full = path.join(entry.parentPath, entry.name);
      const urlPath = '/' + path.relative(dir, full).split(path.sep).join('/');
      assets.set(urlPath, read(full));
    }
  }
  const rootFiles = new Map<string, StaticFile>();
  for (const name of ROOT_FILES) {
    const file = path.join(dir, name);
    if (fs.existsSync(file)) rootFiles.set(`/${name}`, read(file));
  }
  return { index: read(path.join(dir, 'index.html')), assets, rootFiles };
}

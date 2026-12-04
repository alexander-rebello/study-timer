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

const BUILD_PLACEHOLDER = '__BUILD_VERSION__';

const digest = (body: Buffer | string): string =>
  crypto.createHash('sha1').update(body).digest('base64url');

function make(file: string, body: Buffer): StaticFile {
  return {
    body,
    contentType: CONTENT_TYPES[path.extname(file)] ?? 'application/octet-stream',
    etag: `"${digest(body).slice(0, 20)}"`,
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
  /** Fingerprint of every served file; stamped into the shell so open tabs can spot a newer build. */
  version: string;
} {
  const assets = new Map<string, StaticFile>();
  const assetsDir = path.join(dir, 'assets');
  if (fs.existsSync(assetsDir)) {
    for (const entry of fs.readdirSync(assetsDir, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const full = path.join(entry.parentPath, entry.name);
      const urlPath = '/' + path.relative(dir, full).split(path.sep).join('/');
      assets.set(urlPath, make(full, fs.readFileSync(full)));
    }
  }
  const rootFiles = new Map<string, StaticFile>();
  for (const name of ROOT_FILES) {
    const file = path.join(dir, name);
    if (fs.existsSync(file)) rootFiles.set(`/${name}`, make(file, fs.readFileSync(file)));
  }

  const indexFile = path.join(dir, 'index.html');
  const template = fs.readFileSync(indexFile);
  const fingerprint = crypto.createHash('sha1').update(template);
  const named = [...assets, ...rootFiles].toSorted(([a], [b]) => a.localeCompare(b));
  for (const [name, file] of named) fingerprint.update(`\0${name}\0${file.etag}`);
  const version = fingerprint.digest('base64url').slice(0, 12);
  const stamped = Buffer.from(template.toString('utf8').replaceAll(BUILD_PLACEHOLDER, version));
  return { index: make(indexFile, stamped), assets, rootFiles, version };
}

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}

interface Manifest {
  name: string;
  short_name: string;
  start_url: string;
  display: string;
  icons: ManifestIcon[];
}

const manifest = JSON.parse(fs.readFileSync('public/manifest.webmanifest', 'utf8')) as Manifest;

function pngSize(file: string): { width: number; height: number } {
  const bytes = fs.readFileSync(file);
  assert.equal(bytes.subarray(1, 4).toString(), 'PNG', `${file} is a PNG`);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

describe('web app manifest', () => {
  it('has what browsers require to offer installation', () => {
    assert.ok(manifest.name);
    assert.ok(manifest.short_name);
    assert.equal(manifest.start_url, '/');
    assert.equal(manifest.display, 'standalone');
    const sizes = manifest.icons.map((i) => i.sizes);
    assert.ok(sizes.includes('192x192') && sizes.includes('512x512'));
    assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'));
  });

  it('points at icon files that exist with the declared dimensions', () => {
    for (const icon of manifest.icons) {
      const file = path.join('public', icon.src);
      assert.ok(fs.existsSync(file), `${icon.src} exists`);
      if (icon.type === 'image/png') {
        const [w] = icon.sizes.split('x').map(Number);
        assert.deepEqual(pngSize(file), { width: w, height: w }, icon.src);
      }
    }
  });

  it('is linked from the page together with a favicon', () => {
    const html = fs.readFileSync('public/index.html', 'utf8');
    assert.match(html, /rel="manifest" href="\/manifest\.webmanifest"/);
    assert.match(html, /rel="icon"/);
    assert.match(html, /rel="apple-touch-icon"/);
  });
});

describe('service worker', () => {
  const source = fs.readFileSync('public/sw.js', 'utf8');

  it('never intercepts API traffic or non-GET requests', () => {
    assert.match(source, /startsWith\('\/api\/'\)/);
    assert.match(source, /request\.method !== 'GET'/);
  });

  it('is registered by the client from the site root', () => {
    assert.match(fs.readFileSync('src/client/pwa.ts', 'utf8'), /register\('\/sw\.js'\)/);
  });
});

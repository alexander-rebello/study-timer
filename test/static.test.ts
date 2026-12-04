import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadStatic } from '../src/server/static.ts';

function makeDir(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'timer-version-'));
  for (const [name, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), body);
  }
  return dir;
}

const INDEX = '<meta name="build" content="__BUILD_VERSION__" />';

describe('build version', () => {
  it('is stamped into the page shell', () => {
    const { index, version } = loadStatic(makeDir({ 'index.html': INDEX }));
    assert.match(version, /^[A-Za-z0-9_-]{12}$/);
    assert.equal(index.body.toString(), `<meta name="build" content="${version}" />`);
  });

  it('stays the same for identical files and changes with any asset', () => {
    const files = { 'index.html': INDEX, 'assets/app.js': 'a', 'sw.js': 's' };
    const first = loadStatic(makeDir(files)).version;
    assert.equal(loadStatic(makeDir(files)).version, first);
    assert.notEqual(loadStatic(makeDir({ ...files, 'assets/app.js': 'b' })).version, first);
    assert.notEqual(loadStatic(makeDir({ ...files, 'sw.js': 'c' })).version, first);
    assert.notEqual(
      loadStatic(makeDir({ ...files, 'index.html': `${INDEX}<p>x</p>` })).version,
      first,
    );
  });
});

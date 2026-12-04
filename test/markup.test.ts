import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ELEMENT_CLASS: Readonly<Record<string, string>> = {
  div: 'HTMLDivElement',
  p: 'HTMLParagraphElement',
  button: 'HTMLButtonElement',
  input: 'HTMLInputElement',
  form: 'HTMLFormElement',
  span: 'HTMLSpanElement',
  a: 'HTMLAnchorElement',
  h2: 'HTMLHeadingElement',
  ol: 'HTMLOListElement',
  ul: 'HTMLUListElement',
  select: 'HTMLSelectElement',
  details: 'HTMLDetailsElement',
};

/** `byId` throws at startup if markup and code disagree, which would blank the whole page. */
it('every element the client looks up exists in index.html with the expected type', () => {
  const html = fs.readFileSync('public/index.html', 'utf8');
  const tags = new Map<string, string>();
  for (const [, tag = '', id = ''] of html.matchAll(/<(\w+)[^>]*?\bid="([^"]+)"/g)) {
    tags.set(id, tag);
  }

  const dir = 'src/client';
  let checked = 0;
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
    const source = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const [, id = '', cls = ''] of source.matchAll(/byId\(\s*'([^']+)',\s*(\w+)/g)) {
      const tag = tags.get(id);
      assert.ok(tag, `${file}: #${id} is missing from index.html`);
      // HTMLElement is the common base class, so it matches any tag at runtime.
      const accepted = [ELEMENT_CLASS[tag], 'HTMLElement'];
      assert.ok(accepted.includes(cls), `${file}: #${id} is a <${tag}> but looked up as ${cls}`);
      checked += 1;
    }
  }
  assert.ok(checked > 30, 'expected to check the client lookups');
});

/** A palette without CSS silently renders with the :root defaults and a swatch of the wrong color. */
it('every palette has a stylesheet block that defines its accent for both themes', async () => {
  const { PALETTES } = await import('../src/shared/settings.ts');
  const css = fs.readFileSync('public/assets/styles.css', 'utf8');
  for (const id of PALETTES) {
    const block = new RegExp(`\\[data-palette='${id}'\\]\\s*\\{([^}]*)\\}`).exec(css)?.[1];
    assert.ok(block, `styles.css has no block for palette ${id}`);
    assert.match(block, /--accent-dark:/, `${id} lacks --accent-dark`);
    assert.match(block, /--accent-light:/, `${id} lacks --accent-light`);
  }
});

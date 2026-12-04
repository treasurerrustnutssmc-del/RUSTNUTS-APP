#!/usr/bin/env node
// Prints an Edge Function as one file for the Supabase dashboard editor (how Jeff deploys): each
// relative import in the entry or a sibling/shared module is replaced by that module's source,
// exports and all. Resolve each import from its own file. A module used
// twice goes in once. Imports from npm: and https: are left as they are.
//   node scripts/bundle-function.mjs purge-files > /path/to/purge-files-index.ts
import { readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const slug = process.argv[2];
if (!slug) {
  console.error('Usage: node scripts/bundle-function.mjs <function-slug>');
  process.exit(1);
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'supabase', 'functions');
const seen = new Set();

function inline(file) {
  if (seen.has(file)) return '';
  seen.add(file);
  const name = relative(root, file).replaceAll('\\', '/');
  const source = withShared(readFileSync(file, 'utf8'), file).trimEnd();
  return `// ---- from supabase/functions/${name} (pasted in so the dashboard editor needs one file) ----\n${source}\n// ---- end of ${name} ----\n`;
}

function withShared(code, file) {
  return code.replace(/^import [^;]*?from '((?:\.\.\/_shared|\.)\/[\w-]+\.ts)';\r?\n/gm,
    (_line, path) => inline(resolve(dirname(file), path)));
}

const entry = join(root, slug, 'index.ts');
process.stdout.write(withShared(readFileSync(entry, 'utf8'), entry));

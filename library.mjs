// Maintains the derived HTML library in the workspace root: records.html (view)
// plus records.json (index) and archive/ (previous copies). The journal store in
// .daily-notes/ stays the source of truth; this module rebuilds the readable
// library from it, atomically, after every mutation.
import * as fs from 'node:fs/promises';
import path from 'node:path';

import { buildEntries, renderHtml, renderIndex } from './html.mjs';
import { atomicWrite } from './store.mjs';

const ARCHIVE_KEEP = 30;
const ARCHIVE_PATTERN = /^records-\d{8}-\d{9}\.html$/;
export const SPLIT_ENTRIES = 2000;
export const SPLIT_BYTES = 5 * 1024 * 1024;
export const shouldSplit = (count, bytes) => count > SPLIT_ENTRIES || bytes > SPLIT_BYTES;

function archiveName(date) {
  const pad = (value, width = 2) => String(value).padStart(width, '0');
  return `records-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}${pad(date.getMilliseconds(), 3)}.html`;
}

export function buildIndex(entries) {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    total: entries.length,
    entries: entries.map(({ id, title, category, tags, createdAt }) => ({ id, title, category, tags, createdAt, anchor: id })),
  };
}

async function trimArchive(directory) {
  const names = (await fs.readdir(directory)).filter((name) => ARCHIVE_PATTERN.test(name)).sort().reverse();
  for (const old of names.slice(ARCHIVE_KEEP)) await fs.rm(path.join(directory, old), { force: true });
}

export async function writeLibrary(store, root) {
  const entries = buildEntries(await store.exportAll());
  const htmlFile = path.join(root, 'records.html');
  const jsonFile = path.join(root, 'records.json');
  const archiveDirectory = path.join(root, 'archive');
  // Keep the previous view before replacing it; a missing file just means this
  // is the first write. A failure here must not block the fresh write.
  try {
    const current = await fs.readFile(htmlFile, 'utf8');
    await fs.mkdir(archiveDirectory, { recursive: true });
    await fs.writeFile(path.join(archiveDirectory, archiveName(new Date())), current, 'utf8');
    await trimArchive(archiveDirectory);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const html = renderHtml(entries);
  await atomicWrite(htmlFile, html);
  await atomicWrite(jsonFile, `${JSON.stringify(buildIndex(entries))}\n`);
  return { path: htmlFile, total: entries.length, shouldSplit: shouldSplit(entries.length, html.length) };
}

// Splits the library into per-year volumes plus a linking index, for very large
// libraries. Kept separate from writeLibrary so it only runs on explicit user
// confirmation (decision: never split without asking). records.html is retained
// as the canonical single-file backup.
export async function splitLibrary(store, root) {
  const entries = buildEntries(await store.exportAll());
  const byYear = new Map();
  for (const entry of entries) {
    const year = /^\d{4}/.exec(entry.createdAt)?.[0] ?? 'other';
    const bucket = byYear.get(year) ?? [];
    bucket.push(entry);
    byYear.set(year, bucket);
  }
  const years = [...byYear.keys()].sort((a, b) => a.localeCompare(b, 'zh'));
  const volumes = [];
  for (const year of years) {
    const name = `records-${year}.html`;
    await atomicWrite(path.join(root, name), renderHtml(byYear.get(year)));
    volumes.push({ name, year, count: byYear.get(year).length });
  }
  const indexFile = path.join(root, 'index.html');
  await atomicWrite(indexFile, renderIndex(volumes, entries.length));
  await atomicWrite(path.join(root, 'records.json'), `${JSON.stringify(buildIndex(entries))}\n`);
  return { volumes, index: indexFile, total: entries.length };
}

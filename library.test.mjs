import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildIndex, writeLibrary, splitLibrary, shouldSplit } from './library.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-daily-notes-lib-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  return root;
}

const storeWith = (text, labels = ['生活'], tags = ['日常'], id = '20250101120000000-aaaaaaaaaaaa-bbbbbbbbbbbb') => ({
  exportAll: async () => [{ record: { id, createdAt: '2025-01-01T12:00:00.000Z', labels, tags }, text }],
});

test('writeLibrary produces the view, the index, and archives the previous view', async (t) => {
  const root = await fixture(t);
  await writeLibrary(storeWith('今天去买菜做饭。'), root);
  const html = await readFile(join(root, 'records.html'), 'utf8');
  assert.match(html, /今天去买菜做饭。/);
  assert.match(html, /生活/);
  assert.match(html, /共 1 条/);
  const index = JSON.parse(await readFile(join(root, 'records.json'), 'utf8'));
  assert.equal(index.version, 1);
  assert.equal(index.total, 1);
  assert.deepEqual(index.entries[0], {
    id: '20250101120000000-aaaaaaaaaaaa-bbbbbbbbbbbb', title: '今天去买菜做饭。',
    category: '生活', tags: ['日常'], createdAt: '2025-01-01T12:00:00.000Z', anchor: '20250101120000000-aaaaaaaaaaaa-bbbbbbbbbbbb',
  });
  await writeLibrary(storeWith('第二条：读书笔记。', ['知识'], ['学习']), root);
  const archived = await readdir(join(root, 'archive'));
  assert.equal(archived.length, 1);
  assert.match(archived[0], /^records-\d{8}-\d{9}\.html$/);
  assert.match(await readFile(join(root, 'archive', archived[0]), 'utf8'), /今天去买菜做饭。/);
  assert.match(await readFile(join(root, 'records.html'), 'utf8'), /第二条：读书笔记。/);
});

test('archive keeps only the last 30 previous versions', async (t) => {
  const root = await fixture(t);
  for (let i = 1; i <= 32; i += 1) {
    const id = `20250101120000000-aaaaaaaaaaaa-${String(i).padStart(12, '0')}`;
    await writeLibrary(storeWith(`第 ${i} 条内容。`, ['生活'], [], id), root);
  }
  const archived = await readdir(join(root, 'archive'));
  assert.equal(archived.length, 30);
});

test('buildIndex maps the anchor to the id and mirrors category/tags', () => {
  const entries = [{ id: 'id-1', title: 'T', category: '知识', tags: ['学习'], createdAt: '2025-01-01T00:00:00.000Z' }];
  const index = buildIndex(entries);
  assert.equal(index.total, 1);
  assert.equal(index.entries[0].anchor, 'id-1');
  assert.deepEqual(index.entries[0].tags, ['学习']);
});

test('writeLibrary returns the file path, total, and split flag', async (t) => {
  const root = await fixture(t);
  const result = await writeLibrary(storeWith('一行。'), root);
  assert.equal(result.total, 1);
  assert.equal(result.shouldSplit, false);
  assert.match(result.path, /records\.html$/);
});

test('shouldSplit flags only when over the entry or byte threshold', () => {
  assert.equal(shouldSplit(10, 100), false);
  assert.equal(shouldSplit(2000, 100), false);
  assert.equal(shouldSplit(2001, 100), true);
  assert.equal(shouldSplit(10, 5 * 1024 * 1024), false);
  assert.equal(shouldSplit(10, 5 * 1024 * 1024 + 1), true);
});

test('splitLibrary writes per-year volumes and a linking index', async (t) => {
  const root = await fixture(t);
  const store = {
    exportAll: async () => [
      { record: { id: 'a', createdAt: '2025-03-01T00:00:00.000Z', labels: ['生活'], tags: [] }, text: '2025 的生活。' },
      { record: { id: 'b', createdAt: '2025-08-01T00:00:00.000Z', labels: ['知识'], tags: ['学习'] }, text: '2025 的知识。' },
      { record: { id: 'c', createdAt: '2026-01-01T00:00:00.000Z', labels: ['情绪'], tags: [] }, text: '2026 的情绪。' },
    ],
  };
  const result = await splitLibrary(store, root);
  assert.equal(result.total, 3);
  assert.deepEqual(result.volumes.map((volume) => volume.year), ['2025', '2026']);
  assert.match(await readFile(join(root, 'records-2025.html'), 'utf8'), /2025 的生活。/);
  assert.match(await readFile(join(root, 'records-2025.html'), 'utf8'), /2025 的知识。/);
  assert.match(await readFile(join(root, 'records-2026.html'), 'utf8'), /2026 的情绪。/);
  const index = await readFile(join(root, 'index.html'), 'utf8');
  assert.match(index, /records-2025\.html/);
  assert.match(index, /records-2026\.html/);
  assert.match(index, /共 3 条/);
  assert.match(index, /2 卷/);
  assert.match(index, /2 条记录/);
  assert.match(index, /1 条记录/);
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { hashText, JournalStore } from './store.mjs';

const defaultTime = Date.parse('2026-12-01T15:30:00.000Z');
const json = (value) => `${JSON.stringify(value)}\n`;
const readJSON = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));
const digest = (value) => createHash('sha256').update(value).digest('hex');
const publicError = (code) => (error) => error.code === code && /[\u4e00-\u9fff]/.test(error.publicMessage);
const sample = (text, extra) => ({ text, labels: ['生活'], confidence: 0.8, ...extra });

async function workspace(t, options = {}) {
  const parent = await fs.realpath(tmpdir());
  const root = await fs.mkdtemp(path.join(parent, 'journal-store-test-'));
  t.after(async () => {
    assert.equal(path.dirname(root), parent);
    assert.match(path.basename(root), /^journal-store-test-[A-Za-z0-9]+$/);
    await fs.rm(root, { recursive: true, force: true });
  });
  let now = defaultTime;
  const storeOptions = { now: () => now, ...options };
  const data = path.join(root, '.daily-notes');
  return {
    root, data, store: new JournalStore(root, storeOptions), storeOptions,
    setTime(value) { now = typeof value === 'number' ? value : Date.parse(value); },
    index: path.join(data, 'index.json'),
    journal: path.join(data, 'journal.json'),
    pending: path.join(data, 'pending.md'),
    backups: path.join(data, 'backups'),
    entry: (id) => path.join(data, 'entries', `${id}.md`),
  };
}

function restart(root, command = 'await store.list()', args = []) {
  const script = `import { JournalStore } from ${JSON.stringify(new URL('./store.mjs', import.meta.url).href)};
    const store = new JournalStore(process.argv[1]);
    try { console.log(JSON.stringify(${command})); }
    catch (error) { console.log(JSON.stringify({ error: error.code })); }`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script, '--', root, ...args], {
    env: process.versions.electron ? { ...process.env, ELECTRON_RUN_AS_NODE: '1' } : process.env,
    encoding: 'utf8',
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function intent(before, after, { add = null, remove = [] } = {}) {
  return { version: 1, before: digest(json(before)), after, add, remove };
}

test('preserves exact UTF-8 original and canonicalizes only the duplicate lookup', async (t) => {
  const { store, index, entry, root } = await workspace(t);
  const original = '\ufeff  可识别的私密测试正文🙂\r\n下一行\r再一行\r\n \t';
  const canonical = '可识别的私密测试正文🙂\n下一行\n再一行';
  assert.equal(hashText(original), digest(canonical));
  assert.deepEqual(await store.list(), { items: [], page: 0, pages: 0, total: 0 });
  assert.equal(await store.find(digest(canonical)), null);
  const saved = await store.save(sample(original, { tags: [' 私人 '], suggestedLabels: ['工作'] }));
  assert.equal(saved.duplicate, false);
  assert.equal(saved.record.createdAt, '2026-12-01T15:30:00.000Z');
  assert.equal(saved.record.source, 'paste');
  assert.equal(saved.record.confirmed, true);
  assert.equal(saved.record.revision, 1);
  assert.deepEqual(saved.record.tags, ['私人']);
  assert.deepEqual(await fs.readFile(entry(saved.record.id)), Buffer.from(original));
  assert.deepEqual(await store.save(sample(canonical, { labels: ['不覆盖'] })), { record: saved.record, duplicate: true });
  assert.deepEqual(await store.find(digest(canonical)), saved.record);
  assert.deepEqual(await store.read(saved.record.id), { ...saved.record, text: original });
  assert.equal((await store.list()).items[0].text, undefined);
  assert.match((await store.list()).items[0].preview, /可识别的私密测试正文🙂 下一行/);
  const onDisk = await fs.readFile(index, 'utf8');
  assert.doesNotMatch(onDisk, /私密测试正文|suggestedLabels|工作/);
  assert.deepEqual(restart(root, 'await store.read(process.argv[2])', [saved.record.id]), { ...saved.record, text: original });
});

test('validates writes, reads, dates, and pages with generic Chinese public errors', async (t) => {
  assert.throws(() => new JournalStore('relative'), publicError('WORKSPACE'));
  const { store } = await workspace(t);
  for (const text of [null, ' \r\n ', '\ud800', '🙂'.repeat(50_000) + 'x']) {
    await assert.rejects(store.save(sample(text)), publicError('TEXT'));
  }
  for (const labels of [[], ['重', '重'], [' '], ['长'.repeat(41)], Array(1), Array.from({ length: 17 }, (_, i) => `${i}`)]) {
    await assert.rejects(store.save(sample('正文', { labels })), publicError('LABELS'));
  }
  for (const tags of [null, [' 同', '同 '], [' '], ['长'.repeat(41)], Array.from({ length: 13 }, (_, i) => `${i}`)]) {
    await assert.rejects(store.save(sample('正文', { tags })), publicError('TAGS'));
  }
  await assert.rejects(store.save(sample('正文', { suggestedLabels: ['错', '错'] })), publicError('LABELS'));
  for (const confidence of [undefined, null, NaN, Infinity, -0.1, 1.01]) {
    await assert.rejects(store.save(sample('正文', { confidence })), publicError('CONFIDENCE'));
  }
  await assert.rejects(store.list({ page: -1 }), publicError('PAGE'));
  await assert.rejects(store.find('x'), publicError('HASH'));
  await assert.rejects(store.read('../index.json'), publicError('ID'));
  await assert.rejects(store.prepareDelete({ date: '2026-02-30', timeZone: 'UTC' }), publicError('DELETE_TARGET'));
  await assert.rejects(store.prepareDelete({ date: '2026-02-28', timeZone: 'Invalid/Timezone' }), publicError('DELETE_TARGET'));
  await assert.rejects(store.prepareDelete({ date: '2026-02-28' }), publicError('DELETE_TARGET'));
  await assert.rejects(store.commitDelete('not-a-token'), publicError('DELETE_TOKEN'));
  assert.equal((await store.list()).total, 0);
  const borderline = '🙂'.repeat(50_000);
  const accepted = await store.save(sample(borderline, { confidence: 1 }));
  assert.equal((await store.read(accepted.record.id)).text, borderline);
});

test('serializes promises across instances, deduplicates racing saves, and paginates newest first', async (t) => {
  let seq = defaultTime;
  const { store, root, storeOptions } = await workspace(t, { now: () => seq++ });
  const other = new JournalStore(path.join(root, '.'), storeOptions);
  const results = await Promise.all([
    store.save(sample('同一篇\r\n测试')), other.save(sample(' 同一篇\n测试 ')),
    ...Array.from({ length: 12 }, (_, i) => (i % 2 ? store : other).save(sample(`独立 ${i}`))),
  ]);
  assert.equal(results.filter(({ duplicate }) => duplicate).length, 1);
  assert.equal(results[0].record.id, results[1].record.id);
  const first = await store.list();
  const last = await other.list({ page: 999 });
  assert.deepEqual([first.page, first.pages, first.total, first.items.length], [0, 2, 13, 12]);
  assert.deepEqual([last.page, last.pages, last.total, last.items.length], [1, 2, 13, 1]);
  const stamps = [...first.items, ...last.items].map(({ createdAt }) => createdAt);
  assert.deepEqual(stamps, [...stamps].sort().reverse());
});

test('revises category and tags independently, rejects stale revisions, and only learns corrections', async (t) => {
  const { store, setTime, entry } = await workspace(t);
  const saved = await store.save(sample('分类测试', { labels: ['生活', '随想'], suggestedLabels: ['随想', '生活'] }));
  const { id } = saved.record;
  assert.equal(saved.record.learned, false);
  assert.deepEqual(await store.revise({ id, expectedRevision: 1, labels: ['随想', '生活'] }), saved.record);
  setTime('2026-12-02T08:16:00.000Z');
  const tagged = await store.revise({ id, expectedRevision: 1, tags: [' 记忆 '] });
  assert.equal(tagged.revision, 2);
  assert.equal(tagged.learned, false);
  assert.deepEqual(tagged.tags, ['记忆']);
  assert.deepEqual(await store.corpus(), []);
  await assert.rejects(store.revise({ id, expectedRevision: 1, tags: [] }), publicError('CONFLICT'));
  const revised = await store.revise({ id, expectedRevision: 2, labels: ['工作'] });
  assert.equal(revised.revision, 3);
  assert.equal(revised.learned, true);
  assert.deepEqual(revised.history, [
    { labels: ['生活', '随想'], tags: [], revision: 1, changedAt: '2026-12-02T08:16:00.000Z' },
    { labels: ['生活', '随想'], tags: ['记忆'], revision: 2, changedAt: '2026-12-02T08:16:00.000Z' },
  ]);
  assert.deepEqual(await store.corpus(), [{ text: '分类测试', labels: ['工作'] }]);
  assert.equal(await fs.readFile(entry(id), 'utf8'), '分类测试');
});

test('uses only the newest 60 corrected originals as local examples', async (t) => {
  let seq = defaultTime;
  const { store } = await workspace(t, { now: () => seq++ });
  await store.save(sample('与示例无关的未纠正日记'));
  for (let i = 0; i < 62; i++) {
    await store.save(sample(`已纠正 ${i}`, { suggestedLabels: ['工作'] }));
  }
  await store.save(sample('更新但未纠正的日记'));
  assert.deepEqual(await store.corpus(), Array.from({ length: 60 }, (_, i) => ({
    text: `已纠正 ${61 - i}`, labels: ['生活'],
  })));
});

test('binds single-use delete to workspace selection and revision with expiration', async (t) => {
  let monotonic = 100;
  const { store, root, storeOptions, entry, backups } = await workspace(t, {
    tokenTtlMs: 10, tokenNow: () => monotonic,
  });
  const { store: foreign } = await workspace(t);
  const { record } = await store.save(sample('删前备份原文\r\n'));
  const expired = await store.prepareDelete({ id: record.id });
  monotonic += 10;
  await assert.rejects(store.commitDelete(expired.token), publicError('DELETE_TOKEN'));
  const stale = await store.prepareDelete({ id: record.id });
  assert.equal(restart(root, 'await store.commitDelete(process.argv[2])', [stale.token]).error, 'DELETE_TOKEN');
  await store.revise({ id: record.id, expectedRevision: 1, tags: ['改变'] });
  await assert.rejects(store.commitDelete(stale.token), publicError('DELETE_CHANGED'));
  await assert.rejects(store.commitDelete(stale.token), publicError('DELETE_TOKEN'));
  const fresh = await store.prepareDelete({ id: record.id });
  assert.equal(fresh.count, 1);
  await assert.rejects(foreign.commitDelete(fresh.token), publicError('DELETE_TOKEN'));
  const other = new JournalStore(root, storeOptions);
  const outcomes = await Promise.allSettled([other.commitDelete(fresh.token), store.commitDelete(fresh.token)]);
  assert.equal(outcomes.filter(({ status }) => status === 'fulfilled').length, 1);
  const done = outcomes.find(({ status }) => status === 'fulfilled').value;
  assert.equal(done.count, 1);
  assert.match(done.backup, /^pre-delete-\d{17}-[a-f0-9]{12}\.json$/);
  assert.equal(outcomes.find(({ status }) => status === 'rejected').reason.code, 'DELETE_TOKEN');
  assert.equal(await store.find(record.hash), null);
  await assert.rejects(fs.lstat(entry(record.id)), { code: 'ENOENT' });
  await assert.rejects(store.prepareDelete({ id: record.id }), publicError('NOT_FOUND'));
  const preDeleteName = (await fs.readdir(backups)).find((name) => name.startsWith('pre-delete-'));
  const backup = await readJSON(path.join(backups, preDeleteName));
  assert.equal(backup.entries[0].text, '删前备份原文\r\n');
  assert.equal(backup.entries[0].record.revision, 2);
});

test('selects local calendar date by time zone and refuses a changed day snapshot', async (t) => {
  const { store, setTime } = await workspace(t);
  setTime('2026-12-01T15:59:59.999Z');
  const outside = (await store.save(sample('上海午夜之前'))).record;
  setTime('2026-12-01T16:00:00.000Z');
  await store.save(sample('上海午夜'));
  const selection = { date: '2026-12-02', timeZone: 'Asia/Shanghai' };
  const first = await store.prepareDelete(selection);
  assert.equal(first.count, 1);
  setTime('2026-12-02T15:59:59.999Z');
  await store.save(sample('上海当天最后一刻'));
  await assert.rejects(store.commitDelete(first.token), publicError('DELETE_CHANGED'));
  const next = await store.prepareDelete(selection);
  assert.equal(next.count, 2);
  setTime('2026-12-02T16:00:00.000Z');
  const following = (await store.save(sample('上海次日午夜'))).record;
  const deleted = await store.commitDelete(next.token);
  assert.equal(deleted.count, 2);
  assert.match(deleted.backup, /^pre-delete-\d{17}-[a-f0-9]{12}\.json$/);
  assert.deepEqual((await store.list()).items.map(({ id }) => id), [following.id, outside.id]);
  assert.deepEqual(await store.prepareDelete(selection), { token: null, count: 0 });
});

test('keeps bounded daily and pre-delete plaintext backups', async (t) => {
  const { store, setTime, backups } = await workspace(t);
  const anchor = '备份保留的日记';
  await store.save(sample(anchor));
  for (let i = 2; i <= 13; i++) {
    setTime(`2026-12-${String(i).padStart(2, '0')}T12:00:00.000Z`);
    const { record } = await store.save(sample(`暂存 ${i}`));
    const { token } = await store.prepareDelete({ id: record.id });
    await store.commitDelete(token);
  }
  const names = await fs.readdir(backups);
  const daily = names.filter((name) => name.startsWith('daily-')).sort();
  const deletions = names.filter((name) => name.startsWith('pre-delete-')).sort();
  assert.equal(daily.length, 7);
  assert.match(daily[0], /12-07/);
  assert.equal(deletions.length, 10);
  assert.match(deletions[0], /20261204/);
  assert.equal((await readJSON(path.join(backups, daily.at(-1)))).entries[0].text, anchor);
  assert.equal((await readJSON(path.join(backups, deletions.at(-1)))).entries[0].text, '暂存 13');
});

test('recovers save intents across process restarts on either side of the index rename', async (t) => {
  const empty = { version: 1, records: [] };
  for (const stage of ['pending-only', 'intent', 'entry-moved', 'index-committed']) {
    const { store, root, index, journal, pending, entry, data } = await workspace(t);
    const text = `恢复正文明文 ${stage}\r\n`;
    const { record } = await store.save(sample(text));
    const after = await readJSON(index);
    await fs.writeFile(path.join(data, '.tmp-000000000000000000000000'), 'partial write');
    if (stage === 'pending-only' || stage === 'intent') await fs.rename(entry(record.id), pending);
    if (stage !== 'index-committed') await fs.unlink(index);
    if (stage !== 'pending-only') await fs.writeFile(journal, json(intent(empty, after, { add: record.id })));
    if (stage === 'pending-only') {
      assert.equal(restart(root).total, 0);
    } else {
      assert.deepEqual(restart(root, 'await store.read(process.argv[2])', [record.id]), { ...record, text });
      assert.deepEqual(await fs.readFile(entry(record.id)), Buffer.from(text));
      assert.equal(restart(root).total, 1);
    }
    await assert.rejects(fs.lstat(pending), { code: 'ENOENT' });
    await assert.rejects(fs.lstat(journal), { code: 'ENOENT' });
    assert.ok((await fs.readdir(data)).every((name) => !name.startsWith('.tmp-')));
  }
});

test('recovers persisted deletion intents in new processes and completes file removal', async (t) => {
  for (const stage of ['intent', 'index-committed', 'entry-unlinked']) {
    const { store, root, index, journal, entry, backups } = await workspace(t);
    const { record } = await store.save(sample('恢复删除用正文'));
    const before = await readJSON(index);
    const { token } = await store.prepareDelete({ id: record.id });
    await store.commitDelete(token);
    const after = await readJSON(index);
    if (stage === 'intent') await fs.writeFile(index, json(before));
    if (stage !== 'entry-unlinked') await fs.writeFile(entry(record.id), '恢复删除用正文');
    await fs.writeFile(journal, json(intent(before, after, { remove: [record.id] })));
    assert.equal(restart(root).total, 0);
    assert.equal(restart(root).total, 0);
    await assert.rejects(fs.lstat(entry(record.id)), { code: 'ENOENT' });
    await assert.rejects(fs.lstat(journal), { code: 'ENOENT' });
    assert.ok((await fs.readdir(backups)).some((name) => name.startsWith('pre-delete-')));
  }
});

test('rejects invalid on-disk state and refuses malformed UTF-8 and content modifications', async (t) => {
  const { store, index, entry } = await workspace(t);
  const { record } = await store.save(sample('当作原文'));
  for (const data of [Buffer.from([0xff, 0xfe]), Buffer.from('另一段原文')]) {
    await fs.writeFile(entry(record.id), data);
    await assert.rejects(store.read(record.id), publicError('CORRUPT'));
  }
  const saved = await readJSON(index);
  for (const malformed of [
    { ...saved, records: [{ ...record, confidence: 2 }] },
    { ...saved, records: [{ ...record, history: [{}] }] },
    { ...saved, records: [{ ...record, tags: [' 不应保存的外部空格 '] }] },
    { ...saved, records: [{ ...record, text: '不应进入索引' }] },
    { ...saved, records: [record, record] },
  ]) {
    await fs.writeFile(index, json(malformed));
    await assert.rejects(store.list(), publicError('CORRUPT'));
  }
  await fs.unlink(index);
  await assert.rejects(store.list(), publicError('CORRUPT'));
});

test('rejects directory junction escapes and hard-linked bodies', async (t) => {
  const { store, root, data, entry } = await workspace(t);
  const foreign = path.join(root, 'outside');
  await fs.mkdir(foreign);
  const kind = process.platform === 'win32' ? 'junction' : 'dir';
  await fs.symlink(foreign, data, kind);
  await assert.rejects(store.list(), publicError('PATH'));
  assert.deepEqual(await fs.readdir(foreign), []);
  await fs.rmdir(data).catch(async (error) => {
    if (error.code !== 'ENOTDIR') throw error;
    await fs.unlink(data);
  });
  await fs.mkdir(data);
  const entries = path.join(data, 'entries');
  await fs.symlink(foreign, entries, kind);
  await assert.rejects(store.save(sample('不能写入目录连接')), publicError('PATH'));
  assert.deepEqual(await fs.readdir(foreign), []);
  await fs.rmdir(entries).catch(async (error) => {
    if (error.code !== 'ENOTDIR') throw error;
    await fs.unlink(entries);
  });
  const { record } = await store.save(sample('硬链接测试'));
  const linked = path.join(foreign, 'body-copy.md');
  await fs.link(entry(record.id), linked);
  await assert.rejects(store.read(record.id), publicError('PATH'));
  await assert.rejects(store.commitDelete((await store.prepareDelete({ id: record.id })).token), publicError('PATH'));
  assert.equal(await fs.readFile(linked, 'utf8'), '硬链接测试');
});

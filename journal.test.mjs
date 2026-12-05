import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { makeJournal } from './journal.mjs';

async function fixture(t, options = {}) {
  const path = await mkdtemp(join(tmpdir(), 'dsh-daily-notes-test-'));
  t.after(() => rm(path, { force: true, recursive: true }));
  const ws = { id: 'w1', title: 'Test', path };
  const registry = { list: () => [ws], get: (id) => id === ws.id ? ws : undefined };
  const build = () => makeJournal({ registry, getKey: () => 'fake', settings: {}, ...options });
  return { path, build };
}

test('confirm, deduplicate, revise, reload, and two-step delete via the Host operations', async (t) => {
  const { path, build } = await fixture(t);
  let host = build();
  const call = (op, data) => host(op, { workspaceId: 'w1', ...data });
  const text = ' 今天散步，然后在超市买菜做饭。\r\n';
  const proposed = await call('suggest', { text });
  assert.ok(proposed.labels.includes('生活'));
  assert.equal((await call('list')).total, 0);
  await assert.rejects(call('save', { text: text.trim(), ticket: proposed.ticket, labels: ['生活'] }), /原文已修改/);
  const { record } = await call('save', { text, ticket: proposed.ticket, labels: ['杂事'], tags: ['日常'] });
  assert.equal(record.confirmed, true);
  assert.equal((await call('suggest', { text: text.trim() })).duplicate.id, record.id);
  assert.equal((await call('save', { text: text.trim(), labels: ['生活'] })).duplicate, true);
  const revision = await call('revise', { id: record.id, expectedRevision: record.revision, labels: ['生活'], tags: ['菜谱'] });
  assert.deepEqual(revision.tags, ['菜谱']);
  host = build();
  const loaded = await call('read', { id: record.id });
  assert.equal(loaded.text, text);
  assert.deepEqual(loaded.labels, ['生活']);
  const { token } = await call('prepareDelete', { id: record.id });
  assert.equal((await call('list')).total, 1);
  await call('commitDelete', { token });
  assert.equal((await call('list')).total, 0);
  assert.deepEqual(await readdir(join(path, '.daily-notes', 'entries')), []);
  const index = await readFile(join(path, '.daily-notes', 'index.json'), 'utf8');
  assert.doesNotMatch(index, new RegExp(record.id));
});

test('no external calls without matching consent; failures and crisis preserve the draft', async (t) => {
  const endpoint = 'https://example.test/v1/chat/completions';
  let calls = 0;
  const route = { endpoint, model: 'fixture', keyEnv: 'DSH_DAILY_NOTES_TEST' };
  const { build } = await fixture(t, { settings: { models: { classify: route, reply: route } }, request: async () => {
    calls += 1;
    return { failed: true, truncated: false };
  } });
  const host = build();
  const call = (op, data) => host(op, { workspaceId: 'w1', ...data });
  const { models } = await call('init');
  const text = '昨天焦虑到失眠，不过今天睡了几个小时。';
  await call('suggest', { text });
  await call('suggest', { text, classifyConsent: 'old' });
  const crisis = await call('suggest', { text: '我不想活了', classifyConsent: models.classify.consentId });
  assert.match(crisis.reply, /信任的人/);
  assert.equal(calls, 0);
  const result = await call('suggest', { text, classifyConsent: models.classify.consentId });
  assert.equal(calls, 1);
  assert.deepEqual(result.labels, ['未分类/其他']);
  const { record } = await call('save', { text, labels: ['情绪'], ticket: result.ticket });
  assert.equal((await call('read', { id: record.id })).text, text);
});

test('invalid remote settings and unavailable credentials do not stop local organization', async (t) => {
  const { build } = await fixture(t, {
    settings: { models: {
      classify: { endpoint: 'http://example.test/chat/completions' },
      reply: { endpoint: 'https://example.test/chat/completions', model: 'fixture', keyEnv: 'DSH_DAILY_NOTES_TEST' },
    } },
    getKey: async () => { throw new Error('unavailable'); },
    request: async () => assert.fail('must not make a network request'),
  });
  const host = build();
  const config = await host('init', {});
  assert.deepEqual(config.models, { classify: null, reply: null });
  assert.match(config.modelConfigWarning, /本地整理和保存仍可使用/);
  const result = await host('suggest', { workspaceId: 'w1', text: '读书笔记：今天学到一个新概念。' });
  assert.ok(result.labels.includes('知识'));
});

test('undo restores previous labels and tags through revise', async (t) => {
  const { build } = await fixture(t);
  const host = build();
  const call = (op, data) => host(op, { workspaceId: 'w1', ...data });
  const { record } = await call('save', { text: '读书笔记：算法原理与复杂度。', labels: ['知识'], tags: ['学习'] });
  await call('revise', { id: record.id, expectedRevision: record.revision, labels: ['生活'], tags: ['日常'] });
  const changed = await call('read', { id: record.id });
  assert.deepEqual(changed.labels, ['生活']);
  assert.equal(changed.history.length, 1);
  assert.deepEqual(changed.history[0].labels, ['知识']);
  assert.deepEqual(changed.history[0].tags, ['学习']);
  const undone = await call('revise', {
    id: record.id, expectedRevision: changed.revision,
    labels: changed.history[0].labels, tags: changed.history[0].tags,
  });
  assert.deepEqual(undone.labels, ['知识']);
  assert.deepEqual(undone.tags, ['学习']);
  assert.equal(undone.revision, 3);
});

test('undo can restore a label no longer in the current category config', async (t) => {
  const { build } = await fixture(t);
  let host = build();
  const call = (op, data) => host(op, { workspaceId: 'w1', ...data });
  const { record } = await call('save', { text: '读书笔记：算法原理与复杂度。', labels: ['知识'] });
  await call('revise', { id: record.id, expectedRevision: record.revision, labels: ['生活'] });
  host = build({ settings: { categories: [{ label: '生活', keywords: [] }, { label: '情绪', keywords: [] }] } });
  const changed = await call('read', { id: record.id });
  const undone = await call('revise', {
    id: record.id, expectedRevision: changed.revision,
    labels: changed.history[0].labels, tags: changed.history[0].tags,
  });
  assert.deepEqual(undone.labels, ['知识']);
});

test('delete can be undone from the retained backup, idempotently and durably', async (t) => {
  const { path, build } = await fixture(t);
  let host = build();
  const call = (op, data) => host(op, { workspaceId: 'w1', ...data });
  const { record } = await call('save', { text: '生活记录：今天买菜做饭。', labels: ['生活'], tags: ['日常'] });
  const { token } = await call('prepareDelete', { id: record.id });
  const { backup } = await call('commitDelete', { token });
  assert.ok(backup);
  assert.equal((await call('list')).total, 0);
  assert.deepEqual(await readdir(join(path, '.daily-notes', 'entries')), []);
  assert.equal((await call('restoreDelete', { backup })).count, 1);
  assert.equal((await call('list')).total, 1);
  const loaded = await call('read', { id: record.id });
  assert.equal(loaded.id, record.id);
  assert.equal(loaded.text, '生活记录：今天买菜做饭。');
  assert.deepEqual(loaded.labels, ['生活']);
  assert.deepEqual(loaded.tags, ['日常']);
  assert.equal((await call('restoreDelete', { backup })).count, 0);
  assert.equal((await call('list')).total, 1);
  host = build();
  assert.equal((await call('read', { id: record.id })).text, '生活记录：今天买菜做饭。');
  await assert.rejects(call('restoreDelete', { backup: 'pre-delete-20250101000000000-aaaaaaaaaaaa.json' }), /没有找到/);
});

test('restore of a day deletion brings back all matching records', async (t) => {
  const { build } = await fixture(t);
  const host = build();
  const call = (op, data) => host(op, { workspaceId: 'w1', ...data });
  const first = await call('save', { text: '第一条：生活记录。', labels: ['生活'] });
  const second = await call('save', { text: '第二条：知识记录。', labels: ['知识'] });
  const date = first.record.createdAt.slice(0, 10);
  const { count, token } = await call('prepareDelete', { date, timeZone: 'UTC' });
  assert.equal(count, 2);
  const { backup } = await call('commitDelete', { token });
  assert.equal((await call('list')).total, 0);
  assert.equal((await call('restoreDelete', { backup })).count, 2);
  assert.equal((await call('list')).total, 2);
  assert.match((await call('read', { id: first.record.id })).text, /第一条/);
  assert.match((await call('read', { id: second.record.id })).text, /第二条/);
});

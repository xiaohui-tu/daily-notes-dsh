import test from 'node:test';
import assert from 'node:assert/strict';

import { buildEntries, renderHtml } from './html.mjs';

const rec = (id, createdAt, labels, tags, text) => ({ record: { id, createdAt, labels, tags }, text });

test('maps the first label to category and merges remaining labels into tags', () => {
  const [entry] = buildEntries([rec('1', '2026-01-01T09:00:00.000Z', ['知识', '生活'], ['a', 'b'], '第一行\n第二行')]);
  assert.equal(entry.category, '知识');
  assert.deepEqual(entry.tags, ['生活', 'a', 'b']);
  assert.equal(entry.title, '第一行');
  assert.equal(entry.body, '第一行\n第二行');
});

test('deduplicates tags when a label also appears as a tag', () => {
  const [entry] = buildEntries([rec('1', null, ['知识', '学习'], ['学习', '笔记'], 'x')]);
  assert.deepEqual(entry.tags, ['学习', '笔记']);
});

test('takes the first non-empty line as the title and truncates at 12 characters', () => {
  const long = '长'.repeat(50);
  const [entry] = buildEntries([rec('1', null, ['知识'], [], `\n  ${long}\n第二行`)]);
  assert.equal(entry.title, `${long.slice(0, 12)}…`);
});

test('prefers the stored AI theme title over the derived first line', () => {
  const [entry] = buildEntries([{ record: { id: '1', createdAt: null, labels: ['知识'], tags: [], title: '周末爬山小记' }, text: '今天去了西山，天气很好。' }]);
  assert.equal(entry.title, '周末爬山小记');
});

test('falls back to a default title when the text is blank', () => {
  const [entry] = buildEntries([rec('1', null, ['知识'], [], '   \n  ')]);
  assert.equal(entry.title, '未命名');
});

test('escapes angle brackets, ampersands and quotes in title and body', () => {
  const html = renderHtml(buildEntries([rec('1', null, ['生活'], [], '<b>&</b> "quoted"')]));
  assert.ok(html.includes('&lt;b&gt;&amp;&lt;/b&gt; &quot;quoted&quot;'));
  assert.ok(!html.includes('<b>&</b>'));
});

test('orders categories with the preferred order and keeps unclassified last', () => {
  const html = renderHtml(buildEntries([
    rec('1', null, ['待办'], [], 'a'),
    rec('2', null, ['知识'], [], 'b'),
    rec('3', null, ['未分类/其他'], [], 'c'),
    rec('4', null, ['生活'], [], 'd'),
  ]));
  const pos = (name) => html.indexOf(`<h2>${name} `);
  assert.ok(pos('知识') < pos('生活'));
  assert.ok(pos('生活') < pos('待办'));
  assert.ok(pos('待办') < pos('未分类/其他'));
});

test('emits a note anchor and a matching table-of-contents link', () => {
  const html = renderHtml(buildEntries([rec('abc-1', null, ['知识'], [], '标题')]));
  assert.ok(html.includes('id="note-abc-1"'));
  assert.ok(html.includes('href="#note-abc-1"'));
});

test('is self-contained with meta tags, dark mode and a total count', () => {
  const html = renderHtml(buildEntries([rec('1', null, ['知识'], [], '正文')]));
  assert.ok(html.includes('<meta charset="utf-8">'));
  assert.ok(html.includes('<meta name="viewport"'));
  assert.ok(html.includes('prefers-color-scheme: dark'));
  assert.ok(html.includes('共 1 条'));
  assert.ok(!/\b(?:src|href)\s*=\s*["']https?:/i.test(html));
});

test('renders notes as collapsible details with a two-line preview and search data', () => {
  const html = renderHtml(buildEntries([rec('1', null, ['知识'], ['笔记'], '第一行\n第二行\n第三行')]));
  assert.ok(html.includes('<details class="note" id="note-1"'));
  assert.ok(html.includes('<summary>'));
  assert.ok(html.includes('第一行 第二行 …'));
  assert.ok(html.includes('data-time="'));
  assert.ok(html.includes('data-search="'));
});

test('emits search and sort controls plus the inline filter/sort script', () => {
  const html = renderHtml(buildEntries([rec('1', null, ['知识'], [], '正文')]));
  assert.ok(html.includes('id="search"'));
  assert.ok(html.includes('id="sort"'));
  assert.ok(html.includes('<option value="desc">时间倒序</option>'));
  assert.ok(html.includes('<option value="category">按分类</option>'));
  assert.ok(html.includes("getElementById('search')"));
  assert.ok(html.includes('applyFilter'));
  assert.ok(html.includes('applySort'));
});

test('renders categories as collapsible details with an icon and chevron', () => {
  const html = renderHtml(buildEntries([rec('1', null, ['生活'], [], '正文')]));
  assert.ok(html.includes('<details class="cat" id="cat-0"'));
  assert.ok(html.includes('class="cat-body"'));
  assert.ok(html.includes('class="chevron"'));
  assert.ok(html.includes('🌻'));
});

test('uses a warm palette, an inline landscape scene, and a collapse-all toggle', () => {
  const html = renderHtml(buildEntries([rec('1', null, ['知识'], [], '正文')]));
  assert.ok(html.includes('--accent:#c97b3d'));
  assert.ok(html.includes('class="scene"'));
  assert.ok(html.includes('<svg viewBox="0 0 1440 900"'));
  assert.ok(html.includes('id="toggle-all"'));
});

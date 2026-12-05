import { createHash, randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import path from 'node:path';

const PAGE_SIZE = 12;
const CORPUS_LIMIT = 60;
const TEXT_LIMIT = 100_000;
const TOKEN_TTL_MS = 5 * 60_000;
const MAX_TOKENS = 128;
const ID = /^\d{17}-[a-f0-9]{12}-[a-f0-9]{12}$/;
const HASH = /^[a-f0-9]{64}$/;
const TOKEN = /^[a-f0-9]{48}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAILY_BACKUP = /^daily-\d{4}-\d{2}-\d{2}\.json$/;
const DELETE_BACKUP = /^pre-delete-\d{17}-[a-f0-9]{12}\.json$/;
const TEMP_FILE = /^\.tmp-[a-f0-9]{24}$/;
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const EMPTY = { version: 1, records: [] };
const workspaces = new Map();

const messages = {
  WORKSPACE: '请指定有效的本地工作区目录。',
  PATH: '日记存储路径不安全或类型不正确。',
  TEXT: '请输入有效的日记正文，长度不得超过 100,000 个 UTF-16 代码单元。',
  LABELS: '请提供 1 至 16 个互不重复的分类，每项最多 40 个 UTF-16 代码单元。',
  TAGS: '请提供最多 12 个互不重复的非空标签，每项最多 40 个 UTF-16 代码单元。',
  CONFIDENCE: '置信度必须是 0 到 1 之间的有限数字。',
  ID: '日记编号无效。',
  HASH: '日记内容指纹无效。',
  PAGE: '页码必须是非负整数。',
  REVISION: '日记版本无效。',
  CONFLICT: '日记已更新，请重新打开后再修改。',
  NOT_FOUND: '没有找到这条日记。',
  DELETE_TARGET: '请选择一条日记，或提供有效日期与时区。',
  DELETE_TOKEN: '删除确认无效或已过期，请重新确认。',
  DELETE_CHANGED: '待删除的日记已变化，请重新确认。',
  CORRUPT: '本地日记数据不完整或格式无效，无法继续。',
  IO: '本地日记存储操作失败，请检查工作区权限与可用空间。',
};

class StoreError extends Error {
  constructor(code, cause) {
    super(messages[code], { cause });
    this.name = 'JournalStoreError';
    this.code = code;
    this.publicMessage = messages[code];
  }
}

function requireValue(condition, code) {
  if (!condition) throw new StoreError(code);
}

const sha256 = (value) => createHash('sha256').update(value, 'utf8').digest('hex');
const randomHex = (bytes) => randomBytes(bytes).toString('hex');
const timestamp = (iso) => iso.replace(/\D/g, '');
const fileJSON = (data) => `${JSON.stringify(data)}\n`;
const indexHash = (data) => sha256(fileJSON(data));

export function hashText(text) {
  requireValue(typeof text === 'string', 'TEXT');
  return sha256(text.replace(/\r\n?/g, '\n').trim());
}

function validText(text) {
  return typeof text === 'string' && text.length <= TEXT_LIMIT &&
    text.trim().length > 0 && text.isWellFormed();
}

function validLabels(labels, minimum = 1, maximum = 16) {
  if (!Array.isArray(labels) || labels.length < minimum || labels.length > maximum) return false;
  for (const label of labels) {
    if (typeof label !== 'string' || !label.trim() || label.length > 40 || !label.isWellFormed()) return false;
  }
  return new Set(labels).size === labels.length;
}

function validTags(tags) {
  return validLabels(tags, 0, 12) && tags.every((tag) => tag === tag.trim());
}

function normalizeTags(tags) {
  requireValue(Array.isArray(tags) && tags.length <= 12, 'TAGS');
  const normalized = tags.map((tag) => typeof tag === 'string' ? tag.trim() : tag);
  requireValue(validTags(normalized), 'TAGS');
  return normalized;
}

function sameLabels(left, right) {
  return left.length === right.length && left.every((label) => right.includes(label));
}

function validConfidence(value) {
  return Number.isFinite(value) && value >= 0 && value <= 1;
}

function positiveRevision(value) {
  return Number.isSafeInteger(value) && value >= 1;
}

function validISO(value) {
  if (typeof value !== 'string' || !ISO.test(value)) return false;
  const millis = Date.parse(value);
  return Number.isFinite(millis) && new Date(millis).toISOString() === value;
}

const TITLE_MAX = 24;

function validTitle(title) {
  return typeof title === 'string' && title.length > 0 && title.length <= TITLE_MAX && title === title.trim();
}

function normalizeTitle(title) {
  return typeof title === 'string' ? title.trim().slice(0, TITLE_MAX) : '';
}

function hasKeys(value, ...keys) {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function validRecord(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return false;
  const required = ['id', 'createdAt', 'source', 'labels', 'tags', 'confidence', 'confirmed', 'history', 'revision', 'hash', 'learned'];
  if (!required.every((key) => Object.hasOwn(record, key))) return false;
  const keys = Object.keys(record);
  if (keys.length !== required.length && keys.length !== required.length + 1) return false;
  if (keys.some((key) => !required.includes(key) && key !== 'title')) return false;
  if (record.title !== undefined && !validTitle(record.title)) return false;
  if (!(typeof record.id === 'string' && ID.test(record.id) && validISO(record.createdAt) &&
    typeof record.hash === 'string' && HASH.test(record.hash) &&
    record.id.startsWith(`${timestamp(record.createdAt)}-${record.hash.slice(0, 12)}-`) &&
    record.source === 'paste' && record.confirmed === true && validLabels(record.labels) && validTags(record.tags) &&
    validConfidence(record.confidence) && typeof record.learned === 'boolean' &&
    positiveRevision(record.revision) && Array.isArray(record.history) &&
    record.history.length === record.revision - 1)) return false;
  return record.history.every((event, index) => hasKeys(event, 'labels', 'tags', 'revision', 'changedAt') &&
    validLabels(event.labels) && validTags(event.tags) && event.revision === index + 1 && validISO(event.changedAt));
}

function validateIndex(index) {
  requireValue(hasKeys(index, 'version', 'records') && index.version === 1 && Array.isArray(index.records), 'CORRUPT');
  const ids = new Set();
  const hashes = new Set();
  for (const record of index.records) {
    requireValue(validRecord(record) && !ids.has(record.id) && !hashes.has(record.hash), 'CORRUPT');
    ids.add(record.id);
    hashes.add(record.hash);
  }
  return index;
}

function sorted(records) {
  return [...records].sort((left, right) => right.id.localeCompare(left.id, 'en'));
}

function previewOf(text) {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > 80 ? `${flat.slice(0, 80)}…` : flat;
}

function parseJSON(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new StoreError('CORRUPT');
  }
}

function fsKey(name) {
  return process.platform === 'win32' ? name.toLowerCase() : name;
}

async function statMaybe(name) {
  try {
    return await fs.lstat(name);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

async function checkPath(name, kind, optional = false) {
  const stat = await statMaybe(name);
  if (!stat && optional) return false;
  const isKind = kind === 'dir' ? stat?.isDirectory() : stat?.isFile() && stat.nlink === 1;
  requireValue(isKind && !stat.isSymbolicLink() && fsKey(await fs.realpath(name)) === fsKey(name), 'PATH');
  return true;
}

async function ensureDir(name) {
  try {
    await fs.mkdir(name, { mode: 0o700 });
    await syncDir(path.dirname(name));
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  await checkPath(name, 'dir');
}

async function readFile(name, optional = false) {
  if (!await checkPath(name, 'file', optional)) return null;
  const bytes = await fs.readFile(name);
  try {
    return UTF8.decode(bytes);
  } catch {
    throw new StoreError('CORRUPT');
  }
}

async function syncDir(name) {
  // Node cannot portably open a directory for fsync on Windows. All regular
  // files are flushed before rename. Replay is tested for process crashes.
  if (process.platform === 'win32') return;
  const handle = await fs.open(name, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function unlink(name) {
  if (!await checkPath(name, 'file', true)) return;
  await fs.unlink(name);
  await syncDir(path.dirname(name));
}

export async function atomicWrite(name, content) {
  const directory = path.dirname(name);
  await checkPath(directory, 'dir');
  await checkPath(name, 'file', true);
  const temporary = path.join(directory, `.tmp-${randomHex(12)}`);
  const handle = await fs.open(temporary, 'wx', 0o600);
  try {
    try {
      await handle.writeFile(content, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(temporary, name);
    await syncDir(directory);
  } finally {
    await unlink(temporary);
  }
}

function requireId(id) {
  requireValue(typeof id === 'string' && ID.test(id), 'ID');
}

function findId(index, id) {
  return index.records.find((record) => record.id === id);
}

function localDayFormatter(date, timeZone) {
  requireValue(typeof date === 'string' && DAY.test(date) && !date.startsWith('0000') &&
    validISO(`${date}T00:00:00.000Z`) && typeof timeZone === 'string' &&
    /^[A-Za-z][A-Za-z0-9_+/-]{0,127}$/.test(timeZone), 'DELETE_TARGET');
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone, calendar: 'iso8601', numberingSystem: 'latn',
      year: 'numeric', month: '2-digit', day: '2-digit',
    });
  } catch {
    throw new StoreError('DELETE_TARGET');
  }
}

function selectRecords(index, target) {
  if (target.id) {
    const record = findId(index, target.id);
    return record ? [record] : [];
  }
  return sorted(index.records.filter((record) => {
    const parts = Object.fromEntries(target.formatter.formatToParts(Date.parse(record.createdAt))
      .map(({ type, value }) => [type, value]));
    return `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}` === target.date;
  }));
}

const selectionHash = (records) => sha256(fileJSON(records.map(({ id, revision, hash }) => [id, revision, hash])));

// Share the serial queue and confirmations between instances of this module.
// Use a single Host process per workspace. There is no interprocess lock, and
// the workspace must not be edited concurrently outside the store. Path checks
// reject existing links, including Windows junctions, but cannot prevent an
// external writer racing a check and an open in Node's path-based fs API.
export class JournalStore {
  #root;
  #clock;
  #tokenClock;
  #tokenTtlMs;

  constructor(root, options = {}) {
    requireValue(typeof root === 'string' && path.isAbsolute(root), 'WORKSPACE');
    requireValue(options && typeof options === 'object' && !Array.isArray(options), 'WORKSPACE');
    const { now = Date.now, tokenNow = () => performance.now(), tokenTtlMs = TOKEN_TTL_MS } = options;
    requireValue(typeof now === 'function' && typeof tokenNow === 'function' &&
      positiveRevision(tokenTtlMs), 'WORKSPACE');
    this.#root = path.resolve(root);
    this.#clock = now;
    this.#tokenClock = tokenNow;
    this.#tokenTtlMs = tokenTtlMs;
  }

  async #run(action) {
    try {
      await checkPath(this.#root, 'dir');
      const key = fsKey(this.#root);
      let state = workspaces.get(key);
      if (!state) {
        state = { tail: Promise.resolve(), tokens: new Map(), pending: 0 };
        workspaces.set(key, state);
      }
      state.pending++;
      const task = state.tail.then(async () => {
        for (const [token, confirmation] of state.tokens) {
          if (confirmation.expired()) state.tokens.delete(token);
        }
        const root = path.join(this.#root, '.daily-notes');
        const paths = {
          root, entries: path.join(root, 'entries'), backups: path.join(root, 'backups'),
          index: path.join(root, 'index.json'), journal: path.join(root, 'journal.json'),
          pending: path.join(root, 'pending.md'),
        };
        await ensureDir(root);
        await ensureDir(paths.entries);
        await ensureDir(paths.backups);
        for (const directory of [root, paths.backups]) {
          for (const name of await fs.readdir(directory)) {
            if (TEMP_FILE.test(name)) await unlink(path.join(directory, name));
          }
        }
        const index = await this.#load(paths);
        return action(paths, index, state);
      });
      state.tail = task.catch(() => {});
      try {
        return await task;
      } finally {
        if (--state.pending === 0 && !state.tokens.size) workspaces.delete(key);
      }
    } catch (error) {
      if (error instanceof StoreError) throw error;
      throw new StoreError('IO', error);
    }
  }

  #now() {
    const value = this.#clock();
    const instant = new Date(value);
    requireValue(Number.isFinite(instant.getTime()), 'IO');
    const iso = instant.toISOString();
    requireValue(validISO(iso) && !iso.startsWith('0000'), 'IO');
    return iso;
  }

  #entry(paths, id) {
    return path.join(paths.entries, `${id}.md`);
  }

  async #body(file, record) {
    const text = await readFile(file, true);
    requireValue(validText(text) && hashText(text) === record.hash, 'CORRUPT');
    return text;
  }

  async #load(paths) {
    const journalText = await readFile(paths.journal, true);
    const indexText = await readFile(paths.index, true);
    const current = indexText === null ? EMPTY : validateIndex(parseJSON(indexText));
    if (journalText !== null) return this.#replay(paths, current, parseJSON(journalText));
    if (indexText === null) requireValue((await fs.readdir(paths.entries)).length === 0, 'CORRUPT');
    await unlink(paths.pending);
    return current;
  }

  async #replay(paths, current, journal) {
    requireValue(hasKeys(journal, 'version', 'before', 'after', 'add', 'remove') &&
      journal.version === 1 && typeof journal.before === 'string' && HASH.test(journal.before) &&
      (journal.add === null || (typeof journal.add === 'string' && ID.test(journal.add))) &&
      Array.isArray(journal.remove) && journal.remove.every((id) => typeof id === 'string' && ID.test(id)) &&
      new Set(journal.remove).size === journal.remove.length && !(journal.add && journal.remove.length), 'CORRUPT');
    const after = validateIndex(journal.after);
    const beforeHash = indexHash(current);
    const afterHash = indexHash(after);
    requireValue(beforeHash === journal.before || beforeHash === afterHash, 'CORRUPT');
    const added = journal.add === null ? null : findId(after, journal.add);
    const afterIds = new Set(after.records.map(({ id }) => id));
    requireValue((!journal.add || added) && journal.remove.every((id) => !afterIds.has(id)), 'CORRUPT');
    if (beforeHash !== afterHash) {
      const currentIds = new Set(current.records.map(({ id }) => id));
      const removed = new Set(journal.remove);
      requireValue((!added || !currentIds.has(added.id)) && [...removed].every((id) => currentIds.has(id)) &&
        current.records.every(({ id }) => afterIds.has(id) || removed.has(id)) &&
        after.records.every(({ id }) => currentIds.has(id) || id === journal.add), 'CORRUPT');
    }

    if (added) {
      const entry = this.#entry(paths, added.id);
      if (await checkPath(entry, 'file', true)) {
        await this.#body(entry, added);
      } else {
        await this.#body(paths.pending, added);
        await fs.rename(paths.pending, entry);
        await syncDir(paths.entries);
        await syncDir(paths.root);
      }
    }
    for (const id of journal.remove) await checkPath(this.#entry(paths, id), 'file', true);
    if (beforeHash !== afterHash) await atomicWrite(paths.index, fileJSON(after));
    for (const id of journal.remove) await unlink(this.#entry(paths, id));
    await unlink(paths.pending);
    await unlink(paths.journal);
    return after;
  }

  async #change(paths, before, after, { add = null, remove = [], text } = {}) {
    // A durable intent precedes updates to live files. Recovery rolls forward
    // and can repeat each step after interruption, including entry removal.
    if (add) await atomicWrite(paths.pending, text);
    const journal = { version: 1, before: indexHash(before), after, add, remove };
    await atomicWrite(paths.journal, fileJSON(journal));
    return this.#replay(paths, before, journal);
  }

  async #snapshot(paths, records, name, at, pattern, retain) {
    const file = path.join(paths.backups, name);
    if (!await checkPath(file, 'file', true)) {
      const entries = [];
      for (const record of records) {
        entries.push({ record, text: await this.#body(this.#entry(paths, record.id), record) });
      }
      await atomicWrite(file, fileJSON({ version: 1, createdAt: at, entries }));
    }
    const names = (await fs.readdir(paths.backups)).filter((candidate) => pattern.test(candidate)).sort().reverse();
    // Keep the just-created backup even if the system clock moved backwards.
    for (const old of names.filter((candidate) => candidate !== name).slice(retain - 1)) {
      await unlink(path.join(paths.backups, old));
    }
  }

  async #daily(paths, index, at) {
    if (!index.records.length) return;
    await this.#snapshot(paths, index.records, `daily-${at.slice(0, 10)}.json`, at, DAILY_BACKUP, 7);
  }

  async list(options = {}) {
    requireValue(options && typeof options === 'object' && !Array.isArray(options), 'PAGE');
    const { page = 0 } = options;
    requireValue(Number.isSafeInteger(page) && page >= 0, 'PAGE');
    return this.#run(async (paths, index) => {
      const total = index.records.length;
      const pages = Math.ceil(total / PAGE_SIZE);
      const actualPage = Math.min(page, Math.max(0, pages - 1));
      const records = sorted(index.records).slice(actualPage * PAGE_SIZE, (actualPage + 1) * PAGE_SIZE);
      const items = [];
      for (const record of records) {
        items.push({ ...record, preview: previewOf(await this.#body(this.#entry(paths, record.id), record)) });
      }
      return { items, page: actualPage, pages, total };
    });
  }

  async read(id) {
    requireId(id);
    return this.#run(async (paths, index) => {
      const record = findId(index, id);
      requireValue(record, 'NOT_FOUND');
      return { ...record, text: await this.#body(this.#entry(paths, id), record) };
    });
  }

  async exportAll() {
    return this.#run(async (paths, index) => {
      const items = [];
      for (const record of sorted(index.records)) {
        items.push({ record, text: await this.#body(this.#entry(paths, record.id), record) });
      }
      return items;
    });
  }

  async corpus() {
    return this.#run(async (paths, index) => {
      const examples = [];
      for (const record of sorted(index.records).filter(({ learned }) => learned).slice(0, CORPUS_LIMIT)) {
        const text = await this.#body(this.#entry(paths, record.id), record);
        examples.push({ text, labels: record.labels });
      }
      return examples;
    });
  }

  async find(hash) {
    requireValue(typeof hash === 'string' && HASH.test(hash), 'HASH');
    return this.#run((_, index) => index.records.find((record) => record.hash === hash) ?? null);
  }

  async save(input) {
    requireValue(input && typeof input === 'object' && !Array.isArray(input), 'TEXT');
    const { text, labels, confidence, suggestedLabels = [], tags = [], title } = input;
    requireValue(validText(text), 'TEXT');
    requireValue(validLabels(labels) && validLabels(suggestedLabels, 0), 'LABELS');
    requireValue(validConfidence(confidence), 'CONFIDENCE');
    const storedLabels = [...labels];
    const storedTags = normalizeTags(tags);
    const storedTitle = normalizeTitle(title);
    const learned = suggestedLabels.length > 0 && !sameLabels(storedLabels, suggestedLabels);
    const hash = hashText(text);
    return this.#run(async (paths, index) => {
      const duplicate = index.records.find((record) => record.hash === hash);
      if (duplicate) return { record: duplicate, duplicate: true };
      const at = this.#now();
      const record = {
        id: `${timestamp(at)}-${hash.slice(0, 12)}-${randomHex(6)}`,
        createdAt: at, source: 'paste', labels: storedLabels, tags: storedTags, confidence: confidence || 0,
        confirmed: true, history: [], revision: 1, hash, learned, ...(storedTitle ? { title: storedTitle } : {}),
      };
      await this.#daily(paths, index, at);
      const after = { version: 1, records: [...index.records, record] };
      await this.#change(paths, index, after, { add: record.id, text });
      return { record, duplicate: false };
    });
  }

  async revise(input) {
    requireValue(input && typeof input === 'object' && !Array.isArray(input), 'REVISION');
    const { id, labels, tags, expectedRevision } = input;
    requireId(id);
    requireValue(labels !== undefined || tags !== undefined, 'REVISION');
    requireValue(labels === undefined || validLabels(labels), 'LABELS');
    requireValue(positiveRevision(expectedRevision), 'REVISION');
    const storedLabels = labels === undefined ? undefined : [...labels];
    const storedTags = tags === undefined ? undefined : normalizeTags(tags);
    return this.#run(async (paths, index) => {
      const previous = findId(index, id);
      requireValue(previous, 'NOT_FOUND');
      requireValue(previous.revision === expectedRevision, 'CONFLICT');
      const labelsChanged = storedLabels !== undefined && !sameLabels(previous.labels, storedLabels);
      const tagsChanged = storedTags !== undefined && !sameLabels(previous.tags, storedTags);
      if (!labelsChanged && !tagsChanged) return previous;
      requireValue(positiveRevision(previous.revision + 1), 'REVISION');
      const at = this.#now();
      const record = {
        ...previous,
        labels: labelsChanged ? storedLabels : previous.labels,
        tags: tagsChanged ? storedTags : previous.tags,
        learned: previous.learned || labelsChanged,
        revision: previous.revision + 1,
        history: [...previous.history, {
          labels: previous.labels, tags: previous.tags, revision: previous.revision, changedAt: at,
        }],
      };
      await this.#daily(paths, index, at);
      const after = { version: 1, records: index.records.map((item) => item.id === id ? record : item) };
      await this.#change(paths, index, after);
      return record;
    });
  }

  async prepareDelete(input) {
    let target;
    if (hasKeys(input, 'id')) {
      requireId(input.id);
      target = { id: input.id };
    } else {
      requireValue(hasKeys(input, 'date', 'timeZone'), 'DELETE_TARGET');
      target = { date: input.date, formatter: localDayFormatter(input.date, input.timeZone) };
    }
    return this.#run((_, index, state) => {
      const records = selectRecords(index, target);
      if (target.id) requireValue(records.length === 1, 'NOT_FOUND');
      if (!records.length) return { token: null, count: 0 };
      const token = randomHex(24);
      const expiresAt = this.#tokenClock() + this.#tokenTtlMs;
      if (state.tokens.size >= MAX_TOKENS) state.tokens.delete(state.tokens.keys().next().value);
      state.tokens.set(token, {
        target, snapshot: selectionHash(records), expired: () => this.#tokenClock() >= expiresAt,
      });
      return { token, count: records.length };
    });
  }

  async commitDelete(token) {
    requireValue(typeof token === 'string' && TOKEN.test(token), 'DELETE_TOKEN');
    return this.#run(async (paths, index, state) => {
      const confirmation = state.tokens.get(token);
      state.tokens.delete(token);
      requireValue(confirmation && !confirmation.expired(), 'DELETE_TOKEN');
      const records = selectRecords(index, confirmation.target);
      requireValue(selectionHash(records) === confirmation.snapshot, 'DELETE_CHANGED');
      const at = this.#now();
      await this.#daily(paths, index, at);
      const backup = `pre-delete-${timestamp(at)}-${randomHex(6)}.json`;
      await this.#snapshot(paths, records, backup, at, DELETE_BACKUP, 10);
      const remove = records.map(({ id }) => id);
      const removeSet = new Set(remove);
      const after = { version: 1, records: index.records.filter(({ id }) => !removeSet.has(id)) };
      await this.#change(paths, index, after, { remove });
      return { count: remove.length, backup };
    });
  }

  async restoreDelete(name) {
    requireValue(typeof name === 'string' && DELETE_BACKUP.test(name), 'DELETE_TOKEN');
    return this.#run(async (paths, index) => {
      const raw = await readFile(path.join(paths.backups, name), true);
      requireValue(raw !== null, 'NOT_FOUND');
      const backup = parseJSON(raw);
      requireValue(hasKeys(backup, 'version', 'createdAt', 'entries') && backup.version === 1 &&
        Array.isArray(backup.entries), 'CORRUPT');
      const ids = new Set(index.records.map(({ id }) => id));
      const hashes = new Set(index.records.map(({ hash }) => hash));
      let before = index;
      let restored = 0;
      for (const entry of backup.entries) {
        requireValue(hasKeys(entry, 'record', 'text') && validRecord(entry.record), 'CORRUPT');
        requireValue(validText(entry.text) && hashText(entry.text) === entry.record.hash, 'CORRUPT');
        if (ids.has(entry.record.id) || hashes.has(entry.record.hash)) continue;
        const after = { version: 1, records: [...before.records, entry.record] };
        await this.#change(paths, before, after, { add: entry.record.id, text: entry.text });
        before = after;
        ids.add(entry.record.id);
        hashes.add(entry.record.hash);
        restored += 1;
      }
      return { count: restored };
    });
  }
}

import { readFileSync } from 'node:fs';
import { makeJournal } from './journal.mjs';
import { listModels, polishText } from './polish.mjs';

const ROUTE = '/api/daily-notes-dsh';
const RESPONSE_HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const charLimit = 630_000; // JSON escaping can take six characters per original character.
export const inject = ['connection', 'workspaceRegistry', 'credentials'];

export function apply(ctx) {
  const connection = ctx.connection;
  const registry = ctx.workspaceRegistry;
  const llm = ctx.get('llm'); // Optional: absent if the runtime has no model service.
  const agentDefaultModel = ctx.get('agentDefaultModel');
  const log = ctx.logger('daily-notes-dsh');
  const shutdown = new AbortController();
  let execute;
  ctx.effect(() => {
    try {
      const settings = JSON.parse(readFileSync(new URL('./settings.json', import.meta.url), 'utf8'));
      execute = makeJournal({ registry, settings, log: (metrics) => log.info(JSON.stringify(metrics)), async getKey(name) {
        const secret = await ctx.credentials.resolve(name);
        // Do not trust credentials supplied by the workspace or home .env files.
        return secret?.source === 'file' || secret?.source === 'env' ? secret.value : undefined;
      } });
    } catch {
      log.warn('Journal settings could not be loaded; check the documented settings schema.');
    }
    const dispose = connection.fetch.register({
      path: ROUTE, methods: ['POST'], requestBody: 'buffered',
      async fetch(request) {
        const reject = (error, status = 400) => Response.json({ ok: false, error }, { status, headers: RESPONSE_HEADERS });
        if (!execute) return reject('日常记录配置无效，请检查插件的 settings.json。', 503);
        if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) return reject('请求格式不正确。', 415);
        let body;
        try {
          const raw = await request.text();
          if (raw.length > charLimit) return reject('请求太大，草稿没有保存。', 413);
          body = JSON.parse(raw);
          if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.op !== 'string') return reject('请求格式不正确。');
        } catch { return reject('请求格式不正确。'); }
        try {
          const signal = AbortSignal.any([request.signal, shutdown.signal]);
          let value;
          if (body.op === 'models') {
            if (!llm || !agentDefaultModel) return reject('当前没有可用的模型服务。', 503);
            value = await listModels(llm, agentDefaultModel);
          } else if (body.op === 'polish') {
            if (!llm || !agentDefaultModel) return reject('当前没有可用的模型服务。', 503);
            value = await polishText(llm, agentDefaultModel, body, signal);
          } else {
            value = await execute(body.op, body, signal);
          }
          return Response.json({ ok: true, value }, { headers: RESPONSE_HEADERS });
        } catch (error) {
          const message = error?.publicMessage;
          if (typeof message === 'string') return reject(message);
          // Avoid error stacks and arbitrary exception strings: both may contain private data.
          log.warn('Journal operation failed.');
          return reject('日常记录暂时不可用。草稿不会因这次错误清空，请稍后重试。', 500);
        }
      },
    });
    return async () => {
      shutdown.abort();
      await dispose();
    };
  });
}

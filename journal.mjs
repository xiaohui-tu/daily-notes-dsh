import { createHash, randomUUID } from 'node:crypto';

import { checkText, companion, emotionalSignal, learnedProposal, localProposal, normalizeCategories, LOW_CONFIDENCE, OTHER, publicError, TONES, validateLabels } from './classification.mjs';
import { normalizeRoute, requestModel, routeView } from './models.mjs';
import { hashText, JournalStore } from './store.mjs';
import { writeLibrary, splitLibrary } from './library.mjs';

const PREVIEW_LIFETIME = 20 * 60_000;
const exactHash = (text) => createHash('sha256').update(text).digest('hex');

export function makeJournal({ registry, settings, log, request = requestModel, getKey }) {
  const categories = normalizeCategories(settings.categories ?? undefined);
  const tone = settings.tone ?? 'gentle';
  if (!TONES.includes(tone)) throw publicError('陪伴语气配置无效。');
  const routes = {};
  const invalidRoutes = new Set();
  for (const kind of ['classify', 'reply']) {
    try { routes[kind] = normalizeRoute(settings.models?.[kind]); }
    catch { invalidRoutes.add(kind); }
  }
  const tickets = new Map();

  // Best-effort refresh of the derived records.html/records.json library after a
  // mutation. Returns a user-facing warning string when the refresh fails, or null.
  const syncLibrary = async (store, workspacePath) => {
    try {
      const result = await writeLibrary(store, workspacePath);
      return { warning: result.shouldSplit ? '记录较多，建议点「分卷」把记录库拆成按年份的文件，打开更快。' : null, shouldSplit: result.shouldSplit, path: result.path, total: result.total };
    } catch (error) {
      log?.warn?.('HTML library sync failed', { workspace: workspacePath, error: String(error?.message ?? error) });
      return { warning: error?.publicMessage ?? '笔记已保存，但 HTML 记录库更新失败。请稍后点「导出 HTML」重试。', shouldSplit: false, path: null, total: null };
    }
  };

  const allowed = async (kind) => {
    const route = routes[kind];
    if (!route) return null;
    try {
      const key = await getKey(route.keyEnv);
      return key ? { route, key } : null;
    } catch { return null; }
  };

  function issueTicket(workspaceId, text, proposal) {
    const now = Date.now();
    for (const [id, ticket] of tickets) if (ticket.expires <= now) tickets.delete(id);
    if (tickets.size >= 200) tickets.delete(tickets.keys().next().value);
    const id = randomUUID();
    // Use the exact text spelling for this authorization, not the normalized dedup hash.
    tickets.set(id, { workspaceId, exact: exactHash(text), proposal, expires: now + PREVIEW_LIFETIME });
    return id;
  }

  return async function execute(op, body, signal) {
    if (op === 'init') {
      const [classify, reply] = await Promise.all([allowed('classify'), allowed('reply')]);
      return {
        workspaces: registry.list().map(({ id, title }) => ({ id, title })), categories: [...categories.map(({ label }) => label), OTHER], other: OTHER, tone,
        models: { classify: routeView(classify?.route), reply: routeView(reply?.route) },
        modelConfigWarning: invalidRoutes.size ? '部分远程模型配置不正确，已停用；本地整理和保存仍可使用。' : null,
      };
    }
    if (typeof body.workspaceId !== 'string' || body.workspaceId.length > 200) throw publicError('请先选择一个工作区。');
    const { workspaceId } = body;
    const workspace = registry.get(workspaceId);
    if (!workspace) throw publicError('此工作区已不可用，请重新选择。');
    const store = new JournalStore(workspace.path);
    switch (op) {
      case 'list': return store.list({ page: body.page });
      case 'read': return store.read(body.id);
      case 'exportHtml': return writeLibrary(store, workspace.path);
      case 'splitLibrary': return splitLibrary(store, workspace.path);
      case 'revise': {
        const current = await store.read(body.id);
        const known = [...new Set([...current.labels, ...(current.history ?? []).flatMap(({ labels = [] }) => labels)])];
        const labels = body.labels === undefined ? undefined : validateLabels(body.labels, categories, known);
        const result = await store.revise({ id: body.id, labels, tags: body.tags, expectedRevision: body.expectedRevision });
        await syncLibrary(store, workspace.path);
        return result;
      }
      case 'prepareDelete': {
        const scope = body.id !== undefined ? { id: body.id } : { date: body.date, timeZone: body.timeZone };
        return { ...(await store.prepareDelete(scope)), scope };
      }
      case 'commitDelete': {
        const result = await store.commitDelete(body.token);
        await syncLibrary(store, workspace.path);
        return result;
      }
      case 'restoreDelete': {
        const result = await store.restoreDelete(body.backup);
        await syncLibrary(store, workspace.path);
        return result;
      }
      case 'save': {
        const text = checkText(body.text);
        const labels = validateLabels(body.labels, categories);
        const ticket = body.ticket == null ? null : tickets.get(body.ticket);
        if (body.ticket != null && (!ticket || ticket.workspaceId !== workspaceId || ticket.exact !== exactHash(text) || ticket.expires <= Date.now())) throw publicError('建议已失效或原文已修改。请重新整理，或选择手动保存。');
        const result = await store.save({ text, labels, tags: body.tags, title: body.title, confidence: ticket?.proposal.confidence ?? 0, suggestedLabels: ticket?.proposal.labels ?? [] });
        if (ticket) tickets.delete(body.ticket);
        const library = await syncLibrary(store, workspace.path);
        return { ...result, libraryWarning: library.warning, libraryShouldSplit: library.shouldSplit };
      }
      case 'suggest': {
        const text = checkText(body.text);
        const hash = hashText(text);
        const activeTone = TONES.includes(body.tone) ? body.tone : tone;
        const duplicate = await store.find(hash);
        if (duplicate) return { duplicate, labels: duplicate.labels, confidence: duplicate.confidence, reply: null, truncated: false, warning: null, ticket: null };
        const corrected = learnedProposal(text, categories, await store.corpus());
        const signalKind = emotionalSignal(text);
        const warnings = [];
        let truncated = false;
        const invoke = async (kind, consent) => {
          if (consent == null) return null;
          const configured = await allowed(kind);
          if (!configured || consent !== configured.route.consentId) {
            warnings.push('模型、目的地址或凭据已不可用，未发送原文。请刷新面板后重新确认。');
            return null;
          }
          const result = await request({ kind, route: configured.route, text, hash, categories, tone: activeTone, signal, log, getKey: () => configured.key });
          truncated ||= result.truncated;
          if (result.failed) {
            warnings.push(kind === 'classify' ? '模型分类未完成（网络、超时或格式错误），已降级为未分类；草稿仍在。' : '模型回应未完成，本次改用本地回应；草稿仍在。');
          }
          return result;
        };
        // A crisis hint takes precedence over remote calls, even when opted in.
        if (signalKind === 'crisis' && (body.classifyConsent || body.replyConsent)) warnings.push('此草稿未发送给外部模型，本次使用本地建议和回应。');
        const [external, reply] = signalKind === 'crisis' ? [null, null] : await Promise.all([
          corrected ? null : invoke('classify', body.classifyConsent), invoke('reply', body.replyConsent),
        ]);
        const proposal = corrected ?? external?.value ?? (external?.failed ? { labels: [OTHER], confidence: 0, method: 'fallback' } : localProposal(text, categories));
        return { ...proposal, pending: proposal.confidence < LOW_CONFIDENCE, duplicate: null, truncated, warning: warnings.join(' ') || null,
          reply: reply?.value ?? companion(text, activeTone), ticket: issueTicket(workspaceId, text, proposal) };
      }
      default: throw publicError('不支持此操作。');
    }
  };
}

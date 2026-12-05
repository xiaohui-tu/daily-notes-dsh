window.__ModuleLoader__.load({
  id: '@local/daily-notes-dsh',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect } = React;
    const slot = 'conversation.hero.frame';
    const drafts = new Map();
    const running = new Set();
    const unclassified = '未分类/其他';
    const tones = ['gentle', 'concise', 'lively'];
    const emptyDraft = { text: '', labels: [unclassified], tags: '', tone: '', proposal: null };
    const dictionaries = {
      zh: {
        title: '随手记', toggle: '展开或收起随手记', load: '加载中…', retry: '重试', workspace: '工作区',
        choose: '请选择工作区', noWorkspace: '暂无可用工作区。', note: '笔记', placeholder: '输入要记录的内容',
        labels: '分类', tags: '标签（可选）', tagHint: '最多 12 个，以逗号分隔，每个最多 40 字符',
        badTags: '标签最多 12 个，每个最多 40 字符。', pending: '建议尚未完成；你仍然可以手动保存。',
        suggest: '生成建议', save: '保存笔记', manual: '默认仅在本机处理；保存不会调用外部模型。',
        consentClassify: '仅本次授权发送草稿以生成分类', consentReply: '仅本次授权发送草稿以生成回应',
        recipient: '接收方', limit: '最多字符', tone: '回应语气', gentle: '温和', concise: '简洁', lively: '轻快',
        saveManual: '不附带建议保存', duplicateView: '查看已有记录',
        recommendation: '分类建议', confidence: '置信度', method: '方式', reply: '回应建议',
        truncated: '本次请求只发送了部分草稿；保存仍使用当前完整文本。', duplicate: '发现重复笔记。',
        saved: '笔记已保存。', history: '保存记录', empty: '该工作区暂无记录。', detail: '查看',
        prev: '上一页', next: '下一页', total: '共', page: '页', close: '关闭详情',
        revise: '更新分类', revised: '分类已更新。', undo: '撤销上次修改', undone: '已撤销上次修改。', undoTo: '将恢复为',
        delete: '删除', deleteDay: '按日期删除',
        date: '日期', timeZone: '时区', prepare: '预览删除范围', confirm: '确认删除', cancel: '取消',
        deleteCount: '将删除的笔记数', removedCount: '已删除的笔记数', undoDelete: '撤销删除', deleteUndone: '已撤销删除。', requestError: '请求失败，请重试。',
        backupNotice: '删除会移出当前记录，但本地备份可能仍保留内容。', detailsTitle: '笔记详情',
        revisionHistory: '修订历史', revisionLabel: '版本',
        polish: 'AI 优化', polishModel: '优化模型', adopt: '采纳优化结果', modelChoose: '请选择模型',
        modelNote: '优化会把内容发送给你在 DSH 里已添加的模型。', polished: '优化结果', adopted: '已用优化结果替换草稿。',
        exportHtml: '导出 HTML', exported: '已导出 HTML：',
        split: '分卷', splitted: '已分卷：', splitHint: '记录较多，建议按年份分卷，打开更快。',
      },
      en: {
        title: 'Daily Notes', toggle: 'Expand or collapse Daily Notes', load: 'Loading…', retry: 'Retry', workspace: 'Workspace',
        choose: 'Choose a workspace', noWorkspace: 'No workspaces available.', note: 'Note', placeholder: 'Write a note',
        labels: 'Categories', tags: 'Tags (optional)', tagHint: 'Up to 12, comma-separated, 40 characters each',
        badTags: 'Use at most 12 tags, with no more than 40 characters each.', pending: 'Suggestions are not ready. You can still save manually.',
        suggest: 'Generate suggestions', save: 'Save note', manual: 'Local processing is the default. Saving does not call an external model.',
        consentClassify: 'Send this draft to generate categories for this request only', consentReply: 'Send this draft to generate a reply for this request only',
        recipient: 'Destination', limit: 'Character limit', tone: 'Reply tone', gentle: 'Gentle', concise: 'Concise', lively: 'Lively',
        saveManual: 'Save without suggestion', duplicateView: 'View existing note',
        recommendation: 'Category suggestion', confidence: 'Confidence', method: 'Method', reply: 'Suggested reply',
        truncated: 'Only part of the draft was sent. Saving still uses the full current text.', duplicate: 'Duplicate note found.',
        saved: 'Note saved.', history: 'Saved notes', empty: 'No notes in this workspace.', detail: 'View',
        prev: 'Previous', next: 'Next', total: 'Total', page: 'Page', close: 'Close details',
        revise: 'Update categories', revised: 'Categories updated.', undo: 'Undo last change', undone: 'Last change undone.', undoTo: 'Reverts to',
        delete: 'Delete', deleteDay: 'Delete by date',
        date: 'Date', timeZone: 'Time zone', prepare: 'Preview deletion', confirm: 'Confirm deletion', cancel: 'Cancel',
        deleteCount: 'Notes to delete', removedCount: 'Notes deleted', undoDelete: 'Undo delete', deleteUndone: 'Deletion undone.', requestError: 'Request failed. Try again.',
        backupNotice: 'Deletion removes active records. Local backups may still retain their contents.', detailsTitle: 'Note details',
        revisionHistory: 'Revision history', revisionLabel: 'Version',
        polish: 'Polish with AI', polishModel: 'Model', adopt: 'Adopt result', modelChoose: 'Choose a model',
        modelNote: 'Polishing sends the content to a model you added in DSH.', polished: 'Polished result', adopted: 'Draft replaced with the polished text.',
        exportHtml: 'Export HTML', exported: 'Exported HTML: ',
        split: 'Split by year', splitted: 'Split into: ', splitHint: 'Many notes. Consider splitting by year for faster opening.',
      },
    };

    function makeT() {
      const nav = typeof navigator !== 'undefined' ? navigator : null;
      const lang = String(nav && (nav.language || nav.userLanguage) || 'zh').toLowerCase();
      const dict = lang.slice(0, 2) === 'en' ? dictionaries.en : dictionaries.zh;
      return key => (dict && dict[key] != null) ? dict[key] : (dictionaries.zh[key] != null ? dictionaries.zh[key] : key);
    }

    const css = `
      .daily-notes-dsh__frame {
        display:contents;
      }
      .daily-notes-dsh {
        display:block; box-sizing:border-box; flex:0 0 auto; min-width:0;
        padding:4px 12px; border-bottom:1px solid var(--dsw-alias-border-l1);
        background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); font-size:13px;
      }
      .daily-notes-dsh__bar, .daily-notes-dsh__row, .daily-notes-dsh__detail-actions {
        display:flex; gap:8px; align-items:center; flex-wrap:wrap;
      }
      .daily-notes-dsh__bar, .daily-notes-dsh__inner {
        width:100%; max-width:920px; margin-inline:auto;
      }
      .daily-notes-dsh__bar { min-height:30px; }
      .daily-notes-dsh__body { max-height:36vh; max-height:36dvh; overflow:auto; overscroll-behavior:contain; }
      .daily-notes-dsh__inner { padding-block:4px 8px; }
      .daily-notes-dsh__body[hidden] { display:none; }
      .daily-notes-dsh button, .daily-notes-dsh select, .daily-notes-dsh textarea, .daily-notes-dsh input {
        font:inherit; color:inherit; max-width:100%; box-sizing:border-box;
      }
      .daily-notes-dsh button, .daily-notes-dsh select, .daily-notes-dsh textarea, .daily-notes-dsh input[type="date"], .daily-notes-dsh input[type="text"] {
        background:var(--dsw-alias-bg-base); border:1px solid var(--dsw-alias-border-l1);
        border-radius:6px; padding:4px 8px;
      }
      .daily-notes-dsh button { cursor:pointer; }
      .daily-notes-dsh button:disabled { cursor:default; opacity:.55; }
      .daily-notes-dsh :focus-visible { outline:2px solid currentColor; outline-offset:1px; }
      .daily-notes-dsh button.daily-notes-dsh__toggle { font-weight:600; }
      .daily-notes-dsh__toggle svg { margin-inline-end:6px; vertical-align:-2px; }
      .daily-notes-dsh textarea { display:block; width:100%; resize:vertical; min-height:60px; }
      .daily-notes-dsh fieldset { min-width:0; padding:4px 6px; margin:4px 0; border:1px solid var(--dsw-alias-border-l1); }
      .daily-notes-dsh label { overflow-wrap:anywhere; }
      .daily-notes-dsh__choice { display:inline-flex; align-items:center; gap:4px; }
      .daily-notes-dsh__text { white-space:pre-wrap; overflow-wrap:anywhere; max-height:10em; overflow:auto; }
      .daily-notes-dsh__muted { color:var(--dsw-alias-label-secondary); }
      .daily-notes-dsh__error { color:var(--dsw-alias-state-error-primary); }
      .daily-notes-dsh p, .daily-notes-dsh h3 { margin:5px 0; }
      .daily-notes-dsh__history { border-top:1px solid var(--dsw-alias-border-l1); margin-top:8px; padding-top:5px; }
      .daily-notes-dsh__results { margin:4px 0; padding-inline-start:1.5em; }
      .daily-notes-dsh__results li { margin:3px 0; overflow-wrap:anywhere; }
    `;

    async function api(op, payload = {}, signal) {
      const response = await fetch('/api/daily-notes-dsh', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op, ...payload }),
      });
      let data;
      try { data = await response.json(); } catch { throw new Error(`HTTP ${response.status}`); }
      if (!response.ok || data?.ok !== true) {
        const message = typeof data?.error === 'string' ? data.error : data?.error?.message;
        throw new Error(typeof message === 'string' && message ? message : `HTTP ${response.status}`);
      }
      return data.value;
    }

    function errorText(error, t) {
      return error instanceof Error && error.message ? error.message : t('requestError');
    }

    function button(text, action, disabled = false, extra = {}) {
      return h('button', { type: 'button', onClick: action, disabled, ...extra }, text);
    }

    function choices(t, categories, selected, change, disabled) {
      return h('fieldset', { disabled }, h('legend', null, t('labels')),
        h('div', { className: 'daily-notes-dsh__row' }, categories.map(label =>
          h('label', { key: label, className: 'daily-notes-dsh__choice' },
            h('input', {
              type: 'checkbox', checked: selected.includes(label),
              onChange: event => {
                const next = event.target.checked
                  ? label === unclassified ? [label] : [...selected.filter(value => value !== unclassified), label]
                  : selected.filter(value => value !== label);
                change(next.length ? next : [unclassified]);
              },
            }), label))));
    }

    function splitTags(value) {
      return [...new Set(value.split(/[,，]/).map(tag => tag.trim()).filter(Boolean))];
    }

    function invalidTags(tags) {
      return tags.length > 12 || tags.some(tag => tag.length > 40);
    }

    function tagField(t, value, change, disabled) {
      return h('label', { className: 'daily-notes-dsh__row' }, t('tags'), h('input', {
        type: 'text', value, disabled, placeholder: t('tagHint'),
        onChange: event => change(event.target.value),
      }));
    }

    function dateLabel(value) {
      if (!value) return '';
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
    }

    function WorkspaceNotes({ workspaceId, config, t, setWorkspaceBusy, expanded, modelConfigReady, dshModels }) {
      const [draft, setDraft] = useState(() => drafts.get(workspaceId) ?? emptyDraft);
      const [consent, setConsent] = useState({ classify: false, reply: false });
      const [busy, setBusy] = useState('');
      const [error, setError] = useState('');
      const [status, setStatus] = useState('');
      const [history, setHistory] = useState(null);
      const [page, setPage] = useState(0);
      const [refresh, setRefresh] = useState(0);
      const [selected, setSelected] = useState(null);
      const [revised, setRevised] = useState([]);
      const [revisedTags, setRevisedTags] = useState('');
      const [day, setDay] = useState('');
      const [deleteByDay, setDeleteByDay] = useState(false);
      const [pending, setPending] = useState(null);
      const [lastDelete, setLastDelete] = useState(null);
      const [listError, setListError] = useState('');
      const [polishModel, setPolishModel] = useState('');
      const [polished, setPolished] = useState(null);
      const [polishedTitle, setPolishedTitle] = useState('');
      const [exportPath, setExportPath] = useState('');
      const [libraryShouldSplit, setLibraryShouldSplit] = useState(false);
      const noteId = 'daily-notes-note';
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const categories = Array.isArray(config.categories) ? [...new Set([...config.categories, unclassified])] : [unclassified];
      const models = config.models ?? {};
      const tone = draft.tone || (tones.includes(config.tone) ? config.tone : tones[0]);
      const detailId = selected?.id;
      useEffect(() => { if (detailId) document.getElementById('daily-notes-detail-heading')?.focus(); }, [detailId]);
      useEffect(() => {
        if (!expanded || !modelConfigReady) setConsent({ classify: false, reply: false });
      }, [expanded, modelConfigReady]);
      useEffect(() => {
        if (!polishModel && dshModels?.default?.provider && dshModels.default.model) {
          setPolishModel(`${dshModels.default.provider}\u0000${dshModels.default.model}`);
        }
      }, [dshModels]);

      function updateDraft(next) {
        if (!next.text && next.labels.length === 1 && next.labels[0] === unclassified && !next.tags && !next.tone && !next.proposal) drafts.delete(workspaceId);
        else drafts.set(workspaceId, next);
        setDraft(next);
      }

      useEffect(() => {
        const controller = new AbortController();
        setHistory(null);
        setListError('');
        api('list', { workspaceId, page }, controller.signal).then(result => {
          if (controller.signal.aborted) return;
          if (page !== result.page) setPage(result.page);
          else setHistory(result);
        }).catch(failure => {
          if (!controller.signal.aborted) setListError(errorText(failure, t));
        });
        return () => controller.abort();
      }, [workspaceId, page, refresh]);

      async function run(op, work) {
        if (running.has(workspaceId)) return;
        running.add(workspaceId);
        setWorkspaceBusy(true);
        setBusy(op);
        setError('');
        setStatus('');
        try { await work(); } catch (failure) { setError(errorText(failure, t)); }
        finally { running.delete(workspaceId); setWorkspaceBusy(false); setBusy(''); }
      }

      function suggest() {
        return run('suggest', async () => {
          const classifyConsent = modelConfigReady && consent.classify ? models.classify?.consentId : undefined;
          const replyConsent = modelConfigReady && consent.reply ? models.reply?.consentId : undefined;
          setConsent({ classify: false, reply: false });
          const proposal = await api('suggest', { workspaceId, text: draft.text, tone, classifyConsent, replyConsent });
          const offered = Array.isArray(proposal.labels) ? proposal.labels.filter(label => categories.includes(label)) : [];
          updateDraft({ ...draft, labels: offered.length && !proposal.pending && !proposal.duplicate ? offered : draft.labels, proposal });
        });
      }

      function save(manual = false) {
        return run('save', async () => {
          if (manual) {
            updateDraft({ ...draft, proposal: null });
            setConsent({ classify: false, reply: false });
          }
          const tags = splitTags(draft.tags);
          if (invalidTags(tags)) throw new Error(t('badTags'));
          const ticket = manual ? undefined : draft.proposal?.ticket ?? undefined;
          const result = await api('save', { workspaceId, text: draft.text, labels: draft.labels, tags, ticket, title: polishedTitle });
          if (result.duplicate) {
            updateDraft({ ...draft, proposal: { duplicate: result.record } });
            setStatus(t('duplicate'));
            return;
          }
          updateDraft({ ...emptyDraft, tone: draft.tone });
          setConsent({ classify: false, reply: false });
          setPolished(null);
          setPolishedTitle('');
          setLibraryShouldSplit(Boolean(result.libraryShouldSplit));
          setStatus(result.libraryWarning ? `${t('saved')} ${result.libraryWarning}` : t('saved'));
          setPage(0);
          setRefresh(value => value + 1);
        });
      }

      function read(id, event) {
        setPending(null);
        return run('read', async () => {
          const item = await api('read', { workspaceId, id });
          setSelected(item);
          setRevised(Array.isArray(item.labels) ? item.labels : []);
          setRevisedTags(Array.isArray(item.tags) ? item.tags.join(', ') : '');
        });
      }

      function revise() {
        return run('revise', async () => {
          const { id, revision: expectedRevision } = selected;
          const tags = splitTags(revisedTags);
          if (invalidTags(tags)) throw new Error(t('badTags'));
          const labels = revised.join('\u0000') === (selected.labels ?? []).join('\u0000') ? undefined : revised;
          const changedTags = tags.join('\u0000') === (selected.tags ?? []).join('\u0000') ? undefined : tags;
          if (labels === undefined && changedTags === undefined) return;
          const item = await api('revise', { workspaceId, id, labels, tags: changedTags, expectedRevision });
          setSelected({ ...selected, ...item });
          setRevised(Array.isArray(item.labels) ? item.labels : revised);
          setRevisedTags(Array.isArray(item.tags) ? item.tags.join(', ') : revisedTags);
          setStatus(t('revised'));
          setRefresh(value => value + 1);
        });
      }

      const lastChange = Array.isArray(selected?.history) && selected.history.length > 0
        ? selected.history[selected.history.length - 1] : null;
      const canUndo = Boolean(lastChange && selected?.revision > 1);

      function undo() {
        return run('revise', async () => {
          if (!lastChange) return;
          const { id, revision: expectedRevision } = selected;
          const item = await api('revise', {
            workspaceId, id, labels: lastChange.labels, tags: lastChange.tags, expectedRevision,
          });
          setSelected({ ...selected, ...item });
          setRevised(Array.isArray(item.labels) ? item.labels : []);
          setRevisedTags(Array.isArray(item.tags) ? item.tags.join(', ') : '');
          setStatus(t('undone'));
          setRefresh(value => value + 1);
        });
      }

      function prepareDelete(scope) {
        return run('prepareDelete', async () => {
          setPending(null);
          const result = await api('prepareDelete', { workspaceId, ...scope });
          setPending({ ...result, scope });
        });
      }

      function commitDelete() {
        return run('commitDelete', async () => {
          const result = await api('commitDelete', { workspaceId, token: pending.token });
          if (pending.scope.date || selected?.id === pending.scope.id) setSelected(null);
          setPending(null);
          setLastDelete({ backup: result.backup, count: result.count });
          setStatus(`${t('removedCount')}: ${result.count}`);
          setRefresh(value => value + 1);
        });
      }

      function undoDelete() {
        return run('restoreDelete', async () => {
          if (!lastDelete?.backup) return;
          const result = await api('restoreDelete', { workspaceId, backup: lastDelete.backup });
          setLastDelete(null);
          setStatus(`${t('deleteUndone')} (${result.count})`);
          setRefresh(value => value + 1);
        });
      }

      function polish() {
        return run('polish', async () => {
          if (!polishModel) throw new Error(t('modelChoose'));
          const separator = polishModel.indexOf('\u0000');
          const provider = polishModel.slice(0, separator);
          const model = polishModel.slice(separator + 1);
          const result = await api('polish', { text: draft.text, provider, model });
          setPolished(result);
          setPolishedTitle(result.title || '');
          setStatus('');
        });
      }

      function adoptPolished() {
        if (!polished?.text) return;
        updateDraft({ ...draft, text: polished.text, proposal: null });
        setPolished(null);
        setStatus(t('adopted'));
      }

      function exportHtml() {
        return run('exportHtml', async () => {
          const result = await api('exportHtml', { workspaceId });
          setExportPath(result.path);
          setLibraryShouldSplit(Boolean(result.shouldSplit));
          setStatus(`${t('exported')}${result.path}`);
        });
      }

      function splitLibrary() {
        return run('splitLibrary', async () => {
          const result = await api('splitLibrary', { workspaceId });
          setLibraryShouldSplit(false);
          setStatus(`${t('splitted')}${result.index}（${result.total} 条 / ${result.volumes.length} 卷）`);
        });
      }

      function modelConsent(role, label) {
        const model = models[role];
        if (!model?.consentId || !modelConfigReady) return null;
        const descriptionId = `${noteId}-${role}-route`;
        return h('p', null,
          h('label', { className: 'daily-notes-dsh__choice' }, h('input', {
            type: 'checkbox', checked: consent[role], disabled: Boolean(busy), 'aria-describedby': descriptionId,
            onChange: event => setConsent({ ...consent, [role]: event.target.checked }),
          }), t(label)),
          h('span', { id: descriptionId, className: 'daily-notes-dsh__muted' },
            ` (${model.label}; ${t('recipient')}: ${model.destination}; ${t('limit')}: ${model.maxChars})`));
      }

      const disabled = Boolean(busy);
      const proposal = draft.proposal;
      const providers = Array.isArray(dshModels?.providers) ? dshModels.providers : [];
      const modelsBy = (providerId) => Array.isArray(dshModels?.modelsByProvider?.[providerId]) ? dshModels.modelsByProvider[providerId] : [];
      return h('div', { className: 'daily-notes-dsh__workspace' },
        h('label', { htmlFor: noteId }, t('note')),
        h('textarea', {
          id: noteId, value: draft.text, placeholder: t('placeholder'), rows: 3, disabled,
          onChange: event => {
            updateDraft({ ...draft, text: event.target.value, proposal: null });
            setConsent({ classify: false, reply: false });
            setPolished(null);
            setPolishedTitle('');
            setStatus('');
          },
        }),
        choices(t, [...new Set([...categories, ...draft.labels])], draft.labels, labels => updateDraft({ ...draft, labels }), disabled),
        tagField(t, draft.tags, tags => updateDraft({ ...draft, tags }), disabled),
        h('label', { className: 'daily-notes-dsh__choice' }, t('tone'), h('select', {
          value: tone, disabled,
          onChange: event => {
            updateDraft({ ...draft, tone: event.target.value, proposal: null });
            setConsent({ classify: false, reply: false });
          },
        }, tones.map(value => h('option', { key: value, value }, t(value))))),
        modelConsent('classify', 'consentClassify'), modelConsent('reply', 'consentReply'),
        h('div', { className: 'daily-notes-dsh__row' },
          button(t('suggest'), suggest, disabled || !draft.text.trim()),
          button(t('save'), () => save(), disabled || !draft.text.trim()),
          proposal?.ticket && button(t('saveManual'), () => save(true), disabled || !draft.text.trim()),
          h('span', { className: 'daily-notes-dsh__muted' }, t('manual'))),
        h('div', { className: 'daily-notes-dsh__row' },
          h('label', { className: 'daily-notes-dsh__choice' }, t('polishModel'), h('select', {
            value: polishModel, disabled,
            onChange: event => setPolishModel(event.target.value),
          }, h('option', { value: '' }, t('modelChoose')),
            providers.map(provider => h('optgroup', { key: provider.id, label: provider.name || provider.id },
              modelsBy(provider.id).map(m => h('option', { key: m.id, value: `${provider.id}\u0000${m.id}` }, m.name || m.id)))))),
          button(t('polish'), polish, disabled || !draft.text.trim() || !polishModel),
          h('span', { className: 'daily-notes-dsh__muted' }, t('modelNote'))),
        polished && h('div', { className: 'daily-notes-dsh__history' },
          h('h4', null, t('polished')),
          polished.title && h('p', { className: 'daily-notes-dsh__muted' }, `标题：${polished.title}`),
          polished.truncated && h('p', { role: 'status' }, t('truncated')),
          h('p', { className: 'daily-notes-dsh__text' }, polished.text),
          h('div', { className: 'daily-notes-dsh__row' },
            button(t('adopt'), adoptPolished, disabled),
            button(t('cancel'), () => { setPolished(null); setPolishedTitle(''); }, disabled))),
        proposal && h('div', null,
          proposal.labels?.length > 0 && h('p', null, `${t('recommendation')}: ${proposal.labels.join(', ')}`),
          (proposal.confidence != null || proposal.method) && h('p', { className: 'daily-notes-dsh__muted' },
            [proposal.confidence != null && `${t('confidence')}: ${proposal.confidence}`, proposal.method && `${t('method')}: ${proposal.method}`].filter(Boolean).join(' · ')),
          proposal.reply && h('p', { className: 'daily-notes-dsh__text' }, `${t('reply')}: ${proposal.reply}`),
          proposal.pending && h('p', { role: 'status' }, t('pending')),
          proposal.warning && h('p', { role: 'status' }, String(proposal.warning)),
          proposal.truncated && h('p', { role: 'status' }, t('truncated')),
          proposal.duplicate && h('div', { className: 'daily-notes-dsh__row' },
            h('span', { role: 'status' }, t('duplicate')),
            proposal.duplicate.id && button(t('duplicateView'), event => read(proposal.duplicate.id, event), disabled))),
        h('p', { role: 'status' }, busy ? t('load') : status),
        lastDelete && !busy && h('div', { className: 'daily-notes-dsh__row' },
          button(t('undoDelete'), undoDelete, disabled || !lastDelete.backup)),
        error && h('p', { role: 'alert', className: 'daily-notes-dsh__error' }, error),
        h('section', { className: 'daily-notes-dsh__history', 'aria-label': t('history') },
          h('div', { className: 'daily-notes-dsh__row' },
            h('h3', null, t('history')),
            button(t('exportHtml'), exportHtml, disabled),
            libraryShouldSplit && button(t('split'), splitLibrary, disabled)),
          libraryShouldSplit && h('p', { className: 'daily-notes-dsh__muted', role: 'status' }, t('splitHint')),
          listError ? h('div', { className: 'daily-notes-dsh__row' }, h('span', { role: 'alert' }, listError), button(t('retry'), () => setRefresh(value => value + 1)))
            : !history ? h('p', { role: 'status' }, t('load'))
              : !history.items.length ? h('p', null, t('empty'))
                : h('ul', { className: 'daily-notes-dsh__results' }, history.items.map(item =>
                  h('li', { key: item.id },
                    h('div', { className: 'daily-notes-dsh__row' },
                      h('span', null, item.preview || item.title || item.excerpt || item.summary || dateLabel(item.createdAt) || item.id),
                      item.labels?.length > 0 && h('span', { className: 'daily-notes-dsh__muted' }, item.labels.join(', ')),
                      item.tags?.length > 0 && h('span', { className: 'daily-notes-dsh__muted' }, item.tags.map(tag => `#${tag}`).join(' ')),
                      button(t('detail'), event => read(item.id, event), disabled),
                      button(t('delete'), () => prepareDelete({ id: item.id }), disabled)),
                    pending?.scope?.id === item.id && h('div', { className: 'daily-notes-dsh__row' },
                      h('span', { role: 'status' }, `${t('deleteCount')}: ${pending.count}`),
                      h('span', { className: 'daily-notes-dsh__muted' }, t('backupNotice')),
                      button(t('confirm'), commitDelete, disabled || !pending.token || !pending.count),
                      button(t('cancel'), () => setPending(null), disabled))))),
          history && history.total > 0 && h('div', { className: 'daily-notes-dsh__row' },
            button(t('prev'), () => setPage(page - 1), disabled || page <= 0),
            h('span', null, `${t('page')} ${history.page + 1} / ${history.pages} · ${t('total')}: ${history.total}`),
            button(t('next'), () => setPage(page + 1), disabled || page + 1 >= history.pages)),
          selected && h('section', { 'aria-label': t('detailsTitle') },
            h('h3', { id: 'daily-notes-detail-heading', tabIndex: -1 }, t('detailsTitle')),
            h('p', { className: 'daily-notes-dsh__muted' }, dateLabel(selected.createdAt)),
            h('p', { className: 'daily-notes-dsh__text' }, selected.text),
            selected?.history?.length > 0 && h('div', { className: 'daily-notes-dsh__history' },
              h('h4', null, t('revisionHistory')),
              h('ul', { className: 'daily-notes-dsh__results' }, [...selected.history].reverse().map((event, index) =>
                h('li', { key: `${event.revision}-${index}` },
                  h('span', { className: 'daily-notes-dsh__muted' }, `${t('revisionLabel')} ${event.revision} · ${dateLabel(event.changedAt)} `),
                  h('span', null, `${event.labels?.length ? event.labels.join(', ') : unclassified}${event.tags?.length ? ` · #${event.tags.join(' #')}` : ''}`))))),
            choices(t, [...new Set([...categories, ...(selected.labels ?? [])])], revised, setRevised, disabled),
            tagField(t, revisedTags, setRevisedTags, disabled),
            h('div', { className: 'daily-notes-dsh__detail-actions' },
              button(t('undo'), undo, disabled || !canUndo),
              button(t('revise'), revise, disabled || selected.revision == null),
              button(t('close'), () => { setSelected(null); }, disabled)),
            lastChange && h('p', { className: 'daily-notes-dsh__muted' },
              `${t('undoTo')}: ${lastChange.labels?.length ? lastChange.labels.join(', ') : unclassified}${lastChange.tags?.length ? ` · #${lastChange.tags.join(' #')}` : ''}`)),
          h('div', { className: 'daily-notes-dsh__row' },
            button(t('deleteDay'), () => { setDeleteByDay(value => !value); setPending(null); }, disabled, { 'aria-expanded': deleteByDay }),
            deleteByDay && h('div', { className: 'daily-notes-dsh__row' },
              h('label', null, `${t('date')} `, h('input', { type: 'date', value: day, disabled, onChange: event => { setDay(event.target.value); setPending(null); } })),
              h('span', { className: 'daily-notes-dsh__muted' }, `${t('timeZone')}: ${timeZone}`),
              button(t('prepare'), () => prepareDelete({ date: day, timeZone }), disabled || !day))),
          pending && pending.scope.date && h('div', { className: 'daily-notes-dsh__row' },
            h('span', { role: 'status' }, `${t('deleteCount')}: ${pending.count} (${pending.scope.date}, ${timeZone})`),
            h('span', { className: 'daily-notes-dsh__muted' }, t('backupNotice')),
            button(t('confirm'), commitDelete, disabled || !pending.token || !pending.count),
            button(t('cancel'), () => setPending(null), disabled))));
    }

    function PanelBody({ t, expanded, openCount }) {
      const [configuration, setConfiguration] = useState(null);
      const [dshModels, setDshModels] = useState(null);
      const [workspaceId, setWorkspaceId] = useState('');
      const [error, setError] = useState('');
      const [attempt, setAttempt] = useState(0);
      const [workspaceBusy, setWorkspaceBusy] = useState(false);
      const requestKey = `${openCount}:${attempt}`;
      useEffect(() => {
        if (!expanded) return;
        const controller = new AbortController();
        setError('');
        api('init', {}, controller.signal).then(config => {
          if (!controller.signal.aborted) setConfiguration({ config, requestKey });
        }).catch(failure => {
          if (!controller.signal.aborted) setError(errorText(failure, t));
        });
        api('models', {}, controller.signal).then(list => {
          if (!controller.signal.aborted) setDshModels(list);
        }).catch(() => {
          if (!controller.signal.aborted) setDshModels({ default: { provider: '', model: '' }, providers: [], modelsByProvider: {} });
        });
        return () => controller.abort();
      }, [expanded, requestKey]);
      const config = configuration?.config;
      const modelConfigReady = expanded && configuration?.requestKey === requestKey;
      const retry = error && h('div', { className: 'daily-notes-dsh__row' },
        h('span', { role: 'alert' }, error), button(t('retry'), () => setAttempt(count => count + 1)));
      if (!config) return retry || h('p', { role: 'status' }, t('load'));
      const workspaces = Array.isArray(config.workspaces) ? config.workspaces : [];
      const selectedId = workspaces.some(({ id }) => id === workspaceId) ? workspaceId : '';
      return h('div', { className: 'daily-notes-dsh__workspace' }, retry,
        config.modelConfigWarning && h('p', { role: 'status' }, config.modelConfigWarning),
        !workspaces.length ? h('p', null, t('noWorkspace')) : h('label', { className: 'daily-notes-dsh__choice' }, t('workspace'), h('select', {
          value: selectedId, disabled: workspaceBusy,
          onChange: event => setWorkspaceId(event.target.value),
        }, h('option', { value: '' }, t('choose')), workspaces.map(workspace => h('option', { key: workspace.id, value: workspace.id }, workspace.title || workspace.id)))),
        selectedId && h(WorkspaceNotes, { key: selectedId, workspaceId: selectedId, config, t, setWorkspaceBusy, expanded, modelConfigReady, dshModels }));
    }

    function NoteFrame({ children }) {
      const t = makeT();
      const [expanded, setExpanded] = useState(false);
      const [openCount, setOpenCount] = useState(0);
      const bodyId = 'daily-notes-body';
      const chevron = h('svg', { width: 12, height: 12, viewBox: '0 0 16 16', 'aria-hidden': true },
        h('path', { d: expanded ? 'M3 10l5-5 5 5' : 'M3 6l5 5 5-5', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5 }));
      return h('div', { className: 'daily-notes-dsh__frame' },
        h('style', null, css),
        h('section', { className: 'daily-notes-dsh', 'aria-label': t('title') },
          h('div', { className: 'daily-notes-dsh__bar' }, h('button', {
            type: 'button', className: 'daily-notes-dsh__toggle',
            'aria-expanded': expanded, 'aria-controls': bodyId,
            onClick: () => { if (!expanded) setOpenCount(count => count + 1); setExpanded(!expanded); },
          }, chevron, t('title'))),
          h('div', { id: bodyId, className: 'daily-notes-dsh__body', hidden: !expanded },
            h('div', { className: 'daily-notes-dsh__inner' }, openCount > 0 && h(PanelBody, { t, expanded, openCount })))),
        children);
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject(slot, () => ctx.slots.register({ name: slot, id: 'daily-notes-dsh' }, NoteFrame));
      },
    };
  },
});

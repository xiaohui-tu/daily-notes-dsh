export const OTHER = '未分类/其他';
export const DEFAULT_CATEGORIES = [
  { label: '知识', keywords: ['读书', '笔记', '学习', '原理', '理解', '概念', '算法', '定理', '教程', '实验', '复习', '总结', '公式', '文献', '知识', '发现', 'python', 'javascript'] },
  { label: '生活', keywords: ['买菜', '买了', '散步', '做饭', '晚饭', '早餐', '午饭', '超市', '通勤', '朋友', '家里', '周末', '回家', '运动', '跑步', '猫', '狗', '吃饭'] },
  { label: '情绪', keywords: ['难过', '焦虑', '委屈', '开心', '崩溃', '疲惫', '害怕', '失落', '孤单', '生气', '压力', '沮丧', '想哭', '好累', '心情', '不开心', '高兴', '烦躁'] },
  { label: '待办', keywords: ['记得', '待办', '别忘', '提醒', '要去', '要做', '需要', '计划', '截止', '明天', '下周', '预约', '提交', '打算'] },
  { label: '杂事', keywords: ['物业', '快递', '账单', '缴费', '退货', '发票', '杂事', '报修', '取件', '清单', '门禁', '水电', '收据', '续费'] },
];
export const TONES = ['gentle', 'concise', 'lively'];
export const LOW_CONFIDENCE = 0.65;
export const TEXT_LIMIT = 100_000;

export function publicError(publicMessage) {
  return Object.assign(new Error(publicMessage), { publicMessage });
}

export function checkText(text) {
  if (typeof text !== 'string' || !text.trim()) throw publicError('先写一点你想记录的内容。');
  if (text.length > TEXT_LIMIT) throw publicError('草稿超过 100,000 字符，请分成几条。原文没有被截断。');
  // Unpaired UTF-16 surrogates do not round-trip through UTF-8 on disk.
  if (!text.isWellFormed()) throw publicError('原文含不完整的字符，请检查后重试。');
  return text;
}

export function normalizeCategories(categories = DEFAULT_CATEGORIES) {
  if (!Array.isArray(categories) || categories.length < 1 || categories.length > 15) {
    throw publicError('分类配置需要 1 至 15 个自定义分类。');
  }
  const seen = new Set([OTHER]);
  return categories.map(({ label, keywords } = {}) => {
    if (typeof label !== 'string' || !label.trim() || label.trim().length > 40 || /[\r\n]/.test(label) || seen.has(label.trim()) || !Array.isArray(keywords) || keywords.length > 64 || keywords.some((word) => typeof word !== 'string' || !word.trim() || word.length > 60)) {
      throw publicError('分类名称必须唯一，且需提供有效的关键词数组。');
    }
    seen.add(label.trim());
    return { label: label.trim(), keywords: [...new Set(keywords.map(normalize))] };
  });
}

const normalize = (text) => text.normalize('NFKC').toLowerCase().trim();
const riskPattern = /不想活|活不下去|想死|想自杀|结束(自己|我的)?(生命|人生)|伤害(我)?自己|想自残|kill myself|end my life|want to die|self.harm/i;
const distressPattern = /焦虑|难过|委屈|想哭|崩溃|害怕|孤单|沮丧|好累|压力|不开心|烦躁|很累|失落|overwhelmed|anxious|hopeless/i;

export function emotionalSignal(text) {
  return riskPattern.test(text) ? 'crisis' : distressPattern.test(text) ? 'distress' : 'ordinary';
}

export function companion(text, tone = 'gentle') {
  const signal = emotionalSignal(text);
  if (signal === 'crisis') return '听起来你可能正承受很大的痛苦。你不必一个人扛，可以现在联系信任的人或专业支持。如果你可能马上伤害自己，请联系当地急救服务。';
  const lines = {
    gentle: ['我在听。不用急着把它写得有条理，先把想记的部分留下就好。', '这听起来不好受。可以先停一会儿，不急着解决；愿意的话，也可以找信任的人说说。'],
    concise: ['记下来就好，怎么分由你决定。', '这不好受。先喘口气，也可以找信任的人说说。'],
    lively: ['这件事值得留个位置。分类先给你个草案，你来拍板。', '今天像是有点不好熬。先给自己一点空间，不必立刻振作。'],
  };
  return (lines[tone] ?? lines.gentle)[signal === 'distress' ? 1 : 0];
}

function features(text) {
  const set = new Set();
  for (const word of normalize(text).match(/[a-z0-9]{3,}|\p{Script=Han}+/gu) ?? []) {
    if (/^[a-z0-9]/.test(word)) set.add(word);
    else for (let i = 0; i < word.length - 1 && set.size < 900; i += 1) set.add(word.slice(i, i + 2));
    if (set.size >= 900) break;
  }
  return set;
}

export function learnedProposal(text, categories, corrected) {
  const valid = new Set([OTHER, ...categories.map(({ label }) => label)]);
  const current = features(text);
  let best;
  for (const row of corrected) {
    const source = features(row.text);
    const common = [...current].filter((item) => source.has(item)).length;
    const score = common / (current.size + source.size - common || 1);
    const labels = row.labels.filter((label) => valid.has(label));
    if (common >= 3 && score >= 0.42 && labels.length && (!best || best.score < score)) best = { score, labels };
  }
  return best ? { labels: best.labels, confidence: Math.min(0.92, 0.52 + best.score * 0.4), method: 'learned' } : null;
}

export function localProposal(text, categories) {
  const body = normalize(text);
  const ranked = categories.map(({ label, keywords }) => ({ label, score: keywords.filter((word) => body.includes(word)).length }))
    .filter(({ score }) => score > 0).sort((a, b) => b.score - a.score);
  if (!ranked.length) return { labels: [OTHER], confidence: 0.2, method: 'local' };
  const top = ranked[0].score;
  const labels = ranked.filter(({ score }) => score >= Math.max(1, top - 1)).slice(0, 3).map(({ label }) => label);
  return { labels, confidence: Math.min(0.89, 0.6 + 0.09 * (top - 1)), method: 'local' };
}

export function checkModelProposal(raw, categories) {
  const suggestion = JSON.parse(raw);
  const valid = new Set([OTHER, ...categories.map(({ label }) => label)]);
  if (!suggestion || typeof suggestion !== 'object' || Object.keys(suggestion).length !== 2 || !Array.isArray(suggestion.labels) || suggestion.labels.length < 1 || suggestion.labels.length > 3 || new Set(suggestion.labels).size !== suggestion.labels.length || suggestion.labels.some((label) => !valid.has(label)) || (suggestion.labels.includes(OTHER) && suggestion.labels.length !== 1) || !Number.isFinite(suggestion.confidence) || suggestion.confidence < 0 || suggestion.confidence > 1) throw new Error('invalid classification schema');
  return { labels: suggestion.labels, confidence: suggestion.confidence, method: 'model' };
}

export function checkModelReply(raw) {
  const reply = JSON.parse(raw);
  if (!reply || typeof reply !== 'object' || Object.keys(reply).length !== 1 || typeof reply.reply !== 'string' || !reply.reply.trim() || reply.reply.length > 180 || /[\r\n]/.test(reply.reply)) throw new Error('invalid reply schema');
  return reply.reply.trim();
}

export function validateLabels(labels, categories, previous = []) {
  const valid = new Set([...categories.map(({ label }) => label), ...previous, OTHER]);
  if (!Array.isArray(labels) || !labels.length || labels.length > 16 || new Set(labels).size !== labels.length || labels.some((label) => !valid.has(label)) || (labels.length > 1 && labels.includes(OTHER))) throw publicError('请选择有效的分类；“未分类/其他”不能与其他分类同选。');
  return labels;
}

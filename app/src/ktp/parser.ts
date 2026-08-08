/**
 * KTP 解析器：从 AI 回复原文中提取 ```ktp_xxx 围栏 YAML 块。
 * 解析失败绝不抛异常——单块失败只记录 error，正文照常返回。
 */
import { parse as parseYaml } from 'yaml';
import { getKtpSchema, KTP_BLOCK_KINDS } from './schema';
import type { KtpBlock } from './schema';

export interface ParseError {
  kind: string;
  index: number; // 第几个块（按出现顺序）
  message: string;
  raw: string; // 原始块文本（截断到 500 字符）
}

export interface ParseResult {
  blocks: KtpBlock[];
  errors: ParseError[];
  displayText: string; // 剥离所有 ktp 块后的正文
  recovered: string[]; // 恢复通道成功修复的块类型名（如 ['ktp_state']），无则为 []
}

const kindsAlt = KTP_BLOCK_KINDS.join('|');
// 匹配 ```ktp_xxx\n ... ```（允许围栏标记后有空格/大小写差异）
const FENCE_RE = new RegExp('```\\s*(' + kindsAlt + ')\\s*\\n([\\s\\S]*?)```', 'g');

/* ────────────────────────── 宽容预处理（zod 校验前修正 LLM 常见格式错误） ────────────────────────── */

/** 纯数字字符串（允许负号与小数）→ 可安全转 Number */
const NUMERIC_STR_RE = /^-?\d+(\.\d+)?$/;

const asPlainObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/** 单对象 → 包装成数组；数组/其他原样 */
const wrapArray = (v: unknown): unknown => (asPlainObject(v) ? [v] : v);

/**
 * op 同义词容错：LLM 常误用 JSON-Patch/自然语言词汇，映射回 set/add/remove。
 * 未命中映射的 op 保持原值，交给 zod 报错（报错信息会列出原 op）。
 */
const OP_SYNONYM_SET = new Set(['replace', 'update', 'modify', 'write', 'override']);
const OP_SYNONYM_REMOVE = new Set(['delete', 'del', 'drop']);
const OP_SYNONYM_ADD_NEGATE = new Set(['subtract', 'reduce', 'minus', 'decrease']);
const OP_SYNONYM_ADD = new Set(['increase', 'gain', 'plus']);

function mapOpSynonym(o: Record<string, unknown>): void {
  if (typeof o.op !== 'string') return;
  if (OP_SYNONYM_SET.has(o.op)) {
    o.op = 'set';
  } else if (OP_SYNONYM_REMOVE.has(o.op)) {
    o.op = 'remove';
  } else if (OP_SYNONYM_ADD.has(o.op)) {
    o.op = 'add';
  } else if (OP_SYNONYM_ADD_NEGATE.has(o.op)) {
    o.op = 'add';
    // 减法语义 → add(负数)：数字直接取负；数字字符串转数字后取负
    if (typeof o.value === 'number') {
      o.value = -o.value;
    } else if (typeof o.value === 'string' && NUMERIC_STR_RE.test(o.value.trim())) {
      o.value = -Number(o.value.trim());
    }
  }
}

/**
 * 宽容预处理（纯函数，可单测）：在 zod 校验前修正 LLM 高频格式错误。
 * 只修明确可判定的形态，不臆造内容：
 *  - ktp_state：ops 单对象→数组；operations:→ops:；op 字段 trim+小写；
 *    op 同义词映射（replace→set、delete→remove、subtract→add 取负等）；
 *    缺/空 reason → 补占位文案；op==='add' 且 value 为纯数字字符串 → Number；
 *  - ktp_roll：checks 单对象→数组；target 数字字符串→Number；rule 缺/空串→删除；
 *    mode trim+小写；
 *  - ktp_memo：notes 单对象→数组。
 */
export function tolerantNormalize(kind: string, parsed: unknown): unknown {
  if (!asPlainObject(parsed)) return parsed;
  const obj = { ...parsed };

  if (kind === 'ktp_state') {
    if (obj.ops === undefined && obj.operations !== undefined) {
      obj.ops = obj.operations;
      delete obj.operations;
    }
    obj.ops = wrapArray(obj.ops);
    if (Array.isArray(obj.ops)) {
      obj.ops = obj.ops.map((op) => {
        if (!asPlainObject(op)) return op;
        const o = { ...op };
        if (typeof o.op === 'string') o.op = o.op.trim().toLowerCase();
        mapOpSynonym(o);
        if (typeof o.reason !== 'string' || o.reason.trim() === '') o.reason = '（主持人未注明）';
        if (o.op === 'add' && typeof o.value === 'string' && NUMERIC_STR_RE.test(o.value.trim())) {
          o.value = Number(o.value.trim());
        }
        return o;
      });
    }
  } else if (kind === 'ktp_roll') {
    obj.checks = wrapArray(obj.checks);
    if (Array.isArray(obj.checks)) {
      obj.checks = obj.checks.map((c) => {
        if (!asPlainObject(c)) return c;
        const o = { ...c };
        if (typeof o.target === 'string' && NUMERIC_STR_RE.test(o.target.trim())) {
          o.target = Number(o.target.trim());
        }
        if (typeof o.rule !== 'string' || o.rule.trim() === '') delete o.rule;
        if (typeof o.mode === 'string') o.mode = o.mode.trim().toLowerCase();
        return o;
      });
    }
  } else if (kind === 'ktp_memo') {
    obj.notes = wrapArray(obj.notes);
  }
  return obj;
}

/** zod issue 路径格式化：ops[0].reason 风格 */
function issuePath(path: PropertyKey[]): string {
  let out = '';
  for (const seg of path) {
    if (typeof seg === 'number') out += `[${seg}]`;
    else out += out ? `.${String(seg)}` : String(seg);
  }
  return out || '(root)';
}

/** zod 校验失败 → 含具体 issue 路径的诊断消息（最多前 3 条） */
function zodErrorMessage(error: { issues: { path: PropertyKey[]; message: string }[] }): string {
  return error.issues
    .slice(0, 3)
    .map((i) => `${issuePath(i.path)}: ${i.message}`)
    .join('; ');
}

export function parseKtpBlocks(raw: string): ParseResult {
  const blocks: KtpBlock[] = [];
  const errors: ParseError[] = [];
  let blockIndex = 0;

  const displayText = raw.replace(FENCE_RE, (_m, kind: string, body: string) => {
    const idx = blockIndex++;
    let parsed: unknown;
    try {
      parsed = parseYaml(body);
    } catch (e) {
      errors.push({
        kind,
        index: idx,
        message: `YAML 解析失败：${e instanceof Error ? e.message : String(e)}`,
        raw: body.slice(0, 500),
      });
      return '';
    }
    const schema = getKtpSchema(kind);
    if (!schema) {
      errors.push({ kind, index: idx, message: `未知协议块类型 ${kind}`, raw: body.slice(0, 500) });
      return '';
    }
    const result = schema.safeParse(tolerantNormalize(kind, parsed));
    if (!result.success) {
      errors.push({
        kind,
        index: idx,
        message: `结构校验失败：${zodErrorMessage(result.error)}`,
        raw: body.slice(0, 500),
      });
      return '';
    }
    blocks.push({ kind, data: result.data } as KtpBlock);
    return '';
  });

  // 恢复通道：对围栏提取后的剩余正文做裸块扫描（线上事故：AI 未用围栏直接裸写 YAML）
  const rec = recoverBareBlocks(displayText);
  return {
    blocks: [...blocks, ...rec.blocks],
    errors,
    displayText: rec.displayText.trim(),
    recovered: rec.recovered,
  };
}

/* ────────────────────────── 恢复通道（裸协议块容错） ────────────────────────── */

/** 独立成行的裸块标记（无围栏），如行尾单独一行 `ktp_state` */
const BARE_TAG_RE = /^\s*(ktp_scene|ktp_state|ktp_roll|ktp_memo|ktp_summary|ktp_init)\s*$/;
/** 以这些键起始（行首无缩进、整行只有该键）的 YAML 片段 → 对应块类型 */
const BARE_HEAD_KIND: Record<string, string> = {
  'ops:': 'ktp_state',
  'checks:': 'ktp_roll',
  'notes:': 'ktp_memo',
};

/** 尝试把一段文本解析为指定类型的协议块；校验不过返回 null（绝不误伤正文） */
function tryParseBare(kind: string, body: string): KtpBlock | null {
  const schema = getKtpSchema(kind);
  if (!schema) return null;
  let parsed: unknown;
  try {
    parsed = parseYaml(body);
  } catch {
    return null;
  }
  const result = schema.safeParse(tolerantNormalize(kind, parsed));
  if (!result.success) return null;
  return { kind, data: result.data } as KtpBlock;
}

/**
 * 恢复通道（纯函数）：扫描围栏提取后的正文，找出 AI 裸写的协议 YAML。
 * 保守启发式，只有通过现有 zod 校验的片段才会被剥离：
 *  1. 独立成行的 `ktp_xxx` 标记——其后续内容按对应块解析；
 *  2. 行首无缩进、独立成行的 `ops:` / `checks:` / `notes:`——从该行起到文末
 *     （或上一个空行截断点，从长到短逐个尝试）按对应块解析。
 */
export function recoverBareBlocks(displayText: string): {
  blocks: KtpBlock[];
  recovered: string[];
  displayText: string;
} {
  const lines = displayText.split('\n');
  // 候选起点：{ line: 标记所在行, kind, bodyStart: 块内容起始行 }
  interface Candidate {
    line: number;
    kind: string;
    bodyStart: number;
  }
  const candidates: Candidate[] = [];
  for (let i = 0; i < lines.length; i++) {
    const tag = lines[i].match(BARE_TAG_RE);
    if (tag) {
      candidates.push({ line: i, kind: tag[1], bodyStart: i + 1 });
      continue;
    }
    // 行首无缩进的裸 YAML 键（整行只有 `ops:` 等，排除正文中的 "ops: xx" 叙述）
    if (!/^\s/.test(lines[i]) && lines[i].trim() in BARE_HEAD_KIND) {
      const kind = BARE_HEAD_KIND[lines[i].trim()];
      // 紧邻上一条同类型裸标记行（如 `ktp_memo` 下一行即 `notes:`）：并入标记候选，不重复起点
      const prev = candidates[candidates.length - 1];
      if (prev && prev.bodyStart === i && prev.kind === kind) continue;
      candidates.push({ line: i, kind, bodyStart: i });
    }
  }
  if (candidates.length === 0) return { blocks: [], recovered: [], displayText };

  const blocks: KtpBlock[] = [];
  const recovered: string[] = [];
  const removed = new Set<number>(); // 被剥离的行号

  for (let ci = 0; ci < candidates.length; ci++) {
    const c = candidates[ci];
    if (removed.has(c.line)) continue;
    const nextStart = candidates[ci + 1]?.line ?? lines.length;
    // 候选结束行（开区间）：最长到下一个候选/文末，再按空行截断点从长到短回退
    const ends: number[] = [];
    for (let e = nextStart; e > c.bodyStart; e--) {
      if (e === nextStart || lines[e - 1].trim() === '') ends.push(e);
    }
    for (const end of ends) {
      const body = lines.slice(c.bodyStart, end).join('\n').trim();
      if (!body) break; // 裸标记后无内容，不再尝试更短
      const block = tryParseBare(c.kind, body);
      if (!block) continue;
      blocks.push(block);
      recovered.push(c.kind);
      for (let l = c.line; l < end; l++) removed.add(l);
      break;
    }
  }

  const cleaned = lines
    .filter((_, i) => !removed.has(i))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');
  return { blocks, recovered: Array.from(new Set(recovered)), displayText: cleaned };
}

/**
 * 流式场景：若文本末尾出现未闭合的 ```ktp_ 围栏，截断该段用于显示。
 * 返回可直接渲染的安全文本。
 */
export function stripPartialBlocks(text: string): string {
  // 围栏成对闭合则原样返回
  const fenceCount = (text.match(/```/g) ?? []).length;
  if (fenceCount % 2 === 0) return text;
  // 奇数个围栏：最后一个 ``` 未闭合
  const fenceStart = text.lastIndexOf('```');
  const afterStart = text.slice(fenceStart + 3);
  // 检查标记行是否为 ktp_ 开头（含尚未输完标记的情况）
  const tagMatch = afterStart.match(/^\s*([a-z_]*)/);
  const tag = tagMatch ? tagMatch[1] : '';
  const isKtpish =
    tag === '' || 'ktp_'.startsWith(tag) || KTP_BLOCK_KINDS.some((k) => k.startsWith(tag) || tag.startsWith(k));
  if (isKtpish) return text.slice(0, fenceStart);
  return text;
}

/** 生成 ktp_result 判定回执 YAML 文本（relay.md 第 7 节格式），供复制给 Kimi */
import type { CheckResult } from '@/types';

export function buildResultBlock(checks: CheckResult[]): string {
  const lines = ['```ktp_result', 'checks:'];
  for (const c of checks) {
    lines.push(`  - label: ${c.label}`);
    lines.push(`    expr: ${c.expr}`);
    lines.push(`    roll: ${c.roll}`);
    if (c.target !== undefined) lines.push(`    target: ${c.target}`);
    if (c.level !== undefined) lines.push(`    level: ${c.level}`);
  }
  lines.push('```');
  return lines.join('\n');
}

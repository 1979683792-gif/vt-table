/**
 * 骰子引擎：crypto.getRandomValues 随机源 + 表达式解析 + 规则判定表。
 * 支持：d100、3d6、4d6kh3（保留最高3）、d20+5、2d6*10、括号加减乘除、adv/dis（d20 优势/劣势）。
 */
import type { CheckLevel } from '@/types';

function randInt(max: number): number {
  // 1..max，拒绝采样消除模偏
  const range = 0x100000000;
  const limit = range - (range % max);
  const buf = new Uint32Array(1);
  let x: number;
  do {
    crypto.getRandomValues(buf);
    x = buf[0];
  } while (x >= limit);
  return (x % max) + 1;
}

export interface RollOutcome {
  rolls: number[]; // 全部骰面
  kept: number[]; // 实际计入的骰面（kh/kl 筛选后）
  total: number;
  natural?: number; // 单 d20 的自然骰面（dnd 判定用）
}

/* ── 表达式解析（递归下降） ── */

type Token =
  | { t: 'num'; v: number }
  | { t: 'op'; v: '+' | '-' | '*' | '/' | '(' | ')' }
  | { t: 'd' }
  | { t: 'kh' | 'kl'; n: number }
  | { t: 'word'; v: string };

function tokenize(expr: string): Token[] {
  const s = expr.replace(/\s+/g, '').toLowerCase();
  const tokens: Token[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch >= '0' && ch <= '9') {
      let j = i;
      while (j < s.length && s[j] >= '0' && s[j] <= '9') j++;
      tokens.push({ t: 'num', v: parseInt(s.slice(i, j), 10) });
      i = j;
    } else if ('+-*/()'.includes(ch)) {
      tokens.push({ t: 'op', v: ch as '+' | '-' | '*' | '/' | '(' | ')' });
      i++;
    } else if (ch >= 'a' && ch <= 'z') {
      let j = i;
      while (j < s.length && s[j] >= 'a' && s[j] <= 'z') j++;
      const run = s.slice(i, j);
      if (run === 'd') {
        tokens.push({ t: 'd' });
      } else if (run === 'kh' || run === 'kl') {
        let k = j;
        while (k < s.length && s[k] >= '0' && s[k] <= '9') k++;
        if (k === j) throw new Error(`${run} 后需要数字`);
        tokens.push({ t: run, n: parseInt(s.slice(j, k), 10) });
        j = k;
      } else {
        tokens.push({ t: 'word', v: run });
      }
      i = j;
    } else {
      throw new Error(`无法识别的字符 "${ch}"`);
    }
  }
  return tokens;
}

class Parser {
  pos = 0;
  rolls: number[] = [];
  keptIdx: number[] = [];
  natural: number | undefined;

  private tokens: Token[];

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  peek(): Token | undefined {
    return this.tokens[this.pos];
  }
  next(): Token | undefined {
    return this.tokens[this.pos++];
  }

  parseExpr(): number {
    let v = this.parseTerm();
    for (;;) {
      const t = this.peek();
      if (t?.t === 'op' && (t.v === '+' || t.v === '-')) {
        this.next();
        const rhs = this.parseTerm();
        v = t.v === '+' ? v + rhs : v - rhs;
      } else return v;
    }
  }

  parseTerm(): number {
    let v = this.parseFactor();
    for (;;) {
      const t = this.peek();
      if (t?.t === 'op' && (t.v === '*' || t.v === '/')) {
        this.next();
        const rhs = this.parseFactor();
        v = t.v === '*' ? v * rhs : Math.floor(v / rhs);
      } else return v;
    }
  }

  parseFactor(): number {
    const t = this.peek();
    if (t?.t === 'op' && t.v === '-') {
      this.next();
      return -this.parseFactor();
    }
    if (t?.t === 'op' && t.v === '+') {
      this.next();
      return this.parseFactor();
    }
    if (t?.t === 'op' && t.v === '(') {
      this.next();
      const v = this.parseExpr();
      const close = this.next();
      if (!(close?.t === 'op' && close.v === ')')) throw new Error('缺少右括号');
      return v;
    }
    if (t?.t === 'word' && (t.v === 'adv' || t.v === 'dis')) {
      this.next();
      return this.rollDice(2, 20, t.v === 'adv' ? { kh: 1 } : { kl: 1 });
    }
    // [count] d sides [kh/kl n]
    let count = 1;
    if (t?.t === 'num') {
      const n = this.next() as Token & { t: 'num'; v: number };
      if (this.peek()?.t === 'd') {
        count = n.v;
      } else {
        return n.v;
      }
    }
    const dTok = this.next();
    if (dTok?.t !== 'd') throw new Error('骰表达式格式错误');
    const sidesTok = this.next();
    if (sidesTok?.t !== 'num') throw new Error('d 后需要面数');
    let keep: { kh?: number; kl?: number } = {};
    const kt = this.peek();
    if (kt?.t === 'kh' || kt?.t === 'kl') {
      this.next();
      keep = kt.t === 'kh' ? { kh: kt.n } : { kl: kt.n };
    }
    return this.rollDice(count, sidesTok.v, keep);
  }

  rollDice(count: number, sides: number, keep: { kh?: number; kl?: number }): number {
    if (count < 1 || count > 100) throw new Error('骰子数量须在 1~100');
    if (sides < 2 || sides > 1000) throw new Error('骰子面数须在 2~1000');
    const base = this.rolls.length;
    const faces: number[] = [];
    for (let i = 0; i < count; i++) faces.push(randInt(sides));
    this.rolls.push(...faces);
    let keptLocal: number[];
    if (keep.kh !== undefined || keep.kl !== undefined) {
      const n = keep.kh ?? keep.kl ?? count;
      const order = faces
        .map((v, i) => ({ v, i }))
        .sort((a, b) => (keep.kh !== undefined ? b.v - a.v : a.v - b.v));
      keptLocal = order.slice(0, Math.min(n, count)).map((o) => o.i);
    } else {
      keptLocal = faces.map((_, i) => i);
    }
    let value = 0;
    for (const i of keptLocal) {
      this.keptIdx.push(base + i);
      value += faces[i];
    }
    if (sides === 20 && keptLocal.length === 1 && this.natural === undefined) {
      this.natural = faces[keptLocal[0]];
    }
    return value;
  }
}

/** 掷骰入口：roll('4d6kh3') / roll('d20+5') / roll('adv') */
export function roll(expr: string): RollOutcome {
  const tokens = tokenize(expr);
  if (tokens.length === 0) throw new Error('空表达式');
  const p = new Parser(tokens);
  const total = p.parseExpr();
  if (p.pos !== tokens.length) throw new Error('表达式尾部有多余内容');
  return {
    rolls: p.rolls,
    kept: p.keptIdx.map((i) => p.rolls[i]),
    total,
    natural: p.natural,
  };
}

/* ── 判定表 ── */

export const LEVEL_LABEL: Record<CheckLevel, string> = {
  critical: '大成功',
  extreme: '极难成功',
  hard: '困难成功',
  success: '成功',
  fail: '失败',
  fumble: '大失败',
};

/**
 * 判定成功等级。
 * @param rule 规则预设 key（coc7 / dnd5e / bloodmage / custom）
 * @param rollTotal 骰点总值（COC7 为 d100 点数；DND5e/血族法师 为 d20+修正）
 * @param target COC7=技能值；DND5e/血族法师=DC；custom=成功阈值
 * @param naturalRoll 可选，d20 自然骰面（DND5e/血族法师 大成功/大失败判定）
 */
export function judge(
  rule: string,
  rollTotal: number,
  target?: number,
  naturalRoll?: number,
): CheckLevel {
  const r = rule.toLowerCase();
  if (r === 'coc7' || r === 'coc') {
    const skill = target ?? 50;
    if (rollTotal >= 1 && rollTotal <= 5) return 'critical';
    if (skill < 50 ? rollTotal >= 96 : rollTotal === 100) return 'fumble';
    if (rollTotal <= Math.floor(skill / 5)) return 'extreme';
    if (rollTotal <= Math.floor(skill / 2)) return 'hard';
    if (rollTotal <= skill) return 'success';
    return 'fail';
  }
  if (r === 'dnd5e' || r === 'dnd' || r === 'bloodmage') {
    const nat = naturalRoll ?? rollTotal;
    if (nat === 1) return 'fumble';
    if (nat === 20) return 'critical';
    const dc = target ?? 10;
    return rollTotal >= dc ? 'success' : 'fail';
  }
  // custom：<= target 成功
  if (target !== undefined) return rollTotal <= target ? 'success' : 'fail';
  return 'success';
}

/**
 * 判定规则裁决：战役规则权威，块内 rule 仅兜底。
 * campaignRule 存在且 ≠ 'custom' → 返回 campaignRule；否则返回 blockRule ?? campaignRule ?? 'custom'。
 * （修复：AI 照抄 GM_GUIDELINES 的 coc7 示例导致 d20 战役被按 COC 逻辑误裁决。）
 */
export function effectiveAdjudicationRule(
  campaignRule: string | undefined,
  blockRule?: string,
): string {
  if (campaignRule && campaignRule !== 'custom') return campaignRule;
  return blockRule ?? campaignRule ?? 'custom';
}

/** 快捷骰预设（顶栏 d4~d100） */
export const QUICK_DICE = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'] as const;

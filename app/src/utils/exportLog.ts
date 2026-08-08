/**
 * 跑团日志 Markdown 导出（relay.md 第 6 节 v2 精选 / spec.md 7.13.2）。
 * 正文 + 判定卡文字化，隐去协议块；可选「含 ST 备忘版」用于赛后复盘。
 */
import type { Campaign, ChatMessage } from '@/types';
import { LEVEL_LABEL } from '@/engine/dice';

const MK = {
  check: '::vt-check::',
  scene: '::vt-scene::',
  recall: '::vt-recall::',
  summary: '::vt-summary::',
} as const;

interface CheckPayloadLite {
  label: string;
  expr: string;
  total: number;
  target?: number;
  level?: keyof typeof LEVEL_LABEL;
  mode: 'open' | 'hidden';
}

function formatCheck(content: string): string | null {
  try {
    const p = JSON.parse(content.slice(MK.check.length)) as CheckPayloadLite;
    if (p.mode === 'hidden') return `> 🎲 *主持人进行了暗骰……（${p.label}）*`;
    const lv = p.level ? `—— ${LEVEL_LABEL[p.level]}` : '';
    const tgt = p.target != null ? `（目标 ${p.target}）` : '';
    return `> 🎲 **判定｜${p.label}**：${p.expr} = ${p.total}${tgt} ${lv}`;
  } catch {
    return null;
  }
}

function formatAssistant(content: string): string {
  let body = content;
  const parts: string[] = [];
  if (body.startsWith(MK.scene)) {
    const nl = body.indexOf('\n');
    const divider = nl > -1 ? body.slice(MK.scene.length, nl) : body.slice(MK.scene.length);
    body = nl > -1 ? body.slice(nl + 1) : '';
    if (divider.trim()) parts.push(`\n---\n\n**—— ${divider.trim()} ——**\n`);
  }
  if (body.trim()) parts.push(body.trim());
  return parts.join('\n\n');
}

export function buildLogMarkdown(
  campaign: Campaign,
  messages: ChatMessage[],
  opts: { includeMemos: boolean },
): string {
  const lines: string[] = [
    `# 跑团日志｜${campaign.name}`,
    '',
    `- 规则系统：${campaign.ruleSystem}`,
    `- 导出时间：${new Date().toLocaleString('zh-CN')}`,
    `- 当前场景：${campaign.scene.location || '未知'} ${campaign.scene.time || ''}`,
    '',
    '---',
    '',
  ];

  for (const m of messages) {
    if (m.role === 'assistant') {
      const text = formatAssistant(m.content);
      if (text) lines.push(text, '');
    } else if (m.role === 'user') {
      lines.push(...m.content.split('\n').map((l) => `> **你**：${l}`), '');
    } else if (m.role === 'system-check') {
      const t = formatCheck(m.content);
      if (t) lines.push(t, '');
    } else if (m.role === 'system-diff') {
      if (m.content.startsWith(MK.recall) || m.content.startsWith(MK.summary)) continue;
      lines.push(`*${m.content}*`, '');
    }
  }

  if (opts.includeMemos) {
    lines.push('---', '', '# 附录：ST 备忘（赛后复盘用，含剧透）', '');
    if (campaign.memos.length === 0) {
      lines.push('*（无备忘）*', '');
    } else {
      for (const note of campaign.memos) {
        const tgt = note.target ? `【${note.target}】` : '';
        const rw = note.reveal_when ? `（浮出条件：${note.reveal_when}）` : '';
        lines.push(`- ${tgt}${note.content}${rw}`);
      }
      lines.push('');
    }
    const secretNpcs = campaign.npcs.filter((n) => n.secret && (n.secret.motive || n.secret.secrets.length > 0));
    if (secretNpcs.length > 0) {
      lines.push('# 附录：NPC 秘密档案', '');
      for (const n of secretNpcs) {
        lines.push(`## ${n.name}`, '');
        if (n.secret.motive) lines.push(`- 真实动机：${n.secret.motive}`);
        for (const s of n.secret.secrets) lines.push(`- 秘密：${s}`);
        for (const f of n.secret.fears) lines.push(`- 恐惧：${f}`);
        for (const a of n.secret.agenda) lines.push(`- 打算：${a}`);
        lines.push('');
      }
    }
  }

  return lines.join('\n');
}

export function downloadText(filename: string, text: string, mime = 'text/markdown'): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * 世界书 Tab：条目列表（启停灯/分组折叠/搜索）+ 新建/编辑/删除 + 单条 JSON 导入导出。
 * CRUD 全走 campaignStore。
 */
import { useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ClipboardPaste,
  Copy,
  Download,
  FileUp,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { nanoid } from 'nanoid';
import { motion, AnimatePresence } from 'framer-motion';
import { useCampaignStore } from '@/stores/campaignStore';
import { useUiStore } from '@/stores/uiStore';
import { downloadText } from '@/utils/exportLog';
import type { WorldbookEntry, WorldbookTrigger } from '@/types';
import { EmptyHint, PanelSection, WorldbookLamp } from './shared';
import { copyText } from './panelUtils';

const inputCls =
  'w-full rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 text-xs text-vt placeholder:text-vt-sys focus:border-vt-accent focus:outline-none';

const TRIGGER_LABELS: Record<WorldbookTrigger, string> = {
  constant: '常驻',
  keyword: '关键词',
  semantic: '语义',
};

interface Draft {
  id: string;
  name: string;
  group: string;
  trigger: WorldbookTrigger;
  keywords: string; // 逗号分隔
  secondaryKeywords: string;
  probability: string;
  priority: string;
  depth: string;
  content: string;
  enabled: boolean;
}

function toDraft(e: WorldbookEntry): Draft {
  return {
    id: e.id,
    name: e.name,
    group: e.group ?? '',
    trigger: e.trigger,
    keywords: e.keywords.join(', '),
    secondaryKeywords: (e.secondaryKeywords ?? []).join(', '),
    probability: String(e.probability),
    priority: String(e.priority),
    depth: String(e.depth),
    content: e.content,
    enabled: e.enabled,
  };
}

function splitWords(s: string): string[] {
  return s
    .split(/[,，、]/)
    .map((w) => w.trim())
    .filter(Boolean);
}

function fromDraft(d: Draft): WorldbookEntry {
  const num = (s: string, def: number) => {
    const n = Number(s);
    return Number.isNaN(n) ? def : n;
  };
  return {
    id: d.id,
    name: d.name.trim() || '未命名条目',
    enabled: d.enabled,
    group: d.group.trim() || undefined,
    trigger: d.trigger,
    keywords: splitWords(d.keywords),
    secondaryKeywords: splitWords(d.secondaryKeywords).length
      ? splitWords(d.secondaryKeywords)
      : undefined,
    probability: Math.max(1, Math.min(100, num(d.probability, 100))),
    priority: num(d.priority, 0),
    depth: Math.max(0, num(d.depth, 4)),
    content: d.content,
  };
}

function EntryForm({ draft, onChange, onSave, onCancel }: {
  draft: Draft;
  onChange: (d: Draft) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="space-y-1.5 rounded-md border border-vt-accent bg-white/[0.03] p-2">
      <div className="flex gap-1.5">
        <input className={inputCls} placeholder="条目名" value={draft.name} onChange={(e) => onChange({ ...draft, name: e.target.value })} />
        <input className={inputCls + ' w-20 shrink-0'} placeholder="分组" value={draft.group} onChange={(e) => onChange({ ...draft, group: e.target.value })} />
      </div>
      <div className="flex items-center gap-1.5">
        <select
          className={inputCls + ' w-24 shrink-0'}
          value={draft.trigger}
          onChange={(e) => onChange({ ...draft, trigger: e.target.value as WorldbookTrigger })}
        >
          <option value="constant">常驻</option>
          <option value="keyword">关键词</option>
        </select>
        <label className="flex items-center gap-1 text-[11px] text-vt-dim">
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(e) => onChange({ ...draft, enabled: e.target.checked })}
          />
          启用
        </label>
      </div>
      <input className={inputCls} placeholder="主关键词（逗号分隔）" value={draft.keywords} onChange={(e) => onChange({ ...draft, keywords: e.target.value })} />
      <input className={inputCls} placeholder="次要关键词（与逻辑，可选）" value={draft.secondaryKeywords} onChange={(e) => onChange({ ...draft, secondaryKeywords: e.target.value })} />
      <div className="flex gap-1.5">
        <label className="flex-1">
          <span className="text-[10px] text-vt-sys">概率 1-100</span>
          <input className={inputCls + ' font-dice'} inputMode="numeric" value={draft.probability} onChange={(e) => onChange({ ...draft, probability: e.target.value })} />
        </label>
        <label className="flex-1">
          <span className="text-[10px] text-vt-sys">优先级</span>
          <input className={inputCls + ' font-dice'} inputMode="numeric" value={draft.priority} onChange={(e) => onChange({ ...draft, priority: e.target.value })} />
        </label>
        <label className="flex-1">
          <span className="text-[10px] text-vt-sys">深度</span>
          <input className={inputCls + ' font-dice'} inputMode="numeric" value={draft.depth} onChange={(e) => onChange({ ...draft, depth: e.target.value })} />
        </label>
      </div>
      <textarea
        className={inputCls + ' min-h-[72px] resize-y'}
        placeholder="条目内容（注入 AI 上下文）"
        value={draft.content}
        onChange={(e) => onChange({ ...draft, content: e.target.value })}
      />
      <div className="flex justify-end gap-2 pt-0.5">
        <button className="rounded-md border border-white/10 px-2.5 py-1 text-[11px] text-vt-dim hover:text-vt" onClick={onCancel}>
          取消
        </button>
        <button
          className="rounded-md px-2.5 py-1 text-[11px] font-medium"
          style={{ background: 'var(--vt-accent)', color: '#0d0f14' }}
          onClick={onSave}
        >
          保存
        </button>
      </div>
    </div>
  );
}

/** 松散 JSON → 规范化条目；缺 name/content 返回 null。existing 用于 id 冲突时换发新 id */
function normalizeEntry(raw: unknown, existing: WorldbookEntry[]): WorldbookEntry | null {
  const r = raw as Partial<WorldbookEntry> | null;
  if (!r || typeof r !== 'object') return null;
  if (typeof r.name !== 'string' || typeof r.content !== 'string') return null;
  return {
    id:
      typeof r.id === 'string' && !existing.some((e) => e.id === r.id)
        ? r.id
        : nanoid(8),
    name: r.name,
    enabled: r.enabled ?? true,
    group: r.group,
    trigger: r.trigger === 'constant' ? 'constant' : 'keyword',
    keywords: Array.isArray(r.keywords) ? r.keywords.map(String) : [],
    secondaryKeywords: Array.isArray(r.secondaryKeywords)
      ? r.secondaryKeywords.map(String)
      : undefined,
    probability: typeof r.probability === 'number' ? r.probability : 100,
    priority: typeof r.priority === 'number' ? r.priority : 0,
    depth: typeof r.depth === 'number' ? r.depth : 4,
    content: r.content,
  };
}

const EMPTY_WB: WorldbookEntry[] = [];

export default function WorldbookTab() {
  const worldbook = useCampaignStore((s) => s.campaign?.worldbook ?? EMPTY_WB);
  const upsert = useCampaignStore((s) => s.upsertWorldbook);
  const remove = useCampaignStore((s) => s.removeWorldbook);
  const reducedMotion = useUiStore((s) => s.reducedMotion);

  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [draft, setDraft] = useState<Draft | null>(null);
  const [importing, setImporting] = useState(false);
  const [importText, setImportText] = useState('');
  const [notice, setNotice] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return worldbook;
    return worldbook.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.content.toLowerCase().includes(q) ||
        e.keywords.some((k) => k.toLowerCase().includes(q)),
    );
  }, [worldbook, query]);

  const groups = useMemo(() => {
    const m = new Map<string, WorldbookEntry[]>();
    for (const e of filtered) {
      const g = e.group?.trim() || '未分组';
      if (!m.has(g)) m.set(g, []);
      m.get(g)!.push(e);
    }
    return [...m.entries()].map(([name, entries]) => ({
      name,
      entries: entries.slice().sort((a, b) => b.priority - a.priority),
    }));
  }, [filtered]);

  const flash = (text: string) => {
    setNotice(text);
    window.setTimeout(() => setNotice(''), 2000);
  };

  const startNew = () =>
    setDraft({
      id: nanoid(8),
      name: '',
      group: '',
      trigger: 'keyword',
      keywords: '',
      secondaryKeywords: '',
      probability: '100',
      priority: '0',
      depth: '4',
      content: '',
      enabled: true,
    });

  const doImport = () => {
    try {
      const raw = JSON.parse(importText) as unknown;
      const entry = normalizeEntry(raw, worldbook);
      if (!entry) {
        flash('导入失败：缺少 name / content 字段');
        return;
      }
      upsert(entry);
      setImportText('');
      setImporting(false);
      flash(`已导入「${entry.name}」`);
    } catch {
      flash('导入失败：JSON 格式不正确');
    }
  };

  /* ── 整体导出 / 批量导入（curtain-worldbook 格式） ── */

  const exportAll = () => {
    if (worldbook.length === 0) {
      flash('世界书为空，无可导出条目');
      return;
    }
    downloadText(
      `世界书-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(
        { format: 'curtain-worldbook', version: 1, entries: worldbook },
        null,
        2,
      ),
      'application/json',
    );
    flash(`已导出 ${worldbook.length} 条`);
  };

  const importFile = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      const raws: unknown[] = Array.isArray(parsed)
        ? parsed
        : Array.isArray((parsed as { entries?: unknown[] })?.entries)
          ? (parsed as { entries: unknown[] }).entries
          : [];
      if (raws.length === 0) {
        flash('导入失败：文件中没有世界书条目');
        return;
      }
      let added = 0;
      let skipped = 0;
      let invalid = 0;
      const existing = [...worldbook];
      for (const raw of raws) {
        const entry = normalizeEntry(raw, existing);
        if (!entry) {
          invalid++;
          continue;
        }
        if (existing.some((e) => e.name === entry.name)) {
          skipped++;
          continue;
        }
        upsert(entry);
        existing.push(entry);
        added++;
      }
      flash(
        `导入完成：新增 ${added} 条` +
          (skipped > 0 ? `，跳过 ${skipped} 条重名` : '') +
          (invalid > 0 ? `，${invalid} 条格式无效` : ''),
      );
    } catch {
      flash('导入失败：JSON 格式不正确');
    }
  };

  return (
    <div className="flex h-full flex-col">
      {/* 工具行 */}
      <div className="flex items-center gap-1.5 px-3 pt-3">
        <div className="relative flex-1">
          <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-vt-sys" />
          <input
            className={inputCls + ' pl-6'}
            placeholder="搜索条目 / 关键词…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button
          className="rounded-md border border-white/10 p-1.5 text-vt-dim hover:border-vt-accent hover:text-vt-accent"
          onClick={startNew}
          title="新建条目"
        >
          <Plus size={13} />
        </button>
        <button
          className="rounded-md border border-white/10 p-1.5 text-vt-dim hover:border-vt-accent hover:text-vt-accent"
          onClick={() => setImporting((v) => !v)}
          title="从 JSON 导入（粘贴单条）"
        >
          <ClipboardPaste size={13} />
        </button>
        <button
          className="rounded-md border border-white/10 p-1.5 text-vt-dim hover:border-vt-accent hover:text-vt-accent"
          onClick={exportAll}
          title="导出全部条目为 JSON 文件"
        >
          <Download size={13} />
        </button>
        <button
          className="rounded-md border border-white/10 p-1.5 text-vt-dim hover:border-vt-accent hover:text-vt-accent"
          onClick={() => fileRef.current?.click()}
          title="从 JSON 文件批量导入（重名跳过）"
        >
          <FileUp size={13} />
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importFile(f);
            e.target.value = '';
          }}
        />
      </div>
      {notice && <p className="px-3 pt-1 text-[11px] text-vt-accent">{notice}</p>}

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-2">
        {importing && (
          <div className="mb-2 space-y-1.5 rounded-md border border-white/10 bg-white/[0.03] p-2">
            <textarea
              className={inputCls + ' font-dice min-h-[64px] resize-y text-[10px]'}
              placeholder='粘贴单条世界书 JSON，如 {"name":"…","content":"…"}'
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <button className="text-[11px] text-vt-dim hover:text-vt" onClick={() => setImporting(false)}>
                取消
              </button>
              <button className="text-[11px] text-vt-accent hover:underline" onClick={doImport}>
                导入
              </button>
            </div>
          </div>
        )}

        {draft && !worldbook.some((e) => e.id === draft.id) && (
          <div className="mb-2">
            <EntryForm
              draft={draft}
              onChange={setDraft}
              onSave={() => {
                upsert(fromDraft(draft));
                setDraft(null);
              }}
              onCancel={() => setDraft(null)}
            />
          </div>
        )}

        {groups.length === 0 && !draft && <EmptyHint text={query ? '没有匹配的条目' : '世界书尚无条目'} />}

        {groups.map((g) => {
          const isCollapsed = collapsed[g.name] ?? false;
          return (
            <section key={g.name} className="mb-3">
              <button
                className="mb-1 flex w-full items-center gap-1 text-left"
                onClick={() => setCollapsed((s) => ({ ...s, [g.name]: !isCollapsed }))}
              >
                <motion.span
                  animate={{ rotate: isCollapsed ? -90 : 0 }}
                  transition={{ duration: reducedMotion ? 0 : 0.15 }}
                  className="text-vt-sys"
                >
                  <ChevronDown size={12} />
                </motion.span>
                <PanelSection title={g.name} />
                <span className="mb-2 font-dice text-[10px] text-vt-sys">{g.entries.length}</span>
              </button>
              <AnimatePresence initial={false}>
                {!isCollapsed && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: reducedMotion ? 0 : 0.2 }}
                    className="overflow-hidden"
                  >
                    <ul className="space-y-1.5">
                      {g.entries.map((e) =>
                        draft?.id === e.id ? (
                          <li key={e.id}>
                            <EntryForm
                              draft={draft}
                              onChange={setDraft}
                              onSave={() => {
                                upsert(fromDraft(draft));
                                setDraft(null);
                              }}
                              onCancel={() => setDraft(null)}
                            />
                          </li>
                        ) : (
                          <li
                            key={e.id}
                            className="flex items-start gap-2 rounded-md border border-white/5 bg-white/[0.03] px-2 py-1.5"
                          >
                            <WorldbookLamp
                              enabled={e.enabled}
                              trigger={e.trigger}
                              onClick={() => upsert({ ...e, enabled: !e.enabled })}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline justify-between gap-1">
                                <span className={`truncate text-xs ${e.enabled ? 'text-vt' : 'text-vt-sys line-through'}`}>
                                  {e.name}
                                </span>
                                <span className="shrink-0 text-[10px] text-vt-sys">
                                  {TRIGGER_LABELS[e.trigger]}
                                  {e.trigger === 'keyword' && e.keywords.length > 0 && ` · ${e.keywords.slice(0, 3).join('/')}`}
                                </span>
                              </div>
                              <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-vt-dim">
                                {e.content}
                              </p>
                            </div>
                            <div className="flex shrink-0 flex-col gap-1">
                              <button
                                className="text-vt-sys hover:text-vt-accent"
                                title="编辑"
                                onClick={() => setDraft(toDraft(e))}
                              >
                                <Pencil size={11} />
                              </button>
                              <button
                                className="text-vt-sys hover:text-vt-accent"
                                title="导出 JSON（复制到剪贴板）"
                                onClick={() => {
                                  void copyText(JSON.stringify(e, null, 2)).then((ok) =>
                                    flash(ok ? `已复制「${e.name}」JSON` : '复制失败'),
                                  );
                                }}
                              >
                                <Copy size={11} />
                              </button>
                              <button
                                className="text-vt-sys hover:text-[var(--vt-fail)]"
                                title="删除"
                                onClick={() => remove(e.id)}
                              >
                                <Trash2 size={11} />
                              </button>
                            </div>
                          </li>
                        ),
                      )}
                    </ul>
                  </motion.div>
                )}
              </AnimatePresence>
            </section>
          );
        })}
      </div>
    </div>
  );
}

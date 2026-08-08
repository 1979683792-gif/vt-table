/**
 * 备忘 Tab：MemoNote 按 target 分组，每条默认防剧透遮罩（显示 reveal_when），手动增删改。
 */
import { useMemo, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { nanoid } from 'nanoid';
import { useCampaignStore } from '@/stores/campaignStore';
import type { MemoNote } from '@/types';
import { EmptyHint, PanelSection, Spoiler } from './shared';

const inputCls =
  'w-full rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 text-xs text-vt placeholder:text-vt-sys focus:border-vt-accent focus:outline-none';

interface MemoDraft {
  id: string;
  target: string;
  content: string;
  reveal_when: string;
}

function MemoForm({ draft, onChange, onSave, onCancel }: {
  draft: MemoDraft;
  onChange: (d: MemoDraft) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="space-y-1.5 rounded-md border border-vt-accent bg-white/[0.03] p-2">
      <input className={inputCls} placeholder="目标（NPC/线索名，可选；留空为通用）" value={draft.target} onChange={(e) => onChange({ ...draft, target: e.target.value })} />
      <textarea className={inputCls + ' min-h-[56px] resize-y'} placeholder="暗线笔记内容" value={draft.content} onChange={(e) => onChange({ ...draft, content: e.target.value })} />
      <input className={inputCls} placeholder="揭示条件 reveal_when（可选）" value={draft.reveal_when} onChange={(e) => onChange({ ...draft, reveal_when: e.target.value })} />
      <div className="flex justify-end gap-2">
        <button className="rounded-md border border-white/10 px-2.5 py-1 text-[11px] text-vt-dim hover:text-vt" onClick={onCancel}>取消</button>
        <button className="rounded-md px-2.5 py-1 text-[11px] font-medium" style={{ background: 'var(--vt-accent)', color: '#0d0f14' }} onClick={onSave}>保存</button>
      </div>
    </div>
  );
}

const EMPTY_MEMOS: MemoNote[] = [];

export default function MemoTab() {
  const memos = useCampaignStore((s) => s.campaign?.memos ?? EMPTY_MEMOS);
  const upsert = useCampaignStore((s) => s.upsertMemo);
  const remove = useCampaignStore((s) => s.removeMemo);
  const [draft, setDraft] = useState<MemoDraft | null>(null);

  const groups = useMemo(() => {
    const m = new Map<string, MemoNote[]>();
    for (const note of memos) {
      const g = note.target?.trim() || '通用';
      if (!m.has(g)) m.set(g, []);
      m.get(g)!.push(note);
    }
    return [...m.entries()];
  }, [memos]);

  const save = (d: MemoDraft) => {
    const prev = memos.find((x) => x.id === d.id);
    const note: MemoNote = {
      id: d.id,
      target: d.target.trim() || undefined,
      content: d.content,
      reveal_when: d.reveal_when.trim() || undefined,
      createdAt: prev?.createdAt ?? Date.now(),
    };
    if (!note.content.trim()) return;
    upsert(note);
    setDraft(null);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-3 pt-3">
        <p className="text-[11px] italic text-vt-sys">此处内容均为主持人暗线，默认打码</p>
        <button
          className="flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 text-[11px] text-vt-dim hover:border-vt-accent hover:text-vt-accent"
          onClick={() => setDraft({ id: nanoid(8), target: '', content: '', reveal_when: '' })}
        >
          <Plus size={11} /> 新备忘
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-2">
        {draft && !memos.some((m) => m.id === draft.id) && (
          <div className="mb-2">
            <MemoForm draft={draft} onChange={setDraft} onSave={() => save(draft)} onCancel={() => setDraft(null)} />
          </div>
        )}
        {groups.length === 0 && !draft && <EmptyHint text="尚无备忘，AI 会通过 ktp_memo 写入暗线" />}
        {groups.map(([target, notes]) => (
          <section key={target} className="mb-3">
            <PanelSection title={target} />
            <ul className="space-y-1.5">
              {notes.map((m) =>
                draft?.id === m.id ? (
                  <li key={m.id}>
                    <MemoForm draft={draft} onChange={setDraft} onSave={() => save(draft)} onCancel={() => setDraft(null)} />
                  </li>
                ) : (
                  <li key={m.id} className="relative">
                    <Spoiler>
                      <div className="rounded-md border border-white/5 bg-white/[0.03] p-2">
                        <p className="text-[11px] leading-relaxed text-vt-dim">{m.content}</p>
                        {m.reveal_when && (
                          <p className="mt-1 text-[10px] italic text-vt-sys">揭示条件：{m.reveal_when}</p>
                        )}
                      </div>
                    </Spoiler>
                    <div className="absolute right-1 top-1 z-10 flex gap-1">
                      <button
                        className="rounded bg-black/40 p-0.5 text-vt-sys hover:text-vt-accent"
                        title="编辑"
                        onClick={() =>
                          setDraft({ id: m.id, target: m.target ?? '', content: m.content, reveal_when: m.reveal_when ?? '' })
                        }
                      >
                        <Pencil size={10} />
                      </button>
                      <button
                        className="rounded bg-black/40 p-0.5 text-vt-sys hover:text-[var(--vt-fail)]"
                        title="删除"
                        onClick={() => remove(m.id)}
                      >
                        <Trash2 size={10} />
                      </button>
                    </div>
                  </li>
                ),
              )}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

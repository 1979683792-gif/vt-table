/**
 * 人物 Tab：NPC 列表视图（卡片 + 好感度双色条 + 态度徽章 + 在场角标），
 * 详情展开（公开信息直接显示；secret 区默认防剧透遮罩，二次确认才显示）。NPC 增删改表单。
 */
import { useMemo, useState } from 'react';
import { Camera, ChevronDown, Pencil, Trash2, User, UserPlus } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { nanoid } from 'nanoid';
import { useCampaignStore } from '@/stores/campaignStore';
import { useUiStore } from '@/stores/uiStore';
import type { EmotionTag, NPC } from '@/types';
import { EmptyHint, Spoiler } from './shared';
import { ATTITUDE_COLORS, EMOTION_LABELS, makeAsset, readFileAsDataUrl } from './panelUtils';
import { useFilePicker } from './useFilePicker';

const inputCls =
  'w-full rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 text-xs text-vt placeholder:text-vt-sys focus:border-vt-accent focus:outline-none';

const EMOTION_KEYS = Object.keys(EMOTION_LABELS) as EmotionTag[];

/* ── 好感度双色条（-100 ~ 100，零点左右展开） ── */
function AffectionBar({ value }: { value: number }) {
  const v = Math.max(-100, Math.min(100, value));
  const positive = v >= 0;
  return (
    <div className="flex items-center gap-2">
      <div className="relative h-1.5 flex-1 rounded-full bg-white/[0.07]">
        <div className="absolute inset-y-0 left-1/2 w-px bg-white/20" />
        <motion.div
          className="absolute inset-y-0 rounded-full"
          style={{
            background: positive ? 'var(--vt-success)' : 'var(--vt-fail)',
            left: positive ? '50%' : `${50 - Math.abs(v) / 2}%`,
            width: `${Math.abs(v) / 2}%`,
          }}
          initial={false}
          animate={{
            left: positive ? '50%' : `${50 - Math.abs(v) / 2}%`,
            width: `${Math.abs(v) / 2}%`,
          }}
          transition={{ type: 'spring', stiffness: 140, damping: 22 }}
        />
      </div>
      <span className="font-dice w-8 shrink-0 text-right text-[10px] text-vt-dim">{v}</span>
    </div>
  );
}

/* ── NPC 表单 ── */
interface NpcDraft {
  id: string;
  name: string;
  occupation: string;
  location: string;
  appearance: string;
  personality: string;
  affection: string;
  emotion: EmotionTag;
  alive: boolean;
  motive: string;
  secrets: string; // 换行分隔
  fears: string;
  agenda: string;
  relations: string; // 每行：目标名|关系|数值
}

function toDraft(n: NPC): NpcDraft {
  return {
    id: n.id,
    name: n.name,
    occupation: n.publicInfo.occupation ?? '',
    location: n.publicInfo.location ?? '',
    appearance: n.publicInfo.appearance,
    personality: n.publicInfo.personality,
    affection: String(n.affection),
    emotion: n.emotion,
    alive: n.alive,
    motive: n.secret.motive,
    secrets: n.secret.secrets.join('\n'),
    fears: n.secret.fears.join('\n'),
    agenda: n.secret.agenda.join('\n'),
    relations: n.relations.map((r) => `${r.targetId}|${r.label}|${r.value}`).join('\n'),
  };
}

const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

function fromDraft(d: NpcDraft, prev?: NPC): NPC {
  const affection = Math.max(-100, Math.min(100, Number(d.affection) || 0));
  return {
    id: d.id,
    name: d.name.trim() || '未命名',
    avatar: prev?.avatar,
    publicInfo: {
      appearance: d.appearance,
      personality: d.personality,
      occupation: d.occupation || undefined,
      location: d.location || undefined,
    },
    secret: {
      motive: d.motive,
      secrets: lines(d.secrets),
      fears: lines(d.fears),
      agenda: lines(d.agenda),
    },
    affection,
    attitudeStage: prev?.attitudeStage ?? '中立', // upsertNpc 会按好感度重算
    relations: lines(d.relations).map((ln) => {
      const [targetId = '', label = '', value = '0'] = ln.split('|').map((x) => x.trim());
      return { targetId, label, value: Number(value) || 0 };
    }),
    emotion: d.emotion,
    alive: d.alive,
  };
}

function NpcForm({ draft, onChange, onSave, onCancel }: {
  draft: NpcDraft;
  onChange: (d: NpcDraft) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="space-y-1.5 rounded-md border border-vt-accent bg-white/[0.03] p-2">
      <div className="flex gap-1.5">
        <input className={inputCls} placeholder="名字" value={draft.name} onChange={(e) => onChange({ ...draft, name: e.target.value })} />
        <input className={inputCls + ' font-dice w-16 shrink-0'} placeholder="好感度" inputMode="numeric" value={draft.affection} onChange={(e) => onChange({ ...draft, affection: e.target.value })} />
      </div>
      <div className="flex gap-1.5">
        <input className={inputCls} placeholder="职业（可选）" value={draft.occupation} onChange={(e) => onChange({ ...draft, occupation: e.target.value })} />
        <input className={inputCls} placeholder="所在地（可选）" value={draft.location} onChange={(e) => onChange({ ...draft, location: e.target.value })} />
      </div>
      <textarea className={inputCls + ' min-h-[40px] resize-y'} placeholder="外貌" value={draft.appearance} onChange={(e) => onChange({ ...draft, appearance: e.target.value })} />
      <textarea className={inputCls + ' min-h-[40px] resize-y'} placeholder="性格" value={draft.personality} onChange={(e) => onChange({ ...draft, personality: e.target.value })} />
      <div className="flex items-center gap-2">
        <select className={inputCls + ' w-24'} value={draft.emotion} onChange={(e) => onChange({ ...draft, emotion: e.target.value as EmotionTag })}>
          {EMOTION_KEYS.map((k) => (
            <option key={k} value={k}>{EMOTION_LABELS[k]}</option>
          ))}
        </select>
        <label className="flex items-center gap-1 text-[11px] text-vt-dim">
          <input type="checkbox" checked={draft.alive} onChange={(e) => onChange({ ...draft, alive: e.target.checked })} />
          存活
        </label>
      </div>
      <p className="pt-1 text-[10px] tracking-widest text-vt-sys">—— 主持人情报（玩家侧默认打码）——</p>
      <textarea className={inputCls + ' min-h-[36px] resize-y'} placeholder="真实动机" value={draft.motive} onChange={(e) => onChange({ ...draft, motive: e.target.value })} />
      <textarea className={inputCls + ' min-h-[36px] resize-y'} placeholder="掌握的秘密/谎言（每行一条）" value={draft.secrets} onChange={(e) => onChange({ ...draft, secrets: e.target.value })} />
      <textarea className={inputCls + ' min-h-[36px] resize-y'} placeholder="恐惧与底线（每行一条）" value={draft.fears} onChange={(e) => onChange({ ...draft, fears: e.target.value })} />
      <textarea className={inputCls + ' min-h-[36px] resize-y'} placeholder="日程与打算（每行一条）" value={draft.agenda} onChange={(e) => onChange({ ...draft, agenda: e.target.value })} />
      <textarea className={inputCls + ' font-dice min-h-[36px] resize-y text-[10px]'} placeholder="关系（每行：目标名|关系|数值，可选）" value={draft.relations} onChange={(e) => onChange({ ...draft, relations: e.target.value })} />
      <div className="flex justify-end gap-2 pt-0.5">
        <button className="rounded-md border border-white/10 px-2.5 py-1 text-[11px] text-vt-dim hover:text-vt" onClick={onCancel}>取消</button>
        <button className="rounded-md px-2.5 py-1 text-[11px] font-medium" style={{ background: 'var(--vt-accent)', color: '#0d0f14' }} onClick={onSave}>保存</button>
      </div>
    </div>
  );
}

/* ── 单个 NPC 卡片 ── */
function NpcCard({ npc, present, onEdit, onRemove, allNpcs }: {
  npc: NPC;
  present: boolean;
  onEdit: () => void;
  onRemove: () => void;
  allNpcs: NPC[];
}) {
  const upsertNpc = useCampaignStore((s) => s.upsertNpc);
  const reducedMotion = useUiStore((s) => s.reducedMotion);
  const [expanded, setExpanded] = useState(false);
  const stageColor = ATTITUDE_COLORS[npc.attitudeStage] ?? '#6b675f';

  const picker = useFilePicker((file) => {
    void (async () => {
      const dataUrl = await readFileAsDataUrl(file);
      const st = useCampaignStore.getState();
      const cur = st.campaign;
      if (!cur) return;
      const next = structuredClone(cur);
      next.assets.push(makeAsset('avatar', dataUrl));
      await st.save(next);
      upsertNpc({ ...npc, avatar: dataUrl });
    })();
  });

  const nameOf = (id: string) => allNpcs.find((n) => n.id === id)?.name ?? id;
  const hasSecret =
    npc.secret.motive || npc.secret.secrets.length > 0 || npc.secret.fears.length > 0 || npc.secret.agenda.length > 0;

  return (
    <li className="rounded-md border border-white/5 bg-white/[0.03] p-2">
      <div className="flex items-start gap-2">
        {/* 头像（可上传，在场角标） */}
        <button className="group relative h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-white/5" onClick={picker.open} title="上传/替换头像">
          {npc.avatar ? (
            <img src={npc.avatar} alt={npc.name} className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-vt-sys"><User size={16} /></span>
          )}
          <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
            <Camera size={11} className="text-vt" />
          </span>
          {present && (
            <span
              className="absolute -right-0.5 -top-0.5 rounded-bl-md px-1 text-[8px] font-medium"
              style={{ background: 'var(--vt-accent)', color: '#0d0f14' }}
            >
              在场
            </span>
          )}
        </button>
        {picker.input}

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className={`truncate text-xs font-medium ${npc.alive ? 'text-vt' : 'text-vt-sys line-through'}`}>
              {npc.name}
            </span>
            <span
              className="shrink-0 rounded-full border px-1.5 text-[9px]"
              style={{ color: stageColor, borderColor: stageColor }}
            >
              {npc.attitudeStage}
            </span>
            <span className="shrink-0 text-[9px] text-vt-sys">{EMOTION_LABELS[npc.emotion] ?? npc.emotion}</span>
          </div>
          {(npc.publicInfo.occupation || npc.publicInfo.location) && (
            <p className="mt-0.5 truncate text-[10px] text-vt-sys">
              {[npc.publicInfo.occupation, npc.publicInfo.location].filter(Boolean).join(' · ')}
            </p>
          )}
          <div className="mt-1">
            <AffectionBar value={npc.affection} />
          </div>
        </div>

        <div className="flex shrink-0 flex-col gap-1">
          <button className="text-vt-sys hover:text-vt" onClick={() => setExpanded((v) => !v)} aria-label="展开详情">
            <motion.span className="block" animate={{ rotate: expanded ? 180 : 0 }} transition={{ duration: reducedMotion ? 0 : 0.2 }}>
              <ChevronDown size={12} />
            </motion.span>
          </button>
          <button className="text-vt-sys hover:text-vt-accent" onClick={onEdit} title="编辑"><Pencil size={11} /></button>
          <button className="text-vt-sys hover:text-[var(--vt-fail)]" onClick={onRemove} title="删除"><Trash2 size={11} /></button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.2 }}
            className="overflow-hidden"
          >
            <div className="mt-2 space-y-2 border-t border-white/5 pt-2 text-[11px] leading-relaxed">
              {npc.publicInfo.appearance && (
                <p className="text-vt-dim"><span className="text-vt-sys">外貌 · </span>{npc.publicInfo.appearance}</p>
              )}
              {npc.publicInfo.personality && (
                <p className="text-vt-dim"><span className="text-vt-sys">性格 · </span>{npc.publicInfo.personality}</p>
              )}
              {npc.relations.length > 0 && (
                <div>
                  <p className="text-vt-sys">关系</p>
                  <ul className="mt-0.5 space-y-0.5">
                    {npc.relations.map((r, i) => (
                      <li key={i} className="text-vt-dim">
                        {nameOf(r.targetId)} — {r.label}
                        <span className="font-dice text-[10px] text-vt-sys">（{r.value}）</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {hasSecret && (
                <Spoiler>
                  <div className="space-y-1 rounded-md bg-white/[0.02] p-2">
                    {npc.secret.motive && <p className="text-vt-dim"><span className="text-vt-sys">动机 · </span>{npc.secret.motive}</p>}
                    {npc.secret.secrets.length > 0 && (
                      <p className="text-vt-dim"><span className="text-vt-sys">秘密 · </span>{npc.secret.secrets.join('；')}</p>
                    )}
                    {npc.secret.fears.length > 0 && (
                      <p className="text-vt-dim"><span className="text-vt-sys">恐惧 · </span>{npc.secret.fears.join('；')}</p>
                    )}
                    {npc.secret.agenda.length > 0 && (
                      <p className="text-vt-dim"><span className="text-vt-sys">打算 · </span>{npc.secret.agenda.join('；')}</p>
                    )}
                  </div>
                </Spoiler>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}

const EMPTY_NPCS: NPC[] = [];
const EMPTY_VARS: Record<string, unknown> = {};

export default function NpcTab() {
  const npcs = useCampaignStore((s) => s.campaign?.npcs ?? EMPTY_NPCS);
  const variables = useCampaignStore((s) => s.campaign?.variables ?? EMPTY_VARS);
  const upsert = useCampaignStore((s) => s.upsertNpc);
  const remove = useCampaignStore((s) => s.removeNpc);
  const [draft, setDraft] = useState<NpcDraft | null>(null);

  const presentNames = useMemo(() => {
    const raw = variables['present_npcs'];
    return new Set(Array.isArray(raw) ? raw.map(String) : []);
  }, [variables]);

  const sorted = useMemo(
    () =>
      npcs.slice().sort((a, b) => {
        const pa = presentNames.has(a.name) ? 0 : 1;
        const pb = presentNames.has(b.name) ? 0 : 1;
        return pa - pb || b.affection - a.affection;
      }),
    [npcs, presentNames],
  );

  const startNew = () =>
    setDraft({
      id: nanoid(8),
      name: '',
      occupation: '',
      location: '',
      appearance: '',
      personality: '',
      affection: '0',
      emotion: 'calm',
      alive: true,
      motive: '',
      secrets: '',
      fears: '',
      agenda: '',
      relations: '',
    });

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-3 pt-3">
        <p className="text-[11px] text-vt-sys">{npcs.length} 位人物{presentNames.size > 0 && ` · ${presentNames.size} 位在场`}</p>
        <button
          className="flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 text-[11px] text-vt-dim hover:border-vt-accent hover:text-vt-accent"
          onClick={startNew}
        >
          <UserPlus size={11} /> 新人物
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-2">
        {draft && !npcs.some((n) => n.id === draft.id) && (
          <div className="mb-2">
            <NpcForm draft={draft} onChange={setDraft} onSave={() => { upsert(fromDraft(draft)); setDraft(null); }} onCancel={() => setDraft(null)} />
          </div>
        )}
        {sorted.length === 0 && !draft && <EmptyHint text="尚无 NPC，可在开局向导生成或手动新建" />}
        <ul className="space-y-1.5">
          {sorted.map((n) =>
            draft?.id === n.id ? (
              <li key={n.id}>
                <NpcForm
                  draft={draft}
                  onChange={setDraft}
                  onSave={() => { upsert(fromDraft(draft, n)); setDraft(null); }}
                  onCancel={() => setDraft(null)}
                />
              </li>
            ) : (
              <NpcCard
                key={n.id}
                npc={n}
                allNpcs={npcs}
                present={presentNames.has(n.name)}
                onEdit={() => setDraft(toDraft(n))}
                onRemove={() => remove(n.id)}
              />
            ),
          )}
        </ul>
      </div>
    </div>
  );
}

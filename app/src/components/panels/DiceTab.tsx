/**
 * 骰子 Tab：diceStore 日志表（时间/用途/表达式/结果/明暗），暗骰打码可手动揭晓；
 * 「缺图清单」小区：未命中背景检索键 + 上传补图（写 campaign.assets 并绑定检索键，assets 项带 bgKey 即入检索）。
 */
import { useMemo, useState } from 'react';
import { Eye, ImagePlus, Trash2 } from 'lucide-react';
import { format } from 'date-fns';
import { nanoid } from 'nanoid';
import { useDiceStore } from '@/stores/diceStore';
import { useCampaignStore } from '@/stores/campaignStore';
import { LEVEL_LABEL } from '@/engine/dice';
import type { AssetRef } from '@/types';
import { EmptyHint, PanelSection } from './shared';
import { readFileAsDataUrl } from './panelUtils';
import { useFilePicker } from './useFilePicker';

const LEVEL_COLORS: Record<string, string> = {
  critical: '#c9a86a',
  extreme: '#7fa77b',
  hard: '#7fa77b',
  success: '#7fa77b',
  fail: '#b0544f',
  fumble: '#8f2f2b',
};

/** variables.missing_bgs 宽容解析：字符串数组或 {key/queryKey} 对象数组 */
function parseMissingBgs(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((x) => {
      if (typeof x === 'string') return x;
      if (x && typeof x === 'object') {
        const o = x as Record<string, unknown>;
        return String(o.queryKey ?? o.key ?? '');
      }
      return '';
    })
    .filter(Boolean);
}

function MissingBgRow({ bgKey }: { bgKey: string }) {
  const [done, setDone] = useState(false);
  const picker = useFilePicker((file) => {
    void (async () => {
      const st = useCampaignStore.getState();
      const cur = st.campaign;
      if (!cur) return;
      const dataUrl = await readFileAsDataUrl(file);
      const next = structuredClone(cur);
      // 与 scene 模块约定：assets 项带 bgKey 字段即入检索（AssetRef 之外的扩展字段）
      const asset = {
        id: nanoid(8),
        kind: 'bg',
        dataUrl,
        tags: { location: bgKey },
        bgKey,
      } as unknown as AssetRef;
      next.assets.push(asset);
      const rest = parseMissingBgs(next.variables['missing_bgs']).filter((k) => k !== bgKey);
      next.variables = { ...next.variables, missing_bgs: rest };
      await st.save(next);
      setDone(true);
    })();
  });

  if (done) return null;
  return (
    <li className="flex items-center gap-2 rounded-md border border-white/5 bg-white/[0.03] px-2 py-1">
      <span className="font-dice min-w-0 flex-1 truncate text-[10px] text-vt-dim">{bgKey}</span>
      <button
        className="flex shrink-0 items-center gap-1 rounded border border-white/10 px-1.5 py-0.5 text-[10px] text-vt-dim hover:border-vt-accent hover:text-vt-accent"
        onClick={picker.open}
      >
        <ImagePlus size={10} />
        上传补图
      </button>
      {picker.input}
    </li>
  );
}

const EMPTY_VARS: Record<string, unknown> = {};

export default function DiceTab() {
  const logs = useDiceStore((s) => s.logs);
  const reveal = useDiceStore((s) => s.reveal);
  const clearLogs = useDiceStore((s) => s.clearLogs);
  const variables = useCampaignStore((s) => s.campaign?.variables ?? EMPTY_VARS);

  const reversed = useMemo(() => logs.slice().reverse(), [logs]);
  const missingBgs = useMemo(() => parseMissingBgs(variables['missing_bgs']), [variables]);

  return (
    <div className="h-full overflow-y-auto px-3 pb-3 pt-3">
      <div className="mb-2 flex items-center justify-between">
        <PanelSection title="骰 子 日 志" />
        {logs.length > 0 && (
          <button
            className="mb-2 flex items-center gap-1 text-[10px] text-vt-sys hover:text-[var(--vt-fail)]"
            onClick={() => void clearLogs()}
          >
            <Trash2 size={10} /> 清空
          </button>
        )}
      </div>

      {reversed.length === 0 ? (
        <EmptyHint text="尚无掷骰记录" />
      ) : (
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="text-[9px] tracking-wider text-vt-sys">
              <th className="pb-1 font-normal">时间</th>
              <th className="pb-1 font-normal">用途</th>
              <th className="pb-1 font-normal">表达式</th>
              <th className="pb-1 text-right font-normal">结果</th>
              <th className="pb-1 text-right font-normal">明/暗</th>
            </tr>
          </thead>
          <tbody>
            {reversed.map((l) => {
              const masked = l.mode === 'hidden' && !l.revealed;
              return (
                <tr key={l.id} className="border-t border-white/5 text-[11px]">
                  <td className="font-dice py-1 pr-1 text-vt-sys">{format(l.time, 'HH:mm')}</td>
                  <td className="max-w-[5.5rem] truncate py-1 pr-1 text-vt-dim" title={l.label}>
                    {l.label}
                  </td>
                  <td className="font-dice py-1 pr-1 text-vt-dim">{l.expr}</td>
                  <td className="py-1 pr-1 text-right">
                    {masked ? (
                      <button
                        className="inline-flex items-center gap-1 rounded border border-white/10 px-1 font-dice text-[10px] text-vt-sys hover:border-vt-accent hover:text-vt-accent"
                        onClick={() => reveal(l.id)}
                        title="揭晓暗骰"
                      >
                        <Eye size={9} /> 揭晓
                      </button>
                    ) : (
                      <span className="font-dice text-vt">
                        {l.total}
                        {l.level && (
                          <span className="ml-1 text-[9px]" style={{ color: LEVEL_COLORS[l.level] }}>
                            {LEVEL_LABEL[l.level]}
                          </span>
                        )}
                      </span>
                    )}
                  </td>
                  <td className="py-1 text-right text-[10px]">
                    {l.mode === 'open' ? (
                      <span className="text-vt-sys">明</span>
                    ) : (
                      <span style={{ color: 'var(--vt-warn)' }}>暗</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {/* 缺图清单（spec.md 7.8.2） */}
      {missingBgs.length > 0 && (
        <div className="mt-5">
          <PanelSection title="缺 图 清 单" />
          <p className="mb-1.5 text-[10px] italic text-vt-sys">以下场景未命中背景图库，可上传自定义图补入检索</p>
          <ul className="space-y-1">
            {missingBgs.map((k) => (
              <MissingBgRow key={k} bgKey={k} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

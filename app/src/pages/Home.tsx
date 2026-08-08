import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Plus, Upload, Trash2, Clock, BookOpen } from 'lucide-react';
import { db, importCampaign, deleteCampaignData } from '@/stores/db';
import { useCampaignStore } from '@/stores/campaignStore';
import { isScenarioPack } from '@/utils/scenarioPack';
import type { Campaign } from '@/types';

const RULE_LABEL: Record<string, string> = {
  coc7: 'COC 7版',
  dnd5e: 'DND 5e',
  bloodmage: '血族法师',
  custom: '自定义规则',
};

function formatTime(ts?: number): string {
  if (!ts) return '尚未开始';
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export default function Home() {
  const navigate = useNavigate();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const rows = await db.campaigns.orderBy('lastPlayedAt').reverse().toArray();
    setCampaigns(rows);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleImportFile = async (file: File) => {
    setError(null);
    try {
      const text = await file.text();
      let bundle: unknown;
      try {
        bundle = JSON.parse(text);
      } catch {
        throw new Error('文件不是合法的 JSON');
      }
      if (isScenarioPack(bundle)) {
        // 剧本包：暂存后走向导（第①步预选包内规则可改，第③步自动载入预览）
        sessionStorage.setItem('ct-staged-pack', text);
        navigate('/wizard');
        return;
      }
      await importCampaign(bundle);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : '导入失败');
    }
  };

  const handleDelete = async (c: Campaign) => {
    if (!window.confirm(`确定删除战役「${c.name}」？此操作不可撤销。`)) return;
    await deleteCampaignData(c.id);
    await refresh();
  };

  return (
    <div className="relative min-h-[100dvh] overflow-hidden">
      {/* 默认渐变背景 */}
      <div
        className="absolute inset-0 -z-10"
        style={{
          background:
            'radial-gradient(ellipse at 50% 20%, rgba(74,64,45,0.55), transparent 55%), radial-gradient(ellipse at 80% 90%, rgba(30,40,60,0.6), transparent 60%), linear-gradient(180deg, #0d0f14, #12151d 55%, #0d0f14)',
        }}
        aria-hidden
      />
      <div className="mx-auto max-w-5xl px-6 py-16">
        <header className="mb-12 text-center">
          <h1 className="font-serif-sc text-4xl font-semibold tracking-wide text-vt">
            帷幕 Table
          </h1>
          <p className="mt-3 text-sm text-vt-dim">
            左边是角色，中间是故事，右边是整个世界。
          </p>
        </header>

        <div className="mb-6 flex items-center justify-center gap-4">
          <button
            onClick={() => navigate('/wizard')}
            className="glass-panel-accent flex items-center gap-2 px-5 py-2.5 text-sm text-vt-accent transition-colors hover:bg-vt-accent-soft"
          >
            <Plus size={16} />
            新战役
          </button>
          <button
            onClick={() => fileRef.current?.click()}
            className="glass-panel flex items-center gap-2 px-5 py-2.5 text-sm text-vt-dim transition-colors hover:text-vt"
          >
            <Upload size={16} />
            导入整档 / 剧本包
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportFile(f);
              e.target.value = '';
            }}
          />
        </div>
        <p className="mb-6 -mt-3 text-center text-[11px] text-vt-sys">
          支持帷幕整档 JSON 与 AI 生成的剧本包（format: curtain-scenario-pack）——剧本包将带入开局向导。
        </p>

        {error && (
          <p className="mb-6 text-center text-sm" style={{ color: 'var(--vt-fail)' }}>
            导入失败:{error}
          </p>
        )}

        {campaigns.length === 0 ? (
          <div className="glass-panel mx-auto max-w-md p-10 text-center">
            <BookOpen className="mx-auto mb-4 text-vt-sys" size={32} />
            <p className="text-sm text-vt-dim">还没有任何战役。</p>
            <p className="mt-1 text-xs text-vt-sys italic">
              点击「新战役」开启你的第一场冒险。
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {campaigns.map((c) => (
              <div
                key={c.id}
                className="glass-panel group relative cursor-pointer p-5 transition-all hover:border-vt-accent"
                onClick={() => {
                  void (async () => {
                    const ok = await useCampaignStore.getState().load(c.id);
                    if (ok) navigate('/table');
                  })();
                }}
              >
                <h2 className="font-serif-sc text-lg text-vt">{c.name}</h2>
                <p className="mt-1 text-xs text-vt-accent">
                  {RULE_LABEL[c.ruleSystem] ?? c.ruleSystem}
                </p>
                <p className="mt-3 flex items-center gap-1.5 text-xs text-vt-sys">
                  <Clock size={12} />
                  {formatTime(c.lastPlayedAt ?? c.createdAt)}
                </p>
                {c.scene?.location && (
                  <p className="mt-1 truncate text-xs text-vt-dim italic">
                    {c.scene.location}
                  </p>
                )}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDelete(c);
                  }}
                  className="absolute right-3 top-3 rounded-md p-1.5 text-vt-sys opacity-0 transition-opacity hover:text-vt group-hover:opacity-100"
                  title="删除战役"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

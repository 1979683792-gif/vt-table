/**
 * 设置抽屉（design.md 第 7.4 节 / relay.md 第 6 节）：
 * 动效降级、调试模式、天气粒子、回复长度、近 N 楼数、字符预算；
 * 提示词层只读预览（GM_GUIDELINES + assemble 11 层说明，relay.md：提示词管理器不做，仅只读）。
 */
import { useState } from 'react';
import { Settings, PlugZap } from 'lucide-react';
import { useUiStore } from '@/stores/uiStore';
import { useApiPrefs } from '@/data/apiPrefs';
import { testConnection } from '@/utils/apiClient';
import {
  useScenePrefs,
  DEFAULT_CHAR_BUDGET,
  DEFAULT_WARN_CHARS,
  DEFAULT_WARN_FLOORS,
} from '@/data/scenePrefs';
import { GM_GUIDELINES } from '@/prompt/assemble';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  SheetDescription,
} from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';

/** assemble() 11 层说明（spec.md 第 9 章，只读预览） */
const PROMPT_LAYERS: { name: string; budget: string; desc: string }[] = [
  { name: '1 · 主持人准则', budget: '8%（不截断）', desc: 'GM_GUIDELINES：六条最高行为准则 + KTP 协议格式说明，常驻最高优先级。' },
  { name: '2 · 战役基调', budget: '4%', desc: '战役名、规则系统与一句话世界观/叙事偏好（campaign.tone）。' },
  { name: '3 · 世界书', budget: '20%', desc: '常驻条目必含；关键词条目在近 4 楼 + 本次输入命中后按概率掷入，按 priority 排序，超预算丢弃低优先级。' },
  { name: '4 · 当前场景', budget: '4%', desc: '地点/时间/时段/天气/氛围/光线/在场 NPC（来自 ktp_scene 写入的 scene）。' },
  { name: '5 · 玩家角色卡', budget: '8%', desc: '姓名、背景、属性、技能、资源、物品、状态效果。' },
  { name: '6 · NPC 情报', budget: '12%', desc: '在场 NPC 全量卡（含 secret 私密信息）+ 被提及 NPC 简档。' },
  { name: '7 · 任务与线索', budget: '6%', desc: '进行中任务（含里程碑）与已获得线索清单。' },
  { name: '8 · ST 备忘录', budget: '8%', desc: 'ktp_memo 暗线笔记全文回注（玩家不可见）。' },
  { name: '9 · 长期记忆', budget: '10%', desc: '滚动摘要 campaign.summary。' },
  { name: '10 · 近期对话', budget: '余量', desc: '近 N 楼原文 + 判定结果回执（ktp_result），从最旧楼层开始丢弃直至预算耗尽。' },
  { name: '11 · 输出指令', budget: '2%', desc: '要求「故事正文 + 末尾 KTP 协议块」的格式与期望回复长度。' },
];

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <div className="min-w-0">
        <div className="text-sm text-vt">{label}</div>
        {hint && <div className="mt-0.5 text-[11px] text-vt-sys">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/* ── API 接入区（外接 OpenAI 兼容 API 游玩模式） ── */

function ApiSection() {
  const enabled = useApiPrefs((s) => s.enabled);
  const setEnabled = useApiPrefs((s) => s.setEnabled);
  const baseUrl = useApiPrefs((s) => s.baseUrl);
  const setBaseUrl = useApiPrefs((s) => s.setBaseUrl);
  const apiKey = useApiPrefs((s) => s.apiKey);
  const setApiKey = useApiPrefs((s) => s.setApiKey);
  const model = useApiPrefs((s) => s.model);
  const setModel = useApiPrefs((s) => s.setModel);
  const thinking = useApiPrefs((s) => s.thinking);
  const setThinking = useApiPrefs((s) => s.setThinking);
  const contextScale = useApiPrefs((s) => s.contextScale);
  const setContextScale = useApiPrefs((s) => s.setContextScale);
  const autoSummary = useApiPrefs((s) => s.autoSummary);
  const setAutoSummary = useApiPrefs((s) => s.setAutoSummary);
  const summaryRoundLimit = useApiPrefs((s) => s.summaryRoundLimit);
  const setSummaryRoundLimit = useApiPrefs((s) => s.setSummaryRoundLimit);
  const summaryTokenLimit = useApiPrefs((s) => s.summaryTokenLimit);
  const setSummaryTokenLimit = useApiPrefs((s) => s.setSummaryTokenLimit);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  const runTest = async () => {
    setTesting(true);
    setTestResult(null);
    const r = await testConnection({ baseUrl, apiKey, model, thinking });
    setTestResult(r.ok ? '连接成功，API 可用。' : r.error);
    setTesting(false);
  };

  /** 服务商快捷预设：只填 baseUrl 与 model，不动 apiKey/enabled */
  const applyPreset = (preset: { baseUrl: string; model: string }) => {
    setBaseUrl(preset.baseUrl);
    setModel(preset.model);
  };
  const presetBtnCls =
    'rounded border border-vt-accent px-2 py-0.5 text-[11px] text-vt-accent transition-colors hover:bg-vt-accent-soft';

  return (
    <div className="mt-4 border-t border-vt-accent pt-3">
      <div className="mb-1 flex items-center gap-1.5 text-sm text-vt">
        <PlugZap size={14} className="text-vt-accent" />
        API 接入
      </div>
      <p className="mb-1 text-[11px] leading-relaxed text-vt-sys">
        启用后直接用 OpenAI 兼容 API（如 Moonshot/Kimi API）游玩，不再手动复制粘贴。
      </p>
      <Row label="启用 API 直连" hint="关闭则回到联动粘贴模式">
        <Switch checked={enabled} onCheckedChange={setEnabled} />
      </Row>
      <div className="flex items-center justify-end gap-2 pt-1 pb-0.5">
        <button
          className={presetBtnCls}
          onClick={() => applyPreset({ baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' })}
        >
          Kimi / Moonshot
        </button>
        <button
          className={presetBtnCls}
          onClick={() => applyPreset({ baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-v4-pro' })}
        >
          DeepSeek
        </button>
      </div>
      <Row label="Base URL" hint="OpenAI 兼容接口根地址">
        <Input
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
          placeholder="https://api.moonshot.cn/v1"
          className="h-8 w-52 border-vt-accent bg-transparent text-right text-xs text-vt"
        />
      </Row>
      <Row label="API Key" hint="仅存本地浏览器，不会上传">
        <Input
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder="sk-…"
          className="h-8 w-52 border-vt-accent bg-transparent text-right text-xs text-vt"
        />
      </Row>
      <Row
        label="模型名"
        hint="DeepSeek 现役：deepseek-v4-pro / deepseek-v4-flash（旧名 deepseek-chat 已停用）；Moonshot：moonshot-v1-8k / 32k / 128k，长团建议 32k 以上。"
      >
        <Input
          list="api-model-candidates"
          value={model}
          onChange={(e) => setModel(e.target.value)}
          placeholder="moonshot-v1-8k"
          className="h-8 w-52 border-vt-accent bg-transparent text-right text-xs text-vt"
        />
        <datalist id="api-model-candidates">
          <option value="deepseek-v4-pro" />
          <option value="deepseek-v4-flash" />
          <option value="moonshot-v1-8k" />
          <option value="moonshot-v1-32k" />
          <option value="moonshot-v1-128k" />
        </datalist>
      </Row>
      <Row
        label="思考模式"
        hint="DeepSeek V4 默认开启思考模式：更聪明但更慢更贵；粘贴/直传模式不需要思考时可关闭节省 token。"
      >
        <select
          value={thinking}
          onChange={(e) => setThinking(e.target.value as 'default' | 'enabled' | 'disabled')}
          className="h-8 w-52 rounded border border-vt-accent bg-transparent px-2 text-right text-xs text-vt [&>option]:bg-[var(--vt-base)]"
        >
          <option value="default">默认（不传递）</option>
          <option value="enabled">开启</option>
          <option value="disabled">关闭</option>
        </select>
      </Row>
      <Row
        label="上下文规模"
        hint="控制每轮发送的历史对话长度；DeepSeek 前缀缓存下 system 部分花费很低，历史是大头。"
      >
        <select
          value={contextScale}
          onChange={(e) => setContextScale(e.target.value as 'saver' | 'standard' | 'roomy')}
          className="h-8 w-52 rounded border border-vt-accent bg-transparent px-2 text-right text-xs text-vt [&>option]:bg-[var(--vt-base)]"
        >
          <option value="saver">省流 ≈ 六折 · 更便宜</option>
          <option value="standard">标准</option>
          <option value="roomy">充裕 ≈ 1.5 倍 · 记得更多</option>
        </select>
      </Row>
      <Row label="自动摘要" hint="每 N 轮或上下文超阈值时，自动整理剧情为长期记忆并清理历史">
        <Switch checked={autoSummary} onCheckedChange={setAutoSummary} />
      </Row>
      <Row label="摘要轮次上限" hint="距上次摘要满 N 轮即自动整理（默认 15）">
        <Input
          type="number"
          min={1}
          value={summaryRoundLimit}
          onChange={(e) => setSummaryRoundLimit(Number(e.target.value))}
          className="h-7 w-20 border-vt-accent bg-transparent text-right text-xs text-vt"
        />
      </Row>
      <Row label="摘要 token 阈值" hint="上轮注入估算 token 达到即自动整理（默认 8000）">
        <Input
          type="number"
          min={500}
          step={500}
          value={summaryTokenLimit}
          onChange={(e) => setSummaryTokenLimit(Number(e.target.value))}
          className="h-7 w-20 border-vt-accent bg-transparent text-right text-xs text-vt"
        />
      </Row>
      <div className="flex items-center justify-between gap-3 py-2.5">
        <div className="min-w-0 flex-1 text-[11px] leading-snug text-vt-sys">
          {testResult && (
            <span className={testResult === '连接成功，API 可用。' ? 'text-[#6ac9a0]' : 'text-[var(--vt-fail)]'}>
              {testResult}
            </span>
          )}
        </div>
        <button
          className="shrink-0 rounded border border-vt-accent px-3 py-1 text-xs text-vt-accent transition-colors hover:bg-vt-accent-soft disabled:opacity-40"
          disabled={testing || !apiKey || !baseUrl || !model}
          onClick={() => void runTest()}
        >
          {testing ? '测试中…' : '测试连接'}
        </button>
      </div>
    </div>
  );
}

export default function SettingsDrawer() {
  const reducedMotion = useUiStore((s) => s.reducedMotion);
  const setReducedMotion = useUiStore((s) => s.setReducedMotion);
  const debugMode = useUiStore((s) => s.debugMode);
  const setDebugMode = useUiStore((s) => s.setDebugMode);
  const replyLength = useUiStore((s) => s.replyLength);
  const setReplyLength = useUiStore((s) => s.setReplyLength);
  const recentFloors = useUiStore((s) => s.recentFloors);
  const setRecentFloors = useUiStore((s) => s.setRecentFloors);
  const weatherFx = useScenePrefs((s) => s.weatherFx);
  const setWeatherFx = useScenePrefs((s) => s.setWeatherFx);
  const charBudget = useScenePrefs((s) => s.charBudget);
  const setCharBudget = useScenePrefs((s) => s.setCharBudget);
  const warnChars = useScenePrefs((s) => s.warnChars);
  const setWarnChars = useScenePrefs((s) => s.setWarnChars);
  const warnFloors = useScenePrefs((s) => s.warnFloors);
  const setWarnFloors = useScenePrefs((s) => s.setWarnFloors);

  return (
    <Sheet>
      <SheetTrigger asChild>
        <button className="rounded-md p-2 text-vt-dim transition-colors hover:text-vt" title="设置" aria-label="设置">
          <Settings size={16} />
        </button>
      </SheetTrigger>
      <SheetContent className="glass-panel w-[340px] border-l border-vt-accent p-0 sm:w-[400px]">
        <SheetHeader className="border-b border-vt-accent px-5 py-4">
          <SheetTitle className="font-serif-sc text-vt">设置</SheetTitle>
          <SheetDescription className="text-xs text-vt-sys">
            动效与提示词参数；提示词层仅只读预览。
          </SheetDescription>
        </SheetHeader>
        <ScrollArea className="h-[calc(100dvh-96px)] px-5 py-2">
          <Row label="动效降级" hint="关闭背景淡入/推镜/粒子，全部静态">
            <Switch checked={reducedMotion} onCheckedChange={setReducedMotion} />
          </Row>
          <Row label="调试模式" hint="显示协议原文与解析细节">
            <Switch checked={debugMode} onCheckedChange={setDebugMode} />
          </Row>
          <Row label="天气粒子" hint="雨/雪/雾 Canvas 叠加层">
            <Switch checked={weatherFx} onCheckedChange={setWeatherFx} />
          </Row>
          <Row label="期望回复长度" hint="注入输出指令层，如 300~600 字">
            <Input
              value={replyLength}
              onChange={(e) => setReplyLength(e.target.value)}
              className="h-8 w-32 border-vt-accent bg-transparent text-right text-sm text-vt"
            />
          </Row>
          <Row label="近 N 楼数" hint="组装时携带的最近楼层数（1~100）">
            <Input
              type="number"
              min={1}
              max={100}
              value={recentFloors}
              onChange={(e) => setRecentFloors(Number(e.target.value) || 20)}
              className="h-8 w-24 border-vt-accent bg-transparent text-right font-dice text-sm text-vt"
            />
          </Row>
          <div className="py-2.5">
            <div className="flex items-center justify-between">
              <div className="text-sm text-vt">字符预算</div>
              <div className="font-dice text-sm text-vt-accent">{charBudget.toLocaleString()}</div>
            </div>
            <div className="mt-0.5 text-[11px] text-vt-sys">
              单次组装提示词的总字符上限（默认 {DEFAULT_CHAR_BUDGET.toLocaleString()}）
            </div>
            <Slider
              className="mt-3"
              min={4000}
              max={24000}
              step={500}
              value={[charBudget]}
              onValueChange={([v]) => setCharBudget(v)}
            />
          </div>
          <div className="py-2.5">
            <div className="flex items-center justify-between">
              <div className="text-sm text-vt">提示词字数提醒阈值</div>
              <div className="font-dice text-sm text-vt-accent">{warnChars.toLocaleString()}</div>
            </div>
            <div className="mt-0.5 text-[11px] text-vt-sys">
              本轮组装超过该字数时提醒换对话（默认 {DEFAULT_WARN_CHARS.toLocaleString()}
              ）。轻量模式下字数增长大幅放缓，楼层数为主要参考
            </div>
            <Slider
              className="mt-3"
              min={4000}
              max={20000}
              step={500}
              value={[warnChars]}
              onValueChange={([v]) => setWarnChars(v)}
            />
          </div>
          <Row label="换对话楼层提醒" hint={`本段对话推进超过该楼层数时提醒（默认 ${DEFAULT_WARN_FLOORS}）。轻量模式下字数增长大幅放缓，楼层数为主要参考`}>
            <Input
              type="number"
              min={5}
              max={500}
              value={warnFloors}
              onChange={(e) => setWarnFloors(Number(e.target.value) || DEFAULT_WARN_FLOORS)}
              className="h-8 w-24 border-vt-accent bg-transparent text-right font-dice text-sm text-vt"
            />
          </Row>

          <ApiSection />

          <div className="mt-4 border-t border-vt-accent pt-3">
            <div className="mb-2 text-sm text-vt">提示词层（只读预览）</div>
            <Accordion type="single" collapsible>
              <AccordionItem value="guidelines" className="border-vt-accent">
                <AccordionTrigger className="py-2 text-xs text-vt-accent hover:no-underline">
                  主持人准则 GM_GUIDELINES（全文）
                </AccordionTrigger>
                <AccordionContent>
                  <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-md bg-black/30 p-3 text-[11px] leading-relaxed text-vt-dim">
                    {GM_GUIDELINES}
                  </pre>
                </AccordionContent>
              </AccordionItem>
              {PROMPT_LAYERS.map((l) => (
                <AccordionItem key={l.name} value={l.name} className="border-vt-accent">
                  <AccordionTrigger className="py-2 text-xs text-vt-dim hover:no-underline">
                    <span className="flex w-full items-center justify-between pr-2">
                      <span>{l.name}</span>
                      <span className="font-dice text-[10px] text-vt-sys">{l.budget}</span>
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="text-[11px] leading-relaxed text-vt-sys">
                    {l.desc}
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}

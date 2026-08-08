/**
 * relay 主循环粘合层测试：粘回解析 → 状态应用 → 消息流；swipe 分支回滚重放。
 * Dexie 全部打桩（node 环境无 indexedDB）。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { StateSnapshot } from '@/types';
import { db } from '@/stores/db';
import { useCampaignStore, newCampaign } from '@/stores/campaignStore';
import { useChatStore } from '@/stores/chatStore';
import { useDiceStore } from '@/stores/diceStore';
import {
  MK,
  handleAiReply,
  switchSwipe,
  sendPlayerInput,
  sendPlayerInputViaApi,
  sendCheckReceiptViaApi,
  resolvePendingCheck,
  regenerate,
  execSlash,
  transformForAssemble,
  decideSendMode,
  decideApiInjectMode,
  performAutoSummary,
  shouldAutoSummary,
} from './relay';
import { useApiPrefs } from '@/data/apiPrefs';
import { useRelayStore } from './relayStore';
import { useUiStore } from '@/stores/uiStore';
import { performBloodPower, performCastSpell, performSkillRoll, skillRollSpec } from '@/components/panels/CharacterSheet';
import { spellByName } from '@/data/spells';
import { bloodPowerByName } from '@/data/bloodPowers';

let snapshots: StateSnapshot[];

function stubDb() {
  snapshots = [];
  vi.spyOn(db.messages, 'put').mockResolvedValue('' as never);
  vi.spyOn(db.messages, 'bulkDelete').mockResolvedValue(undefined as never);
  vi.spyOn(db.campaigns, 'put').mockResolvedValue('' as never);
  vi.spyOn(db.diceLogs, 'put').mockResolvedValue('' as never);
  vi.spyOn(db.snapshots, 'put').mockImplementation(
    (async (s: StateSnapshot) => {
      snapshots.push(s);
      return s.id;
    }) as never,
  );
  vi.spyOn(db.snapshots, 'get').mockImplementation(
    (async (id: string) => snapshots.find((s) => s.id === id)) as never,
  );
  vi.spyOn(db.snapshots, 'where').mockImplementation(
    () =>
      ({
        equals: () => ({
          filter: (fn: (s: StateSnapshot) => boolean) => ({
            last: async () => snapshots.filter(fn).at(-1),
          }),
          and: () => ({ delete: async () => 0 }),
        }),
      }) as never,
  );
}

function resetStores() {
  const c = newCampaign('测试模组', 'coc7');
  c.pc.resources = [{ key: 'san', label: 'SAN', cur: 50, max: 50, style: 'bar' }];
  c.worldbook = [
    {
      id: 'wb1',
      name: '教堂的历史',
      enabled: true,
      trigger: 'keyword',
      keywords: ['教堂'],
      probability: 100,
      priority: 50,
      depth: 4,
      content: '废弃教堂建于 1840 年。',
    },
  ];
  useCampaignStore.setState({ campaign: c });
  useChatStore.setState({ campaignId: c.id, messages: [] });
  useDiceStore.setState({ campaignId: c.id, logs: [] });
  useRelayStore.setState({
    pendingResults: [],
    pendingActions: [],
    forcedRecall: [],
    outbox: null,
    awaitingReply: false,
    apiLoading: false,
    pasteOpen: false,
    sendModeOverride: null,
    prefill: null,
    branches: {},
    pendingChecks: [],
    pendingStateOps: [],
    lastApiStats: null,
    apiTokensTotal: 0,
    summarizing: false,
  });
  useApiPrefs.setState({
    enabled: false,
    autoSummary: true,
    summaryRoundLimit: 15,
    summaryTokenLimit: 8000,
  });
  useUiStore.setState({ scenePhase: 'daily' });
}

/** mock  fetch：依次返回 replies 中的 assistant 文本 */
function stubFetch(replies: string[]) {
  const queue = replies.slice();
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    const content = queue.shift() ?? '（空回复）';
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content } }] }),
      text: async () => '',
    } as Response;
  });
}

/** 解析第 n 次 fetch 调用的请求体 */
function fetchBody(spy: ReturnType<typeof stubFetch>, n: number) {
  return JSON.parse(
    (spy.mock.calls[n] as unknown as [string, RequestInit])[1].body as string,
  ) as { messages: { role: string; content: string }[]; max_tokens?: number };
}

const OPEN_ROLL_REPLY = `你举枪瞄准哨亭方向。
\`\`\`ktp_roll
checks:
  - label: 射击
    rule: coc7
    expr: d100
    target: 60
    mode: open
\`\`\``;

const san = () =>
  useCampaignStore.getState().campaign?.pc.resources.find((r) => r.key === 'san')?.cur;

describe('relay 主循环', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    stubDb();
    resetStores();
  });

  it('粘回回复：剥离协议块、应用 state/scene、判定卡、回执、快照', async () => {
    useRelayStore.getState().setOutbox({ text: 'x', chars: 1, worldbookHits: ['教堂的历史'], at: 1 });
    const raw = `你推开教堂大门，灰尘扑面而来。
\`\`\`ktp_scene
location: 废弃教堂
time: "1877-11-03 23:40"
mood: dread
\`\`\`
\`\`\`ktp_state
ops:
  - op: add
    path: pc.san
    value: -3
    reason: 目睹祭坛上的血迹
\`\`\`
\`\`\`ktp_roll
checks:
  - label: 侦查祭坛
    rule: coc7
    expr: d100
    target: 55
    mode: open
\`\`\``;
    await handleAiReply(raw);

    const msgs = useChatStore.getState().messages;
    const assistant = msgs.find((m) => m.role === 'assistant');
    expect(assistant).toBeDefined();
    expect(assistant!.content).not.toContain('ktp_');
    expect(assistant!.content).toContain('你推开教堂大门');
    expect(assistant!.content.startsWith(MK.scene)).toBe(true); // 场景分隔卡内嵌
    expect(assistant!.rawContent).toBe(raw);
    expect(assistant!.stateSnapshotId).toBeTruthy();
    expect(snapshots.at(-1)?.floor).toBe(assistant!.floor);

    expect(san()).toBe(47); // 50 - 3
    expect(useCampaignStore.getState().campaign?.scene.location).toBe('废弃教堂');

    const diffMsg = msgs.find((m) => m.role === 'system-diff' && !m.content.startsWith(MK.recall));
    expect(diffMsg?.content).toContain('血迹');

    const checkMsg = msgs.find((m) => m.role === 'system-check');
    expect(checkMsg).toBeDefined();
    const payload = JSON.parse(checkMsg!.content.slice(MK.check.length));
    expect(payload.label).toBe('侦查祭坛');
    // 明骰不再自动掷骰：pending 卡等用户点击
    expect(payload.pending).toBe(true);
    expect(payload.total).toBe(0);
    expect(payload.level).toBeUndefined();
    expect(payload.rule).toBe('coc7');
    expect(useRelayStore.getState().pendingChecks).toContain(checkMsg!.id);
    expect(useRelayStore.getState().pendingResults.length).toBe(0);

    // 用户点击掷骰 → 卡片更新为已掷、回执入 pendingResults
    resolvePendingCheck(checkMsg!.id);
    const rolled = JSON.parse(
      useChatStore.getState().messages.find((m) => m.id === checkMsg!.id)!.content.slice(MK.check.length),
    );
    expect(rolled.pending).toBeUndefined();
    expect(rolled.total).toBeGreaterThanOrEqual(1);
    expect(rolled.level).toBeTruthy();
    expect(useRelayStore.getState().pendingChecks).toHaveLength(0);
    expect(useRelayStore.getState().pendingResults.length).toBe(1);

    // 本轮回忆行
    const recall = msgs.find((m) => m.content.startsWith(MK.recall));
    expect(recall?.content).toContain('教堂的历史');
  });

  it('判定规则以战役为准：块内照抄 coc7 示例不覆盖 bloodmage（d20 体系 total≥target 即成功）', async () => {
    const c = useCampaignStore.getState().campaign!;
    useCampaignStore.setState({ campaign: { ...c, ruleSystem: 'bloodmage' } });
    // 固定 d20 骰面为 19 → natural 20：bloodmage 判 critical；若误按 coc7 则 21 vs 12 为 fail
    vi.spyOn(crypto, 'getRandomValues').mockImplementation(((arr: Uint32Array) => {
      arr[0] = 19;
      return arr;
    }) as typeof crypto.getRandomValues);

    // 明骰 pending 卡：点击后以战役规则裁决
    await handleAiReply(`墓室深处传来低语。
\`\`\`ktp_roll
checks:
  - label: 施展血魔法
    rule: coc7
    expr: d20+1
    target: 12
    mode: open
\`\`\``);
    const checkMsg = useChatStore.getState().messages.find((m) => m.role === 'system-check')!;
    expect(JSON.parse(checkMsg.content.slice(MK.check.length)).rule).toBe('coc7'); // 块原文保留
    resolvePendingCheck(checkMsg.id);
    const rolled = JSON.parse(
      useChatStore.getState().messages.find((m) => m.id === checkMsg.id)!.content.slice(MK.check.length),
    );
    expect(rolled.total).toBe(21);
    expect(rolled.level).toBe('critical'); // bloodmage：自然 20 大成功（coc7 逻辑下会是 fail）
    expect(useRelayStore.getState().pendingResults[0].level).toBe('critical');

    // 暗骰自动掷同样以战役规则裁决
    useChatStore.setState({ messages: [] });
    useRelayStore.getState().setPendingResults([]);
    await handleAiReply(`你感到一阵窥视。
\`\`\`ktp_roll
checks:
  - label: 隐匿窥视
    rule: coc7
    expr: d20+1
    target: 12
    mode: hidden
\`\`\``);
    const hidden = JSON.parse(
      useChatStore.getState().messages.find((m) => m.role === 'system-check')!.content.slice(MK.check.length),
    );
    expect(hidden.level).toBe('critical');

    // custom 战役：块内 rule 兜底生效
    const c2 = useCampaignStore.getState().campaign!;
    useCampaignStore.setState({ campaign: { ...c2, ruleSystem: 'custom' } });
    useChatStore.setState({ messages: [] });
    await handleAiReply(`再试一次。
\`\`\`ktp_roll
checks:
  - label: 聆听
    rule: coc7
    expr: d100
    target: 40
    mode: hidden
\`\`\``);
    const customHidden = JSON.parse(
      useChatStore.getState().messages.find((m) => m.role === 'system-check')!.content.slice(MK.check.length),
    );
    // d100 也固定在骰面 20（19%100+1）→ coc7：20 ≤ 技能一半(20) → 困难成功
    expect(customHidden.total).toBe(20);
    expect(customHidden.level).toBe('hard');
  });

  it('暗骰 ktp_roll 保持自动掷骰，结果直接入 pendingResults', async () => {
    await handleAiReply(`你隐约觉得门后有什么。
\`\`\`ktp_roll
checks:
  - label: 聆听
    rule: coc7
    expr: d100
    target: 40
    mode: hidden
\`\`\``);
    const checkMsg = useChatStore.getState().messages.find((m) => m.role === 'system-check')!;
    const payload = JSON.parse(checkMsg.content.slice(MK.check.length));
    expect(payload.pending).toBeUndefined();
    expect(payload.mode).toBe('hidden');
    expect(payload.total).toBeGreaterThanOrEqual(1);
    expect(useRelayStore.getState().pendingChecks).toHaveLength(0);
    expect(useRelayStore.getState().pendingResults.length).toBe(1);
    expect(useRelayStore.getState().pendingResults[0].label).toContain('（暗）');
  });

  it('分支粘回 + swipe 切换：状态回滚到该楼快照后重放新分支', async () => {
    await handleAiReply(`结局A
\`\`\`ktp_state
ops:
  - op: add
    path: pc.san
    value: -5
    reason: A 分支扣 san
\`\`\``);
    expect(san()).toBe(45);
    const target = useChatStore.getState().messages.find((m) => m.role === 'assistant')!;

    await handleAiReply(
      `结局B
\`\`\`ktp_state
ops:
  - op: add
    path: pc.san
    value: -10
    reason: B 分支扣 san
\`\`\``,
      { asBranch: true },
    );

    const msg = useChatStore.getState().messages.find((m) => m.id === target.id)!;
    expect(msg.swipes?.length).toBe(2);
    expect(msg.swipeIndex).toBe(1);
    expect(useChatStore.getState().displayContent(msg)).toBe('结局B');
    // 状态应回滚后只应用 B（50 - 10），而不是 A+B
    expect(san()).toBe(40);

    // 切回分支 0：回滚 + 重放 A
    await switchSwipe(target.id, 0);
    expect(san()).toBe(45);
    expect(useChatStore.getState().displayContent(useChatStore.getState().messages.find((m) => m.id === target.id)!)).toBe('结局A');
  });

  it('sendPlayerInput：append user、组装复制、消费 forcedRecall 与 pendingResults', async () => {
    useRelayStore.getState().setPendingResults([
      { label: '侦查', expr: 'd100', roll: 23, target: 55, level: 'hard' },
    ]);
    useRelayStore.getState().setForcedRecall(['教堂的历史']);
    await sendPlayerInput('我走进教堂');
    const msgs = useChatStore.getState().messages;
    expect(msgs.at(-1)?.role).not.toBe('user'); // 最后一条是剪贴板失败提示（node 无 clipboard）
    expect(msgs.some((m) => m.role === 'user' && m.content === '我走进教堂')).toBe(true);
    const outbox = useRelayStore.getState().outbox;
    expect(outbox).toBeTruthy();
    expect(outbox!.text).toContain('【主持人准则】');
    expect(outbox!.text).toContain('ktp_result'); // 回执注入
    expect(outbox!.text).toContain('【强制召回·世界书】');
    expect(useRelayStore.getState().pendingResults.length).toBe(0);
    expect(useRelayStore.getState().forcedRecall.length).toBe(0);
    expect(useRelayStore.getState().awaitingReply).toBe(true);
  });

  it('斜杠命令：/set /time /note /recall /ooc 与未知命令', () => {
    execSlash('/set pc.san 33');
    expect(san()).toBe(33);
    execSlash('/time 1877-11-04 08:00');
    expect(useCampaignStore.getState().campaign?.scene.time).toBe('1877-11-04 08:00');
    execSlash('/note 司祭在说谎');
    expect(useCampaignStore.getState().campaign?.memos.some((m) => m.content === '司祭在说谎')).toBe(true);
    execSlash('/recall 教堂');
    expect(useRelayStore.getState().forcedRecall).toEqual(['教堂的历史']);
    execSlash('/ooc 先去倒杯水');
    const msgs = useChatStore.getState().messages;
    expect(msgs.some((m) => m.role === 'user' && m.content.startsWith('[OOC]'))).toBe(true);
    expect(execSlash('/frobnicate')).toBe(false);
    expect(useChatStore.getState().messages.some((m) => m.content.includes('未知命令'))).toBe(true);
    // /roll 明骰 → 判定卡 + 回执
    execSlash('/roll d100 灵感检定');
    expect(useChatStore.getState().messages.some((m) => m.role === 'system-check')).toBe(true);
    expect(useRelayStore.getState().pendingResults.length).toBe(1);
  });

  it('发送模式判定：decideSendMode 纯函数 + sendsSinceConvStart 计数递增', async () => {
    expect(decideSendMode(undefined)).toBe('full');
    expect(decideSendMode(0)).toBe('full');
    expect(decideSendMode(1)).toBe('light');
    expect(decideSendMode(7)).toBe('light');
    expect(decideSendMode('2')).toBe('full'); // 非数字按首轮处理

    // 首轮 → full，发送后计数写为 1
    await sendPlayerInput('第一步');
    expect(useCampaignStore.getState().campaign?.variables.sendsSinceConvStart).toBe(1);
    expect(useRelayStore.getState().outbox!.text).toContain('【主持人准则】');

    // 第二轮 → light（无全量层，有状态快照），计数 +1
    await sendPlayerInput('第二步');
    expect(useCampaignStore.getState().campaign?.variables.sendsSinceConvStart).toBe(2);
    const out2 = useRelayStore.getState().outbox!.text;
    expect(out2).not.toContain('【主持人准则】');
    expect(out2).toContain('【当前状态快照】');

    // 手动覆盖本轮为 full（AI 遗忘设定时）
    await sendPlayerInput('第三步', { mode: 'full' });
    expect(useRelayStore.getState().outbox!.text).toContain('【主持人准则】');
    expect(useCampaignStore.getState().campaign?.variables.sendsSinceConvStart).toBe(3);
  });

  it('裸协议块恢复：ops 未包裹也应用状态，正文剥离并出修复提示灰字', async () => {
    const raw = `你在遗体旁拾到一把手枪。
ops:
  - op: add
    path: pc.san
    value: -2
    reason: 目睹哨兵遗体`;
    await handleAiReply(raw);
    expect(san()).toBe(48);
    const msgs = useChatStore.getState().messages;
    const assistant = msgs.find((m) => m.role === 'assistant')!;
    expect(assistant.content).not.toContain('ops:');
    expect(assistant.content).toContain('拾到一把手枪');
    expect(msgs.some((m) => m.content.includes('已自动修复'))).toBe(true);
  });

  it('API 模式：明骰不再自动连发——点击后结果预填输入框，回执保留至玩家自己发送', async () => {
    useApiPrefs.setState({ enabled: true, baseUrl: 'https://api.test/v1', apiKey: 'sk-t', model: 'm' });
    const fetchSpy = stubFetch([OPEN_ROLL_REPLY, '枪声划破夜空，哨亭方向传来重物倒地声。']);

    const ok = await sendPlayerInputViaApi('我朝哨亭开枪');
    expect(ok).toBe(true);
    // 回复含明骰：只发一轮，不自动第二轮
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const firstBody = fetchBody(fetchSpy, 0);
    expect(firstBody.messages[0].role).toBe('system');
    expect(firstBody.messages[0].content).toContain('【主持人准则】'); // 首轮 full
    expect(firstBody.max_tokens).toBe(8192);

    // pending 判定卡已注册，尚未掷骰
    const relay = useRelayStore.getState();
    expect(relay.pendingChecks).toHaveLength(1);
    expect(relay.pendingResults).toHaveLength(0);
    const checkMsg = useChatStore.getState().messages.find((m) => m.role === 'system-check')!;
    const payload = JSON.parse(checkMsg.content.slice(MK.check.length));
    expect(payload.pending).toBe(true);

    // 用户点击掷骰 → 无 API 调用；结果片段预填输入框（append）；回执保留在 pendingResults
    resolvePendingCheck(checkMsg.id);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(useRelayStore.getState().pendingChecks).toHaveLength(0);
    expect(useRelayStore.getState().pendingResults).toHaveLength(1);
    const prefill = useRelayStore.getState().prefill;
    expect(prefill?.append).toBe(true);
    expect(prefill?.text).toMatch(/^（判定「射击」：d100=\d+ vs 60 → .+）$/);

    // 玩家补充描述后自己发送 → 回执随 user 消息注入
    await sendPlayerInputViaApi('我稳住呼吸，扣下扳机');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const secondBody = fetchBody(fetchSpy, 1);
    const lastMsg = secondBody.messages[secondBody.messages.length - 1];
    expect(lastMsg.role).toBe('user');
    expect(lastMsg.content).toContain('我稳住呼吸，扣下扳机');
    expect(lastMsg.content).toContain('```ktp_result');
    expect(lastMsg.content).toContain('射击');
    expect(useRelayStore.getState().pendingResults).toHaveLength(0);
  });

  it('API 模式发送模式：首轮 full、次轮 scenePhase、bumpSendsSinceConvStart、override 单次清除', async () => {
    useApiPrefs.setState({ enabled: true, baseUrl: 'https://api.test/v1', apiKey: 'sk-t', model: 'm' });
    useUiStore.setState({ scenePhase: 'combat' });
    const fetchSpy = stubFetch(['你继续前行。', '你在走廊里前进。', '你稳住呼吸。']);

    expect(decideApiInjectMode()).toBe('full'); // 首轮（sendsSinceConvStart 缺省）
    await sendPlayerInputViaApi('第一步');
    expect(useCampaignStore.getState().campaign?.variables.sendsSinceConvStart).toBe(1);
    expect(fetchBody(fetchSpy, 0).messages[0].content).toContain('【主持人准则】');

    // 次轮按 scenePhase=combat：含角色卡战斗态，不含全量准则
    expect(decideApiInjectMode()).toBe('combat');
    await sendPlayerInputViaApi('第二步');
    const sys2 = fetchBody(fetchSpy, 1).messages[0].content;
    expect(sys2).toContain('【玩家角色卡·战斗态】');
    expect(sys2).not.toContain('【主持人准则】');
    expect(useCampaignStore.getState().campaign?.variables.sendsSinceConvStart).toBe(2);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // sendModeOverride='full' → 下一轮全量，发送后自动清除
    useRelayStore.getState().setSendModeOverride('full');
    expect(decideApiInjectMode()).toBe('full');
    await sendPlayerInputViaApi('第三步');
    expect(fetchBody(fetchSpy, 2).messages[0].content).toContain('【主持人准则】');
    expect(useRelayStore.getState().sendModeOverride).toBeNull();

    // 注入量统计已记录（累计两轮以上）
    expect(useRelayStore.getState().lastApiStats?.mode).toBe('full');
    expect(useRelayStore.getState().apiTokensTotal).toBeGreaterThan(0);
  });

  it('API 模式 regenerate：直接调 API 并作为新分支（asBranch 生效）', async () => {
    useChatStore.getState().append({ role: 'user', content: '我推开门' });
    await handleAiReply('门后是一条长廊。');
    const target = useChatStore.getState().messages.find((m) => m.role === 'assistant')!;
    expect(target.swipes ?? []).toHaveLength(0);

    useApiPrefs.setState({ enabled: true, baseUrl: 'https://api.test/v1', apiKey: 'sk-t', model: 'm' });
    stubFetch(['门后是一间堆满杂物的储藏室。']);
    await regenerate(target.id);

    const fresh = useChatStore.getState().messages.find((m) => m.id === target.id)!;
    expect(fresh.swipes?.length).toBe(2);
    expect(fresh.swipeIndex).toBe(1);
    expect(useChatStore.getState().displayContent(fresh)).toBe('门后是一间堆满杂物的储藏室。');
    expect(useRelayStore.getState().apiLoading).toBe(false);
  });

  it('sendCheckReceiptViaApi 守卫：apiLoading 中 / 无回执时不发送', async () => {
    useApiPrefs.setState({ enabled: true, baseUrl: 'https://api.test/v1', apiKey: 'sk-t', model: 'm' });
    const fetchSpy = stubFetch(['x']);
    // 无回执 → 跳过
    await sendCheckReceiptViaApi();
    expect(fetchSpy).not.toHaveBeenCalled();
    // apiLoading 中 → 跳过，回执保留
    useRelayStore.getState().setPendingResults([{ label: '侦查', expr: 'd100', roll: 23, level: 'hard' }]);
    useRelayStore.getState().setApiLoading(true);
    await sendCheckReceiptViaApi();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(useRelayStore.getState().pendingResults).toHaveLength(1);
    useRelayStore.getState().setApiLoading(false);
  });

  it('sendCheckReceiptViaApi 携带 pendingActions：请求含 [前端行动记录]，发送后清空', async () => {
    useApiPrefs.setState({ enabled: true, baseUrl: 'https://api.test/v1', apiKey: 'sk-t', model: 'm' });
    const fetchSpy = stubFetch(['隐身生效，你从哨兵眼前走过。']);
    useRelayStore.getState().setPendingResults([{ label: '潜行', expr: 'd100', roll: 23, level: 'hard' }]);
    useRelayStore.getState().addPendingAction('施展「高等隐形」（必定成功，MP −8）');

    await sendCheckReceiptViaApi();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const body = fetchBody(fetchSpy, 0);
    const last = body.messages[body.messages.length - 1];
    expect(last.role).toBe('user');
    expect(last.content).toContain('```ktp_result');
    expect(last.content).toContain('[前端行动记录]');
    expect(last.content).toContain('施展「高等隐形」（必定成功，MP −8）');
    // 两者发送后均清空
    expect(useRelayStore.getState().pendingResults).toHaveLength(0);
    expect(useRelayStore.getState().pendingActions).toHaveLength(0);
  });

  it('sendCheckReceiptViaApi：仅 actions 无 results 也发送；失败时两者放回', async () => {
    useApiPrefs.setState({ enabled: true, baseUrl: 'https://api.test/v1', apiKey: 'sk-t', model: 'm' });
    const fetchSpy = stubFetch(['火球在敌群中炸开。']);
    useRelayStore.getState().addPendingAction('施展「火球术」（对方豁免：目标需通过 DC 14 豁免，MP −6）');

    await sendCheckReceiptViaApi();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const last = fetchBody(fetchSpy, 0).messages.at(-1)!;
    expect(last.content).not.toContain('```ktp_result');
    expect(last.content).toContain('[前端行动记录]');
    expect(last.content).toContain('施展「火球术」');

    // 发送失败：results 与 actions 都放回（保留期间新增项）
    vi.restoreAllMocks();
    stubDb();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network down'));
    useRelayStore.getState().addPendingResult({ label: '侦查', expr: 'd100', roll: 23, level: 'hard' });
    useRelayStore.getState().addPendingAction('施展「镜影术」（必定成功，MP −4）');
    await sendCheckReceiptViaApi();
    expect(useRelayStore.getState().pendingResults[0].label).toBe('侦查');
    expect(useRelayStore.getState().pendingActions[0]).toContain('镜影术');
    expect(
      useChatStore.getState().messages.some((m) => m.content.includes('API 回执发送失败')),
    ).toBe(true);
  });

  it('sendPlayerInputViaApi / sendPlayerInput：遗留 pendingActions 随首轮注入并消费', async () => {
    // API 模式：行动记录并入末尾 user 消息
    useApiPrefs.setState({ enabled: true, baseUrl: 'https://api.test/v1', apiKey: 'sk-t', model: 'm' });
    const fetchSpy = stubFetch(['你继续前行。']);
    useRelayStore.getState().addPendingAction('施展「虚假生命」（必定成功，MP −2）');
    await sendPlayerInputViaApi('我推开教堂大门');
    const last = fetchBody(fetchSpy, 0).messages.at(-1)!;
    expect(last.content).toContain('[前端行动记录]');
    expect(last.content).toContain('施展「虚假生命」（必定成功，MP −2）');
    expect(useRelayStore.getState().pendingActions).toHaveLength(0);

    // 粘贴模式：行动记录经 assemble 注入回执层，复制后清空
    useApiPrefs.setState({ enabled: false });
    useRelayStore.getState().addPendingAction('施展「镜影术」（必定成功，MP −4）');
    await sendPlayerInput('我绕到侧面');
    expect(useRelayStore.getState().outbox!.text).toContain('[前端行动记录]');
    expect(useRelayStore.getState().outbox!.text).toContain('施展「镜影术」（必定成功，MP −4）');
    expect(useRelayStore.getState().pendingActions).toHaveLength(0);
  });

  it('API 模式失败：灰字报错并返回 false（输入框保留原文）', async () => {
    useApiPrefs.setState({ enabled: true, baseUrl: 'https://api.test/v1', apiKey: 'sk-t', model: 'm' });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      text: async () => 'bad key',
    } as Response);
    const ok = await sendPlayerInputViaApi('再试一次');
    expect(ok).toBe(false);
    const msgs = useChatStore.getState().messages;
    expect(msgs.some((m) => m.content.includes('API 调用失败') && m.content.includes('密钥无效'))).toBe(
      true,
    );
    expect(useRelayStore.getState().apiLoading).toBe(false);
    useApiPrefs.setState({ enabled: false });
  });

  it('技能掷骰：dnd5e 用 d20+修正、无 target/level；coc7 保持 d100+target+level', () => {
    // 纯函数规格
    expect(skillRollSpec('dnd5e', 1)).toEqual({ expr: 'd20+1' });
    expect(skillRollSpec('dnd5e', 0)).toEqual({ expr: 'd20' });
    expect(skillRollSpec('dnd5e', -2)).toEqual({ expr: 'd20-2' });
    expect(skillRollSpec('bloodmage', 3)).toEqual({ expr: 'd20+3' });
    expect(skillRollSpec('coc7', 55)).toEqual({ expr: 'd100', target: 55 });

    // dnd5e：判定卡与回执均无 target/level（前端不裁决，交给主持人按自报 DC 判定）
    performSkillRoll('运动', 1, 'dnd5e');
    const checkMsg = useChatStore.getState().messages.find((m) => m.role === 'system-check')!;
    const payload = JSON.parse(checkMsg.content.slice(MK.check.length));
    expect(payload.label).toBe('技能判定·运动');
    expect(payload.expr).toBe('d20+1');
    expect(payload.target).toBeUndefined();
    expect(payload.level).toBeUndefined();
    const pr = useRelayStore.getState().pendingResults;
    expect(pr).toHaveLength(1);
    expect(pr[0].expr).toBe('d20+1');
    expect(pr[0].level).toBeUndefined();

    // coc7：d100 vs 技能值，level 由引擎裁决
    useChatStore.setState({ messages: [] });
    useRelayStore.getState().setPendingResults([]);
    performSkillRoll('侦查', 55, 'coc7');
    const p2 = JSON.parse(
      useChatStore
        .getState()
        .messages.find((m) => m.role === 'system-check')!
        .content.slice(MK.check.length),
    );
    expect(p2.expr).toBe('d100');
    expect(p2.target).toBe(55);
    expect(p2.level).toBeTruthy();
    expect(useRelayStore.getState().pendingResults[0].level).toBeTruthy();
  });

  it('施法四分类：auto/save 无掷骰有行动记录，attack/check 有掷骰无 level，MP 扣减入队待发送后结算', () => {
    const c = useCampaignStore.getState().campaign!;
    c.pc.resources = [{ key: 'mp', label: 'MP', cur: 20, max: 20, style: 'bar' }];
    useCampaignStore.setState({ campaign: c });
    const mp = () =>
      useCampaignStore.getState().campaign!.pc.resources.find((r) => r.key === 'mp')!.cur;
    const queuedValues = () => useRelayStore.getState().pendingStateOps.map((o) => o.value);

    // auto（高等隐形 4 环 8MP）：必定成功，无判定卡，actionText 入 pendingActions；MP 不立即扣，扣 −8 入队
    performCastSpell(spellByName('高等隐形')!, 3, 20);
    expect(mp()).toBe(20);
    expect(useRelayStore.getState().pendingStateOps).toEqual([
      { op: 'add', path: 'pc.mp', value: -8, reason: '施展 高等隐形' },
    ]);
    expect(useChatStore.getState().messages.some((m) => m.role === 'system-check')).toBe(false);
    expect(
      useChatStore
        .getState()
        .messages.some((m) => m.content === '施展 高等隐形（必定成功），法力 −8（将在发送后结算）'),
    ).toBe(true);
    expect(useRelayStore.getState().pendingActions).toEqual([
      '施展「高等隐形」（必定成功，MP −8）',
    ]);
    expect(useRelayStore.getState().pendingResults).toHaveLength(0);

    // save（火球术 3 环 6MP）：对方豁免 DC 14，无掷骰，MP 仍未扣，队列追加 −6
    performCastSpell(spellByName('火球术')!, 3, 12);
    expect(mp()).toBe(20);
    expect(queuedValues()).toEqual([-8, -6]);
    expect(
      useChatStore
        .getState()
        .messages.some(
          (m) => m.content === '施展 火球术（对方豁免 DC 14），法力 −6（将在发送后结算）',
        ),
    ).toBe(true);
    expect(useRelayStore.getState().pendingActions[1]).toBe(
      '施展「火球术」（对方豁免：目标需通过 DC 14 豁免，MP −6）',
    );
    expect(useChatStore.getState().messages.some((m) => m.role === 'system-check')).toBe(false);

    // attack（灼热射线 2 环 4MP）：掷 d20+智力修正，判定卡无 target/level（前端不裁决）
    performCastSpell(spellByName('灼热射线')!, 1, 6);
    expect(mp()).toBe(20);
    expect(queuedValues()).toEqual([-8, -6, -4]);
    const checkMsg = useChatStore.getState().messages.find((m) => m.role === 'system-check')!;
    const payload = JSON.parse(checkMsg.content.slice(MK.check.length));
    expect(payload.label).toBe('施展·灼热射线（攻击掷骰，由主持人按目标 AC 裁决）');
    expect(payload.expr).toBe('d20+1');
    expect(payload.target).toBeUndefined();
    expect(payload.level).toBeUndefined();
    const pr = useRelayStore.getState().pendingResults;
    expect(pr).toHaveLength(1);
    expect(pr[0].level).toBeUndefined();
    expect(pr[0].target).toBeUndefined();

    // check（解除魔法 3 环 6MP）：掷骰标签注明主持人给定难度，扣 −6 入队（旧规则失败扣半已废止）
    const c2 = useCampaignStore.getState().campaign!;
    c2.pc.resources = [{ key: 'mp', label: 'MP', cur: 10, max: 20, style: 'bar' }];
    useCampaignStore.setState({ campaign: c2 });
    performCastSpell(spellByName('解除魔法')!, 1, 10);
    expect(mp()).toBe(10);
    expect(queuedValues()).toEqual([-8, -6, -4, -6]);
    const pr2 = useRelayStore.getState().pendingResults;
    expect(pr2[1].label).toBe('施展·解除魔法（行动判定，由主持人给定难度裁决）');

    // MP 不足：不扣不掷不入队
    useRelayStore.getState().setPendingResults([]);
    performCastSpell(spellByName('火球术')!, 1, 4);
    expect(mp()).toBe(10);
    expect(queuedValues()).toEqual([-8, -6, -4, -6]);
    expect(
      useChatStore.getState().messages.some((m) => m.content.includes('法力不足，无法施展 火球术')),
    ).toBe(true);
    expect(useRelayStore.getState().pendingResults).toHaveLength(0);

    // 0 环戏法：本地消息，不耗 MP 不发回执
    performCastSpell(spellByName('微光术')!, 1, 0);
    expect(
      useChatStore.getState().messages.some((m) => m.content === '施展 微光术（0 环戏法，不消耗法力）'),
    ).toBe(true);
    expect(useRelayStore.getState().pendingActions).toHaveLength(2); // 未新增
  });

  it('施法 API 模式：auto 类施展后不发 API——行动记录保留、结果片段预填输入框；MP 发送成功后结算', async () => {
    const c = useCampaignStore.getState().campaign!;
    c.pc.resources = [{ key: 'mp', label: 'MP', cur: 20, max: 20, style: 'bar' }];
    useCampaignStore.setState({ campaign: c });
    const mp = () =>
      useCampaignStore.getState().campaign!.pc.resources.find((r) => r.key === 'mp')!.cur;
    useApiPrefs.setState({ enabled: true, baseUrl: 'https://api.test/v1', apiKey: 'sk-t', model: 'm' });
    const fetchSpy = stubFetch(['镜影分身在你身旁浮现。']);
    performCastSpell(spellByName('镜影术')!, 2, 20);
    // 不再自动 sendCheckReceiptViaApi：行动记录与预填片段等待玩家自己发送
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(useRelayStore.getState().pendingActions).toEqual([
      '施展「镜影术」（必定成功，MP −4）',
    ]);
    expect(useRelayStore.getState().prefill?.text).toBe('（施展「镜影术」：必定成功，MP −4）');
    expect(useRelayStore.getState().prefill?.append).toBe(true);
    // 点击后 MP 未变，扣减 op 已入队
    expect(mp()).toBe(20);
    expect(useRelayStore.getState().pendingStateOps).toEqual([
      { op: 'add', path: 'pc.mp', value: -4, reason: '施展 镜影术' },
    ]);

    // 玩家补充描述后自己发送 → 行动记录随 user 消息注入并消费，MP 扣减结算且队列清空
    await sendPlayerInputViaApi('我念动咒文，镜影在身旁浮现');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const last = fetchBody(fetchSpy, 0).messages.at(-1)!;
    expect(last.content).toContain('[前端行动记录]');
    expect(last.content).toContain('施展「镜影术」（必定成功，MP −4）');
    expect(useRelayStore.getState().pendingActions).toHaveLength(0);
    expect(mp()).toBe(16);
    expect(useRelayStore.getState().pendingStateOps).toHaveLength(0);
  });

  it('资源扣除延迟：API 发送失败保留队列；回滚（swipe 切换）清空队列；粘贴模式复制后结算', async () => {
    const c = useCampaignStore.getState().campaign!;
    c.pc.level = 5;
    c.pc.resources = [
      { key: 'be', label: 'BE', cur: 10, max: 12, style: 'bar' },
      { key: 'mp', label: 'MP', cur: 20, max: 20, style: 'bar' },
    ];
    useCampaignStore.setState({ campaign: c });
    const be = () =>
      useCampaignStore.getState().campaign!.pc.resources.find((r) => r.key === 'be')!.cur;

    // ── API 发送失败：队列保留，资源未扣 ──
    useApiPrefs.setState({ enabled: true, baseUrl: 'https://api.test/v1', apiKey: 'sk-t', model: 'm' });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network down'));
    performBloodPower(bloodPowerByName('化雾')!, 5);
    expect(be()).toBe(10);
    expect(useRelayStore.getState().pendingStateOps).toEqual([
      { op: 'add', path: 'pc.be', value: -3, reason: '使用血族异能 化雾' },
    ]);
    const ok = await sendPlayerInputViaApi('我化作血雾');
    expect(ok).toBe(false);
    expect(be()).toBe(10);
    expect(useRelayStore.getState().pendingStateOps).toHaveLength(1); // 保留待下次发送

    // ── 回滚（switchSwipe）：队列清空，不再结算 ──
    useApiPrefs.setState({ enabled: false });
    await handleAiReply('血雾缓缓弥漫开来。');
    const target = useChatStore.getState().messages.find((m) => m.role === 'assistant')!;
    await switchSwipe(target.id, 0);
    expect(useRelayStore.getState().pendingStateOps).toHaveLength(0);
    expect(be()).toBe(10);

    // ── 粘贴模式：复制完成后结算（applyState 生效、队列清空、灰字 diffs） ──
    performBloodPower(bloodPowerByName('化蝠')!, 5);
    expect(be()).toBe(10);
    await sendPlayerInput('我化作蝙蝠飞出窗外');
    expect(be()).toBe(8); // 化蝠 2BE 已结算
    expect(useRelayStore.getState().pendingStateOps).toHaveLength(0);
    expect(
      useChatStore.getState().messages.some((m) => m.content.includes('BE −2')),
    ).toBe(true);
  });

  it('技能掷骰 API 模式：不发 API——结果片段预填输入框，回执随玩家发送注入（无 level）', async () => {
    useApiPrefs.setState({ enabled: true, baseUrl: 'https://api.test/v1', apiKey: 'sk-t', model: 'm' });
    const fetchSpy = stubFetch(['你敏锐地发现了暗门的轮廓。']);
    performSkillRoll('侦查', 1, 'dnd5e');
    // 无自动 API 调用；回执保留、片段预填
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(useRelayStore.getState().pendingResults).toHaveLength(1);
    const prefill = useRelayStore.getState().prefill;
    expect(prefill?.append).toBe(true);
    expect(prefill?.text).toMatch(/^（判定「技能判定·侦查」：d20\+1=\d+）$/); // d20 系无 target/level

    // 玩家发送后回执随消息注入（d20 系无 level 行）
    await sendPlayerInputViaApi('我贴着墙壁仔细搜寻');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const last = fetchBody(fetchSpy, 0).messages.at(-1)!;
    expect(last.role).toBe('user');
    expect(last.content).toContain('```ktp_result');
    expect(last.content).toContain('技能判定·侦查');
    expect(last.content).not.toContain('level:');
    expect(useRelayStore.getState().pendingResults).toHaveLength(0);
  });

  it('散文判定提示：正文要求检定但无 ktp_roll 块时出灰字；有 ktp_roll 块不出', async () => {
    useApiPrefs.setState({ enabled: true });
    await handleAiReply('要发现暗门，你需要为我做一个侦查检定。');
    expect(
      useChatStore.getState().messages.some((m) => m.content.includes('未使用 ktp_roll 块')),
    ).toBe(true);

    // 有 ktp_roll 块：即使正文出现「检定」也不提示
    useChatStore.setState({ messages: [] });
    await handleAiReply(`请你做一个射击检定。
\`\`\`ktp_roll
checks:
  - label: 射击
    rule: coc7
    expr: d100
    target: 60
    mode: open
\`\`\``);
    expect(
      useChatStore.getState().messages.some((m) => m.content.includes('未使用 ktp_roll 块')),
    ).toBe(false);

    // 粘贴模式（API 未启用）不提示
    useApiPrefs.setState({ enabled: false });
    useChatStore.setState({ messages: [] });
    await handleAiReply('你需要做一个聆听检定。');
    expect(
      useChatStore.getState().messages.some((m) => m.content.includes('未使用 ktp_roll 块')),
    ).toBe(false);
  });

  it('协议块解析失败：灰字含 issue 路径、原文片段与重发提示', async () => {
    await handleAiReply(`故事正文。
\`\`\`ktp_state
ops:
  - op: add
    value: 1
    reason: 缺 path 的坏块
\`\`\``);
    const sysMsg = useChatStore
      .getState()
      .messages.find((m) => m.content.includes('协议块解析失败'));
    expect(sysMsg).toBeDefined();
    expect(sysMsg!.content).toContain('ops[0].path');
    expect(sysMsg!.content).toContain('原文片段');
    expect(sysMsg!.content).toContain('缺 path 的坏块');
    expect(sysMsg!.content).toContain('要求按格式重发该块');
  });

  it('ktp_state 斜杠物品路径自动纠正入库；失败 op 生成纠错提示进 pendingActions 并随发送回注 AI', async () => {
    await handleAiReply(`你拾起地上的东西。
\`\`\`ktp_state
ops:
  - op: add
    path: /inventory/items/-
    value: { name: 银质短刀 }
    reason: 缴获
  - op: add
    path: /unknown/ns/x
    value: 1
    reason: 坏路径
\`\`\``);
    // 斜杠物品路径自动纠正并入库，灰字带纠正标记
    expect(
      useCampaignStore.getState().campaign?.pc.inventory.some((i) => i.name === '银质短刀'),
    ).toBe(true);
    const msgs = useChatStore.getState().messages;
    expect(msgs.some((m) => m.content.includes('（已自动纠正路径）'))).toBe(true);
    expect(msgs.some((m) => m.content.includes('（未生效）'))).toBe(true);

    // 失败 op → 纠错提示（failedNotice）进 pendingActions
    const acts = useRelayStore.getState().pendingActions;
    expect(acts).toHaveLength(1);
    expect(acts[0]).toContain('状态变更未生效：/unknown/ns/x');
    expect(acts[0]).toContain('未知命名空间');
    expect(acts[0]).toContain('请改用点分路径');

    // 粘贴通道：随下次发送以 [前端行动记录] 回注 AI 并消费
    await sendPlayerInput('继续');
    expect(useRelayStore.getState().outbox!.text).toContain('[前端行动记录]');
    expect(useRelayStore.getState().outbox!.text).toContain('状态变更未生效：/unknown/ns/x');
    expect(useRelayStore.getState().pendingActions).toHaveLength(0);
  });

  it('ktp_state 失败 op 的纠错提示在 swipe 重放路径同样进 pendingActions', async () => {
    await handleAiReply(`分支原文。
\`\`\`ktp_state
ops:
  - op: add
    path: /bogus/path
    value: 1
    reason: 坏路径
\`\`\``);
    const target = useChatStore.getState().messages.find((m) => m.role === 'assistant')!;
    expect(useRelayStore.getState().pendingActions.some((a) => a.includes('状态变更未生效：/bogus/path'))).toBe(
      true,
    );
    // 重放（切回同一分支）：applyDerived → emitDerived 同样收集 failedNotices
    useRelayStore.getState().clearPendingActions();
    await switchSwipe(target.id, 0);
    expect(useRelayStore.getState().pendingActions.some((a) => a.includes('状态变更未生效：/bogus/path'))).toBe(
      true,
    );
  });

  it('血族异能：BE 扣减入队待发送后结算 + 预填片段；魅惑带豁免 DC；BE 不足不入队不掷', () => {
    const c = useCampaignStore.getState().campaign!;
    c.pc.level = 5;
    c.pc.resources = [
      { key: 'be', label: 'BE', cur: 10, max: 12, style: 'bar' },
      { key: 'hp', label: 'HP', cur: 20, max: 30, style: 'bar' },
    ];
    useCampaignStore.setState({ campaign: c });
    const be = () =>
      useCampaignStore.getState().campaign!.pc.resources.find((r) => r.key === 'be')!.cur;

    // auto（化雾 3BE）：BE 不立即扣，扣 −3 入队；actionText 入 pendingActions、结果片段预填输入框
    performBloodPower(bloodPowerByName('化雾')!, 5);
    expect(be()).toBe(10);
    expect(useRelayStore.getState().pendingStateOps).toEqual([
      { op: 'add', path: 'pc.be', value: -3, reason: '使用血族异能 化雾' },
    ]);
    expect(useRelayStore.getState().pendingActions).toEqual(['使用血族异能「化雾」（血能 −3）']);
    expect(useRelayStore.getState().prefill?.text).toBe('（使用「化雾」：血能 −3）');
    expect(useRelayStore.getState().prefill?.append).toBe(true);
    expect(
      useChatStore
        .getState()
        .messages.some((m) => m.content === '血能 −3（使用 化雾，将在发送后结算）'),
    ).toBe(true);

    // save（魅惑 2BE，Lv5 → DC 10+ceil(5/2)=13）
    performBloodPower(bloodPowerByName('魅惑')!, 5);
    expect(be()).toBe(10);
    expect(useRelayStore.getState().pendingStateOps).toHaveLength(2);
    expect(useRelayStore.getState().pendingStateOps[1]).toEqual({
      op: 'add',
      path: 'pc.be',
      value: -2,
      reason: '使用血族异能 魅惑',
    });
    expect(useRelayStore.getState().pendingActions[1]).toBe(
      '使用血族异能「魅惑」（血能 −2，对方豁免 DC 13）',
    );
    expect(useRelayStore.getState().prefill?.text).toBe('（使用「魅惑」：血能 −2，对方豁免 DC 13）');

    // BE 不足（化狼 3BE，当前 2）：不入队不掷，pendingActions/prefill 不新增
    const c2 = useCampaignStore.getState().campaign!;
    c2.pc.resources[0].cur = 2;
    useCampaignStore.setState({ campaign: c2 });
    const prefillBefore = useRelayStore.getState().prefill;
    performBloodPower(bloodPowerByName('化狼')!, 5);
    expect(be()).toBe(2);
    expect(useRelayStore.getState().pendingStateOps).toHaveLength(2);
    expect(
      useChatStore.getState().messages.some((m) => m.content.includes('血能不足，无法使用 化狼')),
    ).toBe(true);
    expect(useRelayStore.getState().pendingActions).toHaveLength(2);
    expect(useRelayStore.getState().prefill).toBe(prefillBefore);
  });

  it('血族异能·再生：点击时掷 1d6+等级（按 HP 缺口封顶），HP/BE 均入队待发送后结算', () => {
    const c = useCampaignStore.getState().campaign!;
    c.pc.level = 4;
    c.pc.resources = [
      { key: '血能', label: '血能', cur: 10, max: 12, style: 'bar' },
      { key: 'hp', label: 'HP', cur: 28, max: 30, style: 'bar' },
    ];
    useCampaignStore.setState({ campaign: c });
    // 固定 d6 骰面为 6 → 1d6+4=10，但 HP 缺口仅 2 → 恢复 capped 为 2
    vi.spyOn(crypto, 'getRandomValues').mockImplementation(((arr: Uint32Array) => {
      arr[0] = 5;
      return arr;
    }) as typeof crypto.getRandomValues);
    performBloodPower(bloodPowerByName('再生')!, 4);
    const pc = useCampaignStore.getState().campaign!.pc;
    // 点击时 HP/血能均未变，恢复与扣减都入队
    expect(pc.resources.find((r) => r.key === 'hp')!.cur).toBe(28);
    expect(pc.resources.find((r) => r.key === '血能')!.cur).toBe(10);
    expect(useRelayStore.getState().pendingStateOps).toEqual([
      { op: 'add', path: 'pc.血能', value: -2, reason: '使用血族异能 再生' },
      { op: 'add', path: 'pc.hp', value: 2, reason: '再生' },
    ]);
    expect(useRelayStore.getState().pendingActions).toEqual([
      '使用血族异能「再生」（血能 −2，恢复 HP +2）',
    ]);
    expect(useRelayStore.getState().prefill?.text).toBe('（使用「再生」：血能 −2，恢复 HP +2）');
  });

  it('/roll 明骰：结果片段预填输入框，API 模式下也不自动发回执', () => {
    useApiPrefs.setState({ enabled: true, baseUrl: 'https://api.test/v1', apiKey: 'sk-t', model: 'm' });
    const fetchSpy = stubFetch(['x']);
    execSlash('/roll d100 灵感检定');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(useRelayStore.getState().pendingResults).toHaveLength(1);
    const prefill = useRelayStore.getState().prefill;
    expect(prefill?.append).toBe(true);
    expect(prefill?.text).toMatch(/^（明骰「灵感检定」：d100=\d+ → .+）$/);
    // 暗骰不预填
    execSlash('/hroll d100 监听');
    expect(useRelayStore.getState().prefill).toBe(prefill);
    useApiPrefs.setState({ enabled: false });
  });

  it('transformForAssemble：剔除 OOC/回忆行，翻译判定卡与场景分隔', async () => {
    useChatStore.getState().append({ role: 'user', content: '[OOC] 场外闲聊' });
    await handleAiReply('正文一句话。');
    const msgs = useChatStore.getState().messages;
    const t = transformForAssemble(msgs);
    expect(t.some((m) => m.content.includes('[OOC]'))).toBe(false);
    expect(t.some((m) => m.content.includes('正文一句话'))).toBe(true);
  });
});

/** 开启 API 模式并返回 fetch spy 的便捷封装 */
function enableApi() {
  useApiPrefs.setState({ enabled: true, baseUrl: 'https://api.test/v1', apiKey: 'sk-t', model: 'm' });
}

/** 直接覆写 campaign.variables（测试便捷，走 setState 不经过 save） */
function setVars(vars: Record<string, unknown>) {
  const c = useCampaignStore.getState().campaign!;
  const next = structuredClone(c);
  next.variables = { ...next.variables, ...vars };
  useCampaignStore.setState({ campaign: next });
}

describe('自动摘要（L2 章节摘要层）', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    stubDb();
    resetStores();
  });

  it('轮次达限自动触发：摘要调用 thinking 关闭 + maxTokens 2000，随后正常发送', async () => {
    enableApi();
    const chat = useChatStore.getState();
    chat.append({ role: 'user', content: '我走进教堂' });
    await handleAiReply('你推开教堂大门。');
    chat.append({ role: 'user', content: '我搜查祭坛' });
    await handleAiReply('祭坛下有一本日记。');
    setVars({ roundsSinceSummary: 15, sendsSinceConvStart: 4 });

    const fetchSpy = stubFetch(['【设定】迷雾小镇。\n【剧情进展】进入教堂。', '日记指向地下室。']);
    const ok = await sendPlayerInputViaApi('我翻开日记');
    expect(ok).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // 第一次调用 = 摘要：thinking disabled + max_tokens 2000，含旧摘要与对话历史
    const sumBody = fetchBody(fetchSpy, 0) as unknown as Record<string, unknown>;
    expect(sumBody.max_tokens).toBe(2000);
    expect(sumBody.thinking).toEqual({ type: 'disabled' });
    const sumMsgs = sumBody.messages as { role: string; content: string }[];
    expect(sumMsgs[0].role).toBe('system');
    expect(sumMsgs[1].content).toContain('【对话历史】');
    expect(sumMsgs[1].content).toContain('我搜查祭坛');
    // 第二次调用 = 正常发送（8192）
    expect(fetchBody(fetchSpy, 1).max_tokens).toBe(8192);

    // 摘要落库 + 历史清理 + 计数
    const c = useCampaignStore.getState().campaign!;
    expect(c.summary).toContain('【剧情进展】进入教堂。');
    expect(c.variables.summaryCount).toBe(1);
    expect(c.variables.roundsSinceSummary).toBe(1); // 归零后本轮发送又 +1
    const startFloor = c.variables.conversationStartFloor as number;
    // 仅保留最近 2 轮（4 条 user/assistant）：摘要时起点推进到倒数第 4 条的 floor
    // （清理发生在本轮 assistant 回复之前，即第一条 assistant「你推开教堂大门」的楼层）
    const a1 = useChatStore.getState().messages.find((m) => m.content.includes('你推开教堂大门'))!;
    expect(startFloor).toBe(a1.floor);
    expect(startFloor).toBeGreaterThan(1);
    // 正常发送的历史已按新起点切片（早期楼层不注入）
    const sendMsgs = fetchBody(fetchSpy, 1).messages;
    expect(sendMsgs.map((m) => m.content).join('\n')).not.toContain('我走进教堂');
    expect(useRelayStore.getState().summarizing).toBe(false);
  });

  it('token 阈值触发：上轮注入估算达到阈值时自动摘要', async () => {
    enableApi();
    const chat = useChatStore.getState();
    chat.append({ role: 'user', content: '行动一' });
    await handleAiReply('叙述一。');
    chat.append({ role: 'user', content: '行动二' });
    await handleAiReply('叙述二。');
    useRelayStore.getState().recordApiStats('daily', 12000); // estTokens = 8000

    expect(shouldAutoSummary()).toBe(true);
    const fetchSpy = stubFetch(['【设定】x。', '继续。']);
    await sendPlayerInputViaApi('行动三');
    expect(fetchSpy).toHaveBeenCalledTimes(2); // 摘要 + 正常发送
    expect(useCampaignStore.getState().campaign?.variables.summaryCount).toBe(1);
  });

  it('autoSummary=false：轮次达限也不触发', async () => {
    enableApi();
    useApiPrefs.setState({ autoSummary: false });
    const chat = useChatStore.getState();
    chat.append({ role: 'user', content: '行动一' });
    await handleAiReply('叙述一。');
    chat.append({ role: 'user', content: '行动二' });
    await handleAiReply('叙述二。');
    setVars({ roundsSinceSummary: 99 });

    expect(shouldAutoSummary()).toBe(false);
    const fetchSpy = stubFetch(['继续。']);
    await sendPlayerInputViaApi('行动三');
    expect(fetchSpy).toHaveBeenCalledTimes(1); // 只有正常发送
    expect(useCampaignStore.getState().campaign?.variables.summaryCount).toBeUndefined();
  });

  it('手动存档：历史不足 2 轮提示并返回 false；足够时不受开关限制', async () => {
    enableApi();
    useApiPrefs.setState({ autoSummary: false }); // 手动不受开关限制
    useChatStore.getState().append({ role: 'user', content: '唯一一轮' });
    expect(await performAutoSummary(true)).toBe(false);
    expect(
      useChatStore.getState().messages.some((m) => m.content.includes('剧情还太短，无需整理')),
    ).toBe(true);

    useChatStore.getState().append({ role: 'user', content: '第二轮' });
    await handleAiReply('叙述一。');
    stubFetch(['【设定】手动整理。']);
    expect(await performAutoSummary(true)).toBe(true);
    const c = useCampaignStore.getState().campaign!;
    expect(c.summary).toContain('【设定】手动整理。');
    expect(c.variables.summaryCount).toBe(1);
    expect(c.variables.roundsSinceSummary).toBe(0);
  });

  it('摘要失败不阻断发送：灰字报错后按原上下文继续', async () => {
    enableApi();
    const chat = useChatStore.getState();
    chat.append({ role: 'user', content: '行动一' });
    await handleAiReply('叙述一。');
    chat.append({ role: 'user', content: '行动二' });
    await handleAiReply('叙述二。');
    setVars({ roundsSinceSummary: 15 });

    let n = 0;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      n++;
      if (n === 1) return { ok: false, status: 500, text: async () => 'boom' } as Response;
      return {
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: '继续。' } }] }),
        text: async () => '',
      } as Response;
    });
    const ok = await sendPlayerInputViaApi('行动三');
    expect(ok).toBe(true); // 正常发送成功
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(
      useChatStore.getState().messages.some((m) => m.content.includes('剧情整理失败：')),
    ).toBe(true);
    expect(useCampaignStore.getState().campaign?.variables.summaryCount).toBeUndefined();
    expect(useRelayStore.getState().summarizing).toBe(false);
  });

  it('apiEnabled + autoSummary 时跳过 20 楼摘要提醒；关闭时仍提醒', async () => {
    enableApi();
    const chat = useChatStore.getState();
    for (let i = 0; i < 19; i++) chat.append({ role: 'user', content: `第${i + 1}轮` });
    await handleAiReply('第 20 楼回复。');
    expect(useChatStore.getState().messages.some((m) => m.content.startsWith(MK.summary))).toBe(false);

    // 对照：关闭自动摘要 → 下一个 20 倍数楼仍提醒
    useApiPrefs.setState({ autoSummary: false });
    for (let i = 0; i < 19; i++) chat.append({ role: 'user', content: `又${i + 1}轮` });
    await handleAiReply('第 40 楼回复。');
    expect(useChatStore.getState().messages.some((m) => m.content.startsWith(MK.summary))).toBe(true);
  });
});

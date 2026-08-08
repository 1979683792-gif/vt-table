/**
 * 快捷指令预设集（spec.md 7.10）：调查 / 社交 / 战斗 / 休整 四组。
 */
import type { QuickCommand } from '@/types';

export const QUICK_COMMAND_PRESETS: QuickCommand[] = [
  // 调查
  { id: 'qc-invest-1', group: '调查', label: '观察四周', payload: { kind: 'text', value: '我仔细观察四周，留意任何异常之处。' } },
  { id: 'qc-invest-2', group: '调查', label: '仔细聆听', payload: { kind: 'text', value: '我屏住呼吸，仔细聆听周围的动静。' } },
  { id: 'qc-invest-3', group: '调查', label: '检查线索', payload: { kind: 'text', value: '我凑近检查眼前的线索，不放过任何细节。' } },
  { id: 'qc-invest-4', group: '调查', label: '搜索房间', payload: { kind: 'text', value: '我系统地搜索这个房间，翻找可能藏有东西的地方。' } },
  { id: 'qc-invest-5', group: '调查', label: '提醒主持人格式', payload: { kind: 'text', value: '（场外提醒：你的协议块没有包裹在 ```ktp_xxx 围栏代码块里，请严格按格式输出。）' } },
  // 社交
  { id: 'qc-social-1', group: '社交', label: '追问', payload: { kind: 'text', value: '我追问道：「你刚才说的，能再讲详细一点吗？」' } },
  { id: 'qc-social-2', group: '社交', label: '套近乎', payload: { kind: 'text', value: '我试着与对方攀谈套近乎，博取好感。' } },
  { id: 'qc-social-3', group: '社交', label: '试探', payload: { kind: 'text', value: '我旁敲侧击地试探对方的真实意图。' } },
  { id: 'qc-social-4', group: '社交', label: '威慑', payload: { kind: 'text', value: '我沉下脸，用强硬的语气威慑对方。' } },
  // 战斗
  { id: 'qc-combat-1', group: '战斗', label: '攻击', payload: { kind: 'text', value: '我果断发起攻击！' } },
  { id: 'qc-combat-2', group: '战斗', label: '闪避', payload: { kind: 'text', value: '我全力闪避对方的攻击。' } },
  { id: 'qc-combat-3', group: '战斗', label: '拉开距离', payload: { kind: 'text', value: '我且战且退，试图拉开与对方的距离。' } },
  { id: 'qc-combat-4', group: '战斗', label: '明骰', payload: { kind: 'slash', value: '/roll d100 战斗检定' } },
  // 休整
  { id: 'qc-rest-1', group: '休整', label: '休息片刻', payload: { kind: 'text', value: '我找个安全的地方稍作休整，恢复精力。' } },
  { id: 'qc-rest-2', group: '休整', label: '整理物资', payload: { kind: 'text', value: '我清点并整理随身携带的物资。' } },
  { id: 'qc-rest-3', group: '休整', label: '推进时间', payload: { kind: 'slash', value: '/time ' } },
  { id: 'qc-rest-4', group: '休整', label: '记一笔备忘', payload: { kind: 'slash', value: '/note ' } },
];

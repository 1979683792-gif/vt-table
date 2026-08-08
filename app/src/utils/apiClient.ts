/**
 * OpenAI 兼容 API 客户端（Moonshot/Kimi、DeepSeek 等）：chat/completions 直连。
 * 非 2xx 抛中文错误；默认 180s 超时（可被调用方 signal 提前中止）。
 * DeepSeek V4 系列默认开启思考模式：思维链计入 max_tokens，
 * 且可能只在 message.reasoning_content 中返回内容。
 */
import type { ApiMessage } from '@/prompt/apiMessages';

export interface ApiPrefsLike {
  baseUrl: string;
  apiKey: string;
  model: string;
  /** 思考模式开关：'default' 不传递该字段（由服务商默认决定） */
  thinking?: 'default' | 'enabled' | 'disabled';
}

const TIMEOUT_MS = 180_000;

/** 模型名错误指引（400/404 且摘要提及 model 时追加） */
const MODEL_HINT =
  '；请确认模型名是否正确（DeepSeek 现役：deepseek-v4-pro / deepseek-v4-flash；Moonshot：moonshot-v1-8k / 32k / 128k）';

/** 合并外部 signal 与 180s 超时；返回 controller 与清理函数 */
function withTimeout(signal?: AbortSignal): { signal: AbortSignal; done: () => void; timedOut: () => boolean } {
  const ctrl = new AbortController();
  let timeout = false;
  const timer = setTimeout(() => {
    timeout = true;
    ctrl.abort();
  }, TIMEOUT_MS);
  const onAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) ctrl.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: ctrl.signal,
    timedOut: () => timeout,
    done: () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    },
  };
}

/** 读取响应错误摘要（截断 120 字） */
async function errorSummary(res: Response): Promise<string> {
  try {
    const text = await res.text();
    return text.replace(/\s+/g, ' ').slice(0, 120);
  } catch {
    return '';
  }
}

/**
 * 调 chat/completions，返回 assistant 文本（message.content）。
 * 失败抛 Error（中文信息）：401=密钥无效、429=额度或频率超限、其他=状态与摘要。
 * opts.allowReasoningOnly：仅测试连接回退 ping 使用——content 为空但
 * reasoning_content（思维链）非空时也算通过；真实游玩调用不得开启。
 */
export async function callChatCompletion(
  prefs: ApiPrefsLike,
  messages: ApiMessage[],
  opts?: { signal?: AbortSignal; maxTokens?: number; allowReasoningOnly?: boolean },
): Promise<string> {
  if (!prefs.apiKey) throw new Error('尚未填写 API Key（设置 → API 接入）。');
  const { signal, done, timedOut } = withTimeout(opts?.signal);
  let res: Response;
  try {
    res = await fetch(`${prefs.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${prefs.apiKey}`,
      },
      body: JSON.stringify({
        model: prefs.model,
        messages,
        temperature: 0.8,
        ...(opts?.maxTokens !== undefined ? { max_tokens: opts.maxTokens } : {}),
        ...(prefs.thinking === 'enabled' || prefs.thinking === 'disabled'
          ? { thinking: { type: prefs.thinking } }
          : {}),
      }),
      signal,
    });
  } catch (e) {
    done();
    if (e instanceof Error && e.name === 'AbortError') {
      if (timedOut()) throw new Error('API 请求超时（180 秒），请检查网络或服务状态。');
      throw new Error('API 请求已取消。');
    }
    throw new Error(`网络错误，无法连接 API：${e instanceof Error ? e.message : String(e)}`);
  }
  done();

  if (!res.ok) {
    const summary = await errorSummary(res);
    if (res.status === 401) throw new Error('API 密钥无效或未授权（401），请检查设置中的 API Key。');
    if (res.status === 429) throw new Error('API 额度不足或请求频率超限（429），请稍后重试或检查账户额度。');
    let err = `API 请求失败（${res.status}）：${summary || res.statusText}`;
    if ((res.status === 400 || res.status === 404) && /model/i.test(summary)) err += MODEL_HINT;
    throw new Error(err);
  }

  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new Error('API 返回了无法解析的响应（非 JSON）。');
  }
  const choice = (
    data as { choices?: { message?: { content?: unknown; reasoning_content?: unknown }; finish_reason?: unknown }[] }
  )?.choices?.[0];
  const content = choice?.message?.content;
  if (typeof content === 'string' && content.trim()) return content;
  // 思考模式容错（仅测试连接）：思维链非空说明模型已正常响应
  if (opts?.allowReasoningOnly) {
    const reasoning = choice?.message?.reasoning_content;
    if (typeof reasoning === 'string' && reasoning.trim()) return reasoning;
  }
  if (choice?.finish_reason === 'length') {
    throw new Error('输出 token 已用尽（思考模式会优先消耗 token）：请调大 max_tokens 或在设置中关闭思考模式。');
  }
  throw new Error('API 返回内容为空或结构异常。');
}

/**
 * 测试连接：首选 GET /models 校验密钥与模型名；
 * 端点不支持 /models 时回退到 chat ping（max_tokens=1024，容忍仅思维链响应）。
 */
export async function testConnection(
  prefs: ApiPrefsLike,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!prefs.apiKey) return { ok: false, error: '尚未填写 API Key（设置 → API 接入）。' };
  const { signal, done, timedOut } = withTimeout();
  let res: Response;
  try {
    res = await fetch(`${prefs.baseUrl.replace(/\/+$/, '')}/models`, {
      headers: { Authorization: `Bearer ${prefs.apiKey}` },
      signal,
    });
  } catch (e) {
    done();
    if (e instanceof Error && e.name === 'AbortError') {
      return {
        ok: false,
        error: timedOut()
          ? 'API 请求超时（180 秒），请检查网络或服务状态。'
          : 'API 请求已取消。',
      };
    }
    return { ok: false, error: `网络错误，无法连接 API：${e instanceof Error ? e.message : String(e)}` };
  }
  done();

  if (res.status === 401) {
    return { ok: false, error: 'API 密钥无效或未授权（401），请检查设置中的 API Key。' };
  }
  if (res.ok) {
    let ids: string[] = [];
    try {
      const data = (await res.json()) as { data?: { id?: unknown }[] };
      ids = Array.isArray(data?.data)
        ? data.data.map((m) => m.id).filter((id): id is string => typeof id === 'string' && !!id)
        : [];
    } catch {
      ids = [];
    }
    if (ids.length > 0 && !ids.includes(prefs.model)) {
      return {
        ok: false,
        error: `连接成功，但模型列表中找不到「${prefs.model}」。可用模型：${ids.join('，').slice(0, 120)}。`,
      };
    }
    return { ok: true };
  }

  // /models 不可用（404/405/501 等）：回退到 chat ping
  try {
    await callChatCompletion(prefs, [{ role: 'user', content: 'ping' }], {
      maxTokens: 1024,
      allowReasoningOnly: true,
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

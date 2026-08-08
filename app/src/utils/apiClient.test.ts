/**
 * apiClient：OpenAI 兼容调用的错误映射与成功解析（mock fetch，不打真实网络）。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { callChatCompletion, testConnection } from './apiClient';

const PREFS = { baseUrl: 'https://api.test/v1', apiKey: 'sk-test', model: 'test-model' };

function mockResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: `S${status}`,
    json: async () => body,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  } as Response;
}

describe('apiClient', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('成功：返回 assistant 文本，请求为 OpenAI 兼容格式', async () => {
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(mockResponse(200, { choices: [{ message: { content: '故事正文。' } }] }));
    const out = await callChatCompletion(PREFS, [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'hi' },
    ]);
    expect(out).toBe('故事正文。');
    const [url, init] = spy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.test/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test');
    const body = JSON.parse(init.body as string);
    expect(body.model).toBe('test-model');
    expect(body.temperature).toBe(0.8);
    expect(body.messages).toHaveLength(2);
  });

  it('401 → 密钥无效', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse(401, { error: 'bad key' }));
    await expect(callChatCompletion(PREFS, [{ role: 'user', content: 'x' }])).rejects.toThrow(
      '密钥无效',
    );
  });

  it('429 → 额度或频率超限', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse(429, 'rate limited'));
    await expect(callChatCompletion(PREFS, [{ role: 'user', content: 'x' }])).rejects.toThrow(
      '429',
    );
  });

  it('其他非 2xx → 状态码与摘要', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse(500, 'internal boom'));
    await expect(callChatCompletion(PREFS, [{ role: 'user', content: 'x' }])).rejects.toThrow(
      '500',
    );
    await expect(callChatCompletion(PREFS, [{ role: 'user', content: 'x' }])).rejects.toThrow(
      'internal boom',
    );
  });

  it('缺 API Key 直接报错，不发请求', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    await expect(
      callChatCompletion({ ...PREFS, apiKey: '' }, [{ role: 'user', content: 'x' }]),
    ).rejects.toThrow('API Key');
    expect(spy).not.toHaveBeenCalled();
  });

  it('网络异常 → 中文网络错误', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('ENOTFOUND'));
    await expect(callChatCompletion(PREFS, [{ role: 'user', content: 'x' }])).rejects.toThrow(
      '网络错误',
    );
  });

  it('thinking 开关：enabled/disabled 时请求体带 thinking 字段，default 时不带', async () => {
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(mockResponse(200, { choices: [{ message: { content: 'pong' } }] }));
    const bodyOf = (i: number) =>
      JSON.parse((spy.mock.calls[i] as unknown as [string, RequestInit])[1].body as string) as {
        thinking?: { type: string };
      };

    await callChatCompletion({ ...PREFS, thinking: 'enabled' }, [{ role: 'user', content: 'x' }]);
    expect(bodyOf(0).thinking).toEqual({ type: 'enabled' });

    await callChatCompletion({ ...PREFS, thinking: 'disabled' }, [{ role: 'user', content: 'x' }]);
    expect(bodyOf(1).thinking).toEqual({ type: 'disabled' });

    await callChatCompletion({ ...PREFS, thinking: 'default' }, [{ role: 'user', content: 'x' }]);
    expect('thinking' in bodyOf(2)).toBe(false);

    await callChatCompletion(PREFS, [{ role: 'user', content: 'x' }]);
    expect('thinking' in bodyOf(3)).toBe(false);
  });

  it('content 为空且 finish_reason=length → 输出 token 用尽的专属报错', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      mockResponse(200, { choices: [{ message: { content: '' }, finish_reason: 'length' }] }),
    );
    await expect(callChatCompletion(PREFS, [{ role: 'user', content: 'x' }])).rejects.toThrow(
      '输出 token 已用尽',
    );
  });

  it('content 为空且无 finish_reason=length → 保持原报错', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      mockResponse(200, { choices: [{ message: { content: '' }, finish_reason: 'stop' }] }),
    );
    await expect(callChatCompletion(PREFS, [{ role: 'user', content: 'x' }])).rejects.toThrow(
      'API 返回内容为空或结构异常',
    );
  });

  it('400 且摘要含 model → 追加模型名指引', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      mockResponse(400, { error: { message: 'Model Not Exist' } }),
    );
    await expect(callChatCompletion(PREFS, [{ role: 'user', content: 'x' }])).rejects.toThrow(
      'deepseek-v4-pro',
    );
  });

  it('testConnection：/models 成功且模型在列表中 → ok', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      mockResponse(200, { data: [{ id: 'test-model' }, { id: 'other-model' }] }),
    );
    const r = await testConnection(PREFS);
    expect(r).toEqual({ ok: true });
    const [url, init] = spy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.test/v1/models');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test');
  });

  it('testConnection：/models 成功但模型不在列表 → 报错并列出可用模型', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      mockResponse(200, { data: [{ id: 'deepseek-v4-pro' }, { id: 'deepseek-v4-flash' }] }),
    );
    const r = await testConnection(PREFS);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain('test-model');
      expect(r.error).toContain('deepseek-v4-pro');
      expect(r.error).toContain('deepseek-v4-flash');
    }
  });

  it('testConnection：/models 返回 404 → 回退 chat ping，仅思维链响应也判 ok', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/models')) return mockResponse(404, 'not found');
      return mockResponse(200, {
        choices: [{ message: { content: '', reasoning_content: '思考中……' }, finish_reason: 'stop' }],
      });
    });
    const r = await testConnection(PREFS);
    expect(r).toEqual({ ok: true });
    expect(spy).toHaveBeenCalledTimes(2);
    // 回退 ping 给足思考模式 token 额度
    const body = JSON.parse(
      (spy.mock.calls[1] as unknown as [string, RequestInit])[1].body as string,
    ) as { max_tokens: number };
    expect(body.max_tokens).toBe(1024);
  });

  it('testConnection：/models 返回 404，ping 也失败 → 带回错误', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/models')) return mockResponse(404, 'not found');
      return mockResponse(200, { choices: [{ message: { content: '' }, finish_reason: 'stop' }] });
    });
    const r = await testConnection(PREFS);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('API 返回内容为空或结构异常');
  });

  it('testConnection：/models 返回 401 → 密钥无效', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse(401, 'nope'));
    const bad = await testConnection(PREFS);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toContain('密钥无效');
  });
});

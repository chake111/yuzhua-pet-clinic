export function sanitizeOutputText(text) {
  return String(text || '')
    .replace(/@/g, '@\u200b')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function sanitizeErrorText(text) {
  return String(text || 'unknown error')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, 'sk-[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240)
}

export async function runWithConcurrency(tasks, limit = 3) {
  const results = new Array(tasks.length)
  let nextIdx = 0

  async function worker() {
    while (true) {
      const idx = nextIdx++
      if (idx >= tasks.length) break
      results[idx] = await tasks[idx]()
    }
  }

  const workers = Array.from({ length: Math.min(limit, tasks.length) }, () => worker())
  await Promise.all(workers)
  return results
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function buildRequestInit(init, timeoutMs) {
  if (init?.signal || typeof AbortSignal?.timeout !== 'function' || !(timeoutMs > 0)) {
    return init
  }
  return { ...init, signal: AbortSignal.timeout(timeoutMs) }
}

function computeRetryDelayMs(res, attempt, baseDelayMs) {
  const retryAfter = Number(res.headers?.get?.('retry-after') || 0)
  if (retryAfter > 0) {
    return Math.min(retryAfter * 1000, 15000)
  }
  return baseDelayMs * Math.pow(2, attempt)
}

function isRetryableStatus(status) {
  return status === 429 || status === 502 || status === 503 || status === 504
}

function resolveErrorRetry({ err, attempt, maxRetries, timeoutRetries, maxTimeoutRetries, baseDelayMs }) {
  const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError'
  if (isTimeout) {
    if (timeoutRetries < maxTimeoutRetries && attempt < maxRetries) {
      return { retry: true, delayMs: baseDelayMs, timeoutInc: 1 }
    }
    return { retry: false, delayMs: 0, timeoutInc: 0 }
  }
  if (attempt < maxRetries) {
    return { retry: true, delayMs: baseDelayMs * Math.pow(2, attempt), timeoutInc: 0 }
  }
  return { retry: false, delayMs: 0, timeoutInc: 0 }
}

export async function fetchWithRetry(
  url,
  init,
  { fetchImpl = fetch, maxRetries = 3, maxTimeoutRetries = 1, baseDelayMs = 1000, timeoutMs = 90000 } = {}
) {
  let lastErr
  let timeoutRetries = 0
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetchImpl(url, buildRequestInit(init, timeoutMs))
      if (isRetryableStatus(res.status) && attempt < maxRetries) {
        await sleep(computeRetryDelayMs(res, attempt, baseDelayMs))
        continue
      }
      return res
    } catch (err) {
      lastErr = err
      const plan = resolveErrorRetry({ err, attempt, maxRetries, timeoutRetries, maxTimeoutRetries, baseDelayMs })
      if (!plan.retry) throw err
      timeoutRetries += plan.timeoutInc
      await sleep(plan.delayMs)
    }
  }
  throw lastErr
}

export function detectApiFormat(reviewer) {
  if (reviewer?.api_format === 'anthropic') return 'anthropic'
  if (reviewer?.provider === 'anthropic') return 'anthropic'
  if (/anthropic\.com/i.test(String(reviewer?.base_url || ''))) return 'anthropic'
  return 'openai'
}

export function stripJsonFences(raw) {
  const trimmed = String(raw || '').trim()
  const fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed)
  return fenceMatch ? fenceMatch[1].trim() : trimmed
}

export function mergeExtraBody(payload, reviewer) {
  const extra = reviewer?.extra_body
  if (!extra || typeof extra !== 'object' || Array.isArray(extra)) {
    return payload
  }
  return { ...extra, ...payload }
}

async function callAnthropicEndpoint({
  reviewer,
  apiKey,
  messages,
  baseUrl,
  temperature,
  maxTokens,
  fetchImpl,
  baseDelayMs,
  timeoutMs,
}) {
  const systemMsg = messages.find((m) => m.role === 'system')?.content || ''
  const userMsgs = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }))

  const anthropicBody = mergeExtraBody(
    {
      model: reviewer.model_id,
      max_tokens: maxTokens,
      temperature,
      system: systemMsg,
      messages: userMsgs,
    },
    reviewer
  )

  const res = await fetchWithRetry(
    `${baseUrl}/messages`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(anthropicBody),
    },
    { fetchImpl, baseDelayMs, timeoutMs }
  )
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    const err = new Error(`Anthropic HTTP ${res.status}: ${errText.slice(0, 200)}`)
    err.status = res.status
    throw err
  }
  const data = await res.json()
  const content = Array.isArray(data.content)
    ? data.content.map((c) => c.text || '').join('')
    : ''
  return { content, usedFallback: false }
}

async function callOpenAiEndpoint({
  reviewer,
  apiKey,
  messages,
  baseUrl,
  temperature,
  useSchema,
  schemaName,
  schema,
  fetchImpl,
  baseDelayMs,
  timeoutMs,
}) {
  const body = mergeExtraBody(
    {
      model: reviewer.model_id,
      temperature,
      messages,
    },
    reviewer
  )
  if (useSchema && schema) {
    body.response_format = {
      type: 'json_schema',
      json_schema: {
        name: schemaName || 'response_schema',
        strict: true,
        schema,
      },
    }
  } else if (useSchema === false) {
    body.response_format = { type: 'json_object' }
  }

  const res = await fetchWithRetry(
    `${baseUrl}/chat/completions`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    },
    { fetchImpl, baseDelayMs, timeoutMs }
  )

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    const err = new Error(`OpenAI-compat HTTP ${res.status}: ${errText.slice(0, 200)}`)
    err.status = res.status
    throw err
  }
  const data = await res.json()
  const content = data?.choices?.[0]?.message?.content || ''
  return { content, usedFallback: false }
}

export async function callModelEndpoint({
  reviewer,
  apiKey,
  messages,
  useSchema = false,
  schemaName = '',
  schema = null,
  maxTokens = 2048,
  fetchImpl = fetch,
  baseDelayMs = 1000,
  timeoutMs = 90000,
}) {
  const format = detectApiFormat(reviewer)
  const baseUrl = String(reviewer.base_url || '').replace(/\/$/, '')
  const temperature = typeof reviewer.temperature === 'number' ? reviewer.temperature : 0.1

  if (format === 'anthropic') {
    return callAnthropicEndpoint({
      reviewer,
      apiKey,
      messages,
      baseUrl,
      temperature,
      maxTokens,
      fetchImpl,
      baseDelayMs,
      timeoutMs,
    })
  }

  return callOpenAiEndpoint({
    reviewer,
    apiKey,
    messages,
    baseUrl,
    temperature,
    useSchema,
    schemaName,
    schema,
    fetchImpl,
    baseDelayMs,
    timeoutMs,
  })
}

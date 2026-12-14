import { truncate } from "./util.js";

// 通用云端对话原语：歌词优化（核心音频）与提示词插件共用，不含任何提示词功能逻辑。

export class PromptOptimizeError extends Error {
  constructor(message, { status = 500, code = "prompt_optimize_failed", details } = {}) {
    super(message);
    this.name = "PromptOptimizeError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function describeEmptyCloudOutput(label, info = {}) {
  const finish = String(info.finishReason || "").toLowerCase();
  const used = info.completionTokens != null ? `输出预算已用 ${info.completionTokens} token` : "";
  const think = info.reasoningTokens != null
    ? `，其中思考 ${info.reasoningTokens} token`
    : info.reasoningChars
      ? `，思考正文 ${info.reasoningChars} 字`
      : "";
  if (finish === "length") {
    return [`云端模型把输出预算全花在思考上，正文被截断（finish_reason=length${used ? "，" + used : ""}${think}）。请换不做长思考的模型，或由维护者提高输出预算。`, { code: "cloud_reasoning_truncated", info }];
  }
  return [`云端 API 返回了空${label}（finish_reason=${info.finishReason || "未知"}${used ? "，" + used : ""}${think}）。`, { code: "no_prompt_output", info }];
}

function cloudChatUrl(baseUrl) {
  const url = String(baseUrl || "").trim().replace(/\/+$/, "");
  if (!url) throw new PromptOptimizeError("云端 API 未配置 Base URL", { status: 400, code: "cloud_not_configured" });
  if (/\/chat\/completions$/i.test(url)) return url;
  if (/\/v\d+$/i.test(url)) return `${url}/chat/completions`;
  return `${url}/v1/chat/completions`;
}

function cloudContent(data) {
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part === "string" ? part : part?.text || "")).join("");
  }
  return "";
}

function assertCloudBaseUrl(raw) {
  let url;
  try {
    url = new URL(String(raw));
  } catch {
    throw new PromptOptimizeError("云端 Base URL 无效", { status: 400, code: "cloud_invalid_url" });
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new PromptOptimizeError("云端 Base URL 只支持 http/https", { status: 400, code: "cloud_invalid_url" });
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const isPrivate =
    host === "localhost" ||
    host === "::1" ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^(fc|fd)[0-9a-f]{2}:/.test(host) ||
    /^fe80:/.test(host) ||
    host.endsWith(".local");
  if (isPrivate && String(process.env.ALLOW_PRIVATE_CLOUD || "") !== "1") {
    throw new PromptOptimizeError("云端 Base URL 指向本机或内网地址，已拒绝；如确需本地模型，请设置 ALLOW_PRIVATE_CLOUD=1", { status: 400, code: "cloud_private_url" });
  }
  return url.toString();
}

export async function cloudChat({ system, userText, images = [], cloud = {}, signal, temperature = 0.6, maxTokens = 4096, responseFormat }) {
  const baseUrl = String(cloud.baseUrl || "").trim();
  const apiKey = String(cloud.apiKey || "").trim();
  const model = String(cloud.model || "").trim();
  if (!baseUrl || !apiKey || !model) {
    throw new PromptOptimizeError("云端 API 未配置：请先在设置中填写 Base URL、API Key 和模型", { status: 400, code: "cloud_not_configured" });
  }
  assertCloudBaseUrl(baseUrl);
  const endpoint = cloudChatUrl(baseUrl);
  const userContent = images.length
    ? [{ type: "text", text: userText }, ...images.map((url) => ({ type: "image_url", image_url: { url } }))]
    : userText;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("云端 API 超时")), 120000);
  const onAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  const started = Date.now();
  let attemptMaxTokens = maxTokens;
  const post = async (requestTemperature, requestMaxTokens = attemptMaxTokens) => {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: userContent },
        ],
        temperature: requestTemperature,
        max_tokens: requestMaxTokens,
        ...(responseFormat ? { response_format: responseFormat } : {}),
      }),
      signal: controller.signal,
    });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return { response, text, data };
  };
  try {
    let { response, text, data } = await post(temperature);
    if (!response.ok && temperature !== 1) {
      const message = data?.error?.message || data?.message || text || "";
      // Kimi 等思考模型只接受 temperature=1；按报错重试一次，不维护模型名白名单。
      if (/invalid temperature|only\s+1\s+is\s+allowed|temperature.*not\s+supported/i.test(String(message))) {
        ({ response, text, data } = await post(1));
      }
    }
    // 部分 OpenAI 兼容网关对单次输出上限有更小的硬限制（如 8192/16384）：带限自动降档重试，最多两档。
    while (!response.ok && attemptMaxTokens > 8192 && /max.?_?tokens|token limit|输出 token|输出长度/i.test(String(data?.error?.message || data?.message || text || ""))) {
      attemptMaxTokens = Math.floor(attemptMaxTokens / 2);
      ({ response, text, data } = await post(temperature));
    }
    if (!response.ok) {
      const message = data?.error?.message || data?.message || text || `HTTP ${response.status}`;
      const imageHint = images.length && [400, 415, 422].includes(response.status)
        ? "（若当前模型不支持图片输入，请换支持视觉的模型或改用本地优化）"
        : "";
      throw new PromptOptimizeError(`云端 API 失败：${truncate(String(message), 800)}${imageHint}`, { status: 502, code: "cloud_api_failed", details: data });
    }
    const envelope = data && data.base_resp;
    if (envelope && Number(envelope.status_code) !== 0) {
      throw new PromptOptimizeError(
        `云端 API 失败：${truncate(String(envelope.status_msg || "base_resp status " + envelope.status_code), 800)}（base_resp.status_code=${envelope.status_code}）`,
        { status: 502, code: "cloud_api_failed", details: data },
      );
    }
    if (data && data.error && !data.choices) {
      const message = data.error.message || data.error;
      throw new PromptOptimizeError(`云端 API 失败：${truncate(String(message), 800)}`, { status: 502, code: "cloud_api_failed", details: data });
    }
    return {
      content: cloudContent(data),
      model,
      elapsedMs: Date.now() - started,
      finishReason: data?.choices?.[0]?.finish_reason || "",
      reasoningChars: String(data?.choices?.[0]?.message?.reasoning_content || "").length,
      completionTokens: data?.usage?.completion_tokens ?? null,
      reasoningTokens: data?.usage?.completion_tokens_details?.reasoning_tokens ?? null,
    };
  } catch (error) {
    if (error instanceof PromptOptimizeError) throw error;
    if (error?.name === "AbortError") {
      throw new PromptOptimizeError("云端 API 请求已取消或超时", { status: 504, code: "cloud_api_timeout" });
    }
    throw new PromptOptimizeError(`云端 API 请求失败：${error?.message || error}`, { status: 502, code: "cloud_api_failed" });
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", onAbort);
  }
}

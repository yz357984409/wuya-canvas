// 整剧创作代理 + 显存调度员（vram-guard）
// 转发：/comfy/* -> 8192，/llm/* -> 8193（Strata Qwen4，由 llama.cpp 槽位壳拉起），/studio/* -> 8310
// 2026-12-12：推理引擎彻底换成 Strata(Qwen4)，原生顶替 llama.cpp 在 8193 的位置（/health /props /v1/chat/completions 全兼容，且接受 model:"local"）。
//   本代理只做：转发 + 8193 没起时拉起槽位壳 + 让 comfy /free 腾显存。无模型改写、无转发 shim。
import http from "node:http";
import { spawn } from "node:child_process";

const PORT = 8292;
const TARGETS = {
  "/comfy/": { host: "127.0.0.1", port: 8192 },
  "/llm/": { host: "127.0.0.1", port: 8193 },
  "/studio/": { host: "127.0.0.1", port: 8310 },
};
const COMFY = "http://127.0.0.1:8192";
// 2026-12-13：切到 UD-IQ4_XS（--mtp off）。直接 spawn strata.cmd launch，不再走 .NET 壳 llama-server.exe。
const STRATA_CMD = "G:\\Strata\\terminal\\0.1.78\\bin\\strata.cmd";
const STRATA_ARGS = 'launch --model ud-iq4_xs --family qwen4-35b-a3b --model-path "H:\\iq4xs" --data-dir "H:\\q4data" --context 32k --vision off --mtp off --port 8193 --no-tui --yes --restart';
const HEALTH = "http://127.0.0.1:8193/health";

const guard = { llmInflight: 0, llmLastActiveAt: 0, lastFreeAt: 0, lastAction: "" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function postJson(url, body, timeout = 8000) {
  return fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(timeout) }).catch(() => {});
}
async function up() { try { const r = await fetch(HEALTH, { signal: AbortSignal.timeout(3000) }); return r.ok; } catch (e) { return false; } }

let starting = null;
function ensureStrata() {
  // 引擎由 app 主进程(ENGINES.llama.launch -> serve.server)常驻在 8193；本代理只探测、不重复拉起，避免抢端口。
  return up();
}

const server = http.createServer(async (req, res) => {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Access-Control-Allow-Headers": "*" };
  if (req.method === "OPTIONS") { res.writeHead(204, cors); res.end(); return; }

  if (req.url.startsWith("/vram-guard/status")) {
    res.writeHead(200, { "content-type": "application/json", ...cors });
    res.end(JSON.stringify({ ...guard, now: Date.now(), lastActionLabel: guard.lastAction }));
    return;
  }

  const hit = Object.keys(TARGETS).find((p) => req.url.startsWith(p));
  if (!hit) { res.writeHead(404, cors); res.end("not found"); return; }

  if (hit === "/llm/") {
    guard.llmInflight += 1; guard.llmLastActiveAt = Date.now();
    res.on("close", () => { guard.llmInflight -= 1; });
    if (Date.now() - guard.lastFreeAt > 30000) {
      guard.lastFreeAt = Date.now();
      postJson(`${COMFY}/free`, { unload_models: true, free_memory: true });
      guard.lastAction = "请求 comfy /free 释放缓存模型";
    }
    if (!(await ensureStrata())) { res.writeHead(503, { "content-type": "application/json", ...cors }); res.end(JSON.stringify({ error: { message: "Strata(Qwen4) 未就绪" } })); return; }
  }

  const t = TARGETS[hit];
  const p = req.url.slice(hit.length - 1);
  const upstream = http.request(
    { host: t.host, port: t.port, path: p, method: req.method, headers: { ...req.headers, host: `${t.host}:${t.port}` } },
    (ur) => {
      const h = {};
      for (const [k, v] of Object.entries(ur.headers)) if (!String(k).toLowerCase().startsWith("access-control-")) h[k] = v;
      Object.assign(h, cors);
      res.writeHead(ur.statusCode, h);
      ur.pipe(res);
    }
  );
  upstream.on("error", (e) => { res.writeHead(502, cors); res.end("upstream error: " + e.message); });
  req.pipe(upstream);
});

server.listen(PORT, "127.0.0.1", () => console.log(`drama-proxy on ${PORT} (llm->8193 Strata)`));

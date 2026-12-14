// 桥接入口：转发到随包分发的 dist-core/core-loader.cjs（V8 字节码核心）。
// 由 launcher/start.mjs 以 spawnGateway 启动，环境变量（PORT/COMFY_URL 等）由核心自行读取。
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const loader = path.join(here, "..", "dist-core", "core-loader.cjs");
const req = createRequire(import.meta.url);
process.on("exit", () => {}); // 保持事件循环语义与直接运行一致
req(loader);
// 若核心未挂起进程，则用 setInterval 兜底，避免 ESM 主模块结束即退出
setInterval(() => {}, 1 << 30);

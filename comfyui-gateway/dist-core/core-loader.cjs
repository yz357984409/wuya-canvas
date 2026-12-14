// core-loader.cjs — 加载 core.jsc（V8 字节码，brotli 压缩）。由 tools/build-core-binary.mjs 生成，勿手改。
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const v8 = require("node:v8");
const zlib = require("node:zlib");
const { createRequire } = require("node:module");
const { pathToFileURL } = require("node:url");

v8.setFlagsFromString("--no-lazy");
v8.setFlagsFromString("--no-flush-bytecode");

const dir = __dirname;
const cached = zlib.brotliDecompressSync(fs.readFileSync(path.join(dir, "core.jsc")));
const sourceLength = cached.readUInt32LE(8);
const dummy = '"' + String.fromCharCode(0x200b).repeat(Math.max(0, sourceLength - 2)) + '"';
const script = new vm.Script(dummy, { cachedData: cached, filename: path.join(dir, "core.mjs") });
if (script.cachedDataRejected) {
  console.error("[core-binary] V8 bytecode rejected: node runtime mismatch (expected node " + process.versions.node + ")?");
  process.exit(1);
}
const program = script.runInThisContext();
if (typeof program !== "function") {
  console.error("[core-binary] unexpected bytecode payload");
  process.exit(1);
}
const metaUrl = pathToFileURL(__filename).href;
Promise.resolve(program(createRequire(__filename), (specifier) => import(specifier), metaUrl)).catch((error) => {
  console.error("[core-binary]", (error && error.stack) || error);
  process.exit(1);
});

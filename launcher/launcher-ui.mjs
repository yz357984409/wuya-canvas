import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"]);
const VIDEO_EXT = new Set([".mp4", ".webm", ".mov", ".mkv"]);
const AUDIO_EXT = new Set([".mp3", ".wav", ".flac", ".ogg", ".m4a"]);
const SKIP_DIRS = new Set(["node_modules", ".git", "models", "custom_nodes", "input", "temp", "__pycache__"]);

export function readVersion(root) {
  try {
    return String(fs.readFileSync(path.join(root, "VERSION"), "utf8")).trim();
  } catch {
    return "";
  }
}

function isTargetRoot(root) {
  return Boolean(
    fs.existsSync(path.join(root, "VERSION")) &&
      fs.existsSync(path.join(root, "comfyui-gateway", "src", "server.js")) &&
      fs.existsSync(path.join(root, "infinite-canvas", "web", "dist", "index.html")),
  );
}

function updateInfo(root) {
  if (fs.existsSync(path.join(root, ".git"))) return { available: true, reason: "" };
  return { available: false, reason: "不是 git 仓库，未接入可靠更新源" };
}

export function resolveLauncherTargets({ root, baseDir, configured = [], gatewayPort = 8190, canvasPort = 3000 }) {
  const targets = [];
  const seen = new Set();
  const add = (entry, fallbackId, fallbackLabel) => {
    const targetRoot = path.resolve(baseDir, String(entry?.root || "."));
    if (seen.has(targetRoot) || !isTargetRoot(targetRoot)) return;
    seen.add(targetRoot);
    targets.push({
      id: String(entry?.id || fallbackId),
      label: String(entry?.label || fallbackLabel),
      root: targetRoot,
      version: readVersion(targetRoot),
      note: String(entry?.note || (targetRoot === path.resolve(root) ? "当前安装" : "可切换")),
      gatewayDir: path.join(targetRoot, "comfyui-gateway"),
      canvasDist: path.join(targetRoot, "infinite-canvas", "web", "dist"),
      gatewayPort,
      canvasPort,
      update: updateInfo(targetRoot),
    });
  };
  for (const entry of Array.isArray(configured) ? configured : []) add(entry, "target", "画布版本");
  add({ id: "current", label: "本机", root }, "current", "本机");
  return targets;
}

export function currentTarget(targets, activeTargetId) {
  return targets.find((target) => target.id === activeTargetId) || targets[0] || null;
}

export function switchGuard({ running, activeTargetId, targetId }) {
  if (!running) return "";
  if (String(targetId) !== String(activeTargetId)) return "切换前需先停止当前画布。";
  return "";
}

function sourceLabel(sources) {
  const list = Array.isArray(sources) ? sources : [];
  const first = list.find((item) => item && (item.url || item.label || item.kind));
  if (!first) return "";
  if (first.url) {
    try {
      return new URL(first.url).hostname.replace(/^www\./, "");
    } catch {
      return first.url;
    }
  }
  return first.label || first.kind || "";
}

function normalizeResourceItem(item, membership, disabledByResource) {
  const status = item.status === "present"
    ? "installed"
    : item.status === "blocked"
      ? "blocked"
      : String(item.status || "").includes("partial")
        ? "partial"
        : "missing";
  const id = String(item.id || "");
  return {
    id,
    label: item.label || id,
    type: item.type || "model",
    target: item.target || "",
    size: Number(item.size) || 0,
    actualSize: Number(item.actualSize) || 0,
    license: item.license || "",
    note: item.note || "",
    sourceLabel: sourceLabel(item.sources),
    downloadable: item.downloadable !== false,
    status,
    statusRaw: item.status || "",
    present: status === "installed",
    matchedBy: item.matchedBy || "",
    matchedFile: item.matchedFile || "",
    sizeMismatch: item.sizeMismatch || "",
    overridden: Boolean(item.overridden),
    overriddenBy: item.overriddenBy || "",
    requires: Array.isArray(item.requires) ? item.requires : [],
    packIds: membership.get(id) || [],
    enableWorkflows: disabledByResource.get(id) || [],
  };
}

function packItemList(rawItems, resourcesById, membership, disabledByResource) {
  return (Array.isArray(rawItems) ? rawItems : [])
    .map((item) => resourcesById.get(item.id) || (item?.id ? normalizeResourceItem(item, membership, disabledByResource) : null))
    .filter(Boolean);
}

export function normalizeResources(raw, assistantStatus = null) {
  const packList = Array.isArray(raw?.packs) ? raw.packs : [];
  const membership = new Map();
  for (const pack of packList) {
    const ids = [
      ...(pack.resourceIds || []),
      ...(pack.optionalIds || []),
      ...(pack.requiredItems || []).map((item) => item.id),
      ...(pack.optionalItems || []).map((item) => item.id),
    ];
    for (const id of ids) {
      if (!id) continue;
      if (!membership.has(id)) membership.set(id, []);
      if (!membership.get(id).includes(pack.id)) membership.get(id).push(pack.id);
    }
  }
  const disabledByResource = new Map();
  for (const pack of packList) {
    for (const workflow of pack.workflowDependencies || []) {
      if (workflow.enabled !== false) continue;
      for (const resource of workflow.resources || []) {
        if (!disabledByResource.has(resource.id)) disabledByResource.set(resource.id, []);
        disabledByResource.get(resource.id).push({ id: workflow.id, label: workflow.label || workflow.id, enabled: false });
      }
    }
  }

  const resources = (raw?.resources || []).map((item) => normalizeResourceItem(item, membership, disabledByResource));
  const resourcesById = new Map(resources.map((item) => [item.id, item]));
  const agentPack = packList.find((pack) => pack.runtime);
  if (agentPack?.runtime) {
    const runtime = {
      id: "agent_runtime",
      label: "内置 Agent 运行时（含 pi Agent）",
      type: "runtime",
      target: agentPack.runtime.target || "assistant/runtime.zip",
      size: Number(agentPack.runtime.size) || 0,
      license: "MIT",
      sourceLabel: "内置 / 魔搭",
      downloadable: true,
      status: assistantStatus?.available ? "installed" : "missing",
      statusRaw: assistantStatus?.available ? "present" : "missing",
      present: Boolean(assistantStatus?.available),
      packIds: [agentPack.id],
      enableWorkflows: [],
      special: "runtime",
    };
    resources.unshift(runtime);
    resourcesById.set(runtime.id, runtime);
  }

  const packs = packList.map((pack) => {
    const hasRichItems = Array.isArray(pack.requiredItems) || Array.isArray(pack.optionalItems);
    let requiredItems;
    let optionalItems;
    if (hasRichItems) {
      requiredItems = packItemList(pack.requiredItems, resourcesById, membership, disabledByResource);
      optionalItems = packItemList(pack.optionalItems, resourcesById, membership, disabledByResource);
    } else {
      const optionalIds = new Set(Array.isArray(pack.optionalIds) ? pack.optionalIds : []);
      const ids = Array.isArray(pack.resourceIds) ? pack.resourceIds : [];
      requiredItems = ids.filter((id) => !optionalIds.has(id)).map((id) => resourcesById.get(id)).filter(Boolean);
      optionalItems = [...optionalIds].map((id) => resourcesById.get(id)).filter(Boolean);
    }
    if (pack.id === agentPack?.id && agentPack.runtime) {
      const runtime = resourcesById.get("agent_runtime");
      if (runtime) requiredItems = [runtime];
    }
    const requiredMissing = requiredItems.filter((item) => item.status !== "installed");
    const optionalMissing = optionalItems.filter((item) => item.status !== "installed");
    const workflows = (pack.workflowDependencies || []).map((workflow) => ({
      id: workflow.id,
      label: workflow.label || workflow.id,
      available: workflow.available !== false,
      enabled: workflow.enabled !== false,
      modelVisible: workflow.modelVisible !== false,
      missing: Number(workflow.missing) || 0,
      missingSize: Number(workflow.missingSize) || 0,
      problems: Array.isArray(workflow.problems) ? workflow.problems : [],
      resources: (workflow.resources || []).map((item) => resourcesById.get(item.id)).filter(Boolean),
    }));
    return {
      id: pack.id,
      label: pack.label || pack.id,
      description: pack.description || "",
      planned: Boolean(pack.planned),
      eligible: pack.eligible !== false,
      recommended: Boolean(pack.recommended),
      optional: Boolean(pack.optional),
      family: pack.family || "",
      runtime: pack.runtime || null,
      mainModel: pack.mainModel || null,
      requiredItems,
      optionalItems,
      workflowDependencies: workflows,
      total: requiredItems.length,
      present: requiredItems.length - requiredMissing.length,
      missing: pack.planned ? 0 : requiredMissing.length,
      missingSize: requiredMissing.reduce((sum, item) => sum + (Number(item.size) || 0), 0),
      optionalTotal: optionalItems.length,
      optionalPresent: optionalItems.length - optionalMissing.length,
      optionalMissing: optionalMissing.length,
      optionalSize: optionalMissing.reduce((sum, item) => sum + (Number(item.size) || 0), 0),
      count: requiredItems.length + optionalItems.length,
    };
  }).filter((pack) => pack.count > 0 || pack.workflowDependencies.length > 0);

  const covered = new Set(packs.flatMap((pack) => [...pack.requiredItems, ...pack.optionalItems].map((item) => item.id)));
  const orphans = resources.filter((item) => item.special !== "runtime" && !covered.has(item.id));
  if (orphans.length) {
    const requiredMissing = orphans.filter((item) => item.status !== "installed");
    packs.push({
      id: "other",
      label: "其他资源",
      description: "未归入资源包的单体资源。",
      planned: false,
      eligible: true,
      recommended: false,
      optional: true,
      family: "",
      runtime: null,
      mainModel: null,
      requiredItems: orphans,
      optionalItems: [],
      workflowDependencies: [],
      total: orphans.length,
      present: orphans.length - requiredMissing.length,
      missing: requiredMissing.length,
      missingSize: requiredMissing.reduce((sum, item) => sum + (Number(item.size) || 0), 0),
      optionalTotal: 0,
      optionalPresent: 0,
      optionalMissing: 0,
      optionalSize: 0,
      count: orphans.length,
    });
  }

  const counts = { all: resources.length, installed: 0, missing: 0 };
  for (const item of resources) {
    if (item.status === "installed") counts.installed += 1;
    else counts.missing += 1;
  }
  return {
    ok: true,
    at: new Date().toISOString(),
    indexVersion: raw?.indexVersion || "",
    comfyRoot: raw?.comfyRoot || "",
    comfyReachable: raw?.comfyReachable === true,
    hardware: raw?.hardware || null,
    counts,
    packs,
    resources,
    job: null,
  };
}

export async function scanAssets(outputDir, { limit = 5000, includeItems = false, itemLimit = 160 } = {}) {
  const result = { images: 0, videos: 0, audios: 0, favorites: null, totalBytes: 0, recent: [], outputDir };
  const images = [];
  const items = [];
  let scanned = 0;
  const walk = async (dir, depth) => {
    if (depth > 4 || scanned > limit) return;
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (scanned > limit) break;
      if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      let stat;
      try {
        stat = await fsp.stat(full);
      } catch {
        continue;
      }
      scanned += 1;
      const ext = path.extname(entry.name).toLowerCase();
      const record = { name: path.basename(full), rel: path.relative(outputDir, full).replaceAll("\\", "/"), size: stat.size, mtime: stat.mtimeMs };
      if (IMAGE_EXT.has(ext)) {
        result.images += 1;
        result.totalBytes += stat.size;
        images.push(record);
        items.push({ ...record, kind: "image" });
      } else if (VIDEO_EXT.has(ext)) {
        result.videos += 1;
        result.totalBytes += stat.size;
        items.push({ ...record, kind: "video" });
      } else if (AUDIO_EXT.has(ext)) {
        result.audios += 1;
        result.totalBytes += stat.size;
        items.push({ ...record, kind: "audio" });
      }
    }
  };
  await walk(outputDir, 0);
  images.sort((a, b) => b.mtime - a.mtime);
  result.recent = images.slice(0, 4).map((item) => ({ name: item.name, url: `/api/launcher/thumb?rel=${encodeURIComponent(item.rel)}` }));
  if (includeItems) {
    result.items = items
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, itemLimit)
      .map((item) => ({
        ...item,
        url: `/api/launcher/file?rel=${encodeURIComponent(item.rel)}`,
        thumb: item.kind === "image" ? `/api/launcher/thumb?rel=${encodeURIComponent(item.rel)}` : "",
      }));
  }
  return result;
}

export function buildCheckup({ target, resourcesStatus, comfyStats, gatewayHealth }) {
  const comfyRoot = resourcesStatus?.comfyRoot || "";
  const modelRoots = resourcesStatus?.modelRoots || {};
  const modelDirs = Object.values(modelRoots).flat().filter((item) => typeof item === "string" && item);
  const existingModelDirs = modelDirs.filter((dir) => fs.existsSync(dir));
  const outputDir = path.join(target?.root || "", "comfyui-gateway", "data", "outputs");
  let outputWritable = false;
  try {
    fs.accessSync(outputDir, fs.constants.W_OK);
    outputWritable = true;
  } catch {}
  const directoryStatus = !comfyRoot || !fs.existsSync(comfyRoot) || !outputWritable ? "fail" : existingModelDirs.length === modelDirs.length ? "pass" : "warn";
  const directoryDetails = [
    `ComfyUI：${comfyRoot || "未识别"}（${comfyRoot && fs.existsSync(comfyRoot) ? "存在" : "缺失"}）`,
    `模型目录：${existingModelDirs.length}/${modelDirs.length} 个存在`,
    `输出目录：${outputDir}（${outputWritable ? "可写" : "不可写"}）`,
  ];

  let registryEntries = [];
  try {
    const registry = JSON.parse(fs.readFileSync(path.join(target?.root || "", "comfyui-gateway", "workflows", "registry.json"), "utf8"));
    registryEntries = Array.isArray(registry) ? registry : registry.workflows || registry.items || [];
  } catch {}
  const missingWorkflowFiles = registryEntries.filter((entry) => !entry?.file || !fs.existsSync(path.join(target.root, "comfyui-gateway", "workflows", entry.file)));
  const summary = resourcesStatus?.summary || {};
  const workflowStatus = missingWorkflowFiles.length ? "fail" : summary.missing > 0 ? "warn" : "pass";
  const workflowDetails = [
    `registry：${registryEntries.length} 条，文件缺失 ${missingWorkflowFiles.length} 个`,
    `资源索引：已安装 ${summary.present ?? "—"}/${summary.resources ?? "—"}，缺失 ${summary.missing ?? "—"}`,
    `网关工作流：${gatewayHealth?.workflows?.count ?? "—"} 个可用`,
  ];

  const comfyVersion = comfyStats?.system?.comfyui_version || "";
  const gatewayReachable = gatewayHealth?.comfy?.reachable === true;
  const comfyOk = Boolean(comfyVersion);
  const comfyStatus = comfyOk ? "pass" : gatewayReachable ? "warn" : "fail";
  const comfyDetails = [
    `握手：/system_stats ${comfyOk ? "成功" : "超时"}`,
    `网关侧可达：${gatewayReachable ? "是" : "否"}`,
    `版本：${comfyVersion || "—"}`,
    `Python：${comfyStats?.system?.python_version || "—"}`,
  ];
  return {
    ok: true,
    at: new Date().toISOString(),
    targetId: target?.id || "",
    checks: [
      {
        id: "directories",
        label: "目录可识别",
        status: directoryStatus,
        summary: directoryStatus === "pass" ? "路径与写入正常" : directoryStatus === "warn" ? "部分目录缺失" : "路径或写入异常",
        details: directoryDetails,
      },
      {
        id: "workflows",
        label: "工作流完整",
        status: workflowStatus,
        summary: workflowStatus === "pass" ? "registry 与资源完整" : workflowStatus === "warn" ? "资源有缺失项" : "工作流文件缺失",
        details: workflowDetails,
      },
      {
        id: "comfyui",
        label: "ComfyUI 对接",
        status: comfyStatus,
        summary: comfyOk ? `可达 · ${comfyVersion}` : gatewayReachable ? "握手超时，网关可达" : "不可达",
        details: comfyDetails,
      },
    ],
  };
}

export function jobProgress(job) {
  const items = Array.isArray(job?.items) ? job.items : [];
  const total = items.reduce((sum, item) => sum + (Number(item.size) || 0), 0);
  const bytes = items.reduce((sum, item) => sum + (Number(item.bytes) || 0), 0);
  if (total) return Math.max(0, Math.min(1, bytes / total));
  const done = items.filter((item) => item.status === "done").length;
  return items.length ? done / items.length : 0;
}

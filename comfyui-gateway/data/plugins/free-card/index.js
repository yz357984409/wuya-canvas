// infinite-canvas/plugins/canvas/free-card/plugin.json
var plugin_default = {
  id: "free-card",
  name: "\u81EA\u7531\u5361\u7247",
  version: "1.1.1",
  kind: "feature",
  apiVersion: 1,
  defaultEnabled: false,
  description: "\u81EA\u7531\u5361\u7247\u8282\u70B9\u3001\u5DE5\u4F5C\u6D41\u7ED1\u5B9A\u3001\u53C2\u8003\u56FE\u4E0E\u751F\u6210\uFF1B\u5DE5\u4F5C\u6D41\u5E93\u5728\u753B\u5E03\u4FA7\u680F\u3002",
  engines: { canvas: ">=0.24", gateway: ">=0.24" },
  client: { entry: "src/index.jsx", inject: ["canvas"] },
  gateway: { entry: "gateway/index.js", inject: ["gateway"] },
  contributes: {
    nodes: ["free-card"],
    actions: ["free-card:save"],
    sidebar: ["library"],
    workflowPlacement: {
      image: ["main"],
      video: ["main"],
      other: []
    },
    routes: [
      "/api/free-workflows/sources",
      "/api/free-workflows",
      "/api/free-workflows/import",
      "/api/free-workflows/:id",
      "/api/free-workflows/:id/snapshots",
      "/api/free-workflows/:id/snapshot",
      "/api/free-workflows/:id/ui",
      "/api/free-workflows/:id/graph",
      "/api/free-workflows/:id/health",
      "/api/free-workflows/:id/validate",
      "/api/free-workflows/:id/params",
      "/api/free-workflows/:id/open",
      "/api/free-workflows/:id/sync",
      "/api/free-workflows/:id"
    ]
  },
  permissions: {
    network: ["gateway"],
    secrets: "none",
    storage: "plugin",
    fs: "plugin"
  },
  integrity: { sha256: null, signature: null }
};

// infinite-canvas/plugins/canvas/free-card/src/runtime.tsx
var rt = () => globalThis.InfiniteCanvasRuntime;
var React = rt().React;
var { useCallback, useEffect, useRef, useState } = rt().React;
var antd = rt().antd;
var lucide = rt().lucide;
var ui = rt().ui;
var services = rt().services;
var useTranslation = rt().useTranslation;

// infinite-canvas/plugins/canvas/free-card/src/use-free-card-workflow.ts
var { App } = antd;
var { openWorkflowInComfyUI, useCustomWorkflowStore, customWorkflowLocalId, customWorkflowModelValue, normalizeCustomWorkflow, localForageStorage, freeWorkflow } = services;
var STORE_KEY = "infinite-canvas:custom_workflow_store";
async function persistedWorkflows() {
  try {
    const raw = await localForageStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    const workflows = parsed?.state?.workflows;
    return Array.isArray(workflows) ? workflows : null;
  } catch {
    return null;
  }
}
function freeCardInfoFromSummary(summary) {
  return {
    id: summary.id,
    name: summary.name,
    sourceRel: summary.sourceRel,
    sourceFormat: summary.sourceFormat,
    outputType: summary.outputType === "video" ? "video" : summary.outputType === "image" ? "image" : "other",
    prompt: summary.prompt,
    imageInputs: summary.imageInputs,
    size: summary.size,
    aspectRatio: summary.aspectRatio,
    aspectRatios: summary.aspectRatios,
    count: summary.count,
    hasSeed: summary.hasSeed,
    seed: summary.seed,
    warnings: summary.warnings,
    archived: summary.archived,
    snapshot: summary.snapshot,
    snapshotPageLabel: summary.snapshotPageLabel,
    pageCount: summary.pageCount
  };
}
async function ensureFreeCardWorkflowEntry(summary, options = {}) {
  if (!useCustomWorkflowStore.persist.hasHydrated()) {
    await Promise.race([
      Promise.resolve(useCustomWorkflowStore.persist.rehydrate()).catch(() => void 0),
      new Promise((resolve) => window.setTimeout(resolve, 1e4))
    ]);
  }
  const store = useCustomWorkflowStore.getState();
  const existing = store.workflows.find((workflow) => workflow.freeId === summary.id);
  if (existing) return { id: existing.id, existing: true };
  const saved = await persistedWorkflows();
  const persisted = saved?.find((workflow) => workflow?.freeId === summary.id);
  if (persisted) {
    const current = useCustomWorkflowStore.getState();
    if (!current.workflows.some((workflow) => workflow.id === persisted.id)) {
      const restored = (saved || []).map((workflow) => normalizeCustomWorkflow(workflow));
      const extra = current.workflows.filter((workflow) => !(saved || []).some((item) => item?.id === workflow.id));
      useCustomWorkflowStore.setState({ workflows: [...restored, ...extra] });
    }
    return { id: persisted.id, existing: true };
  }
  return { id: store.addWorkflow(summary, options), existing: false };
}
function freeCardMetadataPatch(summary, customWorkflowId, resetSettings) {
  const card = freeCardInfoFromSummary(summary);
  const patch = {
    freeCard: card,
    freeWorkflowId: summary.id,
    model: customWorkflowModelValue(customWorkflowId)
  };
  if (resetSettings) {
    patch.size = summary.size ? `${summary.size.width}x${summary.size.height}` : void 0;
    patch.aspectRatio = card.aspectRatio || "";
    patch.count = summary.count ?? 1;
    patch.seed = summary.seed || "";
  }
  return patch;
}
var WORKFLOW_PLACEMENT = plugin_default.contributes?.workflowPlacement || {
  image: ["main"],
  video: ["main"],
  other: []
};
function errorMessage(error, fallback) {
  return error instanceof Error ? error.message : fallback;
}
function useFreeCardWorkflow({ node, config, onChange }) {
  const { message } = App.useApp();
  const configRef = useRef(config);
  configRef.current = config;
  const info = node.metadata?.freeCard || null;
  const customWorkflow = useCustomWorkflowStore((state) => {
    const id2 = node.metadata?.model ? customWorkflowLocalId(node.metadata.model) : "";
    return id2 ? state.workflows.find((workflow) => workflow.id === id2) || null : null;
  });
  const [sources, setSources] = useState([]);
  const [sourcesLoading, setSourcesLoading] = useState(false);
  const [sourcesError, setSourcesError] = useState("");
  const [summary, setSummary] = useState(null);
  const [importing, setImporting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [ensureError, setEnsureError] = useState("");
  const ensureKeyRef = useRef("");
  const loadSources = useCallback(async () => {
    setSourcesLoading(true);
    setSourcesError("");
    try {
      setSources(await freeWorkflow.fetchFreeWorkflowSources(configRef.current));
    } catch (error) {
      setSources([]);
      setSourcesError(errorMessage(error, "\u8BFB\u53D6\u5DE5\u4F5C\u6D41\u5217\u8868\u5931\u8D25"));
    } finally {
      setSourcesLoading(false);
    }
  }, []);
  useEffect(() => {
    void loadSources();
  }, [loadSources]);
  const ensureFromInfo = useCallback(async () => {
    if (!info) return;
    setEnsureError("");
    try {
      const next = await freeWorkflow.fetchFreeWorkflow(configRef.current, info.id);
      setSummary(next);
      const { id: id2 } = await ensureFreeCardWorkflowEntry(next, { placement: WORKFLOW_PLACEMENT[next.outputType || "other"], params: next.params || [] });
      const patch = freeCardMetadataPatch(next, id2, false);
      if (info.healthWarnings?.length && patch.freeCard) patch.freeCard = { ...patch.freeCard, healthWarnings: info.healthWarnings };
      onChange(patch);
    } catch (error) {
      setEnsureError(errorMessage(error, "\u8BFB\u53D6\u6E90\u5DE5\u4F5C\u6D41\u5931\u8D25"));
    }
  }, [info?.id, onChange]);
  useEffect(() => {
    if (!info) return;
    const key = `${node.id}:${info.id}:${customWorkflow?.id || ""}`;
    if (ensureKeyRef.current === key) return;
    ensureKeyRef.current = key;
    void ensureFromInfo();
  }, [customWorkflow?.id, ensureFromInfo, info?.id, node.id]);
  const retryEnsure = useCallback(() => {
    ensureKeyRef.current = "";
    void ensureFromInfo();
  }, [ensureFromInfo]);
  const selectSource = useCallback(
    async (relative) => {
      if (!relative) return;
      setImporting(true);
      setEnsureError("");
      try {
        const existing = await freeWorkflow.fetchFreeWorkflows(configRef.current);
        const next = existing.find((workflow) => workflow.sourceRel === relative) || await freeWorkflow.importFreeWorkflow(configRef.current, relative);
        if (next.outputType !== "image" && next.outputType !== "video") {
          message.warning("\u81EA\u7531\u5361\u7247\u76EE\u524D\u53EA\u63A5\u56FE\u7247/\u89C6\u9891\u5DE5\u4F5C\u6D41\uFF1B\u5176\u4ED6\u8BF7\u7528\u6807\u51C6\u5361");
          return;
        }
        const { id: id2 } = await ensureFreeCardWorkflowEntry(next, { placement: WORKFLOW_PLACEMENT[next.outputType || "other"], params: next.params || [] });
        let healthWarnings = [];
        try {
          const health = await freeWorkflow.fetchFreeWorkflowHealth(configRef.current, next.id);
          if (health.missingModels?.length) {
            const names = health.missingModels.map((item) => item.value || item.node).slice(0, 3).join("\u3001");
            healthWarnings.push(`\u7F3A\u6A21\u578B\uFF1A${names}${health.missingModels.length > 3 ? ` \u7B49 ${health.missingModels.length} \u9879` : ""}`);
          }
          if (health.missingNodes?.length) {
            healthWarnings.push(`\u7F3A\u8282\u70B9\uFF1A${health.missingNodes.slice(0, 3).join("\u3001")}${health.missingNodes.length > 3 ? ` \u7B49 ${health.missingNodes.length} \u4E2A` : ""}`);
          }
        } catch {
        }
        const patch = freeCardMetadataPatch(next, id2, true);
        if (healthWarnings.length && patch.freeCard) patch.freeCard = { ...patch.freeCard, healthWarnings };
        onChange(patch);
        setSummary(next);
        if (healthWarnings.length) message.warning(healthWarnings.join("\uFF1B"));
        else message.success("\u5DF2\u9009\u62E9\u81EA\u7531\u5361\u5DE5\u4F5C\u6D41");
      } catch (error) {
        message.error(errorMessage(error, "\u5207\u6362\u81EA\u7531\u5361\u5DE5\u4F5C\u6D41\u5931\u8D25"));
      } finally {
        setImporting(false);
      }
    },
    [message, onChange]
  );
  const syncCard = useCallback(async () => {
    if (!info?.id) return;
    setSyncing(true);
    try {
      const result = await freeWorkflow.syncFreeWorkflow(configRef.current, info.id);
      setSummary(result.workflow);
      const { id: id2 } = await ensureFreeCardWorkflowEntry(result.workflow, { placement: WORKFLOW_PLACEMENT[result.workflow.outputType || "other"], params: result.workflow.params || [] });
      useCustomWorkflowStore.getState().applySourceUpdate(id2, result.workflow);
      onChange(freeCardMetadataPatch(result.workflow, id2, false));
      message.success(result.changed ? "\u5DF2\u540C\u6B65\u6E90\u5DE5\u4F5C\u6D41" : "\u6E90\u5DE5\u4F5C\u6D41\u6CA1\u6709\u53D8\u5316");
    } catch (error) {
      message.error(errorMessage(error, "\u540C\u6B65\u81EA\u7531\u5361\u5DE5\u4F5C\u6D41\u5931\u8D25"));
    } finally {
      setSyncing(false);
    }
  }, [info?.id, message, onChange]);
  const archiveCard = useCallback(async () => {
    if (!info?.id || info.archived && !info.snapshot) return;
    const stored = useCustomWorkflowStore.getState().workflows.find((workflow) => workflow.freeId === info.id);
    const card = {
      prompt: node.metadata?.prompt || "",
      customTexts: node.metadata?.customTexts || {},
      customTextActive: node.metadata?.customTextActive || "",
      size: node.metadata?.size || "",
      aspectRatio: node.metadata?.aspectRatio || "",
      count: node.metadata?.count ?? 1,
      seed: node.metadata?.seed || "",
      seedFixed: node.metadata?.seedFixed || "false"
    };
    setArchiving(true);
    try {
      const next = await freeWorkflow.createFreeWorkflowSnapshot(configRef.current, info.id, {
        name: info.name,
        config: stored ? { ...stored, flowId: stored.flowId || "", sourceRel: stored.sourceRel } : { flowId: "", textInputs: [], flows: [] },
        card,
        flowId: stored?.flowId || "",
        mode: stored?.mode
      });
      if (stored) useCustomWorkflowStore.getState().addSnapshotWorkflow(next, stored);
      window.dispatchEvent(new Event("infinite-canvas:free-workflows-changed"));
      message.success("\u5DF2\u5F52\u6863\u81EA\u7531\u5361\u5DE5\u4F5C\u6D41");
    } catch (error) {
      message.error(errorMessage(error, "\u5F52\u6863\u81EA\u7531\u5361\u5DE5\u4F5C\u6D41\u5931\u8D25"));
    } finally {
      setArchiving(false);
    }
  }, [info?.archived, info?.id, info?.name, info?.snapshot, message, node.metadata?.aspectRatio, node.metadata?.count, node.metadata?.customTextActive, node.metadata?.customTexts, node.metadata?.prompt, node.metadata?.seed, node.metadata?.seedFixed, node.metadata?.size]);
  const openComfyUI = useCallback(async () => {
    if (!info?.id) return;
    try {
      const target = await openWorkflowInComfyUI(configRef.current, info.id);
      if (target.bridge) message.info(`\u5DF2\u5728 ComfyUI \u6253\u5F00\u300C${target.name || info.name}\u300D`);
      else message.warning(`ComfyUI \u5DE5\u4F5C\u6D41\u6865\u672A\u5C31\u7EEA\uFF1A${target.bridgeReason || "\u8BF7\u91CD\u542F\u7F51\u5173\u540E\u91CD\u8BD5"}`);
    } catch (error) {
      message.error(errorMessage(error, "\u65E0\u6CD5\u5728 ComfyUI \u4E2D\u6253\u5F00\u81EA\u7531\u5361\u5DE5\u4F5C\u6D41"));
    }
  }, [info?.id, info?.name, message]);
  const sourceMissing = Boolean(summary?.sourceMissing) || Boolean(ensureError);
  const warnings = [...info?.warnings || [], ...summary?.warnings || []].filter((item, index, list) => list.indexOf(item) === index);
  return {
    info,
    summary,
    customWorkflow,
    sources,
    sourcesLoading,
    sourcesError,
    importing,
    syncing,
    archiving,
    ensureError,
    sourceMissing,
    sourceChanged: Boolean(summary?.sourceChanged),
    warnings,
    loadSources,
    selectSource,
    syncCard,
    archiveCard,
    openComfyUI,
    retryEnsure
  };
}

// infinite-canvas/plugins/canvas/free-card/src/library.jsx
var runtime = () => globalThis.InfiniteCanvasRuntime;
var React2 = runtime().React;
var { useEffect: useEffect2, useRef: useRef2, useState: useState2 } = runtime().React;
var { Button, Empty, Input, Modal, Popconfirm, Spin } = runtime().antd;
var { Check, Pencil, Plus, RefreshCw, Trash2, Workflow } = runtime().lucide;
var services2 = runtime().services;
var { customWorkflowModelValue: customWorkflowModelValue2, useCustomWorkflowStore: useCustomWorkflowStore2 } = services2;
function FreeCardsLibrary({ host, theme }) {
  const t = (key, options) => host.t(key, options);
  const effectiveConfig = services2.useEffectiveConfig();
  const [items, setItems] = useState2([]);
  const [loading, setLoading] = useState2(true);
  const [error, setError] = useState2("");
  const [deletingId, setDeletingId] = useState2("");
  const [editingId, setEditingId] = useState2("");
  const [nameDraft, setNameDraft] = useState2("");
  const [renamingId, setRenamingId] = useState2("");
  const [preview, setPreview] = useState2(null);
  const renameInFlight = useRef2(/* @__PURE__ */ new Set());
  const archiveTime = (item) => {
    const value = item.snapshotAt || item.archivedAt || item.updatedAt;
    const date = value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime()) ? date.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  };
  const addToCanvas = async (workflow) => {
    const card = freeCardInfoFromSummary(workflow);
    const preset = workflow.preset || {};
    const cardState = workflow.snapshotCard || {};
    let storeWorkflow = useCustomWorkflowStore2.getState().workflows.find((item) => item.freeId === workflow.id);
    if (workflow.snapshot && !storeWorkflow) {
      try {
        const detail = await services2.freeWorkflow.fetchFreeWorkflowSnapshot(effectiveConfig, workflow.id);
        if (detail.config) {
          useCustomWorkflowStore2.getState().addSnapshotWorkflow(workflow, detail.config);
          storeWorkflow = useCustomWorkflowStore2.getState().workflows.find((item) => item.freeId === workflow.id);
        }
      } catch {
        runtime().antd.message.warning("\u5F52\u6863\u5FEB\u7167\u914D\u7F6E\u8BFB\u53D6\u5931\u8D25\uFF0C\u5DF2\u6309\u6458\u8981\u6062\u590D");
      }
    }
    host.createNodeAtCenter("free-card", {
      freeCard: card,
      freeWorkflowId: workflow.id,
      model: storeWorkflow ? customWorkflowModelValue2(storeWorkflow.id) : void 0,
      size: cardState.size || preset.size || (workflow.size ? `${workflow.size.width}x${workflow.size.height}` : void 0),
      aspectRatio: cardState.aspectRatio || preset.aspectRatio || workflow.aspectRatio || void 0,
      count: cardState.count ?? preset.count ?? workflow.count ?? 1,
      seed: cardState.seed || preset.seed || workflow.seed || "",
      seedFixed: cardState.seedFixed || preset.seedFixed || "false",
      prompt: cardState.prompt || "",
      composerContent: cardState.prompt || void 0,
      customTexts: cardState.customTexts || void 0,
      customTextActive: cardState.customTextActive || void 0
    });
  };
  const load = async () => {
    setLoading(true);
    setError("");
    try {
      setItems(await services2.freeWorkflow.fetchFreeWorkflows(effectiveConfig, true));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("canvas.sidePanel.freeCardsLoadFailed"));
    } finally {
      setLoading(false);
    }
  };
  const startRename = (item) => {
    setEditingId(item.id);
    setNameDraft(item.name);
  };
  const cancelRename = () => {
    setEditingId("");
    setNameDraft("");
  };
  const commitRename = async (item) => {
    const name2 = nameDraft.replace(/\s+/g, " ").trim();
    if (!name2) {
      cancelRename();
      return;
    }
    if (name2 === item.name) {
      cancelRename();
      return;
    }
    if (renameInFlight.current.has(item.id)) return;
    renameInFlight.current.add(item.id);
    setRenamingId(item.id);
    try {
      const updated = await services2.freeWorkflow.renameFreeWorkflow(effectiveConfig, item.id, name2);
      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, name: updated.name } : entry));
      host.notify("success", t("canvas.sidePanel.freeCardRenamed", { name: updated.name }));
      cancelRename();
    } catch (reason) {
      host.notify("error", reason instanceof Error ? reason.message : t("canvas.sidePanel.freeCardRenameFailed"));
    } finally {
      renameInFlight.current.delete(item.id);
      setRenamingId("");
    }
  };
  const remove = async (item) => {
    setDeletingId(item.id);
    try {
      await services2.freeWorkflow.deleteFreeWorkflow(effectiveConfig, item.id);
      setItems((current) => current.filter((entry) => entry.id !== item.id));
      host.notify("success", t("canvas.sidePanel.freeCardDeleted", { name: item.name }));
    } catch (reason) {
      host.notify("error", reason instanceof Error ? reason.message : t("canvas.sidePanel.freeCardDeleteFailed"));
    } finally {
      setDeletingId("");
    }
  };
  useEffect2(() => {
    void load();
    const onWorkflowsChanged = () => void load();
    window.addEventListener("infinite-canvas:free-workflows-changed", onWorkflowsChanged);
    return () => window.removeEventListener("infinite-canvas:free-workflows-changed", onWorkflowsChanged);
  }, []);
  return /* @__PURE__ */ React2.createElement("div", { className: "flex h-full flex-col" }, /* @__PURE__ */ React2.createElement("div", { className: "flex items-center gap-2 px-3 pb-2.5 pt-1" }, /* @__PURE__ */ React2.createElement("span", { className: "min-w-0 truncate text-xs font-medium opacity-60" }, t("canvas.sidePanel.freeCards")), items.length ? /* @__PURE__ */ React2.createElement("span", { className: "shrink-0 text-xs opacity-35" }, items.length) : null, /* @__PURE__ */ React2.createElement(
    "button",
    {
      type: "button",
      className: "ml-auto grid size-6 place-items-center rounded-md opacity-55 transition hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10",
      title: t("canvas.sidePanel.freeCardsRefresh"),
      "aria-label": t("canvas.sidePanel.freeCardsRefresh"),
      onClick: () => void load()
    },
    /* @__PURE__ */ React2.createElement(RefreshCw, { className: `size-3.5 ${loading ? "animate-spin" : ""}` })
  )), /* @__PURE__ */ React2.createElement("div", { className: "thin-scrollbar min-h-0 flex-1 overflow-y-auto px-2 pb-3" }, loading ? /* @__PURE__ */ React2.createElement("div", { className: "grid h-32 place-items-center" }, /* @__PURE__ */ React2.createElement(Spin, { size: "small" })) : error ? /* @__PURE__ */ React2.createElement("div", { className: "grid h-32 place-items-center px-4 text-center text-xs opacity-60" }, error) : items.length ? /* @__PURE__ */ React2.createElement("div", { className: "space-y-1" }, items.map((item) => {
    const editing = editingId === item.id;
    return /* @__PURE__ */ React2.createElement("div", { key: item.id, className: "group flex items-center gap-2.5 rounded-lg px-2 py-2 transition hover:bg-black/5 dark:hover:bg-white/5" }, /* @__PURE__ */ React2.createElement("span", { className: "grid size-9 shrink-0 place-items-center rounded-lg", style: { background: theme.node.panel } }, /* @__PURE__ */ React2.createElement(Workflow, { className: "size-4 opacity-60" })), editing ? /* @__PURE__ */ React2.createElement("div", { className: "min-w-0 flex-1" }, /* @__PURE__ */ React2.createElement("div", { className: "flex items-center gap-1" }, /* @__PURE__ */ React2.createElement(
      Input,
      {
        autoFocus: true,
        size: "small",
        value: nameDraft,
        maxLength: 80,
        disabled: renamingId === item.id,
        className: "h-7 min-w-0 flex-1 text-sm",
        onChange: (event) => setNameDraft(event.target.value),
        onPressEnter: () => void commitRename(item),
        onKeyDown: (event) => {
          if (event.key === "Escape") cancelRename();
        }
      }
    ), /* @__PURE__ */ React2.createElement(
      "button",
      {
        type: "button",
        className: "grid size-6 shrink-0 place-items-center rounded-md opacity-70 transition hover:bg-black/10 hover:opacity-100 disabled:opacity-30 dark:hover:bg-white/10",
        title: t("canvas.sidePanel.saveFreeCardName"),
        "aria-label": t("canvas.sidePanel.saveFreeCardName"),
        disabled: !nameDraft.trim() || renamingId === item.id,
        onClick: () => void commitRename(item)
      },
      /* @__PURE__ */ React2.createElement(Check, { className: "size-3.5" })
    )), /* @__PURE__ */ React2.createElement("div", { className: "mt-0.5 truncate text-[11px] opacity-50" }, archiveTime(item), item.pageCount && item.pageCount > 1 ? ` \xB7 \u5171 ${item.pageCount} \u9875` : "")) : /* @__PURE__ */ React2.createElement("button", { type: "button", className: "min-w-0 flex-1 text-left", onClick: () => setPreview(item) }, /* @__PURE__ */ React2.createElement("div", { className: "flex min-w-0 items-center gap-1.5" }, /* @__PURE__ */ React2.createElement("span", { className: "truncate text-sm font-medium" }, item.name), item.sourceChanged ? /* @__PURE__ */ React2.createElement("span", { className: "size-1.5 shrink-0 rounded-full bg-amber-500", title: t("canvas.freeCard.sourceChanged") }) : null), /* @__PURE__ */ React2.createElement("div", { className: "mt-0.5 truncate text-[11px] opacity-50" }, archiveTime(item), item.pageCount && item.pageCount > 1 ? ` \xB7 \u5171 ${item.pageCount} \u9875` : "")), !editing ? /* @__PURE__ */ React2.createElement(React2.Fragment, null, /* @__PURE__ */ React2.createElement(
      "button",
      {
        type: "button",
        className: "grid size-7 shrink-0 place-items-center rounded-md opacity-35 transition hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10",
        title: t("canvas.sidePanel.renameFreeCard"),
        "aria-label": t("canvas.sidePanel.renameFreeCard"),
        onClick: () => startRename(item)
      },
      /* @__PURE__ */ React2.createElement(Pencil, { className: "size-3.5" })
    ), /* @__PURE__ */ React2.createElement(
      Popconfirm,
      {
        title: t("canvas.sidePanel.deleteFreeCardTitle", { name: item.name }),
        description: t("canvas.sidePanel.deleteFreeCardDescription"),
        okText: t("common.delete"),
        cancelText: t("common.cancel"),
        okButtonProps: { danger: true, loading: deletingId === item.id },
        onConfirm: () => void remove(item)
      },
      /* @__PURE__ */ React2.createElement(
        "button",
        {
          type: "button",
          className: "grid size-7 shrink-0 place-items-center rounded-md opacity-35 transition hover:bg-red-500/10 hover:text-red-500 hover:opacity-100 dark:hover:bg-red-500/15",
          title: t("canvas.sidePanel.deleteFreeCard"),
          "aria-label": t("canvas.sidePanel.deleteFreeCard"),
          disabled: deletingId === item.id
        },
        /* @__PURE__ */ React2.createElement(Trash2, { className: "size-3.5" })
      )
    ), /* @__PURE__ */ React2.createElement(
      "button",
      {
        type: "button",
        className: "grid size-7 shrink-0 place-items-center rounded-md opacity-60 transition hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10",
        style: { color: theme.toolbar.activeText },
        title: t("canvas.sidePanel.addFreeCard"),
        "aria-label": t("canvas.sidePanel.addFreeCard"),
        onClick: () => void addToCanvas(item)
      },
      /* @__PURE__ */ React2.createElement(Plus, { className: "size-3.5" })
    )) : null);
  })) : /* @__PURE__ */ React2.createElement(Empty, { image: Empty.PRESENTED_IMAGE_SIMPLE, description: /* @__PURE__ */ React2.createElement("span", { className: "text-xs opacity-55" }, t("canvas.sidePanel.freeCardsEmpty")) }, /* @__PURE__ */ React2.createElement("div", { className: "text-xs opacity-45" }, t("canvas.sidePanel.freeCardsHint")))), /* @__PURE__ */ React2.createElement(Modal, { open: Boolean(preview), onCancel: () => setPreview(null), footer: null, width: 460, title: "\u5F52\u6863\u5361\u7247", centered: true, destroyOnHidden: true }, preview ? /* @__PURE__ */ React2.createElement("div", { className: "space-y-3 text-sm" }, /* @__PURE__ */ React2.createElement("div", { className: "pr-7 text-sm font-semibold leading-5 break-words" }, preview.name), /* @__PURE__ */ React2.createElement("div", { className: "flex flex-wrap items-center gap-2 text-[11px] opacity-60" }, /* @__PURE__ */ React2.createElement("span", null, archiveTime(preview)), preview.snapshotPageLabel ? /* @__PURE__ */ React2.createElement("span", null, "\xB7 ", preview.snapshotPageLabel) : null, preview.pageCount && preview.pageCount > 1 ? /* @__PURE__ */ React2.createElement("span", null, "\xB7 \u5171 ", preview.pageCount, " \u9875") : null, preview.snapshot ? /* @__PURE__ */ React2.createElement("span", { className: "rounded-full border border-cyan-300/50 px-1.5 text-[10px] text-cyan-600 dark:border-cyan-800/60 dark:text-cyan-300" }, "\u5F52\u6863\u5FEB\u7167") : null), preview.textLabels?.length ? /* @__PURE__ */ React2.createElement("div", null, /* @__PURE__ */ React2.createElement("div", { className: "mb-1 text-[10px] opacity-50" }, "\u6587\u672C\u8F93\u5165"), /* @__PURE__ */ React2.createElement("div", { className: "flex flex-wrap gap-1" }, preview.textLabels.map((label) => /* @__PURE__ */ React2.createElement("span", { key: label, className: "rounded-full border border-stone-200 px-2 py-0.5 text-[10px] dark:border-stone-700" }, label)))) : null, /* @__PURE__ */ React2.createElement("div", { className: "grid grid-cols-3 gap-2" }, /* @__PURE__ */ React2.createElement("div", { className: "rounded-lg border border-stone-200 p-2 dark:border-stone-700" }, /* @__PURE__ */ React2.createElement("div", { className: "text-[9px] opacity-50" }, "\u5C3A\u5BF8"), /* @__PURE__ */ React2.createElement("div", { className: "text-xs" }, preview.snapshotCard?.size || (preview.size ? `${preview.size.width}\xD7${preview.size.height}` : "\u2014"))), /* @__PURE__ */ React2.createElement("div", { className: "rounded-lg border border-stone-200 p-2 dark:border-stone-700" }, /* @__PURE__ */ React2.createElement("div", { className: "text-[9px] opacity-50" }, "\u753B\u5E45"), /* @__PURE__ */ React2.createElement("div", { className: "text-xs" }, preview.snapshotCard?.aspectRatio || preview.aspectRatio || "\u2014")), /* @__PURE__ */ React2.createElement("div", { className: "rounded-lg border border-stone-200 p-2 dark:border-stone-700" }, /* @__PURE__ */ React2.createElement("div", { className: "text-[9px] opacity-50" }, "\u5F20\u6570"), /* @__PURE__ */ React2.createElement("div", { className: "text-xs" }, preview.snapshotCard?.count ?? preview.count ?? 1))), !preview.snapshot ? /* @__PURE__ */ React2.createElement("div", { className: "text-[11px] text-amber-600" }, "\u65E7\u6863\u6848\u6CA1\u6709\u5B8C\u6574\u6587\u672C\u5FEB\u7167\uFF0C\u6062\u590D\u65F6\u4F7F\u7528\u5F53\u524D\u5DE5\u4F5C\u6D41\u8BBE\u5B9A\u3002") : null, /* @__PURE__ */ React2.createElement("div", { className: "flex justify-end gap-2 pt-1" }, /* @__PURE__ */ React2.createElement(Button, { onClick: () => setPreview(null) }, "\u53D6\u6D88"), /* @__PURE__ */ React2.createElement(
    Button,
    {
      type: "primary",
      onClick: () => {
        if (preview) void addToCanvas(preview);
        setPreview(null);
      }
    },
    "\u6DFB\u52A0\u5230\u753B\u5E03"
  ))) : null));
}

// infinite-canvas/plugins/canvas/free-card/src/shell-panel.tsx
var { useCallback: useCallback2, useEffect: useEffect3, useMemo, useState: useState3 } = React;
var useTranslation2 = () => globalThis.InfiniteCanvasRuntime.useTranslation();
var { App: App2, Button: Button2, Dropdown, Popover, Select, Tooltip } = antd;
var { ArrowLeftRight, ArrowUp, Archive, ExternalLink, RefreshCw: RefreshCw2, Settings2, Sparkles, Square } = lucide;
var { PromptPanel, ImageSettingsPanel, ImageSettingsTheme, OptionPill, PromptOptimizeOptions, ReferenceBar: CanvasNodeReferenceBar, SettingTitle } = ui;
var { PI_AGENT_BASE_URL, useAgentStore, useCanvasTheme, useConfigStore, useEffectiveConfig, usePromptCapabilities, getGroupResourceNodes, normalizePixelSize, requestImagePromptOptimize, freeWorkflow: freeWorkflow2 } = services;
function FreeCardWorkflowSection({ info, sources, sourcesLoading, sourcesError, importing, archiving, sourceMissing, sourceChanged, warnings, onSelectSource, onRefreshSources, onArchive, onOpenComfyUI, onEdit, pageSelector }) {
  const theme = useCanvasTheme();
  const switchItems = sources.map((source) => ({
    key: source.relative,
    label: `${source.name}${source.folder ? ` \xB7 ${source.folder}` : ""}${source.format === "ui" ? " \xB7 UI" : source.format === "api" ? " \xB7 API" : " \xB7 \u4E0D\u53EF\u7528"}`,
    disabled: source.format === "invalid" || importing
  }));
  if (info?.sourceRel && !switchItems.some((item) => item.key === info.sourceRel)) {
    switchItems.unshift({ key: info.sourceRel, label: info.sourceRel, disabled: false });
  }
  const pillClass = "!h-9 !w-full !rounded-full !px-3 !text-sm";
  const pillStyle = { background: "transparent", borderColor: theme.node.stroke, color: theme.node.text };
  return /* @__PURE__ */ React.createElement("div", { className: "space-y-2 rounded-xl border p-3", style: { borderColor: theme.node.stroke } }, /* @__PURE__ */ React.createElement("div", { className: "flex items-center justify-between gap-2" }, /* @__PURE__ */ React.createElement(SettingTitle, { color: theme.node.muted }, "\u5DE5\u4F5C\u6D41"), /* @__PURE__ */ React.createElement("div", { className: "flex items-center gap-1" }, /* @__PURE__ */ React.createElement(
    Dropdown,
    {
      trigger: ["click"],
      menu: {
        selectable: true,
        selectedKeys: info?.sourceRel ? [info.sourceRel] : [],
        items: switchItems,
        onClick: ({ key }) => onSelectSource(key)
      }
    },
    /* @__PURE__ */ React.createElement(Button2, { size: "small", type: "text", icon: /* @__PURE__ */ React.createElement(ArrowLeftRight, { className: "size-3.5" }), className: "!h-7 !w-7 !rounded-full !p-0", style: { color: theme.node.muted }, disabled: !switchItems.length || importing, title: "\u5207\u6362\u5DE5\u4F5C\u6D41" })
  ), /* @__PURE__ */ React.createElement(Button2, { size: "small", type: "text", icon: /* @__PURE__ */ React.createElement(RefreshCw2, { className: `size-3.5 ${sourcesLoading ? "animate-spin" : ""}` }), className: "!h-7 !w-7 !rounded-full !p-0", style: { color: theme.node.muted }, onClick: onRefreshSources, disabled: sourcesLoading, title: "\u5237\u65B0\u5DE5\u4F5C\u6D41\u5217\u8868" }))), /* @__PURE__ */ React.createElement("div", { className: "grid grid-cols-2 gap-2" }, onEdit ? /* @__PURE__ */ React.createElement(Button2, { size: "small", className: pillClass, style: pillStyle, icon: /* @__PURE__ */ React.createElement(Settings2, { className: "size-3.5" }), onClick: onEdit }, "\u7F16\u8F91") : null, /* @__PURE__ */ React.createElement(Button2, { size: "small", className: pillClass, style: pillStyle, icon: /* @__PURE__ */ React.createElement(Archive, { className: "size-3.5" }), loading: archiving, disabled: !info || sourceMissing || info.archived && !info.snapshot, onClick: onArchive }, "\u5F52\u6863"), /* @__PURE__ */ React.createElement(Button2, { size: "small", className: `${pillClass} ${onEdit ? "col-span-2" : ""}`, style: pillStyle, icon: /* @__PURE__ */ React.createElement(ExternalLink, { className: "size-3.5" }), disabled: !info || sourceMissing, onClick: onOpenComfyUI }, "\u5728 ComfyUI \u6253\u5F00")), pageSelector ? /* @__PURE__ */ React.createElement("div", null, pageSelector) : null, sourceMissing ? /* @__PURE__ */ React.createElement("div", { className: "text-[11px] leading-4 text-red-500" }, `\u6E90\u5DE5\u4F5C\u6D41\u4E0D\u53EF\u7528\uFF1A${info?.sourceRel || "\u6587\u4EF6\u5DF2\u5220\u9664\u6216\u65E0\u6CD5\u8BFB\u53D6"}`) : null, info?.healthWarnings?.length ? /* @__PURE__ */ React.createElement("div", { className: "space-y-0.5 text-[11px] leading-4 text-red-500" }, info.healthWarnings.map((warning, index) => /* @__PURE__ */ React.createElement("div", { key: `${warning}-${index}` }, "\xB7 ", warning))) : null, sourceChanged ? /* @__PURE__ */ React.createElement("div", { className: "text-[11px] leading-4 text-amber-500" }, "\u6E90\u6587\u4EF6\u5DF2\u66F4\u65B0\uFF0C\u5C06\u81EA\u52A8\u540C\u6B65") : null, info?.archived ? /* @__PURE__ */ React.createElement("div", { className: "text-[11px] leading-4", style: { color: theme.node.muted } }, info.snapshot ? "\u5FEB\u7167\uFF1A\u4E0D\u968F\u6E90\u540C\u6B65" : "\u5DF2\u5F52\u6863") : null, warnings.length ? /* @__PURE__ */ React.createElement("div", { className: "space-y-0.5 text-[11px] leading-4", style: { color: theme.node.muted } }, warnings.map((warning, index) => /* @__PURE__ */ React.createElement("div", { key: `${warning}-${index}` }, "\xB7 ", warning))) : null);
}
var RATIO_ORDER = ["1:1", "2:3", "3:2", "4:3", "3:4", "16:9", "9:16", "21:9", "9:21"];
var comfyEditorWindow = null;
var comfyEditorUrl = "";
function pixelSize(size) {
  const match = String(size || "").match(/^(\d+)x(\d+)$/i);
  return match ? `${match[1]}\xD7${match[2]}` : size || "";
}
function settingsSizeLabel(size) {
  const normalized = normalizePixelSize(size);
  if (normalized && normalized !== size) return `${size} \u2192 ${pixelSize(normalized)}`;
  return pixelSize(size);
}
function CanvasFreeCardPanel({ node, nodes, connectedNodes, isRunning, onChange, onGenerate, onStop, onDisconnectReference, onStartReferenceSelection }) {
  const { t } = useTranslation2();
  const { message } = App2.useApp();
  const theme = useCanvasTheme();
  const config = useEffectiveConfig();
  const updateConfig = useConfigStore((state) => state.updateConfig);
  const openConfigDialog = useConfigStore((state) => state.openConfigDialog);
  const { engineAvailable } = usePromptCapabilities();
  const info = node.metadata?.freeCard;
  const [sources, setSources] = useState3([]);
  const [sourcesLoading, setSourcesLoading] = useState3(false);
  const [sourcesError, setSourcesError] = useState3("");
  const [summary, setSummary] = useState3(null);
  const [prompt, setPrompt] = useState3(node.metadata?.prompt || "");
  const [importing, setImporting] = useState3(false);
  const [syncing, setSyncing] = useState3(false);
  const [archiving, setArchiving] = useState3(false);
  const [optimizing, setOptimizing] = useState3(false);
  const [settingsOpen, setSettingsOpen] = useState3(false);
  const [optimizeOptionsOpen, setOptimizeOptionsOpen] = useState3(false);
  const optimizeEngine = config.promptApiEngine === "cloud" ? "cloud" : "local";
  const optimizeLanguage = config.promptOptimizeLanguage === "en" ? "en" : "zh";
  const optimizeCloudReady = Boolean((config.promptCloudBaseUrl || "").trim() && ((config.promptCloudApiKey || "").trim() || (config.promptCloudApiKeyRef || "").trim()) && (config.promptCloudModel || "").trim());
  useEffect3(() => {
    setPrompt(node.metadata?.prompt || "");
  }, [node.id, node.metadata?.prompt]);
  const loadSources = useCallback2(async () => {
    setSourcesLoading(true);
    setSourcesError("");
    try {
      setSources(await freeWorkflow2.fetchFreeWorkflowSources(config));
    } catch (error) {
      setSources([]);
      setSourcesError(error instanceof Error ? error.message : t("canvas.freeCard.sourcesFailed"));
    } finally {
      setSourcesLoading(false);
    }
  }, [config, t]);
  useEffect3(() => {
    void loadSources();
  }, [loadSources]);
  useEffect3(() => {
    if (!info?.id) {
      setSummary(null);
      return;
    }
    let canceled = false;
    void freeWorkflow2.fetchFreeWorkflow(config, info.id).then((next) => {
      if (!canceled) setSummary(next);
    }).catch(() => {
      if (!canceled) setSummary(null);
    });
    return () => {
      canceled = true;
    };
  }, [config, info?.id]);
  useEffect3(() => {
    if (!summary || !info) return;
    const normalized = summary.outputType === "video" ? "video" : summary.outputType === "image" ? "image" : "other";
    if (info.outputType !== normalized) onChange({ freeCard: { ...info, outputType: normalized } });
  }, [summary, info, onChange]);
  const imageConnectedNodes = useMemo(() => connectedNodes.filter((item) => item.type === "image" || item.type === "group"), [connectedNodes]);
  const imageReferences = useMemo(() => {
    const resources = connectedNodes.flatMap((item) => item.type === "group" ? getGroupResourceNodes(item.id, nodes) : [item]);
    return resources.filter((item) => item.type === "image" && item.metadata?.content).map((item) => ({
      id: item.id,
      name: `${item.title || item.id}.png`,
      type: item.metadata?.mimeType || "image/png",
      dataUrl: item.metadata?.content || "",
      storageKey: item.metadata?.storageKey
    }));
  }, [connectedNodes, nodes]);
  const sizeText = node.metadata?.size || (info?.size ? `${info.size.width}x${info.size.height}` : "");
  const countValue = node.metadata?.count ?? info?.count ?? 1;
  const seedValue = node.metadata?.seed || info?.seed || "";
  const seedFixed = node.metadata?.seedFixed || "false";
  const ratioOptions = useMemo(() => {
    const available = new Set(info?.aspectRatios || []);
    const ordered = RATIO_ORDER.filter((ratio) => available.has(ratio));
    const extra = [...available].filter((ratio) => !RATIO_ORDER.includes(ratio));
    return [...ordered, ...extra];
  }, [info?.aspectRatios]);
  const ratioValue = node.metadata?.aspectRatio || info?.aspectRatio || ratioOptions[0] || "";
  const sourceMissing = Boolean(summary?.sourceMissing);
  const hasSeedSetting = Boolean(info && (info.hasSeed || info.seed != null));
  const hasSettings = Boolean(info && (info.size || ratioOptions.length || info.count != null || hasSeedSetting));
  const settingsSummary = [
    info?.size && sizeText ? settingsSizeLabel(sizeText) : "",
    ratioOptions.length && ratioValue ? ratioValue : "",
    info?.count != null ? t("canvas.freeCard.countSummary", { count: countValue }) : "",
    hasSeedSetting && seedFixed === "true" && seedValue ? t("canvas.freeCard.seedSummary", { seed: seedValue }) : ""
  ].filter(Boolean).join(" \xB7 ");
  const setCard = (next, { resetSettings = false } = {}) => {
    const card = freeCardInfoFromSummary(next);
    const patch = { freeCard: card };
    const current = node.metadata || {};
    if (resetSettings) {
      patch.size = next.size ? `${next.size.width}x${next.size.height}` : void 0;
      patch.aspectRatio = card.aspectRatio || "";
      patch.count = next.count ?? 1;
      patch.seed = next.seed || "";
      patch.seedFixed = current.seedFixed || "false";
    } else {
      if (!current.size && next.size) patch.size = `${next.size.width}x${next.size.height}`;
      if (!current.aspectRatio && card.aspectRatio) patch.aspectRatio = card.aspectRatio;
      if (current.count == null && next.count != null) patch.count = next.count;
      if (!current.seed && next.seed) patch.seed = next.seed;
    }
    onChange(patch);
    setSummary(next);
  };
  const selectSource = async (relative) => {
    if (!relative) return;
    setImporting(true);
    try {
      const next = await freeWorkflow2.importFreeWorkflow(config, relative);
      setCard(next, { resetSettings: true });
      message.success(t("canvas.freeCard.imported"));
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("canvas.freeCard.importFailed"));
    } finally {
      setImporting(false);
    }
  };
  const syncCard = async () => {
    if (!info?.id) return;
    setSyncing(true);
    try {
      const result = await freeWorkflow2.syncFreeWorkflow(config, info.id);
      setCard(result.workflow);
      message.success(result.changed ? t("canvas.freeCard.synced") : t("canvas.freeCard.noChange"));
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("canvas.freeCard.saveFailed"));
    } finally {
      setSyncing(false);
    }
  };
  const archiveCard = async () => {
    if (!info?.id || info.archived) return;
    const preset = {
      size: info.size ? normalizePixelSize(sizeText) || void 0 : void 0,
      aspectRatio: ratioOptions.length ? ratioValue || void 0 : void 0,
      count: info.count != null ? countValue : void 0,
      seed: hasSeedSetting ? seedValue || void 0 : void 0,
      seedFixed
    };
    setArchiving(true);
    try {
      const next = await freeWorkflow2.archiveFreeWorkflow(config, info.id, true, preset);
      setCard(next);
      message.success(t("canvas.freeCard.cardArchived"));
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("canvas.freeCard.saveFailed"));
    } finally {
      setArchiving(false);
    }
  };
  const openComfyUI = async () => {
    if (!info?.id) return;
    try {
      const target = await freeWorkflow2.freeWorkflowComfyUrl(config, info.id);
      if (comfyEditorWindow && !comfyEditorWindow.closed) {
        if (comfyEditorUrl !== target.url) {
          comfyEditorWindow.location.href = target.url;
          comfyEditorUrl = target.url;
        }
        comfyEditorWindow.focus();
      } else {
        const nextWindow = window.open(target.url, "infinite-canvas-comfyui");
        if (!nextWindow) {
          message.warning(t("canvas.freeCard.openBlocked"));
          return;
        }
        comfyEditorWindow = nextWindow;
        comfyEditorUrl = target.url;
        nextWindow.focus();
      }
      if (target.bridge) message.info(t("canvas.freeCard.openHint", { name: target.name || info.name }));
      else message.warning(t("canvas.freeCard.openBridgeMissing", { name: target.name || info.name, reason: target.bridgeReason || "" }));
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("canvas.freeCard.saveFailed"));
    }
  };
  const optimizePrompt = async () => {
    const text = prompt.trim();
    if (!text) {
      message.warning(t("canvas.freeCard.needPrompt"));
      return;
    }
    setOptimizeOptionsOpen(false);
    const useCloud = optimizeEngine === "cloud";
    const references = info && info.imageInputs > 0 ? imageReferences.slice(0, info.imageInputs) : [];
    setOptimizing(true);
    try {
      const result = await requestImagePromptOptimize(config, {
        prompt: text,
        mode: references.length ? "image" : "text",
        language: optimizeLanguage,
        images: useCloud ? [] : references,
        imageCount: references.length,
        engine: optimizeEngine,
        cloud: useCloud ? {
          baseUrl: (config.promptCloudBaseUrl || "").trim(),
          apiKey: (config.promptCloudApiKey || "").trim(),
          apiKeyRef: (config.promptCloudApiKeyRef || "").trim(),
          model: (config.promptCloudModel || "").trim()
        } : void 0
      });
      setPrompt(result.prompt);
      onChange({ prompt: result.prompt, composerContent: result.prompt });
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("canvas.freeCard.saveFailed"));
    } finally {
      setOptimizing(false);
    }
  };
  const commitPrompt = () => {
    if (prompt !== (node.metadata?.prompt || "")) onChange({ prompt, composerContent: prompt });
  };
  const generate = () => {
    if (!info) {
      message.warning(t("canvas.freeCard.selectFirst"));
      return;
    }
    if (info.outputType === "other") {
      message.warning(t("canvas.freeCard.otherWorkflowHint"));
      return;
    }
    if (info.prompt && !prompt.trim()) {
      message.warning(t("canvas.freeCard.needPrompt"));
      return;
    }
    commitPrompt();
    onGenerate(node.id, prompt.trim());
  };
  const sourceOptions = useMemo(
    () => sources.map((source) => ({
      value: source.relative,
      label: `${source.name}${source.folder ? ` \xB7 ${source.folder}` : ""}${source.format === "ui" ? " \xB7 UI" : source.format === "api" ? " \xB7 API" : ` \xB7 ${t("canvas.freeCard.unavailable")}`}`,
      disabled: source.format === "invalid"
    })),
    [sources, t]
  );
  const settingsConfig = {
    ...config,
    size: sizeText || "auto",
    count: String(countValue),
    seed: seedValue,
    seedFixed
  };
  const warnings = [...info?.warnings || [], ...summary?.warnings || []].filter((item, index, list) => list.indexOf(item) === index);
  const ratioBlock = ratioOptions.length ? /* @__PURE__ */ React.createElement("div", { className: "space-y-2" }, /* @__PURE__ */ React.createElement("div", { className: "text-xs font-medium", style: { color: theme.node.muted } }, t("canvas.freeCard.aspectRatio")), /* @__PURE__ */ React.createElement("div", { className: "grid grid-cols-4 gap-2" }, ratioOptions.map((ratio) => /* @__PURE__ */ React.createElement(OptionPill, { key: ratio, selected: ratioValue === ratio, theme, onClick: () => onChange({ aspectRatio: ratio }) }, ratio))), /* @__PURE__ */ React.createElement("div", { className: "text-[11px] leading-4", style: { color: theme.node.muted } }, t("canvas.freeCard.aspectRatioHint"))) : null;
  return /* @__PURE__ */ React.createElement(ImageSettingsTheme, { theme }, /* @__PURE__ */ React.createElement(
    "div",
    {
      className: "thin-scrollbar max-h-[72vh] w-[540px] space-y-3 overflow-y-auto rounded-2xl border px-4 py-4 shadow-[0_18px_50px_rgba(28,25,23,.18)]",
      style: { background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text },
      onPointerDown: (event) => event.stopPropagation(),
      onMouseDown: (event) => event.stopPropagation()
    },
    /* @__PURE__ */ React.createElement("div", { className: "flex items-center gap-2" }, /* @__PURE__ */ React.createElement(Sparkles, { className: "size-4", style: { color: theme.node.text } }), /* @__PURE__ */ React.createElement("span", { className: "text-sm font-semibold" }, t("canvas.freeCard.title")), /* @__PURE__ */ React.createElement("span", { className: "min-w-0 truncate text-xs", style: { color: theme.node.muted } }, info?.name || t("canvas.freeCard.emptyTitle"))),
    /* @__PURE__ */ React.createElement("div", { className: "flex items-center gap-2" }, /* @__PURE__ */ React.createElement(
      Select,
      {
        className: "min-w-0 flex-1",
        showSearch: true,
        optionFilterProp: "label",
        value: info?.sourceRel,
        placeholder: t("canvas.freeCard.selectWorkflow"),
        options: sourceOptions,
        loading: sourcesLoading || importing,
        onChange: (value) => void selectSource(value),
        notFoundContent: sourcesLoading ? t("canvas.freeCard.loadingSources") : sourcesError || t("canvas.freeCard.sourcesEmpty")
      }
    ), /* @__PURE__ */ React.createElement(Button2, { size: "small", icon: /* @__PURE__ */ React.createElement(RefreshCw2, { className: `size-3.5 ${sourcesLoading ? "animate-spin" : ""}` }), title: t("canvas.freeCard.refreshSources"), disabled: importing, onClick: () => void loadSources() }), info ? /* @__PURE__ */ React.createElement(Button2, { size: "small", icon: /* @__PURE__ */ React.createElement(RefreshCw2, { className: `size-3.5 ${syncing ? "animate-spin" : ""}` }), disabled: syncing || isRunning || sourceMissing, title: sourceMissing ? t("canvas.freeCard.sourceMissing") : void 0, onClick: () => void syncCard() }, syncing ? t("canvas.freeCard.syncing") : t("canvas.freeCard.sync")) : null),
    /* @__PURE__ */ React.createElement("div", { className: "text-[11px]", style: { color: sourcesError ? "#f87171" : theme.node.muted } }, sourcesError || t("canvas.freeCard.sourceHint")),
    info ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center gap-2 text-[11px]", style: { color: theme.node.muted } }, /* @__PURE__ */ React.createElement("span", null, info.outputType === "video" ? t("canvas.freeCard.videoWorkflow") : info.outputType === "image" ? t("canvas.freeCard.imageWorkflow") : t("canvas.freeCard.otherWorkflow")), /* @__PURE__ */ React.createElement("span", null, "\xB7"), /* @__PURE__ */ React.createElement("span", null, info.sourceFormat.toUpperCase()), info.archived ? /* @__PURE__ */ React.createElement("span", null, "\xB7 ", t("canvas.freeCard.archived")) : null, sourceMissing ? /* @__PURE__ */ React.createElement("span", { className: "text-red-400" }, "\xB7 ", t("canvas.freeCard.sourceMissing")) : summary?.sourceChanged ? /* @__PURE__ */ React.createElement("span", { className: "text-amber-500" }, "\xB7 ", t("canvas.freeCard.sourceChanged")) : null), sourceMissing ? /* @__PURE__ */ React.createElement("div", { className: "rounded-lg px-2.5 py-2 text-[11px] leading-5", style: { background: theme.node.fill, color: "#f87171" } }, t("canvas.freeCard.sourceMissingHint")) : null, hasSettings ? /* @__PURE__ */ React.createElement("div", { className: "rounded-lg px-2.5 py-2 text-[11px] leading-5", style: { background: theme.node.fill, color: theme.node.muted } }, /* @__PURE__ */ React.createElement("span", { className: "font-medium" }, t("canvas.freeCard.currentSettings")), /* @__PURE__ */ React.createElement("span", null, "\uFF1A", settingsSummary || t("canvas.freeCard.noSettings"))) : null, info.prompt ? /* @__PURE__ */ React.createElement("div", { className: "space-y-2" }, /* @__PURE__ */ React.createElement("div", { className: "flex items-center justify-between gap-2" }, /* @__PURE__ */ React.createElement("span", { className: "text-xs font-medium", style: { color: theme.node.muted } }, t("canvas.freeCard.prompt")), /* @__PURE__ */ React.createElement(Button2, { size: "small", type: "text", icon: /* @__PURE__ */ React.createElement(Sparkles, { className: "size-3.5" }), loading: optimizing, onClick: () => setOptimizeOptionsOpen((open) => !open) }, optimizing ? t("canvas.freeCard.optimizing") : t("canvas.freeCard.optimize"))), /* @__PURE__ */ React.createElement(
      "textarea",
      {
        className: "min-h-20 w-full resize-y rounded-xl border bg-transparent px-3 py-2 text-sm outline-none",
        style: { borderColor: theme.node.stroke, color: theme.node.text },
        value: prompt,
        placeholder: t("canvas.freeCard.promptPlaceholder"),
        onChange: (event) => setPrompt(event.target.value),
        onBlur: commitPrompt
      }
    ), optimizeOptionsOpen ? /* @__PURE__ */ React.createElement(
      PromptOptimizeOptions,
      {
        className: "mt-2",
        title: t("canvas.promptPanel.optimizeImageTitle"),
        engine: optimizeEngine,
        language: optimizeLanguage,
        cloudReady: optimizeCloudReady,
        cloudModel: config.promptCloudModel,
        localReady: engineAvailable("imagePe"),
        disabled: optimizing,
        onEngineChange: (engine) => updateConfig("promptApiEngine", engine),
        onLanguageChange: (language) => updateConfig("promptOptimizeLanguage", language),
        onOpenSettings: () => openConfigDialog(true, "cloud-api"),
        onOpenLocalSettings: () => openConfigDialog(false, "resources"),
        onStart: () => void optimizePrompt(),
        onClose: () => setOptimizeOptionsOpen(false)
      }
    ) : null) : null, info.imageInputs > 0 ? /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { className: "mb-1 flex items-center gap-2 text-xs", style: { color: theme.node.muted } }, /* @__PURE__ */ React.createElement("span", null, t("canvas.freeCard.imageInputs")), /* @__PURE__ */ React.createElement("span", null, imageReferences.length, "/", info.imageInputs)), /* @__PURE__ */ React.createElement(CanvasNodeReferenceBar, { nodeId: node.id, nodes, connectedNodes: imageConnectedNodes, onDisconnect: onDisconnectReference, onStartSelection: onStartReferenceSelection })) : null, warnings.length ? /* @__PURE__ */ React.createElement("div", { className: "rounded-lg px-2.5 py-2 text-[11px] leading-5", style: { background: theme.node.fill, color: theme.node.muted } }, /* @__PURE__ */ React.createElement("div", { className: "mb-0.5 font-medium" }, t("canvas.freeCard.warnings")), warnings.slice(0, 3).map((warning) => /* @__PURE__ */ React.createElement("div", { key: warning }, "\xB7 ", warning))) : null, /* @__PURE__ */ React.createElement("div", { className: "flex items-center justify-between gap-2 pt-1" }, /* @__PURE__ */ React.createElement("div", { className: "flex items-center gap-2" }, hasSettings ? /* @__PURE__ */ React.createElement(
      Popover,
      {
        trigger: "click",
        open: settingsOpen,
        onOpenChange: setSettingsOpen,
        placement: "topLeft",
        content: /* @__PURE__ */ React.createElement("div", { className: "space-y-4", onPointerDown: (event) => event.stopPropagation(), onMouseDown: (event) => event.stopPropagation() }, ratioBlock, /* @__PURE__ */ React.createElement(
          ImageSettingsPanel,
          {
            config: settingsConfig,
            onConfigChange: (key, value) => {
              if (key === "count") onChange({ count: Number(value) || 1 });
              else if (key === "seed") onChange({ seed: value });
              else if (key === "seedFixed") onChange({ seedFixed: value });
              else if (key === "size") onChange({ size: value });
            },
            theme,
            showTitle: false,
            showSize: Boolean(info.size),
            showTransparent: false,
            showCount: info.count != null,
            showSeed: hasSeedSetting,
            className: "w-[320px] space-y-4"
          }
        ))
      },
      /* @__PURE__ */ React.createElement(Button2, { size: "small", icon: /* @__PURE__ */ React.createElement(Settings2, { className: "size-3.5" }), title: settingsSummary ? `${t("canvas.freeCard.settings")} \xB7 ${settingsSummary}` : void 0 }, settingsSummary ? `${t("canvas.freeCard.settings")} \xB7 ${settingsSummary}` : t("canvas.freeCard.settings"))
    ) : null, /* @__PURE__ */ React.createElement(Button2, { size: "small", icon: /* @__PURE__ */ React.createElement(ExternalLink, { className: "size-3.5" }), disabled: isRunning || sourceMissing, title: sourceMissing ? t("canvas.freeCard.sourceMissing") : void 0, onClick: () => void openComfyUI() }, t("canvas.freeCard.openInComfy")), /* @__PURE__ */ React.createElement(Button2, { size: "small", icon: /* @__PURE__ */ React.createElement(Archive, { className: "size-3.5" }), loading: archiving, disabled: isRunning || info.archived, onClick: () => void archiveCard() }, t("canvas.freeCard.archive"))), isRunning ? /* @__PURE__ */ React.createElement(Button2, { danger: true, icon: /* @__PURE__ */ React.createElement(Square, { className: "size-3.5" }), onClick: () => onStop(node.id) }, t("canvas.freeCard.stop")) : /* @__PURE__ */ React.createElement(Button2, { type: "primary", icon: /* @__PURE__ */ React.createElement(ArrowUp, { className: "size-3.5" }), disabled: info.outputType === "other", title: info.outputType === "other" ? t("canvas.freeCard.otherWorkflowHint") : void 0, onClick: generate }, t("canvas.freeCard.generate")))) : null
  ));
}
var FREE_CARD_IMAGE_SPEC = { width: 340, height: 240 };
var FREE_CARD_VIDEO_SPEC = { width: 420, height: 236 };
var FREE_CARD_VIDEO_MAX = 420;
function freeCardFitSize(width, height, maxWidth, maxHeight) {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const scale = Math.min(1, maxWidth / w, maxHeight / h);
  return { width: w * scale, height: h * scale };
}
function freeCardImageMetadata(image) {
  return { content: image.url, storageKey: image.storageKey, status: "success", naturalWidth: image.width, naturalHeight: image.height, bytes: image.bytes, mimeType: image.mimeType };
}
function freeCardVideoMetadata(video) {
  return { content: video.url, storageKey: video.storageKey, status: "success", naturalWidth: video.width, naturalHeight: video.height, bytes: video.bytes, mimeType: video.mimeType || "video/mp4", durationMs: video.durationMs };
}
function freeCardReferenceUrl(image) {
  return image.storageKey || image.url || (!String(image.dataUrl || "").startsWith("data:") ? image.dataUrl : void 0);
}
function freeCardApplyVideo(node, video, extra = {}) {
  const size = freeCardFitSize(video.width || node.width, video.height || node.height, FREE_CARD_VIDEO_MAX, FREE_CARD_VIDEO_MAX);
  return {
    width: size.width,
    height: size.height,
    position: { x: node.position.x + node.width / 2 - size.width / 2, y: node.position.y + node.height / 2 - size.height / 2 },
    metadata: { ...node.metadata, ...freeCardVideoMetadata(video), ...extra, videoTaskId: void 0, videoTaskProvider: void 0 }
  };
}
function freeCardCanceled(error, signal, t) {
  return signal.aborted || error instanceof Error && (error.name === "AbortError" || error.message === t("common.requestCanceled"));
}
async function runFreeCardGeneration({ host, services: services3, config, nodeId, prompt }) {
  const sourceNode = host.getNode(nodeId);
  const info = sourceNode?.metadata?.freeCard;
  if (!sourceNode || !info) return;
  if (info.outputType === "other") {
    host.notify("warning", host.t("canvas.freeCard.otherWorkflowHint"));
    return;
  }
  const effectivePrompt = prompt.trim() || String(sourceNode.metadata?.prompt || "").trim();
  if (info.prompt && !effectivePrompt) {
    host.notify("warning", host.t("canvas.freeCard.needPrompt"));
    return;
  }
  const workflows = services3.useCustomWorkflowStore.getState().workflows;
  const customWorkflow = workflows.find((workflow) => workflow.freeId === info.id) || services3.findCustomWorkflow(sourceNode.metadata?.model || "") || null;
  const customView = customWorkflow ? services3.customWorkflowView(customWorkflow) : null;
  const customParams = sourceNode.metadata?.params?.customParams || {};
  const customTextValues = { ...sourceNode.metadata?.customTexts || {} };
  const primaryText = customView?.primaryText || customView?.textInputs?.[0];
  if (primaryText && effectivePrompt) customTextValues[`${primaryText.node}\0${primaryText.input}`] = effectivePrompt;
  const customRequest = customView && customWorkflow ? { params: customParams, fields: customView.params, flowId: customWorkflow.flowId || "", bypassStages: customView.disabledStages || [], enableGroups: customView.enabledGroups || [] } : { params: customParams };
  const customText = customWorkflow ? services3.buildCustomTextRequest(customWorkflow, customTextValues) : {};
  const store = services3.useConfigStore.getState();
  const generationModel = info.outputType === "video" ? config.videoModel || config.model : config.imageModel || config.model;
  if (!customWorkflow && !store.isAiConfigReady(config, generationModel)) {
    store.openConfigDialog(true);
    return;
  }
  const run = host.generation.begin(nodeId, nodeId, nodeId);
  let childRun = null;
  let childId = "";
  const resetParentPreview = {
    previewUrl: void 0,
    previewMime: void 0,
    previewStep: void 0,
    previewTotal: void 0,
    stepProgress: void 0
  };
  if (info.outputType === "video") {
    host.updateMetadata(nodeId, {
      status: "loading",
      errorDetails: void 0,
      prompt: effectivePrompt,
      composerContent: effectivePrompt,
      ...resetParentPreview
    });
  }
  const updateSourcePreview = (preview) => {
    if (!preview?.url) return;
    host.updateMetadata(nodeId, {
      previewUrl: preview.url,
      previewMime: preview.mime,
      previewStep: preview.step,
      previewTotal: preview.total,
      stepProgress: preview.step != null && preview.total ? { step: preview.step, total: preview.total } : sourceNode.metadata?.stepProgress
    });
  };
  try {
    const context = await host.getGenerationContext(nodeId, effectivePrompt);
    if (run.signal.aborted) return;
    const references = (context.references || []).slice(0, Math.max(0, info.imageInputs));
    const loras = context.loras || [];
    const count = Math.max(1, Math.min(15, Math.floor(Number(sourceNode.metadata?.count ?? config.canvasImageCount ?? info.count) || 1)));
    const size = services3.normalizePixelSize(sourceNode.metadata?.size || (info.size ? `${info.size.width}x${info.size.height}` : void 0));
    const ratio = sourceNode.metadata?.aspectRatio || info.aspectRatio || "";
    const seed = sourceNode.metadata?.seed || info.seed || "";
    const seedFixed = (sourceNode.metadata?.seedFixed || "false") === "true";
    if (info.outputType === "video") {
      childId = crypto.randomUUID();
      const videoMetadata = {
        prompt: effectivePrompt,
        status: "loading",
        model: config.videoModel || config.model,
        size,
        freeWorkflowId: info.id
      };
      host.addNode({
        id: childId,
        type: "video",
        title: effectivePrompt.slice(0, 32) || info.name,
        position: { x: sourceNode.position.x + sourceNode.width + 96, y: sourceNode.position.y },
        width: FREE_CARD_VIDEO_SPEC.width,
        height: FREE_CARD_VIDEO_SPEC.height,
        metadata: videoMetadata
      });
      host.applyOps([{ type: "connect_nodes", fromNodeId: nodeId, toNodeId: childId }]);
      childRun = host.generation.begin(childId, nodeId, nodeId, 1, run.controller);
      const taskId = await services3.freeWorkflow.createFreeWorkflowVideoTask(config, info.id, {
        prompt: effectivePrompt,
        size,
        ratio,
        count,
        seed,
        seedFixed,
        images: references,
        loras,
        ...customRequest,
        ...customText,
        signal: childRun.signal
      });
      host.updateMetadata(childId, { videoTaskId: taskId, videoTaskProvider: "openai" });
      const localVideoModel = config.videoModel || config.model;
      const videoFile = await host.generation.waitTask(
        { id: taskId, provider: "openai", model: localVideoModel },
        {
          signal: childRun.signal,
          onPreview: (preview) => updateSourcePreview(preview),
          onSteps: (steps) => host.updateMetadata(childId, { stepProgress: steps }),
          onFallbackNotice: (notice) => host.updateMetadata(childId, { fallbackNotice: notice || void 0 })
        }
      );
      const video = await host.generation.storeMedia(videoFile);
      const child = host.getNode(childId);
      if (child) {
        host.applyOps([{ type: "update_node", id: childId, patch: freeCardApplyVideo(child, video, { prompt: effectivePrompt, model: localVideoModel, size, freeWorkflowId: info.id, previewUrl: void 0, previewMime: void 0, previewStep: void 0, previewTotal: void 0 }) }]);
      }
      host.updateMetadata(nodeId, { status: "success", errorDetails: void 0, previewUrl: void 0, previewMime: void 0, previewStep: void 0, previewTotal: void 0 });
    } else {
      const reuseNode = !sourceNode.metadata?.content || config.nodeRegenerateBehavior === "overwrite";
      const rootId = reuseNode ? nodeId : crypto.randomUUID();
      const imageIds = Array.from({ length: count }, () => crypto.randomUUID());
      const loadingImages = imageIds.map((id2) => ({ id: id2, status: "loading", content: "", naturalWidth: 0, naturalHeight: 0, bytes: 0, mimeType: "" }));
      if (reuseNode) {
        host.updateMetadata(nodeId, {
          prompt: effectivePrompt,
          composerContent: effectivePrompt,
          status: "loading",
          errorDetails: void 0,
          ...resetParentPreview,
          images: loadingImages,
          primaryImageId: void 0,
          // 同主卡复用分支：先清旧图字段，只留 images 占位（project.tsx:3146）。
          content: void 0,
          storageKey: void 0,
          naturalWidth: void 0,
          naturalHeight: void 0,
          bytes: void 0,
          mimeType: void 0
        });
      } else {
        host.updateMetadata(nodeId, { status: "success", errorDetails: void 0 });
        host.addNode({
          id: rootId,
          type: "image",
          title: effectivePrompt.slice(0, 32) || info.name,
          position: { x: sourceNode.position.x + sourceNode.width + 96, y: sourceNode.position.y + sourceNode.height / 2 - FREE_CARD_IMAGE_SPEC.height / 2 },
          width: FREE_CARD_IMAGE_SPEC.width,
          height: FREE_CARD_IMAGE_SPEC.height,
          metadata: {
            prompt: effectivePrompt,
            status: "loading",
            images: loadingImages,
            count,
            model: info.name,
            size,
            generationType: references.length ? "edit" : "generation",
            references: references.map(freeCardReferenceUrl).filter(Boolean),
            freeWorkflowId: info.id,
            freeWorkflowOriginNodeId: nodeId
          }
        });
        host.applyOps([{ type: "connect_nodes", fromNodeId: nodeId, toNodeId: rootId }]);
      }
      childId = rootId;
      childRun = host.generation.begin(rootId, nodeId, nodeId, count, run.controller);
      const imageResult = await services3.freeWorkflow.requestFreeWorkflowImage(config, info.id, {
        prompt: effectivePrompt,
        size,
        ratio,
        count,
        seed,
        seedFixed,
        images: references,
        ...customRequest,
        ...customText,
        signal: childRun.signal,
        onProgress: (progress) => {
          if (!progress?.previewUrl) return;
          const node = host.getNode(rootId);
          if (!node) return;
          host.updateMetadata(rootId, {
            images: (node.metadata?.images || []).map((image, index) => index === 0 ? { ...image, previewUrl: progress.previewUrl, previewStep: progress.step, previewTotal: progress.total } : image)
          });
        }
      });
      const primaryGroup = imageResult.outputs.find((group) => group.nodeId === imageResult.primaryNodeId) || imageResult.outputs[0];
      if (!primaryGroup) throw new Error(host.t("canvas.projectPage.generationFailed"));
      const primaryEntries = primaryGroup.entries.filter((entry) => entry.dataUrl);
      if (!primaryEntries.length) throw new Error(host.t("canvas.projectPage.generationFailed"));
      const uploadedItems = [];
      for (const entry of primaryEntries) uploadedItems.push(await host.uploadImage(entry.dataUrl, { signal: childRun.signal }));
      const images = uploadedItems.map((uploaded, index) => ({ id: imageIds[index] || crypto.randomUUID(), status: "success", content: uploaded.url, storageKey: uploaded.storageKey, naturalWidth: uploaded.width, naturalHeight: uploaded.height, bytes: uploaded.bytes, mimeType: uploaded.mimeType }));
      const primary = images[0];
      const imageSize = freeCardFitSize(primary.naturalWidth, primary.naturalHeight, FREE_CARD_IMAGE_SPEC.width, FREE_CARD_IMAGE_SPEC.height);
      const root = host.getNode(rootId);
      if (root) {
        const center = { x: root.position.x + root.width / 2, y: root.position.y + root.height / 2 };
        host.applyOps([{ type: "update_node", id: rootId, patch: {
          // 原地写回时保留自由卡自身标题；新建子卡沿用提示词标题。
          ...reuseNode ? {} : { title: effectivePrompt.slice(0, 32) || info.name },
          position: { x: center.x - imageSize.width / 2, y: center.y - imageSize.height / 2 },
          width: imageSize.width,
          height: imageSize.height,
          metadata: {
            ...root.metadata,
            ...freeCardImageMetadata(uploadedItems[0]),
            prompt: effectivePrompt,
            status: "success",
            errorDetails: void 0,
            images,
            primaryImageId: primary.id,
            // count 与输出溯源标记仅子卡携带；原地写回不覆盖自由卡自身的 count 配置。
            ...reuseNode ? {} : { count: images.length, freeWorkflowOutputNodeId: primaryGroup.nodeId, freeWorkflowOutputPreview: primaryGroup.preview, freeWorkflowOutputKey: primaryGroup.nodeId }
          }
        } }]);
      }
      const siblingGroups = imageResult.outputs.filter((group) => group !== primaryGroup && group.entries.length > 0);
      if (siblingGroups.length) {
        let groupIndex = 0;
        for (const group of siblingGroups) {
          const entries = group.entries.filter((entry) => entry.dataUrl);
          if (!entries.length) continue;
          const uploaded = [];
          for (const entry of entries) uploaded.push(await host.uploadImage(entry.dataUrl, { signal: childRun.signal }));
          const siblingImages = uploaded.map((item) => ({ id: crypto.randomUUID(), status: "success", content: item.url, storageKey: item.storageKey, naturalWidth: item.width, naturalHeight: item.height, bytes: item.bytes, mimeType: item.mimeType }));
          const siblingPrimary = siblingImages[0];
          if (!siblingPrimary) continue;
          const siblingSize = freeCardFitSize(siblingPrimary.naturalWidth, siblingPrimary.naturalHeight, FREE_CARD_IMAGE_SPEC.width, FREE_CARD_IMAGE_SPEC.height);
          const siblingId = crypto.randomUUID();
          host.addNode({
            id: siblingId,
            type: "image",
            title: `${group.title}${group.preview ? " \xB7 \u9884\u89C8" : ""}`,
            position: { x: sourceNode.position.x + sourceNode.width + 96, y: sourceNode.position.y + sourceNode.height / 2 - FREE_CARD_IMAGE_SPEC.height / 2 + FREE_CARD_IMAGE_SPEC.height + 24 + groupIndex * (FREE_CARD_IMAGE_SPEC.height + 24) },
            width: siblingSize.width,
            height: siblingSize.height,
            metadata: {
              prompt: effectivePrompt,
              status: "success",
              model: info.name,
              size,
              generationType: references.length ? "edit" : "generation",
              count: siblingImages.length,
              freeWorkflowId: info.id,
              freeWorkflowOutputNodeId: group.nodeId,
              freeWorkflowOutputPreview: group.preview,
              freeWorkflowOutputKey: group.nodeId,
              freeWorkflowOriginNodeId: nodeId,
              images: siblingImages,
              primaryImageId: siblingPrimary.id,
              ...freeCardImageMetadata(uploaded[0])
            }
          });
          host.applyOps([{ type: "connect_nodes", fromNodeId: nodeId, toNodeId: siblingId }]);
          groupIndex += 1;
        }
      }
    }
  } catch (error) {
    const resetCanceled = (id2) => {
      const node = id2 ? host.getNode(id2) : null;
      if (!node || node.metadata?.status !== "loading") return;
      host.updateMetadata(id2, {
        status: "idle",
        errorDetails: void 0,
        ...resetParentPreview,
        images: node.metadata?.images?.map((image) => image.status === "loading" ? { ...image, status: "error", errorDetails: host.t("common.requestCanceled"), previewUrl: void 0, previewStep: void 0, previewTotal: void 0 } : image)
      });
    };
    if (freeCardCanceled(error, run.signal, host.t)) {
      resetCanceled(nodeId);
      if (childId && childId !== nodeId) resetCanceled(childId);
      return;
    }
    const errorDetails = error instanceof Error ? error.message : host.t("canvas.projectPage.generationFailed");
    host.notify("error", errorDetails);
    if (info.outputType === "video") {
      host.updateMetadata(nodeId, { status: "error", errorDetails, ...resetParentPreview });
      const child = childId ? host.getNode(childId) : null;
      if (child) {
        host.updateMetadata(childId, {
          status: "error",
          errorDetails,
          stepProgress: void 0,
          images: child.metadata?.images?.map((image) => image.status === "loading" ? { ...image, status: "error", errorDetails, previewUrl: void 0, previewStep: void 0, previewTotal: void 0 } : image)
        });
      }
    } else if (childId) {
      const root = host.getNode(childId);
      if (root) {
        host.updateMetadata(childId, {
          status: "error",
          errorDetails: host.t("canvas.projectPage.allFailed"),
          ...resetParentPreview,
          images: root.metadata?.images?.map((image) => image.status === "loading" ? { ...image, status: "error", errorDetails, previewUrl: void 0, previewStep: void 0, previewTotal: void 0 } : image)
        });
      }
    }
  } finally {
    childRun?.finish();
    run.finish();
  }
}
function CanvasFreeCardShellPanel({ node, nodes, connectedNodes, isRunning, mentionReferences, host, onChange, onConfigChange, onPromptChange, onStop, onDisconnectReference, onStartReferenceSelection }) {
  const theme = useCanvasTheme();
  const { message } = App2.useApp();
  const config = useEffectiveConfig();
  const runGeneration = (nodeId, prompt) => {
    void runFreeCardGeneration({ host, services, config, nodeId, prompt });
  };
  const hook = useFreeCardWorkflow({ node, config, onChange });
  const info = hook.info;
  const [selectedSource, setSelectedSource] = useState3("");
  const [aiStarting, setAiStarting] = useState3(false);
  const startAiAdd = async () => {
    if (!selectedSource) {
      message.warning("\u5148\u9009\u62E9\u5DE5\u4F5C\u6D41");
      return;
    }
    setAiStarting(true);
    try {
      useAgentStore.getState().openPanel();
      const base = PI_AGENT_BASE_URL.trim().replace(/\/+$/, "");
      const response = await fetch(`${/\/v1$/i.test(base) ? base : `${base}/v1`}/models`);
      if (!response.ok) throw new Error(`pi Agent \u672A\u8FDE\u63A5\uFF08HTTP ${response.status}\uFF09`);
      const text = "$add-free-workflow \u5E2E\u6211\u628A\u8FD9\u4E2A ComfyUI \u5DE5\u4F5C\u6D41\u6DFB\u52A0\u6210\u81EA\u7531\u5361\u7247\uFF0C\u81EA\u52A8\u62AB\u9732\u91CD\u8981\u53C2\u6570\u3001\u7ED9\u591A\u5B50\u6D41\u6539\u540D\u3001\u9009\u91CD\u8981\u8F93\u5165\u548C\u6A21\u5F0F\uFF0C\u5E76\u505A\u4E0D\u8DD1 GPU \u7684\u7B80\u5355\u6D4B\u8BD5\u3002";
      const context = [
        `\u5F53\u524D\u5361\u7247\u8282\u70B9\uFF1A${node.id}\uFF08\u81EA\u7531\u5361\u7247\u7A7A\u6001\uFF1B\u5EFA\u5361\u65F6\u628A nodeId \u4F20\u7ED9 free_workflow_create_card\uFF0C\u76F4\u63A5\u7ED1\u6210\u8FD9\u5F20\u5361\uFF09\u3002`,
        `\u7528\u6237\u5DF2\u9009\u62E9\u5DE5\u4F5C\u6D41\u6E90\uFF1A${selectedSource}`,
        "\u6309 add-free-workflow \u7684 G0\u2013G6 \u987A\u5E8F\u6267\u884C\uFF1BG6 valid=true \u540E\u518D\u8C03\u7528 free_workflow_create_card \u5EFA\u5361\uFF1B\u5168\u7A0B\u4E0D\u8DD1 GPU\u3002"
      ].join("\n");
      window.dispatchEvent(new CustomEvent("qoder:agent-send", { detail: { text, context, skill: "add-free-workflow" } }));
      message.success("\u5DF2\u4EA4\u7ED9 pi Agent\uFF0C\u6B63\u5728\u6309 skill \u6DFB\u52A0\u5DE5\u4F5C\u6D41");
    } catch (error) {
      message.error(error instanceof Error ? error.message : "AI \u6DFB\u52A0\u5DE5\u4F5C\u6D41\u542F\u52A8\u5931\u8D25");
    } finally {
      setAiStarting(false);
    }
  };
  if (!info) {
    const options = hook.sources.map((source) => ({
      value: source.relative,
      label: `${source.name}${source.folder ? ` \xB7 ${source.folder}` : ""}${source.format === "ui" ? " \xB7 UI" : source.format === "api" ? " \xB7 API" : " \xB7 \u4E0D\u53EF\u7528"}`,
      disabled: source.format === "invalid"
    }));
    return /* @__PURE__ */ React.createElement(
      "div",
      {
        className: "w-[640px] max-w-[calc(100vw-32px)] rounded-2xl border p-3 shadow-2xl backdrop-blur",
        style: { background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text },
        onMouseDown: (event) => event.stopPropagation(),
        onPointerDown: (event) => event.stopPropagation(),
        onWheel: (event) => event.stopPropagation()
      },
      /* @__PURE__ */ React.createElement("div", { className: "flex items-center gap-2 text-sm font-semibold" }, /* @__PURE__ */ React.createElement(Sparkles, { className: "size-4" }), "\u81EA\u7531\u5361\u7247"),
      /* @__PURE__ */ React.createElement("div", { className: "mt-1 text-xs leading-4", style: { color: theme.node.muted } }, "\u9009\u62E9\u5DE5\u4F5C\u6D41\uFF1A\u7A7A\u767D\u5361\u751F\u6210\u4F1A\u76F4\u63A5\u843D\u5728\u672C\u5361\uFF1B\u5361\u4E0A\u5DF2\u6709\u56FE\u65F6\uFF0C\u518D\u751F\u6210\u624D\u65B0\u5EFA\u5B50\u5361\u3002"),
      /* @__PURE__ */ React.createElement("div", { className: "mt-3 flex items-center gap-2" }, /* @__PURE__ */ React.createElement(
        Select,
        {
          className: "min-w-0 flex-1",
          showSearch: true,
          optionFilterProp: "label",
          value: selectedSource || void 0,
          placeholder: "\u9009\u62E9\u5DE5\u4F5C\u6D41",
          options,
          loading: hook.sourcesLoading,
          onChange: setSelectedSource,
          notFoundContent: hook.sourcesLoading ? "\u6B63\u5728\u8BFB\u53D6\u5DE5\u4F5C\u6D41\u2026" : hook.sourcesError || "\u6CA1\u6709\u53EF\u7528\u5DE5\u4F5C\u6D41"
        }
      ), /* @__PURE__ */ React.createElement(Button2, { size: "small", icon: /* @__PURE__ */ React.createElement(RefreshCw2, { className: `size-3.5 ${hook.sourcesLoading ? "animate-spin" : ""}` }), onClick: () => void hook.loadSources(), disabled: hook.sourcesLoading, title: "\u5237\u65B0\u5DE5\u4F5C\u6D41\u5217\u8868" })),
      hook.sourcesError ? /* @__PURE__ */ React.createElement("div", { className: "mt-2 text-xs text-red-500" }, hook.sourcesError) : null,
      /* @__PURE__ */ React.createElement("div", { className: "mt-3 flex items-center justify-between gap-2" }, /* @__PURE__ */ React.createElement("span", { className: "text-[11px]", style: { color: theme.node.muted } }, "\u56FE\u7247/\u89C6\u9891\u5DE5\u4F5C\u6D41\uFF1B\u5176\u4ED6\u7528\u6807\u51C6\u5361\u3002"), /* @__PURE__ */ React.createElement("div", { className: "flex items-center gap-2" }, /* @__PURE__ */ React.createElement(Tooltip, { title: !selectedSource ? "\u5148\u9009\u62E9\u5DE5\u4F5C\u6D41" : void 0 }, /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement(Button2, { size: "small", type: "text", icon: /* @__PURE__ */ React.createElement(Sparkles, { className: "size-3.5" }), loading: aiStarting, disabled: !selectedSource || aiStarting, onClick: () => void startAiAdd() }, "AI \u81EA\u52A8\u6DFB\u52A0"))), /* @__PURE__ */ React.createElement(Button2, { type: "primary", size: "small", loading: hook.importing, disabled: !selectedSource || hook.importing, onClick: () => void hook.selectSource(selectedSource) }, "\u4F7F\u7528\u6B64\u5DE5\u4F5C\u6D41")))
    );
  }
  if (info.outputType === "other") {
    return /* @__PURE__ */ React.createElement(
      CanvasFreeCardPanel,
      {
        node,
        nodes,
        connectedNodes,
        isRunning,
        onChange,
        onGenerate: runGeneration,
        onStop,
        onDisconnectReference,
        onStartReferenceSelection
      }
    );
  }
  if (!hook.customWorkflow) {
    return /* @__PURE__ */ React.createElement(
      "div",
      {
        className: "w-[640px] max-w-[calc(100vw-32px)] rounded-2xl border p-3 shadow-2xl backdrop-blur",
        style: { background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text },
        onMouseDown: (event) => event.stopPropagation(),
        onPointerDown: (event) => event.stopPropagation(),
        onWheel: (event) => event.stopPropagation()
      },
      /* @__PURE__ */ React.createElement("div", { className: "flex items-center gap-2 text-sm font-semibold" }, /* @__PURE__ */ React.createElement(Sparkles, { className: "size-4" }), "\u81EA\u7531\u5361\u7247 \xB7 ", info.name),
      /* @__PURE__ */ React.createElement("div", { className: "mt-1 text-xs leading-4", style: { color: theme.node.muted } }, hook.ensureError ? `\u8BFB\u53D6\u6E90\u5DE5\u4F5C\u6D41\u5931\u8D25\uFF1A${hook.ensureError}` : "\u6B63\u5728\u51C6\u5907\u81EA\u7531\u5361\u53C2\u6570\u2026"),
      /* @__PURE__ */ React.createElement("div", { className: "mt-3" }, /* @__PURE__ */ React.createElement(FreeCardWorkflowSection, { ...hookSectionProps(hook) })),
      hook.ensureError ? /* @__PURE__ */ React.createElement("div", { className: "mt-2 flex justify-end" }, /* @__PURE__ */ React.createElement(Button2, { size: "small", onClick: hook.retryEnsure }, "\u91CD\u8BD5")) : null
    );
  }
  return /* @__PURE__ */ React.createElement(
    PromptPanel,
    {
      node,
      nodes,
      connectedNodes,
      mentionReferences,
      isRunning,
      modeOverride: info.outputType === "video" ? "video" : "image",
      freeCardWorkflow: { name: hook.customWorkflow.name || info.name },
      workflowSection: (options) => /* @__PURE__ */ React.createElement(FreeCardWorkflowSection, { ...hookSectionProps(hook), ...options }),
      hideMaskActions: true,
      onPromptChange,
      onConfigChange,
      onGenerate: (nodeId, _mode, prompt) => runGeneration(nodeId, prompt),
      onStop,
      onDisconnectReference,
      onStartReferenceSelection,
      onOpenMaskEditor: () => message.warning("\u81EA\u7531\u5361\u4E0D\u652F\u6301\u8499\u7248\uFF1B\u8BF7\u7528\u6807\u51C6\u5361")
    }
  );
}
function hookSectionProps(hook) {
  return {
    info: hook.info,
    sources: hook.sources,
    sourcesLoading: hook.sourcesLoading,
    sourcesError: hook.sourcesError,
    importing: hook.importing,
    archiving: hook.archiving,
    sourceMissing: hook.sourceMissing,
    sourceChanged: hook.sourceChanged,
    warnings: hook.warnings,
    onSelectSource: hook.selectSource,
    onRefreshSources: () => void hook.loadSources(),
    onArchive: () => void hook.archiveCard(),
    onOpenComfyUI: () => void hook.openComfyUI()
  };
}

// infinite-canvas/plugins/canvas/free-card/src/site-tools.ts
var { useConfigStore: useConfigStore2, useCustomWorkflowStore: useCustomWorkflowStore3, customWorkflowView, useAgentStore: useAgentStore2, freeWorkflow: freeWorkflow3 } = services;
function freeWorkflowConfig() {
  return useConfigStore2.getState().config;
}
function compactFreeWorkflow(summary) {
  return {
    id: summary.id,
    name: summary.name,
    sourceRel: summary.sourceRel,
    sourceFormat: summary.sourceFormat,
    outputType: summary.outputType,
    pageCount: summary.pageCount ?? 1,
    size: summary.size,
    aspectRatio: summary.aspectRatio,
    count: summary.count,
    hasSeed: summary.hasSeed,
    seed: summary.seed,
    textInputs: summary.textInputs || [],
    primaryText: summary.primaryText || null,
    flows: (summary.flows || []).map((flow) => ({ id: flow.id, label: flow.label, main: flow.main, outputs: flow.outputs, textInputs: flow.textInputs || [], primaryText: flow.primaryText || null })),
    params: summary.params || [],
    warnings: summary.warnings || []
  };
}
function compactStoreEntry(entry) {
  const view = customWorkflowView(entry);
  return { id: view.id, freeId: view.freeId, name: view.name, outputType: view.outputType, kind: view.kind, mode: view.mode, flowId: view.flowId || "", flowNames: view.flowNames || {}, textSelection: view.textSelection || [], textNames: view.textNames || {}, blocks: view.blocks || [], layout: view.layout || [] };
}
async function listFreeWorkflowSources(input) {
  const sources = await freeWorkflow3.fetchFreeWorkflowSources(freeWorkflowConfig());
  const query = String(input.query || "").trim().toLowerCase();
  const kind = String(input.kind || "").trim();
  const filtered = sources.filter((source) => !query || `${source.name} ${source.relative}`.toLowerCase().includes(query));
  return { kind, total: filtered.length, sources: filtered.map((source) => ({ rel: source.relative, name: source.name, folder: source.folder, format: source.format, signature: source.updatedAt || "", updatedAt: source.updatedAt || "" })) };
}
async function importFreeWorkflowTool(input) {
  const config = freeWorkflowConfig();
  const sourceRel = String(input.sourceRel || "").trim();
  if (!sourceRel) throw new Error("sourceRel \u4E0D\u80FD\u4E3A\u7A7A");
  const name2 = String(input.name || "").trim();
  const existing = (await freeWorkflow3.fetchFreeWorkflows(config)).find((workflow) => workflow.sourceRel === sourceRel && !workflow.snapshot);
  let summary;
  let mode = "imported";
  if (existing) {
    try {
      const result = await freeWorkflow3.syncFreeWorkflow(config, existing.id, true);
      summary = result.workflow;
      mode = result.changed ? "synced" : "reused";
    } catch {
      summary = existing;
      mode = "reused";
    }
  } else {
    summary = await freeWorkflow3.importFreeWorkflow(config, sourceRel);
  }
  if (name2 && summary.name !== name2) summary = await freeWorkflow3.renameFreeWorkflow(config, summary.id, name2);
  const storeEntry = await ensureFreeCardWorkflowEntry(summary, { params: summary.params || [] });
  return { mode, existing: Boolean(existing), requestedKind: String(input.kind || ""), entry: { ...compactFreeWorkflow(summary), storeId: storeEntry.id } };
}
async function graphFreeWorkflow(input) {
  const id2 = String(input.id || "").trim();
  if (!id2) throw new Error("id \u4E0D\u80FD\u4E3A\u7A7A");
  return freeWorkflow3.fetchFreeWorkflowGraph(freeWorkflowConfig(), id2, String(input.flowId || ""));
}
async function healthFreeWorkflow(input) {
  const id2 = String(input.id || "").trim();
  if (!id2) throw new Error("id \u4E0D\u80FD\u4E3A\u7A7A");
  return freeWorkflow3.fetchFreeWorkflowHealth(freeWorkflowConfig(), id2, String(input.flowId || ""));
}
async function setFreeWorkflowParams(input) {
  const id2 = String(input.id || "").trim();
  const params = Array.isArray(input.params) ? input.params : [];
  if (!id2) throw new Error("id \u4E0D\u80FD\u4E3A\u7A7A");
  if (!params.length) throw new Error("params \u4E0D\u80FD\u4E3A\u7A7A");
  const summary = await freeWorkflow3.saveFreeWorkflowParams(freeWorkflowConfig(), id2, params);
  const entry = useCustomWorkflowStore3.getState().workflows.find((workflow) => workflow.freeId === id2 || workflow.id === id2);
  if (entry) {
    const view = customWorkflowView(entry);
    useCustomWorkflowStore3.getState().setParams(entry.id, params, params.map((param) => param.key), view.spans || {}, view.blocks || []);
  }
  return { entry: compactFreeWorkflow(summary) };
}
function configureFreeWorkflow(input) {
  const id2 = String(input.id || "").trim();
  if (!id2) throw new Error("id \u4E0D\u80FD\u4E3A\u7A7A");
  const store = useCustomWorkflowStore3.getState();
  const entry = store.workflows.find((workflow) => workflow.freeId === id2 || workflow.id === id2);
  if (!entry) throw new Error("\u5DE5\u4F5C\u6D41\u6761\u76EE\u4E0D\u5B58\u5728");
  const view = customWorkflowView(entry);
  const flowId = String(input.flowId || view.flowId || "");
  if (input.flowNames && typeof input.flowNames === "object") {
    for (const [target, value] of Object.entries(input.flowNames)) store.setFlowName(entry.id, target, String(value || ""));
  }
  const primary = input.primaryText && typeof input.primaryText === "object" ? input.primaryText : null;
  const textInputs = view.textInputs || [];
  const normalizeTextKey = (value) => {
    if (value.includes("\0")) return value;
    const match = textInputs.find((item) => `${item.node}:${item.input}` === value);
    return match ? `${match.node}\0${match.input}` : value;
  };
  let selection = Array.isArray(input.textSelection) ? input.textSelection.map((key) => normalizeTextKey(String(key))).filter(Boolean).slice(0, 4) : null;
  if (primary?.node && primary.input) {
    const key = `${String(primary.node)}\0${String(primary.input)}`;
    selection = [.../* @__PURE__ */ new Set([key, ...(selection || view.textSelection || []).map((item) => normalizeTextKey(String(item)))])].slice(0, 4);
  } else if (selection) {
    selection = [...new Set(selection)].slice(0, 4);
  }
  if (selection) store.setTextSelection(entry.id, flowId, selection);
  if (input.textNames && typeof input.textNames === "object") {
    for (const [key, value] of Object.entries(input.textNames)) store.setTextName(entry.id, flowId, normalizeTextKey(String(key)), String(value || ""));
  }
  if (input.mode) store.setPageMode(entry.id, flowId, String(input.mode));
  if (Array.isArray(input.blocks) || Array.isArray(input.layout)) {
    const current = customWorkflowView(entry);
    store.setParams(entry.id, current.params, Array.isArray(input.layout) ? input.layout.map(String) : current.layout || [], current.spans || {}, Array.isArray(input.blocks) ? input.blocks.map(String) : current.blocks || []);
  }
  const updated = useCustomWorkflowStore3.getState().workflows.find((workflow) => workflow.id === entry.id) || entry;
  return { entry: compactStoreEntry(updated) };
}
async function syncFreeWorkflowTool(input) {
  const id2 = String(input.id || "").trim();
  if (!id2) throw new Error("id \u4E0D\u80FD\u4E3A\u7A7A");
  const result = await freeWorkflow3.syncFreeWorkflow(freeWorkflowConfig(), id2, Boolean(input.force));
  const entry = useCustomWorkflowStore3.getState().workflows.find((workflow) => workflow.freeId === id2 || workflow.id === id2);
  if (entry) useCustomWorkflowStore3.getState().applySourceUpdate(entry.id, result.workflow);
  return { changed: result.changed, entry: compactFreeWorkflow(result.workflow) };
}
async function renameFreeWorkflowTool(input) {
  const id2 = String(input.id || "").trim();
  const name2 = String(input.name || "").trim();
  if (!id2 || !name2) throw new Error("id \u548C name \u4E0D\u80FD\u4E3A\u7A7A");
  const summary = await freeWorkflow3.renameFreeWorkflow(freeWorkflowConfig(), id2, name2);
  const entry = useCustomWorkflowStore3.getState().workflows.find((workflow) => workflow.freeId === id2 || workflow.id === id2);
  if (entry) useCustomWorkflowStore3.getState().renameWorkflow(entry.id, name2);
  return { entry: compactFreeWorkflow(summary) };
}
async function buildFreeWorkflowRequest(input) {
  const id2 = String(input.id || "").trim();
  if (!id2) throw new Error("id \u4E0D\u80FD\u4E3A\u7A7A");
  return freeWorkflow3.validateFreeWorkflowRequest(freeWorkflowConfig(), id2, {
    flowId: input.flowId,
    prompt: input.prompt,
    texts: input.texts,
    primaryText: input.primaryText,
    size: input.size,
    seed: input.seed,
    count: input.count,
    seedFixed: input.seedFixed,
    ratio: input.ratio,
    images: input.images,
    enableGroups: input.enableGroups
  });
}
async function createFreeWorkflowCard(input) {
  const id2 = String(input.id || "").trim();
  if (!id2) throw new Error("id \u4E0D\u80FD\u4E3A\u7A7A");
  const config = freeWorkflowConfig();
  const summary = await freeWorkflow3.fetchFreeWorkflow(config, id2);
  if (summary.outputType !== "image" && summary.outputType !== "video") throw new Error("\u81EA\u7531\u5361\u7247\u76EE\u524D\u53EA\u63A5\u56FE\u7247/\u89C6\u9891\u5DE5\u4F5C\u6D41\uFF1B\u5176\u4ED6\u8BF7\u7528\u6807\u51C6\u5361");
  const entry = await ensureFreeCardWorkflowEntry(summary, { params: summary.params || [] });
  const context = useAgentStore2.getState().canvasContext;
  if (!context) throw new Error("\u5F53\u524D\u4E0D\u5728\u753B\u5E03\u9875\u9762\uFF0C\u65E0\u6CD5\u5EFA\u5361");
  const patch = freeCardMetadataPatch(summary, entry.id, true);
  const refs = Array.isArray(input.refs) ? input.refs.filter((item) => typeof item === "string") : [];
  const requested = String(input.nodeId || "").trim();
  const target = requested ? context.snapshot.nodes.find((node) => node.id === requested && node.type === "free-card") : void 0;
  const nodeId = target?.id || `free-card-${Date.now()}`;
  const ops = target ? [{ type: "update_node", id: nodeId, metadata: patch }] : [{ type: "add_node", id: nodeId, nodeType: "free-card", metadata: patch }];
  refs.forEach((fromNodeId) => ops.push({ type: "connect_nodes", fromNodeId, toNodeId: nodeId }));
  ops.push({ type: "select_nodes", ids: [nodeId] });
  context.applyOps(ops);
  const stored = useCustomWorkflowStore3.getState().workflows.find((workflow) => workflow.id === entry.id);
  return {
    ok: true,
    nodeId,
    reusedCard: Boolean(target),
    entryId: entry.id,
    workflow: compactFreeWorkflow(summary),
    entry: stored ? compactStoreEntry(stored) : null,
    next: "\u5361\u7247\u5DF2\u5EFA\u597D\uFF1B\u771F\u5B9E\u751F\u6210\u9700\u7528\u6237\u786E\u8BA4\u540E\u518D\u89E6\u53D1\u3002"
  };
}
var str = { type: "string" };
var strings = { type: "array", items: { type: "string" } };
var object = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: true });
var freeCardSiteTools = [
  {
    name: "free_workflow_list_sources",
    label: "\u5217\u51FA\u5DE5\u4F5C\u6D41\u6E90",
    description: "G0\uFF1A\u5217\u51FA ComfyUI \u5DE5\u4F5C\u6D41\u76EE\u5F55\u91CC\u7684\u53EF\u5BFC\u5165\u6E90\uFF08rel/name/format\uFF09\uFF0C\u652F\u6301 kind/query \u8FC7\u6EE4\u3002",
    parameters: object({ kind: str, query: str }),
    run: (input) => listFreeWorkflowSources(input)
  },
  {
    name: "free_workflow_import",
    label: "\u5BFC\u5165\u5DE5\u4F5C\u6D41",
    description: "G1\uFF1A\u6309 sourceRel \u5E42\u7B49\u5BFC\u5165\u5DE5\u4F5C\u6D41\uFF08\u5DF2\u5B58\u5728\u5219\u540C\u6B65\u590D\u7528\uFF0C\u4FDD\u7559\u7528\u6237\u53C2\u6570/\u5E03\u5C40/\u6587\u672C\uFF09\uFF0C\u8FD4\u56DE entry\uFF08\u542B id\uFF09\u3002",
    parameters: object({ sourceRel: str, kind: str, name: str }, ["sourceRel"]),
    run: (input) => importFreeWorkflowTool(input)
  },
  {
    name: "free_workflow_graph",
    label: "\u8BFB\u53D6\u5DE5\u4F5C\u6D41\u56FE",
    description: "G2\uFF1A\u8BFB\u53D6\u81EA\u7531\u5DE5\u4F5C\u6D41\u8F6C\u6362\u56FE\uFF0C\u786E\u8BA4\u6709\u53EF\u8FBE\u8F93\u51FA\u3002",
    parameters: object({ id: str, flowId: str }, ["id"]),
    run: (input) => graphFreeWorkflow(input)
  },
  {
    name: "free_workflow_health",
    label: "\u5DE5\u4F5C\u6D41\u4F53\u68C0",
    description: "G3/G4\uFF1A\u53EA\u8BFB\u4F53\u68C0\uFF0C\u8FD4\u56DE issues/missingNodes/missingModels/reachableOutputs\uFF1B\u4E0D\u63D0\u4EA4 ComfyUI\u3002",
    parameters: object({ id: str, flowId: str }, ["id"]),
    run: (input) => healthFreeWorkflow(input)
  },
  {
    name: "free_workflow_set_params",
    label: "\u5199\u5165\u62AB\u9732\u53C2\u6570",
    description: "\u81EA\u52A8\u62AB\u9732\uFF1A\u5199\u56DE\u91CD\u8981\u53C2\u6570\uFF08\u6A21\u578B/LoRA/VAE/\u91C7\u6837/\u6B65\u6570/cfg \u7B49\uFF09\uFF0C\u4FDD\u7559\u7528\u6237\u5DF2\u6709\u503C\u3002params \u6BCF\u9879\u542B node/input/label/type/value/options\u3002",
    parameters: object({ id: str, params: { type: "array", items: { type: "object", additionalProperties: true } } }, ["id", "params"]),
    run: (input) => setFreeWorkflowParams(input)
  },
  {
    name: "free_workflow_configure",
    label: "\u914D\u7F6E\u9875\u540D/\u6587\u672C/\u6A21\u5F0F",
    description: "\u5199\u5DE5\u4F5C\u6D41\u5E93\u914D\u7F6E\uFF1A\u9875\u540D flowNames\u3001\u6587\u672C\u9009\u62E9 textSelection\uFF08\u9996\u9879\u4E3A\u4E3B\u6587\u672C\uFF09\u3001\u6587\u672C\u540D textNames\u3001\u6A21\u5F0F mode\u3001\u5757 blocks/layout\u3002",
    parameters: object({ id: str, flowId: str, flowNames: { type: "object", additionalProperties: { type: "string" } }, textSelection: strings, primaryText: { type: "object", additionalProperties: true }, textNames: { type: "object", additionalProperties: { type: "string" } }, mode: str, blocks: strings, layout: strings }, ["id"]),
    run: (input) => configureFreeWorkflow(input)
  },
  {
    name: "free_workflow_sync",
    label: "\u540C\u6B65\u5DE5\u4F5C\u6D41",
    description: "\u540C\u6B65\u5DE5\u4F5C\u6D41\u6E90\u6587\u4EF6\uFF0C\u5237\u65B0\u8F6C\u6362\u56FE/\u7ED1\u5B9A/\u4F53\u68C0\u3002",
    parameters: object({ id: str, force: { type: "boolean" } }, ["id"]),
    run: (input) => syncFreeWorkflowTool(input)
  },
  {
    name: "free_workflow_rename",
    label: "\u91CD\u547D\u540D\u5DE5\u4F5C\u6D41",
    description: "\u91CD\u547D\u540D\u81EA\u7531\u5DE5\u4F5C\u6D41\u6761\u76EE\uFF08\u53EA\u6539\u6CE8\u518C\u540D\uFF09\u3002",
    parameters: object({ id: str, name: str }, ["id", "name"]),
    run: (input) => renameFreeWorkflowTool(input)
  },
  {
    name: "free_workflow_build_request",
    label: "\u5E72\u8DD1\u6821\u9A8C\u8BF7\u6C42",
    description: "G6 \u5E72\u8DD1\uFF1A\u7EC4\u88C5\u8BF7\u6C42\u4F53\u5E76\u6821\u9A8C\u5FC5\u586B\u8F93\u5165\u4E0E\u53EF\u8FBE\u8F93\u51FA\uFF0C\u8FD4\u56DE {valid,errors,request}\uFF1B\u4E0D\u63D0\u4EA4\u3001\u4E0D\u8DD1 GPU\u3002",
    parameters: object({ id: str, flowId: str, prompt: str, texts: { type: "array", items: { type: "object", additionalProperties: true } }, primaryText: { type: "object", additionalProperties: true }, size: str, seed: {}, count: { type: "number" }, seedFixed: {}, ratio: str, images: strings, enableGroups: strings }, ["id"]),
    run: (input) => buildFreeWorkflowRequest(input)
  },
  {
    name: "free_workflow_create_card",
    label: "\u521B\u5EFA\u81EA\u7531\u5361\u7247",
    description: "\u5EFA\u5361\uFF1A\u628A\u5DE5\u4F5C\u6D41\u7ED1\u5B9A\u6210\u81EA\u7531\u5361\uFF08\u4EFB\u52A1\u4E0A\u4E0B\u6587\u7ED9\u4E86 nodeId \u5C31\u590D\u7528\u90A3\u5F20\u7A7A\u5361\uFF0C\u5426\u5219\u65B0\u5EFA\uFF09\uFF0C\u8FD4\u56DE nodeId\u3002\u4EC5\u5728 G6 valid=true \u540E\u8C03\u7528\u3002",
    parameters: object({ id: str, nodeId: str, flowId: str, refs: strings }, ["id"]),
    run: (input) => createFreeWorkflowCard(input)
  }
];

// infinite-canvas/plugins/canvas/free-card/src/index.jsx
var runtime2 = () => globalThis.InfiniteCanvasRuntime;
var React3 = runtime2()?.React;
async function saveFreeCard(node, host) {
  const info = node.metadata?.freeCard;
  if (!info?.id) return;
  const stored = services.useCustomWorkflowStore.getState().workflows.find((workflow) => workflow.freeId === info.id);
  const card = {
    prompt: node.metadata?.prompt || "",
    customTexts: node.metadata?.customTexts || {},
    customTextActive: node.metadata?.customTextActive || "",
    size: node.metadata?.size || "",
    aspectRatio: node.metadata?.aspectRatio || "",
    count: node.metadata?.count ?? 1,
    seed: node.metadata?.seed || "",
    seedFixed: node.metadata?.seedFixed || "false"
  };
  try {
    const next = await services.freeWorkflow.createFreeWorkflowSnapshot(services.useConfigStore.getState().config, info.id, {
      name: info.name,
      config: stored ? { ...stored, flowId: stored.flowId || "", sourceRel: stored.sourceRel } : { flowId: "", textInputs: [], flows: [] },
      card,
      flowId: stored?.flowId || "",
      mode: stored?.mode
    });
    if (stored) services.useCustomWorkflowStore.getState().addSnapshotWorkflow(next, stored);
    window.dispatchEvent(new Event("infinite-canvas:free-workflows-changed"));
    host.notify("success", "\u5DF2\u4FDD\u5B58\u81EA\u7531\u5361\u5DE5\u4F5C\u6D41");
  } catch (error) {
    host.notify("error", error instanceof Error ? error.message : "\u4FDD\u5B58\u81EA\u7531\u5361\u5DE5\u4F5C\u6D41\u5931\u8D25");
  }
}
var FREE_CARD_SIZE = { width: 340, height: 240 };
function fitNodeSize(width, height, maxWidth, maxHeight) {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const scale = Math.min(1, maxWidth / w, maxHeight / h);
  return { width: w * scale, height: h * scale };
}
function pickFreeCardImage(ctx) {
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.accept = "image/*,video/*,audio/mpeg,audio/wav,audio/x-wav,.mp3,.wav";
  input.style.display = "none";
  document.body.appendChild(input);
  const cleanup = () => input.remove();
  input.addEventListener("cancel", cleanup, { once: true });
  input.addEventListener(
    "change",
    () => {
      const files = Array.from(input.files || []);
      void (async () => {
        try {
          const imageFile = files.find((file) => file.type.startsWith("image/"));
          if (!imageFile) {
            antd.message.warning("\u81EA\u7531\u5361\u7247\u53EA\u652F\u6301\u4E0A\u4F20\u56FE\u7247");
            return;
          }
          const image = await ctx.uploadImage(imageFile);
          const size = fitNodeSize(image.width, image.height, ctx.node.width || 320, ctx.node.height || 320);
          const imageId = crypto.randomUUID();
          const position = {
            x: ctx.node.position.x + ctx.node.width / 2 - size.width / 2,
            y: ctx.node.position.y + ctx.node.height / 2 - size.height / 2
          };
          const metadata = {
            content: image.url,
            storageKey: image.storageKey,
            status: "success",
            naturalWidth: image.width,
            naturalHeight: image.height,
            bytes: image.bytes,
            mimeType: image.mimeType,
            errorDetails: void 0,
            images: [{ id: imageId, status: "success", content: image.url, storageKey: image.storageKey, naturalWidth: image.width, naturalHeight: image.height, bytes: image.bytes, mimeType: image.mimeType }],
            primaryImageId: imageId,
            freeResize: false
          };
          ctx.applyOps([
            { type: "update_node", id: ctx.node.id, patch: { position, width: size.width, height: size.height, metadata } },
            { type: "select_nodes", ids: [ctx.node.id] }
          ]);
        } catch (error) {
          antd.message.error(error instanceof Error ? error.message : "\u4E0A\u4F20\u56FE\u7247\u5931\u8D25");
        } finally {
          cleanup();
        }
      })();
    },
    { once: true }
  );
  input.click();
}
function uploadFreeCardTool(ctx) {
  return {
    id: "uploadFreeCard",
    title: ctx.node.metadata?.content ? "\u66FF\u6362\u81EA\u7531\u5361\u56FE\u7247" : "\u4E0A\u4F20\u56FE\u7247\u5230\u81EA\u7531\u5361",
    label: ctx.t("canvas.nodeToolbar.uploadImage"),
    icon: runtime2().React.createElement(lucide.Upload, { className: "size-4" }),
    onClick: () => pickFreeCardImage(ctx)
  };
}
function FreeCardBadge({ ctx }) {
  const info = ctx.node.metadata?.freeCard;
  const kind = info ? info.outputType === "video" ? "\u89C6\u9891\u5DE5\u4F5C\u6D41" : info.outputType === "image" ? "\u56FE\u7247\u5DE5\u4F5C\u6D41" : "\u5176\u4ED6\u5DE5\u4F5C\u6D41" : "\u9009\u62E9\u5DE5\u4F5C\u6D41";
  return /* @__PURE__ */ React3.createElement("div", { className: "pointer-events-none absolute left-3 top-3 z-10 flex max-w-[70%] flex-col items-start gap-1 text-left" }, /* @__PURE__ */ React3.createElement("span", { className: "rounded-full bg-black/45 px-2 py-0.5 text-[10px] font-medium text-white", style: { textShadow: "0 1px 6px rgba(0,8,18,.75)" } }, kind), /* @__PURE__ */ React3.createElement("span", { className: "max-w-full truncate rounded-full bg-black/35 px-2 py-0.5 text-xs font-semibold text-white", style: { textShadow: "0 1px 6px rgba(0,8,18,.75)" } }, info?.name || "\u81EA\u7531\u5361\u7247"));
}
function FreeCardContent({ ctx }) {
  const { ImagePlus: ImageIcon } = runtime2().lucide;
  const info = ctx.node.metadata?.freeCard;
  const kind = info ? info.outputType === "video" ? "\u89C6\u9891\u5DE5\u4F5C\u6D41" : info.outputType === "image" ? "\u56FE\u7247\u5DE5\u4F5C\u6D41" : "\u5176\u4ED6\u5DE5\u4F5C\u6D41" : "\u9009\u62E9\u5DE5\u4F5C\u6D41";
  return /* @__PURE__ */ React3.createElement("div", { className: "flex h-full w-full flex-col items-center justify-center gap-3", style: { color: ctx.theme.node.placeholder } }, /* @__PURE__ */ React3.createElement("div", { className: "flex size-14 items-center justify-center rounded-2xl", style: { background: ctx.theme.toolbar.activeBg } }, /* @__PURE__ */ React3.createElement(ImageIcon, { className: "size-6 opacity-30" })), /* @__PURE__ */ React3.createElement("span", { className: "max-w-[80%] truncate text-[10px] tracking-[0.18em] opacity-50" }, info?.name || "\u81EA\u7531\u5361\u7247"), /* @__PURE__ */ React3.createElement("span", { className: "text-[10px] opacity-40" }, kind));
}
function FreeCardPanel({ ctx }) {
  const host = ctx.host;
  return runtime2().React.createElement(CanvasFreeCardShellPanel, {
    node: ctx.node,
    nodes: ctx.getNodes(),
    connectedNodes: ctx.getUpstream(),
    isRunning: host.isGenerating(ctx.node.id),
    mentionReferences: [],
    host: ctx.host,
    onChange: (patch) => host.updateConfigNode(ctx.node.id, patch),
    onConfigChange: (nodeId, patch) => host.updateConfigNode(nodeId, patch),
    onPromptChange: (nodeId, prompt) => host.updatePrompt(nodeId, prompt),
    onStop: (nodeId) => host.stopGeneration(nodeId),
    onDisconnectReference: (fromNodeId, toNodeId) => host.disconnectReference(fromNodeId, toNodeId),
    onStartReferenceSelection: (nodeId) => host.startReferenceSelection(nodeId)
  });
}
var id = "free-card";
var name = "\u81EA\u7531\u5361\u7247";
var version = "1.1.1";
var description = "\u81EA\u7531\u5361\u7247\u8282\u70B9\u3001\u5DE5\u4F5C\u6D41\u7ED1\u5B9A\u3001\u53C2\u8003\u56FE\u4E0E\u751F\u6210\uFF1B\u5DE5\u4F5C\u6D41\u5E93\u5728\u753B\u5E03\u4FA7\u680F\u3002";
var defaultEnabled = false;
var inject = ["canvas"];
function apply(ctx) {
  const { Sparkles: Sparkles2 } = runtime2().lucide;
  ctx.effect(
    () => ctx.canvas.nodes.register({
      type: "free-card",
      // 超集能力：声明本节点承载官方图片（空白自落后直接获得官方图片卡的预览/工具/多选行为）。
      mediaKind: "image",
      title: "\u81EA\u7531\u5361\u7247",
      icon: runtime2().React.createElement(Sparkles2, { className: "size-4" }),
      defaultSize: FREE_CARD_SIZE,
      defaultMetadata: { status: "idle", prompt: "", generationMode: "image" },
      minimapColor: "#eab308",
      hasSourceHandle: false,
      autoOpenPanel: true,
      createShortcut: {
        before: "tool-audio",
        tooltipKey: "canvas.freeCard.title",
        icon: runtime2().React.createElement(Sparkles2, { className: "size-4.5" })
      },
      nodeFilter: { labelKey: "canvas.sidePanel.filter.free-card", order: 25 },
      toolbar: (ctx2) => [uploadFreeCardTool(ctx2)],
      Content: FreeCardContent,
      Panel: FreeCardPanel
    })
  );
  ctx.effect(
    () => ctx.canvas.overlays.register({
      id: "free-card:badge",
      when: (node) => node.type === "free-card" && Boolean(node.metadata?.content),
      Component: FreeCardBadge
    })
  );
  ctx.effect(
    () => ctx.canvas.actions.register({
      id: "free-card:save",
      title: "\u4FDD\u5B58\u81EA\u7531\u5361",
      label: "\u4FDD\u5B58\u81EA\u7531\u5361",
      icon: React3.createElement(lucide.Archive, { className: "size-4" }),
      when: (node) => node.type === "free-card" && Boolean(node.metadata?.freeCard?.id) && !node.metadata?.freeCard?.archived,
      run: ({ node, host }) => saveFreeCard(node, host)
    })
  );
  ctx.effect(() => {
    const disposers = freeCardSiteTools.map((tool) => ctx.canvas.siteTools.register(tool));
    return () => disposers.reverse().forEach((dispose) => dispose());
  });
  ctx.effect(
    () => ctx.canvas.sidebar.register({
      id: "library",
      title: "\u81EA\u7531\u5361\u7247",
      order: 30,
      Component: FreeCardsLibrary
    })
  );
  ctx.effect(
    () => ctx.canvas.agentCapabilities.register({
      id: "free-card:free-cards",
      name: "\u81EA\u7531\u5361\u7247",
      order: 80,
      entry: "\u5DE6\u4FA7\u300C\u81EA\u7531\u5361\u7247\u300D\uFF1B\u753B\u5E03\u9876\u90E8\u53EF\u63D2\u5165",
      how: "\u81EA\u7531\u5361\u7247\u53EF\u5BFC\u5165 ComfyUI \u5DE5\u4F5C\u6D41",
      uiOnly: false
    })
  );
}
export {
  apply,
  defaultEnabled,
  description,
  id,
  inject,
  name,
  version
};

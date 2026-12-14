// infinite-canvas/plugins/canvas/sdk/src/runtime.ts
function getRuntime() {
  const runtime2 = globalThis.InfiniteCanvasRuntime;
  if (!runtime2) {
    throw new Error("[plugin-sdk] Infinite Canvas \u8FD0\u884C\u65F6\u672A\u5C31\u7EEA:\u8BF7\u5728\u753B\u5E03\u5BBF\u4E3B\u4E2D\u52A0\u8F7D\u672C\u63D2\u4EF6");
  }
  return runtime2;
}
function getReact() {
  return getRuntime().React;
}
function getAntd() {
  return getRuntime().antd;
}
var useState = ((...args) => getReact().useState(...args));
var useEffect = ((...args) => getReact().useEffect(...args));
var useCallback = ((...args) => getReact().useCallback(...args));
var useRef = ((...args) => getReact().useRef(...args));
function useTranslation() {
  return getRuntime().useTranslation();
}
var lucide = getRuntime().lucide;

// infinite-canvas/plugins/canvas/sdk/src/jsx-runtime.ts
var Fragment = /* @__PURE__ */ Symbol.for("infinite-canvas.jsx.fragment");
function createElement(type, props, key) {
  const react = getReact();
  const resolvedType = type === Fragment ? react.Fragment : type;
  const config = key === void 0 ? props : { ...props ?? {}, key };
  return react.createElement(resolvedType, config);
}
function jsx(type, props, key) {
  return createElement(type, props, key);
}
var jsxs = jsx;

// infinite-canvas/plugins/canvas/selection-toolkit/src/compare-dialog.tsx
var MIN_SCALE = 1;
var MAX_SCALE = 8;
var WHEEL_SENSITIVITY = 15e-4;
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
function clampOffset(x, y, scale, width, height) {
  const minX = Math.min(0, width - width * scale);
  const minY = Math.min(0, height - height * scale);
  return { x: clamp(x, minX, 0), y: clamp(y, minY, 0) };
}
function primaryImageContentOf(node) {
  const images = node.metadata?.images || [];
  const primary = images.find((image) => image.id === node.metadata?.primaryImageId) || images[0];
  return primary?.content || node.metadata?.content || "";
}
function SelectionImageCompareModal({ host, payload, open, close }) {
  const { t } = useTranslation();
  const { Modal } = getAntd();
  const ChevronsLeftRight = getRuntime().lucide.ChevronsLeftRight;
  const [position, setPosition] = useState(50);
  const [zoom, setZoom] = useState({ scale: MIN_SCALE, x: 0, y: 0 });
  const [stageWidth, setStageWidth] = useState(0);
  const [stageNode, setStageNode] = useState(null);
  const stageRef = useRef(null);
  const latestRef = useRef(zoom);
  const setStageRef = useCallback((node) => {
    stageRef.current = node;
    setStageNode(node);
  }, []);
  const nodeIds = payload?.nodeIds || [];
  const items = nodeIds.map((id2) => host.getNode(id2)).filter((node) => Boolean(node)).map((node) => ({ id: node.id, title: node.title, src: primaryImageContentOf(node) }));
  const [left, right] = items;
  const visible = open && Boolean(left?.src) && Boolean(right?.src);
  useEffect(() => {
    latestRef.current = zoom;
  }, [zoom]);
  useEffect(() => {
    if (!open) return;
    setPosition(50);
    setZoom({ scale: MIN_SCALE, x: 0, y: 0 });
  }, [open, nodeIds.join("|")]);
  useEffect(() => {
    if (!stageNode) return;
    setStageWidth(stageNode.clientWidth);
    const observer = new ResizeObserver(() => setStageWidth(stageNode.clientWidth));
    observer.observe(stageNode);
    return () => observer.disconnect();
  }, [stageNode]);
  useEffect(() => {
    if (!stageNode) return;
    const onWheel = (event) => {
      event.preventDefault();
      event.stopPropagation();
      const current = latestRef.current;
      const rect = stageNode.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nextScale = clamp(current.scale * Math.exp(-event.deltaY * WHEEL_SENSITIVITY), MIN_SCALE, MAX_SCALE);
      if (nextScale === current.scale) return;
      const cursorX = event.clientX - rect.left;
      const cursorY = event.clientY - rect.top;
      const contentX = (cursorX - current.x) / current.scale;
      const contentY = (cursorY - current.y) / current.scale;
      const next = clampOffset(cursorX - contentX * nextScale, cursorY - contentY * nextScale, nextScale, rect.width, rect.height);
      latestRef.current = { scale: nextScale, ...next };
      setZoom({ scale: nextScale, ...next });
    };
    stageNode.addEventListener("wheel", onWheel, { passive: false });
    return () => stageNode.removeEventListener("wheel", onWheel);
  }, [stageNode]);
  const updateFromClientX = (clientX) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect?.width) return;
    const contentX = (clientX - rect.left - zoom.x) / zoom.scale;
    setPosition(clamp(contentX / rect.width * 100, 0, 100));
  };
  const boundary = stageWidth ? zoom.x + position / 100 * stageWidth * zoom.scale : 0;
  return /* @__PURE__ */ jsx(
    Modal,
    {
      open: visible,
      title: t("canvas.projectPage.compareTitle"),
      centered: true,
      onCancel: close,
      destroyOnHidden: true,
      footer: null,
      width: "92vw",
      style: { maxWidth: 1500, top: 24 },
      styles: { body: { padding: 0, overflow: "hidden" } },
      children: visible ? /* @__PURE__ */ jsxs("div", { "data-testid": "canvas-image-compare", children: [
        /* @__PURE__ */ jsxs(
          "div",
          {
            ref: setStageRef,
            "data-testid": "canvas-image-compare-stage",
            "data-zoom-scale": zoom.scale,
            className: "relative w-full select-none overflow-hidden bg-[#0b0c0e]",
            style: { height: "min(78vh, 900px)", touchAction: "none", cursor: "ew-resize" },
            onPointerDown: (event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              updateFromClientX(event.clientX);
            },
            onPointerMove: (event) => updateFromClientX(event.clientX),
            children: [
              /* @__PURE__ */ jsxs(
                "div",
                {
                  className: "absolute inset-0",
                  style: { transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`, transformOrigin: "0 0", willChange: "transform" },
                  children: [
                    /* @__PURE__ */ jsx("img", { src: right.src, alt: right.title, draggable: false, className: "pointer-events-none absolute inset-0 h-full w-full object-contain" }),
                    /* @__PURE__ */ jsx(
                      "img",
                      {
                        src: left.src,
                        alt: left.title,
                        draggable: false,
                        "data-testid": "canvas-image-compare-left",
                        className: "pointer-events-none absolute inset-0 h-full w-full object-contain",
                        style: { clipPath: `inset(0 ${100 - position}% 0 0)` }
                      }
                    )
                  ]
                }
              ),
              /* @__PURE__ */ jsx("span", { className: "pointer-events-none absolute left-3 top-3 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white/85 backdrop-blur", children: t("canvas.projectPage.compareImageLeft") }),
              /* @__PURE__ */ jsx("span", { className: "pointer-events-none absolute right-3 top-3 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white/85 backdrop-blur", children: t("canvas.projectPage.compareImageRight") }),
              /* @__PURE__ */ jsx("div", { className: "pointer-events-none absolute inset-y-0 w-px bg-white/90 shadow-[0_0_12px_rgba(0,0,0,.55)]", style: { left: boundary }, children: /* @__PURE__ */ jsx("span", { className: "absolute left-1/2 top-1/2 flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/60 bg-black/45 text-white backdrop-blur", children: /* @__PURE__ */ jsx(ChevronsLeftRight, { className: "size-4" }) }) })
            ]
          }
        ),
        /* @__PURE__ */ jsxs("div", { className: "flex items-center gap-3 border-t border-white/10 bg-[#111215] px-4 py-2.5 text-xs text-white/65", children: [
          /* @__PURE__ */ jsx("span", { className: "shrink-0", children: t("canvas.projectPage.compareHint") }),
          /* @__PURE__ */ jsx(
            "input",
            {
              type: "range",
              min: 0,
              max: 100,
              step: 0.1,
              value: position,
              "aria-label": t("canvas.projectPage.compareTitle"),
              onChange: (event) => setPosition(Number(event.target.value)),
              className: "h-1 min-w-0 flex-1 cursor-pointer accent-white"
            }
          ),
          /* @__PURE__ */ jsxs("span", { className: "w-10 shrink-0 text-right tabular-nums", children: [
            Math.round(position),
            "%"
          ] })
        ] })
      ] }) : null
    }
  );
}

// infinite-canvas/plugins/canvas/selection-toolkit/src/index.js
var runtime = () => globalThis.InfiniteCanvasRuntime;
var h = (...args) => runtime().React.createElement(...args);
function icon(name2) {
  const Icon = runtime().lucide?.[name2];
  return Icon ? h(Icon, { className: "size-4" }) : "\u2022";
}
var mediaWithContent = (node, host) => Boolean(node.metadata?.content) && Boolean(host.getNodeMediaKind(node));
var videoWithContent = (node, host) => host.getNodeMediaKind(node) === "video" && Boolean(node.metadata?.content);
function extensionFor(node) {
  const content = String(node.metadata?.content || "");
  const mime = String(node.metadata?.mimeType || "");
  if (node.type === "video") return mime.includes("webm") || content.startsWith("data:video/webm") ? "webm" : "mp4";
  if (mime.includes("jpeg") || content.startsWith("data:image/jpeg")) return "jpg";
  if (mime.includes("webp") || content.startsWith("data:image/webp")) return "webp";
  if (mime.includes("gif") || content.startsWith("data:image/gif")) return "gif";
  return "png";
}
function safeTitle(node, index, extension) {
  const title = (node.title || node.id).replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 80) || node.id;
  const baseName = `${String(index + 1).padStart(2, "0")}-${title}`;
  return title.toLowerCase().endsWith(`.${extension}`) ? baseName : `${baseName}.${extension}`;
}
function triggerDownload(content, name2) {
  const anchor = document.createElement("a");
  anchor.href = content;
  anchor.download = name2;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}
async function saveBlob(content, name2) {
  const response = await fetch(content);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  try {
    triggerDownload(url, name2);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1e3);
  }
}
async function downloadMediaNodes(nodes, t, host) {
  if (!nodes.length) {
    host.notify("info", t("canvas.batchDownloadEmpty"));
    return;
  }
  const items = nodes.map((node, index) => {
    const extension = extensionFor(node);
    return { content: String(node.metadata?.content || ""), name: safeTitle(node, index, extension) };
  });
  const picker = window.showDirectoryPicker;
  if (picker) {
    try {
      const directory = await picker({ mode: "readwrite" });
      let saved2 = 0;
      let failed2 = 0;
      for (const item of items) {
        try {
          const response = await fetch(item.content);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const file = await directory.getFileHandle(item.name, { create: true });
          const writable = await file.createWritable();
          await writable.write(await response.blob());
          await writable.close();
          saved2 += 1;
        } catch {
          try {
            await saveBlob(item.content, item.name);
            saved2 += 1;
          } catch {
            failed2 += 1;
          }
        }
      }
      if (failed2) host.notify("warning", t("canvas.batchDownloadPartial", { count: saved2, failed: failed2 }));
      else host.notify("success", t("canvas.batchDownloaded", { count: saved2 }));
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
    }
  }
  let saved = 0;
  let failed = 0;
  for (const item of items) {
    try {
      await saveBlob(item.content, item.name);
      saved += 1;
    } catch {
      failed += 1;
    }
    await new Promise((resolve) => window.setTimeout(resolve, 160));
  }
  if (failed) host.notify("warning", t("canvas.batchDownloadPartial", { count: saved, failed }));
  else host.notify("success", t("canvas.batchDownloaded", { count: saved }));
}
function syncPlay(nodes) {
  const ids = new Set(nodes.map((node) => node.id));
  const videos = Array.from(document.querySelectorAll("video[data-canvas-video]")).filter((video) => ids.has(video.dataset.canvasVideo || ""));
  if (!videos.length) return;
  for (const video of videos) {
    video.muted = true;
    try {
      video.currentTime = 0;
    } catch {
    }
  }
  requestAnimationFrame(() => {
    for (const video of videos) void video.play().catch(() => void 0);
  });
}
var id = "selection-toolkit";
var name = "\u591A\u9009\u5DE5\u5177\u5305";
var version = "1.2.0";
var description = "\u591A\u9009\u5DE5\u5177\u6761\u7684\u6279\u91CF\u4E0B\u8F7D\u3001\u540C\u6B65\u64AD\u653E\u4E0E\u56FE\u7247\u5BF9\u6BD4\uFF08\u539F\u4F4D\u7F6E\u3001\u539F\u987A\u5E8F\uFF1B\u5BF9\u6BD4\u652F\u6301\u6EDA\u8F6E\u653E\u5927\uFF09\u3002";
var inject = ["canvas"];
function apply(ctx) {
  const t = (key, options) => ctx.canvas.i18n.t(key, options);
  ctx.effect(
    () => ctx.canvas.tools.register({
      id: "canvas.syncPlay",
      runBatch: ({ nodes }) => syncPlay(nodes.filter(videoWithContent))
    })
  );
  ctx.effect(
    () => ctx.canvas.tools.register({
      id: "canvas.batchDownload",
      runBatch: ({ nodes, host }) => downloadMediaNodes(nodes.filter(mediaWithContent), t, host)
    })
  );
  ctx.effect(
    () => ctx.canvas.tools.register({
      id: "selection-toolkit.compare",
      run: ({ node, options, host }) => {
        const other = options?.compareNodeId ? host.getNode(options.compareNodeId) : null;
        if (!other || other.id === node.id || other.type !== "image") throw new Error("\u8BF7\u9009\u62E9\u53E6\u4E00\u5F20\u56FE\u7247");
        const ordered = [node, other].sort((left, right) => left.position.y - right.position.y || left.position.x - right.position.x);
        host.openDialog("selection-toolkit.compare", { nodeIds: [ordered[0].id, ordered[1].id] });
      }
    })
  );
  ctx.effect(
    () => ctx.canvas.dialogs.register({
      id: "selection-toolkit.compare",
      Component: SelectionImageCompareModal,
      keepOnClose: true
    })
  );
  ctx.effect(
    () => ctx.canvas.selectionActions.register({
      id: "selection-toolkit.batch-download",
      title: t("canvas.nodeToolbar.batchDownloadTitle"),
      label: t("canvas.nodeToolbar.batchDownload"),
      icon: icon("Download"),
      order: 10,
      when: (nodes, host) => nodes.filter((node) => mediaWithContent(node, host)).length >= 2,
      run: ({ nodes, host }) => host.tools.runBatch("canvas.batchDownload", nodes.filter((node) => mediaWithContent(node, host)).map((node) => node.id))
    })
  );
  ctx.effect(
    () => ctx.canvas.selectionActions.register({
      id: "selection-toolkit.sync-play",
      title: t("canvas.nodeToolbar.syncPlayTitle"),
      label: t("canvas.nodeToolbar.syncPlay"),
      icon: icon("Play"),
      order: 20,
      when: (nodes, host) => nodes.filter((node) => videoWithContent(node, host)).length >= 2,
      run: ({ nodes, host }) => host.tools.runBatch("canvas.syncPlay", nodes.filter((node) => videoWithContent(node, host)).map((node) => node.id))
    })
  );
  ctx.effect(
    () => ctx.canvas.selectionActions.register({
      id: "selection-toolkit.compare",
      title: t("canvas.nodeToolbar.compareTitle"),
      label: t("canvas.nodeToolbar.compare"),
      icon: icon("Columns2"),
      order: 30,
      when: (nodes, host) => nodes.length === 2 && nodes.every((node) => host.getNodeMediaKind(node) === "image" && Boolean(node.metadata?.content)),
      run: ({ nodes, host }) => host.tools.run("selection-toolkit.compare", nodes[0].id, { compareNodeId: nodes[1].id })
    })
  );
  const agentCapabilities = [
    { id: "selection-toolkit:video-compare", name: "\u5BF9\u6BD4", order: 65, uiOnly: true },
    { id: "selection-toolkit:video-sync-play", name: "\u540C\u6B65\u64AD\u653E", order: 66, uiOnly: true }
  ];
  for (const capability of agentCapabilities) {
    ctx.effect(() => ctx.canvas.agentCapabilities.register(capability));
  }
}
export {
  apply,
  description,
  id,
  inject,
  name,
  version
};

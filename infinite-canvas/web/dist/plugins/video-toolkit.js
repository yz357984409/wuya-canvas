// ../07842353-plugins-repo/infinite-canvas/plugins/canvas/video-toolkit/src/video-frame.js
function waitForVideo(video, eventName) {
  return new Promise((resolve, reject) => {
    const finish = () => {
      video.removeEventListener(eventName, finish);
      video.removeEventListener("error", fail);
      resolve();
    };
    const fail = () => {
      video.removeEventListener(eventName, finish);
      video.removeEventListener("error", fail);
      reject(new Error("Failed to read video frame"));
    };
    video.addEventListener(eventName, finish);
    video.addEventListener("error", fail);
  });
}
async function captureVideoFrame(source, position, currentTime) {
  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  try {
    const metadataLoaded = waitForVideo(video, "loadedmetadata");
    video.src = source;
    video.load();
    await metadataLoaded;
    const endTime = Math.max(0, video.duration - 1e-3);
    const time = position === "first" ? 0 : position === "last" ? endTime : Math.min(currentTime, endTime);
    if (time) {
      const seeked = waitForVideo(video, "seeked");
      video.currentTime = time;
      await seeked;
    } else if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      await waitForVideo(video, "loadeddata");
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d").drawImage(video, 0, 0);
    return await new Promise((resolve, reject) => canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Failed to capture video frame")), "image/png"));
  } finally {
    video.removeAttribute("src");
    video.load();
  }
}
function fitWithin(width, height, maxWidth, maxHeight) {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const scale = Math.min(1, maxWidth / w, maxHeight / h);
  return { width: w * scale, height: h * scale };
}

// ../07842353-plugins-repo/infinite-canvas/plugins/canvas/video-toolkit/src/video-tasks.js
function unwrap(payload) {
  return payload?.data ?? payload;
}
function absolute(gatewayUrl, url) {
  if (!url) return "";
  try {
    return new URL(url, gatewayUrl.replace(/\/+$/, "") + "/").href;
  } catch {
    return url;
  }
}
async function wait(ms, signal) {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    }, { once: true });
  });
}
async function sourceBlob(content, signal) {
  const response = await fetch(content, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.blob();
}
async function createTask(gatewayUrl, path, form, signal) {
  const response = await fetch(`${gatewayUrl.replace(/\/+$/, "")}${path}`, {
    method: "POST",
    headers: { Authorization: "Bearer local" },
    body: form,
    signal
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(text || `HTTP ${response.status}`);
  }
  const task = unwrap(await response.json());
  if (!task?.id) throw new Error("\u89C6\u9891\u4EFB\u52A1\u6CA1\u6709\u8FD4\u56DE\u4EFB\u52A1 ID");
  return { id: String(task.id), model: task.model, fallbackNotice: task.fallbackNotice };
}
async function createInterpolateTask(gatewayUrl, content, multiplier, signal) {
  const blob = await sourceBlob(content, signal);
  const form = new FormData();
  form.append("video", blob, "source.mp4");
  form.append("multiplier", `${multiplier}x`);
  return createTask(gatewayUrl, "/v1/videos/interpolate", form, signal);
}
async function createUpscaleTask(gatewayUrl, content, params, signal) {
  const blob = await sourceBlob(content, signal);
  const form = new FormData();
  form.append("video", blob, "source.mp4");
  form.append("model", params.model);
  form.append("params", JSON.stringify({
    scale: params.scale,
    resolution: params.resolution,
    fps: params.fps ?? 24,
    seed: params.seed,
    batch_size: params.batchSize ?? 5,
    color_correction: params.colorCorrection || "wavelet"
  }));
  return createTask(gatewayUrl, "/v1/videos/upscale", form, signal);
}
function resultUrl(video) {
  return [video?.video_url, video?.result_url, video?.url, video?.content?.video_url, video?.content?.url].find((url) => typeof url === "string" && url);
}
async function waitForVideoTask(gatewayUrl, taskId, signal) {
  try {
    for (; ; ) {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      const response = await fetch(`${gatewayUrl.replace(/\/+$/, "")}/v1/videos/${encodeURIComponent(taskId)}?_=${Date.now()}`, {
        headers: { Authorization: "Bearer local" },
        signal
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const video = unwrap(await response.json());
      const url = resultUrl(video);
      if (url) return { url: absolute(gatewayUrl, url) };
      if (video?.status === "completed") {
        const content = await fetch(`${gatewayUrl.replace(/\/+$/, "")}/v1/videos/${encodeURIComponent(taskId)}/content`, {
          headers: { Authorization: "Bearer local" },
          signal
        });
        if (!content.ok) throw new Error(`HTTP ${content.status}`);
        return { blob: await content.blob() };
      }
      if (video?.status === "failed" || video?.status === "cancelled") {
        throw new Error(video?.error?.message || "\u89C6\u9891\u4EFB\u52A1\u5931\u8D25");
      }
      await wait(2500, signal);
    }
  } catch (error) {
    if (signal?.aborted && signal.reason === "user-stop") {
      await fetch(`${gatewayUrl.replace(/\/+$/, "")}/v1/videos/${encodeURIComponent(taskId)}/cancel`, {
        method: "POST",
        headers: { Authorization: "Bearer local", "Content-Type": "application/json" },
        body: "{}"
      }).catch(() => void 0);
    }
    throw error;
  }
}

// ../07842353-plugins-repo/infinite-canvas/plugins/canvas/sdk/src/runtime.ts
function getRuntime() {
  const runtime3 = globalThis.InfiniteCanvasRuntime;
  if (!runtime3) {
    throw new Error("[plugin-sdk] Infinite Canvas \u8FD0\u884C\u65F6\u672A\u5C31\u7EEA:\u8BF7\u5728\u753B\u5E03\u5BBF\u4E3B\u4E2D\u52A0\u8F7D\u672C\u63D2\u4EF6");
  }
  return runtime3;
}
function getReact() {
  return getRuntime().React;
}
function getAntd() {
  return getRuntime().antd;
}
var useState = ((...args) => getReact().useState(...args));
var useEffect = ((...args) => getReact().useEffect(...args));
var useMemo = ((...args) => getReact().useMemo(...args));
var useRef = ((...args) => getReact().useRef(...args));
function useTranslation() {
  return getRuntime().useTranslation();
}
var lucide = getRuntime().lucide;

// ../07842353-plugins-repo/infinite-canvas/plugins/canvas/sdk/src/jsx-runtime.ts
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

// ../07842353-plugins-repo/infinite-canvas/plugins/canvas/video-toolkit/src/video-edit-popup.tsx
function captureFrame(video, mask) {
  const width = video.videoWidth || 640;
  const height = video.videoHeight || 360;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return "";
  context.drawImage(video, 0, 0, width, height);
  if (mask) {
    context.globalAlpha = 0.45;
    context.drawImage(mask, 0, 0, width, height);
    context.globalAlpha = 1;
  }
  return canvas.toDataURL("image/png");
}
function maskHasContent(canvas) {
  const context = canvas?.getContext("2d");
  if (!canvas || !context || !canvas.width || !canvas.height) return false;
  const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 0) return true;
  return false;
}
function captureImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth || 640;
      canvas.height = img.naturalHeight || 360;
      const context = canvas.getContext("2d");
      if (!context) return reject(new Error("no context"));
      context.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => reject(new Error("\u8BFB\u53D6\u56FA\u5B9A\u56FE\u5931\u8D25"));
    img.src = url;
  });
}
function previewUrl(gatewayUrl) {
  return `${gatewayUrl.replace(/\/+$/, "")}/v1/video-edit/preview`;
}
function CanvasVideoEditPopup({ host, payload, open, close }) {
  const { Button, Modal, Slider, Switch } = getAntd();
  const { Eraser, LoaderCircle, Paintbrush, Plus, RotateCcw, Sparkles, Trash2, X } = getRuntime().lucide;
  const nodeId = payload?.nodeId || "";
  const node = host.getNode(nodeId);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const eraserRef = useRef(false);
  const brushRef = useRef(28);
  const [tab, setTab] = useState("swap");
  const [swapSub, setSwapSub] = useState("reference");
  const [frameT, setFrameT] = useState(0);
  const [duration, setDuration] = useState(0);
  const [strength, setStrength] = useState(90);
  const [longVideo, setLongVideo] = useState(true);
  const [segmentSeconds, setSegmentSeconds] = useState(12);
  const [prompt, setPrompt] = useState("");
  const [refImage, setRefImage] = useState("");
  const [brush, setBrush] = useState(28);
  const [eraser, setEraser] = useState(false);
  const [previewsByMode, setPreviewsByMode] = useState({});
  const [previewError, setPreviewError] = useState("");
  const [hovered, setHovered] = useState(null);
  const [pinned, setPinned] = useState(null);
  const [busy, setBusy] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const [optimizeError, setOptimizeError] = useState("");
  const [originalPrompt, setOriginalPrompt] = useState("");
  const optimizeControllerRef = useRef(null);
  const content = node?.metadata?.content || "";
  const hasMask = tab === "edit" || swapSub === "mask";
  const modeKey = tab === "swap" ? swapSub === "mask" ? "swap-mask" : "swap" : "edit";
  const previews = previewsByMode[modeKey] || [];
  const hoveredItem = useMemo(() => previews.find((item) => item.id === hovered) || null, [hovered, previews]);
  const pinnedItem = useMemo(() => previews.find((item) => item.id === pinned) || null, [pinned, previews]);
  const displayUrl = pinnedItem?.url || hoveredItem?.url || "";
  const viggleModel = host.ai.workflowModel("video-h3-viggle-swap");
  const generateDisabledReason = !pinnedItem ? "\u5148\u5728\u53F3\u4FA7\u70B9\u9009\u4E00\u5F20\u9884\u89C8\u56FE" : !content ? "\u6E90\u89C6\u9891\u4E0D\u53EF\u7528" : !viggleModel ? "\u5F53\u524D\u6CA1\u6709\u53EF\u7528\u7684\u4EBA\u7269\u66FF\u6362\u6A21\u578B" : "";
  useEffect(() => {
    if (!open) {
      optimizeControllerRef.current?.abort();
      return;
    }
    setTab("swap");
    setSwapSub("reference");
    setFrameT(0);
    setPrompt("");
    setRefImage("");
    setPreviewsByMode({});
    setPreviewError("");
    setHovered(null);
    setPinned(null);
    setStrength(90);
    setOptimizeError("");
    setOriginalPrompt("");
    videoRef.current?.pause();
  }, [open]);
  useEffect(() => {
    setHovered(null);
    setPinned(null);
    setPreviewError("");
  }, [modeKey]);
  const resizeMask = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const hostElement = canvas.parentElement;
    const video = videoRef.current;
    canvas.width = hostElement?.clientWidth || video?.clientWidth || 640;
    canvas.height = hostElement?.clientHeight || video?.clientHeight || 360;
  };
  useEffect(() => {
    requestAnimationFrame(resizeMask);
  }, [pinnedItem, hasMask]);
  useEffect(() => {
    if (!open) return;
    const onResize = () => resizeMask();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [open]);
  const draw = (event) => {
    if (!drawing.current) return;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const rect = canvas.getBoundingClientRect();
    context.globalCompositeOperation = eraserRef.current ? "destination-out" : "source-over";
    context.fillStyle = "rgba(64,150,255,0.55)";
    context.beginPath();
    context.arc(event.clientX - rect.left, event.clientY - rect.top, brushRef.current / 2, 0, Math.PI * 2);
    context.fill();
  };
  const clearMask = () => {
    const canvas = canvasRef.current;
    canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
  };
  const pickReference = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setRefImage(String(reader.result || ""));
    reader.readAsDataURL(file);
  };
  const runPreview = async () => {
    const pinnedUrl = pinnedItem?.url || "";
    const video = videoRef.current;
    if (!pinnedUrl && !video) return;
    if (video && video.paused === false) video.pause();
    const mode = tab === "swap" && swapSub === "reference" ? "swap" : "edit";
    const withMask = tab === "edit" || swapSub === "mask";
    setBusy(true);
    setPreviewError("");
    try {
      const frame = pinnedUrl ? await captureImage(pinnedUrl) : captureFrame(video, null);
      const response = await fetch(previewUrl(host.gatewayUrl), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          frame,
          mask: withMask && maskHasContent(canvasRef.current) ? canvasRef.current?.toDataURL("image/png") : void 0,
          ref: refImage || void 0,
          strength: strength / 100,
          prompt
        })
      });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw new Error(text || "\u751F\u56FE\u9884\u89C8\u5931\u8D25");
      }
      const result = await response.json();
      if (!result.image_url) throw new Error("preview failed");
      const imageUrl = /^https?:/i.test(result.image_url) ? result.image_url : new URL(result.image_url, host.gatewayUrl).href;
      const frameNo = pinnedItem ? pinnedItem.frame : Math.round((video?.currentTime || 0) * 24);
      setPreviewsByMode((map) => ({
        ...map,
        [modeKey]: [...map[modeKey] || [], { id: `${Date.now()}`, url: imageUrl, frame: frameNo, label: `${mode === "swap" ? withMask ? "\u8499\u7248" : "\u66FF\u6362" : "\u8499\u7248"}\xB7\u5E27${frameNo}` }]
      }));
    } catch (error) {
      const messageText = error instanceof Error ? error.message : "";
      setPreviewError(/[一-鿿]/.test(messageText) ? messageText : "\u751F\u56FE\u9884\u89C8\u5931\u8D25");
    } finally {
      setBusy(false);
    }
  };
  const runGenerateVideo = async () => {
    if (!pinnedItem || generateDisabledReason) return;
    const source = host.getNode(nodeId);
    if (!source || source.type !== "video" || !source.metadata?.content) {
      setPreviewError("\u6E90\u89C6\u9891\u5361\u4E0D\u53EF\u7528\uFF0C\u8BF7\u91CD\u65B0\u6253\u5F00\u7F16\u8F91");
      return;
    }
    setGenerating(true);
    setPreviewError("");
    try {
      const videoPrompt = originalPrompt && prompt.trim() !== originalPrompt.trim() ? originalPrompt.trim() : prompt.trim();
      const response = await fetch(pinnedItem.url);
      if (!response.ok) throw new Error("\u8BFB\u53D6\u9884\u89C8\u56FE\u5931\u8D25");
      const blob = await response.blob();
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("\u8BFB\u53D6\u9884\u89C8\u56FE\u5931\u8D25"));
        reader.readAsDataURL(blob);
      });
      const stored = await host.uploadImage(dataUrl);
      const meta = source.metadata || {};
      const imageId = `video-edit-preview-${crypto.randomUUID()}`;
      const videoId = `video-edit-${crypto.randomUUID()}`;
      const rightX = source.position.x + source.width + 96;
      const imageNode = {
        id: imageId,
        type: "image",
        title: "\u7F16\u8F91\u9884\u89C8",
        position: { x: rightX, y: source.position.y },
        width: source.width,
        height: source.height,
        metadata: { status: "idle", bare: true, content: stored.url, storageKey: stored.storageKey, naturalWidth: stored.width, naturalHeight: stored.height, bytes: stored.bytes, mimeType: stored.mimeType }
      };
      const videoNode = {
        id: videoId,
        type: "video",
        title: "\u7F16\u8F91\u89C6\u9891",
        position: { x: rightX + source.width + 96, y: source.position.y },
        width: source.width,
        height: source.height,
        metadata: {
          status: "idle",
          prompt: videoPrompt,
          previewUrl: /^https?:/i.test(pinnedItem.url) ? pinnedItem.url : stored.url,
          previewMime: stored.mimeType || "image/png",
          previewPersist: true,
          model: viggleModel,
          videoMode: "reference",
          params: { viggleMode: tab },
          videoPins: tab === "edit" ? String(Math.max(1, Math.round(pinnedItem.frame))) : "",
          size: meta.size,
          seconds: meta.seconds,
          vquality: meta.vquality,
          generateAudio: meta.generateAudio,
          watermark: meta.watermark,
          videoInterpolation: meta.videoInterpolation,
          videoSegmentSeconds: String(segmentSeconds),
          videoLongVideo: longVideo,
          videoSage: meta.videoSage
        }
      };
      host.addNode(imageNode);
      host.addNode(videoNode);
      host.applyOps([
        { type: "connect_nodes", fromNodeId: imageId, toNodeId: videoId },
        { type: "connect_nodes", fromNodeId: source.id, toNodeId: videoId }
      ]);
      host.openPanel(videoId);
      void host.generateNode(videoId, "video", videoPrompt);
      close();
    } catch (error) {
      setPreviewError(error instanceof Error && /[一-鿿]/.test(error.message) ? error.message : "\u751F\u6210\u89C6\u9891\u5931\u8D25");
    } finally {
      setGenerating(false);
    }
  };
  const runOptimize = async () => {
    const text = prompt.trim();
    if (!text || optimizing) return;
    optimizeControllerRef.current?.abort();
    const controller = new AbortController();
    optimizeControllerRef.current = controller;
    setOptimizing(true);
    setOptimizeError("");
    try {
      const images = [];
      if (refImage) images.push(refImage);
      const video = videoRef.current;
      if (video && video.videoWidth) images.push(captureFrame(video, null));
      else if (pinnedItem) {
        const painted = await captureImage(pinnedItem.url).catch(() => "");
        if (painted) images.push(painted);
      }
      const optimized = await host.ai.optimizeImagePrompt({ prompt: text, images, signal: controller.signal });
      setOriginalPrompt(text);
      setPrompt(optimized);
    } catch (error) {
      if (controller.signal.aborted) return;
      setOptimizeError(error instanceof Error && error.message ? error.message : "\u63D0\u793A\u8BCD\u4F18\u5316\u5931\u8D25");
    } finally {
      if (optimizeControllerRef.current === controller) optimizeControllerRef.current = null;
      setOptimizing(false);
    }
  };
  const videoElement = useMemo(
    () => /* @__PURE__ */ jsx(
      "video",
      {
        ref: videoRef,
        src: content,
        className: "h-full w-full object-contain",
        playsInline: true,
        onLoadedMetadata: (event) => {
          setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0);
          requestAnimationFrame(resizeMask);
        },
        onTimeUpdate: (event) => setFrameT(event.currentTarget.currentTime)
      }
    ),
    [content]
  );
  const frameCount = duration > 0 ? Math.max(1, Math.round(duration * 24)) : 1;
  const currentFrame = Math.round((frameT || 0) * 24);
  return /* @__PURE__ */ jsxs(Modal, { open: open && Boolean(node), onCancel: close, footer: null, width: "96vw", centered: true, destroyOnHidden: true, title: null, styles: { body: { padding: 0 } }, children: [
    /* @__PURE__ */ jsxs("div", { className: "flex gap-3 p-3", style: { background: "#141414", color: "#e5e5e5", borderRadius: 16, height: "86vh" }, children: [
      /* @__PURE__ */ jsxs("div", { className: "relative min-w-0 flex-1 overflow-hidden rounded-xl bg-black", children: [
        displayUrl ? /* @__PURE__ */ jsxs("div", { className: "relative h-full w-full", children: [
          /* @__PURE__ */ jsx("img", { src: displayUrl, alt: "", className: "h-full w-full object-contain" }),
          pinnedItem ? /* @__PURE__ */ jsx("button", { type: "button", className: "absolute right-3 top-3 z-10 grid size-8 place-items-center rounded-full bg-black/60 text-white", onClick: () => setPinned(null), "aria-label": "\u9000\u51FA", children: /* @__PURE__ */ jsx(X, { className: "size-4" }) }) : null
        ] }) : videoElement,
        hasMask && (pinnedItem || !displayUrl) ? /* @__PURE__ */ jsx(
          "canvas",
          {
            ref: canvasRef,
            className: "absolute inset-0 h-full w-full touch-none",
            onPointerDown: (event) => {
              drawing.current = true;
              event.currentTarget.setPointerCapture(event.pointerId);
              draw(event);
            },
            onPointerMove: draw,
            onPointerUp: () => drawing.current = false,
            onPointerLeave: () => drawing.current = false
          }
        ) : null
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "flex w-[320px] shrink-0 flex-col gap-3 overflow-y-auto pr-1", children: [
        /* @__PURE__ */ jsx("div", { className: "grid grid-cols-2 gap-2", children: [["swap", "\u89D2\u8272\u66FF\u6362"], ["edit", "\u89C6\u9891\u7F16\u8F91"]].map(([value, label]) => /* @__PURE__ */ jsx("button", { type: "button", className: "h-9 rounded-lg text-sm", style: { background: tab === value ? "#1677ff" : "#262626", color: tab === value ? "#fff" : "#d4d4d4" }, onClick: () => setTab(value), children: label }, value)) }),
        tab === "swap" ? /* @__PURE__ */ jsx("div", { className: "grid grid-cols-2 gap-2", children: [["reference", "\u53C2\u8003\u66FF\u6362"], ["mask", "\u8499\u7248\u7F16\u8F91"]].map(([value, label]) => /* @__PURE__ */ jsx("button", { type: "button", className: "h-8 rounded-lg text-xs", style: { background: swapSub === value ? "#4096ff" : "#262626", color: swapSub === value ? "#fff" : "#d4d4d4" }, onClick: () => setSwapSub(value), children: label }, value)) }) : null,
        /* @__PURE__ */ jsxs("label", { className: "flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg border text-xs", style: { borderColor: "#3a3a3a", color: "#d4d4d4" }, children: [
          /* @__PURE__ */ jsx(Plus, { className: "size-3.5" }),
          " \u53C2\u8003\u56FE",
          /* @__PURE__ */ jsx("input", { type: "file", accept: "image/*", className: "hidden", onChange: (event) => pickReference(event.target.files?.[0]) })
        ] }),
        refImage ? /* @__PURE__ */ jsx("img", { src: refImage, alt: "", className: "h-28 w-full rounded-lg bg-black object-contain" }) : null,
        hasMask ? /* @__PURE__ */ jsxs("div", { className: "space-y-2 rounded-lg border p-2", style: { borderColor: "#3a3a3a" }, children: [
          /* @__PURE__ */ jsxs("div", { className: "flex gap-2", children: [
            /* @__PURE__ */ jsx("button", { type: "button", className: "grid size-8 place-items-center rounded-md", style: { background: eraser ? "#262626" : "#1677ff" }, onClick: () => {
              eraserRef.current = false;
              setEraser(false);
            }, "aria-label": "\u7B14\u5237", children: /* @__PURE__ */ jsx(Paintbrush, { className: "size-4" }) }),
            /* @__PURE__ */ jsx("button", { type: "button", className: "grid size-8 place-items-center rounded-md", style: { background: eraser ? "#1677ff" : "#262626" }, onClick: () => {
              eraserRef.current = true;
              setEraser(true);
            }, "aria-label": "\u6A61\u76AE", children: /* @__PURE__ */ jsx(Eraser, { className: "size-4" }) }),
            /* @__PURE__ */ jsx("button", { type: "button", className: "grid size-8 place-items-center rounded-md bg-[#262626]", onClick: clearMask, "aria-label": "\u6E05\u9664", children: /* @__PURE__ */ jsx(Trash2, { className: "size-4" }) })
          ] }),
          /* @__PURE__ */ jsx(Slider, { min: 6, max: 80, value: brush, onChange: (value) => {
            brushRef.current = value;
            setBrush(value);
          }, tooltip: { open: false } })
        ] }) : null,
        /* @__PURE__ */ jsxs("div", { className: "space-y-1", children: [
          /* @__PURE__ */ jsx("div", { className: "text-xs", style: { color: "#a3a3a3" }, children: tab === "swap" ? "\u66FF\u6362\u5F3A\u5EA6" : "\u7F16\u8F91\u5F3A\u5EA6" }),
          /* @__PURE__ */ jsx(Slider, { min: 0, max: 100, value: strength, onChange: setStrength, tooltip: { open: false } })
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "flex items-center justify-between text-xs", style: { color: "#a3a3a3" }, children: [
          /* @__PURE__ */ jsx("span", { children: "\u957F\u89C6\u9891\u81EA\u52A8\u5206\u6BB5" }),
          /* @__PURE__ */ jsx(Switch, { size: "small", checked: longVideo, onChange: setLongVideo })
        ] }),
        longVideo ? /* @__PURE__ */ jsxs("div", { className: "space-y-1", children: [
          /* @__PURE__ */ jsxs("div", { className: "flex items-center justify-between text-xs", style: { color: "#a3a3a3" }, children: [
            /* @__PURE__ */ jsx("span", { children: "\u6BCF\u6BB5\u6700\u957F" }),
            /* @__PURE__ */ jsxs("span", { children: [
              segmentSeconds.toFixed(1),
              "s"
            ] })
          ] }),
          /* @__PURE__ */ jsx(Slider, { min: 3.75, max: 14.4, step: 0.25, value: segmentSeconds, onChange: (value) => setSegmentSeconds(value), tooltip: { open: false } })
        ] }) : null,
        /* @__PURE__ */ jsxs("div", { className: "relative", children: [
          /* @__PURE__ */ jsx(
            "textarea",
            {
              value: prompt,
              onChange: (event) => {
                setPrompt(event.target.value);
                if (originalPrompt) setOriginalPrompt("");
              },
              placeholder: tab === "swap" ? "\u4F8B\u5982\uFF1A\u66FF\u6362\u5DE6\u4FA7\u767D\u8863\u4EBA\u7269" : "\u7F16\u8F91\u6307\u4EE4",
              className: "thin-scrollbar min-h-[96px] w-full resize-y rounded-lg border bg-transparent px-3 py-2 pr-28 text-sm leading-5 outline-none",
              style: { borderColor: "#3a3a3a", color: "#e5e5e5" },
              onWheel: (event) => event.stopPropagation()
            }
          ),
          /* @__PURE__ */ jsxs("div", { className: "absolute right-1.5 top-1.5 flex items-center gap-1", children: [
            originalPrompt && prompt !== originalPrompt ? /* @__PURE__ */ jsxs("button", { type: "button", className: "flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px]", style: { background: "#262626", color: "#a3a3a3" }, onClick: () => setPrompt(originalPrompt), title: "\u6062\u590D\u539F\u6587", children: [
              /* @__PURE__ */ jsx(RotateCcw, { className: "size-3" }),
              "\u6062\u590D"
            ] }) : null,
            /* @__PURE__ */ jsxs(
              "button",
              {
                type: "button",
                className: "flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px]",
                style: { background: "#262626", color: "#d4d4d4" },
                disabled: !prompt.trim() || optimizing || busy || generating,
                title: !prompt.trim() ? "\u5148\u586B\u5199\u63D0\u793A\u8BCD" : void 0,
                onClick: () => void runOptimize(),
                children: [
                  optimizing ? /* @__PURE__ */ jsx(LoaderCircle, { className: "size-3 animate-spin" }) : /* @__PURE__ */ jsx(Sparkles, { className: "size-3" }),
                  "\u4F18\u5316"
                ]
              }
            )
          ] })
        ] }),
        optimizeError ? /* @__PURE__ */ jsx("div", { className: "rounded-lg border border-red-500/40 px-2 py-1 text-xs text-red-400", children: optimizeError }) : null,
        /* @__PURE__ */ jsx(Button, { type: "primary", loading: busy, onClick: () => void runPreview(), children: "\u751F\u56FE\u9884\u89C8" }),
        /* @__PURE__ */ jsx(Button, { type: "primary", loading: generating, disabled: Boolean(generateDisabledReason), title: generateDisabledReason || void 0, onClick: () => void runGenerateVideo(), children: "\u751F\u6210\u89C6\u9891" }),
        previewError ? /* @__PURE__ */ jsx("div", { className: "rounded-lg border border-red-500/40 px-2 py-1 text-xs text-red-400", children: previewError }) : null,
        /* @__PURE__ */ jsx("div", { className: "grid grid-cols-2 gap-2", children: previews.map((item) => /* @__PURE__ */ jsxs(
          "button",
          {
            type: "button",
            className: "relative overflow-hidden rounded-lg border text-left",
            style: { borderColor: pinned === item.id ? "#4096ff" : "#3a3a3a" },
            onMouseEnter: () => setHovered(item.id),
            onMouseLeave: () => setHovered(null),
            onClick: () => setPinned(item.id),
            children: [
              /* @__PURE__ */ jsx("img", { src: item.url, alt: "", className: "h-20 w-full object-cover" }),
              /* @__PURE__ */ jsx("span", { className: "absolute bottom-0 left-0 right-0 bg-black/60 px-1 py-0.5 text-[10px] text-white", children: item.label })
            ]
          },
          item.id
        )) })
      ] })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "px-3 pb-3", style: { background: "#141414" }, children: [
      /* @__PURE__ */ jsx(
        "input",
        {
          type: "range",
          min: 0,
          max: duration || 0,
          step: 1 / 24,
          value: frameT,
          onChange: (event) => {
            const next = Number(event.target.value);
            setFrameT(next);
            if (videoRef.current) videoRef.current.currentTime = next;
          },
          className: "w-full accent-[#4096ff]"
        }
      ),
      /* @__PURE__ */ jsxs("div", { className: "text-center text-[10px]", style: { color: "#737373" }, children: [
        currentFrame,
        " / ",
        frameCount
      ] })
    ] })
  ] });
}

// ../07842353-plugins-repo/infinite-canvas/plugins/canvas/video-toolkit/src/video-upscale-dialog.tsx
function CanvasNodeVideoUpscaleDialog({ host, payload, open, close }) {
  const { Button, Modal } = getAntd();
  const Maximize2 = getRuntime().lucide.Maximize2;
  const nodeId = payload?.nodeId || "";
  const node = host.getNode(nodeId);
  const theme = host.theme;
  const [engine, setEngine] = useState("seedvr2");
  const [scale, setScale] = useState(2);
  const [sourceSize, setSourceSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!open || !node) return;
    setEngine("seedvr2");
    setScale(2);
    setSourceSize({
      width: node.metadata?.naturalWidth || node.width || 0,
      height: node.metadata?.naturalHeight || node.height || 0
    });
  }, [node, open]);
  if (!node) return null;
  const sourceWidth = sourceSize.width;
  const sourceHeight = sourceSize.height;
  const hasVideo = Boolean(node.metadata?.content);
  const shortest = Math.min(sourceWidth, sourceHeight);
  const effectiveScale = engine === "relayvsr" ? 2 : scale;
  const resolution = shortest ? Math.min(4096, Math.max(256, Math.round(shortest * effectiveScale))) : 1104;
  const outputWidth = sourceWidth ? Math.round(sourceWidth * effectiveScale) : 0;
  const outputHeight = sourceHeight ? Math.round(sourceHeight * effectiveScale) : 0;
  const isRelay = engine === "relayvsr";
  const run = async (params) => {
    if (!node.metadata?.content) return;
    close();
    const sourceWidth2 = node.metadata?.naturalWidth || node.width;
    const sourceHeight2 = node.metadata?.naturalHeight || node.height;
    const size = fitWithin(sourceWidth2, sourceHeight2, 420, 420);
    const childId = `video-upscale-${crypto.randomUUID()}`;
    host.addNode({
      id: childId,
      type: "video",
      title: params.engine === "relayvsr" ? "RelayVSR \u8D85\u5206" : "SeedVR2 \u8D85\u5206",
      position: { x: node.position.x + node.width + 96, y: node.position.y },
      width: size.width,
      height: size.height,
      metadata: { prompt: node.metadata?.prompt, status: "loading" }
    });
    host.applyOps([
      { type: "connect_nodes", fromNodeId: node.id, toNodeId: childId, dashed: true },
      { type: "select_nodes", ids: [childId] }
    ]);
    host.openPanel(childId);
    const job = host.jobs.start({ nodeId: childId, sourceNodeId: node.id });
    try {
      const task = await createUpscaleTask(host.gatewayUrl, node.metadata.content, params, job.signal);
      host.updateMetadata(childId, {
        videoTaskId: task.id,
        videoTaskProvider: "openai",
        model: task.model || params.model,
        params: { scale: params.scale, resolution: params.resolution }
      });
      const result = await waitForVideoTask(host.gatewayUrl, task.id, job.signal);
      const file = await host.uploadMedia(result.blob || result.url, "video");
      const outputSize = fitWithin(file.width || sourceWidth2, file.height || sourceHeight2, 420, 420);
      host.updateNode(childId, { width: outputSize.width, height: outputSize.height });
      host.updateMetadata(childId, {
        content: file.url,
        storageKey: file.storageKey,
        status: "success",
        naturalWidth: file.width,
        naturalHeight: file.height,
        bytes: file.bytes,
        mimeType: file.mimeType || "video/mp4",
        durationMs: file.durationMs,
        prompt: node.metadata?.prompt,
        model: params.model,
        videoMode: "upscale",
        previewUrl: void 0,
        previewMime: void 0,
        previewStep: void 0,
        previewTotal: void 0
      });
    } catch (error) {
      if (job.signal.aborted) return;
      const messageText = error instanceof Error ? error.message : "\u89C6\u9891\u8D85\u5206\u5931\u8D25";
      host.updateMetadata(childId, { status: "error", errorDetails: messageText });
      host.notify("error", messageText);
    } finally {
      job.finish();
    }
  };
  return /* @__PURE__ */ jsx(
    Modal,
    {
      open: open && Boolean(node),
      onCancel: close,
      footer: null,
      width: 560,
      centered: true,
      destroyOnHidden: true,
      transitionName: "",
      maskTransitionName: "",
      title: /* @__PURE__ */ jsxs("span", { className: "flex items-center gap-2", children: [
        /* @__PURE__ */ jsx(Maximize2, { className: "size-4" }),
        isRelay ? "RelayVSR \u89C6\u9891\u8D85\u5206 2\xD7" : "SeedVR2 \u89C6\u9891\u8D85\u5206"
      ] }),
      children: /* @__PURE__ */ jsxs("div", { className: "space-y-4", style: { color: theme.node.text }, children: [
        /* @__PURE__ */ jsx("div", { className: "overflow-hidden rounded-2xl border bg-black", style: { borderColor: theme.node.stroke }, children: hasVideo ? /* @__PURE__ */ jsx(
          "video",
          {
            src: node.metadata?.content,
            controls: true,
            playsInline: true,
            className: "max-h-[260px] w-full bg-black object-contain",
            onLoadedMetadata: (event) => setSourceSize({
              width: event.currentTarget.videoWidth || sourceWidth,
              height: event.currentTarget.videoHeight || sourceHeight
            })
          }
        ) : /* @__PURE__ */ jsx("div", { className: "flex h-40 items-center justify-center text-xs", style: { color: theme.node.muted }, children: "\u6E90\u89C6\u9891\u8FD8\u6CA1\u6709\u5185\u5BB9" }) }),
        /* @__PURE__ */ jsxs("div", { className: "text-xs", style: { color: theme.node.muted }, children: [
          "\u6E90\u5C3A\u5BF8 ",
          sourceWidth || "?",
          " \xD7 ",
          sourceHeight || "?",
          " \xB7 24fps \xB7 \u4FDD\u7559\u539F\u97F3\u9891"
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "space-y-2", children: [
          /* @__PURE__ */ jsx("div", { className: "text-xs font-medium", style: { color: theme.node.muted }, children: "\u8D85\u5206\u6A21\u578B" }),
          /* @__PURE__ */ jsx("div", { className: "grid grid-cols-2 gap-2", children: [
            { value: "seedvr2", label: "SeedVR2" },
            { value: "relayvsr", label: "RelayVSR 2\xD7" }
          ].map((option) => /* @__PURE__ */ jsx(
            "button",
            {
              type: "button",
              className: "h-10 rounded-xl border text-sm font-medium transition",
              style: {
                borderColor: engine === option.value ? theme.node.text : theme.node.stroke,
                background: engine === option.value ? `${theme.node.text}12` : "transparent",
                color: theme.node.text
              },
              onClick: () => setEngine(option.value),
              children: option.label
            },
            option.value
          )) })
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "space-y-2", children: [
          /* @__PURE__ */ jsx("div", { className: "text-xs font-medium", style: { color: theme.node.muted }, children: "\u653E\u5927\u500D\u6570" }),
          isRelay ? /* @__PURE__ */ jsx("div", { className: "flex h-10 items-center rounded-xl border px-3 text-sm", style: { borderColor: theme.node.stroke, color: theme.node.text }, children: "\u56FA\u5B9A 2\xD7\uFF08RelayVSR \u539F\u751F\uFF09" }) : /* @__PURE__ */ jsx("div", { className: "grid grid-cols-2 gap-2", children: [1.5, 2].map((value) => /* @__PURE__ */ jsxs(
            "button",
            {
              type: "button",
              className: "h-10 rounded-xl border text-sm font-medium transition",
              style: {
                borderColor: scale === value ? theme.node.text : theme.node.stroke,
                background: scale === value ? `${theme.node.text}12` : "transparent",
                color: theme.node.text
              },
              onClick: () => setScale(value),
              children: [
                value,
                "\xD7"
              ]
            },
            value
          )) })
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "space-y-1 rounded-xl border p-3 text-xs", style: { borderColor: theme.node.stroke, color: theme.node.muted }, children: [
          /* @__PURE__ */ jsxs("div", { children: [
            "\u76EE\u6807\u77ED\u8FB9 ",
            /* @__PURE__ */ jsxs("span", { style: { color: theme.node.text }, children: [
              resolution,
              "px"
            ] })
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            "\u9884\u8BA1\u8F93\u51FA ",
            /* @__PURE__ */ jsxs("span", { style: { color: theme.node.text }, children: [
              outputWidth || "?",
              " \xD7 ",
              outputHeight || "?"
            ] })
          ] }),
          /* @__PURE__ */ jsx("div", { children: isRelay ? "RelayVSR \xB7 \u56FA\u5B9A 2\xD7 \xB7 \u539F\u97F3\u9891\u76F4\u901A" : "SeedVR2 3B \xB7 H.264 \xB7 \u539F\u97F3\u9891\u76F4\u901A" })
        ] }),
        /* @__PURE__ */ jsx("div", { className: "text-[11px] leading-5", style: { color: theme.node.muted }, children: isRelay ? "RelayVSR \u56FA\u5B9A 2\xD7\uFF0C\u8017\u65F6\u968F\u6E90\u5206\u8FA8\u7387/\u65F6\u957F\u589E\u957F\uFF1B\u751F\u6210\u671F\u95F4\u8BF7\u4FDD\u6301\u753B\u5E03\u6253\u5F00\u3002" : "\u8017\u65F6\u968F\u5206\u8FA8\u7387/\u65F6\u957F\u589E\u957F\uFF1B\u751F\u6210\u671F\u95F4\u8BF7\u4FDD\u6301\u753B\u5E03\u6253\u5F00\u30021.5\xD7 \u9002\u5408 720p\u21921080p\uFF0C2\xD7 \u66F4\u6162\u3002" }),
        /* @__PURE__ */ jsxs("div", { className: "flex justify-end gap-2", children: [
          /* @__PURE__ */ jsx(Button, { onClick: close, children: "\u53D6\u6D88" }),
          /* @__PURE__ */ jsx(
            Button,
            {
              type: "primary",
              disabled: !hasVideo,
              onClick: () => void run({
                engine,
                model: isRelay ? "video-relayvsr-2x" : "video-seedvr2-upscale",
                scale: effectiveScale,
                resolution,
                fps: 24
              }),
              children: "\u5F00\u59CB\u8D85\u5206"
            }
          )
        ] })
      ] })
    }
  );
}

// ../07842353-plugins-repo/infinite-canvas/plugins/canvas/video-toolkit/src/reference.ts
var MAX_REFERENCES = 9;
var CELL_SCALE = 1.5;
function gridOf(count) {
  const total = Math.max(1, Math.min(MAX_REFERENCES, Math.floor(Number(count) || 1)));
  const cols = Math.ceil(Math.sqrt(total));
  const rows = Math.ceil(total / cols);
  return { cols, rows, total };
}
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("\u53C2\u8003\u56FE\u52A0\u8F7D\u5931\u8D25"));
    image.src = src;
  });
}
function drawContained(context, image, left, top, width, height) {
  const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
  const drawWidth = Math.max(1, image.naturalWidth * scale);
  const drawHeight = Math.max(1, image.naturalHeight * scale);
  context.drawImage(image, left + (width - drawWidth) / 2, top + (height - drawHeight) / 2, drawWidth, drawHeight);
}
function roundedRect(context, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.lineTo(x + width - r, y);
  context.quadraticCurveTo(x + width, y, x + width, y + r);
  context.lineTo(x + width, y + height - r);
  context.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  context.lineTo(x + r, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - r);
  context.lineTo(x, y + r);
  context.quadraticCurveTo(x, y, x + r, y);
  context.closePath();
}
function drawOrderLabel(context, left, top, cellWidth, cellHeight, index) {
  const fontSize = Math.max(18, Math.round(cellHeight * 0.05));
  const padX = Math.round(fontSize * 0.55);
  const padY = Math.round(fontSize * 0.32);
  const text = `\u56FE${index}`;
  context.font = `700 ${fontSize}px "Microsoft YaHei", "PingFang SC", sans-serif`;
  const width = context.measureText(text).width + padX * 2;
  const height = fontSize + padY * 2;
  const x = left + Math.round(cellWidth * 0.018);
  const y = top + Math.round(cellHeight * 0.018);
  context.fillStyle = "rgba(0, 0, 0, 0.64)";
  roundedRect(context, x, y, width, height, Math.round(fontSize * 0.28));
  context.fill();
  context.strokeStyle = "rgba(255, 255, 255, 0.24)";
  context.lineWidth = Math.max(1, Math.round(fontSize * 0.05));
  context.stroke();
  context.fillStyle = "#ffffff";
  context.textAlign = "left";
  context.textBaseline = "middle";
  context.fillText(text, x + padX, y + height / 2 + 1);
}
async function buildAcceleratedReference(references, target) {
  const selected = references.slice(0, MAX_REFERENCES);
  const images = await Promise.all(selected.map(async (reference) => loadImage(await getRuntime().imageToDataUrl(reference))));
  const { cols, rows } = gridOf(images.length);
  const cellWidth = Math.max(32, Math.round(target.width * CELL_SCALE));
  const cellHeight = Math.max(32, Math.round(target.height * CELL_SCALE));
  const canvas = document.createElement("canvas");
  canvas.width = cols * cellWidth;
  canvas.height = rows * cellHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("\u53C2\u8003\u52A0\u901F\u753B\u5E03\u4E0D\u53EF\u7528");
  context.fillStyle = "#202020";
  context.fillRect(0, 0, canvas.width, canvas.height);
  images.forEach((image, index) => {
    const left = index % cols * cellWidth;
    const top = Math.floor(index / cols) * cellHeight;
    drawContained(context, image, left, top, cellWidth, cellHeight);
    context.strokeStyle = "rgba(255, 255, 255, 0.12)";
    context.lineWidth = 1;
    context.strokeRect(left + 0.5, top + 0.5, cellWidth - 1, cellHeight - 1);
    drawOrderLabel(context, left, top, cellWidth, cellHeight, index + 1);
  });
  const output = document.createElement("canvas");
  output.width = Math.max(32, Math.round(target.width));
  output.height = Math.max(32, Math.round(target.height));
  const outputContext = output.getContext("2d");
  if (!outputContext) throw new Error("\u53C2\u8003\u52A0\u901F\u8F93\u51FA\u753B\u5E03\u4E0D\u53EF\u7528");
  outputContext.imageSmoothingEnabled = true;
  outputContext.imageSmoothingQuality = "high";
  outputContext.drawImage(canvas, 0, 0, output.width, output.height);
  return {
    id: `accelerated-ref-${Date.now()}`,
    name: "reference-accelerated.png",
    type: "image/png",
    dataUrl: output.toDataURL("image/png")
  };
}
function resolveVideoTarget(config) {
  const pixels = /^(\d+)x(\d+)$/i.exec(String(config.size || ""));
  if (pixels) return { width: Number(pixels[1]), height: Number(pixels[2]) };
  const resolution = Number(String(config.vquality || "720").replace(/\D/g, "")) || 720;
  const long = resolution >= 1080 ? 1920 : resolution >= 720 ? 1280 : 854;
  const ratio = /^(\d+):(\d+)$/.exec(String(config.size || ""));
  if (!ratio) return { width: 1280, height: 720 };
  const rw = Number(ratio[1]);
  const rh = Number(ratio[2]);
  if (rw >= rh) return { width: long, height: Math.max(2, Math.round(long * rh / rw / 2) * 2) };
  return { width: Math.max(2, Math.round(long * rw / rh / 2) * 2), height: long };
}
function videoAccelerationEnabled(ctx) {
  const explicit = ctx.node?.metadata?.referenceAcceleration;
  return typeof explicit === "boolean" ? explicit : Boolean(ctx.config.referenceAcceleration);
}
async function transformVideoReference(ctx) {
  const composite = await buildAcceleratedReference(ctx.references, resolveVideoTarget(ctx.config));
  return { references: [composite] };
}

// ../07842353-plugins-repo/infinite-canvas/plugins/canvas/video-toolkit/src/reference-preference.tsx
function configStore() {
  return getRuntime().services.useConfigStore;
}
function ReferenceAccelerationPreference() {
  const { Switch } = getAntd();
  const { t } = useTranslation();
  const store = configStore();
  const enabled = store((state) => Boolean(state.config.referenceAcceleration));
  return /* @__PURE__ */ jsxs("div", { className: "flex items-center justify-between gap-3", children: [
    /* @__PURE__ */ jsxs("div", { className: "min-w-0", children: [
      /* @__PURE__ */ jsx("div", { className: "text-sm", children: t("config.preferences.referenceAcceleration") }),
      /* @__PURE__ */ jsx("div", { className: "mt-0.5 text-xs opacity-60", children: t("config.preferences.referenceAccelerationDescription") })
    ] }),
    /* @__PURE__ */ jsx(Switch, { checked: enabled, onChange: (checked) => store.getState().updateConfig("referenceAcceleration", checked) })
  ] });
}

// ../07842353-plugins-repo/infinite-canvas/plugins/canvas/video-toolkit/src/viggle-mode-section.tsx
var MODES = [
  { value: "swap", labelKey: "viggleSwap" },
  { value: "edit", labelKey: "viggleEdit" }
];
function ViggleModeSection({ ctx }) {
  const { OptionPill } = getRuntime().ui;
  const mode = String(ctx.config.params?.viggleMode || "swap") === "edit" ? "edit" : "swap";
  return /* @__PURE__ */ jsxs("div", { className: "space-y-2.5", children: [
    /* @__PURE__ */ jsx("div", { className: "text-xs font-medium", style: { color: ctx.theme.node.muted }, children: ctx.t("settingsPanels.video.viggleMode") }),
    /* @__PURE__ */ jsx("div", { className: "grid grid-cols-2 gap-2.5", children: MODES.map((item) => /* @__PURE__ */ jsx(OptionPill, { selected: mode === item.value, theme: ctx.theme, onClick: () => ctx.updateParams({ viggleMode: item.value }), children: ctx.t(`settingsPanels.video.${item.labelKey}`) }, item.value)) }),
    /* @__PURE__ */ jsx("div", { className: "text-xs leading-4", style: { color: ctx.theme.node.muted }, children: ctx.t(mode === "edit" ? "settingsPanels.video.viggleEditHint" : "settingsPanels.video.viggleSwapHint") })
  ] });
}

// ../07842353-plugins-repo/infinite-canvas/plugins/canvas/video-toolkit/src/viggle-settings-section.tsx
var runtime = () => getRuntime();
function SettingGroup({ title, color, children }) {
  return /* @__PURE__ */ jsxs("div", { className: "space-y-2.5", children: [
    /* @__PURE__ */ jsx("div", { className: "text-xs font-medium", style: { color }, children: title }),
    children
  ] });
}
function ViggleSettingsSection({ ctx }) {
  const globalConfig = runtime().services.useConfigStore?.getState?.().config || {};
  const t = ctx.t;
  const meta = ctx.node.metadata || {};
  const theme = ctx.theme;
  const editing = String(ctx.config.params?.viggleMode || "swap") === "edit";
  const prep = meta.vigglePrep;
  const pinsText = String(meta.videoPins ?? globalConfig.videoPins ?? "");
  const pinsCount = pinsText.trim() ? pinsText.trim().split(/[,\s]+/).filter(Boolean).length : 0;
  const referenceCount = Number(ctx.referenceCount ?? 0);
  const pinsMismatch = editing && Boolean(pinsText.trim()) && pinsCount !== referenceCount;
  const segmentSeconds = Number(meta.videoSegmentSeconds ?? globalConfig.videoSegmentSeconds ?? "12");
  const segmentInvalid = !Number.isFinite(segmentSeconds) || segmentSeconds < 3.75 || segmentSeconds > 14.4;
  return /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsxs(SettingGroup, { title: t("settingsPanels.video.segmentSeconds", "\u5206\u6BB5\u957F\u5EA6\uFF08\u79D2\uFF09"), color: theme.node.muted, children: [
      /* @__PURE__ */ jsx(
        "input",
        {
          type: "number",
          min: 3.75,
          max: 14.4,
          step: 0.1,
          value: String(meta.videoSegmentSeconds ?? globalConfig.videoSegmentSeconds ?? "12"),
          onChange: (event) => ctx.updateMetadata({ videoSegmentSeconds: event.target.value }),
          onMouseDown: (event) => event.stopPropagation(),
          className: "h-9 w-full rounded-full border bg-transparent px-3 text-sm outline-none",
          style: { borderColor: segmentInvalid ? "#ef4444" : theme.node.stroke, color: theme.node.text }
        }
      ),
      /* @__PURE__ */ jsx("div", { className: "text-xs leading-4", style: { color: segmentInvalid ? "#ef4444" : theme.node.muted }, children: segmentInvalid ? t("settingsPanels.video.segmentInvalid", "\u5206\u6BB5\u957F\u5EA6\u5FC5\u987B\u5728 3.75\u201314.4 \u79D2\u4E4B\u95F4") : t("settingsPanels.video.segmentHint", "3.75\u201314.4 \u79D2\uFF1B\u81EA\u52A8\u6309 17n+5 \u5BF9\u9F50\uFF0C\u8D85\u957F\u81EA\u52A8\u5206\u6BB5") })
    ] }),
    /* @__PURE__ */ jsx(SettingGroup, { title: t("settingsPanels.video.pins", "\u9489\u6E90\u5E27 pins"), color: theme.node.muted, children: editing ? /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsx("div", { className: "text-xs leading-4", style: { color: theme.node.muted }, children: pinsText ? `pins=${pinsText}` : "\u81EA\u52A8\u8BC6\u522B\u62BD\u5E27\uFF0C\u751F\u6210\u65F6\u81EA\u52A8\u586B\u5165 pin" }),
      /* @__PURE__ */ jsxs("details", { className: "text-xs", children: [
        /* @__PURE__ */ jsx("summary", { className: "cursor-pointer select-none opacity-70", style: { color: theme.node.muted }, children: "\u9AD8\u7EA7 / \u624B\u52A8\u6307\u5B9A\u5E27" }),
        /* @__PURE__ */ jsx(
          "input",
          {
            value: pinsText,
            onChange: (event) => ctx.updateMetadata({ videoPins: event.target.value }),
            onMouseDown: (event) => event.stopPropagation(),
            placeholder: t("settingsPanels.video.pinsPlaceholder", "\u7559\u7A7A=\u81EA\u52A8\uFF1B\u6BCF\u56FE\u4E00\u4E2A\u5E27\u53F7\uFF0C\u4F8B\u5982 96 \u6216 12,184"),
            className: "mt-2 h-9 w-full rounded-full border bg-transparent px-3 text-sm outline-none",
            style: { borderColor: pinsMismatch ? "#f59e0b" : theme.node.stroke, color: theme.node.text }
          }
        )
      ] }),
      /* @__PURE__ */ jsx("div", { className: `text-xs leading-4${pinsMismatch ? " text-amber-500" : ""}`, style: pinsMismatch ? void 0 : { color: theme.node.muted }, children: ctx.referenceCount !== void 0 ? `pins ${pinsCount} / \u56FE ${referenceCount}${pinsMismatch ? " \xB7 \u6570\u91CF\u4E0D\u4E00\u81F4\uFF0C\u751F\u6210\u4F1A\u88AB\u963B\u6B62" : ""}` : t("settingsPanels.video.pinsHint", "\u6570\u91CF\u987B\u7B49\u4E8E\u53C2\u8003\u56FE\u6570\u91CF") })
    ] }) : /* @__PURE__ */ jsx("div", { className: "text-xs leading-4", style: { color: theme.node.muted }, children: prep?.phase === "done" && prep.pin ? `pins=${prep.pin}\uFF08\u81EA\u52A8\u9009\u5E27${prep.similarity != null ? ` \xB7 sim ${prep.similarity.toFixed(2)}` : ""}\uFF09` : "\u751F\u6210\u65F6\u81EA\u52A8\u9009\u5E27" }) })
  ] });
}
function VideoSuppressSection() {
  return null;
}

// ../07842353-plugins-repo/infinite-canvas/plugins/canvas/video-toolkit/src/viggle-prompt-section.tsx
var paramsOf = (ctx) => ctx.node.metadata?.params || {};
function viggleEditing(ctx) {
  return String(paramsOf(ctx).viggleMode ?? "swap") === "edit";
}
function pinsOf(ctx) {
  const pins = String(ctx.node.metadata?.videoPins ?? "").trim();
  return { pins, count: pins ? pins.split(/[,\s]+/).filter(Boolean).length : 0 };
}
function viggleHint(ctx) {
  const prep = ctx.node.metadata?.vigglePrep;
  const editing = viggleEditing(ctx);
  if (prep?.phase === "running") return `\u5236\u5907\u4E2D\uFF1A${prep.step === "selfproduce" ? "\u81EA\u4EA7\u76EE\u6807\u5E27" : prep.step === "edit" ? "\u6539\u56FE" : prep.step === "inject" ? "\u6CE8\u5165" : "\u62BD\u5E27"}\u2026`;
  if (prep?.phase === "error") return `\u81EA\u52A8\u5236\u5907\u5931\u8D25\uFF08${prep.error || "\u672A\u77E5\u9519\u8BEF"}\uFF09\uFF1A\u8BF7\u624B\u52A8\u62BD\u5E27 \u2192 \u56FE\u50CF\u7F16\u8F91\u6539\u597D \u2192 \u4E0A\u4F20\u4E3A\u53C2\u8003\u56FE\uFF0Cpins \u586B\u5BF9\u5E94\u5E27\u53F7`;
  if (!editing) return "\u4E00\u6B21\u4EA7\u7247\uFF1A\u70B9\u751F\u6210\u540E\u5148\u7F16\u8BD1\u516D\u6BB5\u5F0F\u63D0\u793A\u8BCD\uFF0C\u518D\u4E00\u6B21\u751F\u6210\uFF1Bpins \u53EF\u7559\u7A7A\uFF08\u7F51\u5173\u81EA\u52A8\u9009\u5E27\uFF09";
  if (Number(ctx.referenceCount ?? 0) === 0) return "\u89C6\u9891\u7F16\u8F91\u9700\u8981\u81F3\u5C11 1 \u5F20\u7F16\u8F91\u53C2\u8003\u56FE\uFF1A\u5148\u4ECE\u6E90\u89C6\u9891\u62BD\u5E27 \u2192 \u7528\u56FE\u50CF\u7F16\u8F91\u6539\u597D \u2192 \u4E0A\u4F20\u4E3A\u53C2\u8003\u56FE\uFF0Cpins \u586B\u5BF9\u5E94\u5E27\u53F7";
  return "";
}
function viggleIntercept(ctx) {
  const editing = viggleEditing(ctx);
  const { pins, count } = pinsOf(ctx);
  const refCount = Math.min(4, Number(ctx.referenceCount ?? 0));
  const block = editing && Boolean(pins) && count !== refCount ? `pins ${count} / \u53C2\u8003\u56FE ${refCount} \u6570\u91CF\u4E0D\u4E00\u81F4\uFF0C\u8BF7\u4FEE\u6B63\u540E\u518D\u751F\u6210` : void 0;
  const prepare = editing && Number(ctx.referenceCount ?? 0) === 0;
  const title = viggleHint(ctx) || void 0;
  if (!block && !prepare && !title) return null;
  return { block, prepare, title };
}
function ViggleWarnings({ ctx }) {
  const editing = viggleEditing(ctx);
  const { pins, count } = pinsOf(ctx);
  const imageCount = Number(ctx.referenceCount ?? 0);
  const videoCount = Number(ctx.videoCount ?? 0);
  const mismatch = editing && Boolean(pins) && count !== Math.min(4, imageCount);
  const cls = "mb-2 text-xs leading-4 text-[#f59e0b]";
  return /* @__PURE__ */ jsxs(Fragment, { children: [
    videoCount > 1 ? /* @__PURE__ */ jsx("div", { className: cls, children: ctx.t("canvas.promptPanel.viggleVideoLimit") }) : null,
    imageCount > 4 ? /* @__PURE__ */ jsx("div", { className: cls, children: ctx.t("canvas.promptPanel.viggleImageLimit") }) : null,
    mismatch ? /* @__PURE__ */ jsx("div", { className: cls, children: `pins ${count} / \u53C2\u8003\u56FE ${Math.min(4, imageCount)} \u6570\u91CF\u4E0D\u4E00\u81F4\uFF0C\u8BF7\u4FEE\u6B63\u540E\u518D\u751F\u6210` }) : null
  ] });
}
function ViggleFooter({ ctx }) {
  const prep = ctx.node.metadata?.vigglePrep;
  const hint = viggleHint(ctx);
  return /* @__PURE__ */ jsxs(Fragment, { children: [
    hint && !ctx.running ? /* @__PURE__ */ jsx("span", { className: "min-w-0 flex-1 truncate text-[11px]", style: { color: ctx.theme.node.muted }, title: hint, children: hint }) : null,
    prep?.phase === "done" && prep.candidates?.length ? /* @__PURE__ */ jsxs("details", { className: "shrink-0 text-[11px]", style: { color: ctx.theme.node.muted }, children: [
      /* @__PURE__ */ jsx("summary", { className: "cursor-pointer select-none opacity-70", children: "\u9AD8\u7EA7 / \u624B\u52A8\u6307\u5B9A\u5E27" }),
      /* @__PURE__ */ jsx("div", { className: "mt-1 flex max-w-[260px] gap-1 overflow-x-auto", children: prep.candidates.map((candidate) => /* @__PURE__ */ jsx(
        "button",
        {
          type: "button",
          className: "shrink-0 rounded border p-0.5",
          style: { borderColor: String(prep.pin) === String(candidate.frame) ? ctx.theme.node.text : ctx.theme.node.stroke },
          title: `\u5E27 ${candidate.frame}`,
          onClick: () => ctx.updateMetadata({ videoPins: String(candidate.frame) }),
          children: candidate.thumbUrl ? /* @__PURE__ */ jsx("img", { src: candidate.thumbUrl, alt: "", className: "h-8 w-8 rounded object-cover" }) : /* @__PURE__ */ jsx("span", { className: "grid h-8 w-8 place-items-center", children: candidate.frame })
        },
        candidate.frame
      )) })
    ] }) : null,
    prep?.phase === "done" && prep.pin ? /* @__PURE__ */ jsxs("span", { className: "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-1 text-[11px]", style: { borderColor: ctx.theme.node.stroke, color: ctx.theme.node.muted }, title: `\u5DF2\u81EA\u52A8\u9009\u62E9\u6E90\u5E27 ${prep.frame ?? ""}`, children: [
      prep.targetFrameUrl || prep.thumbUrl ? /* @__PURE__ */ jsx("img", { src: prep.targetFrameUrl || prep.thumbUrl, alt: "", className: "size-5 rounded object-cover" }) : null,
      "\u81EA\u52A8 pins=",
      prep.pin,
      prep.similarity != null ? ` \xB7 sim ${prep.similarity.toFixed(2)}` : ""
    ] }) : null
  ] });
}
async function vigglePromptOptimize(ctx) {
  const meta = ctx.node.metadata || {};
  const params = meta.params || {};
  const editing = String(params.viggleMode ?? "swap") === "edit";
  const indices = ctx.references.map((reference, index) => reference.kind === "image" ? index : -1).filter((index) => index >= 0).slice(0, 4);
  const images = await ctx.resolveImages(indices);
  const frames = ctx.videoUrl ? await ctx.extractFrames(ctx.videoUrl, 5) : [];
  const videoCount = Math.min(1, ctx.references.filter((reference) => reference.kind === "video").length);
  const pins = String(meta.videoPins ?? "").trim();
  const referenceNote = [
    `\u529F\u80FD\uFF1A${editing ? "\u89C6\u9891\u7F16\u8F91" : "\u4EBA\u7269\u66FF\u6362"}`,
    `\u53C2\u8003\u56FE\u7247 ${images.length} \u5F20`,
    `\u6E90\u89C6\u9891 ${videoCount} \u6BB5${ctx.videoDurationSeconds ? `\uFF08${ctx.videoDurationSeconds.toFixed(2)} \u79D2\uFF09` : ""}`,
    pins ? `pins ${pins}` : ""
  ].filter(Boolean).join("\uFF1B");
  const toReference = (dataUrl, index, kind) => ({ id: `viggle-${kind}-${index}`, name: `viggle-${kind}-${index}.png`, type: "image/png", dataUrl });
  return {
    images: [...images.map((dataUrl, index) => toReference(dataUrl, index, "ref")), ...frames.map((dataUrl, index) => toReference(dataUrl, index, "frame"))],
    mode: "Viggle",
    duration: ctx.videoDurationSeconds ?? ctx.videoSeconds,
    referenceNote,
    forceCloud: true,
    request: { viggleMode: editing ? "edit" : "swap" }
  };
}

// ../07842353-plugins-repo/infinite-canvas/plugins/canvas/video-toolkit/src/reference-prep.ts
var POLL_INTERVAL_MS = 2500;
function absolute2(gatewayUrl, url) {
  try {
    return new URL(url, `${gatewayUrl.replace(/\/+$/, "")}/`).href;
  } catch {
    return url;
  }
}
function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function root(host) {
  return host.gatewayUrl.replace(/\/+$/, "");
}
async function createPrepareFrame(host, video, prompt, pin) {
  const body = new FormData();
  body.append("video", video, video.name);
  body.append("prompt", prompt);
  if (pin) body.append("pin", pin);
  const response = await fetch(`${root(host)}/v1/viggle/prepare-frame`, { method: "POST", body });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}
async function readPrepareFrame(host, id2) {
  const response = await fetch(`${root(host)}/v1/viggle/prepare-frame/${encodeURIComponent(id2)}`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}
async function cancelPrepareFrame(host, id2) {
  await fetch(`${root(host)}/v1/viggle/prepare-frame/${encodeURIComponent(id2)}/cancel`, { method: "POST" }).catch(() => void 0);
}
function autoPinsToMetadata(autoPins) {
  if (autoPins?.frame == null) return void 0;
  const scores = autoPins.scores;
  let similarity;
  if (Array.isArray(scores) && scores.length) {
    const entry = scores.find((item) => item && typeof item === "object" && item.frame === autoPins.frame) ?? scores[0];
    const raw = entry;
    const value = typeof raw === "number" ? raw : raw?.similarity;
    if (typeof value === "number" && Number.isFinite(value)) similarity = value;
  }
  return {
    videoPins: String(autoPins.frame),
    vigglePrep: { phase: "done", frame: autoPins.frame, pin: String(autoPins.frame), similarity }
  };
}
async function runReferencePrepare(host, videoNode) {
  const connection = host.getConnections().find((item) => item.toNodeId === videoNode.id);
  const source = connection ? host.getNode(connection.fromNodeId) : null;
  const videoUrl = String(source?.metadata?.content || "");
  const instruction = String(videoNode.metadata?.prompt || "").trim();
  if (!videoUrl) return host.notify("error", "\u7F3A\u5C11\u6E90\u89C6\u9891\uFF1A\u8BF7\u5148\u8FDE\u63A5\u4E00\u6BB5\u6E90\u89C6\u9891");
  if (!instruction) return host.notify("error", "\u5148\u586B\u5199\u7F16\u8F91\u6307\u4EE4\uFF0C\u518D\u70B9\u751F\u6210");
  const setPrep = (patch) => host.updateMetadata(videoNode.id, { vigglePrep: patch });
  setPrep({ phase: "running", step: "extract" });
  let state = null;
  try {
    const sourceBlob2 = await fetch(videoUrl).then((response) => response.blob());
    const file = new File([sourceBlob2], `source-${videoNode.id}.mp4`, { type: sourceBlob2.type || "video/mp4" });
    state = await createPrepareFrame(host, file, instruction);
    try {
      while (state.status !== "ready" && state.status !== "failed" && state.status !== "cancelled") {
        await delay(POLL_INTERVAL_MS);
        state = await readPrepareFrame(host, state.id);
        if (state.step === "edit") setPrep({ phase: "running", step: "edit" });
        if (state.step === "selfproduce") setPrep({ phase: "running", step: "selfproduce" });
        if (state.step === "ready" || state.step === "failed") break;
      }
    } catch (error) {
      await cancelPrepareFrame(host, state.id);
      throw error;
    }
    if (state.status === "cancelled") throw new DOMException("Aborted", "AbortError");
    if (state.status === "failed" || state.step === "failed") throw new Error(state.error || "\u5236\u5907\u5931\u8D25");
    const image = state.image;
    if (!image?.url) throw new Error("\u5236\u5907\u5B8C\u6210\u4F46\u7F3A\u5C11\u56FE\u7247");
    setPrep({ phase: "running", step: "inject" });
    const imageBlob = await fetch(absolute2(host.gatewayUrl, image.url)).then((response) => response.blob());
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("\u8BFB\u53D6\u5236\u5907\u56FE\u5931\u8D25"));
      reader.readAsDataURL(imageBlob);
    });
    const stored = await host.uploadImage(dataUrl);
    const imageId = `prepare-${crypto.randomUUID()}`;
    host.addNode({
      id: imageId,
      type: "image",
      title: "\u5236\u5907\u53C2\u8003",
      position: { x: videoNode.position.x - 320, y: videoNode.position.y },
      width: stored.width,
      height: stored.height,
      metadata: { status: "idle", bare: true, content: stored.url, storageKey: stored.storageKey, naturalWidth: stored.width, naturalHeight: stored.height, bytes: stored.bytes, mimeType: stored.mimeType }
    });
    host.applyOps([{ type: "connect_nodes", fromNodeId: imageId, toNodeId: videoNode.id }]);
    const frameNumber = Number.isFinite(Number(state.frame)) ? Number(state.frame) : 0;
    const pins = String(state.pin ?? frameNumber);
    const thumbUrl = state.thumb ? absolute2(host.gatewayUrl, state.thumb) : state.selection?.candidates?.find((item) => item.frame === state.selection?.selectedFrame)?.thumbUrl ? absolute2(host.gatewayUrl, state.selection.candidates.find((item) => item.frame === state.selection?.selectedFrame).thumbUrl) : void 0;
    setPrep({
      phase: "done",
      frame: frameNumber,
      pin: pins,
      thumbUrl: thumbUrl || absolute2(host.gatewayUrl, image.url),
      targetFrameUrl: state.targetFrameUrl ? absolute2(host.gatewayUrl, state.targetFrameUrl) : void 0,
      candidates: state.selection?.candidates?.map((item) => ({ frame: item.frame, thumbUrl: item.thumbUrl ? absolute2(host.gatewayUrl, item.thumbUrl) : void 0 }))
    });
    host.updateMetadata(videoNode.id, { videoPins: pins });
    host.notify("success", `\u5DF2\u6CE8\u5165\u53C2\u8003\u5E27\uFF08pins=${pins}\uFF09\uFF0C\u786E\u8BA4\u540E\u53EF\u70B9\u751F\u6210`);
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    setPrep({ phase: "error", error: text });
    host.notify("error", "\u81EA\u52A8\u5236\u5907\u5931\u8D25\uFF0C\u8BF7\u6309\u63D0\u793A\u624B\u52A8\u62BD\u5E27\u540E\u4E0A\u4F20");
  }
}

// ../07842353-plugins-repo/infinite-canvas/plugins/canvas/video-toolkit/src/index.js
var runtime2 = () => globalThis.InfiniteCanvasRuntime;
function icon(name2) {
  const Icon = runtime2().lucide?.[name2];
  return Icon ? runtime2().React.createElement(Icon, { className: "size-4" }) : "\u2022";
}
var tools = (t) => [
  {
    id: "video-toolkit.edit",
    tool: "video.edit",
    label: "\u89C6\u9891\u7F16\u8F91",
    title: "\u89C6\u9891\u7F16\u8F91",
    icon: "MessageSquare",
    before: "uploadVideo",
    toolbarOrder: 10,
    when: (node) => node.type === "video"
  },
  {
    id: "video-toolkit.interpolate-2x",
    tool: "video.interpolate",
    label: t("canvas.nodeToolbar.interpolate"),
    title: t("canvas.nodeToolbar.interpolateTitle"),
    icon: "Clapperboard",
    before: "uploadVideo",
    toolbarOrder: 30,
    when: (node) => node.type === "video" && Boolean(node.metadata?.content),
    options: { multiplier: 2 }
  },
  {
    id: "video-toolkit.upscale",
    tool: "video.upscale",
    label: "\u8D85\u5206",
    title: "\u89C6\u9891\u8D85\u5206",
    icon: "Maximize2",
    before: "uploadVideo",
    toolbarOrder: 40,
    when: (node) => node.type === "video" && Boolean(node.metadata?.content)
  }
];
var id = "video-toolkit";
var name = "\u89C6\u9891\u4FBF\u6377\u5DE5\u5177\u5305";
var version = "1.2.1";
var description = "\u89C6\u9891\u5361\u5FEB\u6377\u5DE5\u5177\uFF1A\u89C6\u9891\u7F16\u8F91\u3001RIFE \u63D2\u5E27 2\xD7\u3001\u89C6\u9891\u8D85\u5206\u3001\u53F3\u952E\u62BD\u5E27\uFF0C\u4EE5\u53CA\u591A\u53C2\u8003\u751F\u89C6\u9891\u7684\u53C2\u8003\u52A0\u901F\u3002";
var inject = ["canvas"];
var viggleModeSection = {
  id: "video-toolkit:viggle-mode",
  target: "video",
  after: "video-mode",
  order: 10,
  when: (ctx) => !ctx.customWorkflow && ctx.model?.workflowId === "video-h3-viggle-swap",
  Component: ViggleModeSection
};
var viggleSettingsSection = {
  id: "video-toolkit:viggle-settings",
  target: "video",
  after: "video-extra",
  order: 10,
  when: (ctx) => !ctx.customWorkflow && ctx.model?.workflowId === "video-h3-viggle-swap",
  Component: ViggleSettingsSection
};
var viggleModeSuppress = {
  id: "video-toolkit:viggle-mode-suppress",
  target: "video",
  after: "video-mode",
  order: 10,
  suppressCore: true,
  when: (ctx) => !ctx.customWorkflow && ctx.model?.workflowId === "video-h3-viggle-swap",
  Component: VideoSuppressSection
};
var viggleWarningsSection = {
  id: "video-toolkit:viggle-warnings",
  target: "video",
  after: "video-warnings",
  order: 10,
  when: (ctx) => !ctx.customWorkflow && ctx.model?.workflowId === "video-h3-viggle-swap",
  Component: ViggleWarnings
};
var viggleFooterSection = {
  id: "video-toolkit:viggle-footer",
  target: "video",
  after: "video-footer",
  order: 10,
  when: (ctx) => !ctx.customWorkflow && ctx.model?.workflowId === "video-h3-viggle-swap",
  intercept: viggleIntercept,
  promptOptimize: vigglePromptOptimize,
  promptOptimizeForceCloud: true,
  promptOptimizeForceCloudReason: "Viggle \u4F18\u5316\u4EC5\u4E91\u7AEF\uFF08\u516D\u6BB5\u5F0F\u9700\u4E91\u7AEF\u6A21\u578B\uFF09",
  Component: ViggleFooter
};
var viggleRequest = {
  id: "video-toolkit:viggle-request",
  priority: 90,
  when: (ctx) => ctx.videoProvider === "viggle",
  transform: (ctx) => {
    const globalConfig = runtime2().services?.useConfigStore?.getState?.().config || {};
    const meta = ctx.node?.metadata || {};
    const editing = String(ctx.config.params?.viggleMode || "swap") === "edit";
    const mode = editing ? "edit" : "reference";
    const pins = String(meta.videoPins ?? globalConfig.videoPins ?? "");
    const segmentSeconds = meta.videoSegmentSeconds ?? globalConfig.videoSegmentSeconds ?? "12";
    const longVideo = meta.videoLongVideo ?? globalConfig.videoLongVideo ?? true;
    const sage = meta.videoSage ?? globalConfig.videoSage ?? "on";
    const params = {
      sage: String(sage || "on"),
      longVideo: longVideo !== false
    };
    if (editing && pins.trim()) params.pins = pins.trim();
    if (Number(segmentSeconds) > 0) params.segmentSeconds = Number(segmentSeconds);
    if (!editing) {
      params.cloudBaseUrl = globalConfig.promptCloudBaseUrl || "";
      params.cloudApiKey = globalConfig.promptCloudApiKey || "";
      params.cloudModel = globalConfig.promptCloudModel || "";
    }
    return { references: ctx.references, mode, media: { images: 4, videos: null, audios: 0 }, params };
  },
  applyTaskResult: ({ autoPins }) => autoPinsToMetadata(autoPins)
};
var referenceTransform = {
  id: "video-toolkit:reference-acceleration",
  priority: 100,
  when: (ctx) => Boolean(ctx.node) && videoAccelerationEnabled(ctx) && ctx.mode === "reference" && (ctx.imageCount ?? ctx.references.length) > 1 && ctx.videoProvider !== "viggle",
  transform: transformVideoReference
};
var frameItems = [
  { id: "video-toolkit.frame-first", labelKey: "canvas.videoFrames.first", icon: "BetweenHorizontalStart", position: "first" },
  { id: "video-toolkit.frame-last", labelKey: "canvas.videoFrames.last", icon: "GalleryHorizontalEnd", position: "last" },
  { id: "video-toolkit.frame-current", labelKey: "canvas.videoFrames.current", icon: "GalleryHorizontal", position: "current" }
];
function apply(ctx) {
  const t = (key, options) => ctx.canvas.i18n.t(key, options);
  ctx.effect(() => ctx.canvas.generationSections.register(viggleModeSection));
  ctx.effect(() => ctx.canvas.generationSections.register(viggleSettingsSection));
  ctx.effect(() => ctx.canvas.generationSections.register(viggleModeSuppress));
  ctx.effect(() => ctx.canvas.generationSections.register(viggleWarningsSection));
  ctx.effect(() => ctx.canvas.generationSections.register(viggleFooterSection));
  ctx.effect(() => ctx.canvas.videoGeneration.registerTransform(referenceTransform));
  ctx.effect(() => ctx.canvas.videoGeneration.registerTransform(viggleRequest));
  ctx.effect(
    () => ctx.canvas.tools.register({
      id: "reference-prepare",
      run: ({ node, host }) => runReferencePrepare(host, node)
    })
  );
  ctx.effect(
    () => ctx.canvas.preferences.register({
      id: "video-toolkit:reference-acceleration",
      order: 10,
      Component: ReferenceAccelerationPreference
    })
  );
  ctx.effect(
    () => ctx.canvas.tools.register({
      id: "video.frame",
      run: async ({ node, host, options }) => {
        const position = options?.position || "current";
        if (node.type !== "video" || !node.metadata?.content) {
          host.notify("error", t("canvas.videoFrames.failed"));
          return;
        }
        const live = Array.from(document.querySelectorAll("video[data-canvas-video]")).find((video) => video.dataset.canvasVideo === node.id);
        if (!live) {
          host.notify("error", t("canvas.videoFrames.failed"));
          return;
        }
        try {
          const blob = await captureVideoFrame(node.metadata.content, position, live.currentTime);
          const uploaded = await host.uploadImage(blob);
          const size = fitWithin(uploaded.width, uploaded.height, 420, 420);
          const id2 = `video-frame-${crypto.randomUUID()}`;
          const x = node.position.x + node.width + 96;
          let y = node.position.y + node.height / 2 - size.height / 2;
          const nodes = host.getNodes();
          while (nodes.some((item) => item.id !== node.id && item.position.x < x + size.width && item.position.x + item.width > x && item.position.y < y + size.height && item.position.y + item.height > y)) y += size.height + 24;
          host.addNode({
            id: id2,
            type: "image",
            title: t(`canvas.videoFrames.${position}Title`, { name: node.title || t("assets.kinds.video") }),
            position: { x, y },
            ...size,
            metadata: {
              content: uploaded.url,
              storageKey: uploaded.storageKey,
              status: "success",
              naturalWidth: uploaded.width,
              naturalHeight: uploaded.height,
              bytes: uploaded.bytes,
              mimeType: uploaded.mimeType
            }
          });
          host.applyOps([
            { type: "connect_nodes", fromNodeId: node.id, toNodeId: id2 },
            { type: "select_nodes", ids: [id2] }
          ]);
          host.openPanel(id2);
          host.notify("success", t("canvas.videoFrames.captured"));
        } catch {
          host.notify("error", t("canvas.videoFrames.failed"));
        }
      }
    })
  );
  ctx.effect(
    () => ctx.canvas.dialogs.register({
      id: "video-toolkit.edit",
      Component: CanvasVideoEditPopup,
      keepOnClose: true
    })
  );
  ctx.effect(
    () => ctx.canvas.dialogs.register({
      id: "video-toolkit.upscale",
      Component: CanvasNodeVideoUpscaleDialog,
      keepOnClose: true
    })
  );
  ctx.effect(
    () => ctx.canvas.tools.register({
      id: "video.edit",
      run: ({ node, host }) => host.openDialog("video-toolkit.edit", { nodeId: node.id })
    })
  );
  ctx.effect(
    () => ctx.canvas.tools.register({
      id: "video.upscale",
      run: ({ node, host }) => host.openDialog("video-toolkit.upscale", { nodeId: node.id })
    })
  );
  ctx.effect(
    () => ctx.canvas.tools.register({
      id: "video.interpolate",
      run: async ({ node, host, options }) => {
        if (node.type !== "video" || !node.metadata?.content) {
          host.notify("error", t("canvas.videoFrames.failed"));
          return;
        }
        const multiplier = options?.multiplier === 3 ? 3 : 2;
        const sourceWidth = node.metadata?.naturalWidth || node.width;
        const sourceHeight = node.metadata?.naturalHeight || node.height;
        const size = fitWithin(sourceWidth, sourceHeight, 420, 420);
        const childId = `video-interpolate-${crypto.randomUUID()}`;
        host.addNode({
          id: childId,
          type: "video",
          title: t("canvas.nodeToolbar.interpolateTitle"),
          position: { x: node.position.x + node.width + 96, y: node.position.y },
          width: size.width,
          height: size.height,
          metadata: { prompt: node.metadata?.prompt, status: "loading" }
        });
        host.applyOps([
          { type: "connect_nodes", fromNodeId: node.id, toNodeId: childId },
          { type: "select_nodes", ids: [childId] }
        ]);
        host.openPanel(childId);
        const job = host.jobs.start({ nodeId: childId, sourceNodeId: node.id });
        try {
          const task = await createInterpolateTask(host.gatewayUrl, node.metadata.content, multiplier, job.signal);
          host.updateMetadata(childId, { videoTaskId: task.id, videoTaskProvider: "openai", model: "video-rife", params: { multiplier } });
          const result = await waitForVideoTask(host.gatewayUrl, task.id, job.signal);
          const file = await host.uploadMedia(result.blob || result.url, "video");
          const outputSize = fitWithin(file.width || sourceWidth, file.height || sourceHeight, 420, 420);
          host.updateNode(childId, { width: outputSize.width, height: outputSize.height });
          host.updateMetadata(childId, {
            content: file.url,
            storageKey: file.storageKey,
            status: "success",
            naturalWidth: file.width,
            naturalHeight: file.height,
            bytes: file.bytes,
            mimeType: file.mimeType || "video/mp4",
            durationMs: file.durationMs,
            prompt: node.metadata?.prompt,
            model: "video-rife",
            videoMode: "interpolate",
            previewUrl: void 0,
            previewMime: void 0,
            previewStep: void 0,
            previewTotal: void 0
          });
        } catch (error) {
          if (job.signal.aborted) return;
          const messageText = error instanceof Error ? error.message : t("canvas.projectPage.generationFailed");
          host.updateMetadata(childId, { status: "error", errorDetails: messageText });
          host.notify("error", messageText);
        } finally {
          job.finish();
        }
      }
    })
  );
  for (const tool of tools(t)) {
    ctx.effect(
      () => ctx.canvas.actions.register({
        id: tool.id,
        title: tool.title,
        label: tool.label,
        icon: icon(tool.icon),
        toolbarBefore: tool.before,
        toolbarOrder: tool.toolbarOrder,
        when: tool.when,
        run: ({ node, host }) => {
          Promise.resolve(host.tools.run(tool.tool, node.id, tool.options)).catch((error) => {
            host.notify("error", error instanceof Error ? error.message : String(error));
          });
        }
      })
    );
  }
  for (const item of frameItems) {
    ctx.effect(
      () => ctx.canvas.contextMenu.register({
        id: item.id,
        label: () => t(item.labelKey),
        icon: icon(item.icon),
        when: (node) => node.type === "video" && Boolean(node.metadata?.content),
        run: ({ node, host }) => host.tools.run("video.frame", node.id, { position: item.position })
      })
    );
  }
  const agentCapabilities = [
    {
      id: "video-toolkit:video-modes",
      name: "\u89C6\u9891\u5DE5\u5177",
      order: 60,
      entry: "\u89C6\u9891\u5361\u60AC\u6D6E\u5DE5\u5177 / \u89C6\u9891\u5DE5\u4F5C\u53F0",
      tools: ["\u9996\u5C3E\u5E27 / \u5168\u80FD\u53C2\u8003\u6A21\u5F0F"],
      uiOnly: true
    },
    { id: "video-toolkit:video-upscale", name: "\u89C6\u9891\u8D85\u5206\uFF08SeedVR2 / RelayVSR 2\xD7\uFF09", order: 61, uiOnly: true },
    { id: "video-toolkit:video-interpolate", name: "RIFE \u63D2\u5E27 2\xD7/3\xD7", order: 62, uiOnly: true },
    { id: "video-toolkit:video-character-swap", name: "H3 \u89D2\u8272\u66FF\u6362", order: 63, uiOnly: true }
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

// infinite-canvas/plugins/canvas/sdk/src/define-plugin.ts
function definePlugin(input) {
  return input;
}

// infinite-canvas/plugins/canvas/sdk/src/runtime.ts
function getRuntime() {
  const runtime = globalThis.InfiniteCanvasRuntime;
  if (!runtime) {
    throw new Error("[plugin-sdk] Infinite Canvas \u8FD0\u884C\u65F6\u672A\u5C31\u7EEA:\u8BF7\u5728\u753B\u5E03\u5BBF\u4E3B\u4E2D\u52A0\u8F7D\u672C\u63D2\u4EF6");
  }
  return runtime;
}
function getReact() {
  return getRuntime().React;
}
function getAntd() {
  return getRuntime().antd;
}
var useState = ((...args) => getReact().useState(...args));
var useEffect = ((...args) => getReact().useEffect(...args));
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

// infinite-canvas/plugins/canvas/generation-preview/src/index.tsx
function configStore() {
  return getRuntime().services.useConfigStore;
}
function PreviewOverlay({ ctx, image }) {
  const { t } = useTranslation();
  const store = configStore();
  const imageEnabled = store((state) => state.config.imagePreviewEnabled !== false);
  const videoEnabled = store((state) => state.config.videoPreviewEnabled !== false);
  const node = ctx.node;
  const freeCardType = node.metadata?.freeCard?.outputType;
  const enabled = node.type === "image" ? imageEnabled : node.type === "video" ? videoEnabled : node.type === "free-card" ? freeCardType === "video" ? videoEnabled : imageEnabled : false;
  if (!enabled) return null;
  let previewUrl;
  let previewMime;
  let step;
  let total;
  if (image) {
    if (image.status !== "loading" || !image.previewUrl) return null;
    previewUrl = image.previewUrl;
    previewMime = image.previewMime;
    step = image.previewStep;
    total = image.previewTotal;
  } else if (node.type === "image") {
    const images = node.metadata?.images || [];
    if (images.length > 1) {
      const primary = images.find((item) => item.id === node.metadata?.primaryImageId) || images[0];
      if (!primary || primary.status !== "loading" || !primary.previewUrl) return null;
      previewUrl = primary.previewUrl;
      previewMime = primary.previewMime;
      step = primary.previewStep;
      total = primary.previewTotal;
    } else if (node.metadata?.status === "loading" && node.metadata?.previewUrl) {
      previewUrl = String(node.metadata.previewUrl);
      previewMime = node.metadata.previewMime;
      step = node.metadata.previewStep;
      total = node.metadata.previewTotal;
    } else {
      const single = images[0];
      if (!single || single.status !== "loading" || !single.previewUrl) return null;
      previewUrl = single.previewUrl;
      previewMime = single.previewMime;
      step = single.previewStep;
      total = single.previewTotal;
    }
  } else {
    if (node.metadata?.status !== "loading" || !node.metadata?.previewUrl) return null;
    previewUrl = String(node.metadata.previewUrl);
    previewMime = node.metadata.previewMime;
    step = node.metadata.previewStep;
    total = node.metadata.previewTotal;
  }
  if (!previewUrl) return null;
  return /* @__PURE__ */ jsx(PreviewFrame, { t, url: previewUrl, mime: previewMime, step, total });
}
function PreviewFrame({ t, url, mime, step, total }) {
  const [loaded, setLoaded] = useState();
  useEffect(() => {
    let cancelled = false;
    const video = mime?.startsWith("video/") === true;
    if (video) {
      const probe2 = document.createElement("video");
      probe2.muted = true;
      probe2.playsInline = true;
      probe2.onloadeddata = () => {
        if (!cancelled) setLoaded({ url, video: true });
      };
      probe2.src = url;
      return () => {
        cancelled = true;
        probe2.removeAttribute("src");
        probe2.load();
      };
    }
    const probe = new Image();
    probe.onload = () => {
      if (!cancelled) setLoaded({ url, video: false });
    };
    probe.src = url;
    return () => {
      cancelled = true;
    };
  }, [url, mime]);
  if (!loaded) return null;
  return /* @__PURE__ */ jsxs("div", { className: "pointer-events-none absolute inset-0 z-[59] overflow-hidden rounded-[inherit] bg-black", children: [
    loaded.video ? /* @__PURE__ */ jsx(
      "video",
      {
        ref: (element) => {
          if (element && element.paused) void element.play().catch(() => void 0);
        },
        src: loaded.url,
        className: "pointer-events-none h-full w-full select-none object-contain",
        autoPlay: true,
        muted: true,
        loop: true,
        playsInline: true,
        draggable: false,
        onDragStart: (event) => event.preventDefault()
      },
      loaded.url
    ) : /* @__PURE__ */ jsx("img", { src: loaded.url, alt: "", className: "pointer-events-none h-full w-full select-none object-contain", draggable: false, onDragStart: (event) => event.preventDefault() }),
    /* @__PURE__ */ jsxs("div", { className: "pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-2.5 py-1 text-[10px] font-medium tracking-wider text-white backdrop-blur-sm", children: [
      t("canvas.node.generating"),
      step && total ? ` ${step}/${total}` : ""
    ] })
  ] });
}
function PreviewSettings(_props) {
  const { Switch } = getAntd();
  const store = configStore();
  const imageEnabled = store((state) => state.config.imagePreviewEnabled !== false);
  const videoEnabled = store((state) => state.config.videoPreviewEnabled !== false);
  const setImage = (checked) => store.getState().updateConfig("imagePreviewEnabled", checked);
  const setVideo = (checked) => store.getState().updateConfig("videoPreviewEnabled", checked);
  return /* @__PURE__ */ jsxs("div", { className: "space-y-4 text-sm", children: [
    /* @__PURE__ */ jsxs("div", { children: [
      /* @__PURE__ */ jsx("div", { className: "font-medium", children: "\u751F\u6210\u9884\u89C8" }),
      /* @__PURE__ */ jsx("p", { className: "mt-1 text-xs opacity-60", children: "\u9884\u89C8\u8282\u70B9\u7531\u7F51\u5173\u5728\u5BFC\u5165/\u6267\u884C\u5DE5\u4F5C\u6D41\u65F6\u6CE8\u5165\uFF0C\u672C\u5F00\u5173\u53EA\u63A7\u5236\u753B\u5E03\u662F\u5426\u8BF7\u6C42\u5E76\u663E\u793A\u91C7\u6837\u9884\u89C8\u3002" })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "flex items-center justify-between gap-4", children: [
      /* @__PURE__ */ jsxs("div", { children: [
        /* @__PURE__ */ jsx("div", { children: "\u56FE\u50CF\u91C7\u6837\u9884\u89C8" }),
        /* @__PURE__ */ jsx("div", { className: "text-xs opacity-55", children: "\u5173\u95ED\u540E\u4E0D\u8BF7\u6C42\u3001\u4E0D\u663E\u793A\u56FE\u50CF\u9884\u89C8\u3002" })
      ] }),
      /* @__PURE__ */ jsx(Switch, { checked: imageEnabled, onChange: setImage })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "flex items-center justify-between gap-4", children: [
      /* @__PURE__ */ jsxs("div", { children: [
        /* @__PURE__ */ jsx("div", { children: "\u89C6\u9891\u91C7\u6837\u9884\u89C8" }),
        /* @__PURE__ */ jsx("div", { className: "text-xs opacity-55", children: "\u5173\u95ED\u540E\u4E0D\u8BF7\u6C42\u3001\u4E0D\u663E\u793A\u89C6\u9891\u9884\u89C8\u3002" })
      ] }),
      /* @__PURE__ */ jsx(Switch, { checked: videoEnabled, onChange: setVideo })
    ] }),
    /* @__PURE__ */ jsxs("ul", { className: "list-disc space-y-1 pl-5 text-xs opacity-55", children: [
      /* @__PURE__ */ jsx("li", { children: "\u56FE\u50CF\u5DE5\u4F5C\u6D41\u4F7F\u7528\u5355\u5E27\u9884\u89C8\u8282\u70B9\u3002" }),
      /* @__PURE__ */ jsx("li", { children: "H3 \u89C6\u9891\u5DE5\u4F5C\u6D41\u4F7F\u7528\u89C6\u9891\u9884\u89C8\u53C2\u6570\u4E0E tiny VAE\u3002" }),
      /* @__PURE__ */ jsx("li", { children: "\u5DF2\u5305\u542B\u9884\u89C8\u8282\u70B9\u7684\u5DE5\u4F5C\u6D41\u4E0D\u4F1A\u91CD\u590D\u6CE8\u5165\u3002" })
    ] })
  ] });
}
var index_default = definePlugin({
  id: "generation-preview",
  name: "\u751F\u6210\u9884\u89C8",
  version: "1.1.0",
  description: "\u751F\u6210\u4E2D\u7684\u91C7\u6837\u9884\u89C8\uFF1A\u7F51\u5173\u6CE8\u5165\u9884\u89C8\u8282\u70B9\uFF0C\u753B\u5E03\u7531\u672C\u63D2\u4EF6\u663E\u793A\u5F53\u524D\u56FE\u7247/\u89C6\u9891\u69FD\u4F4D\u7684\u9884\u89C8\u3002",
  defaultEnabled: false,
  overlays: [
    {
      id: "generation-preview:node-preview",
      when: (node) => node.type === "image" || node.type === "video" || node.type === "free-card",
      Component: PreviewOverlay
    }
  ],
  settings: [
    {
      id: "generation-preview",
      title: "\u751F\u6210\u9884\u89C8",
      Component: PreviewSettings
    }
  ]
});
export {
  index_default as default
};

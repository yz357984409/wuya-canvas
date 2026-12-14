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
var useEffect = ((...args) => getReact().useEffect(...args));
var useMemo = ((...args) => getReact().useMemo(...args));
var useRef = ((...args) => getReact().useRef(...args));
var lucide = getRuntime().lucide;

// infinite-canvas/plugins/canvas/ink-go-panda/src/style.css
var style_default = `.ink-go-panda-screen {\r
    --ink-go-panda-ink: #1d1e1b;\r
    --ink-go-panda-paper: #f7f5ef;\r
    --ink-go-panda-line: #d8d4ca;\r
    --ink-go-panda-wash: #6f7269;\r
    position: absolute;\r
    inset: 0;\r
    overflow: hidden;\r
    pointer-events: none;\r
}\r
\r
html.dark .ink-go-panda-screen {\r
    --ink-go-panda-ink: #f1efe7;\r
    --ink-go-panda-paper: #171816;\r
    --ink-go-panda-line: #3b3d36;\r
    --ink-go-panda-wash: #b6b7af;\r
}\r
\r
.ink-go-panda-generation {\r
    --ink-go-panda-ink: #1d1e1b;\r
    --ink-go-panda-paper: #f7f5ef;\r
    pointer-events: none;\r
}\r
\r
html.dark .ink-go-panda-generation {\r
    --ink-go-panda-ink: #f1efe7;\r
    --ink-go-panda-paper: #171816;\r
}\r
\r
.ink-go-panda-taiji-rotor {\r
    transform-origin: 0 0;\r
    animation: ink-go-panda-spin 14s linear infinite;\r
}\r
\r
.ink-go-panda-taiji-orbit {\r
    fill: none;\r
    stroke: var(--ink-go-panda-ink);\r
    stroke-width: 0.8;\r
    stroke-dasharray: 3 7;\r
    opacity: 0.18;\r
}\r
\r
.ink-go-panda-taiji-ink {\r
    fill: var(--ink-go-panda-ink);\r
    opacity: 0.13;\r
}\r
\r
.ink-go-panda-taiji-paper {\r
    fill: var(--ink-go-panda-paper);\r
    stroke: var(--ink-go-panda-ink);\r
    stroke-width: 0.8;\r
    opacity: 0.32;\r
}\r
\r
.ink-go-panda-mascot {\r
    filter: drop-shadow(0 12px 20px rgba(0, 0, 0, 0.24));\r
    transform-origin: center bottom;\r
    animation: ink-go-panda-mascot-float 2.8s ease-in-out infinite;\r
}\r
\r
.ink-go-panda-paper {\r
    position: absolute;\r
    inset: 0;\r
    opacity: 0.42;\r
    mix-blend-mode: multiply;\r
    background-image:\r
        radial-gradient(circle at 8% 92%, rgba(72, 75, 68, 0.13), transparent 31%),\r
        radial-gradient(circle at 92% 8%, rgba(72, 75, 68, 0.10), transparent 29%),\r
        url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.82' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='.14'/%3E%3C/svg%3E");\r
}\r
\r
html.dark .ink-go-panda-paper {\r
    opacity: 0.2;\r
    mix-blend-mode: screen;\r
    background-image:\r
        radial-gradient(circle at 8% 92%, rgba(230, 229, 220, 0.08), transparent 31%),\r
        radial-gradient(circle at 92% 8%, rgba(230, 229, 220, 0.06), transparent 29%),\r
        url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.82' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='.1'/%3E%3C/svg%3E");\r
}\r
\r
.ink-go-panda-board {\r
    position: absolute;\r
    left: 28px;\r
    bottom: 28px;\r
    width: 148px;\r
    height: 148px;\r
    opacity: 0.075;\r
    fill: none;\r
    stroke: var(--ink-go-panda-ink);\r
    stroke-width: 0.8;\r
}\r
\r
html.dark .ink-go-panda-board {\r
    opacity: 0.06;\r
}\r
\r
.ink-go-panda-board-stone {\r
    stroke: none;\r
}\r
\r
.ink-go-panda-board-black {\r
    fill: var(--ink-go-panda-ink);\r
}\r
\r
.ink-go-panda-board-white {\r
    fill: var(--ink-go-panda-paper);\r
    stroke: var(--ink-go-panda-ink);\r
    stroke-width: 1;\r
}\r
\r
.ink-go-panda-progress-layer {\r
    position: absolute;\r
    inset: 0;\r
    width: 100%;\r
    height: 100%;\r
    overflow: visible;\r
}\r
\r
.ink-go-panda-progress-track,\r
.ink-go-panda-progress-aura,\r
.ink-go-panda-progress-line {\r
    fill: none;\r
    vector-effect: non-scaling-stroke;\r
}\r
\r
.ink-go-panda-progress-track {\r
    stroke: var(--ink-go-panda-line);\r
    stroke-width: 1;\r
    opacity: 0.48;\r
}\r
\r
.ink-go-panda-progress-aura {\r
    stroke: var(--ink-go-panda-ink);\r
    stroke-width: 8;\r
    stroke-linecap: round;\r
    opacity: 0.07;\r
    filter: blur(3px);\r
}\r
\r
.ink-go-panda-progress-line {\r
    stroke: var(--ink-go-panda-ink);\r
    stroke-width: 1.6;\r
    stroke-linecap: round;\r
    opacity: 0.9;\r
    transition: stroke-dasharray 320ms cubic-bezier(0.22, 0.61, 0.36, 1);\r
}\r
\r
.ink-go-panda-progress-layer g[data-indeterminate="true"] .ink-go-panda-progress-line,\r
.ink-go-panda-progress-layer g:has(.ink-go-panda-progress-line[stroke-dasharray="14 86"]) .ink-go-panda-progress-line {\r
    animation: ink-go-panda-dash 1.8s linear infinite;\r
}\r
\r
.ink-go-panda-bead-ink {\r
    fill: var(--ink-go-panda-ink);\r
}\r
\r
.ink-go-panda-bead-paper {\r
    fill: var(--ink-go-panda-paper);\r
    stroke: var(--ink-go-panda-ink);\r
    stroke-width: 1;\r
}\r
\r
.ink-go-panda-bead-head,\r
.ink-go-panda-bead-tail {\r
    transition: transform 320ms cubic-bezier(0.22, 0.61, 0.36, 1);\r
}\r
\r
.ink-go-panda-flow-edge {\r
    animation: ink-go-panda-breathe 3.3s ease-in-out infinite;\r
}\r
\r
.ink-go-panda-trail {\r
    stroke: var(--ink-go-panda-ink);\r
    stroke-width: 5;\r
    opacity: 0.14;\r
    filter: blur(2px);\r
    vector-effect: non-scaling-stroke;\r
}\r
\r
.ink-go-panda-particle {\r
    fill: var(--ink-go-panda-ink);\r
    opacity: 0;\r
}\r
\r
.ink-go-panda-head-halo {\r
    filter: blur(5px);\r
}\r
\r
.ink-go-panda-head-core {\r
    fill: var(--ink-go-panda-ink);\r
    stroke: var(--ink-go-panda-paper);\r
    stroke-width: 1.2;\r
}\r
\r
.ink-go-panda-head-dot {\r
    fill: var(--ink-go-panda-paper);\r
}\r
\r
@keyframes ink-go-panda-breathe {\r
    0%, 100% { opacity: 0.68; }\r
    50% { opacity: 1; }\r
}\r
\r
@keyframes ink-go-panda-dash {\r
    from { stroke-dashoffset: 0; }\r
    to { stroke-dashoffset: -100; }\r
}\r
\r
@keyframes ink-go-panda-spin {\r
    from { transform: rotate(0deg); }\r
    to { transform: rotate(360deg); }\r
}\r
\r
@keyframes ink-go-panda-mascot-float {\r
    0%, 100% { transform: translateY(0) rotate(-0.2deg); }\r
    50% { transform: translateY(-3px) rotate(0.25deg); }\r
}\r
\r
[data-card-skin="ink-go-panda"] {\r
    --ink-go-panda-card-ink: #1d1e1b;\r
    --ink-go-panda-card-paper: #f7f5ef;\r
    --ink-go-panda-card-line: #d8d4ca;\r
    --ink-go-panda-card-wash: rgba(72, 75, 68, 0.12);\r
}\r
\r
html.dark [data-card-skin="ink-go-panda"] {\r
    --ink-go-panda-card-ink: #f1efe7;\r
    --ink-go-panda-card-paper: #191a17;\r
    --ink-go-panda-card-line: #3b3d36;\r
    --ink-go-panda-card-wash: rgba(230, 229, 220, 0.08);\r
}\r
\r
[data-card-skin="ink-go-panda"].node-element {\r
    border-radius: 20px !important;\r
    border-width: 1px !important;\r
}\r
\r
[data-card-skin="ink-go-panda"].node-element::before {\r
    content: "";\r
    position: absolute;\r
    inset: 0;\r
    z-index: 0;\r
    border-radius: inherit;\r
    pointer-events: none;\r
    background:\r
        radial-gradient(circle at 0% 0%, var(--ink-go-panda-card-wash), transparent 58%),\r
        radial-gradient(circle at 100% 100%, var(--ink-go-panda-card-wash), transparent 62%);\r
}\r
\r
[data-card-skin="ink-go-panda"] .plugin-skin-art {\r
    height: 88% !important;\r
    max-width: 74% !important;\r
    bottom: -6% !important;\r
    filter: drop-shadow(0 10px 18px rgba(0, 0, 0, 0.18));\r
    transition: opacity 280ms ease, transform 280ms ease;\r
}\r
\r
[data-card-skin="ink-go-panda"] .plugin-skin-art-idle {\r
    opacity: 1;\r
}\r
\r
[data-card-skin="ink-go-panda"] .plugin-skin-art-busy {\r
    opacity: 0;\r
}\r
\r
[data-card-skin="ink-go-panda"][data-generating="true"] .plugin-skin-art-idle {\r
    opacity: 0;\r
}\r
\r
[data-card-skin="ink-go-panda"][data-generating="true"] .plugin-skin-art-busy {\r
    opacity: 1;\r
    animation: ink-go-panda-brush 1.8s ease-in-out infinite;\r
}\r
\r
[data-card-skin="ink-go-panda"] .plugin-skin-copy {\r
    width: 42% !important;\r
}\r
\r
[data-card-skin="ink-go-panda"] .plugin-skin-tagline {\r
    font-family: "Noto Serif SC", "Source Han Serif SC", "Songti SC", SimSun, serif !important;\r
    letter-spacing: 0.08em !important;\r
    text-shadow: none !important;\r
}\r
\r
[data-card-skin="ink-go-panda"] .plugin-skin-subtitle {\r
    font-family: "Noto Serif SC", "Source Han Serif SC", "Songti SC", SimSun, serif !important;\r
    letter-spacing: 0.28em !important;\r
}\r
\r
[data-card-skin="ink-go-panda"] .plugin-skin-stars {\r
    display: none !important;\r
}\r
\r
[data-card-skin="ink-go-panda"] [data-testid="canvas-node-progress-ring"] {\r
    display: none !important;\r
}\r
\r
[data-card-skin="ink-go-panda"][style*="box-shadow"] {\r
    border-color: var(--ink-go-panda-card-ink) !important;\r
    box-shadow: 0 0 0 1px var(--ink-go-panda-card-ink) !important;\r
}\r
\r
[data-card-skin="ink-go-panda"] svg[style*="47, 128, 255"] {\r
    color: var(--ink-go-panda-card-ink) !important;\r
}\r
\r
img[src$="/ink-go-panda/assets/idle.webp"],\r
img[src$="/ink-go-panda/assets/busy.webp"] {\r
    filter: drop-shadow(0 10px 18px rgba(0, 0, 0, 0.22));\r
}\r
\r
@keyframes ink-go-panda-brush {\r
    0%, 100% { transform: translate3d(0, 0, 0) rotate(-0.25deg); }\r
    50% { transform: translate3d(0, -1.5px, 0) rotate(0.35deg); }\r
}\r
\r
@media (prefers-reduced-motion: reduce) {\r
    .ink-go-panda-flow-edge,\r
    .ink-go-panda-taiji-rotor,\r
    .ink-go-panda-mascot,\r
    [data-card-skin="ink-go-panda"][data-generating="true"] .plugin-skin-art-busy,\r
    .ink-go-panda-progress-layer .ink-go-panda-progress-line {\r
        animation: none !important;\r
    }\r
}\r
`;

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

// infinite-canvas/plugins/canvas/ink-go-panda/src/index.tsx
var id = "ink-go-panda";
var name = "\u58A8\u67B0 \xB7 \u718A\u732B\u5A18";
var version = "1.0.0";
var defaultEnabled = true;
var inject = ["canvas"];
var ASSET_ROOT = `/plugins/${id}/assets`;
var FLOW_DURATION = 2.4;
var DRAIN_DURATION = 0.65;
var PAUSE_DURATION = 0.25;
var CYCLE_DURATION = FLOW_DURATION + DRAIN_DURATION + PAUSE_DURATION;
var EDGE_INTERVAL = CYCLE_DURATION;
var TAIL_LENGTH = 0.58;
var END_SPEED_MULTIPLIER = 2.8;
var PARTICLES = 10;
var MAX_ACTIVE_EDGES = 16;
function activeEdges(snapshot) {
  const generating = new Set(snapshot.nodes.filter((node) => node.metadata?.status === "loading").map((node) => node.id));
  if (!generating.size) return [];
  const nodeMap = new Map(snapshot.nodes.map((node) => [node.id, node]));
  const edges = [];
  for (const connection of snapshot.connections) {
    if (!generating.has(connection.toNodeId)) continue;
    const from = nodeMap.get(connection.fromNodeId);
    const to = nodeMap.get(connection.toNodeId);
    if (from && to) edges.push({ id: connection.id, from, to });
  }
  return edges.slice(0, MAX_ACTIVE_EDGES);
}
function edgeDepths(edges) {
  const incoming = /* @__PURE__ */ new Map();
  for (const edge of edges) {
    const list = incoming.get(edge.toNodeId) || [];
    list.push(edge);
    incoming.set(edge.toNodeId, list);
  }
  const cache = /* @__PURE__ */ new Map();
  const visiting = /* @__PURE__ */ new Set();
  const depth = (edge) => {
    const cached = cache.get(edge.id);
    if (cached !== void 0) return cached;
    if (visiting.has(edge.id)) return 0;
    visiting.add(edge.id);
    const parents = (incoming.get(edge.fromNodeId) || []).filter((candidate) => candidate.id !== edge.id);
    const value = (parents.length ? Math.max(...parents.map((candidate) => depth(candidate))) : -1) + 1;
    visiting.delete(edge.id);
    cache.set(edge.id, value);
    return value;
  };
  return new Map(edges.map((edge) => [edge.id, depth(edge)]));
}
function geometryFor(edge, delay) {
  const start = { x: edge.from.position.x + edge.from.width, y: edge.from.position.y + edge.from.height / 2 };
  const end = { x: edge.to.position.x, y: edge.to.position.y + edge.to.height / 2 };
  const curvature = Math.max(Math.abs(end.x - start.x) * 0.5, 50);
  return {
    edge,
    start,
    c1: { x: start.x + curvature, y: start.y },
    c2: { x: end.x - curvature, y: end.y },
    end,
    delay
  };
}
function phaseAt(local) {
  const u = (local / FLOW_DURATION % 1 + 1) % 1;
  const startSpeed = 0.5 + 1 / (END_SPEED_MULTIPLIER + 1);
  const firstDuration = 0.5 / startSpeed;
  if (u <= firstDuration) return startSpeed * u;
  const secondDuration = 1 - firstDuration;
  const elapsed = u - firstDuration;
  const acceleration = startSpeed * (END_SPEED_MULTIPLIER - 1) / secondDuration;
  return 0.5 + startSpeed * elapsed + 0.5 * acceleration * elapsed * elapsed;
}
function cubicAt(geometry, t) {
  const inv = 1 - t;
  return {
    x: inv * inv * inv * geometry.start.x + 3 * inv * inv * t * geometry.c1.x + 3 * inv * t * t * geometry.c2.x + t * t * t * geometry.end.x,
    y: inv * inv * inv * geometry.start.y + 3 * inv * inv * t * geometry.c1.y + 3 * inv * t * t * geometry.c2.y + t * t * t * geometry.end.y
  };
}
function partialPath(geometry, from, to) {
  const samples = 28;
  let d = "";
  for (let index = 0; index <= samples; index += 1) {
    const t = from + (to - from) * (index / samples);
    const point = cubicAt(geometry, t);
    d += `${index ? "L" : "M"} ${point.x.toFixed(2)} ${point.y.toFixed(2)} `;
  }
  return d;
}
function hashString(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  return hash >>> 0;
}
function seedFor(edgeId) {
  let seed = hashString(edgeId);
  const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  return Array.from({ length: PARTICLES }, () => ({
    u: 0.04 + random() * 0.96,
    jitter: (random() - 0.5) * 7,
    radius: 0.7 + random() * 1.8,
    opacity: 0.25 + random() * 0.55
  }));
}
function InkConnectionFlow({ snapshot }) {
  const edges = useMemo(() => activeEdges(snapshot), [snapshot.nodes, snapshot.connections]);
  const geometries = useMemo(() => {
    const depths = edgeDepths(edges);
    return edges.map((edge) => geometryFor(edge, (depths.get(edge.id) || 0) * EDGE_INTERVAL));
  }, [edges]);
  const seeds = useMemo(() => new Map(geometries.map((geometry) => [geometry.edge.id, seedFor(geometry.edge.id)])), [geometries]);
  const layers = useRef(/* @__PURE__ */ new Map());
  const setLayer = (edgeId, key, index = 0) => (element) => {
    const current = layers.current.get(edgeId) || { trail: null, halo: null, core: null, dot: null, particles: [] };
    if (key === "particles") current.particles[index] = element;
    else current[key] = element;
    layers.current.set(edgeId, current);
  };
  useEffect(() => {
    if (snapshot.cardSkin !== id || !geometries.length || document.visibilityState !== "visible") return;
    const started = performance.now();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    const paint = (now, staticPhase) => {
      const elapsed = (now - started) / 1e3;
      for (const geometry of geometries) {
        const refs = layers.current.get(geometry.edge.id);
        const edgeSeeds = seeds.get(geometry.edge.id);
        if (!refs || !edgeSeeds) continue;
        const local = staticPhase !== void 0 ? geometry.delay + staticPhase * CYCLE_DURATION : elapsed - geometry.delay;
        const cycle = local >= 0 ? local % CYCLE_DURATION : -1;
        let visible = false;
        let p = 0;
        let tailStart = 0;
        let headOpacity = 0;
        let drain = 0;
        if (cycle >= 0 && cycle < FLOW_DURATION) {
          visible = true;
          p = phaseAt(cycle);
          tailStart = Math.max(0, p - TAIL_LENGTH);
          headOpacity = 1;
        } else if (cycle >= FLOW_DURATION && cycle < FLOW_DURATION + DRAIN_DURATION) {
          visible = true;
          drain = (cycle - FLOW_DURATION) / DRAIN_DURATION;
          p = 1;
          tailStart = drain;
          headOpacity = 1 - drain;
        }
        const head = cubicAt(geometry, p);
        refs.trail?.setAttribute("d", visible && p > tailStart ? partialPath(geometry, tailStart, p) : "");
        refs.halo?.setAttribute("cx", String(head.x));
        refs.halo?.setAttribute("cy", String(head.y));
        refs.halo?.setAttribute("opacity", String(headOpacity * 0.12));
        refs.core?.setAttribute("cx", String(head.x));
        refs.core?.setAttribute("cy", String(head.y));
        refs.core?.setAttribute("opacity", String(headOpacity));
        refs.dot?.setAttribute("cx", String(head.x - 1.2));
        refs.dot?.setAttribute("cy", String(head.y - 1.2));
        refs.dot?.setAttribute("opacity", String(headOpacity * 0.9));
        edgeSeeds.forEach((seed, index) => {
          const element = refs.particles[index];
          if (!element) return;
          const t = p - seed.u * TAIL_LENGTH;
          if (!visible || t < 0 || t < tailStart) {
            element.setAttribute("opacity", "0");
            return;
          }
          const point = cubicAt(geometry, t);
          element.setAttribute("cx", String(point.x + seed.jitter));
          element.setAttribute("cy", String(point.y - seed.jitter * 0.6));
          element.setAttribute("opacity", String(Math.max(0, seed.opacity * (1 - drain * 0.7))));
        });
      }
      if (staticPhase === void 0) frame = requestAnimationFrame((next) => paint(next));
    };
    paint(started, reduced ? 0.72 : void 0);
    return () => cancelAnimationFrame(frame);
  }, [snapshot.cardSkin, geometries, seeds]);
  if (snapshot.cardSkin !== id || !geometries.length) return null;
  return /* @__PURE__ */ jsxs("g", { className: "ink-go-panda-flow", "aria-hidden": "true", children: [
    /* @__PURE__ */ jsx("defs", { children: /* @__PURE__ */ jsxs("radialGradient", { id: "ink-go-panda-head-glow", children: [
      /* @__PURE__ */ jsx("stop", { offset: "0%", stopColor: "var(--ink-go-panda-paper)", stopOpacity: "0.95" }),
      /* @__PURE__ */ jsx("stop", { offset: "34%", stopColor: "var(--ink-go-panda-ink)", stopOpacity: "0.82" }),
      /* @__PURE__ */ jsx("stop", { offset: "100%", stopColor: "var(--ink-go-panda-ink)", stopOpacity: "0" })
    ] }) }),
    geometries.map((geometry) => /* @__PURE__ */ jsxs("g", { className: "ink-go-panda-flow-edge", style: { animationDelay: `${geometry.delay}s` }, children: [
      /* @__PURE__ */ jsx("path", { ref: setLayer(geometry.edge.id, "trail"), className: "ink-go-panda-trail", fill: "none", strokeLinecap: "round" }),
      Array.from({ length: PARTICLES }).map((_, index) => /* @__PURE__ */ jsx("circle", { ref: setLayer(geometry.edge.id, "particles", index), className: "ink-go-panda-particle", r: seeds.get(geometry.edge.id)?.[index].radius || 1, opacity: 0 }, index)),
      /* @__PURE__ */ jsx("circle", { ref: setLayer(geometry.edge.id, "halo"), className: "ink-go-panda-head-halo", r: 22, fill: "url(#ink-go-panda-head-glow)", opacity: 0 }),
      /* @__PURE__ */ jsx("circle", { ref: setLayer(geometry.edge.id, "core"), className: "ink-go-panda-head-core", r: 5.2, opacity: 0 }),
      /* @__PURE__ */ jsx("circle", { ref: setLayer(geometry.edge.id, "dot"), className: "ink-go-panda-head-dot", r: 1.7, opacity: 0 })
    ] }, geometry.edge.id))
  ] });
}
function roundedRectPath(x, y, width, height, radius) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  return `M ${x + r} ${y} H ${x + width - r} Q ${x + width} ${y} ${x + width} ${y + r} V ${y + height - r} Q ${x + width} ${y + height} ${x + width - r} ${y + height} H ${x + r} Q ${x} ${y + height} ${x} ${y + height - r} V ${y + r} Q ${x} ${y} ${x + r} ${y} Z`;
}
function pointOnRoundedRect(x, y, width, height, radius, ratio) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  const straightX = Math.max(0, width - 2 * r);
  const straightY = Math.max(0, height - 2 * r);
  const arc = Math.PI * r / 2;
  const lengths = [straightX, arc, straightY, arc, straightX, arc, straightY, arc];
  const total = lengths.reduce((sum, value) => sum + value, 0) || 1;
  let distance = (ratio % 1 + 1) % 1 * total;
  for (let index = 0; index < lengths.length; index += 1) {
    if (distance <= lengths[index]) {
      const t = lengths[index] ? distance / lengths[index] : 0;
      if (index === 0) return { x: x + r + straightX * t, y };
      if (index === 1) return { x: x + width - r + r * Math.sin(t * Math.PI / 2), y: y + r - r * Math.cos(t * Math.PI / 2) };
      if (index === 2) return { x: x + width, y: y + r + straightY * t };
      if (index === 3) return { x: x + width - r + r * Math.cos(t * Math.PI / 2), y: y + height - r + r * Math.sin(t * Math.PI / 2) };
      if (index === 4) return { x: x + width - r - straightX * t, y: y + height };
      if (index === 5) return { x: x + r - r * Math.sin(t * Math.PI / 2), y: y + height - r + r * Math.cos(t * Math.PI / 2) };
      if (index === 6) return { x, y: y + height - r - straightY * t };
      return { x: x + r - r * Math.cos(t * Math.PI / 2), y: y + r - r * Math.sin(t * Math.PI / 2) };
    }
    distance -= lengths[index];
  }
  return { x: x + r, y };
}
function InkProgressRing({ node, viewport }) {
  const progress = node.metadata?.stepProgress;
  const loading = node.metadata?.status === "loading";
  if (!loading && !(progress && progress.total > 0 && !progress.complete)) return null;
  const x = viewport.x + node.position.x * viewport.k - 4;
  const y = viewport.y + node.position.y * viewport.k - 4;
  const width = node.width * viewport.k + 8;
  const height = node.height * viewport.k + 8;
  const radius = Math.max(10, Math.min(26 * viewport.k, width / 2, height / 2));
  const path = roundedRectPath(x, y, width, height, radius);
  const indeterminate = !progress || progress.total <= 0 || progress.step <= 0;
  const ratio = progress?.complete ? 1 : progress && progress.total > 0 ? Math.min(1, Math.max(0, progress.step / progress.total)) : 0;
  const head = pointOnRoundedRect(x, y, width, height, radius, ratio);
  const tail = pointOnRoundedRect(x, y, width, height, radius, Math.max(0, ratio - 0.075));
  return /* @__PURE__ */ jsxs("g", { "data-testid": "ink-go-panda-progress", "data-node-id": node.id, children: [
    /* @__PURE__ */ jsx("path", { d: path, className: "ink-go-panda-progress-track", pathLength: 100 }),
    /* @__PURE__ */ jsx("path", { d: path, className: "ink-go-panda-progress-aura", pathLength: 100, strokeDasharray: indeterminate ? "14 86" : `${ratio * 100} 100` }),
    /* @__PURE__ */ jsx("path", { d: path, className: "ink-go-panda-progress-line", pathLength: 100, strokeDasharray: indeterminate ? "14 86" : `${ratio * 100} 100` }),
    !indeterminate && ratio > 0 ? /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsxs("g", { transform: `translate(${tail.x} ${tail.y})`, className: "ink-go-panda-bead-tail", children: [
        /* @__PURE__ */ jsx("circle", { r: 4.2, className: "ink-go-panda-bead-paper" }),
        /* @__PURE__ */ jsx("circle", { cx: -1, cy: -1, r: 1.25, className: "ink-go-panda-bead-ink" })
      ] }),
      /* @__PURE__ */ jsxs("g", { transform: `translate(${head.x} ${head.y})`, className: "ink-go-panda-bead-head", children: [
        /* @__PURE__ */ jsx("circle", { r: 4.8, className: "ink-go-panda-bead-ink" }),
        /* @__PURE__ */ jsx("circle", { cx: 1.1, cy: 1.1, r: 1.35, className: "ink-go-panda-bead-paper" })
      ] })
    ] }) : null
  ] });
}
function InkGenerationOverlay({ snapshot }) {
  const activeNodes = useMemo(
    () => snapshot.nodes.filter((node) => node.metadata?.status === "loading" || node.metadata?.stepProgress && node.metadata.stepProgress.total > 0 && !node.metadata.stepProgress.complete),
    [snapshot.nodes]
  );
  if (snapshot.cardSkin !== id || !activeNodes.length) return null;
  const viewportWidth = typeof window === "undefined" ? 1280 : window.innerWidth;
  return /* @__PURE__ */ jsxs("g", { className: "ink-go-panda-generation", "aria-hidden": "true", children: [
    /* @__PURE__ */ jsx("defs", { children: /* @__PURE__ */ jsx("filter", { id: "ink-go-panda-soft", x: "-60%", y: "-60%", width: "220%", height: "220%", children: /* @__PURE__ */ jsx("feGaussianBlur", { stdDeviation: "1.4" }) }) }),
    activeNodes.map((node) => {
      const cx = node.position.x + node.width / 2;
      const cy = node.position.y + node.height / 2;
      const radius = Math.max(node.width, node.height) * 0.64 + 30;
      const mascotWidth = 170;
      const mascotHeight = 220;
      const rightScreen = snapshot.viewport.x + (node.position.x + node.width + 24 + mascotWidth) * snapshot.viewport.k;
      const side = rightScreen < viewportWidth - 16 ? 1 : -1;
      const mx = side === 1 ? node.position.x + node.width + 24 : node.position.x - 24 - mascotWidth;
      const my = node.position.y + node.height - mascotHeight + 12;
      return /* @__PURE__ */ jsxs("g", { "data-ink-go-panda-node": node.id, children: [
        /* @__PURE__ */ jsx("g", { transform: `translate(${cx} ${cy}) scale(${radius / 52})`, children: /* @__PURE__ */ jsxs("g", { className: "ink-go-panda-taiji-rotor", filter: "url(#ink-go-panda-soft)", children: [
          /* @__PURE__ */ jsx("circle", { r: "58", className: "ink-go-panda-taiji-orbit" }),
          /* @__PURE__ */ jsx("path", { d: "M 0 -52 A 52 52 0 0 1 0 52 A 26 26 0 0 1 0 0 A 26 26 0 0 0 0 52 Z", className: "ink-go-panda-taiji-ink" }),
          /* @__PURE__ */ jsx("circle", { cy: "-26", r: "6", className: "ink-go-panda-taiji-paper" }),
          /* @__PURE__ */ jsx("circle", { cy: "26", r: "6", className: "ink-go-panda-taiji-ink" })
        ] }) }),
        /* @__PURE__ */ jsx(
          "image",
          {
            href: `${ASSET_ROOT}/busy.webp`,
            x: mx,
            y: my,
            width: mascotWidth,
            height: mascotHeight,
            preserveAspectRatio: "xMidYMax meet",
            className: "ink-go-panda-mascot"
          }
        )
      ] }, node.id);
    })
  ] });
}
function InkScreenOverlay({ snapshot }) {
  const activeNodes = useMemo(
    () => snapshot.nodes.filter((node) => node.metadata?.status === "loading" || node.metadata?.stepProgress && node.metadata.stepProgress.total > 0 && !node.metadata.stepProgress.complete),
    [snapshot.nodes]
  );
  if (snapshot.cardSkin !== id) return null;
  return /* @__PURE__ */ jsxs("div", { className: "ink-go-panda-screen", "aria-hidden": "true", children: [
    /* @__PURE__ */ jsx("div", { className: "ink-go-panda-paper" }),
    /* @__PURE__ */ jsxs("svg", { className: "ink-go-panda-board", viewBox: "0 0 180 180", children: [
      Array.from({ length: 7 }, (_, index) => /* @__PURE__ */ jsxs("g", { children: [
        /* @__PURE__ */ jsx("path", { d: `M 18 ${18 + index * 24} H 162` }),
        /* @__PURE__ */ jsx("path", { d: `M ${18 + index * 24} 18 V 162` })
      ] }, index)),
      /* @__PURE__ */ jsx("circle", { cx: "66", cy: "42", r: "7", className: "ink-go-panda-board-stone ink-go-panda-board-black" }),
      /* @__PURE__ */ jsx("circle", { cx: "90", cy: "66", r: "7", className: "ink-go-panda-board-stone ink-go-panda-board-white" }),
      /* @__PURE__ */ jsx("circle", { cx: "114", cy: "42", r: "7", className: "ink-go-panda-board-stone ink-go-panda-board-black" }),
      /* @__PURE__ */ jsx("circle", { cx: "90", cy: "114", r: "7", className: "ink-go-panda-board-stone ink-go-panda-board-white" }),
      /* @__PURE__ */ jsx("circle", { cx: "138", cy: "90", r: "7", className: "ink-go-panda-board-stone ink-go-panda-board-black" })
    ] }),
    /* @__PURE__ */ jsx("svg", { className: "ink-go-panda-progress-layer", children: activeNodes.map((node) => /* @__PURE__ */ jsx(InkProgressRing, { node, viewport: snapshot.viewport }, node.id)) })
  ] });
}
function apply(ctx) {
  ctx.effect(() => ctx.canvas.i18n.addResourceBundle("translation", { inkGoPanda: { pet: "\u718A\u732B\u5A18" } }));
  ctx.effect(() => ctx.canvas.skins.register({
    id,
    name,
    description: "\u5BA3\u7EB8\u7559\u767D\u3001\u6C34\u58A8\u6655\u67D3\uFF1B\u76D8\u819D\u6267\u7B14\u7684\u718A\u732B\u5A18\uFF0C\u642D\u914D\u4E94\u5B50\u68CB\u4E0E\u592A\u6781\u5143\u7D20\u3002",
    preview: `${ASSET_ROOT}/idle.webp`,
    background: {
      light: "radial-gradient(circle at 12% 88%, rgba(72,75,68,.10), transparent 34%), radial-gradient(circle at 88% 10%, rgba(72,75,68,.08), transparent 30%), #f4f1e9",
      dark: "radial-gradient(circle at 12% 88%, rgba(230,229,220,.07), transparent 34%), radial-gradient(circle at 88% 10%, rgba(230,229,220,.05), transparent 30%), #20211d"
    },
    node: {
      light: { label: "#3c3d38", fill: "#f4f1e9", panel: "#fbf9f3", stroke: "#d8d4ca", activeStroke: "#1d1e1b", placeholder: "#8a8c84", text: "#1d1e1b", muted: "#62655e", faint: "#9a9c95" },
      dark: { label: "#d8d6cd", fill: "#20211d", panel: "#191a17", stroke: "#3b3d36", activeStroke: "#f1efe7", placeholder: "#8f9189", text: "#f1efe7", muted: "#b6b7af", faint: "#777a72" }
    },
    toolbar: {
      light: { panel: "rgba(251,249,243,.96)", border: "#d8d4ca", item: "#3c3d38", itemHover: "rgba(29,30,27,.06)", activeBg: "rgba(29,30,27,.10)", activeText: "#1d1e1b" },
      dark: { panel: "rgba(25,26,23,.96)", border: "#3b3d36", item: "#d8d6cd", itemHover: "rgba(241,239,231,.07)", activeBg: "rgba(241,239,231,.12)", activeText: "#f1efe7" }
    },
    art: {
      idle: `${ASSET_ROOT}/idle.webp`,
      busy: `${ASSET_ROOT}/busy.webp`,
      tagline: "\u9759\u5FC3\uFF0C\u6210\u753B\u3002",
      subtitle: "\u58A8\u67B0",
      side: "right",
      textLight: "#1d1e1b",
      textDark: "#f1efe7",
      accentLight: "rgba(29,30,27,.62)",
      accentDark: "rgba(241,239,231,.62)"
    },
    pet: { idle: `${ASSET_ROOT}/idle.webp`, busy: `${ASSET_ROOT}/busy.webp`, label: "inkGoPanda.pet" },
    css: style_default
  }));
  ctx.effect(() => ctx.canvas.canvasOverlays.register({ id: "ink-go-panda-screen", layer: "screen", Component: InkScreenOverlay }));
  ctx.effect(() => ctx.canvas.canvasOverlays.register({ id: "ink-go-panda-generation", layer: "connections", Component: InkGenerationOverlay }));
  ctx.effect(() => ctx.canvas.canvasOverlays.register({ id: "ink-go-panda-flow", layer: "connections", Component: InkConnectionFlow }));
}
export {
  apply,
  defaultEnabled,
  id,
  inject,
  name,
  version
};

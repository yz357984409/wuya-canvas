// infinite-canvas/plugins/lantern-abyss/plugin.js  (plain JS ESM; no JSX)
// 免费「同款」卡片皮肤：深海提灯配色（复刻内置付费皮肤 fish 的色调/渐变/辉光）。
// 通过官方插件扩展点 ctx.canvas.skins.register 注册，不修改核心 bundle，
// 也不进入密码表 mEe —— 因此默认即可用，无需解锁密码。
// 生效：把 "/plugins/lantern-abyss.js" 加入 web/dist/plugins/index.json，刷新画布，
// 出现在「设置 → 卡片皮肤」列表，选中即套用。

var plugin_default = {
  id: "lantern-abyss",
  name: "深海提灯·免费版",
  version: "1.0.0",
  kind: "skin",
  apiVersion: 1,
  defaultEnabled: true,
  description: "免费同款皮肤：深海提灯的青蓝冷调卡片底色、渐变背景与连线流光，复刻内置「提灯水母娘」的观感，无需解锁密码。",
  permissions: { network: "none", secrets: "none", storage: "none", fs: "none" },
};

var id = plugin_default.id;
var name = plugin_default.name;
var version = plugin_default.version;
var description = plugin_default.description;
var defaultEnabled = plugin_default.defaultEnabled;
var inject = ["canvas"];

// 皮肤定义（字段与宿主 fEe/N0t 读取的插件 definition 对齐）
var SKIN = {
  id: id,
  name: name,
  description: description,
  // 背景渐变（对应 N0t 里 fish 的深海渐变）
  background: {
    light: "linear-gradient(145deg, #e7f4ff 0%, #d7e9f7 55%, #c7e0f2 100%)",
    dark: "linear-gradient(145deg, #071521 0%, #0b2438 52%, #103a59 100%)",
  },
  // 节点卡片配色（复刻 M0t.fish 的 light/dark 色 token）
  node: {
    light: {
      label: "#345a75",
      fill: "#d7e9f7",
      panel: "#f2f9ff",
      stroke: "#a9cce6",
      activeStroke: "#0a2236",
      placeholder: "#7fa9c7",
      text: "#0a2236",
      muted: "#5b7f98",
      faint: "#8fb2c8",
    },
    dark: {
      label: "#a9d6f5",
      fill: "#0b2438",
      panel: "#071521",
      stroke: "#1d4f73",
      activeStroke: "#eaf7ff",
      placeholder: "#7fa9c7",
      text: "#eaf7ff",
      muted: "#8bb9d8",
      faint: "#5b87a6",
    },
  },
  // 工具栏配色（冷调，贴合深海主题）
  toolbar: {
    light: {
      panel: "rgba(242,249,255,.96)",
      border: "#a9cce6",
      item: "#345a75",
      itemHover: "rgba(10,34,54,.06)",
      activeBg: "rgba(10,34,54,.12)",
      activeText: "#0a2236",
    },
    dark: {
      panel: "rgba(7,21,33,.96)",
      border: "#1d4f73",
      item: "#a9d6f5",
      itemHover: "rgba(234,247,255,.07)",
      activeBg: "rgba(234,247,255,.12)",
      activeText: "#eaf7ff",
    },
  },
  // 连线流光强调色（复刻 O0t.fish 的青色提灯光）
  connectionFlow: {
    color: "#6bdcff",
    core: "#d8f8ff",
  },
  // 生成中角色动效：复用核心内置的提灯娘两张图（/skins/lantern-guard-*.png）。
  // 核心对「带 art 的插件皮肤」会渲染 .plugin-skin-art-idle / .plugin-skin-art-busy，
  // 动画由下面的 css 提供（与付费 fish 的观感一致）。
  art: {
    idle: "/skins/lantern-guard-idle.png",
    busy: "/skins/lantern-guard-raise.png",
    side: "right",
  },
  css: [
    '[data-card-skin="lantern-abyss"] .plugin-skin-art{height:82%!important;max-width:62%!important;bottom:-4%!important;filter:drop-shadow(0 10px 26px rgba(8,10,40,.55));transition:opacity 280ms ease,transform 280ms ease}',
    '[data-card-skin="lantern-abyss"] .plugin-skin-art-idle{opacity:1}',
    '[data-card-skin="lantern-abyss"] .plugin-skin-art-busy{opacity:0!important}',
    '[data-card-skin="lantern-abyss"][data-generating="true"] .plugin-skin-art-idle{opacity:0}',
    '[data-card-skin="lantern-abyss"][data-generating="true"] .plugin-skin-art-busy{opacity:1!important;animation:lantern-abyss-raise 2.2s ease-in-out infinite}',
    '@keyframes lantern-abyss-raise{0%,100%{transform:translateY(0)}50%{transform:translateY(-9px)}}',
  ].join("\n"),
};

function apply(ctx) {
  try {
    var skins = ctx && ctx.canvas && ctx.canvas.skins;
    if (!skins || typeof skins.register !== "function") return;
    ctx.effect(function () {
      return skins.register(SKIN);
    });
  } catch (e) {
    console.warn("[lantern-abyss] apply failed:", e);
  }
}

export { apply, defaultEnabled, description, id, inject, name, version };

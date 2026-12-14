// infinite-canvas/plugins/drama-studio/plugin.js  (plain JS, no JSX; React via runtime)
// 整剧创作：三选一输入（文案/剧本/分镜脚本）→ Strata Qwen4 提取分镜+资产提示词
// → 铺成画布节点（由画布跑图）→ 建 Studio 项目 → 一键成片（资产图/渲染/合成）。
var plugin_default = {
  id: "drama-studio",
  name: "整剧创作",
  version: "2.1.0",
  kind: "feature",
  apiVersion: 1,
  defaultEnabled: true,
  description: "文案/剧本/分镜脚本 → 本地 LLM 分镜与资产提取 → 画布节点跑图 → Studio 一键成片。",
  contributes: { sidebar: ["drama-studio"] },
  permissions: { network: ["gateway"], secrets: "none", storage: "plugin" },
};

const PROXY = "http://127.0.0.1:8292";
const LS_KEY = "drama_studio_project_v2";
const runtime = () => globalThis.InfiniteCanvasRuntime;

/* ---------------------------------------------------------------- helpers */

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function jfetch(url, opts) {
  const r = await fetch(url, opts);
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) {}
  if (!r.ok) {
    let detail = json && (json.detail || json.error);
    if (detail && typeof detail === "object") detail = detail.message || JSON.stringify(detail);
    throw new Error(String(detail || `HTTP ${r.status}: ${text.slice(0, 160)}`));
  }
  return json;
}

function post(url, body) {
  return jfetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
}
function get(url) { return jfetch(url, { method: "GET" }); }

function extractJSON(text) {
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a < 0) throw new Error("LLM 未返回 JSON：" + text.slice(0, 200));
  const body = b > a ? text.slice(a, b + 1) : text.slice(a);
  try {
    return JSON.parse(body);
  } catch (err) {
    return JSON.parse(repairJSON(body));
  }
}

/* 修复小模型常见的 JSON 语法问题：中文引号、全角逗号/冒号、字符串内未转义的双引号、尾逗号、截断。 */
function repairJSON(s) {
  let t = s;
  // 1) 全角标点 → 半角（仅结构位置，字符串内的中文标点也换会伤内容，故只在解析失败的副本上处理）
  t = t.replace(/，/g, ",").replace(/：/g, ":").replace(/“|”/g, '"').replace(/［/g, "[").replace(/］/g, "]").replace(/｛/g, "{").replace(/｝/g, "}");
  // 2) 去掉尾逗号
  t = t.replace(/,(\s*[}\]])/g, "$1");
  // 3) 逐字符扫描，转义字符串值内部裸露的双引号
  t = escapeStrayQuotes(t);
  // 4) 补齐被截断的括号
  t = closeOpen(t);
  try { JSON.parse(t); } catch (e) {
    t = truncateToLastComplete(t);
  }
  return t;
}

function escapeStrayQuotes(s) {
  let out = "";
  let inStr = false;
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (!inStr) {
      if (c === '"') { inStr = true; out += c; i++; continue; }
      out += c; i++; continue;
    }
    if (c === "\\") { out += c + (s[i + 1] || ""); i += 2; continue; }
    if (c === '"') {
      // 跳过空白后，若下一个字符是 , } ] : 或到结尾 → 视为合法闭合；否则是内容里的裸引号
      let j2 = i + 1;
      while (j2 < s.length && /\s/.test(s[j2])) j2 += 1;
      if (j2 >= s.length || /[,}\]:]/.test(s[j2])) { inStr = false; out += c; i += 1; continue; }
      out += '\\"'; i += 1; continue;
    }
    if (c === "\n") { out += "\\n"; i++; continue; }
    if (c === "\r") { out += "\\r"; i++; continue; }
    if (c === "\t") { out += "\\t"; i++; continue; }
    out += c; i++;
  }
  return out;
}

function closeOpen(s) {
  const stack = [];
  let inStr = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (c === "\\") { i++; continue; }
      if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") stack.push("}");
    else if (c === "[") stack.push("]");
    else if (c === "}" || c === "]") stack.pop();
  }
  let t = inStr ? s + '"' : s;
  while (stack.length) t += stack.pop();
  return t;
}

/* 兜底：从后往前在结构边界处截断，丢弃尾部残缺元素。 */
function truncateToLastComplete(s) {
  const cuts = [];
  for (let i = s.length - 1; i > 200; i--) {
    const c = s[i];
    if (c === "}" || c === "]" || c === '"' || c === ",") cuts.push(i + 1);
  }
  for (const cut of cuts) {
    const cand = closeOpen(s.slice(0, cut).replace(/,\s*$/, ""));
    try { return JSON.parse(cand); } catch (e) {}
  }
  throw new Error("JSON 无法修复，请重试或减少镜头数");
}

let _nctxCache = 0;
let _nctxTried = false;
let _modelLabel = "本地 LLM";
async function llmNctx(force) {
  if (_nctxCache && !force) return _nctxCache;
  try {
    const p = await get(`${PROXY}/llm/props`);
    const n = Number(
      (p && p.n_ctx) ||
      (p && p.default_generation_settings && p.default_generation_settings.n_ctx) ||
      (p && p.n_ctx_train) ||
      0
    );
    if (n > 0) {
      _nctxCache = n;
      _nctxTried = true;
      const mp = String((p && p.model_path) || "");
      const name = mp.split(/[\\/]/).pop() || "";
      if (name) _modelLabel = name.replace(/\.gguf$/i, "");
    } else if (!_nctxTried) {
      _nctxCache = 8192; // 仅在从未成功读到 n_ctx 时才用保守兜底
    }
  } catch (e) { if (!_nctxTried) _nctxCache = 8192; }
  return _nctxCache || 8192;
}

async function llmChat(messages, maxTokens) {
  const msgs = messages.map((m) => ({ role: m.role, content: m.content }));
  // 动态限制生成长度：prompt（中文按 1 字 ≈ 1 token 估算）+ 输出 必须小于 n_ctx
  const nctx = await llmNctx();
  const promptChars = msgs.reduce((a, m) => a + (m.content || "").length, 0);
  const budget = nctx - promptChars - 64;
  if (budget < 400) {
    throw new Error(`输入过长：约 ${promptChars} 字，超出模型上下文（${nctx} tokens）。请精简内容或减少每集镜头数。`);
  }
  const capped = Math.min(maxTokens || 6000, budget);
  const j = await post(`${PROXY}/llm/v1/chat/completions`, {
    model: "local", messages: msgs, max_tokens: capped, temperature: 0.8, stream: false,
    chat_template_kwargs: { enable_thinking: false },
  });
  const c = j && j.choices && j.choices[0] && j.choices[0].message;
  if (!c) throw new Error("LLM 无响应");
  return c.content || "";
}

/* ------------------------------------------------------- extraction prompt */

/* 2026-12-10 角色提示词模板 v3（上美影·聊斋国风 四视图角色设定表标准，对齐 workflow-krea2 four-view 上美影档）：角色类资产的 prompt 必须写成一张四视图设定表 */
const CHAR_TEMPLATE =
  "\n\n【角色类资产 prompt 专用标准】凡 type=角色 的资产，其 prompt 必须写成一张「四视图角色设定表 character design sheet」，遵循以下标准（外貌内容随角色设定替换，但版式与硬性约束不变）：\n" +
  "版式：16:9 横版共四格＝1 张特写＋3 张全身，缺一不可——左侧约三分之一必须是单独一张大尺寸头部/上半身正面特写（锁骨以上、放大五官），右侧并排站立同一人物的正面全身、严格九十度侧面全身、背面全身三个视图；绝不能只画三个全身而省略特写。\n" +
  "硬性约束（逐条必须满足）：1) 全图只有一个身份，四格为同一人的四个视角，禁止不同长相；2) 四格共享同一套发型、服装、配饰（发色/发长/分缝/发髻/发簪/耳饰/颈饰/腰绦/鞋型在各格间不得增减、换位、改色）；3) 正面/严格九十度侧面/背面三个全身视图必须齐备，缺一即废；4) 三全身视图等高、同九头身、脚底同一基线，服装长度与廓形一致；5) 面部识别性细节（眉形/瞳色/泪痣/唇色）逐项还原，不得美化改画；6) 左侧那张头部/上半身正面大特写必须作为独立一格存在，不得省略、不得用正面全身代替，缺特写即判不合格；7) 人物一律写实成人比例、约九头身、腿长，严禁 Q 版/二至三头身/大头娃娃/SD/chibi 萌化变形。\n" +
  "背景光影：纯白无缝底（flat pure white, RGB 255），无投影、无暗角、均匀平光、抠图感，大量留白；四格共用同一套均匀柔光，不打侧光、不留投影。\n" +
  "画风：经典上海美术制片厂（上美影）工笔重彩国风动画——铁线描勾边、描金沥粉、矿物颜料高饱和平涂（朱砂红/石青蓝/石绿/赭石/泥金），丹凤眼（眼轴内低外高、外眼角锐利上挑拉到太阳穴的飞翼感、浓黑上扬眼线、细长非圆眼非杏眼）+细柳叶眉、极简鼻、樱桃小口，黑色高髻配点翠/金步摇/绒花/红流苏，多层交领大袖汉服带云鹤缠枝纹与撞色描金滚边；明确排除现代日漫大眼、真人照片感与 3D 渲染感；避免大面积文字与 LOGO。\n" +
  "写法：用一段英文 prompt 表达，须显式含 character design sheet, four-view turnaround, a separate large head-and-shoulders close-up as the first left panel (FOUR panels total = 1 close-up + 3 full-body, never only three figures), front / strict 90-degree side / back full-body views of the SAME character, identical hairstyle and outfit across all views, Shanghai Animation Film Studio vivid gongbi heavy-color style, iron-wire ink outlines, gold-line detailing, flat saturated mineral-pigment fills (cinnabar red, azurite blue, malachite green, ochre, gold), sharp 丹凤眼 phoenix eyes with a narrow slanted eye axis (inner corner low, outer corner flicked high toward the temple in a dramatic cat-eye wing), thick upswept black eyeliner, thin willow brows (NOT round, NOT almond, NOT doe eyes), minimalist nose, tiny cherry lips, ink-black high bun with kingfisher-feather and gold step-shake ornaments and red tassels, layered wide-sleeve hanfu with crane/cloud/peony embroidery and gold-trimmed borders, NOT modern Japanese anime, NOT big-eyed manga, NOT 3D shading, NOT photorealistic, flat pure white seamless background, no shadow, no vignette, even lighting, 16:9, realistic adult body proportions about 9 heads tall, long legs, NOT chibi, NOT super-deformed, NOT big-head, NOT cute SD；角色类资产 prompt 豁免上面的 60 词上限，可写到约 90-130 词以容纳四视图结构。";

function extractionMessages(mode, text, style, episodes, shotsPerEp) {
  const sys = "你是专业短剧编剧、分镜师和资产管理员。必须只输出 JSON，不要解释文字或 markdown 代码块。" + CHAR_TEMPLATE;
  let task;
  if (mode === "storyboard") {
    task =
      "下面是用户提供的分镜脚本。请忠实转成结构化 JSON：保持镜头顺序与数量，" +
      "为每个镜头补全符合 MiniMax H3 视频提示词规范的【纯英文】prompt（约 40-60 词：先一句总场景，再按时间顺序写主体动作，镜头运动写成动作句，只正面描述，末尾补一句以 Ambient sound: 开头的英文环境声；严禁出现任何中文字符，动作/景别/运镜一律用英文，如 medium shot / close-up / long shot、static camera / slow push in / slow pull back / pan），" +
      "并从全篇提取出现的角色/场景/道具资产（每个资产给中文描述+英文提示词；最多 8 个，只保留会被镜头引用的主角与主要场景，每个资产名必须原样出现在某些镜头的 characters 中）。\n\n" +
      "分镜脚本：\n" + text;
  } else {
    task =
      "请基于下面的" + (mode === "script" ? "剧本" : "文案") + "创作/整理分镜。要求：\n" +
      "分集与每集镜头数由你根据剧情内容自动决定（不要套用固定集数或每集镜头数）。\n" +
      "每个镜头的 prompt 按 MiniMax H3 视频提示词规范写一段【纯英文】prompt（约 40-60 词，严禁出现任何中文字符，动作/景别/运镜一律用英文，如 medium shot / close-up / long shot、static camera / slow push in / slow pull back / pan / move）：先一句交代总场景与主体，再按时间顺序写动作；镜头运动写成动作句（如 the camera pushes in with small amplitude at slow speed，幅度只用 small/large、速度只用 slow/fast，常规时省略），单纯换角度或距离用运镜完成、不要切镜；只正面描述画面中会出现的内容，不得使用 no/without/avoid 或「没有某物」这类否定表述（H3 无负面分支，写了反而出现在画面里）；台词不进 prompt，只放 dialogue 字段由配音层处理，也不写旁白、字幕、开口说话等词；末尾补一句以 Ambient sound: 开头的英文，写明本镜具体环境声（如雨打石板、远处风铃）；" +
      "为保证角色一致性，所有 prompt 只复用相同的主角「身份名词短语」（如 young male scholar / a red-faced judge），严禁在镜头 prompt 里堆五官外貌描述（face / eyes / brows / nose / lips 等五官词只写进角色资产设定图，不进镜头）——镜头角色一致性靠参考图保证。每镜 prompt 必须以景别+构图开头（如 wide establishing shot / medium two-shot / full-body shot / over-the-shoulder / close-up），且同一集内景别交替变化（远景/全景/中景/近景/特写轮换），严禁连续多镜都用 close-up 怼脸。若故事背景是中国古代/志怪/仙侠，所有 prompt 必须统一带 ancient Chinese fantasy, hanfu costume 风格锚。\n" +
      "同时提取全剧的角色/场景/道具资产清单（最多 8 个，只保留会被镜头引用的主角与主要场景，每个资产名必须出现在某些镜头的 characters 中）。\n\n" +
      (style ? "风格：" + style + "\n" : "") +
      (mode === "script" ? "剧本" : "文案") + "：\n" + text;
  }
  const fmt =
    '输出格式：{"cast_summary":"主角外貌英文描述(20词内)",' +
    '"assets":[{"name":"资产名","type":"角色|场景|道具","desc":"中文描述","prompt":"纯英文prompt,严禁中文字符"}],' +
    '"episodes":[{"title":"第X集 标题","synopsis":"本集梗概(中文80字内)",' +
    '"shots":[{"desc":"镜头中文描述","shot_size":"景别(远/全/中/近/特)","camera":"运镜(固定/推/拉/摇/移)",' +
    '"duration":秒数(3-15),"dialogue":"台词(可空)","characters":"出场角色,逗号分隔","prompt":"纯英文prompt,严禁中文字符"}]}]}' +
    "\n\n硬性要求：输出紧凑单行 JSON（不要换行和缩进）；所有字符串值内部禁止使用英文双引号，台词引用一律用「」；desc/synopsis 控制在 40 字内，prompt 控制在 60 词内；每个镜头与资产的 prompt 必须是纯英文、不得含任何中文字符，中文只允许出现在 desc 与 dialogue 字段。";
  return [
    { role: "system", content: sys },
    { role: "user", content: task + "\n\n" + fmt },
  ];
}

/* ------------------------------------------------------- chunked extraction */

/* 按段落把长文案切成若干块，每块尽量 <= maxChars（不切断句子优先，超长段按标点/长度硬切） */
function chunkText(text, maxChars) {
  const src = String(text || "").replace(/\r\n/g, "\n");
  const paras = src.split(/\n{2,}/);
  const chunks = [];
  let cur = "";
  const flush = () => { if (cur.trim()) { chunks.push(cur.trim()); cur = ""; } };
  const append = (s) => { cur = cur ? cur + "\n\n" + s : s; };
  for (let raw of paras) {
    const p = raw.replace(/\s+$/, "");
    if (!p) continue;
    if (cur && (cur.length + 2 + p.length) > maxChars) flush();
    if (p.length > maxChars) {
      flush();
      let rest = p;
      while (rest.length > maxChars) {
        let cut = -1;
        for (let k = Math.min(rest.length, maxChars) - 1; k > maxChars * 0.5; k--) {
          if ("。！？!?；;\n".indexOf(rest[k]) >= 0) { cut = k + 1; break; }
        }
        if (cut < 0) cut = maxChars;
        chunks.push(rest.slice(0, cut).trim());
        rest = rest.slice(cut);
      }
      cur = rest;
    } else {
      append(p);
    }
  }
  flush();
  return chunks.length ? chunks : [src.trim()];
}

const CHUNK_FMT =
  '输出格式：{"cast_summary":"主角外貌英文描述(20词内,若已知请与前段保持一致)",' +
  '"assets":[{"name":"资产名","type":"角色|场景|道具","desc":"中文描述","prompt":"纯英文prompt,严禁中文字符"}],' +
  '"shots":[{"desc":"镜头中文描述","shot_size":"景别(远/全/中/近/特)","camera":"运镜(固定/推/拉/摇/移)",' +
  '"duration":秒数(3-15),"dialogue":"台词(可空)","characters":"出场角色,逗号分隔","prompt":"纯英文prompt,严禁中文字符"}]}' +
  "\n\n硬性要求：输出紧凑单行 JSON（不要换行和缩进）；所有字符串值内部禁止使用英文双引号，台词引用一律用「」；desc 控制在 40 字内，prompt 控制在 60 词内；每个镜头与资产的 prompt 必须是纯英文、不得含任何中文字符，中文只允许出现在 desc 与 dialogue 字段。";

function chunkExtractionMessages(mode, seg, styleText, idx, total) {
  const sys = "你是专业短剧编剧、分镜师和资产管理员。必须只输出 JSON，不要解释文字或 markdown 代码块。" + CHAR_TEMPLATE;
  const kind = mode === "storyboard" ? "分镜脚本" : (mode === "script" ? "剧本" : "文案");
  const task =
    "这是整部作品《" + kind + "》的第 " + (idx + 1) + "/" + total + " 段。请只为这一段整理分镜：\n" +
    "镜头数量按这一段剧情自然安排（通常 3-12 个），严格保持剧情顺序，不要臆造本段没有出现的情节，也不要总结后续。\n" +
    "每个镜头的 prompt 按 MiniMax H3 视频提示词规范写一段【纯英文】prompt（约 40-60 词，严禁出现任何中文字符，动作/景别/运镜一律用英文，如 medium shot / close-up / long shot、static camera / slow push in / slow pull back / pan / move）：先一句交代总场景与主体，再按时间顺序写动作；镜头运动写成动作句（如 the camera pushes in with small amplitude at slow speed，幅度只用 small/large、速度只用 slow/fast，常规时省略），单纯换角度或距离用运镜完成、不要切镜；只正面描述画面中会出现的内容，不得使用 no/without/avoid 或「没有某物」这类否定表述（H3 无负面分支，写了反而出现在画面里）；台词不进 prompt，只放 dialogue 字段由配音层处理，也不写旁白、字幕、开口说话等词；末尾补一句以 Ambient sound: 开头的英文，写明本镜具体环境声（如雨打石板、远处风铃）；" +
    "为保证角色一致性，所有 prompt 只复用相同的主角「身份名词短语」（如 young male scholar / a red-faced judge），严禁在镜头 prompt 里堆五官外貌描述（face / eyes / brows / nose / lips 等五官词只写进角色资产设定图，不进镜头）——镜头角色一致性靠参考图保证。每镜 prompt 必须以景别+构图开头（如 wide establishing shot / medium two-shot / full-body shot / over-the-shoulder / close-up），且同一集内景别交替变化（远景/全景/中景/近景/特写轮换），严禁连续多镜都用 close-up 怼脸。若故事背景是中国古代/志怪/仙侠，所有 prompt 必须统一带 ancient Chinese fantasy, hanfu costume 风格锚。\n" +
    "同时提取本段出现的角色/场景/道具资产，每个资产名必须原样出现在某些镜头的 characters 中。\n\n" +
    (styleText ? "风格：" + styleText + "\n" : "") +
    kind + "（本段）：\n" + seg;
  return [
    { role: "system", content: sys },
    { role: "user", content: task + "\n\n" + CHUNK_FMT },
  ];
}

/* 主提取入口：短文本走单次整剧提取；长文本自动分段、逐段提取、合并去重后按每集镜头数重新分集 */
async function extractPlan(mode, fullText, styleText, epsN, shotsN, log) {
  const nctx = await llmNctx();
  const chunkChars = Math.max(1500, Math.min(12000, nctx - 5000));
  const chunks = chunkText(fullText, chunkChars);
  if (chunks.length <= 1) {
    let p = null, lastErr = null;
    for (let attempt = 1; attempt <= 2 && !p; attempt += 1) {
      try {
        const raw = await llmChat(extractionMessages(mode, fullText, styleText, epsN, shotsN), 9000);
        p = extractJSON(raw);
      } catch (e) {
        lastErr = e;
        if (attempt < 2) log(`第 ${attempt} 次输出不完整，自动重试…`);
      }
    }
    if (!p) throw lastErr || new Error("提取失败");
    if (!p.episodes || !p.episodes.length) throw new Error("LLM 输出缺少 episodes");
    return p;
  }
  log(`文案较长（约 ${fullText.length} 字），自动分成 ${chunks.length} 段提取…`);
  const allShots = [];
  const chunkGroups = [];
  const assetsByName = {};
  let castSummary = "";
  for (let i = 0; i < chunks.length; i += 1) {
    let cp = null, err = null;
    for (let attempt = 1; attempt <= 2 && !cp; attempt += 1) {
      try {
        const raw = await llmChat(chunkExtractionMessages(mode, chunks[i], styleText, i, chunks.length), 6000);
        cp = extractJSON(raw);
      } catch (e) { err = e; }
    }
    if (!cp) { log(`  第 ${i + 1}/${chunks.length} 段提取失败，已跳过：${String((err && err.message) || err).slice(0, 60)}`); continue; }
    const shots = cp.shots && cp.shots.length ? cp.shots : (cp.episodes || []).reduce((a, e) => a.concat(e.shots || []), []);
    for (const s of shots) allShots.push(s);
    if (shots.length) chunkGroups.push(shots);
    for (const x of (cp.assets || [])) {
      const k = String((x && x.name) || "").trim();
      if (k && !assetsByName[k]) assetsByName[k] = x;
    }
    if (!castSummary && cp.cast_summary) castSummary = String(cp.cast_summary).trim();
    log(`  第 ${i + 1}/${chunks.length} 段完成：${shots.length} 镜（累计 ${allShots.length}）`);
  }
  if (!allShots.length) throw new Error("分段提取未得到任何镜头，请重试或精简文案");
  // 不再按固定每集镜头数(shotsN)重切：按内容分段自然成集（每段=一集）
  const groups = chunkGroups.length ? chunkGroups : [allShots];
  const episodes = groups.map((seg, idx) => ({
    title: `第${idx + 1}集`,
    synopsis: String((seg[0] && seg[0].desc) || "").slice(0, 80),
    shots: seg,
  }));
  const refCount = {};
  for (const s of allShots) {
    const hay = `${s.characters || ""} ${s.desc || ""} ${s.prompt || ""}`;
    for (const n of Object.keys(assetsByName)) { if (n && hay.includes(n)) refCount[n] = (refCount[n] || 0) + 1; }
  }
  let assets = Object.keys(assetsByName).map((k) => assetsByName[k]);
  assets.sort((a, b) => (refCount[b.name] || 0) - (refCount[a.name] || 0));
  const referenced = assets.filter((a) => (refCount[a.name] || 0) > 0);
  assets = (referenced.length ? referenced : assets).slice(0, 8);
  log(`分段合并完成：${episodes.length} 集 / ${allShots.length} 镜，${assets.length} 个资产`);
  return { cast_summary: castSummary, assets, episodes };
}

/* ------------------------------------------------------------ studio sync */

async function syncToStudio(plan, meta) {
  const S = `${PROXY}/studio`;
  const proj = await post(`${S}/api/projects`, {
    name: meta.title, kind: "短剧", description: meta.sourceText.slice(0, 2000), style: meta.style || "",
  });
  const pid = proj.id || (proj.project && proj.project.id);
  const epResults = [];
  for (let i = 0; i < plan.episodes.length; i += 1) {
    const ep = plan.episodes[i];
    const scriptText = `${ep.synopsis || ""}\n${(ep.shots || []).map((s, n) => `${n + 1}. ${s.desc}｜${s.dialogue || ""}`).join("\n")}`;
    const dur = (ep.shots || []).reduce((a, s) => a + (Number(s.duration) || 5), 0);
    const e2 = await post(`${S}/api/projects/${pid}/episodes`, { title: ep.title || `第${i + 1}集`, seq: i + 1, script: scriptText, duration: dur });
    const eid = e2.id || (e2.episode && e2.episode.id);
    const sc = await post(`${S}/api/episodes/${eid}/scenes`, { name: `${ep.title || "第" + (i + 1) + "集"} 场次1`, synopsis: ep.synopsis || "" });
    const sid = sc.id || (sc.scene && sc.scene.id);
    for (const sh of ep.shots || []) {
      const shRes = await post(`${S}/api/scenes/${sid}/shots`, {
        title: (sh.desc || "").slice(0, 60), shot_size: sh.shot_size || "", camera: sh.camera || "",
        duration: Number(sh.duration) || 5, characters: sh.characters || "", dialogue: sh.dialogue || "",
        prompt: sh.prompt || "",
      });
      sh.shotDbId = shRes.id || (shRes.shot && shRes.shot.id) || 0;
    }
    epResults.push({ eid, title: ep.title });
  }
  for (const a of plan.assets || []) {
    await post(`${S}/api/assets`, {
      name: a.name, type: a.type || "角色", project_id: pid,
      description: a.desc || "", prompt: composePrompt(a.prompt, plan),
    });
  }
  return { pid, episodes: epResults };
}

/* ------------------------------------------------------------- canvas sync */

/* 组装最终提示词：去重 cast_summary、注入全局风格锚，避免重复堆叠与风格漂移 */
/* 2026-12-10 修正：不再把 cast_summary 整段前缀到每个提示词——那会让所有场景/道具/镜头
   都长同一张脸（实测：画皮 44 个节点的提示词全部以陈氏那段外貌描述开头）。
   角色一致性改为只注入「本场出场角色」的外貌短语。 */
const ASSET_TAIL = {
  角色: "character design sheet, four-view turnaround on one sheet: a separate large head-and-shoulders close-up as the first left panel, then front view, strict 90-degree side view and back view of the SAME character (FOUR panels total = 1 close-up + 3 full-body, never only three figures), identical face hairstyle and outfit across all views, full body visible head to feet, realistic adult body proportions about 9 heads tall with long legs, NOT chibi, NOT super-deformed, NOT big-head, NOT cute SD, flat pure white seamless background, no shadow, no scenery, no text, no watermark, no logo",
  场景: "environment concept art, the location alone in frame, empty establishing shot, no people, no text, no watermark",
  道具: "single object product shot, the item alone centered on a plain white backdrop, no people, no text, no watermark",
};
function addTail(s, tail) {
  const probe = (String(tail).split(",")[2] || tail).trim().toLowerCase();
  if (!s) return tail;
  return s.toLowerCase().indexOf(probe) >= 0 ? s : s + ", " + tail;
}
/* 角色外貌短语：取资产提示词前 4 个片段 */
function identityPhrase(a) {
  const raw = String((a && a.prompt) || "").trim();
  if (!raw) return String((a && a.desc) || "").trim();
  const segs = raw.split(/,\s*/).map((s) => s.trim()).filter(Boolean);
  // 主体名词：从 "…views of the SAME <subject>" 抠出 <subject>
  let subject = "";
  const sm = raw.match(/views of the SAME\s+([^,]+)/i);
  if (sm) subject = sm[1].trim();
  // 外貌起点：跳过前面的四视图排版词，从 "views of the SAME…" 段之后开始
  let start = segs.findIndex((s) => /views of the SAME|full-?body views/i.test(s));
  start = start >= 0 ? start + 1 : 0;
  // 遇到画风词/否定词/版式词即停（这些不是人物外貌锚点）
  const stop = /Shanghai Animation|gongbi|iron-wire|gold-line|mineral-pigment|cel animation|vivid|NOT |realistic adult|9 heads|long legs|pure white|seamless|no shadow|no vignette|even lighting|16:9|identical hairstyle|four-?view|character (design|reference) sheet|turnaround/i;
  const appearance = [];
  for (let i = start; i < segs.length; i++) {
    if (stop.test(segs[i])) break;
    appearance.push(segs[i]);
    if (appearance.length >= 6) break;
  }
  let out = [subject].concat(appearance).filter(Boolean).join(", ").trim();
  if (!out) out = String((a && a.desc) || "").trim();
  return out;
}
/* 中文景别/运镜术语 → 英文（英文在 integrated_multimodal_description 里不会被 H3 native 音频当台词念） */
const CAM_MAP = {
  "大特写": "extreme close-up", "特写": "close-up", "近景": "medium close-up", "中景": "medium shot",
  "全景": "full shot", "远景": "long shot", "空镜": "establishing shot", "过肩": "over-the-shoulder",
  "主观": "POV shot", "俯拍": "high-angle shot", "仰拍": "low-angle shot", "缓拉": "slow pull back",
  "缓推": "slow push in", "横移": "lateral tracking", "跟拍": "tracking shot", "推拉": "push and pull",
  "摇": "pan", "移": "move", "推": "push in", "拉": "pull back", "跟": "follow",
  "升": "crane up", "降": "crane down", "固定": "static camera"
};
function cnCameraToEn(str) {
  let out = String(str || "");
  Object.keys(CAM_MAP).sort((a, b) => b.length - a.length).forEach((k) => { out = out.split(k).join(CAM_MAP[k]); });
  return out;
}
/* 说话人 → 英文主体名词：按 plan 角色资产模糊匹配，取 identityPhrase 的主体段。
   修"本角色念其他角色台词"：H3 把 (S1) 绑到画面主人物，旁人台词必须显式标注说话人身份。 */
function speakerEn(name, plan) {
  const nm = String(name || "").trim();
  if (!nm) return "";
  const list = (plan && plan.assets) || [];
  const hit = list.find((a) => a && a.type === "角色" && a.name &&
    (String(a.name).trim() === nm || String(a.name).includes(nm) || nm.includes(String(a.name).split(/[·（(]/)[0].trim())));
  if (hit) {
    const first = String(identityPhrase(hit) || "").split(",")[0].trim();
    if (first) return first;
  }
  return "";
}
function composePrompt(p, plan, opt) {
  const o = opt || {};
  let s = String(p || "").trim();
  // 六段式直通：镜头若已是 H3 六段式（含 subject_definitions:），原样透传，不加身份前缀/风格后缀，避免破坏分段解析
  if (o.kind === "shot" && /subject_definitions\s*:/i.test(s)) return s;
  if (o.kind === "asset" && o.type && ASSET_TAIL[o.type]) s = addTail(s, ASSET_TAIL[o.type]);
  if (o.kind === "shot" && o.ident) {
    // 只注入主体身份名词（第一个片段），不堆五官——五官串会让 H3 整片怼脸特写，角色一致性交给连线的参考图
    const idShort = String(o.ident).split(",")[0].trim();
    const probe = idShort.slice(0, 14).toLowerCase();
    if (idShort && s.toLowerCase().indexOf(probe) < 0) s = idShort + ", " + s;
  }
  // 防御：镜头 prompt 若混入了「角色设定表」样板（character design sheet…views of the SAME …），
  // 一律剥离，只保留真实镜头动作描述——否则 H3 会把设定图当成镜头动起来（视频节点里混进角色参考图）。
  if (o.kind === "shot") {
    s = s.replace(/character (?:design|reference) sheet.*?views of the SAME [^,]+,?\s*/gi, "");
    s = s.replace(/^[,\s]+/, "").replace(/,\s*,/g, ", ").replace(/\s{2,}/g, " ").trim();
  }
  const style = String(plan._style || "").trim();
  if (style && s.toLowerCase().indexOf(style.toLowerCase()) < 0) s += ", " + style;
  // 补丁(2026-12-12)：镜头视频 prompt 统一包成 H3 三段骨架并显式控音频——
  // 无台词镜头强制静音（否则 H3 native 音频会把提示词当台词念出来）；有台词镜头走 <d>。
  if (o.kind === "shot" && !/integrated_multimodal_description\s*:/i.test(s) && !/subject_definitions\s*:/i.test(s)) {
    // 描述里的「」引号文本易被 H3 当台词念，去引号保留文字
    let desc = cnCameraToEn(s.replace(/[「『」』]/g, "").replace(/\s{2,}/g, " ").trim());
    // 台词：剥掉首尾「」。说话人前缀不丢——解析出"谁在说"，按身份绑定 (S1/S2)，
    // 避免 H3 把 (S1) 绑到画面主人物、让主角念别人的台词（2026-12-14）。
    const dlgRaw = String(o.dialogue || "").trim().replace(/^[「『"']|[」』"']$/g, "").trim();
    let out = "integrated_multimodal_description: [Shot 1] " + desc + ", the character's face, hairstyle and outfit fully consistent with the reference images" + " (silent visual direction only — do NOT speak, read, or vocalize any words except the lines inside <d>)";
    if (dlgRaw) {
      // 解析"说话人: 台词"对（支持多对）；无前缀则整段视为单句
      const pairs = [];
      const re = /(^|[,，;；])\s*([\u4e00-\u9fffA-Za-z0-9·]{1,8})\s*[:：]\s*/g;
      let last = null, m2;
      while ((m2 = re.exec(dlgRaw))) {
        if (last) pairs.push({ who: last.who, line: dlgRaw.slice(last.end, m2.index).trim() });
        last = { who: m2[2], end: re.lastIndex };
      }
      if (last) pairs.push({ who: last.who, line: dlgRaw.slice(last.end).trim() });
      const usePairs = (pairs.length && pairs.every((x) => x.line)) ? pairs : [{ who: "", line: dlgRaw }];
      // 主人物（o.ident 已注入的主体名词），用于判断说话人是否就是主角
      const mainSubj = String(o.ident || "").split(",")[0].trim().toLowerCase();
      usePairs.forEach((pr, i) => {
        const tag = "(S" + (i + 1);
        const spkEn = speakerEn(pr.who, plan);
        let attrs = "";
        if (spkEn) {
          attrs += ", " + spkEn;
          if (mainSubj && spkEn.toLowerCase() !== mainSubj && spkEn.toLowerCase().indexOf(mainSubj) < 0) attrs += ", a side character, NOT the central figure";
        } else if (pr.who) {
          attrs += ", a secondary side character, NOT the central figure";
        }
        out += " " + tag + attrs + ") says in Mandarin, lips synced: <d lang=\"zh\">" + pr.line + "</d>";
      });
      out += "\noverall_soundscape: quiet ambient room tone and subtle foley; only the lines inside <d> are spoken, each by its own labeled speaker; all Chinese outside <d> stays silent.";
    } else {
      out += "\noverall_soundscape: quiet ambient room tone and subtle foley only; every character keeps their mouth closed throughout the shot.";
    }
    out += "\nnon_diegetic_music: N/A";
    return out;
  }
  return s;
}
/* 出场角色：按 characters/desc 命中的角色资产，拼出简短外貌锚点 */
function shotIdentity(s, assets) {
  const hay = String((s && s.characters) || "") + " " + String((s && s.desc) || "") + " " + String((s && s.prompt) || "");
  const ids = (assets || [])
    .filter((a) => a && a.type === "角色" && a.name && hay.indexOf(a.name) >= 0)
    .map(identityPhrase)
    .filter(Boolean)
    .slice(0, 2);
  return ids.join("; ");
}

/* 资产名与镜头的宽松匹配：全名包含、去修饰词、双向子串都算引用 */
function assetRef(a, s) {
  if (!a || !a.name) return false;
  const hay = `${s.characters || ""} ${s.desc || ""} ${s.prompt || ""}`;
  if (hay.includes(a.name)) return true;
  const parts = String(a.name).split(/[·（(\/\s]/).map((x) => x.trim()).filter((x) => x.length >= 2);
  const names = hay.split(/[,，、;；\s]/).map((x) => x.trim()).filter(Boolean);
  return parts.some((w) => hay.includes(w)) || names.some((n) => n.includes(a.name) || a.name.includes(n));
}

/* 画布 image 节点出图后 metadata.content 即图片 URL，转成 studio 资产文件登记名 */
function canvasImageToFileName(content) {
  const s = String(content || "").trim();
  if (!s) return "";
  const m = s.match(/\/view\?filename=([^&]+)/);
  if (m) return decodeURIComponent(m[1]);
  return s.split(/[?#]/)[0].split(/[\\/]/).pop();
}

/* 把画布上已生成的图片回填进 studio 库：资产图走 multipart 上传，镜头图写 note.file 供合成复用 */
async function attachCanvasImages(S, pid, made, log) {
  const assets = made.filter((m) => m.kind === "asset" && m.img);
  const shots = made.filter((m) => m.kind === "shot" && m.img);
  if (!assets.length && !shots.length) { log("画布暂无已出图的节点，跳过图片回填"); return { a: 0, s: 0 }; }
      const list = await get(`${S}/api/assets?project_id=${pid}`);
      const byName = {};
      (list || []).forEach((x) => { byName[String(x.name || "").trim()] = x; });
      const pickAsset = (aname) => {
        const t = String(aname || "").trim();
        if (!t) return null;
        if (byName[t]) return byName[t];
        const keys = Object.keys(byName);
        let hit = keys.find((k) => k && (t.includes(k) || k.includes(t)));
        if (!hit) {
          const parts = t.split(/[·（(\/\s]/).map((x) => x.trim()).filter((x) => x.length >= 2);
          hit = keys.find((k) => parts.some((p) => k.includes(p) || p.includes(k)));
        }
        return hit ? byName[hit] : null;
      };
      let aOk = 0;
      for (const m of assets) {
        const aname = String(m.title || "").split("·").slice(1).join("·").trim();
        const a = pickAsset(aname) || pickAsset(m.name);
    if (!a) { log(`  资产图未匹配到 studio 资产：${aname}`); continue; }
    try {
      const resp = await fetch(`${PROXY}/comfy/view?filename=${encodeURIComponent(canvasImageToFileName(m.img))}&type=output`);
      if (!resp.ok) throw new Error(`拉取画布图失败 HTTP ${resp.status}`);
      const blob = await resp.blob();
      const fd = new FormData();
      fd.append("files", new File([blob], canvasImageToFileName(m.img), { type: blob.type || "image/png" }));
      const up = await fetch(`${S}/api/assets/${a.id}/files`, { method: "POST", body: fd }).then((r) => r.json());
      if (up && up.error) throw new Error(String(up.error).slice(0, 80));
      aOk += 1;
    } catch (e) { log(`  资产图回填失败 ${aname}：${String(e && e.message || e).slice(0, 80)}`); }
  }
  let sOk = 0;
  for (const m of shots) {
    if (!m.shotDbId) continue;
    try {
      await post(`${S}/api/shots/${m.shotDbId}`, {
        status: "已完成",
        note: JSON.stringify({ file: canvasImageToFileName(m.img), source: "canvas" }),
      });
      sOk += 1;
    } catch (e) { log(`  镜头图回填失败 ${m.title}：${String(e && e.message || e).slice(0, 60)}`); }
  }
  log(`画布图片回填：资产 ${aOk}/${assets.length}，镜头 ${sOk}/${shots.length}`);
  return { a: aOk, s: sOk };
}

/* 参考音色：按角色名映射到 ComfyUI input 目录里的样音（/view 可被 webview/宿主读取）。
   镜头命中该角色时，自动把该音频节点连进镜头 → 宿主采集进 references.audios → 网关 node76 ref_audios → 生成对白继承该音色。 */
const VOICE_MAP = [
  ["朱尔旦", "lp_C1_朱尔旦_voice.wav"],
  ["陆判", "lp_C2_陆判_voice.wav"],
  ["佩兰", "lp_C3_佩兰_voice.wav"],
  ["娘子", "lp_C3_佩兰_voice.wav"],
  ["同窗甲", "lp_C6_同窗甲_voice.wav"],
  ["同窗", "lp_C6_同窗甲_voice.wav"],
  ["道士", "lp_C7_道士_voice.wav"],
  ["王道长", "lp_C7_道士_voice.wav"],
];
function comfyInputUrl(fn) {
  return "http://127.0.0.1:8192/view?filename=" + encodeURIComponent(fn) + "&type=input";
}
// 用户在功能区上传的参考音色（按角色名存 localStorage，storageKey 持久、跨重载可用）
const VOICE_LS = "drama_studio_voices";
function loadVoices() { try { return JSON.parse(localStorage.getItem(VOICE_LS) || "{}"); } catch (e) { return {}; } }
function saveVoices(v) { try { localStorage.setItem(VOICE_LS, JSON.stringify(v)); } catch (e) {} }
function hasDefaultVoice(nm) { for (const [k] of VOICE_MAP) { if (String(nm || "").includes(k)) return true; } return false; }
function resolveVoice(a) {
  if (!a) return null;
  const nm = String(a.name || "");
  // 1) 用户为这个角色上传的参考音色优先
  const V = loadVoices();
  if (V[nm] && (V[nm].storageKey || V[nm].url)) {
    return { name: nm + "音色", url: V[nm].url || V[nm].storageKey, storageKey: V[nm].storageKey || "", mimeType: V[nm].mimeType || "audio/wav" };
  }
  // 2) 资产自带 voice（完整URL 或 input 目录文件名）
  if (a.voice) {
    const v = String(a.voice).trim();
    if (/^https?:/i.test(v) || /^[a-z]:[\\/]/i.test(v) || v.startsWith("/")) return { name: nm + "音色", url: v, storageKey: "", mimeType: "audio/wav" };
    return { name: nm + "音色", url: comfyInputUrl(v), storageKey: "", mimeType: "audio/wav" };
  }
  // 3) 内置默认样音映射
  for (const [key, fn] of VOICE_MAP) {
    if (nm.includes(key)) return { name: nm + "音色", url: comfyInputUrl(fn), storageKey: "", mimeType: "audio/wav" };
  }
  return null;
}

function layoutPlan(plan, opts) {
  const threeView = !(opts && opts.threeView === false);
  // 返回 [{kind:'asset'|'shot', id, epIndex, index, prompt, title, characters, name, x, y}]
  // 只保留被镜头引用的资产（characters/desc/prompt 命中），避免孤立节点
  const items = [];
  const GAP = 60;
  const shots = [];
  (plan.episodes || []).forEach((ep, ei) => (ep.shots || []).forEach((s, si) => shots.push({ s, ei, si })));
  const matchedAssets = [];
  const prunedAssets = [];
  (plan.assets || []).forEach((a) => {
    (shots.some(({ s }) => assetRef(a, s)) ? matchedAssets : prunedAssets).push(a);
  });
  const allAssets = plan.assets || [];
  const assets = matchedAssets;
  plan._prunedAssetNames = prunedAssets.map((a) => a.name);

  /* 布局：从左到右依次分区 —— 角色 → 道具 → 场景 →（其它资产）→ 视频。
     每个资产类别占一列（纵向堆叠），视频区在最右侧以网格铺开。 */
  const TYPE_ORDER = ["角色", "道具", "场景"];
  const assetWH = (a) => ({
    w: a.type === "角色" ? 520 : a.type === "场景" ? 460 : 340,
    h: a.type === "角色" ? 300 : a.type === "场景" ? 270 : 240,
  });
  const knownTypes = new Set(TYPE_ORDER);
  const byType = (t) => assets.filter((a) => (a.type || "角色") === t);
  const otherAssets = assets.filter((a) => !knownTypes.has(a.type || "角色"));

  let x = -1800;
  const placeCategory = (list) => {
    if (!list.length) return;
    const colW = Math.max.apply(null, list.map((a) => assetWH(a).w));
    let cy = -520;
    list.forEach((a) => {
      const i = allAssets.indexOf(a);
      const wh = assetWH(a);
      items.push({
        kind: "asset", index: i, name: a.name, title: `${a.type || "资产"}·${a.name}`,
        prompt: composePrompt(a.prompt, plan, { kind: "asset", type: threeView ? (a.type || "") : "" }),
        assetType: a.type || "",
        voice: resolveVoice(a),
        size: a.type === "道具" ? "1:1" : "16:9",
        w: wh.w, h: wh.h,
        x: x + (colW - wh.w) / 2, y: cy,
      });
      cy += wh.h + GAP;
    });
    x += colW + GAP; // 下一类别往右移一列
  };
  TYPE_ORDER.forEach((t) => placeCategory(byType(t)));
  placeCategory(otherAssets);

  // 视频区：所有资产右侧，4 列网格
  const shotsStartX = x;
  const SW = 460, SGAP = 40, shotCols = 4, shotH = Math.round(SW * 9 / 16);
  let shotN = 0;
  (plan.episodes || []).forEach((ep, ei) => {
    (ep.shots || []).forEach((s, si) => {
      const col = shotN % shotCols, row = Math.floor(shotN / shotCols);
      shotN += 1;
      items.push({
        kind: "shot", epIndex: ei, index: si, title: `镜头${si + 1}·${(s.desc || "").slice(0, 18)}`,
        prompt: composePrompt(s.prompt, plan, { kind: "shot", ident: shotIdentity(s, plan.assets), dialogue: (s.dialogue || "") }),
        characters: s.characters || "",
        size: "16:9",
        shot: s,
        w: SW, h: shotH,
        x: shotsStartX + col * (SW + SGAP),
        y: -520 + row * (shotH + SGAP),
      });
    });
  });
  return { items, pruned: (plan.assets || []).length - assets.length };
}

async function captureCanvasImages(host, made, log) {
  const ch = (host && host.canvas) || host;
  let n = 0;
  for (const m of made) {
    try {
      const node = ch.getNode(m.nodeId);
      if (node && node.type && node.type !== "image") continue;
      const content = node && node.metadata && node.metadata.content;
      if (content && /^https?:|^[^:]+$/.test(String(content))) { m.img = String(content); n += 1; }
    } catch (e) {}
  }
  log(`已捕获 ${n}/${made.length} 张画布图片`);
  return made;
}

async function placeOnCanvas(host, plan, log, opts) {
  const ch = (host && host.canvas) || host;
  if (!ch || typeof ch.applyOps !== "function") {
    throw new Error("画布宿主未就绪：请先切到左侧「画布」标签页再点铺节点");
  }
  const threeView = !(opts && opts.threeView === false);
  const videoShots = !!(opts && opts.videoShots);
  // 先清掉画布上本插件之前铺的旧 ds-* 节点，避免多次铺叠加出脏节点（旧镜头 prompt 污染会带过来）
  try {
    const oldIds = (ch.getNodes ? ch.getNodes() : []).filter((n) => /^ds-(asset|shot|voice)-/.test(n.id || "")).map((n) => n.id);
    if (oldIds.length) { ch.applyOps([{ type: "delete_node", ids: oldIds }]); log(`已清理 ${oldIds.length} 个旧节点，重新铺`); }
  } catch (e) {}
  const { items, pruned } = layoutPlan(plan, { threeView: threeView });
  if (pruned > 0) log(`已过滤 ${pruned} 个未被镜头引用的资产：${(plan._prunedAssetNames || []).join("、")}`);
  const stamp = Date.now();
  const ops = [];
  const assetByNode = {};
  const voiceByNode = {};
  items.forEach((it, k) => {
    it.nodeId = `ds-${it.kind}-${stamp}-${k}`;
    const isVid = it.kind === "shot" && videoShots;
    ops.push({
      type: "add_node", nodeType: isVid ? "video" : "image", id: it.nodeId, title: it.title,
      position: { x: it.x, y: it.y }, width: it.w || (it.kind === "asset" ? 340 : 420), height: it.h || (it.kind === "asset" ? 240 : 320),
      metadata: isVid
        ? { content: "", status: "idle", prompt: it.prompt, videoMode: "reference", size: it.size || "16:9" }
        : { content: "", status: "idle", prompt: it.prompt, size: it.size || "1:1",
            ...(it.kind === "asset" && it.assetType === "角色" && threeView ? { model: "image-krea2-four-view" } : {}),
          },
    });
    it.nodeType = isVid ? "video" : "image";
    if (it.kind === "asset") assetByNode[it.name] = it.nodeId;
    // 角色参考音色：单独铺一个 audio 节点（连到出场镜头 → referenceAudios → ref_audios 继承音色）
    if (it.kind === "asset" && it.voice && it.voice.url) {
      const vid = `ds-voice-${stamp}-${k}`;
      ops.push({
        type: "add_node", nodeType: "audio", id: vid, title: `音色·${it.name}`,
        position: { x: it.x, y: it.y - (it.h || 240) - 14 }, width: 300, height: 96,
        metadata: { content: it.voice.url || it.voice.storageKey, storageKey: it.voice.storageKey || "", mimeType: it.voice.mimeType || "audio/wav", status: "idle" },
      });
      voiceByNode[it.name] = vid;
    }
  });
  // 连线：资产(角色/场景) → 出场镜头（上游图片自动作为参考图，保一致性）；同集相邻镜头串联（画面延续）
  let prevShot = null;
  let prevEp = -1;
  const firstCharNode = (items.find((x) => x.kind === "asset" && x.assetType === "角色") || {}).nodeId || null;
  const fallbackAsset = firstCharNode || (items.find((x) => x.kind === "asset") || {}).nodeId || null;
  items.filter((it) => it.kind === "shot").forEach((it) => {
    if (prevShot && it.epIndex === prevEp && !videoShots) {
      ops.push({ type: "connect_nodes", fromNodeId: prevShot, toNodeId: it.nodeId });
    }
    prevShot = it.nodeId; prevEp = it.epIndex;
    let linked = 0;
    Object.keys(assetByNode).forEach((an) => {
      if (assetRef({ name: an }, it.shot || { characters: it.characters, desc: it.title })) {
        ops.push({ type: "connect_nodes", fromNodeId: assetByNode[an], toNodeId: it.nodeId });
        linked += 1;
      }
    });
    if (videoShots && !linked && fallbackAsset) {
      ops.push({ type: "connect_nodes", fromNodeId: fallbackAsset, toNodeId: it.nodeId });
    }
    // 音色继承：镜头出现该角色 → 把角色的参考音色连进镜头节点
    Object.keys(voiceByNode).forEach((vn) => {
      if (assetRef({ name: vn }, it.shot || { characters: it.characters, desc: it.title })) {
        ops.push({ type: "connect_nodes", fromNodeId: voiceByNode[vn], toNodeId: it.nodeId });
      }
    });
  });
  ch.applyOps(ops);
  const vidN = items.filter((x) => x.nodeType === "video").length;
  const voiceN = Object.keys(voiceByNode).length;
  log(`已铺 ${items.length + voiceN} 个节点（视频 ${vidN} 个${voiceN ? `、参考音色 ${voiceN} 个` : ""}）`);
  return items;
}

function clearDramaNodes(host, log) {
  const ch = (host && host.canvas) || host;
  if (!ch || typeof ch.applyOps !== "function") throw new Error("画布宿主未就绪");
  const ids = (ch.getNodes() || []).filter((n) => /^ds-(asset|shot|voice)-/.test(n.id || "")).map((n) => n.id);
  if (!ids.length) { log("没有本插件铺的节点"); return 0; }
  ch.applyOps([{ type: "delete_node", ids }]);
  log(`已清理 ${ids.length} 个旧节点`);
  return ids.length;
}

// 重开项目后，插件内存里的 nodes 清单丢了，但画布节点仍在 IndexedDB。
// 这里按 id 前缀现扫画布上的 ds-* 节点，重建批跑所需清单（比读 localStorage 更稳，切项目也不会错）。
function rebuildNodesFromCanvas(host) {
  const ch = (host && host.canvas) || host;
  if (!ch || typeof ch.getNodes !== "function") return null;
  const ns = (ch.getNodes() || []).filter((n) => /^ds-(asset|shot|voice)-/.test(n.id || ""));
  if (!ns.length) return null;
  return ns.map((n) => {
    const md = n.metadata || {};
    const kind = /^ds-asset-/.test(n.id) ? "asset" : "shot";
    return {
      nodeId: n.id,
      kind,
      nodeType: n.type || (md.videoMode ? "video" : "image"),
      title: n.title || n.label || md.title || "",
      prompt: md.prompt || "",
      img: md.content || ""
    };
  });
}

// 把画布视频节点的 content 解析成 ComfyUI 可取的相对路径 "subfolder/filename.mp4"。
// 三种形态依次尝试：① content 本身就是 comfy /view（含 subfolder+filename）；② content 直接含 MiniMaxH3/xxx.mp4；
// ③ content 是 gateway /files/task_xxx.mp4 → 查 gateway 拿 prompt_id → 查 comfy /history 取 gifs[].mp4。
async function resolveComfyVideoFile(content) {
  const s = String(content || "");
  if (!s) return "";
  // ① comfy /view url：filename / subfolder 任意顺序
  const fn = s.match(/[?&]filename=([^&]+)/);
  if (fn) {
    const sub = s.match(/[?&]subfolder=([^&]+)/);
    let f = decodeURIComponent(fn[1]);
    let sd = sub ? decodeURIComponent(sub[1]) : "";
    return (sd ? sd + "/" : "") + f;
  }
  // ② gateway task url → prompt_id → comfy /history 取 gifs[].mp4
  const tm = s.match(/task_[0-9a-fA-F-]{6,}/);
  if (tm) {
    try {
      const t = await jfetch(`http://127.0.0.1:8191/v1/videos/${tm[0]}`);
      const pid = t && (t.prompt_id || t.promptId);
      if (pid) {
        const h = await get(`${PROXY}/comfy/history/${pid}`);
        const e = h && h[pid]; const o = (e && e.outputs) || {};
        for (const nid in o) {
          const arr = [].concat(o[nid].gifs || [], o[nid].images || [], o[nid].videos || []);
          for (const it of arr) { if (it && /\.mp4$/i.test(it.filename || "")) return (it.subfolder || "") + "/" + it.filename; }
        }
      }
    } catch (e) {}
  }
  // ③ 裸 comfy 相对路径（非 http、非 task）
  if (!/^https?:/i.test(s) && !/task_/.test(s)) {
    const pm = s.match(/([\w.-]+\/[^\s"'?]+\.mp4)/i);
    if (pm) return pm[1];
  }
  return "";
}

// 生成回填同一节点时会把 title 覆盖成 prompt 前 32 字（见宿主 generateNode：io 分支 title=Pn.slice(0,32)）。
// 这里用 items 的「nodeId→title」和「prompt→title」把画布上被覆盖的节点标题改回类型·名字，不动图片/prompt。
function renameNodes(ch, items) {
  try {
    const id2t = {}, p2t = {};
    (items || []).forEach((it) => {
      const t = it.title || "", p = it.prompt || "";
      if (!t) return;
      if (p && t === p.slice(0, 32)) return; // 标题已是 prompt 前 32 字（被覆盖），不当作正确名
      if (it.nodeId) id2t[it.nodeId] = t;
      if (p) p2t[p] = t;
    });
    if (!Object.keys(id2t).length && !Object.keys(p2t).length) return 0;
    const ns = (ch.getNodes && ch.getNodes()) || [];
    const ops = [];
    ns.forEach((n) => {
      let want = id2t[n.id];
      if (!want) { const p = (n.metadata && n.metadata.prompt) || ""; want = p2t[p]; }
      if (want && n.title !== want) ops.push({ type: "update_node", id: n.id, patch: { title: want } });
    });
    if (ops.length) ch.applyOps(ops);
    return ops.length;
  } catch (e) { return 0; }
}

async function runOnCanvas(host, made, log, opts) {
  const ch = (host && host.canvas) || host;
  const skipDone = !(opts && opts.regenAll);
  let order = [...made.filter((m) => m.kind === "asset"), ...made.filter((m) => m.kind === "shot")];
  if (skipDone) {
    const done = order.filter((m) => m.img).length;
    if (done) { order = order.filter((m) => !m.img); log(`跳过 ${done} 个已出图节点，只补跑 ${order.length} 个缺图/失败项`); }
  }
  if (!order.length) { log("没有需要跑的节点（都已出图）。要整批重来请点「批跑」。"); return; }
  const vidN = order.filter((m) => m.nodeType === "video").length;
  if (vidN) log(`含 ${vidN} 个 H3 视频镜头，单镜数分钟，请耐心等待`);
  for (const m of order) {
    const ntype = m.nodeType || "image";
    log(`${ntype === "video" ? "画布出片" : "画布出图"}：${m.title}`);
    try {
      await ch.generateNode(m.nodeId, ntype, m.prompt);
      const cap = ntype === "video" ? 900 : 300;
      let waited = 0;
      while (ch.isGenerating(m.nodeId) && waited < cap) { await sleep(3000); waited += 3; }
      if (ch.isGenerating(m.nodeId)) log(`  ${m.title} 超过 ${cap / 60} 分钟仍未完成，转下一个`, "ds-warn");
      try { ch.applyOps([{ type: "update_node", id: m.nodeId, patch: { title: m.title } }]); } catch (e) {}
    } catch (e) {
      log(`  跳过 ${m.title}：${String(e.message || e).slice(0, 80)}`);
    }
  }
  const rn = renameNodes(ch, made);
  log("画布跑图完成" + (rn ? `，已修复 ${rn} 个生成结果节点标题` : ""));
}

/* -------------------------------------------------------------------- UI */

function injectCss() {
  if (document.getElementById("ds-css")) return;
  const css = [
    ".ds-wrap{padding:10px 12px;font:13px/1.5 system-ui;color:#e5e7eb;overflow-y:auto;height:100%}",
    ".ds-wrap h4{margin:10px 0 6px;font-size:13px;color:#9ca3af;font-weight:600}",
    ".ds-wrap select,.ds-wrap textarea,.ds-wrap input{width:100%;box-sizing:border-box;background:#1f2937;border:1px solid #374151;border-radius:8px;color:#e5e7eb;padding:6px 8px;font:13px system-ui;margin-bottom:8px}",
    ".ds-wrap textarea{min-height:90px;resize:vertical}",
    ".ds-row2{display:flex;gap:8px}.ds-row2>div{flex:1}",
    ".ds-btn{background:#2563eb;color:#fff;border:none;border-radius:8px;padding:7px 10px;cursor:pointer;font:600 13px system-ui;margin:2px 4px 6px 0}",
    ".ds-btn:hover{background:#1d4ed8}.ds-btn.gray{background:#374151}.ds-btn.gray:hover{background:#4b5563}",
    ".ds-btn:disabled{opacity:.5;cursor:not-allowed}",
    ".ds-log{font-size:12px;color:#9ca3af;background:#0b0f19;border:1px solid #1f2937;border-radius:8px;padding:6px 8px;max-height:180px;overflow-y:auto;white-space:pre-wrap;margin-top:8px}",
    ".ds-ok{color:#34d399}.ds-err{color:#f87171}.ds-warn{color:#fbbf24}",
    ".ds-video{margin-top:8px}.ds-video a{color:#60a5fa}",
  ].join("");
  const s = document.createElement("style");
  s.id = "ds-css";
  s.textContent = css;
  document.head.appendChild(s);
}

function Panel({ host }) {
  const R = runtime().React;
  const st = R.useState;
  const [mode, setMode] = st("theme");
  const [text, setText] = st("");
  const [style, setStyle] = st(""); const [styles, setStyles] = st([]); const sObj = (styles || []).find(function (x) { return x.id === style; }); const styleText = sObj ? ("配方【" + sObj.label + "】：" + (sObj.desc || "")) : style;
  const [epsN, setEpsN] = st(1);
  const [shotsN, setShotsN] = st(6);
  const [title, setTitle] = st("未命名短剧");
  const [plan, setPlan] = st(null);
  const [studio, setStudio] = st(null);
  const [nodes, setNodes] = st(null);
  const [logLines, setLog] = st([]);
  const [busy, setBusy] = st(false);
  const [videoUrl, setVideoUrl] = st("");
  const [voices, setVoices] = st(function () { return loadVoices(); });
  const [videoShots, setVideoShots] = st(true); // 复选框已移除：镜头一律铺成视频节点（H3），不再受残留 localStorage 影响
  const [threeView, setThreeView] = st(function () { try { return localStorage.getItem("drama_studio_three_view") !== "0"; } catch (e) { return true; } });
  const chk = function (label, on, set, key) {
    return h("label", { style: { display: "flex", alignItems: "flex-start", gap: "6px", font: "12px/1.4 system-ui", color: "#9ca3af", margin: "3px 0" } },
      h("input", { type: "checkbox", checked: !!on, style: { width: "auto", margin: "2px 0 0", flex: "0 0 auto" }, onChange: function (e2) { const v = e2.target.checked; set(v); try { localStorage.setItem(key, v ? "1" : "0"); } catch (err) {} } }),
      label);
  };

  R.useEffect(() => {
    injectCss();
    get(PROXY + "/studio/api/image-gen/options").then(function (j2) { setStyles((j2 && j2.styles) || []); }).catch(function () {});
    try {
      const saved = JSON.parse(localStorage.getItem(LS_KEY) || "null");
      if (saved && saved.plan) { setPlan(saved.plan); setTitle(saved.title || ""); if (Array.isArray(saved.nodes) && saved.nodes.length) setNodes(saved.nodes); pushLog(`已恢复上次项目：${saved.title || ""}`); }
    } catch (e) {}
    // 种子计划：若同源存在 /drama_plan.json 则载入（用于绕开提取器直接铺六段式/批量计划）
    fetch("/drama_plan.json", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (j && j.plan && (j.plan.episodes || j.plan.assets)) {
        setPlan(j.plan); setTitle(j.title || "导入计划");
        try { localStorage.setItem(LS_KEY, JSON.stringify({ title: j.title || "导入计划", plan: j.plan })); } catch (e) {}
        const nsh = (j.plan.episodes || []).reduce((a, e) => a + ((e && e.shots) || []).length, 0);
        pushLog(`已从 drama_plan.json 载入：${(j.plan.assets || []).length} 资产 / ${nsh} 镜`, "ds-ok");
      }
    }).catch(function () {});
  }, []);

  function pushLog(msg, cls) {
    setLog((ls) => [...ls.slice(-80), { t: new Date().toLocaleTimeString(), msg: String(msg), cls: cls || "" }]);
  }
  function saveAll(p, extra) {
    try { localStorage.setItem(LS_KEY, JSON.stringify({ title, plan: p, ...extra })); } catch (e) {}
  }

  async function guard(fn) {
    setBusy(true);
    try { await fn(); } catch (e) { pushLog(String(e.message || e), "ds-err"); }
    setBusy(false);
  }

  function doExtract() {
    return guard(async () => {
      if (!text.trim()) { pushLog("请先输入文案/剧本/分镜脚本", "ds-err"); return; }
      llmNctx().then(() => pushLog(`本地 ${_modelLabel} 提取分镜与资产中…（长文案将自动分段）`, "ds-warn"));
      const p = await extractPlan(mode, text.trim(), styleText, epsN, shotsN, (m) => pushLog(m, "ds-warn"));
      if (!p.episodes || !p.episodes.length) throw new Error("LLM 输出缺少 episodes");
      p._style = style.trim();
      setPlan(p);
      saveAll(p);
      pushLog(`提取完成：${(p.assets || []).length} 个资产，${p.episodes.length} 集 / ${p.episodes.reduce((a, e) => a + (e.shots || []).length, 0)} 镜`, "ds-ok");
    });
  }

  function pickVoice(roleName, file) {
    if (!file) return;
    const ch = (host && host.canvas) || host;
    if (!ch || typeof ch.uploadMedia !== "function") { pushLog("宿主不支持上传音频", "ds-err"); return; }
    pushLog("上传参考音色：" + roleName + " ← " + file.name);
    Promise.resolve(ch.uploadMedia(file, "audio")).then(function (up) {
      const V = loadVoices();
      V[roleName] = { name: file.name, url: (up && up.url) || "", storageKey: (up && up.storageKey) || "", mimeType: (up && up.mimeType) || "audio/wav" };
      saveVoices(V); setVoices(V);
      pushLog("已挂参考音色：" + roleName + "（③铺节点会自动连到该角色出场的镜头）");
    }).catch(function (e) { pushLog("上传参考音色失败：" + roleName + " " + String((e && e.message) || e), "ds-err"); });
  }

  function clearVoice(roleName) {
    const V = loadVoices(); delete V[roleName]; saveVoices(V); setVoices(V);
    pushLog("已清除参考音色：" + roleName + "（将回退内置默认样音）");
  }

  function doPlace() {
    return guard(async () => {
      if (!plan) { pushLog("请先提取分镜", "ds-err"); return; }
      if (!plan._style && style.trim()) { plan._style = style.trim(); saveAll(plan); }
      const made = await placeOnCanvas(host, plan, pushLog, { threeView: threeView, videoShots: videoShots });
      setNodes(made);      saveAll(plan, { nodes: made });
    });
  }

  function doRunCanvas(regenAll) {
    return guard(async () => {
      let list = nodes;
      if (!list || !list.length) {
        list = rebuildNodesFromCanvas(host);
        if (list) { setNodes(list); pushLog(`已从画布恢复 ${list.length} 个节点`, "ds-warn"); }
      }
      if (!list) { pushLog("请先铺节点", "ds-err"); return; }
      await runOnCanvas(host, list, pushLog, { regenAll: !!regenAll });
      const withImgs = await captureCanvasImages(host, list, pushLog);
      setNodes(withImgs.slice());
      saveAll(plan, { nodes: withImgs, studio, videoUrl });
    });
  }

  function doClear() {
    return guard(async () => {
      clearDramaNodes(host, pushLog);
      setNodes(null);
    });
  }

  function doStudio() {
    return guard(async () => {
      if (!plan) { pushLog("请先提取分镜", "ds-err"); return; }
      pushLog("写入 Studio 项目库…", "ds-warn");
      const res = await syncToStudio(plan, { title, style, sourceText: text });
      setStudio(res);
      saveAll(plan, { studio: res, nodes });
      pushLog(`Studio 项目已建：project_id=${res.pid}，剧集 ${res.episodes.length} 集`, "ds-ok");
      if (nodes && nodes.some((m) => m.img)) {
        pushLog("回填画布已生成的图片到 Studio…", "ds-warn");
        await attachCanvasImages(`${PROXY}/studio`, res.pid, nodes, pushLog);
      }
    });
  }

  function doReuseFilm() {
    return guard(async () => {
      const ch = (host && host.canvas) || host;
      let list = (nodes && nodes.length) ? nodes : (rebuildNodesFromCanvas(host) || []);
      const shots = list.filter((x) => x.kind === "shot");
      if (!shots.length) { pushLog("画布上没有镜头节点，先「生产画布节点」", "ds-err"); return; }
      const vids = [];
      for (const m of shots) {
        const node = ch.getNode ? ch.getNode(m.nodeId) : null;
        const content = (node && node.metadata && node.metadata.content) || m.img || "";
        const file = await resolveComfyVideoFile(content);
        if (file) vids.push({ title: m.title || ("镜头" + (vids.length + 1)), prompt: m.prompt || "", file });
        else pushLog(`  跳过未出视频的镜头：${m.title || m.nodeId}`, "ds-warn");
      }
      if (!vids.length) throw new Error("没有已生成视频的镜头可复用（先「批跑/续跑」把视频跑出来）");
      pushLog(`复用 ${vids.length} 条画布视频，建 Studio 工程并合成…`, "ds-warn");
      const proj = await post(`${PROXY}/studio/api/projects`, { name: title || "整剧", kind: "短剧", description: "", style: "" });
      const pid = proj.id || (proj.project && proj.project.id);
      const ep = await post(`${PROXY}/studio/api/projects/${pid}/episodes`, { title: "第1集", seq: 1, script: "", duration: vids.length * 6 });
      const eid = ep.id || (ep.episode && ep.episode.id);
      const sc = await post(`${PROXY}/studio/api/episodes/${eid}/scenes`, { name: "场次1", synopsis: "" });
      const sid = sc.id || (sc.scene && sc.scene.id);
      for (const v of vids) {
        const sh = await post(`${PROXY}/studio/api/scenes/${sid}/shots`, { title: v.title, duration: 6, prompt: v.prompt });
        const shid = sh.id || (sh.shot && sh.shot.id);
        await jfetch(`${PROXY}/studio/api/shots/${shid}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "完成", note: JSON.stringify({ file: v.file, source: "canvas" }) }) });
      }
      const asm = await post(`${PROXY}/studio/api/film/assemble`, { episode_id: eid });
      const u = asm.url || "";
      setVideoUrl(u ? `${PROXY}/studio${u.startsWith("/") ? u : "/" + u}` : "");
      pushLog(`✓ 成片完成：用 ${asm.used} 镜，缺 ${(asm.missing || []).length}`, "ds-ok");
    });
  }

  const h = R.createElement;
  const btn = (label, fn, cls) => h("button", { className: `ds-btn ${cls || ""}`, disabled: busy, onClick: fn }, label);

  return h("div", { className: "ds-wrap" },
    h("h4", null, "① 输入"),
    h("select", { value: mode, onChange: (e) => setMode(e.target.value) },
      h("option", { value: "theme" }, "文案（一句话/大纲）"),
      h("option", { value: "script" }, "剧本（完整台词本）"),
      h("option", { value: "storyboard" }, "分镜脚本（逐镜列表）")),
    h("textarea", { placeholder: mode === "storyboard" ? "每行一个镜头，或粘贴 JSON 分镜" : "粘贴内容…", value: text, onChange: (e) => setText(e.target.value) }),
    h("div", { className: "ds-row2" },
      h("div", null, h("input", { placeholder: "剧名", value: title, onChange: (e) => setTitle(e.target.value) })),
      h("div", null, h("select", { value: style, onChange: (e) => setStyle(e.target.value), style: { width: "100%", padding: "6px 8px", font: "13px system-ui" } }, [{ id: "", label: "留空=自动套全局默认配方" }].concat(styles).map(function (s2) { return h("option", { value: s2.id }, s2.label || s2.id); })))),
    // 已移除「集数 / 每集镜头数」两个输入框（epsN 默认 1、shotsN 默认 6，提取逻辑不变）
    btn("② 提取分镜与资产（本地LLM）", doExtract),
    h("h4", null, "参考音色（可选，上传后 ③ 自动挂到该角色出场的镜头）"),
    (plan && plan.assets && plan.assets.filter(function (a) { return (a.type || "角色") === "角色"; }).length)
      ? plan.assets.filter(function (a) { return (a.type || "角色") === "角色"; }).map(function (a) {
          var v = voices[a.name];
          return h("div", { key: a.name, style: { display: "flex", alignItems: "center", gap: "6px", margin: "3px 0", font: "12px system-ui" } },
            h("span", { style: { flex: "0 0 76px", color: "#e5e7eb", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, title: a.name }, a.name),
            h("input", { type: "file", accept: "audio/*", style: { flex: "1", font: "11px system-ui", color: "#9ca3af", minWidth: "0" }, onChange: function (e) { var f = e.target.files && e.target.files[0]; if (f) pickVoice(a.name, f); e.target.value = ""; } }),
            v ? h("a", { href: "#", style: { flex: "0 0 auto", color: "#f87171", fontSize: "11px" }, onClick: function (ev) { ev.preventDefault(); clearVoice(a.name); } }, "清除")
              : h("span", { style: { flex: "0 0 auto", color: "#6b7280", fontSize: "11px" } }, hasDefaultVoice(a.name) ? "默认" : "—")
          );
        })
      : h("div", { style: { font: "12px system-ui", color: "#6b7280" } }, "提取分镜后这里会列出角色，逐个上传参考音色"),
    h("h4", null, "③ 画布"),
    // 已移除「角色铺三视图设定图 / 镜头铺成视频节点」两个复选框（threeView/videoShots 仍按 localStorage 默认 true，铺节点逻辑不变）
    btn("生产画布节点", doPlace, "gray"),
    btn("批跑", () => doRunCanvas(true), "gray"),
    btn("续跑", () => doRunCanvas(false), "gray"),
    // 已移除「修复节点名」「清理旧节点」两个按钮（renameNodes 仍被 runOnCanvas 自动调用；生产画布节点已自带重铺前清理；doClear/clearDramaNodes 保留为死代码）
    h("h4", null, "④ Studio 成片"),
    btn("一键成片(复用画布视频)", () => doReuseFilm(), "gray"),
    videoUrl ? h("div", { className: "ds-video" }, h("a", { href: videoUrl, target: "_blank", rel: "noreferrer" }, "▶ 打开成片")) : null,
    h("div", { className: "ds-log" },
      logLines.map((l, i) => h("div", { key: i, className: l.cls }, `[${l.t}] ${l.msg}`)))
  );
}

function apply(ctx) {
  try {
    var side = ctx && ctx.canvas && ctx.canvas.sidebar;
    if (!side || typeof side.register !== "function") return;
    ctx.effect(() => side.register({
      id: "drama-studio",
      title: "整剧创作",
      order: 25,
      Component: Panel,
    }));
  } catch (e) {
    console.warn("[drama-studio] apply failed:", e);
  }
}

export { apply, defaultEnabled, description, id, inject, name, version };
var id = plugin_default.id;
var name = plugin_default.name;
var version = plugin_default.version;
var description = plugin_default.description;
var defaultEnabled = plugin_default.defaultEnabled;
var inject = ["canvas"];

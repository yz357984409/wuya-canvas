export const inject = ["gateway"];

const PREVIEW_CLASS = "ModelPreviewOverrideKJ";
const MODEL_INPUT_RE = /^(model|unet|base_model|model_input|diffusion_model|sampler_model)$/i;
// 名称明确的非采样消费者（加载器/LoRA/模型补丁/调度/条件/检测）不插预览；
// 名称里带 Sampler/Guider 的一律保留，避免误伤自定义采样器。
const NON_SAMPLING_CONSUMER_RE = /SAM\d|Segment|Detect|Track|Restore|Loader|Lora|Patch|Sage|Conditioning|Sigmas|Plan|Scheduler|Speed|Accel|Turbo/i;
const AUDIO_MODEL_RE = /MelBand|RoFormer|Audio|Vocal|Song|Speech|TTS/i;

function isPreviewConsumer(node) {
    const classType = String(node?.class_type || "");
    if (AUDIO_MODEL_RE.test(classType)) return false;
    return /Sampler|Guider/i.test(classType) || !NON_SAMPLING_CONSUMER_RE.test(classType);
}

function isRef(value) {
    return Array.isArray(value) && value.length >= 2 && value[0] !== undefined && value[1] !== undefined;
}

function modelLinks(workflow) {
    const links = [];
    for (const [nodeId, node] of Object.entries(workflow || {})) {
        for (const [input, value] of Object.entries(node?.inputs || {})) {
            if (!MODEL_INPUT_RE.test(input) || !isRef(value)) continue;
            links.push({ nodeId, input, sourceId: String(value[0]) });
        }
    }
    return links;
}

function nextNodeId(workflow) {
    let max = 9000;
    for (const key of Object.keys(workflow || {})) {
        const value = Number(key);
        if (Number.isFinite(value) && value > max) max = value;
    }
    let candidate = max + 1;
    while (workflow[String(candidate)]) candidate += 1;
    return String(candidate);
}

function isH3Workflow(workflow) {
    for (const node of Object.values(workflow || {})) {
        const text = `${node?.class_type || ""} ${JSON.stringify(node?.inputs || {})}`;
        if (/MiniMaxH3|MinimaxH3|SelfLiftH3|h3[-_]/i.test(text)) return true;
    }
    return false;
}

function previewInputs(type, sourceId, workflow) {
    const video = type === "video";
    return {
        model: [sourceId, 0],
        max_resolution: 1024,
        jpeg_quality: 80,
        suppress_default_preview: true,
        preview_frames: video ? 8 : 1,
        preview_fps: 12,
        ...(video && isH3Workflow(workflow) ? { tiny_vae: "taeh3.safetensors" } : {}),
    };
}

/**
 * 给图像/视频 API 工作流插入 ModelPreviewOverrideKJ。
 * 不依赖采样器/加载器类名：按 MODEL 连线找“终端消费者”，
 * 只在这些入口前插入一次预览节点，兼容自定义采样器与模型链。
 */
export function injectPreviewNodes(workflow, { type } = {}) {
    if (!workflow || !["image", "video"].includes(type)) return workflow;
    const entries = Object.entries(workflow);
    if (entries.some(([, node]) => node?.class_type === PREVIEW_CLASS)) return workflow;

    const links = modelLinks(workflow);
    if (!links.length) return workflow;
    const outgoingModel = new Set(links.map((link) => link.sourceId));
    // 有 MODEL 输出继续向下游传的节点是模型链中间节点；终端才是采样/引导入口。
    const terminalLinks = links.filter((link) => !outgoingModel.has(link.nodeId) && isPreviewConsumer(workflow[link.nodeId]));
    if (!terminalLinks.length) return workflow;

    const consumersBySource = new Map();
    for (const link of terminalLinks) {
        if (!workflow[link.sourceId]) continue;
        if (!consumersBySource.has(link.sourceId)) consumersBySource.set(link.sourceId, []);
        consumersBySource.get(link.sourceId).push(link);
    }

    const next = structuredClone(workflow);
    for (const [sourceId, consumerLinks] of consumersBySource) {
        const previewId = nextNodeId(next);
        next[previewId] = {
            class_type: PREVIEW_CLASS,
            inputs: previewInputs(type, sourceId, workflow),
            _meta: { title: "生成预览" },
        };
        for (const link of consumerLinks) {
            next[link.nodeId].inputs[link.input] = [previewId, 0];
        }
    }
    return next;
}

export function apply(ctx) {
    ctx.effect(() => ctx.gateway.workflows.onImport((workflow, context) => injectPreviewNodes(workflow, context)));
    // 已有工作流没有持久化预览节点时，执行前兜底注入，避免必须重新导入。
    ctx.effect(() => ctx.gateway.workflows.onRun((workflow, context) => injectPreviewNodes(workflow, { ...context, type: context?.type || context?.mode })));
}

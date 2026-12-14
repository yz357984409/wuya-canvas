export const inject = ["gateway"];

const DRAFT_WORKFLOW = "video-h3-fused-draft";
const DRAFT_REF_WORKFLOW = "video-h3-fused-draft-ref";
const DRAFT_WORKFLOWS = new Set([DRAFT_WORKFLOW, DRAFT_REF_WORKFLOW]);
const VERIFIED_BASES = new Set([
    "minimax_h3_fl2va_pruned_int8_convrot.safetensors",
    "minimax-h3_singularity_ref2va_pruned_v1.3_int8.safetensors",
]);
const REF2VA_BASES = new Set(["minimax-h3_singularity_ref2va_pruned_v1.3_int8.safetensors"]);

function baseName(file) {
    return String(file || "").replace(/\\/g, "/").split("/").pop().toLowerCase();
}

function modelName(value) {
    const text = String(value || "").trim();
    const index = text.indexOf("::");
    return index >= 0 ? text.slice(index + 2).trim() : text;
}

function findUnet(workflow) {
    for (const node of Object.values(workflow || {})) {
        if (node?.class_type !== "UNETLoader") continue;
        const file = node.inputs?.unet_name;
        if (typeof file === "string" && file) return file;
    }
    return "";
}

export function apply(ctx) {
    const runtime = ctx.gateway.videos.getRuntime();
    ctx.effect(() =>
        ctx.gateway.requests.onBefore(
            (request) => {
                const workflow = request.entry?.id;
                if (request.route !== "videos" || !DRAFT_WORKFLOWS.has(workflow)) return;
                const raw = String(request.params?.draftParentModel || "").trim();
                if (!raw) {
                    throw new runtime.HttpError("极速草稿缺少主卡模型信息，无法同步底模", {
                        status: 400,
                        code: "missing_draft_base_model",
                    });
                }
                const name = modelName(raw);
                const found = runtime.registry.resolveModel(name, runtime.setup.loaderOptions?.() || {});
                if (!found) {
                    throw new runtime.HttpError(`未找到主卡模型：${name}`, {
                        status: 409,
                        code: "draft_base_model_not_found",
                    });
                }
                const entry = found.entry;
                if (entry.type !== "video" || !String(entry.id || "").startsWith("video-h3-")) {
                    throw new runtime.HttpError("极速草稿只适用于 H3 视频工作流；当前主卡不是 H3 架构，已停止，不会切换或降级模型", {
                        status: 409,
                        code: "draft_base_model_not_h3",
                    });
                }
                if (DRAFT_WORKFLOWS.has(entry.id)) {
                    throw new runtime.HttpError("主卡本身是极速草稿工作流，请在其来源主卡上重新生成", {
                        status: 409,
                        code: "draft_base_model_self",
                    });
                }
                const param = entry.baseModels?.param;
                const file = entry.mainModelFile || entry.baseModel || (param ? entry.baseModelParams?.[param] : "") || findUnet(entry.workflow);
                if (!file) {
                    throw new runtime.HttpError("主卡没有可用的 H3 底模文件，已停止", {
                        status: 409,
                        code: "draft_base_model_missing",
                    });
                }
                if (!VERIFIED_BASES.has(baseName(file))) {
                    throw new runtime.HttpError(`主卡底模 ${file} 尚未用 pi-H3 DWD 融合链验证；请先做同口径单组验证，或换回已验证底模，不会静默换模`, {
                        status: 409,
                        code: "draft_base_model_unverified",
                    });
                }
                if (workflow === DRAFT_REF_WORKFLOW && !REF2VA_BASES.has(baseName(file))) {
                    throw new runtime.HttpError(`多参草稿需要 Ref2VA 底模；主卡当前底模 ${file} 尚未验证多参，已停止，不会静默换模`, {
                        status: 409,
                        code: "draft_base_model_not_ref2va",
                    });
                }
                request.params.fusedDraftBaseModel = file;
                delete request.params.draftParentModel;
            },
            { order: 20 },
        ),
    );
}

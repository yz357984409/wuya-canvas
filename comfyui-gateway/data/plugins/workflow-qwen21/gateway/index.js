import { reorderQwenEditPrompt } from "./edit-prompt.js";
import { applyQwenHybridMode } from "./qwen-hybrid.js";

export const inject = ["gateway"];

class RequestError extends Error {
    constructor(message, { status = 400, code = "invalid_request" } = {}) {
        super(message);
        this.status = status;
        this.code = code;
    }
}

export function apply(ctx) {
    ctx.effect(() =>
        ctx.gateway.workflows.onBuild((workflow, context) =>
            applyQwenHybridMode(workflow, { entry: context?.entry, params: context?.params || {}, mode: context?.mode, logger: ctx.gateway.logger }),
        ),
    );
    ctx.effect(() =>
        ctx.gateway.requests.onBefore(
            (request) => {
                if (request.route !== "images.edits" || request.entry?.id !== "image-qwen21") return;
                const count = (request.files || []).length;
                if (!count) return;
                if (request.mode === "inpaint" && count !== 2) {
                    throw new RequestError("Qwen 局部重绘需要 2 张图：原图 + 二值蒙版", { code: "invalid_inpaint_media" });
                }
                if (request.mode === "remove" && count !== 2) {
                    throw new RequestError("Qwen 元素移除需要 2 张图：原图 + 二值蒙版", { code: "invalid_inpaint_media" });
                }
                if (request.mode === "edit" && count > 10) {
                    throw new RequestError("Qwen 多图编辑最多 10 张参考图", { code: "too_many_reference_images" });
                }
                if (request.mode === "outpaint" && count !== 1) {
                    throw new RequestError("Qwen 扩图需要且只接收 1 张原图", { code: "invalid_outpaint_media" });
                }
                if (request.mode === "edit" && count > 1) request.prompt = reorderQwenEditPrompt(request.prompt);
            },
            { order: 10 },
        ),
    );
}

import { normalizeH3ImageEditPrompt } from "./edit-prompt.js";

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
        ctx.gateway.requests.onBefore(
            (request) => {
                if (request.route !== "images.edits" || request.entry?.id !== "image-h3image" || request.mode !== "edit") return;
                const count = (request.files || []).length;
                if (count > 16) throw new RequestError("MiniMax H3-Image 多图编辑最多 16 张参考图", { code: "too_many_reference_images" });
                request.prompt = normalizeH3ImageEditPrompt(request.prompt, count);
            },
            { order: 10 },
        ),
    );
}

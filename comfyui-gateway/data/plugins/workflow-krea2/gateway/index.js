import { applyKrea2Mode } from "./krea2-mode.js";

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
        ctx.gateway.workflows.onRun(
            (workflow, context) => applyKrea2Mode(workflow, { entry: context?.entry, params: context?.params || {}, logger: ctx.gateway.logger }),
            { order: 10 },
        ),
    );
    ctx.effect(() =>
        ctx.gateway.requests.onBefore(
            (request) => {
                if (request.route === "images.edits" && request.entry?.id === "image-krea2-turbo") {
                    throw new RequestError("Krea2 只支持文生图，不支持参考图 / 图生图", { code: "reference_not_supported" });
                }
            },
            { order: 10 },
        ),
    );
}

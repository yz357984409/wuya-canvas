import { applyMossLayoutPrompt } from "./layout-prompt.js";
import { mossTierResolver } from "./moss-tier.js";

export const inject = ["gateway"];

export function apply(ctx) {
    ctx.effect(() => ctx.gateway.models.registerTierResolver(mossTierResolver));
    ctx.effect(() =>
        ctx.gateway.requests.onContext(
            (request) => {
                if (!String(request.entry?.id || "").startsWith("image-moss-")) return;
                applyMossLayoutPrompt(request.context);
            },
            { order: 10 },
        ),
    );
}

import { applyZImageAccel } from "./zimage-accel.js";

export const inject = ["gateway"];

export function apply(ctx) {
    ctx.effect(() =>
        ctx.gateway.workflows.onRun(
            (workflow, context) => applyZImageAccel(workflow, { entry: context?.entry, params: context?.params || {}, logger: ctx.gateway.logger }).workflow,
            { order: 10 },
        ),
    );
}

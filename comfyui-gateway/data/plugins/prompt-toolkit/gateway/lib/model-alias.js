import { MODEL_LOADER_SPECS } from "./model-loaders.js";

export function applyModelAliases(workflow, aliasFor, specs = MODEL_LOADER_SPECS) {
  if (typeof aliasFor !== "function") return workflow;
  let next = workflow;
  for (const spec of specs) {
    for (const [nodeId, node] of Object.entries(next || {})) {
      if (node?.class_type !== spec.classType) continue;
      const value = node.inputs?.[spec.input];
      if (typeof value !== "string") continue;
      const target = aliasFor(spec.classType, spec.input, value);
      if (!target || target === value) continue;
      if (next === workflow) next = { ...workflow };
      next[nodeId] = { ...node, inputs: { ...node.inputs, [spec.input]: target } };
    }
  }
  return next;
}

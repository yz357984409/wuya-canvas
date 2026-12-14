// infinite-canvas/plugins/canvas/video-toolkit-draft/src/video-draft.ts
var VIDEO_NODE_MAX = 420;
var FUSED_DRAFT_MODEL = "video-h3-fused-draft";
var FUSED_DRAFT_REF_MODEL = "video-h3-fused-draft-ref";
function fitWithin(width, height, maxWidth, maxHeight) {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const scale = Math.min(1, maxWidth / w, maxHeight / h);
  return { width: w * scale, height: h * scale };
}
function draftSecondsFrom(config) {
  const value = Number(config.videoSeconds);
  return Number.isFinite(value) && value > 0 ? String(value) : "5";
}
async function runVideoDraft({ node, host }) {
  const basePrompt = String(node.metadata?.composerContent ?? node.metadata?.prompt ?? "").trim();
  if (!basePrompt) {
    host.notify("warning", host.t("canvas.nodeToolbar.noPrompt"));
    return;
  }
  const config = host.getGenerationConfig(node.id, "video");
  const context = await host.getGenerationContext(node.id, basePrompt);
  const parentMode = String(config.videoMode || "frames");
  const draftMode = parentMode === "reference" ? "reference" : parentMode === "text" || !context.images.length ? "text" : "frames";
  const draftImages = draftMode === "reference" ? context.images.slice(0, 6) : draftMode === "frames" ? context.images.slice(0, 2) : [];
  if (draftMode === "reference" && !draftImages.length) {
    host.notify("warning", host.t("canvas.nodeToolbar.draftReferenceNeedsImage"));
    return;
  }
  if (context.videoCount || context.audioCount) {
    host.notify("info", host.t(draftMode === "reference" ? "canvas.nodeToolbar.draftReferenceIgnoresMedia" : "canvas.nodeToolbar.draftIgnoresMedia"));
  }
  const fastModel = host.ai.workflowModel(draftMode === "reference" ? FUSED_DRAFT_REF_MODEL : FUSED_DRAFT_MODEL);
  if (!fastModel) {
    host.notify("error", host.t("canvas.nodeToolbar.draftUnavailable"));
    return;
  }
  const draftFrameMode = draftMode === "frames" ? draftImages.length >= 2 ? "both" : String(config.frameMode || "") === "last" ? "last" : "first" : void 0;
  const draftSize = "832x480";
  const draftSeconds = draftSecondsFrom(config);
  const size = { width: 832, height: 480 };
  const params = {
    ...config.params?.seed !== void 0 ? { seed: config.params.seed } : {},
    draftParentModel: config.model
  };
  const childId = `video-draft-${crypto.randomUUID()}`;
  host.addNode({
    id: childId,
    type: "video",
    title: host.t("canvas.nodeToolbar.draftTitle"),
    position: { x: node.position.x + node.width + 96, y: node.position.y },
    width: size.width,
    height: size.height,
    metadata: {
      prompt: context.prompt,
      status: "loading",
      model: fastModel,
      vquality: "480",
      size: draftSize,
      seconds: draftSeconds,
      videoMode: draftMode,
      frameMode: draftFrameMode,
      params
    }
  });
  host.applyOps([
    { type: "connect_nodes", fromNodeId: node.id, toNodeId: childId },
    { type: "select_nodes", ids: [childId] }
  ]);
  host.openPanel(childId);
  const job = host.jobs.start({ nodeId: childId, sourceNodeId: node.id });
  const updatePreview = (preview) => {
    if (!preview) return;
    host.updateMetadata(childId, {
      previewUrl: preview.url,
      previewMime: preview.mime,
      previewStep: preview.step,
      previewTotal: preview.total
    });
  };
  const updateSteps = (steps) => {
    host.updateMetadata(childId, { stepProgress: steps });
  };
  try {
    const file = await host.ai.generateVideo(context.prompt, {
      model: fastModel,
      size: draftSize,
      seconds: draftSeconds,
      videoMode: draftMode,
      frameMode: draftFrameMode,
      vquality: "480",
      params,
      references: draftImages,
      signal: job.signal,
      onPreview: updatePreview,
      onSteps: updateSteps
    });
    const outputSize = fitWithin(file.width || 832, file.height || 480, VIDEO_NODE_MAX, VIDEO_NODE_MAX);
    host.updateNode(childId, { width: outputSize.width, height: outputSize.height });
    host.updateMetadata(childId, {
      content: file.url,
      storageKey: file.storageKey,
      status: "success",
      naturalWidth: file.width,
      naturalHeight: file.height,
      bytes: file.bytes,
      mimeType: file.mimeType || "video/mp4",
      durationMs: file.durationMs,
      prompt: context.prompt,
      model: fastModel,
      vquality: "480",
      size: draftSize,
      seconds: draftSeconds,
      videoMode: draftMode,
      frameMode: draftFrameMode,
      previewUrl: void 0,
      previewMime: void 0,
      previewStep: void 0,
      previewTotal: void 0,
      stepProgress: void 0,
      params
    });
  } catch (error) {
    if (job.signal.aborted) return;
    const messageText = error instanceof Error ? error.message : host.t("canvas.projectPage.generationFailed");
    host.updateMetadata(childId, {
      status: "error",
      errorDetails: messageText,
      previewUrl: void 0,
      previewMime: void 0,
      previewStep: void 0,
      previewTotal: void 0,
      stepProgress: void 0
    });
    host.notify("error", messageText);
  } finally {
    job.finish();
  }
}

// infinite-canvas/plugins/canvas/video-toolkit-draft/src/index.js
var runtime = () => globalThis.InfiniteCanvasRuntime;
function icon(name2) {
  const Icon = runtime().lucide?.[name2];
  return Icon ? runtime().React.createElement(Icon, { className: "size-4" }) : "\u2022";
}
var id = "video-toolkit-draft";
var name = "\u6781\u901F\u8349\u7A3F";
var version = "1.2.2";
var defaultEnabled = true;
var description = "\u89C6\u9891\u5361\u6781\u901F\u8349\u7A3F\uFF1Api-H3 FL2VA \u878D\u5408\u94FE\uFF0C\u652F\u6301\u6587\u751F/\u9996\u5C3E\u5E27/\u56FE\u7247\u591A\u53C2\uFF0C480P\uFF0C\u65F6\u957F\u8DDF\u968F\u4E3B\u5361\uFF0C\u5E95\u6A21\u8DDF\u968F\u4E3B\u5361\u5F53\u524D\u4E3B\u6A21\u578B\u3002";
var inject = ["canvas"];
function apply(ctx) {
  const t = (key, options) => ctx.canvas.i18n.t(key, options);
  ctx.effect(
    () => ctx.canvas.tools.register({
      id: "video.draft",
      run: ({ node, host }) => runVideoDraft({ node, host })
    })
  );
  ctx.effect(
    () => ctx.canvas.actions.register({
      id: "video-toolkit-draft.draft",
      title: t("canvas.nodeToolbar.draftTitle"),
      label: t("canvas.nodeToolbar.draft"),
      icon: icon("Zap"),
      toolbarBefore: "uploadVideo",
      toolbarOrder: 20,
      when: (node) => node.type === "video",
      run: ({ node, host }) => runVideoDraft({ node, host })
    })
  );
}
export {
  apply,
  defaultEnabled,
  description,
  id,
  inject,
  name,
  version
};

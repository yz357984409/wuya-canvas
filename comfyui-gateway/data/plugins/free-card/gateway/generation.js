export function createFreeWorkflowRoutes({ freeWorkflows, freeWorkflowRuntime, comfy, tasks, helpers, outputs, config, logger, setup }) {
  const { HttpError } = helpers;

  const requireFreeWorkflow = (id) => {
    const entry = freeWorkflows.get(id);
    if (!entry) throw new HttpError("自由卡片不存在", { status: 404, code: "free_workflow_not_found" });
    return entry;
  };
function parseFreeTexts(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string" || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function freeEffectivePrompt(entry, texts, prompt, primaryText = null) {
  const binding = primaryText?.node !== undefined && primaryText?.input ? primaryText : entry?.bindings?.prompt;
  if (!binding) return String(prompt || "");
  const match = (Array.isArray(texts) ? texts : []).find(
    (item) => String(item?.node ?? "") === String(binding.node) && String(item?.input ?? "") === String(binding.input),
  );
  return String(match?.value ?? prompt ?? "");
}

function parsePrimaryText(value) {
  if (!value) return null;
  let parsed = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!parsed || parsed.node === undefined || !parsed.input) return null;
  return { node: String(parsed.node), input: String(parsed.input) };
}

function orderedPromptImages(files = []) {
  const byName = new Map(files.filter((file) => file?.buffer).map((file) => [file.fieldname, file]));
  const ordered = [];
  const take = (name) => {
    const file = byName.get(name);
    if (!file) return;
    byName.delete(name);
    ordered.push(file);
  };
  take("image");
  take("image1");
  take("images");
  for (let index = 2; index <= 15; index += 1) take(`image${index}`);
  for (const file of files) {
    if (ordered.length >= 15) break;
    if (file?.buffer && /image|frame/i.test(file.fieldname || "") && !ordered.includes(file)) ordered.push(file);
  }
  return ordered.slice(0, 15);
}

  const images = async (req, res) => {
    const entry = requireFreeWorkflow(req.params.id);
    await freeWorkflows.ensureBindings(entry);
    if (entry.bindings?.outputType !== "image") {
      throw new HttpError("这个自由卡片不是图片工作流", { status: 400, code: "free_workflow_not_image" });
    }
    const body = req.body || {};
    const prompt = String(body.prompt || "");
    const texts = parseFreeTexts(body.texts);
    const primaryText = parsePrimaryText(body.primaryText);
    const flow = await freeWorkflows.resolveFlow(entry, parseFreeTexts(body.enableGroups), String(body.flowId || ""));
    const effectivePrompt = freeEffectivePrompt({ bindings: flow.bindings }, texts, prompt, primaryText);
    const promptBinding = primaryText || flow.bindings?.prompt;
    if (promptBinding && !effectivePrompt.trim()) {
      throw new HttpError("这个工作流需要正向提示词", { status: 400, code: "missing_prompt" });
    }
    const uploadedImages = await helpers.uploadImages(comfy, orderedPromptImages(req.files || []));
    const maskFile = (req.files || []).find((file) => file?.buffer && file.fieldname === "mask");
    const maskImage = maskFile ? (await helpers.uploadImages(comfy, [maskFile]))[0] : undefined;
    const parsedSize = helpers.parseSize(body.size);
    let workflow = freeWorkflows.applyFreeInputs(flow.workflow, flow.bindings, {
      prompt: effectivePrompt,
      texts,
      uploadedImages,
      maskImage,
      size: parsedSize ? { width: parsedSize.width, height: parsedSize.height } : undefined,
      count: body.n ?? body.count,
      seed: body.seed,
      seedFixed: body.seedFixed,
      ratio: body.ratio,
      bypassStages: parseFreeTexts(body.bypassStages),
      keepOutputs: flow.outputs,
      primaryText,
    });
    workflow = freeWorkflows.applyFreeFields(workflow, flow.page ? freeWorkflows.normalizeFreeFields(parseFreeTexts(body.fields)) : entry.params || [], helpers.parseParams(body.params));
    const loras = parseFreeTexts(body.loras);
    const abort = helpers.abortOnDisconnect(req, res, helpers.registerActiveRequest);
    let result;
    try {
      result = await helpers.runWorkflow({
        entry: { name: entry.name, type: "image", workflow, bindings: {}, defaults: {}, presets: {} },
        context: helpers.buildContext({ prompt: effectivePrompt, count: 1, params: { loras } }),
        comfy,
        timeoutMs: config.requestTimeoutMs,
        pollIntervalMs: config.pollIntervalMs,
        signal: abort.signal,
        requestId: req.id,
        modelAliasFor: setup.modelAliasFor,
        loaderSpecs: setup.modelLoaderSpecs?.(),
        loraCatalog: setup.loraNames(),
        includePreviewOutputs: true,
        logger,
      });
    } catch (error) {
      if (abort.signal.aborted) {
        logger.info(`free image ${entry.name} 请求被客户端中断 ${req.id}`);
        return;
      }
      throw error;
    } finally {
      abort.cleanup();
    }
    const imageFiles = result.files.filter((file) => /^image\//i.test(file.mimeType) || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.filename));
    const classified = outputs.classifyFreeWorkflowOutputs(imageFiles, {
      flowOutputs: flow.outputs?.length ? flow.outputs : outputs.freeWorkflowOutputOrder(entry, flow.page),
      nodeTitles: outputs.freeWorkflowNodeTitles(result.workflow),
      workflow: result.workflow,
    });
    if (!classified.selectedFiles.length) {
      throw new HttpError("自由工作流没有返回可展示的图片输出", { status: 502, code: "no_media_outputs", details: { warnings: classified.warnings } });
    }
    logger.info(`free image ${entry.name} -> ${result.promptId} (${classified.selectedFiles.length} file(s), ${classified.outputs.length} output node(s)${classified.previewFallback ? ", preview fallback" : ""}) ${req.id}`);
    const responseFormat = String(body.response_format || "b64_json").toLowerCase();
    const encoded = new Map();
    const encodeFile = async (file) => {
      if (encoded.has(file)) return encoded.get(file);
      let payload;
      if (responseFormat === "url") {
        const saved = await tasks.saveOutput(helpers.randomId("img_"), file.buffer, helpers.extFromMime(file.mimeType, file.filename, "png"));
        payload = { url: helpers.absoluteTaskUrl(config, req, saved.url) };
      } else {
        payload = { b64_json: file.buffer.toString("base64") };
      }
      encoded.set(file, payload);
      return payload;
    };
    const data = [];
    for (const file of classified.selectedFiles) data.push(await encodeFile(file));
    const outputGroups = [];
    for (const output of classified.outputs) {
      const entries = [];
      for (const file of output.files) {
        const payload = await encodeFile(file);
        entries.push({ filename: file.filename, subfolder: file.subfolder || "", mimeType: file.mimeType, ...payload });
      }
      outputGroups.push({ nodeId: output.nodeId, title: output.title, type: output.type, preview: output.preview, kind: output.kind, entries });
    }
    res.json({ created: Math.floor(Date.now() / 1000), data, outputs: outputGroups, primaryNodeId: classified.primaryNodeId, previewFallback: classified.previewFallback, warnings: classified.warnings });
  };

  const videos = async (req, res) => {
    const entry = requireFreeWorkflow(req.params.id);
    await freeWorkflows.ensureBindings(entry);
    if (entry.bindings?.outputType !== "video") {
      throw new HttpError("这个自由卡片不是视频工作流", { status: 400, code: "free_workflow_not_video" });
    }
    const body = req.body || {};
    const prompt = String(body.prompt || "");
    const texts = parseFreeTexts(body.texts);
    const primaryText = parsePrimaryText(body.primaryText);
    const flow = await freeWorkflows.resolveFlow(entry, parseFreeTexts(body.enableGroups), String(body.flowId || ""));
    const effectivePrompt = freeEffectivePrompt({ bindings: flow.bindings }, texts, prompt, primaryText);
    const promptBinding = primaryText || flow.bindings?.prompt;
    if (promptBinding && !effectivePrompt.trim()) {
      throw new HttpError("这个工作流需要正向提示词", { status: 400, code: "missing_prompt" });
    }
    const uploadedImages = await helpers.uploadImages(comfy, orderedPromptImages(req.files || []));
    const parsedSize = helpers.parseSize(body.size);
    let workflow = freeWorkflows.applyFreeInputs(flow.workflow, flow.bindings, {
      prompt: effectivePrompt,
      texts,
      uploadedImages,
      size: parsedSize ? { width: parsedSize.width, height: parsedSize.height } : undefined,
      count: body.n ?? body.count,
      seed: body.seed,
      seedFixed: body.seedFixed,
      ratio: body.ratio,
      bypassStages: parseFreeTexts(body.bypassStages),
      keepOutputs: flow.outputs,
      primaryText,
    });
    workflow = freeWorkflows.applyFreeFields(workflow, flow.page ? freeWorkflows.normalizeFreeFields(parseFreeTexts(body.fields)) : entry.params || [], helpers.parseParams(body.params));
    const loras = parseFreeTexts(body.loras);
    const task = tasks.create({
      model: entry.name,
      request: {
        prompt: effectivePrompt,
        size: body.size,
        images: uploadedImages.map((image) => image.name),
      },
    });
    tasks.enqueue(task, async (_task, progress, signal) => {
      const result = await helpers.runVideo({
        entry: { name: entry.name, type: "video", workflow, bindings: {}, defaults: {}, presets: {} },
        context: helpers.buildContext({ prompt: effectivePrompt, count: 1, params: { loras } }),
        comfy,
        timeoutMs: config.videoTimeoutMs,
        pollIntervalMs: config.pollIntervalMs,
        signal,
        requestId: req.id,
        modelAliasFor: setup.modelAliasFor,
        loaderSpecs: setup.modelLoaderSpecs?.(),
        loraCatalog: setup.loraNames(),
        includePreviewOutputs: true,
        onProgress: progress,
        logger,
      });
      const file = result.files[0];
      return {
        buffer: file.buffer,
        ext: helpers.extFromMime(file.mimeType, file.filename, "mp4"),
        mimeType: file.mimeType,
        promptId: result.promptId,
      };
    });
    logger.info(`free video ${entry.name} queued ${task.id} ${req.id}`);
    res.json({ id: task.id, object: "video", status: "queued", progress: 0, created_at: Math.floor(Date.now() / 1000) });
  };
  return { images, videos };
}

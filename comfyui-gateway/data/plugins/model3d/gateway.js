import crypto from "node:crypto";
import fs from "node:fs";
import { buildScene3dPrompt, evaluateScene3dMetrics, placeSource, prepareSeamAssets, resolveScene3dPython, scene3dScriptPath, SCENE3D_PANO_ID, SCENE3D_SEAM_ID, stitchPanorama } from "./scene3d.js";

export const inject = ["gateway"];

export function apply(ctx) {
    const gateway = ctx.gateway;
    const { registry, setup, config, tasks, comfy, logger, upload } = gateway;
    const {
        reloadRegistryAndSnapshot,
        registerActiveRequest,
        imageFilesFrom,
        uploadImages,
        buildContext,
        runWorkflow,
        abortOnDisconnect,
        absoluteTaskUrl,
        randomId,
        extFromMime,
        parseParams,
        workflowAvailabilityProblem,
        inferComfyRootFromFolderPaths,
        HttpError,
    } = gateway.helpers;
    const router = gateway.createRouter();

    router.get("/plugins/model3d/version", (_req, res) => {
        res.json({ ok: true, plugin: "model3d", version: "1.0.0", hotReload: 2 });
    });

  router.post("/v1/images/scene3d", upload.any(), async (req, res) => {
    await reloadRegistryAndSnapshot();
    const body = req.body || {};
    const panoEntry = registry.resolve(SCENE3D_PANO_ID);
    const seamEntry = registry.resolve(SCENE3D_SEAM_ID);
    if (!panoEntry || !seamEntry) {
      throw new HttpError("3D 场景工作流未注册", { status: 500, code: "missing_scene3d_workflow" });
    }
    for (const entry of [panoEntry, seamEntry]) {
      const unavailable = workflowAvailabilityProblem(setup, entry);
      if (unavailable) throw new HttpError(unavailable.message, { status: 409, code: unavailable.code, details: unavailable.details });
    }
    const files = imageFilesFrom(req.files || []);
    if (!files.length) throw new HttpError("3D 场景缺少输入图片", { status: 400, code: "missing_image" });
    const inputFile = files[0];
    const python = resolveScene3dPython({ comfyDir: config.comfyDir || inferComfyRootFromFolderPaths(setup.folderPaths?.() || {}) });
    const script = scene3dScriptPath();
    if (!python || !fs.existsSync(script)) {
      throw new HttpError("3D 场景缺少图像处理环境（Pillow/numpy/cv2）。可复制给 AI Agent：设置 SCENE3D_PYTHON 指向 ComfyUI 的 python_embeded，或安装 Pillow/numpy/opencv-python 后重试。", {
        status: 500,
        code: "missing_scene3d_image_runtime",
      });
    }
    const maxAttempts = Math.max(1, Math.min(3, Number(body.attempts) || 3));
    let baseSeed = Number(body.seed);
    if (!Number.isFinite(baseSeed) || baseSeed <= 0) baseSeed = crypto.randomInt(1, 2147483647);
    baseSeed = Math.trunc(baseSeed) % 2147483647 || 1;
    const sceneText = String(body.prompt ?? body.scene ?? "").trim();
    const readOffset = (value) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : 0.5;
    };
    const offsetX = readOffset(body.offsetX ?? body.offset_x);
    const offsetY = readOffset(body.offsetY ?? body.offset_y);
    const prompt = buildScene3dPrompt(sceneText);
    const task = tasks.create({
      model: "image-scene-3d",
      request: { prompt: sceneText, seed: baseSeed, attempts: maxAttempts, offsetX, offsetY },
    });
    tasks.enqueue(task, async (_task, onProgress, signal) => {
      const report = (progress, phase, promptId) => {
        onProgress(promptId ? { progress, phase, promptId } : { progress, phase });
      };
      let lastPromptId = null;
      try {
        let lastMetrics = null;
        let lastReasons = [];
        for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
          if (signal.aborted) throw Object.assign(new Error("任务已取消"), { code: "cancelled" });
          const seed = ((baseSeed + attempt - 1 - 1) % 2147483647) + 1;
          report(0.08, "扩全景");
          const placed = await placeSource({
            python,
            script,
            inputBuffer: inputFile.buffer,
            offsetX,
            offsetY,
            signal,
          });
          const uploadedPlaced = await uploadImages(comfy, [
            { buffer: placed.buffer, originalname: `scene3d_placed_${seed}.png`, mimetype: "image/png" },
          ]);
          const panoContext = buildContext({ prompt, count: 1, images: [inputFile], uploadedImages: uploadedPlaced, params: { seed } });
          const pano = await runWorkflow({
            entry: panoEntry,
            context: panoContext,
            comfy,
            timeoutMs: config.requestTimeoutMs,
            pollIntervalMs: config.pollIntervalMs,
            signal,
            requestId: task.id,
            logger,
            loraCatalog: setup.loraNames(),
            modelAliasFor: setup.modelAliasFor,
            loaderSpecs: setup.modelLoaderSpecs?.(),
          });
          lastPromptId = pano.promptId;
          report(0.4, "扩全景", pano.promptId);
          const panoFile = pano.files.find((file) => /^image\//i.test(file.mimeType)) || pano.files[0];
          if (!panoFile) throw new Error("H3 全景扩图没有返回图片");
          await comfy.freeMemory().catch(() => {});

          report(0.45, "修缝");
          const assets = await prepareSeamAssets({
            python,
            script,
            panoBuffer: panoFile.buffer,
            inputBuffer: inputFile.buffer,
            signal,
          });
          const uploadedSeam = await uploadImages(comfy, [
            { buffer: assets.stripBuffer, originalname: `scene3d_strip_${seed}.png`, mimetype: "image/png" },
            { buffer: assets.maskBuffer, originalname: `scene3d_mask_${seed}.png`, mimetype: "image/png" },
          ]);
          const seamContext = buildContext({ count: 1, uploadedImages: uploadedSeam, params: { seed } });
          const seam = await runWorkflow({
            entry: seamEntry,
            context: seamContext,
            comfy,
            timeoutMs: config.requestTimeoutMs,
            pollIntervalMs: config.pollIntervalMs,
            signal,
            requestId: task.id,
            logger,
            loraCatalog: setup.loraNames(),
            modelAliasFor: setup.modelAliasFor,
            loaderSpecs: setup.modelLoaderSpecs?.(),
          });
          report(0.7, "修缝", seam.promptId);
          const seamFile = seam.files.find((file) => /^image\//i.test(file.mimeType)) || seam.files[0];
          if (!seamFile) throw new Error("Qwen 接缝修复没有返回图片");
          await comfy.freeMemory().catch(() => {});

          report(0.78, "建场景");
          const stitched = await stitchPanorama({
            python,
            script,
            panoBuffer: panoFile.buffer,
            repairedBuffer: seamFile.buffer,
            maskBuffer: assets.maskBuffer,
            inputBuffer: inputFile.buffer,
            signal,
          });
          const gate = evaluateScene3dMetrics(stitched.metrics);
          lastMetrics = { ...stitched.metrics, person_single: gate.person };
          lastReasons = gate.reasons;
          logger.info(
            `scene3d attempt ${attempt}/${maxAttempts} seed=${seed} mae=${lastMetrics.edge_mae ?? "-"} luma=${lastMetrics.luma_delta ?? "-"} person=${gate.person} passed=${gate.passed} ${task.id}`,
          );
          if (gate.passed) {
            report(0.95, "建场景", seam.promptId);
            return { buffer: stitched.buffer, ext: "png", mimeType: "image/png", promptId: seam.promptId };
          }
          await comfy.freeMemory().catch(() => {});
        }
        const error = new Error(
          `3D 场景质量门未通过（${maxAttempts} 个种子）：${lastReasons.join("；")}。可复制给 AI Agent：重试 /v1/images/scene3d，换更清晰的主体图或缩短场景描述；若连续失败，检查 H3-Image 与 Qwen 2.1 的节点/权重是否齐全。`,
        );
        error.code = "scene3d_quality_rejected";
        error.details = { attempts: maxAttempts, base_seed: baseSeed, last_metrics: lastMetrics, reasons: lastReasons };
        throw error;
      } catch (error) {
        if (lastPromptId) {
          logger.info(`scene3d task ${task.id} failed after prompt ${lastPromptId}: ${error?.message || error}`);
        }
        throw error;
      } finally {
        await comfy.freeMemory().catch(() => {});
      }
    });
    res.status(202).json({ id: task.id, taskId: task.id, status: task.status, progress: task.progress });
  });

    ctx.effect(() => gateway.routes.mount("model3d", router));
}

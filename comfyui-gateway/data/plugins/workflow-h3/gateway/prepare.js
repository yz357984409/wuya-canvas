import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { alignViggleFramesUp, VIGGLE_MAX_FRAMES, VIGGLE_MIN_FRAMES } from "./h3-frames.js";
import { ensureSourceAudio, extractVideoFrame, extractVideoFrames, flattenViggleReferences, planViggleSegments, scoreVideoFrames } from "./viggle-long.js";

export function mountVigglePrepareRoutes(router, runtime) {
  const { config, logger, comfy, tasks, uploadImages, HttpError, randomId, sleep, nowIso, extFromMime, mediaPixelSize, resources, registry, setup, buildContext, runImage, requireModel, probeVideoInfo, orderedVideoFiles, orderedVideoRefFiles } = runtime;
  const vigglePrepareJobs = new Map();
  let vigglePrepareActive = null;
  const VIGGLE_PREPARE_MIN_FREE_MB = Number(runtime.processEnv?.VIGGLE_PREPARE_MIN_FREE_MB || 8000);
  const prepareResponse = (req, job) => ({
    id: job.id,
    status: job.status,
    step: job.step,
    progress: job.progress,
    frame: job.frame,
    pin: job.pin,
    image: job.image ? { ...job.image, url: absoluteTaskUrl(config, req, job.image.url) } : null,
    selection: job.selection
      ? {
          ...job.selection,
          candidates: (job.selection.candidates || []).map((candidate) => ({
            ...candidate,
            thumbUrl: candidate.thumbUrl ? absoluteTaskUrl(config, req, candidate.thumbUrl) : undefined,
          })),
        }
      : null,
    error: job.error ? { message: job.error.message || String(job.error), code: job.error.code || "prepare_failed" } : null,
    video: job.video ? { ...job.video, url: absoluteTaskUrl(config, req, job.video.url) } : null,
    meta: job.meta || null,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  });
  const retirePrepareJob = (id) => {
    const timer = setTimeout(() => vigglePrepareJobs.delete(id), 30 * 60 * 1000);
    timer.unref?.();
  };

  router.post("/v1/viggle/prepare-frame", runtime.upload.any(), async (req, res) => {
    const body = req.body || {};
    const source = orderedVideoRefFiles(req.files || [])[0];
    const prompt = String(body.prompt || "").trim();
    const prepareMode = String(body.mode || "").trim().toLowerCase();
    const swapSelfProduce = prepareMode === "swap-selfproduce" || (prepareMode === "" && String(body.viggleMode || "").toLowerCase() === "swap");
    if (swapSelfProduce) {
      throw new HttpError("换人已改为一次生成：直接调用 /v1/videos（自动编译六段式与自动 pins），不再使用 prepare-frame", { status: 410, code: "swap_selfproduce_retired" });
    }
    if (!source) throw new HttpError("缺少源视频", { status: 400, code: "missing_source_video" });
    if (!prompt) throw new HttpError(swapSelfProduce ? "换人自产目标帧需要提示词（六段式）" : "视频编辑需要编辑指令（想改什么）", { status: 400, code: swapSelfProduce ? "missing_prompt" : "missing_edit_prompt" });
    if (vigglePrepareActive) throw new HttpError("已有参考帧制备任务在跑，请稍后再试", { status: 409, code: "prepare_busy" });

    const probes = config.comfyDir
      ? [path.join(config.comfyDir, "ffprobe.exe"), path.join(config.comfyDir, "..", "ffprobe.exe"), path.join(config.comfyDir, "ffmpeg", "bin", "ffprobe.exe")]
      : [];
    const info = probeVideoInfo(source, probes);
    const reported = Number(body.source_duration_seconds);
    const seconds = info.duration > 0 ? info.duration : (Number.isFinite(reported) && reported > 0 ? reported : 0);
    const sourceFrames = info.duration > 0 ? Math.round(info.duration * 24) : framesFromSeconds(seconds);
    if (!sourceFrames || sourceFrames < VIGGLE_MIN_FRAMES) {
      throw new HttpError(`源视频至少需要 3.75 秒（90 帧），当前约 ${(Math.max(0, sourceFrames) / 24).toFixed(2)} 秒`, { status: 400, code: "source_video_too_short" });
    }
    if (swapSelfProduce) {
      const refFiles = orderedVideoFiles(req.files || []);
      if (!refFiles.length || refFiles.length > 4) {
        throw new HttpError("换人自产目标帧需要 1–4 张角色参考图", { status: 400, code: "invalid_reference_images" });
      }
      const rawTarget = String(body.pin ?? "").trim();
      let targetFrame = 20;
      if (rawTarget) {
        const pin = Number(rawTarget);
        if (!Number.isInteger(pin) || pin <= 0 || pin >= 90) {
          throw new HttpError("目标帧必须是 1–89 的整数（第一遍固定 90 帧）", { status: 400, code: "invalid_pins", details: { pin, frames: 90 } });
        }
        targetFrame = pin;
      }
      const job = {
        id: randomId("viggle_prepare_"),
        status: "queued",
        step: "selfproduce",
        progress: 0,
        frame: targetFrame,
        pin: targetFrame,
        image: null,
        selection: null,
        meta: null,
        error: null,
        createdAt: nowIso(),
        updatedAt: nowIso(),
        controller: new AbortController(),
      };
      vigglePrepareJobs.set(job.id, job);
      vigglePrepareActive = job;
      res.status(202).json(prepareResponse(req, job));
      logger.info(`Viggle 自产目标帧开始 ${job.id} target=${targetFrame} sourceFrames=${sourceFrames} refs=${refFiles.length}`);
      const run = async () => {
        const signal = job.controller.signal;
        try {
          job.status = "running";
          job.step = "selfproduce";
          job.progress = 0.1;
          job.updatedAt = nowIso();
          const ffmpegConfig = { ...config, comfyDir: config.comfyDir || resources.comfyRoot?.() || "" };
          let freeMb = null;
          try {
            const stats = await comfy.systemStats();
            const device = Array.isArray(stats?.devices) ? stats.devices[0] : null;
            const free = Number(device?.vram_free ?? device?.vramFree ?? 0);
            if (free > 0) freeMb = Math.round(free / (1024 * 1024));
          } catch (error) {
            logger.warn(`读取 ComfyUI 显存失败，跳过自产目标帧预检：${error.message}`);
          }
          if (freeMb !== null && freeMb < VIGGLE_PREPARE_MIN_FREE_MB) {
            throw new HttpError(`显存不足：当前空闲 ${freeMb}MB，自产目标帧至少需要 ${VIGGLE_PREPARE_MIN_FREE_MB}MB；请先释放显存`, { status: 409, code: "insufficient_vram" });
          }
          const patchedSource = await ensureSourceAudio(source, ffmpegConfig);
          const refs = await flattenViggleReferences(refFiles, patchedSource, ffmpegConfig);
          const uploadedImages = await uploadImages(comfy, refs);
          const uploadedVideos = await uploadImages(comfy, [patchedSource]);
          const entry = requireModel(registry, setup, "video-h3-viggle-swap", "video");
          const firstContext = buildContext({
            prompt,
            size: body.size,
            count: 1,
            quality: body.resolution_name,
            seconds: 90 / 24,
            mode: "reference",
            images: refs,
            uploadedImages,
            uploadedVideos,
            params: { pins: "17", sage: "auto", short_edge: 480, ...(body.seed != null ? { seed: body.seed } : {}) },
          });
          firstContext.sourceVideoFrames = 90;
          firstContext.sourceTotalFrames = 90;
          let first;
          try {
            first = await runVideo({
              entry,
              context: firstContext,
              comfy,
              timeoutMs: config.videoTimeoutMs,
              pollIntervalMs: config.pollIntervalMs,
              signal,
              requestId: req.id,
              onProgress: (event) => {
                job.progress = Math.min(0.5, 0.1 + (Number(event?.progress) || 0) * 0.4);
                job.updatedAt = nowIso();
              },
              logger,
              loraCatalog: setup.loraNames(),
              modelAliasFor: setup.modelAliasFor,
              loaderSpecs: setup.modelLoaderSpecs?.(),
            });
          } catch (error) {
            if (signal.aborted) throw new HttpError("制备已取消", { status: 400, code: "cancelled" });
            throw new HttpError(`第一遍 Viggle 自产失败：${error.message || error}；请检查参考图/显存后重试，或手动上传目标帧`, { status: 422, code: "selfproduce_failed", details: { cause: error.code || "" } });
          }
          const firstVideo = first.files?.find((file) => /^video\//i.test(file.mimeType) || /\.(mp4|webm|mov)$/i.test(file.filename));
          if (!firstVideo?.buffer?.length) throw new HttpError("第一遍 Viggle 没有返回视频；请手动上传目标帧", { status: 422, code: "selfproduce_failed" });
          if (signal.aborted) throw new HttpError("制备已取消", { status: 400, code: "cancelled" });
          job.step = "extract";
          job.progress = 0.6;
          job.updatedAt = nowIso();
          let extracted;
          try {
            extracted = await extractVideoFrame({ buffer: firstVideo.buffer, mimetype: firstVideo.mimeType || "video/mp4", originalname: firstVideo.filename || "selfproduce.mp4" }, { frame: targetFrame, config: ffmpegConfig });
          } catch (error) {
            throw new HttpError(`第一遍已生成，但抽第 ${targetFrame} 帧失败：${error.message}；请手动上传目标帧`, { status: 422, code: "target_frame_extract_failed" });
          }
          const size = mediaPixelSize(extracted.buffer, "image/png", extracted.filename);
          const saved = await tasks.saveOutput(randomId("viggle_target_"), extracted.buffer, "png");
          job.image = { url: saved.url, name: path.basename(saved.file), width: size?.width || 0, height: size?.height || 0, bytes: saved.bytes };
          job.frame = targetFrame;
          job.pin = targetFrame;
          job.selection = { mode: "swap-selfproduce", engine: "viggle-first-pass", selectedFrame: targetFrame, stage: "target-frame", targetFrame: { frame: targetFrame, url: saved.url } };
          job.meta = { estimatedSeconds: 158.6, firstPassSeconds: 70.4, secondPassSeconds: 88.2, next: "submit /v1/videos with target frame as Picture 1 and pins=frame" };
          job.status = "ready";
          job.step = "ready";
          job.progress = 1;
          job.updatedAt = nowIso();
          logger.info(`Viggle 自产目标帧完成 ${job.id} frame=${targetFrame} ${job.image.width}x${job.image.height}`);
        } catch (error) {
          if (signal.aborted) {
            job.status = "cancelled";
            job.error = { message: "制备已取消", code: "cancelled" };
          } else {
            job.status = "failed";
            job.error = { message: error.message || String(error), code: error.code || "selfproduce_failed" };
            logger.warn(`Viggle 自产目标帧失败 ${job.id}: ${job.error.message}`);
          }
          job.updatedAt = nowIso();
        } finally {
          if (vigglePrepareActive === job) vigglePrepareActive = null;
          retirePrepareJob(job.id);
        }
      };
      void run();
      return;
    }
    const segmentSeconds = Number(body.segmentSeconds);
    const segmentFrames = alignViggleFramesUp(Number.isFinite(segmentSeconds) && segmentSeconds > 0 ? segmentSeconds * 24 : 277);
    const long = sourceFrames > segmentFrames;
    const plannedEnd = long
      ? planViggleSegments(sourceFrames, segmentFrames).reduce((end, segment) => Math.max(end, segment.start + segment.frames), 0)
      : alignViggleFramesUp(sourceFrames);
    const limit = plannedEnd || sourceFrames;
    const rawPin = String(body.pin ?? "").trim();
    let frame = null;
    if (rawPin) {
      const pin = Number(rawPin);
      if (!Number.isInteger(pin) || pin <= 0 || pin >= limit) {
        throw new HttpError(`pin 必须是 1–${limit - 1} 的整数`, { status: 400, code: "invalid_pins", details: { pin, frames: limit } });
      }
      frame = pin;
    }

    const job = {
      id: randomId("viggle_prepare_"),
      status: "queued",
      step: "extract",
      progress: 0,
      frame,
      pin: frame,
      image: null,
      selection: null,
      error: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      controller: new AbortController(),
    };
    vigglePrepareJobs.set(job.id, job);
    vigglePrepareActive = job;
    res.status(202).json(prepareResponse(req, job));
    logger.info(`Viggle 参考帧制备开始 ${job.id} frame=${frame ?? "auto"} video=${source.originalname || "source.mp4"}`);

    const run = async () => {
      const signal = job.controller.signal;
      try {
        job.status = "running";
        job.step = "extract";
        job.progress = 0.1;
        job.updatedAt = nowIso();
        const ffmpegConfig = { ...config, comfyDir: config.comfyDir || resources.comfyRoot?.() || "" };
        let extracted = null;
        if (frame) {
          extracted = await extractVideoFrame(source, { frame, config: ffmpegConfig });
          job.selection = { mode: "override", engine: "user", selectedFrame: frame, candidates: [] };
        } else {
          // 自动选帧：K=8 均匀候选（避开 0，落在实际生成范围内），再按启发式打分取最高。
          const K = Math.min(8, Math.max(1, limit - 1));
          const indices = [];
          for (let i = 0; i < K; i += 1) {
            const value = K === 1 ? Math.max(1, Math.floor(limit / 2)) : Math.round(1 + ((limit - 2) * i) / (K - 1));
            if (value > 0 && value < limit && !indices.includes(value)) indices.push(value);
          }
          const candidates = await extractVideoFrames(source, { frames: indices, config: ffmpegConfig });
          const scored = await scoreVideoFrames(candidates, { config: ffmpegConfig });
          const usable = scored.filter((item) => item.score > 0 && !item.black).sort((a, b) => b.score - a.score);
          if (!usable.length) {
            throw new HttpError("源视频没有可用的候选帧（全黑或无法打分）；请手动抽帧、编辑后上传", { status: 422, code: "no_usable_frame" });
          }
          const best = usable[0];
          const bestCandidate = candidates.find((item) => item.frame === best.frame);
          if (!bestCandidate) throw new HttpError("自动选帧失败：候选帧与打分结果不一致；请手动抽帧、编辑后上传", { status: 422, code: "no_usable_frame" });
          extracted = bestCandidate;
          frame = best.frame;
          job.frame = frame;
          job.pin = frame;
          const savedCandidates = [];
          for (const item of scored) {
            let thumbUrl = null;
            if (item.thumbBuffer?.length) {
              const savedThumb = await tasks.saveOutput(randomId("viggle_candidate_"), item.thumbBuffer, "jpg");
              thumbUrl = savedThumb.url;
            }
            savedCandidates.push({ frame: item.frame, score: item.score, black: item.black, thumbUrl });
          }
          job.selection = { mode: "heuristic", engine: "laplacian+center", selectedFrame: frame, candidates: savedCandidates };
          job.updatedAt = nowIso();
          logger.info(`参考帧自动选帧 ${job.id}: frame=${frame} score=${best.score} candidates=${scored.map((item) => `${item.frame}:${item.score}`).join(",")}`);
        }
        if (signal.aborted) throw new HttpError("制备已取消", { status: 400, code: "cancelled" });
        const frameSize = mediaPixelSize(extracted.buffer, "image/png", extracted.filename);

        job.step = "edit";
        job.progress = 0.35;
        job.updatedAt = nowIso();
        // 显存预检：Qwen 编辑前确认空闲显存；读不到统计时跳过，不让预检成为新故障点。
        let freeMb = null;
        try {
          const stats = await comfy.systemStats();
          const device = Array.isArray(stats?.devices) ? stats.devices[0] : null;
          const free = Number(device?.vram_free ?? device?.vramFree ?? 0);
          if (free > 0) freeMb = Math.round(free / (1024 * 1024));
        } catch (error) {
          logger.warn(`读取 ComfyUI 显存失败，跳过参考帧制备预检：${error.message}`);
        }
        if (freeMb !== null && freeMb < VIGGLE_PREPARE_MIN_FREE_MB) {
          throw new HttpError(`显存不足：当前空闲 ${freeMb}MB，制备参考帧至少需要 ${VIGGLE_PREPARE_MIN_FREE_MB}MB；请先释放显存，或手动抽帧、编辑后上传`, { status: 409, code: "insufficient_vram" });
        }
        logger.info(`参考帧制备显存预检 ${freeMb === null ? "不可读（跳过）" : `${freeMb}MB`}，阈值 ${VIGGLE_PREPARE_MIN_FREE_MB}MB`);

        const entry = requireModel(registry, setup, "image-qwen21", "image", { mode: "edit" });
        const uploaded = await uploadImages(comfy, [{ buffer: extracted.buffer, originalname: extracted.filename, mimetype: "image/png" }]);
        const sizeText = frameSize ? `${frameSize.width}x${frameSize.height}` : "1024x1024";
        const context = buildContext({
          prompt,
          size: sizeText,
          count: 1,
          quality: body.quality,
          mode: "edit",
          images: [{ buffer: extracted.buffer, originalname: extracted.filename, mimetype: "image/png" }],
          uploadedImages: uploaded,
        });
        const result = await runImage({
          entry,
          context,
          comfy,
          timeoutMs: config.requestTimeoutMs,
          pollIntervalMs: config.pollIntervalMs,
          signal,
          requestId: req.id,
          logger,
          loraCatalog: setup.loraNames(),
          modelAliasFor: setup.modelAliasFor,
          loaderSpecs: setup.modelLoaderSpecs?.(),
        });
        const painted = result.files?.[0];
        if (!painted?.buffer?.length) {
          throw new HttpError("Qwen 图像编辑没有返回图片；请手动抽帧、编辑后上传", { status: 502, code: "qwen_unavailable" });
        }
        if (signal.aborted) throw new HttpError("制备已取消", { status: 400, code: "cancelled" });
        const paintedSize = mediaPixelSize(painted.buffer, painted.mimeType || "image/png", painted.filename || "");
        if (frameSize && paintedSize && (frameSize.width !== paintedSize.width || frameSize.height !== paintedSize.height)) {
          throw new HttpError(`参考帧尺寸与源帧不一致（源帧 ${frameSize.width}x${frameSize.height}，改图 ${paintedSize.width}x${paintedSize.height}）；请重试，或手动抽帧、编辑后上传同尺寸图片`, { status: 422, code: "frame_size_mismatch" });
        }
        const saved = await tasks.saveOutput(randomId("viggle_frame_"), painted.buffer, extFromMime(painted.mimeType, painted.filename, "png"));
        job.image = {
          url: saved.url,
          name: path.basename(saved.file),
          width: paintedSize?.width || frameSize?.width || 0,
          height: paintedSize?.height || frameSize?.height || 0,
          bytes: saved.bytes,
        };
        job.status = "ready";
        job.step = "ready";
        job.progress = 1;
        job.updatedAt = nowIso();
        logger.info(`Viggle 参考帧制备完成 ${job.id} frame=${frame} ${job.image.width}x${job.image.height}`);
      } catch (error) {
        if (signal.aborted) {
          job.status = "cancelled";
          job.error = { message: "制备已取消", code: "cancelled" };
        } else {
          job.status = "failed";
          job.error = { message: error.message || String(error), code: error.code || "prepare_failed" };
          logger.warn(`Viggle 参考帧制备失败 ${job.id}: ${job.error.message}`);
        }
        job.updatedAt = nowIso();
      } finally {
        if (vigglePrepareActive === job) vigglePrepareActive = null;
        retirePrepareJob(job.id);
      }
    };
    void run();
  });

  router.get("/v1/viggle/prepare-frame/:id", (req, res) => {
    const job = vigglePrepareJobs.get(String(req.params.id));
    if (!job) throw new HttpError("制备任务不存在", { status: 404, code: "prepare_not_found" });
    res.json(prepareResponse(req, job));
  });

  router.post("/v1/viggle/prepare-frame/:id/cancel", (req, res) => {
    const job = vigglePrepareJobs.get(String(req.params.id));
    if (!job) throw new HttpError("制备任务不存在", { status: 404, code: "prepare_not_found" });
    if (!["ready", "failed", "cancelled"].includes(job.status)) {
      job.status = "cancelling";
      job.updatedAt = nowIso();
      try {
        job.controller.abort(new Error("cancelled"));
      } catch {}
    }
    res.json(prepareResponse(req, job));
  });

}

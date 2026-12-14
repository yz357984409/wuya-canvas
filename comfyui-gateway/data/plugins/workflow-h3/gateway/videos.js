import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { alignH3Frames, alignViggleFramesUp, capH3ReferenceFrames, VIGGLE_MAX_FRAMES, VIGGLE_MIN_FRAMES } from "./h3-frames.js";
import { probeSageAvailability } from "./sage.js";
import { ensureSourceAudio, extractVideoFrames, fitViggleSourceCanvas, flattenViggleReferences, padSourceForSegment, planViggleSegments, runViggleLongVideo, scoreVideoFrames } from "./viggle-long.js";
import { normalizeViggleSwapPrompt } from "./viggle-prompt.js";

export const h3VideoProvider = {
  id: "workflow-h3:videos",
  match: ({ entry }) => /^(?:video-h3-|video-hyperflow-)/.test(String(entry?.id || "")),
  async handle(runtime, payload) {
    const {
      config, logger, comfy, resources, tasks, setup, gatewayHost, videoInterpolator,
      HttpError, probeVideoInfo, requireWorkflowMode,
      uploadImages, buildContext, runVideo,
      framesFromSeconds, extFromMime,
    } = runtime;
    const { req, body, entry, files, videoFiles, audioFiles, params, request } = payload;
    let autoPrompt = false;
    let autoPins = null;
    const requestedViggleMode = String(body.mode || "").trim();
    const viggleEditMode = /^(edit|edit-singularity)$/i.test(requestedViggleMode);
    if (entry.id === "video-h3-viggle-swap" && videoFiles.length === 1 && files.length <= 4 && (viggleEditMode || files.length >= 1)) {
      const promptText = String(body.prompt || "").trim();
      const isSixSection = /subject_definitions\s*:/i.test(promptText) && /detailed_description\s*:/i.test(promptText);
      if (!isSixSection) {
        const cloud = {
          baseUrl: String(body.cloudBaseUrl || body.cloud_base_url || "").trim(),
          apiKey: String(body.cloudApiKey || body.cloud_api_key || "").trim(),
          model: String(body.cloudModel || body.cloud_model || "").trim(),
        };
        if (!promptText) throw new HttpError(viggleEditMode ? "视频编辑需要提示词" : "换人需要提示词", { status: 400, code: "missing_prompt" });
        const cloudReady = Boolean(cloud.baseUrl && cloud.apiKey && cloud.model);
        const ffmpegConfig = { ...config, comfyDir: config.comfyDir || resources.comfyRoot?.() || "" };
        const probes = config.comfyDir
          ? [path.join(config.comfyDir, "ffprobe.exe"), path.join(config.comfyDir, "..", "ffprobe.exe"), path.join(config.comfyDir, "ffmpeg", "bin", "ffprobe.exe")]
          : [];
        const info = probeVideoInfo(videoFiles[0], probes);
        const reportedSeconds = Number(body.source_duration_seconds);
        const seconds = info.duration > 0 ? info.duration : (Number.isFinite(reportedSeconds) && reportedSeconds > 0 ? reportedSeconds : 0);
        const totalFrames = info.duration > 0 ? Math.round(info.duration * 24) : framesFromSeconds(seconds);
        const picks = totalFrames > 0
          ? [...new Set([0, 0.25, 0.5, 0.75, 0.99].map((ratio) => Math.max(0, Math.min(totalFrames - 1, Math.round((totalFrames - 1) * ratio)))))]
          : [];
        const sourceFrames = picks.length ? await extractVideoFrames(videoFiles[0], { frames: picks, config: ffmpegConfig }).catch(() => []) : [];
        const cloudImages = [
          ...files.map((file) => `data:${file.mimetype || "image/png"};base64,${file.buffer.toString("base64")}`),
          ...sourceFrames.map((file) => `data:image/png;base64,${file.buffer.toString("base64")}`),
        ].slice(0, 9);
        let compiled;
        try {
          const promptToolkit = gatewayHost.root.get("promptToolkit") || gatewayHost.service.getExtension("promptToolkit");
          if (!promptToolkit?.optimize) {
            throw new HttpError("提示词插件 prompt-toolkit 未加载，无法自动编译 Viggle 提示词；请启用插件或手动填写六段式提示词", { status: 503, code: "prompt_toolkit_unavailable" });
          }
          const localImages = cloudReady ? [] : await uploadImages(comfy, files.slice(0, 2));
          compiled = await promptToolkit.optimize({
            prompt: promptText,
            mode: "Viggle",
            viggleMode: viggleEditMode ? "edit" : "swap",
            duration: seconds > 0 ? seconds : 5,
            referenceNote: String(body.referenceNote || ""),
            engine: cloudReady ? "cloud" : "local",
            cloud,
            cloudImages,
            uploadedImages: localImages,
          });
        } catch (error) {
          if (error instanceof HttpError) throw error;
          const where = cloudReady ? "云端 API" : "本地 llama.cpp 节点与 Qwen3.5 模型";
          throw new HttpError(`提示词自动编译失败（${cloudReady ? "云端" : "本地"}）：${String(error?.message || error).slice(0, 300)}。请检查${where}，或手动填写六段式提示词后重试。`, {
            status: error?.status || 502,
            code: error?.code || "prompt_compile_failed",
            details: error?.details,
          });
        }
        body.prompt = compiled.prompt;
        autoPrompt = true;
        logger.info(`Viggle 提示词自动编译为六段式（${compiled.provider || "cloud"}，${compiled.elapsedMs || 0}ms）`);
      }
    }
    let promptNormalized = false;
    if (entry.id === "video-h3-viggle-swap" && !/^(edit|edit-singularity)$/i.test(String(body.mode || "").trim()) && /subject_definitions\s*:/i.test(String(body.prompt || ""))) {
      const normalized = normalizeViggleSwapPrompt(body.prompt);
      if (normalized.text !== body.prompt) {
        body.prompt = normalized.text;
        promptNormalized = true;
        logger.info(`Viggle 提示词按一次产片模板归一：${normalized.notes.join("；")}`);
      }
    }
    const interpolation = String(params.interpolation || "off").trim();
    if (!["off", "2x", "3x"].includes(interpolation)) {
      throw new HttpError("插帧只支持 off、2x、3x", { status: 400, code: "invalid_interpolation" });
    }
    if (interpolation !== "off" && !videoInterpolator) {
      throw new HttpError("视频插帧插件未启用", { status: 503, code: "interpolation_unavailable" });
    }
    if (params.segmentSeconds != null && params.segmentSeconds !== "") {
      const rawSeconds = Number(params.segmentSeconds);
      if (!Number.isFinite(rawSeconds) || rawSeconds < 3.75 || rawSeconds > 14.4) {
        throw new HttpError("分段长度必须在 3.75–14.4 秒之间", { status: 400, code: "invalid_segment_seconds" });
      }
    }
    const viggleSegmentFrames = alignViggleFramesUp(Number(params.segmentFrames) || Number(params.segmentSeconds) * 24 || 277);
    let videoMode = String(body.mode || "").trim();
    const h3MultiMode = entry.id === "video-h3-ref2va" || entry.id === "video-h3-ref2va-novdn";
    let variantFallback = null;
    if (entry.variants) {
      const requestedMode = videoMode;
      const fallbackMode = entry.variantFallbacks?.[requestedMode];
      const status = setup.workflowStatus(entry.id);
      const resolvedMode = fallbackMode && status?.variants?.[requestedMode]?.available === false && status?.variants?.[fallbackMode]?.available === true ? fallbackMode : requestedMode;
      if (resolvedMode !== requestedMode) {
        const requestedLabel = entry.variantLabels?.[requestedMode] || entry.variants?.[requestedMode]?.label || requestedMode;
        const resolvedLabel = entry.variantLabels?.[resolvedMode] || entry.variants?.[resolvedMode]?.label || resolvedMode;
        variantFallback = {
          requestedVariant: requestedMode,
          resolvedVariant: resolvedMode,
          fallbackNotice: `「${requestedLabel}」当前不可用，已自动降级为「${resolvedLabel}」`,
        };
        logger.info(`模式 ${requestedMode} 不可用，自动降级到 ${resolvedMode}`);
      }
      videoMode = resolvedMode;
      requireWorkflowMode(setup, entry, videoMode);
    }
    const viggleEditing = entry.id === "video-h3-viggle-swap" && (videoMode === "edit" || videoMode === "edit-singularity");
    // 0 是有效值（文生/草稿模式明确不需要参考图），不能用 || 回退到 bindings.min。
    let requiredImageCount = typeof request.requiredImageCount === "number" ? request.requiredImageCount : Object.values(entry.bindings || {}).reduce((max, binding) => {
      if (!binding) return max;
      if (binding.from === "image" && binding.array) return Math.max(max, Number(binding.min ?? 0));
      if (binding.required && (binding.from === "image" || binding.imageIndex !== undefined)) {
        return Math.max(max, (Number.isInteger(binding.imageIndex) ? binding.imageIndex : 0) + 1);
      }
      return max;
    }, 0);
    if (files.length < requiredImageCount) {
      const hint = (h3MultiMode && videoMode === "frames") || entry.id === "video-h3-fused-draft" ? "（首尾帧支持首帧、尾帧或首尾帧；首尾帧模式需要 2 张图）" : "";
      throw new HttpError(`工作流 ${entry.name} 需要至少 ${requiredImageCount} 张参考图${hint}`, { status: 400, code: "missing_reference_image" });
    }
    if (!h3MultiMode && entry.minMedia && files.length + videoFiles.length + audioFiles.length < Number(entry.minMedia)) {
      throw new HttpError(`工作流 ${entry.name} 需要至少 ${entry.minMedia} 个参考素材（图片/音频/视频）`, { status: 400, code: "missing_reference_media" });
    }
    if (entry.id === "video-h3-viggle-swap" && videoFiles.length === 1) {
      const patched = await ensureSourceAudio(videoFiles[0], { ...config, comfyDir: config.comfyDir || resources.comfyRoot?.() || "" });
      if (patched !== videoFiles[0]) {
        videoFiles[0] = patched;
        logger.info("Viggle 源视频没有音轨，已补静音音轨后上传");
      }
      const fitted = await fitViggleSourceCanvas(videoFiles[0], { ...config, comfyDir: config.comfyDir || resources.comfyRoot?.() || "" });
      if (fitted !== videoFiles[0]) {
        videoFiles[0] = fitted;
        logger.info("Viggle 源视频已按原比例缩放为短边 480（避免 Remake 画布拉伸）");
      }
    }
    if (entry.id === "video-h3-viggle-swap") {
      // 透明参考图先压到源片背景色上，避免透明像素被模型画成黑底。
      const prepared = await flattenViggleReferences(files, videoFiles[0], { ...config, comfyDir: config.comfyDir || resources.comfyRoot?.() || "" });
      for (let index = 0; index < files.length; index += 1) files[index] = prepared[index] || files[index];
    }
    const uploadedImages = await uploadImages(comfy, files);
    const uploadedVideos = await uploadImages(comfy, videoFiles);
    const uploadedAudios = await uploadImages(comfy, audioFiles);
    const context = buildContext({
      prompt: body.prompt,
      size: body.size,
      count: 1,
      quality: body.resolution_name || body.vquality,
      seconds: body.seconds,
      mode: videoMode,
      images: files,
      uploadedImages,
      uploadedVideos,
      uploadedAudios,
      params: {
        ...params,
        ratio: body.ratio,
        resolution_name: body.resolution_name,
        generate_audio: body.generate_audio,
        watermark: body.watermark,
      },
    });
    let sourceVideoTruncated = false;
    let sourceFps = 0;
    if (videoFiles.length) {
      // H3 统一按 24fps 出片：源视频用时长×24 换算帧数，30/60fps 素材不会算长。
      const sourceSeconds = Number(body.source_duration_seconds);
      const fromDuration = framesFromSeconds(sourceSeconds);
      const probes = config.comfyDir
        ? [path.join(config.comfyDir, "ffprobe.exe"), path.join(config.comfyDir, "..", "ffprobe.exe"), path.join(config.comfyDir, "ffmpeg", "bin", "ffprobe.exe")]
        : [];
      const info = probeVideoInfo(videoFiles[0], probes);
      sourceFps = info.fps || 0;
      if (entry.id === "video-h3-viggle-swap" && info.fps > 0 && Math.abs(info.fps - 24) > 0.01) {
        logger.info(`源视频 ${info.fps.toFixed(2)}fps → 24fps（VHS force_rate=24 归一）`);
      }
      const probedFrames = info.duration > 0 ? Math.round(info.duration * 24) : 0;
      const sourceFrames = probedFrames || fromDuration;
      const viggle = entry.id === "video-h3-viggle-swap";
      if (viggle && (!sourceFrames || sourceFrames < VIGGLE_MIN_FRAMES)) {
        throw new HttpError(`Viggle 角色替换的源视频至少需要 3.75 秒（90 帧 @24fps），当前约 ${(Math.max(0, sourceFrames) / 24).toFixed(2)} 秒`, {
          status: 400, code: "source_video_too_short", details: { sourceFrames, minimum: VIGGLE_MIN_FRAMES },
        });
      }
      const longVideoEnabled = params.longVideo !== false;
      const viggleLong = viggle && longVideoEnabled && sourceFrames > viggleSegmentFrames;
      const aligned = viggle ? (viggleLong ? viggleSegmentFrames : alignViggleFramesUp(sourceFrames)) : alignH3Frames(sourceFrames);
      // 官方 H3 参考视频单段上限 15 秒（24fps 下 362 帧 = 17×21+5）。
      // Viggle Remake 单窗口上限 345 帧（14.375 秒）；超过分段长度时由长视频编排器逐段生成。
      const capped = viggle ? (viggleLong ? viggleSegmentFrames : (longVideoEnabled ? aligned : Math.min(aligned, VIGGLE_MAX_FRAMES))) : capH3ReferenceFrames(aligned);
      context.sourceVideoFrames = capped;
      context.sourceTotalFrames = sourceFrames;
      if (viggle && !viggleLong && aligned > sourceFrames) {
        const padDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "viggle-pad-"));
        try {
          const paddedBuffer = await padSourceForSegment(
            videoFiles[0],
            sourceFrames,
            aligned,
            { ...config, comfyDir: config.comfyDir || resources.comfyRoot?.() || "" },
            padDir,
          );
          videoFiles[0] = { ...videoFiles[0], buffer: paddedBuffer, size: paddedBuffer.length, originalname: "source-padded.mp4" };
          const [paddedUpload] = await uploadImages(comfy, [videoFiles[0]]);
          uploadedVideos[0] = paddedUpload;
          context.uploadedVideos[0] = paddedUpload;
          logger.info(`Viggle 源视频 ${sourceFrames} 帧补齐到 ${aligned} 帧后上传（frame_load_cap=${aligned}）`);
        } finally {
          await fs.promises.rm(padDir, { recursive: true, force: true }).catch(() => {});
        }
      }
      context.viggleSegmentFrames = viggleSegmentFrames;
      context.viggleLong = viggleLong;
      context.viggleLongEnabled = longVideoEnabled;
      sourceVideoTruncated = viggle ? (!viggleLong && sourceFrames > capped) : capped > 0 && aligned > capped;
      if (viggleLong) logger.info(`源视频 ${sourceFrames} 帧 > 分段 ${viggleSegmentFrames} 帧，将逐段生成并 RemakePrefix 接力`);
      if (viggle && !longVideoEnabled && sourceFrames > capped) logger.info(`长视频分段已关闭：源视频 ${sourceFrames} 帧截断为 ${capped} 帧`);
      if (viggle) {
        // SageAttention 默认开（auto）；运行库/硬件不可用时静默回退并记日志。
        const sageRaw = String(params.sage ?? "auto").trim().toLowerCase();
        params.sage = ["disabled", "off", "false", "0"].includes(sageRaw) ? "disabled" : "auto";
        if (params.sage !== "disabled") {
          const sageAvailable = await probeSageAvailability(resources);
          if (sageAvailable === false) {
            params.sage = "disabled";
            logger.warn("SageAttention 运行库不可用，已静默回退为 disabled（本次生成不加速）");
          }
        }
        const ffmpegConfig = { ...config, comfyDir: config.comfyDir || resources.comfyRoot?.() || "" };
        // 长视频尾段不足 90 帧会被丢弃；pins 上限按实际生成的最后一段末帧算，避免“校验通过但被静默丢弃”。
        const plannedEnd = viggleLong
          ? planViggleSegments(sourceFrames, viggleSegmentFrames).reduce((end, segment) => Math.max(end, segment.start + segment.frames), 0)
          : 0;
        const pinLimit = viggleLong ? (plannedEnd || sourceFrames) : (sourceFrames ? Math.min(capped, sourceFrames) : capped);
        let pinsRaw = String(params.pins ?? "").trim();
        if (!pinsRaw && !viggleEditing) {
          // 一次产片：未显式给 pins 时自动选帧（laplacian+中心），每张角色图用同一个源帧。
          const K = Math.min(8, Math.max(1, pinLimit - 1));
          const indices = [];
          for (let i = 0; i < K; i += 1) {
            const value = K === 1 ? Math.max(1, Math.floor(pinLimit / 2)) : Math.round(1 + ((pinLimit - 2) * i) / (K - 1));
            if (value > 0 && value < pinLimit && !indices.includes(value)) indices.push(value);
          }
          const candidates = await extractVideoFrames(videoFiles[0], { frames: indices, config: ffmpegConfig });
          const scored = await scoreVideoFrames(candidates, { config: ffmpegConfig, references: files });
          const usable = scored.filter((item) => item.score > 0 && !item.black).sort((a, b) => b.score - a.score);
          if (!usable.length) {
            throw new HttpError("源视频没有可用的候选帧（全黑或无法打分）；请显式填写 pins 或更换源视频", { status: 422, code: "no_usable_frame" });
          }
          const best = usable[0].frame;
          pinsRaw = Array(files.length).fill(String(best)).join(", ");
          params.pins = pinsRaw;
          autoPins = { frame: best, source: "reference-similarity+heuristic", scores: scored.map((item) => ({ frame: item.frame, score: item.score, similarity: item.similarity, black: item.black })) };
          logger.info(`Viggle 自动 pins：frame=${best}（${files.length} 张角色图，启发式）`);
        }
        if (!pinsRaw) {
          throw new HttpError(
            viggleEditing
              ? "视频编辑需要填写 pins（源帧号）：每张编辑参考图一个，例如 96；pins 为空时不会注入关键帧，编辑不会生效"
              : "Viggle 角色替换需要填写 pins（源帧号）：每张角色参考图一个，例如 96；pins 为空时不会注入关键帧，人物不会被替换",
            { status: 400, code: "missing_pins", details: { referenceImages: files.length } },
          );
        }
        if (pinsRaw) {
          const pins = pinsRaw.split(/[,\s]+/).filter(Boolean).map(Number);
          if (pins.length !== files.length) {
            throw new HttpError(`pins 数量必须等于${viggleEditing ? "编辑参考图" : "角色参考图"}数量（当前 ${pins.length} 个 pins / ${files.length} 张参考图）`, {
              status: 400, code: "invalid_pins", details: { pins, referenceImages: files.length },
            });
          }
          if (!pins.every((pin) => Number.isInteger(pin) && pin > 0 && pin < pinLimit)) {
            throw new HttpError(`pins 必须是 1–${pinLimit - 1} 的整数，并且与参考图一一对应（0 会污染首帧，不允许）`, {
              status: 400, code: "invalid_pins", details: { pins, frames: pinLimit },
            });
          }
          params.pins = pins.join(", ");
        }
        context.params = { ...(context.params || {}), pins: params.pins, sage: params.sage };
      }
      if (aligned && sourceFrames && aligned !== sourceFrames) {
        logger.info(`源视频 ${sourceFrames} 帧，补齐到 17n+5 的 ${aligned} 帧（约 ${(aligned / 24).toFixed(1)}s），生成后裁回源时长`);
      }
      if (sourceVideoTruncated) {
        const limit = viggle ? `Viggle 单窗口 ${(VIGGLE_MAX_FRAMES / 24).toFixed(2)}s` : "H3 单段 15s";
        logger.warn(`源视频约 ${(sourceFrames / 24).toFixed(1)}s，超过 ${limit} 上限，已截取前 ${(capped / 24).toFixed(1)}s`);
      }
      if (!probedFrames && fromDuration) logger.warn(`ffprobe 不可用，按上报时长 ${sourceSeconds}s 换算为 ${fromDuration} 帧`);
    }
    const requestMeta = entry.id === "video-h3-viggle-swap"
      ? {
          mode: viggleEditing ? "viggle-edit" : "swap-one-shot",
          autoPrompt,
          promptNormalized,
          autoPins,
          estimatedSeconds: viggleEditing ? null : { min: 96, max: 125 },
        }
      : (autoPrompt ? { mode: "viggle-prompt-auto", autoPrompt } : null);
    const task = tasks.create({
      model: entry.name,
      request: {
        prompt: String(body.prompt || ""),
        seconds: body.seconds,
        size: body.size,
        ratio: body.ratio,
        resolution_name: body.resolution_name,
        mode: videoMode,
        images: uploadedImages.map((image) => image.name),
        videos: uploadedVideos.map((file) => file.name),
        audios: uploadedAudios.map((file) => file.name),
        interpolation,
        source_video_truncated: sourceVideoTruncated,
        source_fps: sourceFps,
        segmented: context.viggleLong === true,
        segment_frames: context.viggleSegmentFrames || 0,
        ...(variantFallback || {}),
        ...(requestMeta ? { meta: requestMeta } : {}),
      },
    });
    tasks.enqueue(task, async (_task, progress, signal) => {
      const result = context.viggleLong
        ? await runViggleLongVideo({
            entry,
            context,
            comfy,
            sourceFile: videoFiles[0],
            segmentFrames: context.viggleSegmentFrames,
            config: { ...config, comfyDir: config.comfyDir || resources.comfyRoot?.() || "", comfyRoot: resources.comfyRoot?.() || "" },
            timeoutMs: config.videoTimeoutMs,
            pollIntervalMs: config.pollIntervalMs,
            signal,
            requestId: req.id,
            onProgress: progress,
            logger,
            loraCatalog: setup.loraNames(),
            modelAliasFor: setup.modelAliasFor,
            loaderSpecs: setup.modelLoaderSpecs?.(),
          })
        : await runVideo({
            entry,
            context,
            comfy,
            timeoutMs: config.videoTimeoutMs,
            pollIntervalMs: config.pollIntervalMs,
            signal,
            requestId: req.id,
            onProgress: progress,
            logger,
            loraCatalog: setup.loraNames(),
            modelAliasFor: setup.modelAliasFor,
            loaderSpecs: setup.modelLoaderSpecs?.(),
          });
      let file = result.files[0];
      if (interpolation !== "off") {
        progress?.({ phase: "interpolating", progress: 0.97 });
        const interpolated = await videoInterpolator.interpolate({
          comfy,
          buffer: file.buffer,
          filename: file.filename,
          multiplier: interpolation === "3x" ? 3 : 2,
          requestId: req.id,
          signal,
          timeoutMs: config.interpolationTimeoutMs,
          onProgress: progress,
        });
        file = { ...file, buffer: interpolated.buffer, filename: interpolated.filename, mimeType: interpolated.mimeType };
      }
      return {
        buffer: file.buffer,
        ext: extFromMime(file.mimeType, file.filename, "mp4"),
        mimeType: file.mimeType,
        promptId: result.promptId,
      };
    });
    logger.info(`video ${entry.name} queued ${task.id} ${req.id}`);
    return { body: {
      id: task.id, object: "video", status: "queued", progress: 0, created_at: Math.floor(Date.now() / 1000),
      ...(variantFallback || {}),
      ...(requestMeta ? { meta: requestMeta } : {}),
      ...(autoPrompt ? { prompt: body.prompt, auto_prompt: true } : {}),
    } };
  },
};

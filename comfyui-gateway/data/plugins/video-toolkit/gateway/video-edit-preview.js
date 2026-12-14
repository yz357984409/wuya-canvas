import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

export function mountVideoEditPreviewRoutes(router, runtime) {
  const { config, logger, comfy, tasks, uploadImages, HttpError, randomId, sleep, nowIso, absoluteTaskUrl, safeFileName, resources, registry, setup, runImage, buildContext, requireModel, requireWorkflowMode, extractVideoFrame, reloadRegistryAndSnapshot, ffprobePath } = runtime;
  const videoEditPreviewJobs = new Map();
  const videoEditPreviewTimeout = Math.min(Number(config.requestTimeoutMs) || 0, 5 * 60 * 1000) || 5 * 60 * 1000;

  function decodePreviewImage(value, field) {
    if (value === undefined || value === null || value === "") return null;
    const text = String(value).trim();
    const match = /^data:([^;,]+)?(;base64)?,/i.exec(text);
    const base64 = match ? text.slice(match[0].length) : text;
    if (match && !match[2]) throw new HttpError(`${field} 必须是 base64 编码的图片`, { status: 400, code: `invalid_${field}` });
    let buffer;
    try { buffer = Buffer.from(base64, "base64"); } catch { buffer = Buffer.alloc(0); }
    if (!buffer.length) throw new HttpError(`${field} 不是有效的 base64 图片`, { status: 400, code: `invalid_${field}` });
    if (buffer.length > 32 * 1024 * 1024) throw new HttpError(`${field} 超过 32MB`, { status: 413, code: `too_large_${field}` });
    const mime = String(match?.[1] || "image/png").toLowerCase();
    return { buffer, mimetype: mime.startsWith("image/") ? mime : "image/png", originalname: `${field}.png` };
  }

  async function resolvePreviewSource(source) {
    const text = String(source || "").trim();
    if (!text) throw new HttpError("source 不能为空", { status: 400, code: "missing_source" });
    if (/^data:/i.test(text)) {
      const match = /^data:([^;,]+)?(;base64)?,/i.exec(text);
      if (!match?.[2]) throw new HttpError("source data URL 必须是 base64", { status: 400, code: "invalid_source" });
      const buffer = Buffer.from(text.slice(match[0].length), "base64");
      if (!buffer.length) throw new HttpError("source 为空", { status: 400, code: "invalid_source" });
      return { buffer, mimetype: match[1] || "video/mp4", originalname: "source.mp4" };
    }
    if (/^https?:/i.test(text)) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(new Error("下载源视频超时")), 120000);
      try {
        const response = await fetch(text, { signal: controller.signal, redirect: "follow" });
        if (!response.ok) throw new HttpError(`源视频下载失败：HTTP ${response.status}`, { status: 422, code: "source_unavailable" });
        const buffer = Buffer.from(await response.arrayBuffer());
        if (!buffer.length) throw new HttpError("源视频为空", { status: 422, code: "source_unavailable" });
        if (buffer.length > (Number(config.maxUploadBytes) || 512 * 1024 * 1024)) throw new HttpError("源视频超过上传上限", { status: 413, code: "source_too_large" });
        return { buffer, mimetype: response.headers.get("content-type") || "video/mp4", originalname: "source.mp4" };
      } finally {
        clearTimeout(timer);
      }
    }
    const base = safeFileName(path.basename(text.replace(/[?#].*$/, "")));
    const candidates = [];
    if (/^\/files\//i.test(text)) {
      const name = decodeURIComponent(text.replace(/^\/files\//i, "").replace(/[?#].*$/, ""));
      candidates.push(path.join(config.outputDir, safeFileName(name)));
    }
    candidates.push(path.join(config.outputDir, base));
    candidates.push(path.join(config.dataDir, "uploads", base));
    if (path.isAbsolute(text)) candidates.push(text);
    for (const file of candidates) {
      try {
        if (file && fs.existsSync(file) && fs.statSync(file).isFile()) {
          return { buffer: fs.readFileSync(file), mimetype: "video/mp4", originalname: path.basename(file) };
        }
      } catch { /* 继续下一个候选 */ }
    }
    throw new HttpError("source 无法解析为本地视频或 URL；可传 /files 地址、data URL 或绝对路径", { status: 422, code: "source_unavailable" });
  }

  function previewProbeDuration(file) {
    const candidates = [
      ffprobePath,
      "ffprobe",
      config.comfyDir && path.join(config.comfyDir, "ffprobe.exe"),
      config.comfyDir && path.join(config.comfyDir, "..", "ffprobe.exe"),
      config.comfyDir && path.join(config.comfyDir, "..", "ffmpeg", "bin", "ffprobe.exe"),
    ].filter(Boolean);
    const binary = candidates.find((candidate) => {
      try { execFileSync(candidate, ["-version"], { stdio: "ignore", timeout: 5000 }); return true; } catch { return false; }
    });
    if (!binary) throw new HttpError("网关未找到 ffprobe，无法按 frame_t 定位帧", { status: 422, code: "ffprobe_missing" });
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "video-edit-probe-"));
    try {
      const input = path.join(tempDir, "source.mp4");
      fs.writeFileSync(input, file.buffer);
      const raw = execFileSync(binary, ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", input], { encoding: "utf8", timeout: 30000, maxBuffer: 1024 * 1024 });
      const duration = Number(String(raw).trim());
      if (!Number.isFinite(duration) || duration <= 0) throw new Error("duration invalid");
      return duration;
    } catch (error) {
      throw new HttpError(`源视频时长探测失败：${String(error?.message || error).slice(0, 200)}`, { status: 422, code: "frame_extract_failed" });
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }

  function buildPreviewSwapGraph({ targetName, refName, prompt, strength, seed }) {
    return {
      "1": { class_type: "UNETLoader", inputs: { unet_name: "qwen_image_2.1_bf16.safetensors", weight_dtype: "default" } },
      "2": { class_type: "LoraLoaderModelOnly", inputs: { model: ["1", 0], lora_name: "p_q_image_2.1_6_steps_v0.2_comfyui_bf16.safetensors", strength_model: 1 } },
      "3": { class_type: "LoraLoaderModelOnly", inputs: { model: ["2", 0], lora_name: "oldx-qwen2.1人物替换.safetensors", strength_model: strength } },
      "4": { class_type: "CLIPLoader", inputs: { clip_name: "qwen3vl_8b_int8_convrot.safetensors", type: "qwen_image", device: "default" } },
      "5": { class_type: "VAELoader", inputs: { vae_name: "qwen_image_2.1_vae_bf16.safetensors" } },
      "6": { class_type: "LoadImage", inputs: { image: targetName } },
      "7": { class_type: "LoadImage", inputs: { image: refName } },
      "10": { class_type: "TextEncodeQwenImage21", inputs: { clip: ["4", 0], vae: ["5", 0], negative_prompt: "extra fingers, missing fingers, deformed hands, bad anatomy, malformed hands", resolution: 1024, prompt, "images.image_1": ["7", 0], "images.image_2": ["6", 0] } },
      "11": { class_type: "VAEEncode", inputs: { pixels: ["6", 0], vae: ["5", 0] } },
      "12": { class_type: "CFGGuider", inputs: { model: ["3", 0], positive: ["10", 0], negative: ["10", 1], cfg: 1 } },
      "13": { class_type: "RandomNoise", inputs: { noise_seed: seed } },
      "14": { class_type: "ManualSigmas", inputs: { sigmas: "1.0, 0.961054, 0.918949, 0.769302, 0.545554, 0.35, 0.152292, 0" } },
      "15": { class_type: "KSamplerSelect", inputs: { sampler_name: "euler" } },
      "16": { class_type: "SamplerCustomAdvanced", inputs: { noise: ["13", 0], guider: ["12", 0], sampler: ["15", 0], sigmas: ["14", 0], latent_image: ["11", 0] } },
      "17": { class_type: "VAEDecode", inputs: { samples: ["16", 0], vae: ["5", 0] } },
      "18": { class_type: "SaveImage", inputs: { images: ["17", 0], filename_prefix: "video-edit-preview/swap" } },
    };
  }

  async function runPreviewSwap({ targetFile, refFile, prompt, strength }) {
    const [targetUpload, refUpload] = await uploadImages(comfy, [targetFile, refFile]);
    const seed = Math.floor(Math.random() * 2 ** 31);
    const graph = buildPreviewSwapGraph({ targetName: targetUpload.name, refName: refUpload.name, prompt, strength, seed });
    const submitted = await comfy.submit(graph, { clientId: randomId("video-edit-preview-") });
    const deadline = Date.now() + videoEditPreviewTimeout;
    while (Date.now() < deadline) {
      await sleep(config.pollIntervalMs);
      const hist = await comfy.history(submitted.promptId).catch(() => null);
      if (!hist) continue;
      if (hist.status?.status_str === "error") {
        const reason = (hist.status?.messages || []).flat().join(" ").slice(0, 300);
        throw new HttpError(`OLDX 替换执行失败：${reason || "未知错误"}`, { status: 502, code: "swap_failed" });
      }
      const out = hist.outputs?.["18"]?.images?.[0];
      if (out) {
        const viewed = await comfy.view(out);
        return { buffer: viewed.buffer, promptId: submitted.promptId };
      }
    }
    throw new HttpError("OLDX 替换超时", { status: 504, code: "swap_timeout" });
  }

  async function runPreviewQwen({ jobId, mode, prompt, frameFile, maskFile, requestId }) {
    const entry = requireModel(registry, setup, "image-qwen21", "image");
    requireWorkflowMode(setup, entry, mode);
    const files = maskFile ? [frameFile, maskFile] : [frameFile];
    const uploadedImages = await uploadImages(comfy, files);
    const context = buildContext({ prompt, mode, count: 1, images: files, uploadedImages, params: {} });
    const result = await runImage({ entry, context, comfy, timeoutMs: config.requestTimeoutMs, pollIntervalMs: config.pollIntervalMs, requestId, logger, loraCatalog: setup.loraNames() });
    const file = result.files[0];
    if (!file?.buffer?.length) throw new HttpError("预览工作流没有返回图片", { status: 502, code: "no_preview_output" });
    return { buffer: file.buffer, promptId: result.promptId };
  }

  function saveVideoEditPreview(jobId, buffer) {
    const filename = `video-edit-${jobId}.png`;
    fs.mkdirSync(config.outputDir, { recursive: true });
    fs.writeFileSync(path.join(config.outputDir, filename), buffer);
    return filename;
  }

  router.post("/v1/video-edit/preview", runtime.upload.any(), async (req, res) => {
    await reloadRegistryAndSnapshot();
    const body = req.body || {};
    const mode = String(body.mode || "").trim();
    if (!["swap", "edit"].includes(mode)) {
      throw new HttpError('mode 必须是 "swap" 或 "edit"', { status: 400, code: "invalid_mode" });
    }
    const frameT = Number(body.frame_t ?? body.frameT);
    const frameFileInput = decodePreviewImage(body.frame, "frame");
    const prompt = String(body.prompt ?? "").trim();
    const maskFile = decodePreviewImage(body.mask, "mask");
    const refFile = decodePreviewImage(body.ref, "ref");
    const strengthRaw = Number(body.strength);
    const strength = Math.max(0, Math.min(1, Number.isFinite(strengthRaw) ? strengthRaw : 0.9));
    if (mode === "swap" && !maskFile && !refFile) {
      throw new HttpError("swap 预览需要 ref 角色参考图", { status: 400, code: "missing_ref" });
    }
    if (!frameFileInput && (!Number.isFinite(frameT) || frameT < 0 || frameT > 1)) {
      throw new HttpError("未提供 frame 时，frame_t 必须是 0–1 之间的数字", { status: 400, code: "invalid_frame_t" });
    }
    const jobId = randomId("preview-");
    const job = { id: jobId, status: "running", imageUrl: null, error: null, route: "", promptId: null, createdAt: nowIso() };
    videoEditPreviewJobs.set(jobId, job);
    if (videoEditPreviewJobs.size > 200) {
      const oldest = videoEditPreviewJobs.keys().next().value;
      if (oldest) videoEditPreviewJobs.delete(oldest);
    }
    try {
      let frameFile;
      if (frameFileInput) {
        frameFile = { ...frameFileInput, originalname: "video-edit-frame.png" };
      } else {
        const sourceFile = await resolvePreviewSource(body.source);
        const duration = previewProbeDuration(sourceFile);
        const frameIndex = Math.max(0, Math.round(frameT * duration * 24));
        const ffmpegConfig = { ...config, comfyDir: config.comfyDir || resources.comfyRoot?.() || "" };
        const frame = await extractVideoFrame(sourceFile, { frame: frameIndex, config: ffmpegConfig });
        frameFile = { buffer: frame.buffer, mimetype: "image/png", originalname: "video-edit-frame.png" };
      }
      let result;
      if (maskFile) {
        job.route = "qwen-inpaint";
        result = await runPreviewQwen({ jobId, mode: "inpaint", prompt, frameFile, maskFile, requestId: req.id });
      } else if (mode === "edit") {
        job.route = "qwen-edit";
        result = await runPreviewQwen({ jobId, mode: "edit", prompt, frameFile, maskFile: null, requestId: req.id });
      } else {
        job.route = "oldx-swap";
        const swapPrompt = prompt || "将目标人物替换为参考图中的人物；保持姿势、构图、背景与光照不变，只替换目标人物。";
        const finalPrompt = /^<rwth>/i.test(swapPrompt) ? swapPrompt : `<rwth>, ${swapPrompt}`;
        result = await runPreviewSwap({ targetFile: frameFile, refFile, prompt: finalPrompt, strength });
      }
      job.promptId = result.promptId || null;
      const filename = saveVideoEditPreview(jobId, result.buffer);
      job.imageUrl = absoluteTaskUrl(config, req, `/files/${encodeURIComponent(filename)}`);
      job.status = "completed";
      res.json({ job_id: jobId, image_url: job.imageUrl, status: job.status, route: job.route, prompt_id: job.promptId });
    } catch (error) {
      job.status = "failed";
      job.error = String(error?.message || error);
      throw error;
    }
  });

  router.get("/v1/video-edit/preview/:job_id", (req, res) => {
    const job = videoEditPreviewJobs.get(String(req.params.job_id || ""));
    if (!job) throw new HttpError("预览任务不存在", { status: 404, code: "preview_not_found" });
    res.json({ job_id: job.id, status: job.status, image_url: job.imageUrl, route: job.route, prompt_id: job.promptId, error: job.error });
  });

}

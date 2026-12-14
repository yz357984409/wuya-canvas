import path from "node:path";

// 带时间戳动态导入：网关热重载只重新求值入口，静态子模块会被 ESM 缓存住。
const { mountVideoEditPreviewRoutes } = await import(`./video-edit-preview.js?t=${Date.now()}`);
const { createVideoInterpolator } = await import(`./video-interpolation.js?t=${Date.now()}`);

export const inject = ["gateway"];

function videoFilesOf(files = []) {
    return files.filter((file) => file?.buffer && (/^videos?(\[\])?$/i.test(file.fieldname || "") || String(file.mimetype || "").startsWith("video/")));
}

export function apply(ctx) {
    const runtime = ctx.gateway.videos.getRuntime();
    const interpolator = createVideoInterpolator({ config: runtime.config, logger: runtime.logger });
    ctx.effect(() => ctx.gateway.videos.registerInterpolator(interpolator));

    const router = ctx.gateway.createRouter();
    router.post("/v1/videos/interpolate", runtime.upload.any(), async (req, res) => {
        const body = req.body || {};
        const videoFiles = videoFilesOf(req.files || []);
        if (!videoFiles.length) throw new runtime.HttpError("插帧请求缺少输入视频", { status: 400, code: "missing_input_video" });
        const multiplier = String(body.multiplier || "2x").trim().toLowerCase();
        if (!["2x", "3x"].includes(multiplier)) {
            throw new runtime.HttpError("插帧只支持 2x 或 3x", { status: 400, code: "invalid_interpolation" });
        }
        const source = videoFiles[0];
        const probes = runtime.config.comfyDir
            ? [
                  path.join(runtime.config.comfyDir, "ffprobe.exe"),
                  path.join(runtime.config.comfyDir, "..", "ffprobe.exe"),
                  path.join(runtime.config.comfyDir, "ffmpeg", "bin", "ffprobe.exe"),
              ]
            : [];
        const sourceInfo = runtime.probeVideoInfo(source, probes);
        const sourceFps = sourceInfo.fps > 0 ? sourceInfo.fps : 24;
        if (!sourceInfo.fps) runtime.logger.warn(`插帧未探测到源视频帧率，按 24fps 处理：${req.id}`);
        const task = runtime.tasks.create({
            model: "video-rife",
            request: { mode: "interpolate", multiplier, video: source.originalname || "input.mp4", source_fps: sourceFps },
        });
        runtime.tasks.enqueue(task, async (_task, progress, signal) => {
            progress?.({ phase: "interpolating", progress: 0.1 });
            const interpolated = await interpolator.interpolate({
                comfy: runtime.comfy,
                buffer: source.buffer,
                filename: source.originalname || "input.mp4",
                multiplier: multiplier === "3x" ? 3 : 2,
                sourceFps,
                requestId: req.id,
                signal,
                timeoutMs: runtime.config.interpolationTimeoutMs,
                onProgress: progress,
            });
            return {
                buffer: interpolated.buffer,
                ext: runtime.extFromMime(interpolated.mimeType, interpolated.filename, "mp4"),
                mimeType: interpolated.mimeType,
            };
        });
        runtime.logger.info(`video interpolate ${multiplier} queued ${task.id} ${req.id}`);
        res.json({ id: task.id, object: "video", status: "queued", progress: 0, created_at: Math.floor(Date.now() / 1000) });
    });
    mountVideoEditPreviewRoutes(router, runtime);
    ctx.effect(() => ctx.gateway.routes.mount("video-toolkit", router));
}

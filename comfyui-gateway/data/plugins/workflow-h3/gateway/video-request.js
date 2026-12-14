const MULTI_MODE_IDS = new Set(["video-h3-ref2va", "video-h3-ref2va-novdn"]);

class RequestError extends Error {
    constructor(message, { status = 400, code = "invalid_request" } = {}) {
        super(message);
        this.status = status;
        this.code = code;
    }
}

function requireNoMedia(request, message, code) {
    if (request.files.length || request.videoFiles.length || request.audioFiles.length) {
        throw new RequestError(message, { code });
    }
}

function requireNoVideoOrAudio(request, message, code) {
    if (request.videoFiles.length || request.audioFiles.length) {
        throw new RequestError(message, { code });
    }
}

function frameModeOf(request, fallbackTwo = 1) {
    const frameMode = String(request.params.frameMode || (request.files.length >= 2 ? "both" : "first"));
    if (!["first", "last", "both"].includes(frameMode)) {
        throw new RequestError("frameMode 必须是 first、last 或 both", { code: "invalid_frame_mode" });
    }
    request.params.frameMode = frameMode;
    return frameMode === "both" ? 2 : fallbackTwo;
}

export function applyH3VideoRequest(request) {
    if (request.route !== "videos") return;
    const id = String(request.entry?.id || "");

    if (MULTI_MODE_IDS.has(id)) {
        const mode = String(request.mode || "").trim() || "reference";
        if (!["text", "frames", "reference"].includes(mode)) {
            throw new RequestError("H3 模式必须是 text、frames 或 reference", { code: "invalid_video_mode" });
        }
        request.mode = mode;
        request.requiredImageCount = 0;
        if (mode === "text") {
            requireNoMedia(request, "H3 文生视频不接收图片/视频/音频；首尾帧或参考素材请切换到对应模式", "unsupported_video_media");
        } else if (mode === "frames") {
            requireNoVideoOrAudio(request, "H3 首尾帧只接收 1–2 张图片；音频/视频请切到多参模式", "unsupported_video_media");
            request.requiredImageCount = frameModeOf(request, 1);
        } else if (!request.files.length && !request.videoFiles.length && !request.audioFiles.length) {
            throw new RequestError("H3 多参需要至少一个参考素材（图片/音频/视频）", { code: "missing_reference_media" });
        }
        return;
    }

    if (id === "video-h3-fused-draft") {
        const requested = String(request.mode || "").trim();
        if (id === "video-h3-fused-draft" && requested === "reference") {
            throw new RequestError("H3 融合草稿多参请使用 video-h3-fused-draft-ref", { code: "invalid_video_mode" });
        }
        const mode = requested === "text" ? "text" : "frames";
        request.mode = mode;
        request.requiredImageCount = 0;
        if (mode === "text") {
            requireNoMedia(request, "H3 极速草稿的文生模式不接收图片/视频/音频；要首帧请切到首尾帧", "unsupported_video_media");
        } else {
            requireNoVideoOrAudio(request, "H3 首尾帧只接收 1–2 张图片；音频/视频请切到多参模式", "unsupported_video_media");
            request.requiredImageCount = frameModeOf(request, 0);
        }
        return;
    }

    if (id === "video-h3-fused-draft-ref") {
        const mode = String(request.mode || "").trim();
        if (mode !== "reference") {
            throw new RequestError("H3 融合草稿多参只接受 reference 模式", { code: "invalid_video_mode" });
        }
        requireNoVideoOrAudio(request, "H3 融合草稿多参当前只接收 1–6 张参考图；视频/音频参考暂不支持", "unsupported_video_media");
        if (!request.files.length || request.files.length > 6) {
            throw new RequestError("H3 融合草稿多参需要 1–6 张参考图", { code: "invalid_reference_images" });
        }
        request.requiredImageCount = 1;
        return;
    }

    if (id === "video-h3-viggle-swap") {
        const editing = /^(edit|edit-singularity)$/i.test(String(request.mode || "").trim());
        const label = editing ? "视频编辑" : "Viggle 角色替换";
        if (request.videoFiles.length !== 1) {
            throw new RequestError(`${label}需要且仅需要 1 段源视频`, { code: "missing_source_video" });
        }
        if (!request.files.length || request.files.length > 4) {
            throw new RequestError(
                editing
                    ? "视频编辑需要 1 张编辑参考图（最多 4 张）：从源视频抽一帧、用图像编辑改好后再上传（pins 填该帧号）"
                    : "Viggle 角色替换需要 1–4 张角色参考图",
                { code: "invalid_reference_images" },
            );
        }
        if (request.audioFiles.length) {
            throw new RequestError(`${label}直接沿用源视频音轨，不需要单独上传音频`, { code: "unsupported_audio" });
        }
        request.requiredImageCount = 0;
    }
}

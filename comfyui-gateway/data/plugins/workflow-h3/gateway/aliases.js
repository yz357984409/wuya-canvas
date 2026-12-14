const LEGACY_H3_MODELS = {
    "video-h3-t2v": ["video-h3-ref2va", "text"],
    "video-h3-frames": ["video-h3-ref2va", "frames"],
    "video-h3-t2v-novdn": ["video-h3-ref2va-novdn", "text"],
    "video-h3-frames-novdn": ["video-h3-ref2va-novdn", "frames"],
};

export function h3Alias(model) {
    const raw = String(model || "");
    for (const [legacy, [target, mode]] of Object.entries(LEGACY_H3_MODELS)) {
        if (!raw.endsWith(legacy)) continue;
        return { model: raw.slice(0, -legacy.length) + target, mode };
    }
    return null;
}

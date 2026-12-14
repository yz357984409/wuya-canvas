// H3 的长度必须是 17n+5；向下对齐，保证不超过源视频的实际帧数。
export function alignH3Frames(frames, { minN = 1 } = {}) {
    const value = Number(frames);
    if (!Number.isFinite(value) || value <= 0) return 0;
    const n = Math.floor((value - 5) / 17);
    return 17 * Math.max(n, minN) + 5;
}

export const H3_MAX_REFERENCE_FRAMES = 362;

export function capH3ReferenceFrames(frames) {
    const value = Number(frames);
    if (!Number.isFinite(value) || value <= 0) return 0;
    return Math.min(value, H3_MAX_REFERENCE_FRAMES);
}

export const VIGGLE_MIN_FRAMES = 90;
export const VIGGLE_MAX_FRAMES = 345;

export function alignViggleFrames(frames) {
    const value = Number(frames);
    if (!Number.isFinite(value) || value <= 0) return 0;
    const n = Math.max(5, Math.floor((value - 5) / 17));
    return Math.min(17 * n + 5, VIGGLE_MAX_FRAMES);
}

export function alignViggleFramesUp(frames) {
    const value = Number(frames);
    if (!Number.isFinite(value) || value <= 0) return 0;
    const n = Math.max(5, Math.ceil((value - 5) / 17));
    return Math.min(17 * n + 5, VIGGLE_MAX_FRAMES);
}

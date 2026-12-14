const SAGE_PROBE_TTL_MS = 5 * 60 * 1000;
let sageProbeCache = { at: 0, available: null, pending: null };

export function probeSageAvailability(resources) {
    const now = Date.now();
    if (now - sageProbeCache.at < SAGE_PROBE_TTL_MS && sageProbeCache.available !== null) {
        return Promise.resolve(sageProbeCache.available);
    }
    if (!sageProbeCache.pending) {
        sageProbeCache.pending = Promise.resolve()
            .then(() => resources.status())
            .then((result) => {
                const item = (result.resources || []).find((entry) => entry.id === "sage_h3");
                const available = item ? item.present !== false : null;
                sageProbeCache = { at: Date.now(), available, pending: null };
                return available;
            })
            .catch(() => {
                sageProbeCache = { at: 0, available: null, pending: null };
                return null;
            });
    }
    return sageProbeCache.pending;
}

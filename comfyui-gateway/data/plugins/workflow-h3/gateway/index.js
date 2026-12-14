// 网关热重载只重新求值入口；子模块用时间戳动态导入，避免 ESM 缓存旧代码。
const { h3Alias } = await import(`./aliases.js?t=${Date.now()}`);
const { mountVigglePrepareRoutes } = await import(`./prepare.js?t=${Date.now()}`);
const { configureSwapChain, createSwapChain } = await import(`./swap-chain.js?t=${Date.now()}`);
const { mountSwapChainRoutes } = await import(`./swap-chain-routes.js?t=${Date.now()}`);
const { configureViggleLong } = await import(`./viggle-long.js?t=${Date.now()}`);
const { h3VideoProvider } = await import(`./videos.js?t=${Date.now()}`);
const { applyH3VideoRequest } = await import(`./video-request.js?t=${Date.now()}`);

export const inject = ["gateway"];

export function apply(ctx) {
    const runtime = ctx.gateway.videos.getRuntime();
    configureViggleLong({
        runWorkflow: runtime.runWorkflow,
        GenerationError: runtime.GenerationError,
        uploadImages: runtime.uploadImages,
        alignViggleFramesUp: runtime.alignViggleFramesUp,
        deepClone: runtime.deepClone,
        ffmpegPath: runtime.ffmpegPath,
        ffprobePath: runtime.ffprobePath,
    });
    configureSwapChain({
        alignViggleFramesUp: runtime.alignViggleFramesUp,
        randomId: runtime.randomId,
        sleep: runtime.sleep,
        processEnv: runtime.processEnv,
    });
    const swapChain = runtime.config ? createSwapChain({ comfy: runtime.comfy, config: runtime.config, logger: runtime.logger, dataDir: runtime.config.dataDir }) : null;
    if (swapChain) swapChain.load();

    ctx.effect(() => ctx.gateway.models.registerAlias(h3Alias));
    ctx.effect(() => ctx.gateway.requests.onBefore(applyH3VideoRequest, { order: 10 }));
    ctx.effect(() => ctx.gateway.videos.registerProvider(h3VideoProvider));
    const router = ctx.gateway.createRouter();
    mountVigglePrepareRoutes(router, runtime);
    mountSwapChainRoutes(router, { ...runtime, swapChain });
    ctx.effect(() => ctx.gateway.routes.mount("workflow-h3", router));
}

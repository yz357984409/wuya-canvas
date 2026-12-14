import fs from "node:fs";

export function mountSwapChainRoutes(router, runtime) {
  const { swapChain, HttpError } = runtime;
  router.post("/v1/swap-chain", runtime.upload.any(), async (req, res) => {
    const files = req.files || [];
    const source = files.find((file) => file.fieldname === "source_video" || String(file.mimetype || "").startsWith("video/"));
    const refs = files.filter((file) => file !== source && String(file.mimetype || "").startsWith("image/")).slice(0, 2);
    if (!source) throw new HttpError("缺少源视频", { status: 400, code: "missing_source_video" });
    const job = await swapChain.create({
      source,
      refs,
      intent: req.body?.intent,
      mode: req.body?.mode,
      targetSelection: req.body?.target_selection,
      seed: req.body?.seed,
    });
    res.status(202).json(job);
  });

  router.get("/v1/swap-chain/:id", (req, res) => {
    const job = swapChain.get(req.params.id);
    if (!job) throw new HttpError("任务不存在", { status: 404, code: "job_not_found" });
    res.json(job);
  });

  router.get("/v1/swap-chain/:id/content/:artifact", (req, res) => {
    const file = swapChain.artifactPath(req.params.id, req.params.artifact);
    if (!file || !fs.existsSync(file)) throw new HttpError("产物尚未生成", { status: 404, code: "artifact_not_found" });
    res.sendFile(file);
  });

  router.post("/v1/swap-chain/:id/cancel", async (req, res) => {
    res.json(await swapChain.cancel(req.params.id));
  });

  router.post("/v1/swap-chain/:id/resume", async (req, res) => {
    res.json(await swapChain.resume(req.params.id));
  });

}

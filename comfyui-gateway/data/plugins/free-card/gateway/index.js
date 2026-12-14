import { createFreeWorkflowRoutes } from "./generation.js";
import * as outputs from "./outputs.js";

export const inject = ["gateway"];

export function apply(ctx) {
    const gateway = ctx.gateway;
    const { freeWorkflows, freeWorkflowRuntime, comfy, helpers } = gateway;
    const { HttpError } = helpers;
    if (!freeWorkflows || !freeWorkflowRuntime) throw new Error("free-workflows host capability is missing");
    const router = gateway.createRouter();

    const requireFreeWorkflow = (id) => {
        const entry = freeWorkflows.get(id);
        if (!entry) throw new HttpError("自由卡片不存在", { status: 404, code: "free_workflow_not_found" });
        return entry;
    };

    router.get("/api/free-workflows/sources", async (_req, res) => {
        const resolved = await freeWorkflowRuntime.resolveDir();
        res.json({
            sources: await freeWorkflows.listSources(),
            dir: resolved.dir || "",
            comfyDir: gateway.config?.comfyDir || "",
            tried: resolved.tried,
        });
    });

    router.get("/api/free-workflows", async (req, res) => {
        const archived = req.query.archived === "1" || req.query.archived === "true";
        res.json({ workflows: await freeWorkflows.list({ archived }) });
    });

    router.post("/api/free-workflows/import", async (req, res) => {
        await freeWorkflowRuntime.resolveDir();
        const relative = String(req.body?.path || "").trim();
        if (!relative) throw new HttpError("缺少工作流路径", { status: 400, code: "missing_workflow_path" });
        try {
            const entry = await freeWorkflows.importSource(relative);
            res.status(201).json({ workflow: await freeWorkflows.publicEntry(entry) });
        } catch (error) {
            throw new HttpError(`导入工作流失败：${error.message}`, { status: 400, code: "free_workflow_import_failed", details: error.details });
        }
    });

    router.get("/api/free-workflows/:id", async (req, res) => {
        const entry = requireFreeWorkflow(req.params.id);
        res.json({ workflow: await freeWorkflows.publicEntry(entry) });
    });

    router.post("/api/free-workflows/:id/snapshots", async (req, res) => {
        const entry = await freeWorkflows.createSnapshot(req.params.id, req.body || {});
        res.status(201).json({ workflow: await freeWorkflows.publicEntry(entry) });
    });

    router.get("/api/free-workflows/:id/snapshot", async (req, res) => {
        const snapshot = freeWorkflows.getSnapshot(req.params.id);
        if (!snapshot) throw new HttpError("归档快照不存在", { status: 404, code: "free_workflow_snapshot_not_found" });
        res.json(snapshot);
    });

    router.get("/api/free-workflows/:id/ui", async (req, res) => {
        const entry = requireFreeWorkflow(req.params.id);
        try {
            res.json(await freeWorkflows.readRawWorkflow(entry));
        } catch (error) {
            const message = /ENOENT/.test(String(error.message)) ? "源工作流文件已不存在，可能已在 ComfyUI 中删除" : error.message;
            throw new HttpError(`读取工作流失败：${message}`, { status: 409, code: "free_workflow_read_failed" });
        }
    });

    router.get("/api/free-workflows/:id/graph", async (req, res) => {
        const entry = requireFreeWorkflow(req.params.id);
        res.json({ ...(await freeWorkflows.graph(entry, String(req.query.flowId || ""))), comfyUrl: comfy.baseUrl() });
    });

    router.get("/api/free-workflows/:id/health", async (req, res) => {
        const entry = requireFreeWorkflow(req.params.id);
        res.json(await freeWorkflows.health(entry, String(req.query.flowId || "")));
    });

    router.post("/api/free-workflows/:id/validate", async (req, res) => {
        const entry = requireFreeWorkflow(req.params.id);
        res.json(await freeWorkflows.validate(entry, req.body || {}));
    });

    router.put("/api/free-workflows/:id/params", async (req, res) => {
        const entry = await freeWorkflows.setParams(req.params.id, req.body?.params ?? req.body?.fields);
        res.json({ workflow: await freeWorkflows.publicEntry(entry) });
    });

    router.get("/api/free-workflows/:id/open", async (req, res) => {
        const entry = requireFreeWorkflow(req.params.id);
        const source = await freeWorkflows.sourceState(entry);
        if (!source.exists) throw new HttpError("源工作流文件已不存在，无法在 ComfyUI 中编辑", { status: 409, code: "free_workflow_source_missing" });
        const bridge = await freeWorkflowRuntime.ensureBridge();
        const target = new URL(comfy.baseUrl());
        target.searchParams.set("local_canvas_open", entry.id);
        target.searchParams.set("local_canvas_gw", `${req.protocol}://${req.get("host")}`);
        res.json({
            url: target.toString(),
            name: entry.name,
            sourceRel: entry.sourceRel,
            sourceFormat: entry.sourceFormat,
            bridge: Boolean(bridge.installed),
            bridgeReason: bridge.installed ? undefined : bridge.reason,
        });
    });

    router.post("/api/free-workflows/:id/sync", async (req, res) => {
        try {
            const result = await freeWorkflows.sync(req.params.id, String(req.query.force || "") === "1");
            res.json({ changed: result.changed, workflow: await freeWorkflows.publicEntry(result.entry) });
        } catch (error) {
            throw new HttpError(`同步工作流失败：${error.message}`, { status: 409, code: "free_workflow_sync_failed" });
        }
    });

    router.patch("/api/free-workflows/:id", async (req, res) => {
        const body = req.body || {};
        const entry =
            body.name !== undefined
                ? await freeWorkflows.rename(req.params.id, body.name)
                : await freeWorkflows.setArchived(req.params.id, Boolean(body.archived), body.preset);
        res.json({ workflow: await freeWorkflows.publicEntry(entry) });
    });

    router.delete("/api/free-workflows/:id", async (req, res) => {
        const entry = await freeWorkflows.remove(req.params.id);
        if (!entry) throw new HttpError("自由卡片不存在", { status: 404, code: "free_workflow_not_found" });
        res.json({ ok: true, id: entry.id });
    });

    const routes = createFreeWorkflowRoutes({ freeWorkflows, freeWorkflowRuntime, comfy, tasks: gateway.tasks, helpers, outputs, config: gateway.config, logger: gateway.logger, setup: gateway.setup });
    router.post("/v1/free-workflows/:id/images", helpers.upload.any(), routes.images);
    router.post("/v1/free-workflows/:id/videos", helpers.upload.any(), routes.videos);

    const dispose = gateway.routes.mount("free-card", router);
    ctx.effect(() => dispose);
}

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Service } from "@deepseek-ai/cordis";

import { createPromptOptimizer } from "./prompt-optimizer.js";

export const inject = ["gateway"];

const SKILL_DIR = fileURLToPath(new URL("../prompts/skills/h3-prompt-writing/", import.meta.url));

function skillDescription(skillText) {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(skillText)?.[1] || "";
  return frontmatter.match(/description:\s*(.+)/)?.[1]?.trim() || "H3 提示词写作规则（随 prompt-toolkit 分发）";
}

function createSkillProvider() {
  return {
    name: "prompt-toolkit",
    async list() {
      const skillText = fs.readFileSync(path.join(SKILL_DIR, "SKILL.md"), "utf8");
      return [
        {
          name: "h3-prompt-writing",
          description: skillDescription(skillText),
          source: "bundled",
          rank: 600,
          resourceBase: { kind: "directory", path: SKILL_DIR },
          locator: SKILL_DIR,
        },
      ];
    },
    async get(candidate) {
      const dir = String(candidate?.locator || SKILL_DIR);
      const skillText = fs.readFileSync(path.join(dir, "SKILL.md"), "utf8");
      const body = skillText.replace(/^---[\s\S]*?---\r?\n?/, "").trim();
      return {
        name: "h3-prompt-writing",
        description: candidate?.description || skillDescription(skillText),
        source: "bundled",
        content: body,
        metadata: {
          base: fs.readFileSync(path.join(dir, "references", "base-en.txt"), "utf8").trim(),
          reference: fs.readFileSync(path.join(dir, "references", "ref-en.txt"), "utf8").trim(),
        },
      };
    },
  };
}

class PromptToolkitService extends Service {
  constructor(ctx, optimizer) {
    super(ctx, "promptToolkit");
    this.optimizer = optimizer;
  }

  optimize(params) {
    return this.optimizer.optimize(params);
  }

  optimizeImage(params) {
    return this.optimizer.optimizeImage(params);
  }

  captionImage(params) {
    return this.optimizer.captionImage(params);
  }
}

function orderedPromptImages(files = []) {
  const byName = new Map(files.filter((file) => file?.buffer).map((file) => [file.fieldname, file]));
  const ordered = [];
  const take = (name) => {
    const file = byName.get(name);
    if (!file) return;
    byName.delete(name);
    ordered.push(file);
  };
  take("image");
  take("image1");
  take("images");
  for (let index = 2; index <= 15; index += 1) take(`image${index}`);
  for (const file of files) {
    if (ordered.length >= 15) break;
    if (file?.buffer && /image|frame/i.test(file.fieldname || "") && !ordered.includes(file)) ordered.push(file);
  }
  return ordered.slice(0, 15);
}

export function apply(ctx) {
  const gateway = ctx.gateway;
  const { comfy, config, logger, setup, upload } = gateway;
  const { uploadImages, abortOnDisconnect, registerActiveRequest, HttpError } = gateway.helpers;
  const promptOptimizer = createPromptOptimizer({
    config,
    comfy,
    logger,
    modelAliasFor: setup.modelAliasFor,
    loaderSpecs: () => setup.modelLoaderSpecs?.(),
    skills: gateway.skills,
  });
  const promptService = new PromptToolkitService(ctx, promptOptimizer);
  const router = gateway.createRouter();

  // 云端密钥优先走宿主凭据引用；保留旧 client 直传字段以兼容现有前端。
  const cloudConfig = (body) => {
    const ref = String(body.cloudApiKeyRef || "").trim();
    if (!ref) return { baseUrl: body.cloudBaseUrl, apiKey: body.cloudApiKey, model: body.cloudModel };
    if (!gateway.credentials) throw new HttpError("当前网关未提供凭据服务", { status: 500, code: "credentials_unavailable" });
    const hit = gateway.credentials.resolve(ref);
    if (!hit) throw new HttpError(`未配置凭据 ${ref}`, { status: 400, code: "credential_missing" });
    return { baseUrl: body.cloudBaseUrl, apiKey: hit.value, model: body.cloudModel };
  };

  router.get("/plugins/prompt-toolkit/version", (_req, res) => {
    res.json({ ok: true, plugin: "prompt-toolkit", version: "1.0.0", service: "promptToolkit" });
  });

  router.get("/plugins/prompt-toolkit/skills", async (_req, res) => {
    const items = gateway.skills ? await gateway.skills.list() : [];
    res.json({ ok: true, skills: items.map((item) => ({ name: item.name, provider: item.provider, source: item.source })) });
  });

  router.post("/v1/prompts/optimize", upload.any(), async (req, res) => {
    const body = req.body || {};
    if (String(body.task || "").toLowerCase() === "lyrics") {
      res.status(400).json({ error: { message: "歌词优化已迁移到 /v1/lyrics/optimize，请刷新画布", type: "invalid_request_error", code: "lyrics_endpoint_moved" } });
      return;
    }
    const files = orderedPromptImages(req.files || []);
    const useCloud = String(body.engine || "").toLowerCase() === "cloud";
    const uploadedImages = !useCloud && files.length ? await uploadImages(comfy, files) : [];
    const cloudImages = useCloud ? files.map((file) => `data:${file.mimetype || "image/png"};base64,${file.buffer.toString("base64")}`) : [];
    const abort = abortOnDisconnect(req, res, registerActiveRequest);
    try {
      const result = await promptOptimizer.optimize({
        prompt: body.prompt,
        mode: body.mode,
        duration: body.duration ?? body.seconds,
        referenceNote: body.referenceNote ?? body.reference_note,
        language: body.language,
        viggleMode: body.viggleMode,
        uploadedImages,
        cloudImages,
        imageCount: files.length,
        signal: abort.signal,
        engine: body.engine,
        cloud: cloudConfig(body),
      });
      res.json({ ok: true, ...result });
    } catch (error) {
      if (abort.signal.aborted) {
        logger.info(`prompt optimize 请求被客户端中断 ${req.id}`);
        return;
      }
      throw error;
    } finally {
      abort.cleanup();
    }
  });

  router.post("/v1/prompts/optimize-image", upload.any(), async (req, res) => {
    const body = req.body || {};
    const files = orderedPromptImages(req.files || []);
    const useCloud = String(body.engine || "").toLowerCase() === "cloud";
    const uploadedImages = !useCloud && files.length ? await uploadImages(comfy, files) : [];
    const abort = abortOnDisconnect(req, res, registerActiveRequest);
    try {
      const result = await promptOptimizer.optimizeImage({
        prompt: body.prompt,
        mode: body.mode,
        language: body.language,
        uploadedImages,
        imageCount: Number(body.imageCount) || 0,
        engine: body.engine,
        cloud: cloudConfig(body),
        signal: abort.signal,
      });
      res.json({ ok: true, ...result });
    } catch (error) {
      if (abort.signal.aborted) {
        logger.info(`image prompt optimize 请求被客户端中断 ${req.id}`);
        return;
      }
      throw error;
    } finally {
      abort.cleanup();
    }
  });

  router.post("/v1/prompts/caption", upload.any(), async (req, res) => {
    const body = req.body || {};
    const files = orderedPromptImages(req.files || []);
    if (!files.length) throw new HttpError("反推提示词请求缺少图片", { status: 400, code: "missing_reference_image" });
    const useCloud = String(body.engine || "").toLowerCase() === "cloud";
    const uploadedImages = useCloud ? [] : await uploadImages(comfy, files.slice(0, 1));
    const cloudImages = useCloud ? files.slice(0, 1).map((file) => `data:${file.mimetype || "image/png"};base64,${file.buffer.toString("base64")}`) : [];
    const abort = abortOnDisconnect(req, res, registerActiveRequest);
    try {
      const result = await promptOptimizer.captionImage({
        uploadedImages,
        cloudImages,
        language: body.language,
        instruction: body.instruction,
        engine: body.engine,
        cloud: cloudConfig(body),
        signal: abort.signal,
      });
      res.json({ ok: true, ...result });
    } catch (error) {
      if (abort.signal.aborted) {
        logger.info(`image caption 请求被客户端中断 ${req.id}`);
        return;
      }
      throw error;
    } finally {
      abort.cleanup();
    }
  });

  ctx.effect(() => gateway.routes.mount("prompt-toolkit", router));
  if (gateway.skills) {
    ctx.effect(() => gateway.skills.registerProvider(createSkillProvider()));
  }
  ctx.effect(() => gateway.provideExtension("promptToolkit", promptService));
}

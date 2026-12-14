const rt = () => globalThis.InfiniteCanvasRuntime;
const h = (...args) => rt().React.createElement(...args);

function icon(name, className = "size-4") {
    const Icon = rt().lucide?.[name];
    return Icon ? h(Icon, { className }) : "•";
}

function OptimizeButton(props) {
    const { Button } = rt().antd;
    return h(
        Button,
        {
            type: "text",
            className: "!h-8 shrink-0 !rounded-full !px-2 text-xs",
            style: { color: props.theme.node.text },
            icon: props.running ? icon("LoaderCircle", "size-3.5 animate-spin") : icon("Sparkles", "size-3.5"),
            disabled: props.disabled,
            onClick: props.onToggle,
            "aria-label": props.label,
        },
        props.label,
    );
}

function OptimizeOptions(props) {
    const { Button } = rt().antd;
    const t = props.t;
    const theme = props.theme;
    const engine = props.engine;
    return h(
        "div",
        {
            className: "mt-2 space-y-2 rounded-xl border p-2",
            style: { borderColor: theme.toolbar.border, background: theme.toolbar.panel },
            onPointerDown: (event) => event.stopPropagation(),
        },
        h(
            "div",
            { className: "flex items-center justify-between gap-2" },
            h("span", { className: "text-xs font-medium" }, props.title || t("canvas.promptPanel.optimizeOptions")),
            h(Button, {
                type: "text",
                size: "small",
                className: "!h-6 !w-6 !min-w-6 !rounded-full !p-0",
                icon: icon("X", "size-3.5"),
                onClick: props.onClose,
                "aria-label": t("canvas.promptPanel.optimizeClose"),
            }),
        ),
        h(
            "div",
            null,
            h("div", { className: "mb-1 text-[11px] opacity-70" }, t("canvas.promptPanel.optimizeEngine")),
            h(
                "div",
                { className: "grid grid-cols-2 gap-2" },
                h(Button, { size: "small", type: engine === "local" ? "primary" : "default", disabled: props.forceCloud, onClick: () => props.onEngineChange("local") }, t("canvas.promptPanel.optimizeEngineLocal")),
                h(Button, { size: "small", type: engine === "cloud" ? "primary" : "default", onClick: () => props.onEngineChange("cloud") }, t("canvas.promptPanel.optimizeEngineCloud")),
            ),
            props.forceCloud ? h("div", { className: "mt-1 text-[11px] leading-4 opacity-70" }, props.forceCloudReason || "该模式仅支持云端优化") : null,
            engine === "cloud"
                ? h(
                      "div",
                      { className: "mt-2 flex items-center justify-between gap-2 text-[11px] opacity-70" },
                      h("span", { className: "min-w-0 truncate" }, props.cloudReady ? t("canvas.promptPanel.optimizeCloudReady", { model: props.cloudModel || "" }) : t("canvas.promptPanel.optimizeCloudMissing")),
                      !props.cloudReady ? h(Button, { size: "small", className: "shrink-0", onClick: props.onOpenSettings }, t("canvas.promptPanel.optimizeOpenSettings")) : null,
                  )
                : null,
            engine === "local" && !props.localReady && !props.forceCloud
                ? h(
                      "div",
                      { className: "mt-2 flex items-center justify-between gap-2 text-[11px] opacity-70" },
                      h("span", { className: "min-w-0 truncate" }, t("canvas.promptPanel.optimizeLocalMissing")),
                      h(Button, { size: "small", className: "shrink-0", onClick: props.onOpenLocalSettings || props.onOpenSettings }, t("canvas.promptPanel.captionInstall")),
                  )
                : null,
        ),
        h(
            "div",
            null,
            h("div", { className: "mb-1 text-[11px] opacity-70" }, t("canvas.promptPanel.optimizeLanguage")),
            h(
                "div",
                { className: "grid grid-cols-2 gap-2" },
                h(Button, { size: "small", type: props.language === "zh" ? "primary" : "default", onClick: () => props.onLanguageChange("zh") }, t("canvas.promptPanel.optimizeLanguageZh")),
                h(Button, { size: "small", type: props.language === "en" ? "primary" : "default", onClick: () => props.onLanguageChange("en") }, t("canvas.promptPanel.optimizeLanguageEn")),
            ),
        ),
        h(
            "div",
            { className: "flex justify-end gap-2" },
            h(Button, { size: "small", onClick: props.onClose }, t("canvas.promptPanel.optimizeClose")),
            h(
                Button,
                {
                    size: "small",
                    type: "primary",
                    disabled: (engine === "cloud" && !props.cloudReady) || (engine === "local" && !props.localReady),
                    onClick: props.onStart,
                },
                t("canvas.promptPanel.optimizeStart"),
            ),
        ),
    );
}

export const id = "prompt-toolkit";
export const name = "提示词优化与反推";
export const version = "1.0.1";
export const description = "提示词优化（本地/云端）与文本面板反推引擎，随包附带 h3-prompt-writing skill 与提示词工作流模板。";
export const inject = ["canvas"];

export function apply(ctx) {
    for (const target of ["image", "video"]) {
        ctx.effect(() =>
            ctx.canvas.promptOptimizeButtons.register({
                id: `prompt-toolkit.optimize-button-${target}`,
                target,
                Component: OptimizeButton,
            }),
        );
        ctx.effect(() =>
            ctx.canvas.promptOptimizeOptions.register({
                id: `prompt-toolkit.optimize-options-${target}`,
                target,
                Component: OptimizeOptions,
            }),
        );
    }
    ctx.effect(() =>
        ctx.canvas.agentCapabilities.register({
            id: "prompt-toolkit:prompt-optimize",
            name: "提示词优化",
            order: 85,
            entry: "图片/视频提示词面板 → 优化提示词",
            when: "把简短描述扩写成提示词，或从图片反推提示词",
            how: "优化提示词使用当前提示词优化 API",
            uiOnly: true,
        }),
    );
}

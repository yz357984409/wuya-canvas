export function stripImageLabelPreamble(prompt) {
  return String(prompt || "")
    .replace(/^\uFEFF/, "")
    .trim()
    .replace(/^参考图片编号：[\s\S]*?\r?\n\r?\n/, "")
    .replace(/^Reference image labels:[\s\S]*?\r?\n\r?\n/, "")
    .trim();
}

export function reorderQwenEditPrompt(prompt) {
  return stripImageLabelPreamble(prompt);
}

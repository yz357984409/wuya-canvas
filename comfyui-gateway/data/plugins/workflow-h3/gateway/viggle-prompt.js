// 把人物参考照片谎称为视频帧会让模型矛盾而不换人；统一改写为 reference photo 身份参考口径。
export function normalizeViggleSwapPrompt(prompt) {
    const notes = [];
    let text = String(prompt || "").replace(/\r\n/g, "\n");
    text = text.replace(/^<Picture\s+(\d+)>\s+is\s+the\s+target\s+video['’]s\s+frame\s+at\s+the\s+pin\b.*$/gim, (line, index) => {
        const subject = line.match(/as\s+<Subject\s+(\d+)>/i);
        notes.push(`Picture ${index} 改为身份参考照片口径`);
        return subject
            ? `<Picture ${index}> is a reference photo of <Subject ${subject[1]}> (identity and wardrobe reference, not a video frame).`
            : `<Picture ${index}> is a reference photo of the corresponding subject (identity and wardrobe reference, not a video frame).`;
    });
    const pictureIds = new Set([...text.matchAll(/<Picture\s+(\d+)>/gi)].map((match) => match[1]));
    const kept = [];
    const removedSubjects = [];
    for (const line of text.split("\n")) {
        const subject = line.match(/^<Subject\s+(\d+)>/i);
        if (subject && !pictureIds.has(subject[1]) && /fully_preserved|keeps?\s+(?:her|his|their)\s+original|unchanged|original appearance/i.test(line)) {
            removedSubjects.push(subject[1]);
            notes.push(`移除无 Picture 的保留角色 Subject ${subject[1]}`);
            continue;
        }
        kept.push(line);
    }
    text = kept
        .map((line) => removedSubjects.reduce((acc, index) => acc.replace(new RegExp(`<Subject\\s+${index}>\\s*`, "gi"), ""), line))
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
    if (text) {
        const lines = text.split("\n");
        const defined = new Set([...text.matchAll(/^<Subject\s+(\d+)>\s+is\s+/gim)].map((match) => match[1]));
        const used = new Set([...text.matchAll(/<Subject\s+(\d+)>/gi)].map((match) => match[1]));
        const additions = [];
        for (const id of used) {
            if (defined.has(id)) continue;
            const retention = lines.find((line) => new RegExp(`^<Subject\\s+${id}>`, "i").test(line) && /is replaced/i.test(line));
            const picture = lines.find((line) => new RegExp(`^<Picture\\s+${id}>`, "i").test(line));
            if (!retention || !picture) continue;
            const source = (retention.match(/-\s*(.+?)\s+is replaced/i) || [])[1];
            const target = (picture.match(/showing\s+(.+)$/i) || [])[1];
            if (!source || !target) continue;
            additions.push(`<Subject ${id}> is ${source} replaced by the person in <Picture ${id}>: ${target.replace(/[。.]$/, "")}.`);
            notes.push(`补回缺失的 Subject ${id} 定义`);
        }
        if (additions.length) {
            const summaryIndex = lines.findIndex((line) => /^summary\s*:/i.test(line.trim()));
            const insertAt = summaryIndex >= 0 ? summaryIndex : lines.length;
            lines.splice(insertAt, 0, ...additions);
            text = lines.join("\n");
        }
    }
    return { text: text || String(prompt || ""), notes };
}

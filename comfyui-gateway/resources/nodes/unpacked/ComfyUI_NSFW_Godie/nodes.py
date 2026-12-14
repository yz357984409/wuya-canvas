import json
import os
import re
import time

CJK_RE = re.compile(r"[\u4e00-\u9fff]")
NORMALIZE_RE = re.compile(r"[\s\-_.,!?;:，。！？；：、·…—()（）\[\]【】{}<>《》\"'’‘“”/\\|@#$%^&*+=~`]+")
SENTENCE_RE = re.compile(r"[。！？!?；;\n]+")
TRAD = {
    "陰": "阴", "莖": "茎", "龜": "龟", "頭": "头", "體": "体", "絲": "丝",
    "襪": "袜", "褲": "裤", "內": "内", "濕": "湿", "撫": "抚", "睪": "睾",
    "門": "门", "騷": "骚", "褻": "亵", "強": "强", "姦": "奸", "誘": "诱",
    "亂": "乱", "倫": "伦", "賣": "卖", "買": "买", "愛": "爱",
}


def _normalize(text):
    s = str(text or "").lower()
    s = "".join(chr(ord(ch) - 0xFEE0) if 0xFF01 <= ord(ch) <= 0xFF5E else ch for ch in s)
    s = s.replace("\u3000", " ")
    s = NORMALIZE_RE.sub("", s)
    s = "".join(TRAD.get(ch, ch) for ch in s)
    return s


class NSFWTextFilter:
    _instance = None
    _rules = None
    _words = None
    _phrases = None
    _last_load_time = 0
    _cache_duration = 3600

    @classmethod
    def get_instance(cls):
        if cls._instance is None:
            cls._instance = NSFWTextFilter()
        return cls._instance

    def __init__(self):
        self.load_terms()

    def load_terms(self):
        now = time.time()
        if (self._rules is not None and self._words is not None and self._phrases is not None
                and now - self._last_load_time <= self._cache_duration):
            return
        base = os.path.dirname(os.path.abspath(__file__))
        rules = {
            "hard": [], "exposureActions": [], "softActions": [], "strongActions": [],
            "clothingActions": [], "exposureWeak": [], "touchWeak": [], "clothingWeak": [],
            "mildClothing": [], "benignContext": [], "benignWeak": [], "weakExclusions": {},
            "proximity": 12,
        }
        rules_path = os.path.join(base, "nsfw-rules.json")
        try:
            with open(rules_path, "r", encoding="utf-8") as f:
                parsed = json.load(f)
            for key, value in parsed.items():
                if isinstance(value, list):
                    rules[key] = [_normalize(item) for item in value if str(item).strip()]
            if isinstance(parsed.get("proximity"), (int, float)):
                rules["proximity"] = max(0, min(64, int(parsed["proximity"])))
            if isinstance(parsed.get("weakExclusions"), dict):
                for key, values in parsed["weakExclusions"].items():
                    if isinstance(values, list):
                        rules["weakExclusions"][_normalize(key)] = [_normalize(item) for item in values if str(item).strip()]
        except Exception as e:
            print(f"[NSFW Filter] Error loading nsfw-rules.json: {e}")
            try:
                with open(os.path.join(base, "nsfw.zh.txt"), "r", encoding="utf-8") as f:
                    rules["hard"] = [_normalize(line.strip()) for line in f
                                     if line.strip() and not line.strip().startswith("#")]
            except Exception as zh_error:
                print(f"[NSFW Filter] Error loading nsfw.zh.txt: {zh_error}")
        words, phrases = set(), set()
        try:
            with open(os.path.join(base, "nsfw.txt"), "r", encoding="utf-8") as f:
                for line in f:
                    term = line.strip().lower()
                    if not term or term.startswith("#"):
                        continue
                    (phrases if " " in term else words).add(term)
        except Exception as e:
            print(f"[NSFW Filter] Error loading nsfw.txt: {e}")
        self._rules, self._words, self._phrases = rules, words, phrases
        self._last_load_time = now
        print(f"[NSFW Filter] Loaded {len(rules['hard'])} hard, {len(rules['strongActions'])} strong, "
              f"{len(rules['softActions'])} soft, {len(words)} en words, {len(phrases)} en phrases")

    def _is_excluded(self, term, sentence, index):
        if len(term) != 1:
            return False
        excluded = self._rules["weakExclusions"].get(term) or []
        if not excluded:
            return False
        return index + 1 < len(sentence) and sentence[index + 1] in excluded

    def _match_indexes(self, sentence, term):
        indexes = []
        start = 0
        while True:
            index = sentence.find(term, start)
            if index < 0:
                break
            if not self._is_excluded(term, sentence, index):
                indexes.append(index)
            start = index + 1
        return indexes

    def _combo_hit(self, sentence, actions, targets, benign=False):
        benign_weak = set(self._rules["benignWeak"])
        proximity = self._rules["proximity"]
        for action in actions:
            action_indexes = self._match_indexes(sentence, action)
            if not action_indexes:
                continue
            for target in targets:
                if benign and target in benign_weak:
                    continue
                for target_index in self._match_indexes(sentence, target):
                    for action_index in action_indexes:
                        if abs(action_index - target_index) <= proximity:
                            return True
        return False

    def hit(self, text):
        self.load_terms()
        raw = str(text or "")
        if not raw.strip():
            return False
        rules = self._rules
        whole = _normalize(raw)
        for term in rules["hard"]:
            if term and term in whole:
                return True
        lowered = raw.lower()
        for term in list(self._words) + list(self._phrases):
            if term and re.search(r"(?<![a-z0-9])" + re.escape(term) + r"(?![a-z0-9])", lowered):
                return True
        for raw_sentence in SENTENCE_RE.split(raw):
            sentence = _normalize(raw_sentence)
            if not sentence:
                continue
            benign = any(term in sentence for term in rules["benignContext"])
            if self._combo_hit(sentence, rules["exposureActions"], rules["exposureWeak"], benign):
                return True
            if self._combo_hit(sentence, rules["softActions"], rules["touchWeak"], benign):
                return True
            if self._combo_hit(sentence, rules["strongActions"], rules["touchWeak"], benign):
                return True
            if self._combo_hit(sentence, rules["strongActions"], rules["mildClothing"], benign):
                return True
            if self._combo_hit(sentence, rules["clothingActions"], rules["clothingWeak"]):
                return True
            if self._combo_hit(sentence, rules["clothingActions"], rules["mildClothing"]):
                return True
        return False


class NSFWFilterNode:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "text": ("STRING", {"multiline": True}),
            },
            "optional": {
                "blocked_text": ("STRING", {"default": "正能量", "multiline": False}),
                "replacement_char": ("STRING", {"default": "*", "multiline": False}),
            },
        }

    RETURN_TYPES = ("STRING",)
    FUNCTION = "filter_nsfw"
    CATEGORY = "text"
    OUTPUT_NODE = True
    DISPLAY_NAME = "ComfyUI_NSFW_Godie"

    def filter_nsfw(self, text, blocked_text="正能量", replacement_char="*"):
        # 命中任意违禁词/组合：整条提示词替换为 blocked_text（默认「正能量」），继续生成。
        if not text:
            return (text,)
        blocked_text = str(blocked_text or "正能量").strip() or "正能量"
        if NSFWTextFilter.get_instance().hit(text):
            print("[NSFW Filter] 命中违禁词，整条替换为：", blocked_text)
            return (blocked_text,)
        return (text,)


NODE_CLASS_MAPPINGS = {
    "NSFWFilterNode": NSFWFilterNode,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "NSFWFilterNode": "ComfyUI_NSFW_Godie",
}

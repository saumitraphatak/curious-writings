#!/usr/bin/env python3
"""
generate_voice.py — generate an alternate narration voice for Curious Writings.

The site ships a female studio narration (Azure "Ava"). This script produces a
matching set in another voice (default: a male neural voice) so the player's
voice selector can offer a true studio male option.

It writes, mirroring the existing female layout:
  assets/audio/<gender>/<slug>.mp3        + <slug>.json   (per-essay, with cues)
  assets/audio/book/<gender>/<slug>.mp3   + manifest.json (audiobook chapters)

The player automatically prefers these files when present and falls back to a
device voice when they are absent.

REQUIREMENTS (run on a machine with internet access):
  pip install edge-tts
USAGE:
  python tools/generate_voice.py                 # male set, defaults
  python tools/generate_voice.py --essays-only
  python tools/generate_voice.py --book-only
  python tools/generate_voice.py --voice en-US-GuyNeural --gender male
"""
import argparse, asyncio, json, os, re, sys
from html.parser import HTMLParser

ROOT = os.getcwd()
ARTICLES_DIR = os.path.join(ROOT, "articles")
TEX = os.path.join(ROOT, "assets", "book", "the-distance-between-two-homes.tex")
FEMALE_BOOK_MANIFEST = os.path.join(ROOT, "assets", "audio", "book", "manifest.json")

BLOCK_TAGS = {"p", "h2", "h3", "blockquote", "li"}


def mp3_duration_seconds(mp3_bytes: bytes) -> float:
    """Compute exact duration of an MPEG-1/2/2.5 Layer III byte stream by parsing frame headers."""
    BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0]
    BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0]
    SAMPLERATES = {
        3: [44100, 48000, 32000],
        2: [22050, 24000, 16000],
        0: [11025, 12000, 8000],
    }
    i = 0
    n = len(mp3_bytes)
    total_dur = 0.0
    if n >= 10 and mp3_bytes[:3] == b"ID3":
        size = (
            ((mp3_bytes[6] & 0x7F) << 21)
            | ((mp3_bytes[7] & 0x7F) << 14)
            | ((mp3_bytes[8] & 0x7F) << 7)
            | (mp3_bytes[9] & 0x7F)
        )
        i = 10 + size
    while i + 4 <= n:
        if mp3_bytes[i] == 0xFF and (mp3_bytes[i + 1] & 0xE0) == 0xE0:
            b1 = mp3_bytes[i + 1]
            b2 = mp3_bytes[i + 2]
            version_id = (b1 >> 3) & 0x03
            layer = (b1 >> 1) & 0x03
            bitrate_idx = (b2 >> 4) & 0x0F
            sr_idx = (b2 >> 2) & 0x03
            padding = (b2 >> 1) & 0x01
            if version_id == 1 or layer != 1 or bitrate_idx in (0, 15) or sr_idx == 3:
                i += 1
                continue
            sr = SAMPLERATES[version_id][sr_idx]
            if version_id == 3:
                bitrate = BITRATES_V1_L3[bitrate_idx] * 1000
                samples_per_frame = 1152
                frame_len = (144 * bitrate) // sr + padding
            else:
                bitrate = BITRATES_V2_L3[bitrate_idx] * 1000
                samples_per_frame = 576
                frame_len = (72 * bitrate) // sr + padding
            if frame_len <= 0:
                i += 1
                continue
            total_dur += samples_per_frame / sr
            i += frame_len
        else:
            i += 1
    return total_dur


class BlockExtractor(HTMLParser):
    """Collect text of p/h2/h3/blockquote/li inside .article-body,
    excluding <p> nested in <blockquote> — matching js/listen.js."""
    def __init__(self):
        super().__init__()
        self.lang = "en"
        self.in_body = 0
        self.stack = []
        self.capturing = None   # (tag, parts)
        self.blocks = []
        self._body_div_depth = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "html" and "lang" in a:
            self.lang = a["lang"]
        if tag == "div" and a.get("class", "").find("article-body") != -1:
            self.in_body += 1
            self._body_div_depth = len(self.stack)
        self.stack.append(tag)
        if self.in_body and self.capturing is None and tag in BLOCK_TAGS:
            if tag == "p" and "blockquote" in self.stack[:-1]:
                return
            self.capturing = (tag, [])

    def handle_data(self, data):
        if self.capturing is not None:
            self.capturing[1].append(data)

    def handle_endtag(self, tag):
        if self.capturing is not None and tag == self.capturing[0]:
            text = re.sub(r"\s+", " ", "".join(self.capturing[1])).strip()
            if text:
                self.blocks.append(text)
            self.capturing = None
        if self.stack and self.stack[-1] == tag:
            self.stack.pop()
        if tag == "div" and self.in_body and len(self.stack) == self._body_div_depth:
            self.in_body = max(0, self.in_body - 1)


def extract_essay_blocks(html_path):
    with open(html_path, encoding="utf-8") as f:
        p = BlockExtractor()
        p.feed(f.read())
    return p.blocks, p.lang


def clean_latex_paragraphs(text: str):
    lines = [line.split("%")[0] if not line.lstrip().startswith("%") else "" for line in text.splitlines()]
    text = "\n".join(lines)
    text = re.sub(r"\\dropcap\{([^}]*)\}\{([^}]*)\}", r"\1\2", text)
    text = re.sub(r"\\bookpart\{[^}]*\}\{[^}]*\}\{[^}]*\}", "", text)
    text = re.sub(r"\\(scene|clearpage|newpage|backmatter|frontmatter|vfill|noindent|ignorespaces|hfill|tableofcontents)\b", "", text)
    text = re.sub(r"\\vspace\*?\{[^}]*\}", "", text)
    text = re.sub(r"\\rule\{[^}]*\}\{[^}]*\}", "", text)
    text = re.sub(r"\\color\{[^}]*\}", "", text)
    text = re.sub(r"\\(small|footnotesize|itshape|bfseries|scshape|centering)\b", "", text)
    text = re.sub(r"\\begin\{(pquote|center)\}|\\end\{(pquote|center)\}", "\n\n", text)
    for _ in range(3):
        text = re.sub(r"\\(?:textit|textbf|textsf|emph|url)\{([^}]*)\}", r"\1", text)
    text = text.replace(r'\"o', "ö").replace(r"\'e", "é").replace(r"\$", "$")
    text = text.replace(r"\quad", " ").replace(r"\cdot", "·")
    text = text.replace("---", " — ").replace("--", "–")
    text = text.replace("``", '"').replace("''", '"')
    text = text.replace(r"\\", "\n")
    text = re.sub(r"\\[a-zA-Z]+\*?(?:\[[^\]]*\])?(?:\{[^}]*\})?", "", text)
    text = text.replace("{", "").replace("}", "")
    paras = []
    for block in re.split(r"\n\s*\n", text):
        p = re.sub(r"\s+", " ", block).strip()
        if p and not p.startswith("https://"):
            paras.append(p)
    return paras


def detex_tex_chapters():
    """Return list of (title, paragraphs) in document order from the .tex,
    starting after \\begin{document}."""
    src = open(TEX, encoding="utf-8").read()
    doc_start = src.find(r"\begin{document}")
    doc_end = src.rfind(r"\end{document}")
    body_all = src[doc_start:doc_end if doc_end != -1 else len(src)]

    pat = re.compile(r"\\(starchapter|chapter\*?)\{([^}]+)\}")
    matches = list(pat.finditer(body_all))
    chunks = []
    numbered = 0
    for i, m in enumerate(matches):
        cmd = m.group(1)
        title = re.sub(r"\s+", " ", m.group(2)).strip()
        start = m.end()
        end = matches[i + 1].start() if i + 1 < len(matches) else len(body_all)
        chunk = body_all[start:end]
        if cmd == "chapter":
            numbered += 1
            spoken_title = f"Chapter {numbered}: {title}"
        else:
            spoken_title = title
        paras = clean_latex_paragraphs(chunk)
        chunks.append((title, [spoken_title] + paras))
    return chunks


async def _synth_once(text, voice, rate):
    import edge_tts
    comm = edge_tts.Communicate(text, voice, rate=rate)
    audio = bytearray()
    async for ch in comm.stream():
        if ch["type"] == "audio":
            audio.extend(ch["data"])
    data = bytes(audio)
    return data, mp3_duration_seconds(data)


async def synth(text, voice, rate="-3%"):
    """Return (mp3_bytes, duration_seconds) for one text chunk with timeout & retry."""
    for attempt in range(5):
        try:
            data, dur = await asyncio.wait_for(_synth_once(text, voice, rate), timeout=45.0)
            if data:
                return data, dur
        except Exception:
            if attempt == 4:
                raise
            await asyncio.sleep(2.0 * (attempt + 1))
    return b"", 0.0


async def gen_essays(voice, gender, marathi_voice=None):
    out_dir = os.path.join(ROOT, "assets", "audio", gender)
    os.makedirs(out_dir, exist_ok=True)
    files = sorted(f for f in os.listdir(ARTICLES_DIR) if re.match(r"\d\d-.*\.html$", f))
    sem = asyncio.Semaphore(2)

    for fn in files:
        slug = fn[:-5]
        mp3_path = os.path.join(out_dir, slug + ".mp3")
        cue_path = os.path.join(out_dir, slug + ".json")
        if os.path.exists(mp3_path) and os.path.exists(cue_path) and os.path.getsize(mp3_path) > 1000:
            print(f"  essay {slug}: skipped (exists)")
            continue
        blocks, lang = extract_essay_blocks(os.path.join(ARTICLES_DIR, fn))
        if not blocks:
            print("  ! no blocks:", slug)
            continue
        use_voice = marathi_voice if (marathi_voice and lang.startswith("mr")) else voice

        async def synth_one(b):
            async with sem:
                return await synth(b, use_voice)

        parts = await asyncio.gather(*(synth_one(b) for b in blocks))
        audio = bytearray()
        cues = []
        t = 0.0
        for i, (data, dur) in enumerate(parts):
            cues.append({"index": i, "start": round(t, 2), "end": round(t + dur, 2)})
            audio.extend(data)
            t += dur
        with open(mp3_path, "wb") as f:
            f.write(audio)
        with open(cue_path, "w", encoding="utf-8") as f:
            json.dump({"slug": slug, "voice": use_voice, "duration": round(t, 1), "cues": cues}, f, indent=2)
        print(f"  essay {slug}: {len(blocks)} blocks, {t:.0f}s ({use_voice})", flush=True)


async def gen_book(voice, gender):
    fem = json.load(open(FEMALE_BOOK_MANIFEST, encoding="utf-8"))
    chapters_meta = fem["chapters"]
    tex_chunks = detex_tex_chapters()
    if len(tex_chunks) != len(chapters_meta):
        print(f"  ! chapter count mismatch: tex={len(tex_chunks)} manifest={len(chapters_meta)}")
        print("    Review detex_tex_chapters(); aborting book generation.")
        return
    out_dir = os.path.join(ROOT, "assets", "audio", "book", gender)
    os.makedirs(out_dir, exist_ok=True)
    sem = asyncio.Semaphore(2)
    out_chapters = []
    total = 0.0
    for meta, (title, paras) in zip(chapters_meta, tex_chunks):
        mp3_path = os.path.join(out_dir, meta["slug"] + ".mp3")
        if os.path.exists(mp3_path) and os.path.getsize(mp3_path) > 1000:
            dur = mp3_duration_seconds(open(mp3_path, "rb").read())
            total += dur
            out_chapters.append({"index": meta["index"], "slug": meta["slug"],
                                 "title": meta["title"],
                                 "src": f"assets/audio/book/{gender}/{meta['slug']}.mp3",
                                 "duration": round(dur, 1)})
            print(f"  chapter {meta['slug']}: skipped ({dur:.0f}s)", flush=True)
            continue

        async def synth_one(p):
            async with sem:
                return await synth(p, voice)

        parts = await asyncio.gather(*(synth_one(p) for p in paras))
        audio = bytearray()
        dur = 0.0
        for data, d in parts:
            audio.extend(data)
            dur += d
        with open(mp3_path, "wb") as f:
            f.write(audio)
        total += dur
        out_chapters.append({"index": meta["index"], "slug": meta["slug"],
                             "title": meta["title"],
                             "src": f"assets/audio/book/{gender}/{meta['slug']}.mp3",
                             "duration": round(dur, 1)})
        print(f"  chapter {meta['slug']}: {dur:.0f}s  (tex title: {title[:40]})", flush=True)
    manifest = {"bookTitle": fem["bookTitle"], "author": fem["author"],
                "voice": voice, "totalDuration": round(total, 1), "chapters": out_chapters}
    with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"  book total: {total/60:.1f} min -> assets/audio/book/{gender}/manifest.json", flush=True)


def main():
    ap = argparse.ArgumentParser(description="Generate an alternate narration voice.")
    ap.add_argument("--voice", default="en-US-AndrewMultilingualNeural")
    ap.add_argument("--marathi-voice", default="mr-IN-ManoharNeural")
    ap.add_argument("--gender", default="male", choices=["male", "female"],
                    help="output subfolder name the player looks for")
    ap.add_argument("--essays-only", action="store_true")
    ap.add_argument("--book-only", action="store_true")
    args = ap.parse_args()
    try:
        import edge_tts  # noqa
    except ImportError:
        sys.exit("edge-tts not installed. Run:  pip install edge-tts")
    if not os.path.isdir(ARTICLES_DIR):
        sys.exit("Run this from the repo root (articles/ not found).")
    print(f"Voice: {args.voice} (Marathi: {args.marathi_voice}) -> assets/audio/{args.gender}/ and /book/{args.gender}/", flush=True)

    async def run():
        if not args.book_only:
            print("Essays:", flush=True)
            await gen_essays(args.voice, args.gender, marathi_voice=args.marathi_voice)
        if not args.essays_only:
            print("Book:", flush=True)
            await gen_book(args.voice, args.gender)

    asyncio.run(run())
    print("Done. Commit the new assets/audio/<gender>/ files and push.", flush=True)


if __name__ == "__main__":
    main()

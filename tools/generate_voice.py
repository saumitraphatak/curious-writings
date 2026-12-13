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
Notes:
  * Run from the repo root.
  * en-US-AndrewMultilingualNeural is used by default because it handles the
    Marathi essay (#10) like the female "AvaMultilingual" voice does.
  * Cue timings come from edge-tts word-boundary events, so highlighting stays
    in sync with this voice's own pacing.
"""
import argparse, asyncio, json, os, re, sys
from html.parser import HTMLParser

ROOT = os.getcwd()
ARTICLES_DIR = os.path.join(ROOT, "articles")
TEX = os.path.join(ROOT, "assets", "book", "the-distance-between-two-homes.tex")
FEMALE_BOOK_MANIFEST = os.path.join(ROOT, "assets", "audio", "book", "manifest.json")

BLOCK_TAGS = {"p", "h2", "h3", "blockquote", "li"}

class BlockExtractor(HTMLParser):
    """Collect text of p/h2/h3/blockquote/li inside .article-body,
    excluding <p> nested in <blockquote> — matching js/listen.js."""
    def __init__(self):
        super().__init__()
        self.in_body = 0
        self.depth_in_body = 0
        self.stack = []
        self.capturing = None   # (tag, parts)
        self.blocks = []
        self._body_div_depth = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "div" and a.get("class", "").find("article-body") != -1:
            self.in_body += 1
            self._body_div_depth = len(self.stack)
        self.stack.append(tag)
        if self.in_body and self.capturing is None and tag in BLOCK_TAGS:
            # skip <p> directly inside a blockquote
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
    return p.blocks

def detex_tex_chapters():
    """Return list of (title, body_text) in document order from the .tex,
    splitting on \\chapter, \\chapter*, and \\starchapter."""
    import subprocess, shutil
    src = open(TEX, encoding="utf-8").read()
    # drop everything before the first chapter-like marker
    pat = re.compile(r"\\(?:starchapter|chapter\*?)\{")
    marks = [m.start() for m in pat.finditer(src)]
    chunks = []
    for i, start in enumerate(marks):
        end = marks[i + 1] if i + 1 < len(marks) else len(src)
        chunk = src[start:end]
        # title = braces right after the command
        tm = re.match(r"\\(?:starchapter|chapter\*?)\{(.*?)\}", chunk, re.S)
        title = re.sub(r"\s+", " ", tm.group(1)).strip() if tm else "Chapter"
        body = chunk[tm.end():] if tm else chunk
        if shutil.which("detex"):
            body = subprocess.run(["detex"], input=body, capture_output=True, text=True).stdout
        else:
            body = re.sub(r"\\[a-zA-Z]+\*?(\[[^\]]*\])?(\{[^}]*\})?", " ", body)
            body = re.sub(r"[{}]", " ", body)
        body = re.sub(r"[ \t]+", " ", body)
        body = re.sub(r"\n\s*\n+", "\n\n", body).strip()
        chunks.append((title, body))
    return chunks

async def synth(text, voice):
    """Return (mp3_bytes, duration_seconds) for one text chunk."""
    import edge_tts
    comm = edge_tts.Communicate(text, voice)
    audio = bytearray()
    last_end = 0.0
    async for ch in comm.stream():
        if ch["type"] == "audio":
            audio.extend(ch["data"])
        elif ch["type"] == "WordBoundary":
            last_end = (ch["offset"] + ch["duration"]) / 1e7
    return bytes(audio), last_end

async def gen_essays(voice, gender):
    out_dir = os.path.join(ROOT, "assets", "audio", gender)
    os.makedirs(out_dir, exist_ok=True)
    files = sorted(f for f in os.listdir(ARTICLES_DIR) if re.match(r"\d\d-.*\.html$", f))
    for fn in files:
        slug = fn[:-5]
        blocks = extract_essay_blocks(os.path.join(ARTICLES_DIR, fn))
        if not blocks:
            print("  ! no blocks:", slug); continue
        audio = bytearray(); cues = []; t = 0.0
        for i, b in enumerate(blocks):
            data, dur = await synth(b, voice)
            cues.append({"index": i, "start": round(t, 2), "end": round(t + dur, 2)})
            audio.extend(data); t += dur
        with open(os.path.join(out_dir, slug + ".mp3"), "wb") as f:
            f.write(audio)
        with open(os.path.join(out_dir, slug + ".json"), "w", encoding="utf-8") as f:
            json.dump({"slug": slug, "voice": voice, "duration": round(t, 1), "cues": cues}, f, indent=2)
        print(f"  essay {slug}: {len(blocks)} blocks, {t:.0f}s")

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
    out_chapters = []; total = 0.0
    for meta, (title, body) in zip(chapters_meta, tex_chunks):
        if not body.strip():
            print("  ! empty chapter body:", meta["slug"]); continue
        data, dur = await synth(body, voice)
        with open(os.path.join(out_dir, meta["slug"] + ".mp3"), "wb") as f:
            f.write(data)
        total += dur
        out_chapters.append({"index": meta["index"], "slug": meta["slug"],
                             "title": meta["title"],
                             "src": f"assets/audio/book/{gender}/{meta['slug']}.mp3",
                             "duration": round(dur, 1)})
        print(f"  chapter {meta['slug']}: {dur:.0f}s  (tex title: {title[:40]})")
    manifest = {"bookTitle": fem["bookTitle"], "author": fem["author"],
                "voice": voice, "totalDuration": round(total, 1), "chapters": out_chapters}
    with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"  book total: {total/60:.0f} min -> assets/audio/book/{gender}/manifest.json")

def main():
    ap = argparse.ArgumentParser(description="Generate an alternate narration voice.")
    ap.add_argument("--voice", default="en-US-AndrewMultilingualNeural")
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
    print(f"Voice: {args.voice}  ->  assets/audio/{args.gender}/ and /book/{args.gender}/")
    async def run():
        if not args.book_only:
            print("Essays:"); await gen_essays(args.voice, args.gender)
        if not args.essays_only:
            print("Book:"); await gen_book(args.voice, args.gender)
    asyncio.run(run())
    print("Done. Commit the new assets/audio/<gender>/ files and push.")

if __name__ == "__main__":
    main()

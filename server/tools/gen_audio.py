"""用 ElevenLabs 生成游戏的配乐和音效（12-06）。

用法：server/.venv/Scripts/python.exe server/tools/gen_audio.py [sfx|music|all] [名字...]
- key 从项目根目录 .env 的 ELEVENLABS_API_KEY 读，不写进代码。
- 生成的原始文件放 promo/audio_gen/raw/，处理好的（切静音、配乐做成无缝循环、压缩）放 web/public/sfx 和 web/public/music。
- 已经生成过的跳过（要重来就删掉 raw 里那个文件）。
"""
from __future__ import annotations

import json
import subprocess
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "promo" / "audio_gen" / "raw"
SFX_OUT = ROOT / "web" / "public" / "sfx"
MUSIC_OUT = ROOT / "web" / "public" / "music"


def key() -> str:
    for line in (ROOT / ".env").read_text(encoding="utf-8").splitlines():
        if line.startswith("ELEVENLABS_API_KEY="):
            return line.split("=", 1)[1].strip()
    raise SystemExit("没有 ELEVENLABS_API_KEY")


# 音效：名字 → (描述, 秒数)。名字和 web/src/sfx.ts 里的一一对应
SFX = {
    "tap": ("very short soft tap on packed snow, muffled and round, cute casual game UI click, dry, no reverb", 0.3),
    "select": ("tiny crisp ice crystal tick, bright soft glassy ping, cute game menu hover sound, very short, dry", 0.35),
    "open": ("soft airy whoosh with a light icy sparkle, like a little ice door gliding open, cute game UI open sound", 0.7),
    "close": ("short soft muffled whoosh ending in a gentle snow thump, cute game UI close sound", 0.5),
    "freeze": ("quick frosty crackle of water freezing into ice, shimmering, short", 0.6),
    "chime": ("gentle glass wind chime twinkle, warm and soft, two notes, cute game notification", 1.0),
    "bear": ("friendly cartoon polar bear short low happy grumble, warm and cute, not scary", 1.0),
    "right": ("cheerful correct answer sound, soft marimba two notes rising with a tiny sparkle, cute casual game", 0.8),
    "wrong": ("soft gentle wrong answer sound, low muted wooden boop going down, friendly not harsh, cute game", 0.6),
    "clear": ("short happy victory jingle, celesta and glockenspiel rising arpeggio ending with sparkle, cute game level complete", 2.0),
    "unlock": ("small icy lock click followed by a bright little sparkle, game unlock reward", 0.8),
    "drop": ("single clear water droplet plop into icy water, short", 0.4),
    "page": ("single soft paper notebook page turn, quick flip", 0.6),
    "mail": ("paper envelope dropping into a small metal mailbox with a soft clink, letter delivered", 0.9),
    "splash": ("small fishing float plops into icy lake water, little splash", 0.8),
    "chirp": ("tiny cute baby arctic fox happy squeak, short, cartoon game character", 0.5),
}

# 配乐：名字 → 描述。90 秒，后期做成无缝循环
MUSIC = {
    "sea": "Dreamy under-ice ocean theme for a stylish anime game main menu: smooth chill electronic, jazzy electric piano chords, soft round sub bass, airy synth pads, gentle shimmering arpeggio, light crisp drums, calm but cool, 92 BPM, instrumental, steady loopable groove without a big ending",
    "igloo": "Cozy instrumental music for a cute arctic igloo home in a game: warm felt piano, soft celesta and music box, gentle plucked strings, light brushed percussion, calm and tender, 84 BPM, instrumental, steady loopable without a big ending",
    "expedition": "Light adventurous exploration music for a cute learning game map: pizzicato strings, marimba, bright woodwinds, soft hand percussion, curious and hopeful, 100 BPM, instrumental, steady loopable without a big ending",
    "cave": "Mysterious ice cave music for a cute game: glassy bells, soft deep drones, sparse kalimba, gentle distant echoes, curious and calm not scary, 80 BPM, instrumental, steady loopable without a big ending",
    "fogsea": "Upbeat card battle music for a cute roguelike deckbuilder: light driving drums, staccato strings, bouncy synth bass, playful brass stabs, focused and fun, 118 BPM, instrumental, steady loopable without a big ending",
    "street": "Breezy walking music for a friendly little town street: ukulele, soft whistled melody without vocals, light claps, glockenspiel, sunny and relaxed, 104 BPM, instrumental, steady loopable without a big ending",
}


def post(url: str, body: dict, out: Path, timeout: int) -> None:
    req = urllib.request.Request(url, data=json.dumps(body).encode(), method="POST",
                                 headers={"xi-api-key": key(), "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        out.write_bytes(r.read())


def ff(*args: str) -> None:
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


def make_sfx(name: str) -> str:
    text, sec = SFX[name]
    raw = RAW / f"sfx_{name}.mp3"
    if not raw.exists():
        # 接口最短 0.5 秒；要更短的先按 0.5 秒生成，后面再剪
        post("https://api.elevenlabs.io/v1/sound-generation", {"text": text, "duration_seconds": max(0.5, sec), "prompt_influence": 0.7}, raw, 120)
    # 切掉开头的静音、剪到要的长度、结尾淡出、单声道、响度统一
    ff("-i", str(raw), "-af", "silenceremove=start_periods=1:start_threshold=-50dB,atrim=0:%.2f,afade=t=out:st=%.2f:d=0.08" % (sec, max(0.05, sec - 0.1)),
       "-ac", "1", "-ar", "44100", "-b:a", "96k", str(RAW / f"_cut_{name}.mp3"))
    # 峰值统一到 -4 dB（短音效用 loudnorm 不准，会顶到 0 dB 破音）
    probe = subprocess.run(["ffmpeg", "-v", "info", "-i", str(RAW / f"_cut_{name}.mp3"), "-af", "volumedetect", "-f", "null", "-"],
                           capture_output=True, text=True).stderr
    peak = float(probe.split("max_volume:")[1].split("dB")[0])
    ff("-i", str(RAW / f"_cut_{name}.mp3"), "-af", f"volume={-4 - peak:.2f}dB,alimiter=limit=0.63:level=false",
       "-ac", "1", "-b:a", "96k", str(SFX_OUT / f"{name}.mp3"))
    return name


def make_music(name: str) -> str:
    raw = RAW / f"music_{name}.mp3"
    if not raw.exists():
        post("https://api.elevenlabs.io/v1/music", {"prompt": MUSIC[name], "music_length_ms": 90000, "force_instrumental": True}, raw, 600)
    # 无缝循环：把结尾 3 秒和开头 3 秒交叉淡化，接在中间段后面；整体响度压低一点，当背景
    dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(raw)],
                               capture_output=True, text=True).stdout.strip())
    x = 3.0
    ff("-i", str(raw), "-filter_complex",
       f"[0:a]atrim=start={x}:end={dur - x},asetpts=PTS-STARTPTS[mid];"
       f"[0:a]atrim=start={dur - x}:end={dur},asetpts=PTS-STARTPTS[tail];"
       f"[0:a]atrim=start=0:end={x},asetpts=PTS-STARTPTS[head];"
       f"[tail][head]acrossfade=d={x}:c1=tri:c2=tri[seam];"
       f"[mid][seam]concat=n=2:v=0:a=1,loudnorm=I=-20:TP=-2:LRA=9[out]",
       "-map", "[out]", "-ar", "44100", "-b:a", "112k", str(MUSIC_OUT / f"{name}.mp3"))
    return name


if __name__ == "__main__":
    what = sys.argv[1] if len(sys.argv) > 1 else "all"
    only = set(sys.argv[2:])
    RAW.mkdir(parents=True, exist_ok=True)
    SFX_OUT.mkdir(parents=True, exist_ok=True)
    MUSIC_OUT.mkdir(parents=True, exist_ok=True)
    jobs = []
    # 配乐接口同时只让跑 2 个左右（多了 429），音效可以多开
    with ThreadPoolExecutor(1 if what == "music" else 3) as ex:
        if what in ("sfx", "all"):
            jobs += [ex.submit(make_sfx, n) for n in SFX if not only or n in only]
        if what in ("music", "all"):
            jobs += [ex.submit(make_music, n) for n in MUSIC if not only or n in only]
        for j in jobs:
            try:
                print("ok", j.result(), flush=True)
            except Exception as e:  # noqa: BLE001
                print("FAIL", type(e).__name__, str(e)[:200], flush=True)

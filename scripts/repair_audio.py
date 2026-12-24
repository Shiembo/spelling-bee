#!/usr/bin/env python3
"""Keep only word clips that speech recognition can hear, and slow those clips down."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

from faster_whisper import WhisperModel
from kokoro import KPipeline

sys.path.insert(0, str(Path(__file__).resolve().parent))
from generate_audio import (
    AUDIO_DIR,
    MANIFEST_PATH,
    REPORT_PATH,
    heard_ok,
    norm,
    speak,
    transcribe,
    write_mp3,
)

def duration_ms(path: Path) -> int:
    probe = subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        text=True,
        stderr=subprocess.DEVNULL,
    ).strip()
    return int(float(probe) * 1000)

def make_slow(source: Path, dest: Path) -> int:
    subprocess.check_call(
        ["ffmpeg", "-y", "-i", str(source), "-filter:a", "atempo=0.78", "-ac", "1", "-ar", "24000", "-b:a", "48k", str(dest)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    return duration_ms(dest)

def main() -> int:
    manifest = json.loads(MANIFEST_PATH.read_text())
    pipe = KPipeline(lang_code="b")
    asr = WhisperModel("small.en", device="cpu", compute_type="int8")
    misses = []
    words = list(manifest["words"].values())
    for index, entry in enumerate(words, 1):
        accept = entry.get("accept", [])
        word_path = AUDIO_DIR / entry["clips"]["word"]["file"]
        heard = transcribe(asr, word_path)
        ok = heard_ok(entry["word"], heard, accept)
        takes = 0
        while not ok and takes < 6:
            takes += 1
            audio = speak(pipe, entry["word"] + ".", 0.95)
            write_mp3(audio, word_path)
            heard = transcribe(asr, word_path)
            ok = heard_ok(entry["word"], heard, accept)
        entry["clips"]["word"]["durationMs"] = duration_ms(word_path)
        slow_path = AUDIO_DIR / entry["clips"]["slow"]["file"]
        entry["clips"]["slow"]["durationMs"] = make_slow(word_path, slow_path)

        sentence_path = AUDIO_DIR / entry["clips"]["sentence"]["file"]
        sentence_heard = transcribe(asr, sentence_path)
        sentence_ok = heard_ok(entry["word"], sentence_heard, accept) or norm(entry["word"])[:5] in norm(sentence_heard)
        sentence_takes = 0
        while not sentence_ok and sentence_takes < 3:
            sentence_takes += 1
            audio = speak(pipe, entry["sentence"], 1.0)
            write_mp3(audio, sentence_path)
            sentence_heard = transcribe(asr, sentence_path)
            sentence_ok = heard_ok(entry["word"], sentence_heard, accept) or norm(entry["word"])[:5] in norm(sentence_heard)
        entry["clips"]["sentence"]["durationMs"] = duration_ms(sentence_path)

        problems = []
        if not ok:
            problems.append({"kind": "word", "heard": heard})
        if not sentence_ok:
            problems.append({"kind": "sentence", "heard": sentence_heard})
        if problems:
            misses.append({"id": entry["id"], "word": entry["word"], "problems": problems})
            print(f"{index}/{len(words)} CHECK {entry['word']} {problems}", flush=True)
        else:
            print(f"{index}/{len(words)} OK {entry['word']} takes={takes}", flush=True)

    MANIFEST_PATH.write_text(json.dumps(manifest))
    REPORT_PATH.write_text(json.dumps({"checked": len(words), "misses": misses}, indent=2))
    print(f"done misses={len(misses)}", flush=True)
    return 0

if __name__ == "__main__":
    sys.exit(main())

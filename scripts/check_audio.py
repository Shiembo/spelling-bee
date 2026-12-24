#!/usr/bin/env python3
"""Rebuild slow clips from the word take, then hold out any word the listening check fails."""

from __future__ import annotations

import json
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

from faster_whisper import WhisperModel

sys.path.insert(0, str(Path(__file__).resolve().parent))
from generate_audio import AUDIO_DIR, MANIFEST_PATH, REPORT_PATH, heard_ok, norm, transcribe

def duration_ms(path: Path) -> int:
    probe = subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        text=True,
        stderr=subprocess.DEVNULL,
    ).strip()
    return int(float(probe) * 1000)

def make_slow(source: Path, dest: Path) -> None:
    subprocess.check_call(
        ["ffmpeg", "-y", "-i", str(source), "-filter:a", "atempo=0.78", "-ac", "1", "-ar", "24000", "-b:a", "48k", str(dest)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

def main() -> int:
    manifest = json.loads(MANIFEST_PATH.read_text())
    asr = WhisperModel("small.en", device="cpu", compute_type="int8")
    misses = []
    playable = defaultdict(int)
    words = list(manifest["words"].values())
    for index, entry in enumerate(words, 1):
        accept = entry.get("accept", [])
        word_path = AUDIO_DIR / entry["clips"]["word"]["file"]
        slow_path = AUDIO_DIR / entry["clips"]["slow"]["file"]
        sentence_path = AUDIO_DIR / entry["clips"]["sentence"]["file"]
        make_slow(word_path, slow_path)
        problems = []
        for kind, path in (("word", word_path), ("slow", slow_path), ("sentence", sentence_path)):
            heard = transcribe(asr, path)
            if kind == "sentence":
                ok = heard_ok(entry["word"], heard, accept) or norm(entry["word"])[:5] in norm(heard)
            else:
                ok = heard_ok(entry["word"], heard, accept)
            if not ok:
                problems.append({"kind": kind, "heard": heard})
        entry["clips"]["word"]["durationMs"] = duration_ms(word_path)
        entry["clips"]["slow"]["durationMs"] = duration_ms(slow_path)
        entry["clips"]["sentence"]["durationMs"] = duration_ms(sentence_path)
        entry["heldOut"] = bool(problems)
        if problems:
            misses.append({"id": entry["id"], "word": entry["word"], "category": entry["category"], "difficulty": entry["difficulty"], "problems": problems})
            print(f"{index}/{len(words)} HOLD {entry['word']} {problems}", flush=True)
        else:
            playable[(entry["category"], entry["difficulty"])] += 1
            print(f"{index}/{len(words)} OK {entry['word']}", flush=True)

    MANIFEST_PATH.write_text(json.dumps(manifest))
    short = [
        {"category": category, "difficulty": difficulty, "playable": count}
        for (category, difficulty), count in sorted(playable.items())
        if count < 12
    ]
    # Buckets with zero playable words never appear in the counter.
    seen = {(entry["category"], entry["difficulty"]) for entry in words}
    for category, difficulty in sorted(seen):
        if playable[(category, difficulty)] == 0:
            short.append({"category": category, "difficulty": difficulty, "playable": 0})
    report = {"checked": len(words), "heldOut": len(misses), "shortBuckets": short, "misses": misses}
    REPORT_PATH.write_text(json.dumps(report, indent=2))
    print(f"done heldOut={len(misses)} shortBuckets={len(short)}", flush=True)
    return 0

if __name__ == "__main__":
    sys.exit(main())

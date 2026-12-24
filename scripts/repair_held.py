#!/usr/bin/env python3
"""Regenerate held-out clips until the listening check accepts them."""

from __future__ import annotations

import json
import sys
from pathlib import Path

from faster_whisper import WhisperModel
from kokoro import KPipeline

sys.path.insert(0, str(Path(__file__).resolve().parent))
from check_audio import duration_ms, make_slow
from generate_audio import AUDIO_DIR, MANIFEST_PATH, REPORT_PATH, heard_ok, norm, speak, transcribe, write_mp3

def clip_ok(asr: WhisperModel, entry: dict, kind: str) -> tuple[bool, str]:
    path = AUDIO_DIR / entry["clips"][kind]["file"]
    heard = transcribe(asr, path)
    accept = entry.get("accept", [])
    if kind == "sentence":
        ok = heard_ok(entry["word"], heard, accept) or norm(entry["word"])[:5] in norm(heard)
    else:
        ok = heard_ok(entry["word"], heard, accept)
    return ok, heard

def main() -> int:
    manifest = json.loads(MANIFEST_PATH.read_text())
    held = [entry for entry in manifest["words"].values() if entry.get("heldOut")]
    pipe = KPipeline(lang_code="b")
    asr = WhisperModel("small.en", device="cpu", compute_type="int8")
    still = []
    for index, entry in enumerate(held, 1):
        word_path = AUDIO_DIR / entry["clips"]["word"]["file"]
        slow_path = AUDIO_DIR / entry["clips"]["slow"]["file"]
        sentence_path = AUDIO_DIR / entry["clips"]["sentence"]["file"]

        word_ok, heard = clip_ok(asr, entry, "word")
        takes = 0
        while not word_ok and takes < 8:
            takes += 1
            write_mp3(speak(pipe, entry["word"] + ".", 0.95), word_path)
            word_ok, heard = clip_ok(asr, entry, "word")
        make_slow(word_path, slow_path)
        slow_ok, slow_heard = clip_ok(asr, entry, "slow")
        slow_takes = 0
        while word_ok and not slow_ok and slow_takes < 4:
            slow_takes += 1
            write_mp3(speak(pipe, entry["word"] + ".", 0.9), word_path)
            word_ok, heard = clip_ok(asr, entry, "word")
            if not word_ok:
                continue
            make_slow(word_path, slow_path)
            slow_ok, slow_heard = clip_ok(asr, entry, "slow")

        sentence_ok, sentence_heard = clip_ok(asr, entry, "sentence")
        sentence_takes = 0
        while not sentence_ok and sentence_takes < 4:
            sentence_takes += 1
            write_mp3(speak(pipe, entry["sentence"], 1.0), sentence_path)
            sentence_ok, sentence_heard = clip_ok(asr, entry, "sentence")

        entry["clips"]["word"]["durationMs"] = duration_ms(word_path)
        entry["clips"]["slow"]["durationMs"] = duration_ms(slow_path)
        entry["clips"]["sentence"]["durationMs"] = duration_ms(sentence_path)
        entry["heldOut"] = not (word_ok and slow_ok and sentence_ok)
        if entry["heldOut"]:
            still.append({
                "word": entry["word"],
                "heard": heard,
                "slow": slow_heard,
                "sentence": sentence_heard,
            })
            print(f"{index}/{len(held)} STILL {entry['word']} word={heard!r} slow={slow_heard!r} sentence={sentence_heard!r}", flush=True)
        else:
            print(f"{index}/{len(held)} FIXED {entry['word']}", flush=True)

    MANIFEST_PATH.write_text(json.dumps(manifest))
    REPORT_PATH.write_text(json.dumps({"repaired": len(held), "stillHeld": still}, indent=2))
    print(f"done still={len(still)}", flush=True)
    return 0

if __name__ == "__main__":
    sys.exit(main())

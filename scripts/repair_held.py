#!/usr/bin/env python3
"""Regenerate failing clips until the listening check accepts them."""

from __future__ import annotations

import json
import sys
from pathlib import Path

from faster_whisper import WhisperModel
from kokoro import KPipeline

sys.path.insert(0, str(Path(__file__).resolve().parent))
from check_audio import asr_ok, duration_ms, make_slow, quality_problems
from generate_audio import AUDIO_DIR, MANIFEST_PATH, REPORT_PATH, load_asr, speak, transcribe, write_mp3

WORD_SPEEDS = (0.92, 0.85, 1.0, 0.78, 1.08, 0.96, 0.88)
SENTENCE_SPEEDS = (1.0, 0.92, 1.08, 0.86)


def word_prompts(word: str) -> list[str]:
    titled = word[:1].upper() + word[1:]
    prompts = [f"{word}.", f"{titled}."]
    article = "An" if word[:1].lower() in "aeiou" else "A"
    prompts.append(f"{article} {word}.")
    prompts.append(f"The {word}.")
    # Keep order, drop duplicates such as "Rome." twice.
    seen = set()
    unique = []
    for prompt in prompts:
        if prompt not in seen:
            seen.add(prompt)
            unique.append(prompt)
    return unique


def clip_status(asr: WhisperModel, entry: dict, kind: str) -> tuple[bool, str]:
    path = AUDIO_DIR / entry["clips"][kind]["file"]
    heard = transcribe(asr, path)
    ok = asr_ok(entry, kind, heard) and not quality_problems(path, kind)
    return ok, heard


def write_take(pipe: KPipeline, text: str, speed: float, dest: Path) -> None:
    write_mp3(speak(pipe, text, speed), dest)


def repair_word_clip(pipe: KPipeline, asr: WhisperModel, entry: dict) -> tuple[bool, str]:
    word_path = AUDIO_DIR / entry["clips"]["word"]["file"]
    ok, heard = clip_status(asr, entry, "word")
    if ok:
        return True, heard
    for prompt in word_prompts(entry["word"]):
        for speed in WORD_SPEEDS:
            write_take(pipe, prompt, speed, word_path)
            ok, heard = clip_status(asr, entry, "word")
            if ok:
                return True, heard
    return False, heard


def repair_slow_clip(pipe: KPipeline, asr: WhisperModel, entry: dict) -> tuple[bool, bool, str, str]:
    word_path = AUDIO_DIR / entry["clips"]["word"]["file"]
    slow_path = AUDIO_DIR / entry["clips"]["slow"]["file"]
    word_ok, heard = clip_status(asr, entry, "word")
    make_slow(word_path, slow_path)
    slow_ok, slow_heard = clip_status(asr, entry, "slow")
    if word_ok and slow_ok:
        return True, True, heard, slow_heard
    for prompt in word_prompts(entry["word"]):
        for speed in WORD_SPEEDS:
            write_take(pipe, prompt, speed, word_path)
            word_ok, heard = clip_status(asr, entry, "word")
            if not word_ok:
                continue
            make_slow(word_path, slow_path)
            slow_ok, slow_heard = clip_status(asr, entry, "slow")
            if slow_ok:
                return True, True, heard, slow_heard
    return word_ok, False, heard, slow_heard


def repair_sentence_clip(pipe: KPipeline, asr: WhisperModel, entry: dict) -> tuple[bool, str]:
    sentence_path = AUDIO_DIR / entry["clips"]["sentence"]["file"]
    ok, heard = clip_status(asr, entry, "sentence")
    if ok:
        return True, heard
    for speed in SENTENCE_SPEEDS:
        write_take(pipe, entry["sentence"], speed, sentence_path)
        ok, heard = clip_status(asr, entry, "sentence")
        if ok:
            return True, heard
    return False, heard


def main() -> int:
    manifest = json.loads(MANIFEST_PATH.read_text())
    pipe = KPipeline(lang_code="b")
    asr = load_asr()
    targets = [entry for entry in manifest["words"].values() if entry.get("heldOut")]
    still = []
    print(f"repairing {len(targets)} words", flush=True)
    for index, entry in enumerate(targets, 1):
        word_ok, slow_ok, heard, slow_heard = repair_slow_clip(pipe, asr, entry)
        if not word_ok:
            word_ok, heard = repair_word_clip(pipe, asr, entry)
        sentence_ok, sentence_heard = repair_sentence_clip(pipe, asr, entry)

        word_path = AUDIO_DIR / entry["clips"]["word"]["file"]
        slow_path = AUDIO_DIR / entry["clips"]["slow"]["file"]
        sentence_path = AUDIO_DIR / entry["clips"]["sentence"]["file"]
        entry["clips"]["word"]["durationMs"] = duration_ms(word_path)
        entry["clips"]["slow"]["durationMs"] = duration_ms(slow_path)
        entry["clips"]["sentence"]["durationMs"] = duration_ms(sentence_path)
        entry["slowOk"] = slow_ok
        entry["heldOut"] = not (word_ok and slow_ok and sentence_ok)
        if entry["heldOut"]:
            still.append({
                "id": entry["id"],
                "word": entry["word"],
                "heard": heard,
                "slow": slow_heard,
                "sentence": sentence_heard,
            })
            print(
                f"{index}/{len(targets)} STILL {entry['word']} word={heard!r} slow={slow_heard!r} sentence={sentence_heard!r}",
                flush=True,
            )
        else:
            print(f"{index}/{len(targets)} FIXED {entry['word']}", flush=True)
        MANIFEST_PATH.write_text(json.dumps(manifest, indent=2) + "\n")

    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2) + "\n")
    REPORT_PATH.write_text(json.dumps({"repaired": len(targets), "stillHeld": still}, indent=2) + "\n")
    print(f"done still={len(still)}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())

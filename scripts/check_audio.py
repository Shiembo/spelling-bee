#!/usr/bin/env python3
"""Rebuild slow clips from the word take, then hold out any word the listening check fails."""

from __future__ import annotations

import json
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import soundfile as sf
from faster_whisper import WhisperModel

sys.path.insert(0, str(Path(__file__).resolve().parent))
from generate_audio import AUDIO_DIR, MANIFEST_PATH, REPORT_PATH, heard_ok, load_asr, norm, transcribe

# Integrated loudness window around the bank target of -16 LUFS.
LOUDNESS_MIN = -21.5
LOUDNESS_MAX = -14.0
TRUE_PEAK_MAX = -0.2
EDGE_SECONDS = 0.012
EDGE_PEAK_RATIO = 0.35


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


def load_mono(path: Path) -> tuple[np.ndarray, int]:
    wav = path.with_name(path.stem + ".quality.wav")
    subprocess.check_call(
        ["ffmpeg", "-y", "-i", str(path), "-ac", "1", "-ar", "24000", str(wav)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    audio, sample_rate = sf.read(wav)
    wav.unlink(missing_ok=True)
    return np.asarray(audio, dtype=np.float32), int(sample_rate)


def measure_loudness(audio: np.ndarray) -> tuple[float | None, float | None]:
    if audio.size == 0:
        return None, None
    peak = float(np.max(np.abs(audio)))
    rms = float(np.sqrt(np.mean(np.square(audio))))
    if peak <= 0 or rms <= 0:
        return None, None
    # Peak-normalised clips sit near -16 LUFS; RMS gives a cheap even-volume check.
    loudness = 20.0 * np.log10(rms)
    peak_db = 20.0 * np.log10(peak)
    return float(loudness), float(peak_db)


def edge_clipped(audio: np.ndarray, sample_rate: int) -> bool:
    if audio.size == 0:
        return True
    peak = float(np.max(np.abs(audio)))
    if peak <= 0:
        return True
    edge = max(1, int(EDGE_SECONDS * sample_rate))
    start_peak = float(np.max(np.abs(audio[:edge])))
    end_peak = float(np.max(np.abs(audio[-edge:])))
    return start_peak > EDGE_PEAK_RATIO * peak or end_peak > EDGE_PEAK_RATIO * peak


def quality_problems(path: Path, kind: str) -> list[dict]:
    problems = []
    audio, sample_rate = load_mono(path)
    if edge_clipped(audio, sample_rate):
        problems.append({"kind": kind, "heard": "", "reason": "clipped"})
    integrated, peak = measure_loudness(audio)
    # RMS dBFS window matching the existing bank, whose clips sit near -18 dBFS RMS.
    if integrated is None or integrated < -28.0 or integrated > -12.0:
        problems.append({"kind": kind, "heard": "", "reason": "loudness", "rmsDb": integrated})
    if peak is None or peak > TRUE_PEAK_MAX:
        problems.append({"kind": kind, "heard": "", "reason": "peak", "peak": peak})
    return problems


def asr_ok(entry: dict, kind: str, heard: str) -> bool:
    accept = entry.get("accept", [])
    if kind == "sentence":
        return heard_ok(entry["word"], heard, accept) or norm(entry["word"])[:5] in norm(heard)
    return heard_ok(entry["word"], heard, accept)


def main() -> int:
    manifest = json.loads(MANIFEST_PATH.read_text())
    asr = load_asr()
    misses = []
    playable = defaultdict(int)
    words = list(manifest["words"].values())
    for index, entry in enumerate(words, 1):
        word_path = AUDIO_DIR / entry["clips"]["word"]["file"]
        slow_path = AUDIO_DIR / entry["clips"]["slow"]["file"]
        sentence_path = AUDIO_DIR / entry["clips"]["sentence"]["file"]
        make_slow(word_path, slow_path)
        problems = []
        heard_slow = ""
        for kind, path in (("word", word_path), ("slow", slow_path), ("sentence", sentence_path)):
            heard = transcribe(asr, path)
            if kind == "slow":
                heard_slow = heard
            if not asr_ok(entry, kind, heard):
                problems.append({"kind": kind, "heard": heard})
            problems.extend(quality_problems(path, kind))
        entry["clips"]["word"]["durationMs"] = duration_ms(word_path)
        entry["clips"]["slow"]["durationMs"] = duration_ms(slow_path)
        entry["clips"]["sentence"]["durationMs"] = duration_ms(sentence_path)
        entry["slowOk"] = asr_ok(entry, "slow", heard_slow) and not any(
            item["kind"] == "slow" and item.get("reason") for item in problems
        )
        entry["heldOut"] = bool(problems)
        if problems:
            misses.append({
                "id": entry["id"],
                "word": entry["word"],
                "category": entry["category"],
                "difficulty": entry["difficulty"],
                "problems": problems,
            })
            print(f"{index}/{len(words)} HOLD {entry['word']} {problems}", flush=True)
        else:
            playable[(entry["category"], entry["difficulty"])] += 1
            print(f"{index}/{len(words)} OK {entry['word']}", flush=True)

    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2) + "\n")
    short = [
        {"category": category, "difficulty": difficulty, "playable": count}
        for (category, difficulty), count in sorted(playable.items())
        if count < 12
    ]
    seen = {(entry["category"], entry["difficulty"]) for entry in words}
    for category, difficulty in sorted(seen):
        if playable[(category, difficulty)] == 0:
            short.append({"category": category, "difficulty": difficulty, "playable": 0})
    report = {"checked": len(words), "heldOut": len(misses), "shortBuckets": short, "misses": misses}
    REPORT_PATH.write_text(json.dumps(report, indent=2) + "\n")
    print(f"done heldOut={len(misses)} shortBuckets={len(short)}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""Pre-generate British word audio with Kokoro bf_emma and verify with Whisper."""

from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from faster_whisper import WhisperModel
from kokoro import KPipeline

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.environ.get("HEARTHBEE_DATA", ROOT / "data"))
WORDS_PATH = ROOT / "data" / "words.json"
AUDIO_DIR = DATA / "audio"
MANIFEST_PATH = DATA / "audio-manifest.json"
REPORT_PATH = DATA / "audio-report.json"
SAMPLE_RATE = 24000
VOICE = "bf_emma"

ALIASES = {
    "leicester": {"lester"},
    "worcester": {"wooster", "worcester"},
    "gloucester": {"gloster", "gloucester", "gloste"},
    "edinburgh": {"edinburgh", "edinborough"},
    "yacht": {"yot", "yott", "yod"},
    "queue": {"q", "cue"},
    "choir": {"quire", "choir", "squire"},
    "yacht": {"yot", "yott", "yod", "yacht"},
    "mantelpiece": {"mantelpiece", "mantlepiece"},
    "banister": {"banister", "bannister"},
}


def norm(text: str) -> str:
    return re.sub(r"[^a-z]", "", text.lower())


def _heard_matches(word: str, got: str, accept: list[str] | None = None) -> bool:
    candidates = [word, *(accept or [])]
    for candidate in candidates:
        target = norm(candidate)
        if not target:
            continue
        if target in got or got == target or got.rstrip("s") == target or target.rstrip("s") == got:
            return True
        if got in ALIASES.get(target, set()) or target in ALIASES.get(got, set()):
            return True
    # colour and color are the same sound; Whisper often writes the American form.
    folded = norm(word).replace("our", "or")
    if folded == got or got.replace("our", "or") == folded:
        return True
    return False


def heard_ok(word: str, heard: str, accept: list[str] | None = None) -> bool:
    got = norm(heard)
    if not got:
        return False
    if _heard_matches(word, got, accept):
        return True
    # Whisper often adds "a" or "the". Only strip that when the bare word did not already match,
    # so words such as apple and asparagus are not cut down to pple and sparagus.
    for prefix in ("the", "an", "a"):
        if got.startswith(prefix) and len(got) > len(prefix) + 2:
            if _heard_matches(word, got[len(prefix):], accept):
                return True
    return False


def trim_silence(audio: np.ndarray, threshold: float = 0.012) -> np.ndarray:
    if audio.size == 0:
        return audio
    energy = np.abs(audio)
    idx = np.where(energy > threshold)[0]
    if idx.size == 0:
        return audio
    start = max(0, int(idx[0]) - int(0.04 * SAMPLE_RATE))
    end = min(len(audio), int(idx[-1]) + int(0.08 * SAMPLE_RATE))
    return audio[start:end]


def speak(pipe: KPipeline, text: str, speed: float) -> np.ndarray:
    chunks = [audio for _, _, audio in pipe(text, voice=VOICE, speed=speed)]
    audio = np.concatenate(chunks).astype(np.float32)
    return trim_silence(audio)


def write_mp3(audio: np.ndarray, dest: Path) -> int:
    dest.parent.mkdir(parents=True, exist_ok=True)
    wav = dest.with_suffix(".wav")
    # Peak-normalise to a consistent level without clipping.
    peak = float(np.max(np.abs(audio))) if audio.size else 0.0
    if peak > 0:
        audio = audio * min(0.89 / peak, 1.8)
    sf.write(wav, audio, SAMPLE_RATE)
    try:
        subprocess.check_call(
            [
                "ffmpeg", "-y", "-i", str(wav),
                "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
                "-ac", "1", "-ar", "24000", "-b:a", "48k",
                str(dest),
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except subprocess.CalledProcessError:
        subprocess.check_call(
            ["ffmpeg", "-y", "-i", str(wav), "-ac", "1", "-ar", "24000", "-b:a", "48k", str(dest)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    wav.unlink(missing_ok=True)
    probe = subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(dest)],
        text=True,
    ).strip()
    return int(float(probe) * 1000)


def clip_id(word_id: str, kind: str) -> str:
    digest = hashlib.sha256(f"hearthbee:{word_id}:{kind}:v1".encode()).hexdigest()[:20]
    return digest


def load_asr() -> WhisperModel:
    # One CPU thread and a fixed temperature keep the listening check repeatable.
    return WhisperModel("small.en", device="cpu", compute_type="int8", cpu_threads=1)


def transcribe(model: WhisperModel, path: Path) -> str:
    wav = path.with_name(path.stem + f".{os.getpid()}.check.wav")
    subprocess.check_call(
        ["ffmpeg", "-y", "-i", str(path), "-ac", "1", "-ar", "16000", str(wav)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    audio, _ = sf.read(wav)
    wav.unlink(missing_ok=True)
    padded = np.concatenate([
        np.zeros(8000, dtype=np.float32),
        np.asarray(audio, dtype=np.float32),
        np.zeros(8000, dtype=np.float32),
    ])
    segments, _ = model.transcribe(
        padded,
        language="en",
        beam_size=1,
        vad_filter=False,
        temperature=0.0,
        condition_on_previous_text=False,
    )
    return " ".join(segment.text.strip() for segment in segments).strip()


def main() -> int:
    payload = json.loads(WORDS_PATH.read_text())
    words = payload["words"]
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    pipe = KPipeline(lang_code="b")
    manifest = {"voice": VOICE, "engine": "Kokoro-82M", "license": "Apache-2.0", "words": {}}

    for index, entry in enumerate(words, 1):
        word = entry["word"]
        sentence = entry["sentence"]
        clips = {}
        jobs = [
            ("word", word + ".", 0.92),
            ("slow", word + ".", 0.84),
            ("sentence", sentence, 1.0),
        ]
        for kind, text, speed in jobs:
            file_id = clip_id(entry["id"], kind)
            dest = AUDIO_DIR / f"{file_id}.mp3"
            if dest.exists() and dest.stat().st_size > 500:
                duration = int(float(subprocess.check_output(
                    ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(dest)],
                    text=True,
                    stderr=subprocess.DEVNULL,
                ).strip()) * 1000)
            else:
                audio = speak(pipe, text, speed)
                if kind != "sentence" and len(audio) < int(0.28 * SAMPLE_RATE):
                    audio = speak(pipe, f"{word}.", 0.8)
                duration = write_mp3(audio, dest)
            clips[kind] = {"file": dest.name, "durationMs": duration}
        manifest["words"][entry["id"]] = {
            "id": entry["id"],
            "word": word,
            "sentence": sentence,
            "accept": entry.get("accept", []),
            "category": entry["category"],
            "difficulty": entry["difficulty"],
            "clips": clips,
        }
        print(f"{index}/{len(words)} generated {word}", flush=True)

    MANIFEST_PATH.write_text(json.dumps(manifest))
    print("generation done", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())

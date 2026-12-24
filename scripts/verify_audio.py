#!/usr/bin/env python3
"""Transcribe every generated clip and write the mismatches for review."""

from __future__ import annotations

import json
import sys
from pathlib import Path

from faster_whisper import WhisperModel

sys.path.insert(0, str(Path(__file__).resolve().parent))
from generate_audio import AUDIO_DIR, MANIFEST_PATH, REPORT_PATH, heard_ok, norm, transcribe

def main() -> int:
    manifest = json.loads(MANIFEST_PATH.read_text())
    asr = WhisperModel("small.en", device="cpu", compute_type="int8")
    misses = []
    words = list(manifest["words"].values())
    for index, entry in enumerate(words, 1):
        problems = []
        for kind in ("word", "slow", "sentence"):
            path = AUDIO_DIR / entry["clips"][kind]["file"]
            heard = transcribe(asr, path)
            accept = entry.get("accept", [])
            if kind == "sentence":
                ok = heard_ok(entry["word"], heard, accept) or norm(entry["word"])[:5] in norm(heard)
            else:
                ok = heard_ok(entry["word"], heard, accept)
            if not ok:
                problems.append({"kind": kind, "heard": heard})
        if problems:
            misses.append({"id": entry["id"], "word": entry["word"], "problems": problems})
            print(f"{index}/{len(words)} CHECK {entry['word']} {problems}", flush=True)
        elif index % 25 == 0:
            print(f"{index}/{len(words)} ok", flush=True)
    REPORT_PATH.write_text(json.dumps({"checked": len(words), "misses": misses}, indent=2))
    print(f"done misses={len(misses)}", flush=True)
    return 0

if __name__ == "__main__":
    sys.exit(main())

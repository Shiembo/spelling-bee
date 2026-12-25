# Voice

Whizzlebee reads every word and sentence with pre-generated clips.

- Engine: Kokoro-82M (`hexgrad/Kokoro-82M`)
- Voice: `bf_emma`, British English (`lang_code="b"`)
- Licence: Apache License 2.0
- Source: https://huggingface.co/hexgrad/Kokoro-82M

The Kokoro weights are Apache-2.0. The generated clips are part of this project and are served as compressed MP3 files. The browser speech engine is not used for the game audio.

Clip files are named with opaque ids. The word itself is not in the file name, the URL, or the round message.

## Listening check

A word is playable only when its word clip, slowed clip, and sentence clip pass the speech-recognition check in `scripts/check_audio.py`. The check uses Whisper `small.en`. The spoken word must be recognisable from the isolated clip, and the sentence must make the same word clear. Homophones such as pear and pair keep a sentence that shows the intended meaning.

The same check also holds out a clip if the start or end is cut off, or if the loudness sits outside the bank's even range. The standard is not lowered to keep a word in play. A word that still fails stays held out, or is replaced with another unused word of the same category and difficulty.

`scripts/repair_held.py` regenerates held-out clips. `scripts/generate_audio.py` writes new clips. `data/words.json` and `data/audio-manifest.json` stay in step, and unused clip files are removed.

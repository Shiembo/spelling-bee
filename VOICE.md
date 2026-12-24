# Voice

Whizzlebee reads every word and sentence with pre-generated clips.

- Engine: ElevenLabs `eleven_multilingual_v2`
- Voice: Alice (`Xb7hH8MSUJpSbSDYk0k2`), a clear British educator voice
- Licence: made on a paid ElevenLabs plan, which includes commercial use

The word is read on its own, then slowly at three quarters speed, then in its sentence. Clips are levelled to about -15 LUFS so words are easy to hear on a phone speaker. Game sounds stay quiet while the voice is speaking. The clips are served as compressed MP3 files. The browser speech engine is not used for the game audio.

Clip files are named with opaque ids. The word itself is not in the file name, the URL, or the round message.

## Listening check

A word is playable only when its word clip, slowed clip, and sentence clip pass the speech-recognition check based on Whisper `small.en`. The spoken word must be recognisable from the isolated clip, and the sentence must make the same word clear. Homophones such as pear and pair keep a sentence that shows the intended meaning.

The same check also holds out a clip if the start or end is cut off, or if the loudness sits outside the bank's even range. The standard is not lowered to keep a word in play. A word that still fails stays held out, or is replaced with another unused word of the same category and difficulty.

The older Kokoro scripts (`scripts/generate_audio.py`, `scripts/repair_held.py`) are kept for reference. Do not run them over the current clips, because they would bring back the old voice. `data/words.json` and `data/audio-manifest.json` stay in step, and unused clip files are removed.

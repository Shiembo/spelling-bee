# Whizzlebee

A real-time spelling game for everyone in the room. One person opens a room, everyone else joins with a short code or a link, and each round is a word read aloud.

Guests play with a nickname only. There are no accounts.

## Run locally

```bash
npm install
npm run build
PORT=3000 npm start
```

Open `http://localhost:3000`. `GET /healthz` returns `ok`.

The production image is a single container:

```bash
docker build -t hearthbee .
docker run --rm -p 3000:3000 -e PORT=3000 hearthbee
```

Coolify can build this repository from the Dockerfile at the root. The process listens on `PORT`, default `3000`, and serves the web client and the WebSocket server together.

## Voice

Word and sentence clips were generated ahead of time with Kokoro-82M, voice `bf_emma`, British English. Kokoro weights are Apache License 2.0. If a clip cannot be played, the page asks the player to tap and hear it again. The browser speech engine is not used, because the word is not sent to the page before the reveal.

## Words

British spelling is the standard. Recognised American spellings, such as color for colour, are accepted for full points. The lobby says this plainly. The second spelling is shown only after the answer, on the reveal and in the final recap. Twelve categories and three difficulties. A word is played only when its spoken word and sentence passed the listening check. If fewer words are ready than the rounds chosen, the game uses the words that are ready and does not repeat a word. If a slowed clip did not pass, the slower button replays the normal word.

A room holds up to 32 players. The last word is worth double points, and the room is told before that word is read. The host can leave every phone reading the word, or choose one device. If that device drops, the host reads instead. Mute effects turns off the game sounds and leaves the spoken word on. The choice is remembered on that device.

A TV can open `/tv` or `/tv/CODE` and watch the room. It does not take a player seat. The host can pick the TV as the one device that reads the word. Tap Turn sound on once so the browser will play audio.

## Tests

```bash
npm test
npm run build
npx playwright test
```

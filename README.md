# Voice Studio

A self-hosted text-to-speech and transcription studio for small teams. Write a script, add expression tags, give each speaker a voice, and listen back with every word highlighted as it is spoken. The Go backend and React frontend ship as one binary.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/images/dialogue-dark.png">
  <img src=".github/images/dialogue-light.png" alt="A two-speaker dialogue in the studio. The word being spoken is highlighted, and the waveform below shows each speaker in their own color.">
</picture>

The interface is in Indonesian, where the app is called Studio Suara. Screenshots use sample data.

## Features

- **Narration and dialogue.** Up to 20,000 characters per narration, or up to 20 speakers taking turns.
- **Expression control.** Bracketed cues such as `[ceria]` set the mood, and tags such as `<whisper>` or `<slow>` shape a phrase. Unclosed tags are caught before a request is spent.
- **Edit one part at a time.** Long scripts are split into parts. Changing a sentence only regenerates the part it belongs to.
- **Compare versions.** Every generated version of a part is kept, so you can listen to them and pick one.
- **Word highlighting.** The script follows the audio, and the waveform is colored by voice.
- **WAV download.** Parts are joined into one file once they all match the current script.
- **Transcription.** Record or upload up to 30 minutes. The browser splits it at quiet moments, a failed part can be retried on its own, and the text can be edited, copied, or downloaded.
- **Quota you can see.** Each action shows how many requests it costs. Admins set a daily limit per person, and work that runs out of quota waits instead of failing.
- **Voice cloning.** Record or upload 10 to 60 seconds, confirm that the speaker agreed, and use the voice in any script.
- **Private by default.** Admins create the accounts. Scripts, audio, and cloned voices are visible only to their owner, not to admins.

| Narration, with one part to retry | On a phone |
|---|---|
| <img src=".github/images/narration.png" alt="A narration script with highlighted tags, the voice menu open, and one failed part offering a retry." width="620"> | <img src=".github/images/phone.png" alt="The studio on a phone in dark mode, playing the first part." width="200"> |

## Getting started

You need [Go](https://go.dev/dl/) 1.27 or newer, [Node.js](https://nodejs.org/) 22.12+, 24, or 26+, and an [OpenRouter API key](https://openrouter.ai/settings/keys).

```bash
git clone https://github.com/shoelfikar/voice-studio.git
cd voice-studio
make build
./studio admin create alice
```

The last command prints a temporary password once. Start the server, then sign in at http://127.0.0.1:8080:

```bash
OPENROUTER_API_KEY=your-key ./studio
```

The server starts without a key too, but it cannot generate audio or transcribe.

### Quota

Speech comes from `fish-audio/s3-pro:free` and transcription from `fish-audio/transcribe-2-pro:free`, both on OpenRouter. The client refuses any model that is not free. Free models have [daily and per-minute limits](https://openrouter.ai/docs/api/reference/limits) that your whole team shares. Each part of a script costs one request, and so does each five minutes of a recording.

OpenRouter refuses transcription, even with the free model, when your API key has a spending limit with less than $0.50 left.

Your scripts and recordings are sent to OpenRouter and its provider. The server deletes its copy of a recording once the transcript is ready. Free models may train on what you send, so check your [OpenRouter privacy settings](https://openrouter.ai/settings/privacy) before using it for anything sensitive.

### Voices

Scripts use the model's default voice until an admin adds others from the public Fish Audio library on the Admin page. Library voices are uploaded by the public, and some imitate real people, so add only voices you are allowed to use.

Each person can also clone a voice from a short recording on the Suara page. The server keeps the recording until its owner deletes it, and sends it to OpenRouter and Fish Audio with every request that uses the voice. The app stores the consent statement but cannot verify it, so clone only people who agreed.

## Running it for a team

| Flag | Default | Purpose |
|---|---|---|
| `-addr` | `127.0.0.1:8080` | Address to listen on |
| `-data` | `data` | Folder for the database and audio files |
| `-tls-cert`, `-tls-key` | | Serve HTTPS directly |
| `-behind-proxy` | `false` | Trust an HTTPS proxy that sets `X-Forwarded-For` |

The server refuses to listen beyond localhost unless you set up TLS or pass `-behind-proxy`. Use `-behind-proxy` only when the server can be reached through the proxy alone.

To back up, stop the server and copy the data folder. Do this before upgrading as well: a newer version may update the database, and older versions cannot open it afterwards.

### Docker

The image is built from source, so you only need Docker with Compose. The container serves HTTPS and expects `cert.pem` and `key.pem` in `tls/`. For a home network, a self-signed certificate works after you accept the browser warning. Replace the address with your server's:

```bash
mkdir -p data tls
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 825 \
  -subj /CN=voice-studio -addext "subjectAltName=IP:192.168.1.10" \
  -keyout tls/key.pem -out tls/cert.pem
echo "OPENROUTER_API_KEY=your-key" > .env
chmod 600 .env
docker compose up -d --build
docker compose exec studio /studio -data /data admin create alice
```

Open `https://<your server>:8443`. Set `STUDIO_PORT` in `.env` to use another port, or `STUDIO_USER` if your user is not `1000:1000`. Everything the app stores is in `data/`.

## Development

```bash
npm --prefix web run dev                      # frontend with hot reload, needs ./studio running
npx --prefix web playwright install chromium  # once, for browser tests
make test                                     # Go, Vitest, and Playwright
```

Browser tests cover phone and laptop sizes in light and dark themes, including accessibility checks with axe. To use an installed Chromium-based browser, set `E2E_BROWSER` to its executable.

| Path | Contents |
|---|---|
| `internal/web` | HTTP routes, sessions, and error messages |
| `internal/store` | SQLite and audio files |
| `internal/script` | Splitting scripts and checking tags |
| `internal/queue` | Rate-limited queue for speech and transcription |
| `internal/openrouter`, `internal/fish` | API clients |
| `internal/audio` | WAV joining, upload checks, and waveform peaks |
| `web` | React, Vite, and Tailwind CSS frontend |

SQLite runs through a pure Go driver, so the binary builds without cgo.

## Status

Narration, dialogue, playback, history, team voices, and account management work today. Transcription works too, but its accuracy has only been checked with synthetic Indonesian speech and one short human recording. Voice cloning works, but how closely it matches has only been judged by one person listening to their own cloned voice. The interface has been tested in Chromium on macOS and tried on one phone. The server has been run on macOS, Linux arm64, and Linux amd64. CI builds it on Linux amd64 and runs the binary in an empty root folder. The Docker image has only been run on Linux arm64.

## License

[MIT](LICENSE)

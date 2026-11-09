#!/usr/bin/env bash
# Runs the binary in an empty root folder: no Node, no ffmpeg, no system libraries, no API key.
set -euo pipefail

test "$(uname -m)" = x86_64
root=$(mktemp -d)
cp "$1" "$root/studio"
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 1 -subj /CN=localhost \
  -keyout "$root/key.pem" -out "$root/cert.pem" 2>/dev/null
url=https://127.0.0.1:18099
isolated() { sudo env -i "$(command -v chroot)" "$root" /studio "$@"; }
start() {
  isolated -data /data -addr 127.0.0.1:18099 -tls-cert /cert.pem -tls-key /key.pem &
  for _ in $(seq 50); do curl -sko /dev/null "$url/" && return; sleep 0.1; done
  echo "server did not start" >&2
  exit 1
}
stop() { sudo pkill -TERM -x studio; wait %% || true; }
# request STATUS curl-arguments...: prints the body, fails on any other status.
request() {
  local want=$1 got
  shift
  got=$(curl -sk -b "$root/../jar" -c "$root/../jar" -o "$root/../body" -w '%{http_code}' "$@")
  if [ "$got" != "$want" ]; then echo "$* returned $got, want $want" >&2; exit 1; fi
  cat "$root/../body"
}
id() { grep -o '"id":"[^"]*"' | head -1 | cut -d'"' -f4; }

password=$(isolated -data /data admin create smoke | sed -n 's/^Password awal: //p')
start
request 204 -d "{\"username\":\"smoke\",\"password\":\"$password\"}" "$url/api/login"
request 204 -d '{"new":"smoke-test-only"}' "$url/api/me/password"
script=$(request 200 -d '{"body":"Satu dua tiga.","speed":1}' "$url/api/scripts" | id)

# Five minutes of 16 kHz mono silence with a standard WAV header.
python3 - "$root/../part.wav" <<'PY'
import sys, wave
with wave.open(sys.argv[1], "wb") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000)
    w.writeframes(bytes(2 * 16000 * 300))
PY
parts=()
for _ in 1 2 3 4 5 6; do parts+=(-F "part=@$root/../part.wav"); done
transcript=$(request 201 --form-string title=Smoke --form-string language=id --form-string requests=6 "${parts[@]}" "$url/api/transcripts" | id)

stop
start
request 200 "$url/api/scripts/$script" >/dev/null
request 200 "$url/api/transcripts/$transcript" >/dev/null
request 204 -X DELETE "$url/api/transcripts/$transcript"
test -z "$(sudo ls "$root/data/uploads")"
stop
echo "ok"

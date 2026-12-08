#!/usr/bin/env bash
# Installs the bundled speech toolchain into backend/whisper + backend/tts:
#   - whisper.cpp (built from source) + ggml-base.en model   -> dictation (STT)
#   - Piper binary + en_US-lessac-medium voice               -> read-aloud (TTS)
# Idempotent: safe to re-run; existing downloads/builds are reused.
# The backend auto-detects these paths — no .env changes needed afterwards.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WHISPER_DIR="$ROOT/backend/whisper"
TTS_DIR="$ROOT/backend/tts"
ARCH="$(uname -m)"

mkdir -p "$WHISPER_DIR/models" "$WHISPER_DIR/build" "$TTS_DIR/voices"

# ---------------------------------------------------------------- whisper.cpp
if [ ! -x "$WHISPER_DIR/build/bin/whisper-cli" ]; then
  echo "==> Building whisper.cpp (this takes a few minutes)…"
  if [ ! -d "$WHISPER_DIR/src" ]; then
    git clone --depth 1 https://github.com/ggml-org/whisper.cpp "$WHISPER_DIR/src"
  fi
  if ! command -v cmake >/dev/null 2>&1; then
    echo "==> cmake not found — installing it into a local venv"
    python3 -m venv "$WHISPER_DIR/.venv"
    "$WHISPER_DIR/.venv/bin/pip" install -q cmake
    export PATH="$WHISPER_DIR/.venv/bin:$PATH"
  fi
  cmake -S "$WHISPER_DIR/src" -B "$WHISPER_DIR/build" -DCMAKE_BUILD_TYPE=Release -DWHISPER_BUILD_TESTS=OFF
  cmake --build "$WHISPER_DIR/build" -j"$(nproc 2>/dev/null || echo 2)"
else
  echo "==> whisper.cpp already built"
fi

if [ ! -s "$WHISPER_DIR/models/ggml-base.en.bin" ]; then
  echo "==> Downloading Whisper base.en model (~140 MB)…"
  curl -L -o "$WHISPER_DIR/models/ggml-base.en.bin" \
    https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin
else
  echo "==> Whisper model already present"
fi

# --------------------------------------------------------------------- Piper
case "$ARCH" in
  x86_64|amd64) PIPER_ASSET=piper_linux_x86_64.tar.gz ;;
  aarch64|arm64) PIPER_ASSET=piper_linux_aarch64.tar.gz ;;
  *) echo "Unsupported architecture for bundled Piper: $ARCH" >&2; exit 1 ;;
esac

if [ ! -x "$TTS_DIR/piper/piper" ]; then
  echo "==> Downloading Piper ($PIPER_ASSET)…"
  TMP="$(mktemp -d)"
  curl -L -o "$TMP/piper.tar.gz" \
    "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/$PIPER_ASSET"
  tar -xzf "$TMP/piper.tar.gz" -C "$TMP"
  rm -rf "$TTS_DIR/piper"
  cp -r "$TMP/piper" "$TTS_DIR/piper"
  chmod +x "$TTS_DIR/piper/piper"
  rm -rf "$TMP"
else
  echo "==> Piper already installed"
fi

VOICE_BASE="https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium"
if [ ! -s "$TTS_DIR/voices/en_US-lessac-medium.onnx" ]; then
  echo "==> Downloading Piper voice en_US-lessac-medium (~60 MB)…"
  curl -L -o "$TTS_DIR/voices/en_US-lessac-medium.onnx" "$VOICE_BASE/en_US-lessac-medium.onnx"
  curl -L -o "$TTS_DIR/voices/en_US-lessac-medium.onnx.json" "$VOICE_BASE/en_US-lessac-medium.onnx.json"
else
  echo "==> Piper voice already present"
fi

echo ""
echo "Speech toolchain ready:"
echo "  STT: $WHISPER_DIR/build/bin/whisper-cli + $WHISPER_DIR/models/ggml-base.en.bin"
echo "  TTS: $TTS_DIR/piper/piper + $TTS_DIR/voices/en_US-lessac-medium.onnx"
echo "Restart the backend — dictation and Listen will pick these up automatically."

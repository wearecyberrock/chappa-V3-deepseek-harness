# `@chappa/core` — Chappa V2 HUD, 3D Hacker Mask & Assimilis Voice Core for DeepSeek Harness

Native zero-dependency DeepSeek Harness plugin that brings the **Chappa V2 Crimson OLED HUD**, a **sharply defined functional 3D binary (`1`/`0`) Hacker Mask**, and the **Assimilis Voice Core** (Fish Audio TTS with **Ultron**, **JARVIS**, and **Roamie** presets, **Voice Studio** cloning/management, and a **Talk-to-Text back-and-forth voice loop**) directly into DeepSeek Harness.

## Features

- **Chappa V2 HUD Theme**: Overrides DeepSeek Harness's `--dsw-alias-*` and `--shiki-*` tokens via `webserver/index-inject`. Includes **Chappa Crimson** (default), **Cyber Cyan**, **Matrix Green**, **Quiet Graphite**, and **DeepSeek Default** switcher.
- **Sharply Defined 3D Binary Hacker Mask**: Sculpted `1`/`0` particle shell + crisp glowing contours for arched brows, hollow almond eyes with tracking irises & slit pupils, nose bridge/nostrils, cheekbones, smile lines, handlebar moustache, articulated mouth with audio-reactive equalizer teeth, and goatee.
  - `IDLE`: subtle 3D drift, cursor parallax, natural blinking
  - `LISTENING`: live mic waveform ring & widened eyes
  - `THINKING`: neural scan sweep while DeepSeek streams responses
  - `SPEAKING`: Web Audio `AnalyserNode` drives eye luminescence + articulated mouth opening & equalizer bars
- **Fish Audio TTS + Voice Studio**:
  - Built-in presets: **Ultron** (`a0739d5765be4143a15dc37f91f19163`), **JARVIS** (`06cfdb3653a4496983d6ad77f98cc184`), **Roamie** (`2680da81de8348a68e1f4dbaa79272f1`).
  - Automatic fallback: Fish Audio (`s2.1-pro-free` -> `s2.1-pro` -> `s1`) -> optional local `edge-tts` CLI -> browser Web Speech API.
  - Voice Studio drawer (`Alt+V`): select/preview voices, add any `fish.audio/m/<id>` model, record/upload a 15-second clip to clone a voice on Fish Audio, configure local-only API keys (`~/.chappa/voice-config.json`, `0600`), switch themes/mask intensity, and quick-launch Vigil SOC & God's Eye View.
- **Talk / Record Voice-to-Text Back-and-Forth Loop**:
  - Click mic (`Alt+M`) to talk (auto-stops on silence), hold mic for push-to-talk, or enable **Hands-Free** (`Alt+L`) for continuous back-and-forth voice conversation.
  - Works out-of-the-box with browser `SpeechRecognition`, or upgrades to **Fish Audio ASR**, **Groq Whisper**, **OpenAI Whisper**, or any OpenAI-compatible local Whisper server (`CHAPPA_WHISPER_URL`).

## Install

```bash
# DeepSeek Harness bundle install (desktop or web profile)
dsh plugin --profile desktop add ./plugins/chappa-core
# or:
./plugins/chappa-core/install.sh
```

## Standalone Preview

```bash
node ./plugins/chappa-core/server.mjs
# Opens at http://127.0.0.1:17777/chappa-core/
```

## Environment Variables (Optional)

| Variable | Purpose |
| --- | --- |
| `FISH_AUDIO_API_KEY` | Enables Fish Audio TTS (Ultron, JARVIS, Roamie, custom/cloned voices), voice cloning, and Fish ASR. |
| `GROQ_API_KEY` | Enables fast Groq `whisper-large-v3-turbo` speech-to-text. |
| `OPENAI_API_KEY` | Enables OpenAI `whisper-1` speech-to-text. |
| `CHAPPA_WHISPER_URL` | Base URL for a local OpenAI-compatible Whisper server (e.g. `http://127.0.0.1:8000/v1`). |
| `CHAPPA_HOME` | Override config directory (default `~/.chappa`). |

Keys can also be saved directly in **Voice Studio -> Keys** (`~/.chappa/voice-config.json`, `0600` owner-only permissions).

## Tests

```bash
node --test ./plugins/chappa-core/test.mjs
```

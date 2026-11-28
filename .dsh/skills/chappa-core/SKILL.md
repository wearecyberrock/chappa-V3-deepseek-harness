---
name: chappa-core
description: Chappa V2 Crimson OLED HUD, sharply defined 3D binary Hacker Mask, Fish Audio TTS (Ultron, JARVIS, Roamie), Voice Studio cloning/management, and back-and-forth Talk-to-Text voice loop for DeepSeek Harness.
---

# Chappa Core (`@chappa/core`)

Use this skill when the user asks about the **Chappa V2 look**, the **3D Hacker Mask**, **Fish Audio voices** (Ultron, JARVIS, Roamie, or custom/cloned voices), **Voice Studio**, or **back-and-forth voice conversation** inside DeepSeek Harness.

## What Is Included

1. **Chappa V2 HUD Theme (`theme.css`)** — Overrides DeepSeek Harness `--dsw-alias-*` and `--shiki-*` tokens across all screens. Four built-in presets plus DeepSeek default:
   - **Chappa Crimson** (`#ff2340`, default)
   - **Cyber Cyan** (`#19d3ff`)
   - **Matrix Green** (`#22ff7a`)
   - **Quiet Graphite** (`#4c8dff`, zero glow)
2. **Functional 3D Binary Hacker Mask (`chappa-core.js`)** — Shaded `1`/`0` particle shell with high-definition brows, glowing tracking eyes + slit pupils, nose ridge/nostrils, cheekbones, handlebar moustache, articulated mouth + audio-reactive equalizer teeth, and goatee.
   - `IDLE`: gentle drift, pointer parallax, natural blinking
   - `LISTENING`: wide eyes + live mic waveform ring
   - `THINKING`: vertical neural scan while DeepSeek streams
   - `SPEAKING`: live Web Audio `AnalyserNode` drives eye glow + mouth opening + equalizer teeth
   - Click the floating dock mask to open **Focus Mode** (full-screen mask + voice controls).
3. **Assimilis Voice Core (`voice_core.mjs`)**:
   - **Fish Audio TTS** (`/chappa-core/api/tts`) with built-in presets:
     - **Ultron** (`a0739d5765be4143a15dc37f91f19163`)
     - **JARVIS** (`06cfdb3653a4496983d6ad77f98cc184`)
     - **Roamie** (`2680da81de8348a68e1f4dbaa79272f1`)
   - Graceful fallback chain: Fish Audio (`s2.1-pro-free` -> `s2.1-pro` -> `s1`) -> optional local `edge-tts` CLI -> instant browser Web Speech API.
   - **Talk / Record Voice-to-Text** (`/chappa-core/api/stt`): click mic to talk (auto-stops on silence), hold mic for push-to-talk, or toggle **Hands-Free** (`Alt+L`) for a continuous back-and-forth voice loop. Supports instant browser `SpeechRecognition`, Fish Audio ASR, Groq Whisper, OpenAI Whisper, or any OpenAI-compatible local Whisper URL.
4. **Voice Studio Drawer (`Alt+V`)**:
   - Switch and preview voices, paste any `fish.audio/m/<id>` link or voice ID, record/upload a 15-second sample to clone a voice on Fish Audio, configure local-only API keys (`~/.chappa/voice-config.json`, `0600`), switch themes/mask intensity, and quick-launch Vigil SOC & God's Eye View.

## Keyboard Shortcuts

- `Alt+M` — Start/stop talking (voice-to-text)
- `Alt+L` — Toggle Hands-Free back-and-forth conversation loop
- `Alt+V` — Open/close Voice Studio drawer
- `Esc` — Close Focus Mode / Voice Studio / stop current speech

## Configuration & Security

- Keys are read from environment variables first (`FISH_AUDIO_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, `CHAPPA_WHISPER_URL`), then from `~/.chappa/voice-config.json` (owner-only `0600`).
- Never ask the user to paste API keys into chat; tell them to set env vars or paste keys directly into the **Voice Studio -> Keys** drawer.

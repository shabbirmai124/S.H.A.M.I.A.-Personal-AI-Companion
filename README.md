# S.H.A.M.I.A. — Smart Human-aligned Assistant & Mindful Interactive Aid

**Created & Owned Exclusively by Md Shabbir Mia** (`shabbirmia520@gmail.com`)

---

## Screenshots & Demo Media

The repository includes **5 real application screenshots** and **3 recorded demo videos/animations** in `docs/media/`. Below is an honest walkthrough of each captured screen:

> **Note:** These 5 PNGs and 3 recordings reflect the earlier 3-column layout bundled in the repo (`docs/media/`). Capturing 10 fresh screenshots of the updated adaptive navigation layout requires a Chromium/Playwright browser outside this headless container (see [Capturing Additional Screenshots](#capturing-additional-screenshots) below).

### 1. Desktop HUD & Initial Chat
![S.H.A.M.I.A. Desktop HUD](docs/media/shamia-desktop-hud.png)
Shows the main desktop workspace with the interactive circular voice core and quick-prompt triggers on the left (`Status Report`, `Practice English`, `I Feel Stressed`, `Web Search`, `Set Alarm`, `Play Music`), the central chat pane with the active model selector (`Gemma 3 · Open Weights`) in the header, and the **Tasks & Local Notes** drawer on the right.

### 2. Spoken English Fluency Coach, 4-4-6 Breathing Guide & Permission Vault
![S.H.A.M.I.A. Conversation & Permission Vault](docs/media/shamia-conversation.png)
Highlights three core features working together: inline grammar/phrasing feedback (`Natural English Tip`), the interactive **4-4-6 Calm Breathing** card triggered automatically when stress is detected, and the **Permission Vault** on the right enforcing explicit `Ask` / `Allow` / `Deny` boundaries for Phone Dialer, App Launcher, Hardware Controls, Music & Media, and Alarms.

### 3. Open-Source Model Hub & Device Compatibility Check
![S.H.A.M.I.A. Models Hub](docs/media/shamia-models.png)
Displays hardware capability detection (`WebGPU: Supported`, `RAM: 8 GB`, `Cores: 8`), the live **Real-Time Web Search** toggle, and selectable open-weight models (`Gemma 3 · Open Weights`, `Llama 3.2 1B Instruct`, `Qwen 2.5 1.5B Instruct`) with one-click offline browser loading.

### 4. Legacy Phone Controls Deck & Live Status Report
![S.H.A.M.I.A. Phone Controls](docs/media/shamia-phone.png)
Captures the earlier bundled **Phone Controls (Permission-Gated)** view (Wi-Fi, Bluetooth, DND, Torch, Brightness, Quick Dialer, and App Launcher). Because this is a web app, the simulated **Phone** tab has been removed from the web navigation (`Chat`, `Tasks`, `Models`, `Vault`, `Settings`), while real device hardware controls remain in the native Kotlin Android app under `/Android app for SHAMIA/`.

### 5. Mobile Responsive Layout
![S.H.A.M.I.A. Mobile View](docs/media/shamia-mobile.png)
Shows the compact mobile viewport with the voice core, active model pill (`Llama 3.2 1B Instruct`), horizontal quick-prompt strip, scrollable message bubbles, and full-width bottom composer (`Mic`, `Web Search`, text input, and `Send`).

### Recorded Demos
- **Animated Preview:** [`docs/media/shamia-demo.gif`](docs/media/shamia-demo.gif)
- **MP4 Video:** [`docs/media/shamia-demo.mp4`](docs/media/shamia-demo.mp4)
- **WebM Video:** [`docs/media/shamia-demo.webm`](docs/media/shamia-demo.webm)

### Capturing Additional Screenshots
To capture fresh screenshots (e.g., 10 views across Chat, Tasks, Phone, Models, Vault, Settings, and Mobile) locally with Playwright:
```bash
npm install -D playwright && npx playwright install chromium
npm run dev
# Then run your Playwright script against http://localhost:3000 and save PNGs into docs/media/
```

---

## Core Architecture & Provider Waterfall

1. **Non-Blocking Fallback Waterfall (Strict Mode OFF by Default)**
   - **Strict Exact-Weights Mode** defaults to **OFF** so selecting models like `Gemma 4`, `GLM-4 9B`, or `MiniCPM-o 2.6` never dead-ends your prompt with a hard block wall.
   - Server waterfall order: **Google Gemma API** -> **`OPENROUTER_API_KEY`** -> **`NVIDIA_API_KEY`** -> **`HF_TOKEN`** -> **`OLLAMA_URL`** -> **Cloud Gemini fallback** (`GEMINI_API_KEY`) -> **Offline Core (non-LLM rule engine)**.
   - When a fallback answers, the UI displays a dismissible banner (`Using fallback: ...`) and a subtle provenance badge instead of silently misattributing the reply.
2. **Honest Offline Core & Runtime Status**
   - When no server API key, Local Ollama instance, or in-browser ONNX weights are connected, S.H.A.M.I.A. truthfully displays **Offline Core · No API Key** (never `Cloud API`) and handles deterministic tasks, math, notes, memory, alarms, and device controls locally.
   - A real-time health-check dot next to the header model selector shows **Green** (exact weights connected), **Yellow** (fallback provider active/ready), or **Red** (no live neural provider configured).
3. **Reliable Voice Playback & Anti-Freeze Controls**
   - Includes a speech-synthesis watchdog timer and state poller so the speaking orb indicator and **Stop** button reset cleanly even inside browsers/iframes that drop `speechSynthesis` end events.
   - The **Stop** button cancels in-flight requests (`AbortController`) and active TTS immediately.
4. **Advanced Hermes-Style Closed-Loop Agent Engine**
   - **Procedural Skill Library (`src/lib/skillStore.ts`)**: Built-in and auto-crystallized multi-step workflows persisted in `localStorage` (`shamia.skills.v1`), reinforced by usage/success tracking and pruned automatically to stay fast.
   - **Ranked Cross-Session Memory & Notes**: Multi-token FTS-style relevance scoring (`scoreTextRelevance`) ranks matches across keys, values, and categories instead of naive substring checks.
   - **Parallel Execution, Timeouts & Cycle Guards (`src/lib/agentLoop.ts`)**: Deduplicates redundant tool calls, runs independent read-only tools concurrently via `Promise.allSettled`, enforces per-tool and overall wall-clock timeouts, pauses cleanly on Permission Vault approvals, and logs every phase (`skill`, `plan`, `tool_call`, `observe`, `reflect`, `crystallize`, `final`) in the collapsible trace panel.
5. **Hardware Safety, OOM Protection & Privacy**
   - Detects device RAM and CPU cores (`detectDeviceHardware()`) on Web and Android to prevent out-of-memory local model crashes.
   - Secret API keys stay strictly server-side in `.env` (`OPENROUTER_API_KEY`, `NVIDIA_API_KEY`, `HF_TOKEN`, `GEMINI_API_KEY`, `OLLAMA_URL`) — never entered in browser UI.

---

## Supported Open-Source Model Catalog (16 Text Models + 4 Offline Voice Models)

| Model Name | Model ID | Scale | Min RAM | Mobile / Offline & Cloud Capability |
| :--- | :--- | :--- | :--- | :--- |
| **Gemma 4 · Real-Time Search** | `gemma-4-free` | 4B – 27B | 4 GB | Live Google Search + ONNX / Ollama local support |
| **NVIDIA Nemotron Nano 8B (Open Weights)** | `nemotron-nano-8b` | 8B | 8 GB | NVIDIA STEM/coding reasoning via Ollama & API |
| **NVIDIA Nemotron Mini 4B (Mobile Edge)** | `nemotron-mini-4b` | 4B | 4 GB | NVIDIA pruned 4B open model for 4nm / 6nm phones & API |
| **Qwen 3 8B (Chinese Open Weight)** | `qwen3-8b-chinese` | 8B | 8 GB | 4nm flagship phone local Ollama / API |
| **Qwen 3 4B (Phone Efficiency King)** | `qwen3-4b-edge` | 4B | 4 GB | 4nm / 6nm phone WebGPU ONNX, Ollama & API |
| **MiniCPM-o 2.6 8B (Chinese Voice AI)** | `minicpm-o-26` | 8B | 8 GB | Spoken dialogue open model via Ollama & API |
| **GLM-4 9B Chat (Zhipu Chinese Open)** | `glm-4-9b` | 9B | 8 GB | Academic & syllabus reasoning via Ollama & API |
| **GPT-OSS 20B (Open Weights)** | `gpt-oss-20b-free` | 20B MoE | 16 GB | Apache 2.0 20B reasoning online or 16GB+ local Ollama |
| **Gemma 3 · Open Weights** | `gemma-3-free` | 1B – 4B | 2 GB | Browser WebGPU ONNX cache, Ollama & API |
| **Llama 3.2 1B Instruct** | `llama-32-free` | 1.2B | 2 GB | Mobile-optimized ~780MB Q4 offline cache & API |
| **Qwen 2.5 1.5B Instruct** | `qwen25-1.5b-edge` | 1.5B | 3 GB | ~980MB Q4 offline cache, English coaching & API |
| **Phi-3.5 Mini Instruct** | `phi35-mini-free` | 3.8B | 6 GB | Microsoft MIT 3.8B Q4 offline WebGPU/Ollama & API |
| **SmolLM2 1.7B Instruct** | `smollm2-1.7b-edge` | 1.7B | 3 GB | Compact ~1.0GB mobile CPU/WebGPU & Ollama model |
| **Qwen 2.5 0.5B (Offline Cache)** | `qwen25-0.5b-webgpu` | 0.5B | 2 GB | ~390MB browser IndexedDB / mobile offline cache |
| **SmolLM2 360M (Ultra-Light)** | `smollm2-360m-webgpu` | 0.36B | 2 GB | ~260MB ultra-light offline model for any 6nm/8nm phone |
| **S.H.A.M.I.A. Offline Core (Non-LLM)** | `offline-core` | Rule Engine | 0 GB | Instant 0MB deterministic offline tools (math, tasks, notes, alarms) |

### Offline Voice Models
- **Whisper Tiny.en** (`whisper-tiny-en`, ~45 MB, 1GB+ RAM) — 100% offline microphone speech-to-text.
- **Whisper Base.en** (`whisper-base-en`, ~85 MB, 2GB+ RAM) — HD offline accent-resilient speech recognition.
- **Whisper Small.en** (`whisper-small-en`, ~240 MB, 4GB+ RAM) — Flagship offline speech recognition for technical & academic terms.
- **Kokoro 82M Neural Voice** (`kokoro-82m-tts`, ~85 MB, 2GB+ RAM) — Natural offline neural speech synthesis with **Female (`af_heart`)** and **Male (`am_adam`)** voice personas.

---

## Native Kotlin Android App (`/Android app for SHAMIA/`)

A standalone **Kotlin + Jetpack Compose** native Android application is included in `/Android app for SHAMIA/`:
- Native Android `SpeechRecognizer` (on MainLooper with Android 11+ `<queries>` manifest visibility) + 16kHz PCM `AudioRecord` fallback for offline Whisper.
- Native Android `TextToSpeech` with **Female (Clear)** and **Male (Clear)** voice personas at `0.94f` speaking rate.
- Hardware RAM & CPU core detector (`ActivityManager.MemoryInfo`) with OOM installation guard.
- Real Android hardware executors (Phone Dialer, Flashlight Camera2 Torch, Wi-Fi Settings panel, Bluetooth, DND, Window Brightness, System Alarm Clock, and App Launcher).

---

## Running Locally

```bash
npm install
cp .env.example .env   # Optional: configure server-side provider keys (OPENROUTER_API_KEY, NVIDIA_API_KEY, HF_TOKEN, OLLAMA_URL, GEMINI_API_KEY)
npm run dev
```

Open `http://localhost:3000` in your desktop or mobile browser.

### Running Unit Tests
```bash
node --import tsx --test src/lib/*.test.ts
```

---

## Author & Ownership

- **Creator & Owner**: **Md Shabbir Mia**
- **Contact**: `shabbirmia520@gmail.com`

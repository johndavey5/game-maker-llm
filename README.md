# Local LLM Studio (Windows)

**Run AI models on your own PC, fully offline. Chat, code, make games, and create images, voices and music, with an AI that can use your computer.**

### ⬇ [Download LocalLLMStudio-1.0.4-portable.exe](https://github.com/johndavey5/game-maker-llm/raw/main/release/LocalLLMStudio-1.0.4-portable.exe)

110 MB · Windows 10/11 64-bit · no install needed (it's a portable app: just double-click it).
The file isn't code-signed, so Windows SmartScreen may warn the first time: click **More info → Run anyway**.
All versions: [Releases](https://github.com/johndavey5/game-maker-llm/releases).

### 🆕 What's new in 1.0.4: an offline "do anything on my PC" agent
Inspired by computer-use agents like OpenAI's GPT-6 Astra, rebuilt to run on **your own local models**, offline:
- **🚀 Agent mode**: switch it on under the chat box and give it a whole task. It writes a **plan checklist** that ticks off as it works, uses every tool (apps, screen, files, commands, web, media, Office, connectors), checks its own results, hands separate parts to **helper agents**, and keeps going (up to 200 steps) until the task is done. Risky actions still ask first.
- **🔎 Finds your editing software**: the AI searches your PC for 50+ editors (Blender, Maya, Houdini, Photoshop, GIMP, Krita, Inkscape, Aseprite, DaVinci Resolve, Premiere, After Effects, Audacity, FL Studio, REAPER, MuseScore, VS Code, Office, LibreOffice, Unity, Unreal, Godot…) and drives the best one through its command line / scripting, or by operating its window. If nothing suitable is installed, it makes the result itself or offers to install a free tool.
- **🔌 App connectors (MCP)**: a new **Apps** page. Install ready-made connectors in one click (Files, Desktop Commander, Windows apps, Blender, Godot, Browser, Git, SQLite, Memory, Step-by-step thinking), add any MCP server, or paste the standard `mcpServers` JSON. Connectors run on your PC and keep working offline.
- **📄 Office files**: the AI creates Excel spreadsheets (with formulas), Word documents and PowerPoint slides, and reads Excel/CSV files.

<details><summary>1.0.3</summary>

- **🤗 Sign in to Hugging Face**: models that need permission (Llama, Gemma, some image and voice models) now download like any other. Click **🤗 Sign in** in Discover (or Settings); the real huggingface.co login page opens in its own window, so your password goes only to Hugging Face. Gated models show a 🔒 banner with **Open page to accept terms** and **Check again**, and you stay signed in after restarting. Pasting a token in Settings still works.
- **Fixed: ACE-Step "Install NVIDIA CUDA" said no Windows build was found.** The music engine is now found on the author's download page, and the NVIDIA CUDA 13 files it needs are added automatically (copied from your CUDA chat engine, or downloaded from llama.cpp). Vulkan and CPU installs skip the 164 MB CUDA file.
- **Fixed: you couldn't scroll while the AI was writing** in Chat and in the Code page. The view now follows new text only while you're at the bottom; scroll up to read and it stays put, with a **↓ Jump to latest** button. Long chats also stay smooth.
</details>

<details><summary>1.0.2</summary>

- **💥 Sound effects**: instant, offline game sounds (coin, jump, laser, explosion, hit, powerup, footstep, door, magic, win, lose and more) in a new **Create → SFX** tab, and as the `generate_sfx` tool, so the AI adds sounds to your games in Chat and Code.
- **📸 Game snapshots**: the `game_snapshot` tool shows a picture of the game you're making, right in Chat and Code. It renders HTML5 games (and can press keys first), runs Godot / pygame games, or captures any editor or game window. Vision models also look at it to check and fix their work.
- **Downloads you can trust**: every download resumes after a dropped connection (up to 10 tries), is checked against Hugging Face's SHA-256 checksum, and shows a progress bar with speed and time left. Pause, Resume and Retry buttons; an overall progress bar in the top bar on every page; and a live % on each Download button.
- **📚 All models in Discover**: browse every GGUF model on Hugging Face page by page, filtered by type (chat, vision, image generation, text to speech, speech recognition, music/audio, embeddings). Image, voice and music models download into their own folders for 🎨 Create.
</details>

<details><summary>1.0.1</summary>

- **Fixed: "No cuda13 build found" on first launch.** The engine installer now searches the recent llama.cpp releases for one that has your build (new releases upload their files over time). If CUDA 13 isn't available it installs CUDA 12, then Vulkan, and tells you.
- Fixed: the CUDA install could download only the CUDA DLL pack and then fail with "llama-server not found".
- Fixed: the AMD (HIP/ROCm) engine button, after llama.cpp renamed that build.
- Clear message when GitHub temporarily limits downloads; the image and voice engine installs use the same release search.
- Chat now shows markdown tables properly.
</details>

<details><summary>1.0.0</summary>

First release: local chat (llama.cpp, CUDA/Vulkan/ROCm/CPU), Discover and My Models, PC tools and Control PC, offline vibe coding, Game Studio, skills, offline images (Ideogram 4.6 Dev), voices (Qwen3-TTS) and music (ACE-Step 1.5), AI-made cartoons, and export to Unreal / Unity / Godot / Blender.
</details>

![Chat with a local model](docs/images/chat.png)

---

## Contents
- [Quick start](#quick-start)
- [How it works](#how-it-works)
- [Features in detail](#features-in-detail)
  - [Chat](#-chat)
  - [Discover: find and download models](#-discover-find-and-download-models)
  - [My Models](#-my-models)
  - [GPU offload and CUDA](#-gpu-offload-and-cuda)
  - [PC tools and Control PC](#-pc-tools-and-control-pc)
  - [Agent mode](#-agent-mode)
  - [Apps: connectors (MCP)](#-apps-connectors-mcp)
  - [Code: offline vibe coding](#-code-offline-vibe-coding)
  - [Game Studio](#-game-studio)
  - [Create: images, voices and music](#-create-images-voices-and-music)
  - [Cartoons and game assets made by the AI](#-cartoons-and-game-assets-made-by-the-ai)
  - [Skills](#-skills)
  - [Settings](#-settings)
- [Which model should I use?](#which-model-should-i-use)
- [Where files are stored](#where-files-are-stored)
- [Safety and approvals](#safety-and-approvals)
- [Troubleshooting](#troubleshooting)
- [Build from source](#build-from-source)

---

## Quick start

1. **Download and run** `LocalLLMStudio-1.0.4-portable.exe`.
2. **Install the AI engine.** On first launch a welcome window detects your graphics card and recommends an engine (NVIDIA → CUDA, AMD/Intel → Vulkan, no GPU → CPU). Click **Install**. This is a one-time download (about 30–600 MB) from the official llama.cpp releases on GitHub.
3. **Get a model.** Open **Discover**, pick a model from the ⭐ Catalog (for example *Qwen3-8B* for an 8–16 GB GPU, *Qwen3-4B* for smaller PCs) and click a download. Or drag `.gguf` files you already have onto **My Models**.
4. **Load and chat.** Pick the model in the top bar, press **Load**, and type.

After step 2 and 3, everything works **without internet**.

![Welcome screen](docs/images/welcome.png)

---

## How it works

```
┌─────────────────────────── Local LLM Studio (Electron app) ───────────────────────────┐
│  Chat · Code · Create · Games · Discover · Models · Settings   (the window you see)   │
│        │                                                                              │
│        ▼  your message + the tools you switched on                                    │
│  Agent loop ──► model replies, or asks to use a tool (search files, write code,       │
│        ▲         generate_image, click a button, …) ──► the app runs it (asks you     │
│        └──────── first if it's risky) and sends the result back to the model ─────────┘
│                                                                                       │
│  Local engines (run on your CPU/GPU, downloaded once, then offline):                  │
│   • llama.cpp  (llama-server)        → chat / coding models (.gguf)                   │
│   • stable-diffusion.cpp (sd-cli)    → images (Ideogram 4.6 Dev)                      │
│   • qwentts.cpp (qwen-tts)           → voices (Qwen3-TTS)                             │
│   • acestep.cpp (ace-lm, ace-synth)  → music and songs (ACE-Step 1.5)                 │
│   • ffmpeg                           → videos (cartoons, trailers)                    │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

- **Models** are `.gguf` files. The app starts `llama-server` with your model on a free local port (`127.0.0.1` only, nothing is exposed to the network) and talks to it with the OpenAI-style chat API.
- **Capabilities** (🧠 Thinking, 👁 Vision, 🛠 Tools) are read from each model file's own metadata and from the running engine, so badges are accurate for the files on your PC.
- **Tools** are how the AI acts. When a tool group is on (PC tools, Control PC, Web, Media), the model may call those tools; the app runs them on your PC and returns the result, and the model keeps going until the task is done.
- **Internet** is used only when you download something, or when 🌐 Web is on and the AI searches (DuckDuckGo, no API key or account).

---

## Features in detail

### 💬 Chat

![Chat](docs/images/chat.png)

- Streaming replies with **markdown, tables and code blocks** (each code block has **Copy**, **Save to project**, and **▶ Preview** for HTML).
- **🧠 Thinking**: reasoning models show their thoughts in a collapsible "Thinking" box.
- **Attach** files and images (or drag them in). Images are understood by 👁 Vision models.
- **Chat history** with search on the left; the **⚙ Panel** on the right has the system prompt (presets, default is an unfiltered assistant), temperature, top-p, max tokens, context length, **GPU offload** and CPU threads.
- Speed is shown at the top: tokens per second, tokens generated, prompt size.
- Switches under the message box:

| Switch | What the AI can do |
|---|---|
| 🖥 **PC tools** | search files on any drive, find editing software, list/open apps, open files and folders, read/write files, run PowerShell, create Excel/Word/PowerPoint files, system info, find game engines |
| 🖱 **Control PC** | see the screen, click, type, press keys, drag, scroll, read app buttons (UI Automation), switch windows: it operates apps like a person |
| 🌐 **Web** | search the internet and read pages, no API key |
| 🔌 **Apps** | use your connected apps directly (see [Apps](#-apps-connectors-mcp)) |
| 🚀 **Agent** | everything at once, with a plan and helper agents, until the task is done (see [Agent mode](#-agent-mode)) |
| 🎨 **Media** | make images, voices, music and videos, and send them to game engines |
| 🔊 **Read aloud** | every reply is spoken with the Qwen voice (or click 🔊 on any reply) |

### 🔎 Discover: find and download models

![Discover](docs/images/discover.png)

- **⭐ Catalog**: hand-picked models with their size and what they're good at.
- **📚 All**: *every* GGUF model on Hugging Face, loaded page by page as you scroll, with a model-type filter (chat, vision, image generation, text to speech, speech recognition, music/audio, embeddings).
- **🔎 Search**: searches *every* GGUF model on Hugging Face. No account or API key; the app connects automatically when you search. Filter chips: 🧠 Thinking, 👁 Vision, 🛠 Tools, 🔓 Uncensored, 💻 Coding, plus model families.
- **💻 On this PC**: the models you already have.
- Open a model to see all its files (quantizations like `Q4_K_M`, `Q8_0`) with a **"Fits your PC?"** check based on your RAM and VRAM. The vision add-on (`mmproj`) is downloaded automatically for vision models.
- **Downloads**: each file shows a progress bar with %, speed and time left (in the Downloads panel, on its Download button, and as an overall bar at the top of every page). Dropped connections resume automatically, and finished files are checked against Hugging Face's SHA-256 checksum, so a damaged file is never saved as a model. **Pause**, **Resume** and **Retry** at any time.

### 📦 My Models

![My Models](docs/images/models.png)

- Every `.gguf` in your models folder, with capability badges and size; **Load**, **Show** in Explorer, **Delete**.
- **Add models you downloaded elsewhere**: drag & drop files or folders, **Import model files…**, **Import a folder…**, or **Find .gguf in Downloads / Desktop / Documents** to move them into the models folder in one click.
- Ollama models also appear if Ollama is running (optional).

### ⚡ GPU offload and CUDA

- Engines: **NVIDIA CUDA 12**, **CUDA 13** (newer drivers), **Vulkan** (NVIDIA / AMD / Intel), **AMD HIP/ROCm**, or **CPU only**. Your GPUs and VRAM are detected (`nvidia-smi` + Windows) and the right one is recommended.
- The **GPU offload** slider (Chat → ⚙ Panel) sets how many model layers run on the GPU: all the way right = everything on the GPU (fastest); lower it if a big model doesn't fit in VRAM and the rest runs on the CPU.
- Context length and CPU threads are set in the same panel and apply when you load a model.

### 🖱 PC tools and Control PC

With these on, you can ask things like:
- *"Find all my .blend files and open the folder of the newest one."*
- *"Open Paint and draw a house."*
- *"In Godot, add a new 2D scene called Level2."*

How Control PC works: the AI takes a screenshot (vision models see it; others use the UI Automation list of buttons and fields), decides where to click or what to type, and repeats until done. The app minimizes itself while the AI works so it can see your desktop, and comes back when finished.

### 🚀 Agent mode
Switch on **🚀 Agent** under the chat box and describe the whole job, e.g. *"Make a 30-second animated intro for my game in Blender with music"* or *"Turn the sales.csv in Downloads into an Excel report with a chart and a 5-slide PowerPoint summary"*.
1. The AI writes a **📋 Plan** checklist, shown in the chat, and ticks steps off (⏳ working, ✅ done, ❌ failed).
2. It calls **`find_software`** to see which editors you have, then uses the best one: its command line or scripting (Blender Python, GIMP Script-Fu, Inkscape, ImageMagick, ffmpeg, LibreOffice, REAPER, MuseScore…), an app connector, or by operating its window like a person. If nothing suitable is installed it writes the files itself (SVG, HTML/JS, Python, MusicXML, Office files…) or uses the built-in image, voice, music and sound generators.
3. Independent parts go to **🤖 helper agents** (`run_subagent`), which report back.
4. It checks results (reads files back, screenshots) and fixes problems, for up to 200 steps.

Tip: Agent mode needs a capable model with the 🛠 Tools badge (e.g. Qwen3 14B/32B, GPT-OSS 20B, Gemma 3 27B). A vision model lets it check its work from screenshots.

### 🔌 Apps: connectors (MCP)
The **Apps** page (🔌 in the left bar) connects the AI to apps through the open **Model Context Protocol**, so it uses them directly instead of clicking around.
| Connector | What the AI can do | Needs (once) |
|---|---|---|
| 📁 Files | read, write, search and move files in your projects and home folder | Node.js |
| 🖥 Desktop Commander | terminal, long-running processes, file search and edits | Node.js |
| 🪟 Windows apps | use any Windows app: read its controls, click, type, switch windows | uv |
| 🧊 Blender | build and edit 3D scenes (also install the blender-mcp add-on in Blender) | uv |
| 🎮 Godot | run projects, read debug output, create scenes and nodes | Node.js |
| 🌐 Browser | drive Microsoft Edge: open pages, click, fill forms | Node.js |
| 🌿 Git | status, diffs, commits, branches | uv |
| 🗄 SQLite | tables and SQL for your apps and games | uv |
| 🧠 Memory | a knowledge graph the AI keeps between chats | Node.js |
| 🪜 Step-by-step thinking | helps smaller models plan | Node.js |

- **Install** downloads the connector once (internet needed); after that it runs offline. If Node.js or uv is missing, the page offers a one-click install (winget). Node connectors then run on the app's own Node.
- **Add your own**: any MCP server, as a program plus arguments, or a local URL. Or paste the `"mcpServers"` JSON used by other AI apps (for Unity, Photoshop, Figma, databases and more).
- Each connector shows its status and **What it can do** (its tools); switch it on or off, restart or remove it.
- Turn on **🔌 Apps** in Chat (on by default) or in Code; Agent mode always uses them. Connector actions that change things ask first, like other risky actions.

### 💻 Code: offline vibe coding

![Code](docs/images/code.png)

- Open any folder: file tree, editor with line numbers, **Save**, **▶ Run**, **Preview** (HTML in a built-in window), **Open in…** (VS Code, Godot, …) and a **PowerShell terminal**.
- The **AI Coder** on the right reads your project, writes complete files, edits, runs commands and previews, all offline with your local model. Modes: *Code* and *Game dev*.
- It can also use other apps on the PC (Control PC) and the web (Web), and make art, voices, music and sound effects for your project.
- Ask *"show me the game"* and it takes a **snapshot** and shows it in the conversation (saved in the project's `snapshots` folder).

### 🎮 Game Studio

![Game Studio](docs/images/games.png)

- Describe a game, choose **HTML5** (runs instantly, no install), **Godot 4** or **pygame**, and click **Create project & build with AI**: the app makes a starter project and the AI codes the game in the Code view.
- Detects installed game software: Godot, Unity, Unreal Engine, Blender, GameMaker, RPG Maker, GDevelop, Construct, Defold, Aseprite, Krita, Tiled, VS Code, Visual Studio, and opens projects in them.

### 🎨 Create: images, voices and music

All three run **offline on your GPU** once set up. Open the **⚙ Setup** section on each tab, install the engine, and download the model (one click each).

| Tab | Model | Engine | What you get |
|---|---|---|---|
| 🖼 Image | **Ideogram 4.6 Dev** (GGUF) + Qwen3-VL-8B text encoder + FLUX.2 VAE | stable-diffusion.cpp | PNG images, any size; edit/restyle with reference images; gallery |
| 🗣 Voice | **Qwen3-TTS** 0.6B / 1.7B | qwentts.cpp | WAV speech, 9 named voices (serena, vivian, uncle_fu, ryan, aiden, ono_anna, sohee, eric, dylan) or *VoiceDesign* (describe any voice), 10 languages |
| 🎵 Music | **ACE-Step 1.5** (LM 0.6B / 1.7B / 4B + DiT turbo) | acestep.cpp | MP3/WAV songs in any genre, with AI-written or your lyrics, or instrumental; length, BPM, seed |
| 💥 SFX | built-in synthesizer (no model) | built in | instant WAV game sounds: 21 types, pitch and length sliders, endless variations |

![Create image](docs/images/create-image.png)
![Create voice](docs/images/create-voice.png)
![Create music](docs/images/create-music.png)

Tips:
- Image quality is chosen for your VRAM automatically ("best for my GPU"); smaller and higher-quality options are offered. **Offload to CPU** lets 8 GB GPUs run it.
- If a model needs permission on Hugging Face, click **🤗 Sign in** (Discover or Settings), then **Open page to accept terms** on the model; after that it downloads normally.
- Ideogram 4.6 Dev's licence allows personal use and businesses under US$1M revenue; ACE-Step 1.5 is MIT.

### 🎬 Cartoons and game assets made by the AI

Turn on **🎨 Media** in Chat (or use Code / Game dev mode) and ask, for example:

> *Make a 1-minute cartoon about a robot cat who learns to dance, with voices and a theme song.*
>
> *Make boss music and a victory jingle for my Unreal game in D:\Games\SkyRun and import them.*

The model then works step by step with these tools:

| Tool | What it does |
|---|---|
| `generate_image` | draws characters, backgrounds, sprites, storyboards (keeps a consistent style; can use earlier images as references) |
| `generate_speech` | records every line of dialogue / narration, a different voice per character |
| `generate_music` | composes the soundtrack (instrumental or a sung theme song) |
| `generate_sfx` | makes game sound effects instantly (jump, coin, laser, explosion, …) and saves them into the project |
| `game_snapshot` | shows you a picture of the game while it's being made (HTML5, Godot, pygame, or any editor/game window) |
| `make_video` | puts the scenes together (each image + its voice line), mixes the music underneath and saves an **MP4** |
| `send_assets_to_engine` | copies the files into your project: **Unreal** → `Content/AI_Assets` plus a Python import script, **Unity** → `Assets/AI_Assets` (auto-import), **Godot** → `res://ai_assets` (auto-import), **Blender** → `ai_assets` next to the .blend |
| `run_engine_script` | runs **Unreal Python** (UnrealEditor-Cmd), **Blender Python** (background) or **Godot GDScript** (headless) to import assets, build scenes, render, etc. |

With **🖱 Control PC** on as well, the AI can also click through the editor itself (for example run the Unreal import script from *Tools → Execute Python Script*). Unreal can't import MP3, so the AI makes WAV files for Unreal projects. `make_video` needs ffmpeg: **Create → Music → Setup → Install ffmpeg**.

### 🧩 Skills

![Skills](docs/images/skills.png)

- Skills are instruction packs (a `SKILL.md`, optionally with templates or example files) that teach the AI a task or style.
- Install with the **🧩 Skills** button or drag & drop: `SKILL.md`, `.md`, `.txt`, `.zip`, `.skill`, or a whole folder. Installing a skill with the same name updates it. You can also write your own in the app.
- Type **/** in any message box to pick one; it stays active for that conversation (remove it with ✕). With tools on, the AI can also load a matching skill by itself.

### ⚙ Settings

![Settings](docs/images/settings.png)

- AI engine install/switch (CUDA 12/13, Vulkan, HIP, CPU, or your own `llama-server.exe`), engine port and log.
- Folders for models and projects.
- Optional **Ollama** and **online OpenAI-compatible APIs** (OpenAI, OpenRouter, Groq, LM Studio, KoboldCpp, …) if you want to mix local and online models.
- Hugging Face account (**Sign in / Sign out**, or paste a token), theme, auto-approve, minimize-on-control.

---

## Which model should I use?

| Your PC | Good starting model | Notes |
|---|---|---|
| No GPU / 8 GB RAM | Qwen3-4B (Q4_K_M) | runs on CPU, slower |
| 6–8 GB VRAM | Qwen3-8B (Q4_K_M) | best all-rounder: thinking + tools |
| 12–16 GB VRAM | Qwen3-14B, Qwen2.5-Coder-14B | stronger coding and planning |
| 24 GB+ VRAM or 32 GB+ RAM | Qwen3-30B-A3B, Qwen3-Coder-30B-A3B | fast mixture-of-experts, great for agents |

For **PC control and the creative tools**, pick a model with the 🛠 **Tools** badge. For screenshots and attached images, pick a 👁 **Vision** model.

## Where files are stored

| What | Default location (changeable in Settings) |
|---|---|
| Chat / code models | `%USERPROFILE%\LocalLLMStudio\models` |
| Image, voice, music models | `…\models\image`, `…\models\voice`, `…\models\music` |
| Projects (Code & Games) | `%USERPROFILE%\LocalLLMStudio\projects` |
| Generated images / music / videos | `%USERPROFILE%\Pictures\LocalLLMStudio` (`\music`, `\video`) |
| Engines, settings, chats, skills | `%APPDATA%\Local LLM Studio` |

## Safety and approvals

The AI has full access to your PC when you switch tools on, so the app asks before **risky actions**: running commands, deleting files, writing outside your projects, engine scripts, and app-connector actions that change things. You see exactly what will run and can **Allow** or **Deny**. Turn on **Auto-approve** in the Chat panel only if you trust the task. Nothing leaves your PC unless you use Web search, downloads, or an online API.

## Troubleshooting

| Problem | Fix |
|---|---|
| SmartScreen blocks the exe | **More info → Run anyway** (the app isn't code-signed). |
| Model won't load / out of memory | Lower **GPU offload** or **Context length**, or use a smaller quant (Q4_K_M). Check **Settings → Engine log**. |
| Very slow | Make sure a GPU engine (CUDA/Vulkan) is installed, not CPU only, and GPU offload is high. |
| CUDA engine fails | Update the NVIDIA driver, or use CUDA 12 instead of 13, or Vulkan. |
| "needs permission" / gated download error | Click **🤗 Sign in** on the download, then **Accept terms** to open the model page and agree, then **Retry**. |
| AI doesn't use tools | Use a model with the 🛠 Tools badge and switch on the tool group under the message box. |
| Music engine download fails | Try again (it resumes). For CUDA, update the NVIDIA driver (CUDA 13 needs driver 580 or newer), or install the Vulkan version. You can also build acestep.cpp yourself and use **Use existing ace-lm.exe…**. |

## Build from source
```
npm install
npm start                                  # run in development
npx electron-builder --win portable --x64  # build the portable .exe
npx electron-builder --win nsis --x64      # build the installer (on Windows, or Linux with 32-bit wine)
```
To ship the chat engine inside the app, put a llama.cpp Windows build (`llama-server.exe` + DLLs) into `engine/` before building.

*Screenshots show the app's interface; the chat reply in them is sample text.*

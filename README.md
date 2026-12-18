# Local LLM Studio (Windows)

**⬇ [Download LocalLLMStudio-1.0.0-portable.exe](https://github.com/johndavey5/game-maker-llm/raw/main/release/LocalLLMStudio-1.0.0-portable.exe)** (110 MB, Windows 64-bit, no install needed). The file isn't code-signed, so Windows SmartScreen may warn the first time: click **More info → Run anyway**.

A desktop app for running AI models **locally and offline** on Windows, with full PC control, offline vibe coding and game making.

## Features
- **Chat** with local GGUF models (llama.cpp engine), Ollama models, or any OpenAI-compatible online API. Streaming, 🧠 thinking blocks, markdown and code blocks, chat history, file and image attachments, editable system prompt (defaults to an unfiltered prompt), temperature / top-p / max tokens.
- **GPU offload + CUDA**: one-click engine install for NVIDIA CUDA 12 / 13, Vulkan (NVIDIA/AMD/Intel), AMD HIP or CPU. Your GPU is detected and the right engine is recommended. A GPU offload slider sets how many layers go to the GPU, and you can set the context length and CPU threads.
- **Discover**: a ⭐ catalog of recommended local models, 🔎 search of every GGUF model on Hugging Face (no account or API key), and 💻 the models on this PC. Every model is tagged 🧠 Thinking / 👁 Vision / 🛠 Tools / 🔓 Uncensored / 💻 Coding. A "Fits your PC?" check uses your RAM and VRAM. Downloads resume, and the vision add-on (mmproj) downloads automatically.
- **My Models**: drag and drop `.gguf` files, import files or folders, or find `.gguf` files in Downloads, Desktop or Documents and move them into the models folder. Capabilities are read from each model file's own metadata.
- **PC tools**: search files across drives, list and open installed apps, open files, folders and websites, read and write files, run PowerShell, get system info.
- **🖱 Control PC**: the AI can operate any app like a person. It can take screenshots (vision models), list and focus windows, read an app's buttons and fields (Windows UI Automation, works without vision), click controls, set text, type, press key combos, and click, drag and scroll the mouse.
- **🌐 Web**: web search (DuckDuckGo) and page fetching. No API keys needed.
- **Code (offline vibe coding)**: a project file tree, an editor, a terminal, Run / Preview, and an AI coder that writes complete files, runs commands, previews HTML and can also use other apps on the PC.
- **Game Studio**: detects Godot, Unity, Unreal, Blender, GameMaker, RPG Maker, Aseprite, Krita and more. Creates HTML5 / Godot 4 / pygame projects, lets the AI build the game, and opens the project in your engine.
- **🧩 Skills**: upload skill files (`SKILL.md`, `.md`, `.txt`, `.zip`, `.skill`, or a whole skill folder) with the 🧩 Skills button or by drag and drop, or write your own. Type **/** in any message box to pick a skill; it stays active for that conversation (remove it with ✕). With tools on, the AI can also load a matching skill by itself. Uploading a skill with the same name updates it.
- **🎨 Create (offline media)**: images with **Ideogram 4.6 Dev** (stable-diffusion.cpp, GGUF), speech with the **Qwen3-TTS** voice (qwentts.cpp; 9 named voices or describe any voice), and songs or soundtracks in any genre, with sung lyrics or instrumental, with **ACE-Step 1.5** (acestep.cpp). Each has one-click engine and model setup, and the 🔊 button reads any chat reply aloud.
- **AI-made cartoons and game assets**: with 🎨 Media on (Chat) or in Code / Game mode, the main model calls `generate_image`, `generate_speech` and `generate_music` itself. `make_video` turns scenes (image + voice line) plus background music into an MP4 cartoon, trailer or cutscene (ffmpeg). `send_assets_to_engine` puts the files into an **Unreal** (Content/AI_Assets + a Python import script), **Unity** (Assets/AI_Assets), **Godot** (res://ai_assets) or **Blender** project. `run_engine_script` runs Unreal / Blender Python or Godot GDScript, and screen control can drive any other editor.
- Asks for approval before risky actions (running commands, deleting, writing outside projects). Auto-approve is available in Settings.

## Use
1. Download and run `LocalLLMStudio-1.0.0-portable.exe` (no install needed).
2. On first launch, click **Install** for the recommended engine. This is a one-time download from GitHub; after that everything works offline.
3. Go to **Discover** and download a model, or import `.gguf` files you already have in **My Models**.
4. Pick the model at the top, press **Load**, and chat.

Media setup: open **🎨 Create → Image / Voice / Music → Setup**, install the engine and download the model (one time). Engines come from GitHub releases and the acestep.cpp author's Windows build page; models come from Hugging Face.

Models are stored in `%USERPROFILE%\LocalLLMStudio\models` and projects in `%USERPROFILE%\LocalLLMStudio\projects` (both can be changed in Settings).

## Build from source
```
npm install
npm start                                  # run in development
npx electron-builder --win portable --x64  # build the portable .exe
npx electron-builder --win nsis --x64      # build the installer (on Windows, or Linux with 32-bit wine)
```
To ship the engine inside the app, put a llama.cpp Windows build (`llama-server.exe` + DLLs) into `engine/` before building.

# Language → Motion

Speak or type a command for a quadrotor carrying a suspended payload, for example
*"Fly 10 m in x, then go down 12 m in z with the robust shaper"*.
The page turns it into the parameters of the control problem (3D displacement, input-shaping
controller, optional cable length, payload mass and acceptable risk), shows which words produced
which number, lets the operator correct anything, and sends a JSON request to a compute engine
that returns a recommendation.

The interface contains no dynamics math. Until a compute engine is connected, results are
clearly labelled MOCK.

Controller types follow Baker, Maharjan, Hlayel, Dunphy, Ogunbodede & Stein,
"Global Sensitive-Based Input Shaping for UAV-Payload Precision Motion Control", arXiv:2607.26717.

## Quick start

Needs [Node.js](https://nodejs.org) 20 or newer, and Chrome or Edge.

```
git clone <repository-url>
cd drone-command-ui
npm install
npm run demo        # static version, opens http://localhost:4173
```

or the full version, with the LLM parsers and the compute-engine port:

```
npm run dev         # http://localhost:5174
```

## Speech recognition

Speech is transcribed by **OpenAI Whisper running inside the browser**
([transformers.js](https://github.com/huggingface/transformers.js), ONNX Runtime, WebGPU).
Audio never leaves the computer. The model is downloaded once from the Hugging Face hub the first
time the microphone is used and is then cached by the browser, so later sessions work offline.

| Model (pick in the page) | Notes |
|---|---|
| Whisper small (English) | default; accurate |
| Whisper base (English) | fastest, smallest download |
| Whisper large-v3 turbo | largest (about 1.5 GB download); needs a GPU with WebGPU |

On the development laptop (WebGPU), an 11-second command was transcribed word for word in about
0.6 s with base and 0.8 s with small. Without WebGPU the models run on the CPU and are slower.
While you speak, a partial transcript appears every second; the final pass runs when you press Stop.

Self-corrections are handled: in *"no shaper … no, let's use the robust shaper"* the last choice
wins and the earlier phrase is struck through.

## Parsers

| Parser | Needs | Notes |
|---|---|---|
| Claude API (cloud LLM) | `ANTHROPIC_API_KEY` in `.env.local` | model `claude-opus-5-5`, structured output |
| Local model (offline LLM) | [Ollama](https://ollama.com) at `OLLAMA_URL` | same schema; could run on the drone's companion computer |
| Rules (offline) | nothing | instant, always available; the only parser in the static version |

`Auto` tries Claude, then the local model, then rules, and shows which one answered.
The LLM parsers run on the server side of `npm run dev`, so keys never reach the browser.

## Self-check (two passes, mixed initiative)

Every parse goes through `shared/verify.js`, in the browser, whichever parser produced it:

1. **Check** each required input (displacement, controller, risk limit; cable and mass when mentioned)
   against the requirements and against the transcript: missing, flagged by the parser, a number nobody
   said, a distance left on no axis, or out of range.
2. **Re-read** the transcript for each problem field with a second, independent extractor (window search
   around the key words, speech-recognition spellings such as "row bust shipper", numbers in words).
3. **Decide**: *confirmed*, *found on 2nd read*, *safe default* (still unclear and a lowest-risk value
   exists: robust shaper, 1 % risk limit), or *your call* (no safe default, or the two reads disagree).
   Questions block **Send** until the operator edits the value or keeps the suggestion.

The page shows the result of both reads for every input; the request JSON records it under
`verification`. Safe defaults and limits (`SAFE_DEFAULTS`, `LIMITS`) are provisional and still to be
agreed with the control team. Tests: `npm test`.

## Compute engine

The request/response contract is in [`docs/API.md`](docs/API.md) (`drone-shaper-request/v0.1`).
Set `COMPUTE_URL` in `.env.local` or paste a URL in the page.
`node server/example-engine.mjs` starts a stub engine on port 8000 that shows the expected shape.

## Static version and GitHub Pages

`npm run build:standalone` writes `dist-standalone/`, a static site (rules parser, in-browser
Whisper, mock engine) that any web server can host.
`.github/workflows/pages.yml` publishes it to GitHub Pages on every push to `main`
(repository Settings → Pages → Source: GitHub Actions).

## Project layout

```
index.html, src/        page, 3D view, voice (src/voice.js, src/whisper-worker.js)
shared/                 rules parser and controller list (used by browser and server)
server/                 /api routes: LLM parsers and compute-engine proxy (npm run dev only)
docs/                   API contract, pipeline slide (pipeline.pptx)
```

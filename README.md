```
 ██████╗  ██████╗  ██████╗ ███╗   ██╗██╗███████╗
██╔════╝ ██╔═══██╗██╔════╝ ████╗  ██║██║██╔════╝
██║      ██║   ██║██║  ███╗██╔██╗ ██║██║███████╗
██║      ██║   ██║██║   ██║██║╚██╗██║██║╚════██║
╚██████╗ ╚██████╔╝╚██████╔╝██║ ╚████║██║███████║
 ╚═════╝  ╚═════╝  ╚═════╝ ╚═╝  ╚═══╝╚═╝╚══════╝
```

<p align="center"><strong>Keep thinking while you use AI.</strong></p>

<p align="center">
  <img src="docs/assets/panel.png" width="720"
       alt="The Cognis side panel beside a chat, asking a question about an unfinished prompt">
</p>

## The problem

AI gives you an answer fast, which is exactly what makes it easy to lean on. You type a vague prompt, get something plausible back, accept it, move on.

Do that often enough and the work of framing a problem (noticing what you actually want, which constraints matter, what you are assuming) shifts quietly from you to the model. The task still ships. But the skill stops developing, and you get worse at the part the model cannot do for you.

Cognis is a bet that the fix is not using AI less. It is making the moment before you hit send more deliberate.

## What it does

Cognis runs in the browser's side panel, next to ChatGPT and Claude.

**Before you send.** It notices when a prompt leaves out the goal, the audience, the constraints and so on. When you pause, it asks one question about what is missing. You answer in your own words.

**While you read.** It points out things in the answer's wording worth checking, such as unexplained instructions or stacked assumptions.

**Over time.** It keeps a record of what your prompts tend to leave out and which questions you thought through.

## Design principles

**Local first.** No server, no telemetry, no network calls. Raw prompt text is never written to storage, only the derived signal: which gap, how confident.

**Never in the way.** Questions come from a fixed local list, during a natural pause, in the panel only. Your chat page is not altered.

**Honest about what it knows.** Your pace is an estimate from typing rhythm, and the brain regions are what is expected for a kind of task, the same for everyone. The panel labels both.

**Yours to take or delete.** Save a copy of everything stored, or erase it, from settings. Raw activity is deleted after 90 days; your record of each session stays until you erase it.

## Prompt enrichment

Off by default: your prompts are sent exactly as you typed them. You can turn it on in the side panel under settings. When it is on, Cognis adds locally built context around your prompt before it reaches the model.

* The model sees more than you typed. Your own words are never altered or removed, but instructions you did not write are added around them.
* That added text is assembled from static local templates. Nothing is sent anywhere to produce it.
* It states only what Cognis knows: your task, what you told it about yourself, and what may be missing. Edit [`enrichment_layers.json`](src/core/config/enrichment_layers.json) to change the wording.

Implemented in [`SubmitInterceptor`](src/platforms/observers/SubmitInterceptor.ts) and [`EnrichmentEngine`](src/engines/enrichment/EnrichmentEngine.ts).

## Install

Requires Node 22.13+ and a Chromium browser.

```bash
git clone https://github.com/theflowstatechennai/cognis.git
cd cognis
npm install
npm run build
```

Then load it:

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked** and select the `dist/` folder

Open ChatGPT or Claude and click the extension icon for the side panel. A chat that was already open needs one reload.

## Development

```bash
npm run web        # the panel in a browser tab at localhost:5199, with a practice chat
npm run build      # build the extension
npm run test       # validate config schemas
npm run selftest   # run engine self-tests
```

Modules never call each other directly. They publish and consume domain events on a central bus:

```
              ChatGPT  ·  Claude
                     │
              DOM observers                  platforms/
                     │
                ┌────▼────┐
                │  event  │                  core/
                │   bus   │
                └────┬────┘
             ┌───────┼───────┐
            gap    think   insights          engines/
             └───────┼───────┘
                     │
                 IndexedDB                   storage/
                     │
                  side panel                 sidepanel/
```

Engines are pure logic with no DOM or storage access, which keeps them testable in isolation and makes supporting another AI platform a matter of writing an adapter rather than a new pipeline.

See [CONTRIBUTING.md](CONTRIBUTING.md) if you would like to help.

## Status

Early and under active development. Interfaces and behaviour will change.

Cognis reads what you type into the chat page, and changes your prompt only if you turn that on. It is a research prototype, not a hardened product. Read the source before trusting it with anything sensitive.

## License

MIT, see [LICENSE](LICENSE).

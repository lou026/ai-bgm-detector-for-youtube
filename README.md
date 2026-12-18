# AI-BGM Detector (Chrome extension v0.1.1)

Shows an "AI-generated suspicion score" panel (0–100) in the bottom-right corner of YouTube video and channel pages, and lists every reason behind the score.

## Installation

1. Get the code, either way works:
   - Clone it: `git clone https://github.com/lou026/ai-bgm-detector-for-youtube.git`
   - Or click **Code → Download ZIP** on this page and unzip it.
2. Open `chrome://extensions` in Chrome and turn on "Developer mode" in the top-right corner.
3. Click "Load unpacked" and select the `ai-bgm-detector-for-youtube` folder (the one that contains `manifest.json`).
4. The settings page opens automatically. Follow the 4 steps on it to get a free YouTube API key and paste it in.
5. Open any YouTube video or channel and the panel appears in the bottom-right corner. Click the extension icon to reopen the settings page.

Edge, Brave and other Chromium-based browsers can install it the same way.

## What it looks at

It uses only public information from the official YouTube API (the channel plus its 50 most recent videos). It does not download any audio.

| Signal | Points |
|---|---|
| The channel or its videos mention Suno, Udio or "AI-generated", or carry YouTube's "altered or synthetic content" label | +35 (and a score of at least 80) |
| Upload frequency (≥10 / ≥5 / ≥3 per week) | +20 / +14 / +7 |
| New channel (<18 months) with 100+ videos, or 30+ per month | +12 |
| Share of compilations longer than 45 minutes | +12 / +6 |
| Templated titles (average similarity between titles) | +10 / +5 |
| No credits for composing, arranging, performing, etc. | +10 / +5; −8 if credits are common |
| Typical BGM keywords (lo-fi, study, sleep, 作業用…) | +8 |
| Many descriptions start the same way | +8 / +4 |
| Published at the same minute every day (scheduled script) | +8 / +4 |
| Comments mostly disabled | +5 |
| Channel description almost empty | +4 |
| Titles include live performances, behind-the-scenes, covers or other human content | −15 / −8 |

60 or above is "Highly suspicious"; 35–59 is "Somewhat suspicious".

**These weights are rules of thumb, not a trained model.** Human-run BGM labels can also upload often and use templates, so the result is only a suspicious signal, never proof.

## Suggested use

For channels you're sure about, click "I'm sure it's AI" or "I'm sure it's human" in the panel. The settings page tracks how often the score agrees with your judgment, and can export your labels as JSON. Once you have a few dozen samples, you can tune the weights in `scoring.js`.

## Files

- `scoring.js`: all scoring rules (pure functions, so weights are easy to change)
- `background.js`: calls YouTube Data API v3 and caches results for 12 hours
- `content.js`: the on-page panel
- `options.html / options.js`: the settings page and the list of manual labels

## Quota

The free quota is 10,000 units per day. Analyzing a new channel uses about 3–4 units.

## License

[MIT](LICENSE)

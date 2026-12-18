// AI-BGM suspicion scoring (pure functions, no browser dependencies, testable on their own)
// Input: channel info + metadata for up to the 50 most recent uploads
// Output: a 0–100 suspicion score, a level, and every reason behind the score
//
// Note: these weights are rules of thumb, not a trained model.
// Treat the result as a "suspicious signal" only, never as proof.
//
// The keyword lists below deliberately include Chinese, Japanese and Korean terms
// so that channels in those languages are detected too.

export const SCORING_VERSION = 2; // bumped so cached results with old-language labels are recomputed

const AI_TOOL_RE = new RegExp(
  [
    '\\bsuno\\b', '\\budio\\b', '\\baiva\\b', '\\bmubert\\b', '\\bsoundraw\\b',
    '\\bboomy\\b', '\\bbeatoven\\b', '\\bstable audio\\b', '\\bmusicgen\\b',
    '\\bai[- ]?generated\\b', '\\bai[- ]?music\\b', '\\bai[- ]?composed\\b',
    '\\bmade (with|by|using) ai\\b', '\\bgenerated (with|by|using) ai\\b',
    '\\bcreated (with|by|using) ai\\b', '\\bwith the help of ai\\b',
    'AI ?生成', 'AI ?音乐', 'AI ?音樂', 'AI ?作曲', '人工智能生成', 'AI ?制作', 'AI ?製作',
  ].join('|'),
  'i'
);

const BGM_RE = new RegExp(
  [
    'lo-?fi', '\\bchill', '\\brelax', '\\bstudy', '\\bsleep', '\\bfocus', '\\bwork(ing)? music',
    '\\bcoffee', '\\bcafe', '\\bcafé', '\\bjazz', '\\bambient', '\\bmeditat', '\\byoga', '\\bspa\\b',
    '\\bpiano', '\\bbeats\\b', '\\bplaylist', '\\bbgm\\b', '\\bbackground music',
    '\\b\\d+\\s*(hours?|hrs?|h)\\b', '\\bno copyright', '\\bcopyright free', '\\broyalty[- ]free',
    '\\bvibes?\\b', '\\bmorning\\b', '\\brainy?\\b', '\\bnight\\b',
    '背景音乐', '背景音樂', '放松', '放鬆', '学习', '學習', '睡眠', '助眠', '轻音乐', '輕音樂', '纯音乐', '純音樂',
    '作業用', '勉強用', '睡眠用', 'リラックス', 'カフェ', '공부', '잠', '카페',
  ].join('|'),
  'i'
);

const CREDIT_RE = new RegExp(
  [
    '\\b(composed|produced|written|performed|arranged|mixed|mastered|recorded|played|sung) by\\b',
    '\\bcomposer\\b', '\\bproducer\\b', '\\bmusicians?:', '\\bvocals?\\s*[:：]', '\\bguitar\\s*[:：]',
    '\\bpiano\\s*[:：]', '\\bbass\\s*[:：]', '\\bdrums\\s*[:：]', '\\bsax(ophone)?\\s*[:：]',
    '\\bfeat\\.', '\\bfeaturing\\b', '\\blyrics by\\b', '\\bengineer(ed)?\\b',
    '作曲', '编曲', '編曲', '作词', '作詞', '混音', '母带', '母帶', '演奏', '演唱', '录音', '錄音',
  ].join('|'),
  'i'
);

const HUMAN_RE = new RegExp(
  [
    // Only count "live performance"-style uses of live, so "24/7 live radio" streams aren't treated as a human sign
    '\\blive (at|in|from|session|performance|version|concert)\\b', '[(\\[]live[)\\]]', '\\bconcert\\b', '\\btour\\b', '\\bbehind the scenes\\b', '\\bvlog\\b',
    '\\bstudio session\\b', '\\brehearsal\\b', '\\bofficial (music )?video\\b', '\\bcover\\b',
    '\\bmaking of\\b', '\\bjam session\\b', '\\bunplugged\\b', '\\bperformance\\b', '\\bq ?& ?a\\b',
    '现场', '現場', '演唱会', '演唱會', '巡演', '幕后', '幕後', '排练', '排練', '翻唱', 'ライブ',
  ].join('|'),
  'i'
);

export function parseISODuration(iso) {
  if (!iso || typeof iso !== 'string') return 0;
  const m = iso.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return 0;
  const [, d, h, min, s] = m.map((x) => (x ? Number(x) : 0));
  return d * 86400 + h * 3600 + min * 60 + s;
}

function tokenize(text) {
  const lower = text.toLowerCase().replace(/\d+/g, '#');
  const tokens = new Set();
  // Split Latin and similar scripts into words
  for (const w of lower.split(/[^\p{L}\p{N}#]+/u)) {
    if (!w) continue;
    if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(w)) {
      // CJK text has no spaces, so use character bigrams
      const chars = [...w];
      if (chars.length === 1) tokens.add(w);
      for (let i = 0; i < chars.length - 1; i++) tokens.add(chars[i] + chars[i + 1]);
    } else if (w.length > 1 || w === '#') {
      tokens.add(w);
    }
  }
  return tokens;
}

function jaccard(a, b) {
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

function avgPairwiseSimilarity(texts) {
  const sets = texts.map(tokenize);
  let sum = 0;
  let pairs = 0;
  for (let i = 0; i < sets.length; i++) {
    for (let j = i + 1; j < sets.length; j++) {
      sum += jaccard(sets[i], sets[j]);
      pairs++;
    }
  }
  return pairs ? sum / pairs : 0;
}

function share(items, pred) {
  if (!items.length) return 0;
  return items.filter(pred).length / items.length;
}

function pct(x) {
  return `${Math.round(x * 100)}%`;
}

function mostCommonShare(values) {
  if (!values.length) return 0;
  const counts = new Map();
  for (const v of values) counts.set(v, (counts.get(v) || 0) + 1);
  return Math.max(...counts.values()) / values.length;
}

/**
 * @param {object} channel  { id, title, description, publishedAt, videoCount }
 * @param {object[]} videos [{ id, title, description, publishedAt, duration (ISO) | durationSec,
 *                             commentCount (null means comments are disabled), containsSyntheticMedia }]
 * @param {Date} [now]
 */
export function scoreChannel(channel, videos, now = new Date()) {
  const vids = videos
    .map((v) => ({
      ...v,
      durationSec: v.durationSec ?? parseISODuration(v.duration),
      published: new Date(v.publishedAt),
      text: `${v.title || ''}\n${v.description || ''}`,
    }))
    .filter((v) => !Number.isNaN(v.published.getTime()))
    .sort((a, b) => b.published - a.published);

  const longs = vids.filter((v) => v.durationSec > 61); // exclude Shorts
  const signals = [];
  const add = (id, label, points, detail) => {
    if (points !== 0) signals.push({ id, label, points, detail });
  };

  if (vids.length < 5) {
    return {
      version: SCORING_VERSION,
      score: null,
      level: 'insufficient',
      levelLabel: 'Not enough data',
      sampleSize: vids.length,
      isBgmChannel: false,
      signals: [],
      note: 'This channel has fewer than 5 public videos, so it can\'t be judged.',
    };
  }

  // A. Self-declared or officially labeled AI use
  const disclosed = vids.filter((v) => v.containsSyntheticMedia === true || AI_TOOL_RE.test(v.text));
  const channelDisclosed = AI_TOOL_RE.test(`${channel.title || ''}\n${channel.description || ''}`);
  if (disclosed.length || channelDisclosed) {
    const flagged = vids.filter((v) => v.containsSyntheticMedia === true).length;
    const parts = [];
    if (channelDisclosed) parts.push('The channel description mentions an AI music tool');
    if (disclosed.length) parts.push(`${disclosed.length} video(s) mention an AI tool (e.g. Suno, Udio) in the title or description`);
    if (flagged) parts.push(`${flagged} video(s) carry YouTube's "altered or synthetic content" label`);
    add('disclosed', 'Openly says it uses AI', 35, parts.join('; '));
  }

  // B. Upload frequency
  const newest = vids[0].published;
  const oldest = vids[vids.length - 1].published;
  const spanDays = Math.max(1, (newest - oldest) / 86400000);
  const perWeek = ((vids.length - 1) / spanDays) * 7;
  const dayCounts = new Map();
  for (const v of vids) {
    const d = v.published.toISOString().slice(0, 10);
    dayCounts.set(d, (dayCounts.get(d) || 0) + 1);
  }
  const multiDays = [...dayCounts.values()].filter((c) => c >= 2).length;
  const freqDetail = `Last ${vids.length} videos average ${perWeek.toFixed(1)} uploads per week` +
    (multiDays ? `; ${multiDays} day(s) had 2 or more uploads` : '');
  if (perWeek >= 10) add('frequency', 'Extremely high upload rate', 20, freqDetail);
  else if (perWeek >= 5) add('frequency', 'Very high upload rate', 14, freqDetail);
  else if (perWeek >= 3) add('frequency', 'High upload rate', 7, freqDetail);

  // C. New channel + lots of videos
  const created = new Date(channel.publishedAt);
  const ageMonths = Number.isNaN(created.getTime()) ? null : Math.max(1, (now - created) / (30.44 * 86400000));
  const total = Number(channel.videoCount) || vids.length;
  if (ageMonths !== null) {
    const perMonth = total / ageMonths;
    const ageText = ageMonths < 12 ? `${Math.round(ageMonths)} months` : `${(ageMonths / 12).toFixed(1)} years`;
    if ((ageMonths < 18 && total >= 100) || perMonth >= 30) {
      add('volume', 'New channel with a huge catalog', 12, `Channel is about ${ageText} old and already has ${total} videos (about ${Math.round(perMonth)} per month)`);
    }
  }

  // D. Share of long compilations
  if (longs.length) {
    const longShare = share(longs, (v) => v.durationSec >= 45 * 60);
    if (longShare >= 0.5) add('compilations', 'Mostly hour-long compilations', 12, `${pct(longShare)} of videos are longer than 45 minutes`);
    else if (longShare >= 0.25) add('compilations', 'Many long compilations', 6, `${pct(longShare)} of videos are longer than 45 minutes`);
  }

  // E. BGM niche
  const bgmShare = share(longs.length ? longs : vids, (v) => BGM_RE.test(v.title || ''));
  const isBgmChannel = bgmShare >= 0.5;
  if (bgmShare >= 0.6) add('bgm', 'Typical BGM niche', 8, `${pct(bgmShare)} of titles contain keywords like lo-fi, study, sleep or relax`);

  // F. Templated titles
  const titleSim = avgPairwiseSimilarity(vids.slice(0, 50).map((v) => v.title || ''));
  if (titleSim >= 0.35) add('titles', 'Highly templated titles', 10, `Average similarity between titles is ${pct(titleSim)}`);
  else if (titleSim >= 0.22) add('titles', 'Somewhat templated titles', 5, `Average similarity between titles is ${pct(titleSim)}`);

  // G. Templated descriptions
  const descHeads = vids
    .map((v) => (v.description || '').toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().slice(0, 150))
    .filter((d) => d.length >= 30);
  if (descHeads.length >= 5) {
    const sameDesc = mostCommonShare(descHeads);
    if (sameDesc >= 0.6) add('descriptions', 'Nearly identical descriptions', 8, `${pct(sameDesc)} of video descriptions start the same way`);
    else if (sameDesc >= 0.3) add('descriptions', 'Many repeated descriptions', 4, `${pct(sameDesc)} of video descriptions start the same way`);
  }

  // H. Creator credits
  const creditShare = share(vids, (v) => CREDIT_RE.test(v.description || ''));
  if (creditShare === 0) add('credits', 'No creator credits', 10, 'No video description credits a composer, arranger, performer, etc.');
  else if (creditShare < 0.1) add('credits', 'Almost no creator credits', 10, `Only ${pct(creditShare)} of descriptions credit a composer, arranger, performer, etc.`);
  else if (creditShare < 0.3) add('credits', 'Few creator credits', 5, `Only ${pct(creditShare)} of descriptions credit a composer, arranger, performer, etc.`);
  else if (creditShare >= 0.5) add('credits', 'Creator credits are common', -8, `${pct(creditShare)} of descriptions credit a composer, arranger, performer, etc.`);

  // I. Signs of human activity
  const humanShare = share(vids, (v) => HUMAN_RE.test(v.title || ''));
  if (humanShare >= 0.15) add('human', 'Live, behind-the-scenes or other human content', -15, `${pct(humanShare)} of titles mention live shows, behind the scenes, covers, etc.`);
  else if (humanShare >= 0.05) add('human', 'Some human content', -8, `${pct(humanShare)} of titles mention live shows, behind the scenes, covers, etc.`);

  // J. Publishing times that look scripted
  const minuteOfDay = vids.map((v) => v.published.toISOString().slice(11, 16));
  const sameMinute = mostCommonShare(minuteOfDay);
  if (sameMinute >= 0.5) add('schedule', 'Publishing looks scripted', 8, `${pct(sameMinute)} of videos were published at the same minute of the day`);
  else if (sameMinute >= 0.3) add('schedule', 'Very fixed publishing time', 4, `${pct(sameMinute)} of videos were published at the same minute of the day`);

  // K. Comments disabled
  const known = vids.filter((v) => v.commentCount !== undefined);
  if (known.length >= 5) {
    const disabled = share(known, (v) => v.commentCount === null);
    if (disabled >= 0.5) add('comments', 'Comments mostly disabled', 5, `${pct(disabled)} of videos have comments turned off`);
  }

  // L. Empty channel description
  if ((channel.description || '').trim().length < 40) {
    add('about', 'Channel description almost empty', 4, 'No artist bio, background or links to other platforms');
  }

  const raw = signals.reduce((s, x) => s + x.points, 0);
  let score = Math.max(0, Math.min(100, raw));
  const isDisclosed = signals.some((s) => s.id === 'disclosed');
  // A channel that admits using AI isn't "disguising" it, but the content is AI, so the score is at least 80
  if (isDisclosed) score = Math.max(score, 80);
  let level, levelLabel;
  if (isDisclosed) [level, levelLabel] = ['high', 'Self-declared AI'];
  else if (score >= 60) [level, levelLabel] = ['high', 'Highly suspicious'];
  else if (score >= 35) [level, levelLabel] = ['medium', 'Somewhat suspicious'];
  else [level, levelLabel] = ['low', 'Not very suspicious'];

  signals.sort((a, b) => Math.abs(b.points) - Math.abs(a.points));

  return {
    version: SCORING_VERSION,
    score,
    level,
    levelLabel,
    sampleSize: vids.length,
    isBgmChannel,
    signals,
    note: isBgmChannel ? '' : 'This doesn\'t look like a BGM channel. The rules are designed for BGM channels, so this score is less meaningful.',
  };
}

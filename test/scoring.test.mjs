import { scoreChannel, parseISODuration } from '../scoring.js';
import assert from 'node:assert';

const now = new Date('2026-12-18T12:00:00Z');
assert.equal(parseISODuration('PT1H2M3S'), 3723);
assert.equal(parseISODuration('P1DT1S'), 86401);

// Simulated AI BGM channel: 2 uploads a day, 1-hour compilations, templated titles, identical descriptions, no credits, scheduled publishing
const moods = ['Rainy', 'Morning', 'Night', 'Cozy', 'Autumn', 'Winter'];
const aiVideos = Array.from({ length: 50 }, (_, i) => {
  const d = new Date(now - Math.floor(i / 2) * 86400000);
  d.setUTCHours(i % 2 ? 14 : 2, 0, 0, 0);
  return {
    title: `${moods[i % 6]} Lofi Jazz ☕ 1 Hour Relaxing Music for Study, Work & Sleep`,
    description: 'Relax and enjoy this chill lofi playlist. Subscribe for daily music! #lofi #chill #study',
    publishedAt: d.toISOString(),
    duration: 'PT1H2M',
    commentCount: null,
  };
});
const ai = scoreChannel(
  { title: 'Cozy Lofi Cafe', description: '', publishedAt: '2026-05-01T00:00:00Z', videoCount: 420 },
  aiVideos, now);

// Simulated human musician: 1 upload a week, with credits and live performances
const humanVideos = Array.from({ length: 30 }, (_, i) => ({
  title: [`Sunday Light (Live at Jazz Café)`, `New single "Harbour" - official music video`, `Behind the scenes: recording the album`, `Blue Hours`, `Piano sketch #${i}`][i % 5],
  description: `Composed and performed by Mia Chen.\nPiano: Mia Chen\nBass: Tom Reid\nMixed by Alex Wu. Tour dates on my website. Take ${i}`,
  publishedAt: new Date(now - i * 7.3 * 86400000 - i * 3700000).toISOString(),
  duration: `PT${3 + (i % 4)}M${10 + i}S`,
  commentCount: 12 + i,
}));
const human = scoreChannel(
  { title: 'Mia Chen', description: 'Jazz pianist and composer based in London. Albums on Bandcamp, tour dates at miachen.example.', publishedAt: '2016-03-01T00:00:00Z', videoCount: 140 },
  humanVideos, now);

// Channel that says it uses Suno
const disclosed = scoreChannel(
  { title: 'Dream Beats', description: 'All music created with Suno AI.', publishedAt: '2025-01-01T00:00:00Z', videoCount: 30 },
  humanVideos.slice(0, 8).map((v) => ({ ...v, description: 'Made with AI' })), now);

const few = scoreChannel({ title: 'x' }, humanVideos.slice(0, 3), now);

for (const [name, r] of [['AI channel', ai], ['Human', human], ['Self-declared AI', disclosed], ['Insufficient data', few]]) {
  console.log(`\n== ${name}: ${r.score} ${r.levelLabel} (bgm=${r.isBgmChannel})`);
  for (const s of r.signals) console.log(`  ${s.points > 0 ? '+' : ''}${s.points}  ${s.label} — ${s.detail}`);
  if (r.note) console.log('  note:', r.note);
}
assert.equal(ai.level, 'high');
assert.equal(human.level, 'low');
assert.ok(disclosed.signals.some((s) => s.id === 'disclosed'));
assert.equal(few.level, 'insufficient');
console.log('\nall assertions passed');

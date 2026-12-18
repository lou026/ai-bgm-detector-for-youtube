// Background: calls YouTube Data API v3, fetches the channel and its recent uploads, and passes them to scoring.js
import { scoreChannel, SCORING_VERSION } from './scoring.js';

const API = 'https://www.googleapis.com/youtube/v3';
const CACHE_HOURS = 12;

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === 'install') {
    const { apiKey } = await chrome.storage.local.get('apiKey');
    if (!apiKey) chrome.runtime.openOptionsPage();
  }
});

class ApiError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

async function getKey() {
  const { apiKey } = await chrome.storage.local.get('apiKey');
  if (!apiKey) throw new ApiError('NO_KEY', 'No YouTube API key set yet');
  return apiKey;
}

async function api(path, params, key) {
  const url = new URL(`${API}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set('key', key);
  // fetch can hang forever when Google is unreachable, so add a 15-second timeout
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  let res;
  try {
    res = await fetch(url, { signal: ctrl.signal });
  } catch (e) {
    throw new ApiError(
      'NETWORK',
      e.name === 'AbortError'
        ? 'Couldn\'t reach www.googleapis.com within 15 seconds. Check your network; if Google is blocked where you are, route your browser through a proxy.'
        : `Couldn't reach www.googleapis.com (${e.message}). Check your network or proxy settings.`
    );
  } finally {
    clearTimeout(timer);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason = body?.error?.errors?.[0]?.reason || '';
    if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
      throw new ApiError('QUOTA', 'Today\'s API quota is used up. It resets automatically tomorrow.');
    }
    if (reason === 'keyInvalid' || res.status === 400 && /API key/i.test(body?.error?.message || '')) {
      throw new ApiError('BAD_KEY', 'The API key is invalid. Please check it on the settings page.');
    }
    if (reason === 'accessNotConfigured' || reason === 'SERVICE_DISABLED') {
      throw new ApiError('BAD_KEY', 'YouTube Data API v3 isn\'t enabled for this key\'s project yet.');
    }
    throw new ApiError('API', body?.error?.message || `Request failed (${res.status})`);
  }
  return body;
}

async function cacheGet(key) {
  const { [key]: hit } = await chrome.storage.local.get(key);
  if (hit && Date.now() - hit.t < CACHE_HOURS * 3600000) return hit.v;
  return null;
}

async function cacheSet(key, v) {
  await chrome.storage.local.set({ [key]: { t: Date.now(), v } });
}

// Resolve whatever the page gives us (video ID, @handle, channel ID, legacy username) into a channel ID
async function resolveChannelId(ref, key) {
  if (ref.channelId) return ref.channelId;

  const cacheKey = `ref:${JSON.stringify(ref)}`;
  const cached = await cacheGet(cacheKey);
  if (cached) return cached;

  let id = null;
  if (ref.videoId) {
    const r = await api('videos', { part: 'snippet', id: ref.videoId }, key);
    id = r.items?.[0]?.snippet?.channelId;
  } else if (ref.handle) {
    const r = await api('channels', { part: 'id', forHandle: ref.handle }, key);
    id = r.items?.[0]?.id;
  } else if (ref.username) {
    const r = await api('channels', { part: 'id', forUsername: ref.username }, key);
    id = r.items?.[0]?.id;
  }
  if (!id) throw new ApiError('NOT_FOUND', 'Channel not found');
  await cacheSet(cacheKey, id);
  return id;
}

async function analyzeChannel(channelId, key, force) {
  const cacheKey = `ch:${channelId}`;
  if (!force) {
    const cached = await cacheGet(cacheKey);
    if (cached && cached.result?.version === SCORING_VERSION) return cached;
  }

  const ch = await api('channels', { part: 'snippet,statistics,contentDetails', id: channelId }, key);
  const c = ch.items?.[0];
  if (!c) throw new ApiError('NOT_FOUND', 'Channel not found');

  const uploads = c.contentDetails?.relatedPlaylists?.uploads;
  let videos = [];
  if (uploads) {
    const pl = await api('playlistItems', { part: 'contentDetails', playlistId: uploads, maxResults: 50 }, key)
      .catch((e) => (e.code === 'API' ? { items: [] } : Promise.reject(e))); // this returns 404 when there are no public videos
    const ids = (pl.items || []).map((i) => i.contentDetails.videoId).filter(Boolean);
    if (ids.length) {
      const vr = await api('videos', { part: 'snippet,contentDetails,statistics,status', id: ids.join(',') }, key);
      videos = (vr.items || []).map((v) => ({
        id: v.id,
        title: v.snippet?.title,
        description: v.snippet?.description,
        publishedAt: v.snippet?.publishedAt,
        duration: v.contentDetails?.duration,
        // the API omits commentCount when comments are disabled
        commentCount: v.statistics ? (v.statistics.commentCount !== undefined ? Number(v.statistics.commentCount) : null) : undefined,
        containsSyntheticMedia: v.status?.containsSyntheticMedia,
      }));
    }
  }

  const channel = {
    id: c.id,
    title: c.snippet?.title,
    description: c.snippet?.description,
    publishedAt: c.snippet?.publishedAt,
    videoCount: c.statistics?.videoCount,
    thumbnail: c.snippet?.thumbnails?.default?.url,
  };

  const out = { channel, result: scoreChannel(channel, videos), analyzedAt: Date.now() };
  await cacheSet(cacheKey, out);
  return out;
}

async function handle(msg) {
  switch (msg.type) {
    case 'analyze': {
      const key = await getKey();
      const channelId = await resolveChannelId(msg.ref, key);
      const data = await analyzeChannel(channelId, key, msg.force);
      const { labels = {} } = await chrome.storage.local.get('labels');
      return { ...data, label: labels[channelId]?.label || null };
    }
    case 'setLabel': {
      const { labels = {} } = await chrome.storage.local.get('labels');
      if (msg.label) {
        labels[msg.channelId] = {
          label: msg.label,
          title: msg.title,
          score: msg.score,
          signals: msg.signals,
          at: new Date().toISOString(),
        };
      } else {
        delete labels[msg.channelId];
      }
      await chrome.storage.local.set({ labels });
      return { ok: true };
    }
    case 'testKey': {
      // Check the key against YouTube's official channel (costs 1 quota unit)
      await api('channels', { part: 'id', id: 'UCBR8-60-B28hp2BmDPdntcQ' }, msg.key);
      return { ok: true };
    }
    case 'openOptions': {
      await chrome.runtime.openOptionsPage();
      return { ok: true };
    }
    case 'clearCache': {
      const all = await chrome.storage.local.get(null);
      const keys = Object.keys(all).filter((k) => k.startsWith('ch:') || k.startsWith('ref:'));
      await chrome.storage.local.remove(keys);
      return { removed: keys.length };
    }
    default:
      throw new ApiError('UNKNOWN', `Unknown request: ${msg.type}`);
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  handle(msg)
    .then((data) => sendResponse({ ok: true, data }))
    .catch((e) => sendResponse({ ok: false, code: e.code || 'ERROR', error: e.message || String(e) }));
  return true; // reply asynchronously
});

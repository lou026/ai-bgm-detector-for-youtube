// Shows the AI-BGM suspicion panel in the bottom-right corner of YouTube pages
(() => {
  const HOST_ID = 'ai-bgm-detector-host';
  let currentKey = null;
  let lastData = null;
  let collapsed = false;

  try {
    collapsed = localStorage.getItem('aiBgmCollapsed') === '1';
  } catch (_) {}

  // ---------- Identify the current page ----------
  function pageRef() {
    const { pathname, search } = location;
    if (pathname === '/watch') {
      const v = new URLSearchParams(search).get('v');
      return v ? { videoId: v } : null;
    }
    let m = pathname.match(/^\/shorts\/([\w-]{6,})/);
    if (m) return { videoId: m[1] };
    m = pathname.match(/^\/channel\/(UC[\w-]{20,})/);
    if (m) return { channelId: m[1] };
    m = pathname.match(/^\/@([^/]+)/);
    if (m) return { handle: '@' + decodeURIComponent(m[1]) };
    m = pathname.match(/^\/user\/([^/]+)/);
    if (m) return { username: decodeURIComponent(m[1]) };
    m = pathname.match(/^\/c\/([^/]+)/);
    if (m) {
      // The API can't look up legacy /c/ URLs, so find the channel ID in the page
      const meta = document.querySelector('meta[itemprop="identifier"], meta[itemprop="channelId"]');
      if (meta?.content?.startsWith('UC')) return { channelId: meta.content };
      const canon = document.querySelector('link[rel="canonical"]')?.href?.match(/\/channel\/(UC[\w-]+)/);
      if (canon) return { channelId: canon[1] };
    }
    return null;
  }

  // ---------- Panel ----------
  const CSS = `
    :host { all: initial; }
    .wrap {
      --bg: #ffffff; --fg: #0f0f0f; --muted: #606060; --line: #e5e5e5; --chip: #f2f2f2;
      --high: #d93025; --medium: #e37400; --low: #188038; --neg: #188038; --pos: #b3261e;
      position: fixed; right: 16px; bottom: 16px; z-index: 2147483000;
      width: 320px; max-width: calc(100vw - 32px);
      font: 13px/1.45 "Roboto", system-ui, sans-serif;
      color: var(--fg); background: var(--bg);
      border: 1px solid var(--line); border-radius: 12px;
      box-shadow: 0 4px 24px rgba(0,0,0,.18);
      overflow: hidden;
    }
    .wrap.dark {
      --bg: #212121; --fg: #f1f1f1; --muted: #aaaaaa; --line: #3a3a3a; --chip: #303030;
      --high: #f28b82; --medium: #fbbc04; --low: #81c995; --neg: #81c995; --pos: #f28b82;
    }
    .head { display: flex; align-items: center; gap: 8px; padding: 10px 12px; cursor: pointer; user-select: none; }
    .title { font-weight: 600; flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .badge { font-weight: 700; font-variant-numeric: tabular-nums; padding: 2px 8px; border-radius: 999px; background: var(--chip); }
    .badge.high { color: var(--high); } .badge.medium { color: var(--medium); } .badge.low { color: var(--low); }
    .x { border: 0; background: none; color: var(--muted); font-size: 16px; line-height: 1; cursor: pointer; padding: 2px 4px; border-radius: 6px; }
    .x:hover { background: var(--chip); }
    .body { padding: 0 12px 12px; border-top: 1px solid var(--line); max-height: 60vh; overflow: auto; }
    .collapsed .body { display: none; }
    .score { display: flex; align-items: baseline; gap: 8px; margin: 12px 0 6px; }
    .num { font-size: 32px; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1; }
    .num.high { color: var(--high); } .num.medium { color: var(--medium); } .num.low { color: var(--low); }
    .lvl { font-weight: 600; }
    .bar { height: 6px; border-radius: 3px; background: var(--chip); overflow: hidden; }
    .bar i { display: block; height: 100%; border-radius: 3px; }
    .bar i.high { background: var(--high); } .bar i.medium { background: var(--medium); } .bar i.low { background: var(--low); }
    .meta { color: var(--muted); font-size: 12px; margin: 6px 0 10px; }
    ul { list-style: none; margin: 0; padding: 0; }
    li { display: grid; grid-template-columns: 38px 1fr; gap: 8px; padding: 7px 0; border-top: 1px solid var(--line); }
    li:first-child { border-top: 0; }
    .pts { font-weight: 700; font-variant-numeric: tabular-nums; text-align: right; }
    .pts.pos { color: var(--pos); } .pts.neg { color: var(--neg); }
    .lab { font-weight: 600; }
    .det { color: var(--muted); font-size: 12px; }
    .note { background: var(--chip); border-radius: 8px; padding: 8px 10px; margin: 10px 0 0; font-size: 12px; color: var(--muted); }
    .actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
    .btn { border: 1px solid var(--line); background: var(--bg); color: var(--fg); border-radius: 999px; padding: 5px 10px; font: inherit; font-size: 12px; cursor: pointer; }
    .btn:hover { background: var(--chip); }
    .btn.on { background: var(--fg); color: var(--bg); border-color: var(--fg); }
    .err { margin: 12px 0 0; }
    .spin { color: var(--muted); padding: 12px 0 0; }
    a { color: inherit; }
  `;

  function ensureHost() {
    let host = document.getElementById(HOST_ID);
    if (!host) {
      host = document.createElement('div');
      host.id = HOST_ID;
      const root = host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = CSS;
      root.appendChild(style);
      const wrap = document.createElement('div');
      wrap.className = 'wrap';
      root.appendChild(wrap);
      document.documentElement.appendChild(host);
    }
    const wrap = host.shadowRoot.querySelector('.wrap');
    wrap.classList.toggle('dark', document.documentElement.hasAttribute('dark'));
    wrap.classList.toggle('collapsed', collapsed);
    return wrap;
  }

  function removeHost() {
    document.getElementById(HOST_ID)?.remove();
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function header(wrap, titleText, badge) {
    const head = el('div', 'head');
    head.appendChild(el('span', 'title', titleText));
    if (badge) head.appendChild(badge);
    const x = el('button', 'x', '×');
    x.title = 'Close (reappears when you navigate to another page)';
    x.addEventListener('click', (e) => {
      e.stopPropagation();
      removeHost();
    });
    head.appendChild(x);
    head.addEventListener('click', () => {
      collapsed = !collapsed;
      try { localStorage.setItem('aiBgmCollapsed', collapsed ? '1' : '0'); } catch (_) {}
      wrap.classList.toggle('collapsed', collapsed);
    });
    return head;
  }

  function renderLoading() {
    const wrap = ensureHost();
    wrap.replaceChildren(header(wrap, 'AI-BGM Detector'), (() => {
      const b = el('div', 'body');
      b.appendChild(el('div', 'spin', 'Analyzing channel…'));
      return b;
    })());
  }

  function renderError(res) {
    const wrap = ensureHost();
    const body = el('div', 'body');
    const note = el('div', 'note err', res.error || 'Something went wrong');
    body.appendChild(note);
    const actions = el('div', 'actions');
    if (res.code === 'NO_KEY' || res.code === 'BAD_KEY') {
      const b = el('button', 'btn', 'Open settings');
      b.addEventListener('click', () => chrome.runtime.sendMessage({ type: 'openOptions' }).catch(() => {}));
      actions.appendChild(b);
    } else {
      const b = el('button', 'btn', 'Retry');
      b.addEventListener('click', () => run(true));
      actions.appendChild(b);
    }
    body.appendChild(actions);
    wrap.replaceChildren(header(wrap, 'AI-BGM Detector'), body);
    wrap.classList.remove('collapsed');
  }

  function renderResult(data) {
    lastData = data;
    const { channel, result, label } = data;
    const wrap = ensureHost();
    const lvl = result.level;

    const badge = el('span', `badge ${lvl}`, result.score === null ? '—' : String(result.score));
    const body = el('div', 'body');

    if (result.score === null) {
      body.appendChild(el('div', 'note', result.note));
    } else {
      const score = el('div', 'score');
      score.appendChild(el('span', `num ${lvl}`, String(result.score)));
      score.appendChild(el('span', 'lvl', `/ 100 · ${result.levelLabel}`));
      body.appendChild(score);
      const bar = el('div', 'bar');
      const fill = el('i', lvl);
      fill.style.width = `${Math.max(2, result.score)}%`;
      bar.appendChild(fill);
      body.appendChild(bar);
      const when = new Date(data.analyzedAt).toLocaleString();
      body.appendChild(el('div', 'meta', `Based on public data from the last ${result.sampleSize} videos · analyzed ${when}`));

      const ul = el('ul');
      for (const s of result.signals) {
        const li = el('li');
        li.appendChild(el('span', `pts ${s.points > 0 ? 'pos' : 'neg'}`, (s.points > 0 ? '+' : '') + s.points));
        const txt = el('div');
        txt.appendChild(el('div', 'lab', s.label));
        txt.appendChild(el('div', 'det', s.detail));
        li.appendChild(txt);
        ul.appendChild(li);
      }
      if (!result.signals.length) ul.appendChild(el('li', '', 'No clear suspicious signals found'));
      body.appendChild(ul);
      if (result.note) body.appendChild(el('div', 'note', result.note));
      body.appendChild(el('div', 'note', 'This is a rule-of-thumb score based on channel behavior. It\'s a hint, not proof, so please don\'t accuse anyone based on it alone.'));
    }

    // Manual labels, used to build up your own test set
    const actions = el('div', 'actions');
    const mk = (text, value) => {
      const b = el('button', `btn${label === value ? ' on' : ''}`, text);
      b.addEventListener('click', async () => {
        const next = label === value ? null : value;
        await chrome.runtime.sendMessage({
          type: 'setLabel', channelId: channel.id, label: next, title: channel.title,
          score: result.score, signals: result.signals.map((s) => s.id),
        });
        renderResult({ ...data, label: next });
      });
      return b;
    };
    actions.appendChild(mk('I\'m sure it\'s AI', 'ai'));
    actions.appendChild(mk('I\'m sure it\'s human', 'human'));
    const re = el('button', 'btn', 'Re-analyze');
    re.addEventListener('click', () => run(true));
    actions.appendChild(re);
    body.appendChild(actions);

    wrap.replaceChildren(header(wrap, channel.title || 'AI-BGM Detector', badge), body);
  }

  // ---------- Main flow ----------
  async function run(force = false) {
    const ref = pageRef();
    if (!ref) {
      currentKey = null;
      removeHost();
      return;
    }
    const key = JSON.stringify(ref);
    if (!force && key === currentKey) return;
    currentKey = key;

    // When switching videos within the same channel, show the last result first to avoid flicker
    if (!force && lastData && ref.channelId === lastData.channel.id) {
      renderResult(lastData);
    } else {
      renderLoading();
    }

    let res;
    try {
      res = await chrome.runtime.sendMessage({ type: 'analyze', ref, force });
    } catch (e) {
      res = { ok: false, error: 'The extension was updated. Please reload the page.' };
    }
    if (currentKey !== key) return; // the user has already navigated elsewhere
    if (res?.ok) renderResult(res.data);
    else renderError(res || {});
  }

  let timer = null;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => run(false), 400);
  };

  // YouTube is a single-page app, so switching videos doesn't reload the page
  document.addEventListener('yt-navigate-finish', schedule);
  window.addEventListener('popstate', schedule);
  schedule();

  // Follow YouTube's dark mode
  new MutationObserver(() => {
    const host = document.getElementById(HOST_ID);
    host?.shadowRoot.querySelector('.wrap')?.classList.toggle('dark', document.documentElement.hasAttribute('dark'));
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['dark'] });
})();

const $ = (id) => document.getElementById(id);

function status(id, text, kind) {
  const el = $(id);
  el.textContent = text;
  el.className = `status ${kind || ''}`;
}

async function init() {
  const { apiKey = '' } = await chrome.storage.local.get('apiKey');
  $('key').value = apiKey;
  if (apiKey) {
    status('keyStatus', 'Key saved.', 'ok');
    showDirectTest(apiKey);
  }
  renderLabels();
}

$('save').addEventListener('click', async () => {
  const key = $('key').value.trim();
  if (!key) return status('keyStatus', 'Please paste a key first.', 'bad');
  // Save first, so a failed test doesn't stop the key from being used
  await chrome.storage.local.set({ apiKey: key });
  $('save').disabled = true;
  status('keyStatus', 'Key saved. Testing the connection to YouTube (up to 20 seconds)…');
  let res;
  try {
    res = await Promise.race([
      chrome.runtime.sendMessage({ type: 'testKey', key }),
      new Promise((resolve) => setTimeout(() => resolve({ ok: false, error: 'No response after 20 seconds. Check your network or proxy, or reload the extension and try again.' }), 20000)),
    ]);
  } catch (e) {
    res = { ok: false, error: `The extension background didn't respond (${e.message}). Go to chrome://extensions, click this extension's reload button, and try again.` };
  }
  $('save').disabled = false;
  if (res?.ok) {
    status('keyStatus', 'It works! Open any YouTube video or channel to try it.', 'ok');
  } else {
    status('keyStatus', `Key saved, but the test failed: ${res?.error || 'unknown error'}`, 'bad');
  }
  showDirectTest(key);
});

// Let the user open the API URL directly in a tab, bypassing the extension, to see where the problem is
function showDirectTest(key) {
  const a = $('directTest');
  a.href = `https://www.googleapis.com/youtube/v3/channels?part=id&id=UCBR8-60-B28hp2BmDPdntcQ&key=${encodeURIComponent(key)}`;
  a.parentElement.hidden = false;
}

async function renderLabels() {
  const { labels = {} } = await chrome.storage.local.get('labels');
  const table = $('labels');
  table.replaceChildren();
  const entries = Object.entries(labels).sort((a, b) => (b[1].at || '').localeCompare(a[1].at || ''));
  if (!entries.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.className = 'empty';
    td.textContent = 'No labels yet.';
    tr.appendChild(td);
    table.appendChild(tr);
    return;
  }

  // Simple stat: with 50 as the cutoff, how often the score agrees with your labels
  const scored = entries.filter(([, v]) => typeof v.score === 'number');
  const agree = scored.filter(([, v]) => (v.score >= 50) === (v.label === 'ai')).length;
  if (scored.length) {
    status('labelStatus', `${entries.length} label(s). Using 50 as the cutoff, the score matched your judgment ${agree}/${scored.length} (${Math.round((agree / scored.length) * 100)}%).`);
  }

  const head = document.createElement('tr');
  for (const h of ['Channel', 'Your verdict', 'Score then', 'Labeled on']) {
    const th = document.createElement('th');
    th.textContent = h;
    head.appendChild(th);
  }
  table.appendChild(head);
  for (const [id, v] of entries) {
    const tr = document.createElement('tr');
    const a = document.createElement('a');
    a.href = `https://www.youtube.com/channel/${id}`;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = v.title || id;
    const cells = [a, v.label === 'ai' ? 'AI' : 'Human', v.score ?? '—', v.at ? new Date(v.at).toLocaleDateString() : ''];
    cells.forEach((c, i) => {
      const td = document.createElement('td');
      if (i === 2) td.className = 'num';
      if (c instanceof Node) td.appendChild(c);
      else td.textContent = String(c);
      tr.appendChild(td);
    });
    table.appendChild(tr);
  }
}

$('export').addEventListener('click', async () => {
  const { labels = {} } = await chrome.storage.local.get('labels');
  const blob = new Blob([JSON.stringify(labels, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ai-bgm-labels-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$('clearCache').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: 'clearCache' });
  status('labelStatus', res?.ok ? `Cleared ${res.data.removed} cached entries.` : 'Failed to clear cache', res?.ok ? 'ok' : 'bad');
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.labels) renderLabels();
});

init();

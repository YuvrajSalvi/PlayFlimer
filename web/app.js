/* PlayFlimer — configurable streaming front-end for the MovieBox REST API */
(() => {
  const DEFAULT_CONFIG = {
    appName: 'PlayFlimer',
    packageName: 'com.playflimer.app',
    version: '1.0.0',
    apiBase: 'https://playflimer-api.vercel.app',
    themeColor: '#0b0f1a',
    accentColor: '#e50914',
  };
  const LS_CFG = 'playflimer.config';
  const LS_WATCH = 'playflimer.watchlist';

  let cfg = { ...DEFAULT_CONFIG };
  let hosted = false; // true when served by app.py (has /api/config)
  let tab = 'home';
  let homeItems = [];
  let detail = null;
  let seasons = [];
  let streams = [];
  let captions = [];
  let pageState = { movies: 1, tv: 1 };
  let searchTimer = null;

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const getWatchlist = () => {
    try { return JSON.parse(localStorage.getItem(LS_WATCH) || '[]'); } catch { return []; }
  };
  const saveWatchlist = (list) => localStorage.setItem(LS_WATCH, JSON.stringify(list));
  const isSaved = (id) => getWatchlist().some((x) => String(x.subject_id) === String(id));

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { t.hidden = true; }, 3200);
  }

  function applyConfig() {
    document.title = cfg.appName;
    $('#brandName').textContent = cfg.appName;
    $('#heroTitle').textContent = cfg.appName;
    $('#footerIdentity').textContent = `${cfg.appName} · ${cfg.packageName}`;
    if (cfg.themeColor) {
      document.documentElement.style.setProperty('--bg', cfg.themeColor);
      $('meta[name="theme-color"]')?.setAttribute('content', cfg.themeColor);
    }
    if (cfg.accentColor) document.documentElement.style.setProperty('--accent', cfg.accentColor);
    $('#cfgAppName').value = cfg.appName;
    $('#cfgPackageName').value = cfg.packageName;
    $('#cfgApiBase').value = cfg.apiBase;
    try { localStorage.setItem(LS_CFG, JSON.stringify(cfg)); } catch {}
  }

  function setStatus(text, ok = false) {
    const bar = $('#statusBar');
    if (!text) { bar.hidden = true; return; }
    bar.textContent = text;
    bar.className = 'status-bar' + (ok ? ' ok' : '');
    bar.hidden = false;
  }

  async function api(path, opts = {}) {
    const base = hosted ? '/api/moviebox' : String(cfg.apiBase || '').replace(/\/+$/, '');
    if (!base) throw new Error('Set a MovieBox API base URL in Settings first.');
    const url = base + path;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeout || 25000);
    try {
      const res = await fetch(url, { ...opts, signal: ctrl.signal });
      const raw = await res.text();
      let data;
      try { data = JSON.parse(raw); } catch { data = { detail: raw.slice(0, 300) }; }
      if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`);
      return data;
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('Request timed out');
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  async function init() {
    try {
      const res = await fetch('/api/config');
      if (res.ok) {
        hosted = true;
        cfg = { ...cfg, ...(await res.json()) };
      }
    } catch {}
    if (!hosted) {
      try { cfg = { ...cfg, ...JSON.parse(localStorage.getItem(LS_CFG) || '{}') }; } catch {}
    }
    applyConfig();
    await loadHome();
    if (hosted) testConnection(true);
  }

  async function testConnection(silent = false) {
    try {
      const data = await api('/home', { timeout: 15000 });
      setStatus('Connected to MovieBox API. Note: upstream may rate-limit or block stream extraction.', true);
      if (!silent) {
        $('#testOutput').hidden = false;
        $('#testOutput').textContent = `OK — received ${Object.keys(data || {}).length} home sections from ${hosted ? 'PlayFlimer proxy' : (cfg.apiBase || 'API')}`;
      }
    } catch (e) {
      setStatus(`API not ready: ${e.message}. Open Settings to configure the MovieBox API base URL.`);
      if (!silent) {
        $('#testOutput').hidden = false;
        $('#testOutput').textContent = `Failed: ${e.message}`;
      }
    }
  }

  function cardHtml(item, idx = 0) {
    const id = item.subject_id || item.id || '';
    const title = item.title || 'Untitled';
    const year = item.year || (item.release_date || '').slice(0, 4) || '';
    const rating = item.rating ?? item.imdb_rating;
    const cover = item.cover || item.poster || '';
    const saved = isSaved(id);
    const art = cover
      ? `<img class="poster" src="${esc(cover)}" alt="${esc(title)}" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='grid'">`
      : '';
    return `<article class="card" data-id="${esc(id)}" data-idx="${idx}" data-title="${esc(title)}" data-cover="${esc(cover)}" data-year="${esc(year)}" data-rating="${esc(rating ?? '')}">
      ${art}<div class="no-poster" ${cover ? 'style="display:none"' : ''}>${esc(title)}</div>
      <button class="fav ${saved ? 'saved' : ''}" data-fav="${esc(id)}" title="Save to watchlist">${saved ? '♥' : '♡'}</button>
      <div class="info"><div class="title">${esc(title)}</div><div class="meta"><span>${esc(year)}</span>${rating ? `<span class="rating">★ ${esc(rating)}</span>` : ''}</div></div>
    </article>`;
  }

  function bindCards(container) {
    container.querySelectorAll('.card').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-fav]')) return;
        openDetail(el.dataset.id, {
          title: el.dataset.title,
          cover: el.dataset.cover,
          year: el.dataset.year,
          rating: el.dataset.rating,
        });
      });
    });
    container.querySelectorAll('[data-fav]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.dataset.fav;
        const list = getWatchlist();
        const pos = list.findIndex((x) => String(x.subject_id) === String(id));
        if (pos >= 0) list.splice(pos, 1);
        else {
          const card = btn.closest('.card');
          list.push({ subject_id: id, title: card.dataset.title, cover: card.dataset.cover, year: card.dataset.year, rating: card.dataset.rating });
        }
        saveWatchlist(list);
        btn.classList.toggle('saved', pos < 0);
        btn.textContent = pos < 0 ? '♥' : '♡';
        if (tab === 'watchlist') renderWatchlist();
      });
    });
  }

  function switchView(name) {
    tab = name;
    $$('.view').forEach((v) => { v.hidden = true; });
    const map = {
      home: '#homeView', movies: '#moviesView', tv: '#tvView',
      search: '#searchView', watchlist: '#watchlistView',
    };
    $(map[name] || '#homeView').hidden = false;
    $$('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    $('#suggestions').hidden = true;
    if (name === 'watchlist') renderWatchlist();
  }

  async function loadHome() {
    try {
      const [movies, series] = await Promise.all([
        api('/movies?page=1&per_page=12').catch(() => ({ items: [] })),
        api('/tv-series?page=1&per_page=12').catch(() => ({ items: [] })),
      ]);
      const m = movies.items || [];
      const s = series.items || [];
      homeItems = [...m, ...s];
      $('#homeMovies').innerHTML = m.map(cardHtml).join('') || '<p class="empty">No movies returned.</p>';
      $('#homeSeries').innerHTML = s.map(cardHtml).join('') || '<p class="empty">No series returned.</p>';
      bindCards($('#homeMovies'));
      bindCards($('#homeSeries'));
      const hero = homeItems[0];
      if (hero) {
        $('#heroTag').textContent = 'Featured';
        $('#heroTitle').textContent = hero.title || cfg.appName;
        $('#heroMeta').textContent = [hero.year, hero.rating ? `★ ${hero.rating}` : ''].filter(Boolean).join('  ·  ');
        $('#heroDesc').textContent = '';
        $('#hero').querySelector('.hero-bg')?.remove();
        if (hero.cover) {
          const img = document.createElement('img');
          img.className = 'hero-bg'; img.src = hero.cover; img.alt = '';
          $('#hero').prepend(img);
        }
        $('#heroWatch').onclick = () => openDetail(hero.subject_id, hero);
        $('#heroDetails').onclick = () => openDetail(hero.subject_id, hero);
      }
    } catch (e) {
      setStatus(`Could not load catalog: ${e.message}`);
    }
  }

  async function loadCatalog(kind) {
    const isMovies = kind === 'movies';
    const grid = isMovies ? $('#moviesGrid') : $('#tvGrid');
    const page = pageState[kind];
    grid.innerHTML = '<div class="loading">Loading…</div>';
    try {
      const data = await api(`/${isMovies ? 'movies' : 'tv-series'}?page=${page}&per_page=24`);
      const items = data.items || [];
      grid.innerHTML = items.map(cardHtml).join('') || '<p class="empty">Nothing found.</p>';
      bindCards(grid);
      $(isMovies ? '#moviesCount' : '#tvCount').textContent = data.total ? `${data.total} titles` : '';
      $(isMovies ? '#moviesPage' : '#tvPage').textContent = `Page ${page}`;
    } catch (e) {
      grid.innerHTML = `<p class="empty">${esc(e.message)}</p>`;
    }
  }

  async function search(q) {
    if (!q.trim()) { switchView('home'); return; }
    switchView('search');
    $('#searchHeading').textContent = `Results for “${q}”`;
    $('#searchGrid').innerHTML = '<div class="loading">Searching…</div>';
    try {
      const data = await api(`/search?q=${encodeURIComponent(q)}&page=1&per_page=30`);
      const items = data.results || [];
      $('#searchGrid').innerHTML = items.map(cardHtml).join('') || '<p class="empty">No results found.</p>';
      bindCards($('#searchGrid'));
    } catch (e) {
      $('#searchGrid').innerHTML = `<p class="empty">${esc(e.message)}</p>`;
    }
  }

  function renderWatchlist() {
    const list = getWatchlist();
    $('#watchlistCount').textContent = list.length ? `${list.length} saved` : '';
    $('#watchlistEmpty').hidden = list.length > 0;
    $('#watchlistGrid').innerHTML = list.map(cardHtml).join('');
    bindCards($('#watchlistGrid'));
  }

  async function openDetail(id, hint = {}) {
    if (!id) return;
    detail = { subject_id: id, ...hint, type: 'Movie' };
    seasons = []; streams = []; captions = [];
    $('#detailBody').innerHTML = '<div class="loading">Loading details…</div>';
    openModal('detailModal');
    try {
      const d = await api(`/detail/${encodeURIComponent(id)}`);
      detail = { ...detail, ...d };
    } catch (e) {
      // Keep using search/catalog hint if detail endpoint fails.
    }
    renderDetail();
    try {
      const ep = await api(`/episodes/${encodeURIComponent(id)}`);
      seasons = ep.seasons || [];
    } catch {}
    renderDetail();
    if (detail.type !== 'Series' && !seasons.length) await loadStreams(0, 0);
  }

  function renderDetail() {
    const d = detail;
    if (!d) return;
    const saved = isSaved(d.subject_id);
    const tags = [d.type, d.year || (d.release_date || '').slice(0, 4), d.duration, d.country, d.language, d.imdb_rating ? `★ ${d.imdb_rating}` : '', ...(String(d.genre || '').split(/[,|]/).map((x) => x.trim()).filter(Boolean))].filter(Boolean);
    $('#detailBody').innerHTML = `
      <div class="detail-hero">
        ${d.cover ? `<img class="detail-poster" src="${esc(d.cover)}" alt="">` : ''}
        <div class="detail-info">
          <span class="pill">${esc(d.type || 'Title')}</span>
          <h2>${esc(d.title || 'Untitled')}</h2>
          <div class="tags">${tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
          <p class="muted">${esc(d.description || 'No description available.')}</p>
          <div class="detail-actions">
            ${seasons.length
              ? `<button class="btn primary" id="detailPlayEp">▶ Watch S1 E1</button>`
              : `<button class="btn primary" id="detailPlay">▶ Watch</button>`}
            <button class="btn ghost" id="detailFav">${saved ? '♥ In watchlist' : '♡ Add to watchlist'}</button>
          </div>
        </div>
      </div>
      ${seasons.length ? `<div class="season-bar"><strong>Episodes</strong><label class="muted">Season <select id="seasonSelect">${seasons.map((s) => `<option value="${esc(s.season)}">Season ${esc(s.season)} (${esc(s.episode_count)} eps)</option>`).join('')}</select></label></div><div class="episodes" id="episodeGrid"></div>` : ''}
      <div class="section-head"><h2>Available Streams</h2><button class="link-btn" id="refreshStreams">Refresh ↻</button></div>
      <div class="streams" id="streamList">${streams.length ? streamRows() : '<p class="muted">Choose an episode or press Watch to resolve streams.</p>'}</div>
    `;
    $('#detailPlay')?.addEventListener('click', () => loadStreams(0, 0));
    $('#detailPlayEp')?.addEventListener('click', () => loadStreams(seasons[0].season, 1));
    $('#refreshStreams')?.addEventListener('click', () => loadStreams(currentSeason(), currentEpisode()));
    $('#detailFav')?.addEventListener('click', () => {
      const list = getWatchlist();
      const pos = list.findIndex((x) => String(x.subject_id) === String(d.subject_id));
      if (pos >= 0) list.splice(pos, 1);
      else list.push({ subject_id: d.subject_id, title: d.title, cover: d.cover, year: (d.release_date || '').slice(0, 4), rating: d.imdb_rating });
      saveWatchlist(list);
      renderDetail();
      if (tab === 'watchlist') renderWatchlist();
    });
    if (seasons.length) {
      const renderEpisodes = () => {
        const s = seasons.find((x) => Number(x.season) === currentSeason()) || seasons[0];
        const count = Math.min(Number(s.episode_count) || 1, 200);
        $('#episodeGrid').innerHTML = Array.from({ length: count }, (_, i) => `<button class="ep-btn ${i === 0 ? 'active' : ''}" data-ep="${i + 1}">Episode ${i + 1}</button>`).join('');
        $$('#episodeGrid .ep-btn').forEach((b) => b.addEventListener('click', () => {
          $$('#episodeGrid .ep-btn').forEach((x) => x.classList.remove('active'));
          b.classList.add('active');
          loadStreams(currentSeason(), Number(b.dataset.ep));
        }));
      };
      $('#seasonSelect').addEventListener('change', renderEpisodes);
      renderEpisodes();
    }
    bindStreamRows();
  }

  const currentSeason = () => Number($('#seasonSelect')?.value || (seasons[0]?.season ?? 0));
  const currentEpisode = () => Number($('#episodeGrid .ep-btn.active')?.dataset.ep || 0);

  function streamRows() {
    return streams.map((s, i) => `<div class="stream-row">
      <div><strong>${esc(s.quality || 'Stream')}</strong> <span class="tag">${esc(s.format || 'MP4')}</span>
        <div class="muted">${esc(s.source || '')}${s.size_mb ? ` · ${esc(s.size_mb)} MB` : ''}${s.codec ? ` · ${esc(s.codec)}` : ''}</div></div>
      <button class="btn primary small" data-stream="${i}">▶ Play</button>
    </div>`).join('');
  }

  function bindStreamRows() {
    $$('#streamList [data-stream]').forEach((b) => b.addEventListener('click', () => openPlayer(streams[Number(b.dataset.stream)])));
  }

  async function loadStreams(se, ep) {
    const list = $('#streamList');
    if (list) list.innerHTML = '<div class="loading">Resolving streams…</div>';
    try {
      const url = `/api/stream/${encodeURIComponent(detail.subject_id)}?se=${se}&ep=${ep}`;
      const data = await api(url);
      streams = data.streams || [];
    } catch (e) {
      streams = [];
      if (list) list.innerHTML = `<p class="empty">${esc(e.message)}</p>`;
      return;
    }
    if (list) list.innerHTML = streams.length ? streamRows() : '<p class="empty">No streams returned — the upstream MovieBox API may be blocking requests right now.</p>';
    bindStreamRows();
    if (se || ep) {
      try {
        const cap = await api(`/api/stream/${encodeURIComponent(detail.subject_id)}/captions?se=${se}&ep=${ep}`);
        captions = cap.captions || [];
      } catch { captions = []; }
    }
  }

  async function openPlayer(stream) {
    if (!stream) return;
    $('#playerTitle').textContent = detail?.title || 'PlayFlimer';
    $('#playerSub').textContent = [stream.quality, stream.format, stream.source].filter(Boolean).join(' · ');
    $('#qualitySelect').innerHTML = streams.map((s, i) => `<option value="${i}" ${s.url === stream.url ? 'selected' : ''}>${esc(s.quality || 'Stream')} (${esc(s.format || 'MP4')})</option>`).join('');
    $('#captionSelect').innerHTML = `<option value="">Off</option>` + captions.map((c, i) => `<option value="${i}">${esc(c.language || c.lang_name || `Track ${i + 1}`)}</option>`).join('');
    $('#openStream').href = stream.url;
    const video = $('#video');
    video.pause();
    video.innerHTML = '';
    video.src = stream.url;
    $('#playerNote').textContent = stream.format === 'DASH'
      ? 'DASH/adaptive streams need a DASH-capable player; use “Open stream ↗” with an external player (e.g. VLC) if native playback fails.'
      : 'If playback is blocked by the CDN, try another quality or open the raw stream in an external player.';
    openModal('playerModal');
    video.play().catch(() => {});
  }

  function openModal(id) { $('#' + id).hidden = false; }
  function closeModal(id) {
    $('#' + id).hidden = true;
    if (id === 'playerModal') { const v = $('#video'); v.pause(); v.removeAttribute('src'); v.load(); }
  }

  async function saveSettings() {
    cfg.appName = $('#cfgAppName').value.trim() || DEFAULT_CONFIG.appName;
    cfg.packageName = $('#cfgPackageName').value.trim() || DEFAULT_CONFIG.packageName;
    cfg.apiBase = $('#cfgApiBase').value.trim();
    if (hosted) {
      try {
        const res = await fetch('/api/config', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ appName: cfg.appName, packageName: cfg.packageName, apiBase: cfg.apiBase }),
        });
        if (res.ok) cfg = { ...cfg, ...(await res.json()) };
      } catch (e) { toast(`Could not persist to server: ${e.message}`); }
    }
    applyConfig();
    toast('Settings saved');
    testConnection();
    if (!hosted) loadHome();
  }

  // Event wiring
  $$('.nav-btn').forEach((b) => b.addEventListener('click', () => {
    switchView(b.dataset.tab);
    if (b.dataset.tab === 'movies' || b.dataset.tab === 'tv') loadCatalog(b.dataset.tab);
  }));
  $('#brandBtn').addEventListener('click', () => switchView('home'));
  $$('[data-goto]').forEach((b) => b.addEventListener('click', () => {
    switchView(b.dataset.goto);
    loadCatalog(b.dataset.goto);
  }));
  $('#settingsBtn').addEventListener('click', () => openModal('settingsModal'));
  $('#footerSettings').addEventListener('click', () => openModal('settingsModal'));
  $$('[data-close]').forEach((b) => b.addEventListener('click', () => closeModal(b.dataset.close)));
  $$('.modal-backdrop').forEach((m) => m.addEventListener('click', (e) => { if (e.target === m) closeModal(m.id); }));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $$('.modal-backdrop').forEach((m) => closeModal(m.id)); });

  $('#moviesPrev').onclick = () => { if (pageState.movies > 1) { pageState.movies--; loadCatalog('movies'); } };
  $('#moviesNext').onclick = () => { pageState.movies++; loadCatalog('movies'); };
  $('#tvPrev').onclick = () => { if (pageState.tv > 1) { pageState.tv--; loadCatalog('tv'); } };
  $('#tvNext').onclick = () => { pageState.tv++; loadCatalog('tv'); };

  $('#searchInput').addEventListener('input', (e) => {
    const q = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => search(q), 350);
    if (!hosted) { $('#suggestions').hidden = true; return; }
    if (q.length < 2) { $('#suggestions').hidden = true; return; }
    api(`/search/suggest?q=${encodeURIComponent(q)}`).then((d) => {
      const items = (d.suggestions || []).slice(0, 6);
      const box = $('#suggestions');
      box.innerHTML = items.map((s) => `<button data-s="${esc(s.title)}">${esc(s.title)}</button>`).join('');
      box.hidden = !items.length;
      box.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
        $('#searchInput').value = b.dataset.s;
        box.hidden = true;
        search(b.dataset.s);
      }));
    }).catch(() => { $('#suggestions').hidden = true; });
  });
  $('#searchInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') search(e.target.value); });

  $('#qualitySelect').addEventListener('change', (e) => openPlayer(streams[Number(e.target.value)]));
  $('#captionSelect').addEventListener('change', (e) => {
    const v = $('#video');
    v.querySelectorAll('track').forEach((t) => t.remove());
    const cap = captions[Number(e.target.value)];
    if (!cap?.url) return;
    const track = document.createElement('track');
    track.kind = 'subtitles'; track.label = cap.language || cap.lang_name || 'Subtitles';
    track.srclang = cap.language || 'en'; track.src = cap.url; track.default = true;
    v.appendChild(track);
    v.textTracks[0].mode = 'showing';
  });

  $('#saveSettings').addEventListener('click', saveSettings);
  $('#testApi').addEventListener('click', () => testConnection(false));

  init();
})();

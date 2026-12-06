// Token Launch Radar — board, live set and detail views over window.RADAR.
// No framework, no fetch, no network: the dataset arrives as data.js.
(function () {
  'use strict';
  var R = window.RADAR;
  var metaLine = document.getElementById('meta-line');
  if (!R || !Array.isArray(R.rows)) {
    metaLine.textContent = 'No dataset: run main.ts first so data.js is written beside this page.';
    return;
  }

  var state = { view: 'board', q: '', category: '', chain: '', watchlist: false, sortKey: 'rank', sortDir: 1, detail: null };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function usd(n) {
    if (n == null) return '—';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + n;
  }
  function usdFull(n) {
    return n == null ? '—' : '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function pct(v) {
    if (v == null) return '<span class="pslug">n/a</span>';
    var cls = v > 0 ? 'pos' : v < 0 ? 'neg' : '';
    return '<span class="' + cls + '">' + (v > 0 ? '+' : '') + v.toFixed(1) + '%</span>';
  }
  function age(v) {
    if (v == null) return '—';
    if (v >= 730) return (v / 365).toFixed(1) + ' yrs';
    return v + ' days';
  }
  function chainsText(chains) {
    if (!chains || chains.length === 0) return '—';
    if (chains.length <= 2) return esc(chains.join(', '));
    return esc(chains[0] + ', ' + chains[1]) + ' <span class="pslug">+' + (chains.length - 2) + '</span>';
  }

  // Header and model strip.
  document.getElementById('model-version').textContent = '· model ' + R.model_version;
  metaLine.textContent =
    'Snapshot as of ' + R.as_of + ' · ' + R.watchlist_size + ' on the watchlist · ' +
    R.board_size + ' ranked (' + R.early_size + ' early finds below the ' + usd(R.floor_usd) + ' floor) · ' +
    'global median multiple ' + R.global_multiple.toFixed(3) + 'x';
  document.getElementById('source-line').textContent = 'Data: ' + R.source + ' (sealed snapshot, as of ' + R.as_of + ').';

  // Filter options, from the board itself.
  var catSel = document.getElementById('f-category');
  var chainSel = document.getElementById('f-chain');
  var cats = {}, chains = {};
  R.rows.forEach(function (r) {
    if (r.category) cats[r.category] = true;
    (r.chains || []).forEach(function (c) { chains[c] = true; });
  });
  Object.keys(cats).sort().forEach(function (c) {
    var o = document.createElement('option'); o.value = c; o.textContent = c; catSel.appendChild(o);
  });
  Object.keys(chains).sort().forEach(function (c) {
    var o = document.createElement('option'); o.value = c; o.textContent = c; chainSel.appendChild(o);
  });

  function sortValue(r, key) {
    if (key === 'category_multiple') return r.model.category_multiple;
    if (key === 'age_days') return r.age_days == null ? -1 : r.age_days;
    if (key === 'change_7d') return r.change_7d == null ? -9999 : r.change_7d;
    return r[key];
  }

  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    var rows = R.rows.filter(function (r) {
      if (state.watchlist && !r.in_watchlist) return false;
      if (state.category && r.category !== state.category) return false;
      if (state.chain && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    rows.sort(function (a, b) {
      var va = sortValue(a, state.sortKey), vb = sortValue(b, state.sortKey);
      if (va < vb) return -1 * state.sortDir;
      if (va > vb) return 1 * state.sortDir;
      return a.rank - b.rank;
    });
    return rows;
  }

  var boardBody = document.getElementById('board-body');
  function renderBoard() {
    var rows = visibleRows();
    document.getElementById('row-count').textContent = 'Showing ' + rows.length + ' of ' + R.rows.length + ' protocols';
    boardBody.innerHTML = rows.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '">' +
        '<td class="num">' + r.rank + '</td>' +
        '<td><span class="pname">' + esc(r.name) + '</span>' +
        (r.in_watchlist ? '<span class="badge">Watchlist</span>' : '') +
        '<br><span class="pslug">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td class="chains">' + chainsText(r.chains) + '</td>' +
        '<td class="num">' + usd(r.tvl_usd) + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num">' + age(r.age_days) + '</td>' +
        '<td class="num">' + r.model.category_multiple.toFixed(2) + 'x</td>' +
        '<td class="num implied">' + usd(r.implied_value_usd) + '</td></tr>';
    }).join('');
    Array.prototype.forEach.call(document.querySelectorAll('#board th.sortable'), function (th) {
      var key = th.getAttribute('data-sort');
      var arrow = key === state.sortKey ? (state.sortDir === 1 ? ' ↑' : ' ↓') : '';
      th.innerHTML = th.textContent.replace(/ [↑↓]$/, '') + (arrow ? '<span class="arrow">' + arrow + '</span>' : '');
    });
  }

  var liveBody = document.getElementById('live-body');
  function renderLive() {
    liveBody.innerHTML = R.live.map(function (r) {
      var ratio = r.mcap_usd != null && r.tvl_usd > 0 ? (r.mcap_usd / r.tvl_usd).toFixed(2) + 'x' : '—';
      return '<tr><td><span class="pname">' + esc(r.name) + '</span><br><span class="pslug">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td class="chains">' + chainsText(r.chains) + '</td>' +
        '<td class="num">' + usd(r.tvl_usd) + '</td>' +
        '<td class="num">' + usd(r.mcap_usd) + '</td>' +
        '<td class="num">' + ratio + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td></tr>';
    }).join('');
  }

  var detail = document.getElementById('detail');
  function openDetail(slug) {
    var r = null;
    R.rows.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) return;
    state.detail = slug;
    var peers;
    if (r.model.category_peers === 0) {
      peers = 'global median, no traded peers in this category';
    } else if (r.model.category_peers < 4) {
      peers = 'shrunk toward the global median from only ' + r.model.category_peers + ' traded ' +
        esc(r.category || '') + ' peer' + (r.model.category_peers === 1 ? '' : 's');
    } else {
      peers = 'median of ' + r.model.category_peers + ' traded ' + esc(r.category || '') + ' protocols';
    }
    detail.innerHTML =
      '<button class="back-btn" id="back-btn" type="button">&larr; Back to the board</button>' +
      '<h2>' + esc(r.name) + (r.in_watchlist ? '<span class="badge">Watchlist</span>' : '') + '</h2>' +
      '<p class="sub">' + esc(r.slug) + ' · rank ' + r.rank + ' of ' + R.board_size + ' · records no token in the snapshot</p>' +
      '<div class="facts">' +
      '<div class="fact"><b>Category</b><span>' + esc(r.category || '—') + '</span></div>' +
      '<div class="fact"><b>Chains</b><span>' + esc((r.chains || []).join(', ') || '—') + '</span></div>' +
      '<div class="fact"><b>TVL</b><span>' + usdFull(r.tvl_usd) + '</span></div>' +
      '<div class="fact"><b>7-day TVL change</b><span>' + (r.change_7d == null ? 'not reported' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(2) + '%') + '</span></div>' +
      '<div class="fact"><b>Tracked since</b><span>' + esc(r.listed_at || 'not reported') + '</span></div>' +
      '<div class="fact"><b>Age with no token</b><span>' + age(r.age_days) + '</span></div>' +
      '</div>' +
      '<div class="calc"><h3>How the implied value is built</h3><p>' +
      'TVL ' + usdFull(r.tvl_usd) +
      '<br>&times; category ' + r.model.category_multiple.toFixed(4) + 'x (' + peers + ')' +
      '<br>&times; growth ' + r.model.growth_multiplier.toFixed(4) + 'x' +
      '<br>&times; maturity ' + r.model.maturity_multiplier.toFixed(4) + 'x' +
      '<br>&times; breadth ' + r.model.breadth_multiplier.toFixed(4) + 'x' +
      '<br>= <span class="result">' + usdFull(r.implied_value_usd) + '</span></p></div>' +
      '<div class="farm"><h3>Farm plan</h3><ol>' +
      r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') +
      '</ol></div>';
    document.getElementById('board-wrap').classList.add('hidden');
    document.getElementById('live-wrap').classList.add('hidden');
    document.getElementById('controls').classList.add('hidden');
    detail.classList.remove('hidden');
    document.getElementById('back-btn').addEventListener('click', closeDetail);
    window.scrollTo(0, 0);
  }
  function closeDetail() {
    state.detail = null;
    detail.classList.add('hidden');
    document.getElementById('controls').classList.remove('hidden');
    showView();
  }

  function showView() {
    var board = state.view === 'board';
    document.getElementById('board-wrap').classList.toggle('hidden', !board);
    document.getElementById('live-wrap').classList.toggle('hidden', board);
    document.getElementById('view-board').classList.toggle('active', board);
    document.getElementById('view-live').classList.toggle('active', !board);
  }

  document.getElementById('q').addEventListener('input', function (e) { state.q = e.target.value; renderBoard(); });
  catSel.addEventListener('change', function (e) { state.category = e.target.value; renderBoard(); });
  chainSel.addEventListener('change', function (e) { state.chain = e.target.value; renderBoard(); });
  document.getElementById('f-watchlist').addEventListener('change', function (e) { state.watchlist = e.target.checked; renderBoard(); });
  Array.prototype.forEach.call(document.querySelectorAll('#board th.sortable'), function (th) {
    th.addEventListener('click', function () {
      var key = th.getAttribute('data-sort');
      if (state.sortKey === key) state.sortDir = -state.sortDir;
      else { state.sortKey = key; state.sortDir = key === 'rank' || key === 'name' || key === 'category' ? 1 : -1; }
      renderBoard();
    });
  });
  boardBody.addEventListener('click', function (e) {
    var tr = e.target.closest ? e.target.closest('tr[data-slug]') : null;
    if (tr) openDetail(tr.getAttribute('data-slug'));
  });
  document.getElementById('view-board').addEventListener('click', function () { state.view = 'board'; if (state.detail) closeDetail(); else showView(); });
  document.getElementById('view-live').addEventListener('click', function () { state.view = 'live'; if (state.detail) closeDetail(); else showView(); });

  // Deep links: ?category=<name>, ?chain=<name>, ?q=<text>, ?watchlist=1
  // pre-apply a filter, and ?detail=<slug> opens that protocol's page.
  var params = new URLSearchParams(location.search);
  if (params.get('category')) { state.category = params.get('category'); catSel.value = state.category; }
  if (params.get('chain')) { state.chain = params.get('chain'); chainSel.value = state.chain; }
  if (params.get('q')) { state.q = params.get('q'); document.getElementById('q').value = state.q; }
  if (params.get('watchlist') === '1') { state.watchlist = true; document.getElementById('f-watchlist').checked = true; }

  renderBoard();
  renderLive();
  if (params.get('detail')) openDetail(params.get('detail'));
})();

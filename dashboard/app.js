// Token Launch Radar — the board, the detail view and the trading view.
// Plain script over window.RADAR_DATA (written by main.ts as data.js beside
// this folder). No fetch, no framework, no network.
(function () {
  'use strict';

  var D = window.RADAR_DATA;
  var stamp = document.getElementById('stamp');
  if (!D || !D.rows) {
    stamp.textContent = 'No dataset found: run main.ts so data.js is written beside this page.';
    return;
  }

  var $ = function (id) { return document.getElementById(id); };
  var rows = D.rows;
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });

  var params = new URLSearchParams(location.search);
  var state = {
    view: 'board',
    q: params.get('q') || '',
    category: params.get('category') || '',
    chain: params.get('chain') || '',
    watchlist: params.get('watchlist') === '1',
    sortKey: 'rank',
    sortDir: 1,
    detail: params.get('detail') || null,
  };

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
    return n == null ? '—' : '$' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function pct(v) {
    if (v == null) return '<span class="na">n/a</span>';
    var cls = v > 0 ? 'pos' : v < 0 ? 'neg' : '';
    return '<span class="' + cls + '">' + (v > 0 ? '+' : '') + v.toFixed(1) + '%</span>';
  }
  function ageText(days) {
    if (days >= 365) return (days / 365).toFixed(1) + ' yrs';
    return days + ' d';
  }
  function mult(x) { return '×' + Number(x).toFixed(3); }

  stamp.textContent =
    'Snapshot as of ' + D.as_of + ' · ' + D.protocols_scanned + ' protocols scanned · ' +
    rows.length + ' ranked · ' + D.watchlist_size + ' watchlist · median multiple ×' +
    Number(D.global_median_multiple).toFixed(3) + ' from ' + D.token_peers + ' traded peers';
  $('src').textContent =
    'Source: one sealed DefiLlama snapshot dated ' + D.as_of + ', floor ' + usdFull(D.floor_usd) +
    ' for the watchlist. This page runs fully offline; its data was written by the radar program at build time.';

  // ----- filter option lists -------------------------------------------------
  var cats = {}, chains = {};
  rows.forEach(function (r) {
    if (r.category) cats[r.category] = 1;
    (r.chains || []).forEach(function (c) { chains[c] = 1; });
  });
  function fillSelect(el, names, current) {
    names.sort().forEach(function (name) {
      var o = document.createElement('option');
      o.value = name;
      o.textContent = name;
      el.appendChild(o);
    });
    el.value = current || '';
  }
  fillSelect($('fcat'), Object.keys(cats), state.category);
  fillSelect($('fchain'), Object.keys(chains), state.chain);
  $('q').value = state.q;
  $('fwl').checked = state.watchlist;

  // ----- URL sync --------------------------------------------------------------
  function syncUrl() {
    var p = new URLSearchParams();
    if (state.detail) p.set('detail', state.detail);
    else {
      if (state.q) p.set('q', state.q);
      if (state.category) p.set('category', state.category);
      if (state.chain) p.set('chain', state.chain);
      if (state.watchlist) p.set('watchlist', '1');
    }
    var s = p.toString();
    history.replaceState(null, '', s ? '?' + s : location.pathname);
  }

  // ----- board -------------------------------------------------------------------
  function visible() {
    var q = state.q.trim().toLowerCase();
    return rows.filter(function (r) {
      if (state.watchlist && !r.in_watchlist) return false;
      if (state.category && r.category !== state.category) return false;
      if (state.chain && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
      return true;
    });
  }

  function sorted(list) {
    var k = state.sortKey, dir = state.sortDir;
    return list.slice().sort(function (a, b) {
      var x = a[k], y = b[k];
      if (x == null && y == null) return a.rank - b.rank;
      if (x == null) return 1;
      if (y == null) return -1;
      if (typeof x === 'string') return dir * (x < y ? -1 : x > y ? 1 : a.rank - b.rank);
      return dir * (x - y) || a.rank - b.rank;
    });
  }

  function chainChips(list) {
    return (list || []).map(function (c) {
      return '<a class="chip" href="?chain=' + encodeURIComponent(c) + '">' + esc(c) + '</a>';
    }).join('');
  }

  function renderBoard() {
    var list = sorted(visible());
    $('shown').textContent = list.length + ' of ' + rows.length + ' protocols';
    $('rows').innerHTML = list.map(function (r) {
      return '<tr>' +
        '<td class="rank">' + r.rank + '</td>' +
        '<td class="pname"><a href="?detail=' + encodeURIComponent(r.slug) + '" data-detail="' + esc(r.slug) + '">' +
          esc(r.name) + '</a>' +
          (r.in_watchlist ? '<span class="badge">WATCHLIST</span>' : '') +
          '<span class="slug">' + esc(r.slug) + '</span></td>' +
        '<td>' + (r.category
          ? '<a class="catlink" href="?category=' + encodeURIComponent(r.category) + '">' + esc(r.category) + '</a>'
          : '<span class="na">—</span>') + '</td>' +
        '<td>' + chainChips(r.chains) + '</td>' +
        '<td class="money">' + usd(r.tvl_usd) + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num">' + ageText(r.age_days) + '</td>' +
        '<td class="num">' + mult(r.category_multiple) + '</td>' +
        '<td class="imp">' + usd(r.implied_value_usd) + '</td>' +
        '</tr>';
    }).join('');
    document.querySelectorAll('#board thead th.sort').forEach(function (th) {
      var label = th.getAttribute('data-label') || th.textContent;
      th.setAttribute('data-label', label);
      th.textContent = label + (state.sortKey === th.getAttribute('data-k')
        ? (state.sortDir === 1 ? ' ↑' : ' ↓') : '');
    });
  }

  // ----- detail ------------------------------------------------------------------
  function renderDetail(slug) {
    var r = bySlug[slug];
    var el = $('detail');
    if (!r) { closeDetail(); return; }
    var check = Math.round(r.tvl_usd * r.category_multiple * r.growth_multiplier * r.maturity_multiplier * r.breadth_multiplier);
    var fig = function (k, v) { return '<div class="fig"><span class="k">' + k + '</span><span class="v">' + v + '</span></div>'; };
    el.innerHTML =
      '<button type="button" class="back" id="back">← Back to the board</button>' +
      '<h2>' + esc(r.name) + (r.in_watchlist ? '<span class="badge">WATCHLIST</span>' : '') + '</h2>' +
      '<p class="dsub">' + esc(r.slug) + ' · ' + esc(r.category || 'Uncategorized') + ' · rank #' + r.rank +
        ' of ' + rows.length + ' · records no token in the snapshot</p>' +
      '<div class="figs">' +
        fig('TVL', usdFull(r.tvl_usd)) +
        fig('Implied value', usdFull(r.implied_value_usd)) +
        fig('7d TVL change', r.change_7d == null ? 'n/a' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') +
        fig('Age, no token recorded', ageText(r.age_days) + ' (' + r.age_days + ' days)') +
        fig('Listed at', r.listed_at || 'not reported') +
        fig('Chains', (r.chains || []).length ? esc(r.chains.join(', ')) : '—') +
      '</div>' +
      '<div class="calc"><h3>The calculation, auditable line by line</h3><table>' +
        '<tr><td>TVL</td><td>' + usdFull(r.tvl_usd) + '</td></tr>' +
        '<tr><td>Category multiple (' + esc(r.category || 'Uncategorized') + ', ' + r.category_peers + ' traded peers)</td><td>' + mult(r.category_multiple) + '</td></tr>' +
        '<tr><td>Growth multiplier (7d change)</td><td>' + mult(r.growth_multiplier) + '</td></tr>' +
        '<tr><td>Maturity multiplier (age)</td><td>' + mult(r.maturity_multiplier) + '</td></tr>' +
        '<tr><td>Breadth multiplier (chains)</td><td>' + mult(r.breadth_multiplier) + '</td></tr>' +
        '<tr class="total"><td>Implied value</td><td>' + usdFull(r.implied_value_usd) + '</td></tr>' +
      '</table>' +
      '<p class="note">Recomputing from the rounded factors above gives ' + usdFull(check) +
        ' — any one-dollar difference is rounding in the printed factors.</p></div>' +
      '<div class="steps"><h3>Farm plan — ' + r.farm_steps.length + ' steps</h3><ol>' +
        r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') +
      '</ol></div>';
    el.classList.remove('hidden');
    $('boardwrap').classList.add('hidden');
    $('bar').classList.add('hidden');
    $('back').addEventListener('click', closeDetail);
    window.scrollTo(0, 0);
  }

  function closeDetail() {
    state.detail = null;
    $('detail').classList.add('hidden');
    $('detail').innerHTML = '';
    if (state.view === 'board') {
      $('boardwrap').classList.remove('hidden');
      $('bar').classList.remove('hidden');
    }
    syncUrl();
  }

  function openDetail(slug) {
    state.detail = slug;
    renderDetail(slug);
    syncUrl();
  }

  // ----- trading view ---------------------------------------------------------------
  function renderLive() {
    $('liverows').innerHTML = (D.trading || []).map(function (t) {
      return '<tr>' +
        '<td class="pname">' + esc(t.name) + '<span class="slug">' + esc(t.slug) + '</span></td>' +
        '<td class="mono">' + esc(t.symbol || '—') + '</td>' +
        '<td>' + esc(t.category || '—') + '</td>' +
        '<td>' + chainChips(t.chains) + '</td>' +
        '<td class="money">' + usd(t.tvl_usd) + '</td>' +
        '<td class="money">' + usd(t.mcap_usd) + '</td>' +
        '<td class="num">' + mult(t.mcap_to_tvl) + '</td>' +
        '<td class="num">' + pct(t.change_7d) + '</td>' +
        '</tr>';
    }).join('');
  }

  function setView(view) {
    state.view = view;
    $('tab-board').classList.toggle('on', view === 'board');
    $('tab-live').classList.toggle('on', view === 'live');
    $('livewrap').classList.toggle('hidden', view !== 'live');
    $('boardwrap').classList.toggle('hidden', view !== 'board' || !!state.detail);
    $('bar').classList.toggle('hidden', view !== 'board' || !!state.detail);
  }

  // ----- events -----------------------------------------------------------------------
  $('q').addEventListener('input', function () { state.q = this.value; renderBoard(); syncUrl(); });
  $('fcat').addEventListener('change', function () { state.category = this.value; renderBoard(); syncUrl(); });
  $('fchain').addEventListener('change', function () { state.chain = this.value; renderBoard(); syncUrl(); });
  $('fwl').addEventListener('change', function () { state.watchlist = this.checked; renderBoard(); syncUrl(); });
  document.querySelectorAll('#board thead th.sort').forEach(function (th) {
    th.addEventListener('click', function () {
      var k = th.getAttribute('data-k');
      if (state.sortKey === k) state.sortDir = -state.sortDir;
      else { state.sortKey = k; state.sortDir = k === 'name' || k === 'category' ? 1 : -1; }
      renderBoard();
    });
  });
  document.addEventListener('click', function (ev) {
    var a = ev.target.closest ? ev.target.closest('a[data-detail]') : null;
    if (a) { ev.preventDefault(); openDetail(a.getAttribute('data-detail')); }
  });
  $('tab-board').addEventListener('click', function () { setView('board'); });
  $('tab-live').addEventListener('click', function () { setView('live'); });

  renderBoard();
  renderLive();
  if (state.detail && bySlug[state.detail]) renderDetail(state.detail);
  else state.detail = null;
  setView('board');
  if (state.detail) renderDetail(state.detail);
  syncUrl();
})();

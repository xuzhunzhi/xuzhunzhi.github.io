(function () {
  if (window.__straycatSearchMounted) return;
  window.__straycatSearchMounted = true;

  var TYPE_LABELS = {
    post: '文章',
    dynamic: '动态',
    anime: '番剧',
    album: '相册'
  };

  var indexData = null;
  var loadingPromise = null;
  var modalEl = null;
  var inputEl = null;
  var listEl = null;
  var countEl = null;
  var filterBtns = [];
  var activeType = 'all';
  var activeIdx = 0;
  var currentResults = [];
  var isOpen = false;

  function escHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function escReg(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function highlightText(text, terms) {
    var safe = escHtml(text || '');
    if (!terms.length) return safe;
    var pat = new RegExp('(' + terms.map(escReg).join('|') + ')', 'gi');
    return safe.replace(pat, '<mark>$1</mark>');
  }

  function buildSnippet(item, terms) {
    var source = item.body || item.excerpt || '';
    if (!terms.length) return item.excerpt || source.slice(0, 120);
    var lower = source.toLowerCase();
    var pos = -1;
    for (var i = 0; i < terms.length; i++) {
      var idx = lower.indexOf(terms[i].toLowerCase());
      if (idx !== -1 && (pos === -1 || idx < pos)) pos = idx;
    }
    if (pos === -1) return item.excerpt || source.slice(0, 120);
    var start = Math.max(0, pos - 36);
    var end = Math.min(source.length, pos + 96);
    return (start > 0 ? '…' : '') + source.slice(start, end) + (end < source.length ? '…' : '');
  }

  function fetchIndex() {
    if (indexData) return Promise.resolve(indexData);
    if (loadingPromise) return loadingPromise;
    var url = (window.StraycatSearch && window.StraycatSearch.indexUrl) || '/search.json';
    loadingPromise = fetch(url, { credentials: 'same-origin' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (data) {
        indexData = Array.isArray(data) ? data : [];
        return indexData;
      })
      .catch(function () {
        loadingPromise = null;
        return [];
      });
    return loadingPromise;
  }

  function ensureModal() {
    if (modalEl) return;
    modalEl = document.createElement('div');
    modalEl.className = 'search-modal';
    modalEl.id = 'searchModal';
    modalEl.setAttribute('role', 'dialog');
    modalEl.setAttribute('aria-modal', 'true');
    modalEl.setAttribute('aria-label', '站内搜索');
    modalEl.innerHTML =
      '<div class="search-panel">' +
        '<div class="search-head">' +
          '<svg class="search-head-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
          '<input class="search-input" id="searchInput" type="search" autocomplete="off" spellcheck="false" placeholder="搜索文章、动态、番剧、相册…" />' +
          '<button type="button" class="search-esc" id="searchCloseBtn" aria-label="关闭搜索">ESC</button>' +
        '</div>' +
        '<div class="search-filters" role="tablist" aria-label="搜索范围">' +
          '<button type="button" class="search-filter is-active" data-type="all">全部</button>' +
          '<button type="button" class="search-filter" data-type="post">文章</button>' +
          '<button type="button" class="search-filter" data-type="dynamic">动态</button>' +
          '<button type="button" class="search-filter" data-type="anime">番剧</button>' +
          '<button type="button" class="search-filter" data-type="album">相册</button>' +
        '</div>' +
        '<div class="search-list" id="searchList"></div>' +
        '<div class="search-foot">' +
          '<span class="search-hints"><kbd>↑</kbd><kbd>↓</kbd> 选择 · <kbd>Enter</kbd> 打开 · <kbd>Esc</kbd> 关闭</span>' +
          '<span class="search-count" id="searchCount"></span>' +
        '</div>' +
      '</div>';

    document.body.appendChild(modalEl);
    inputEl = modalEl.querySelector('#searchInput');
    listEl = modalEl.querySelector('#searchList');
    countEl = modalEl.querySelector('#searchCount');
    filterBtns = Array.prototype.slice.call(modalEl.querySelectorAll('.search-filter'));

    modalEl.addEventListener('click', function (e) {
      if (e.target === modalEl) closeSearch();
    });
    modalEl.querySelector('#searchCloseBtn').addEventListener('click', closeSearch);

    filterBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        activeType = btn.getAttribute('data-type') || 'all';
        filterBtns.forEach(function (b) {
          b.classList.toggle('is-active', b === btn);
        });
        activeIdx = 0;
        renderResults();
        if (inputEl) inputEl.focus();
      });
    });

    inputEl.addEventListener('input', function () {
      activeIdx = 0;
      renderResults();
    });

    inputEl.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeSearch();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (currentResults.length) {
          activeIdx = (activeIdx + 1) % currentResults.length;
          updateActiveRow();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (currentResults.length) {
          activeIdx = (activeIdx - 1 + currentResults.length) % currentResults.length;
          updateActiveRow();
        }
      } else if (e.key === 'Enter') {
        if (currentResults[activeIdx]) {
          e.preventDefault();
          openItem(currentResults[activeIdx]);
        }
      }
    });

    document.addEventListener('keydown', function (e) {
      if (isOpen && e.key === 'Escape') {
        e.preventDefault();
        closeSearch();
      }
    });
  }

  function updateActiveRow() {
    if (!listEl) return;
    var rows = listEl.querySelectorAll('.search-item');
    rows.forEach(function (row, idx) {
      var active = idx === activeIdx;
      row.classList.toggle('is-active', active);
      if (active) row.scrollIntoView({ block: 'nearest' });
    });
  }

  function openItem(item) {
    closeSearch();
    if (!item) return;
    if (item.type === 'dynamic' && typeof item.index === 'number' && typeof window.openMoment === 'function') {
      window.openMoment(item.index);
      return;
    }
    if (item.url) {
      if (typeof window.pjaxGo === 'function') {
        window.pjaxGo(item.url);
      } else {
        location.href = item.url;
      }
    }
  }

  function searchItems(rawQuery) {
    var pool = (indexData || []).filter(function (it) {
      return activeType === 'all' || it.type === activeType;
    });
    var q = String(rawQuery || '').trim();
    if (!q) {
      return { terms: [], items: pool.slice(0, 8), isRecent: true, totalPool: pool.length };
    }
    var terms = q.split(/\s+/).filter(Boolean);
    var scored = [];
    for (var i = 0; i < pool.length; i++) {
      var it = pool[i];
      var titleL = String(it.title || '').toLowerCase();
      var catL = String(it.category || '').toLowerCase();
      var bodyL = String(it.body || it.excerpt || '').toLowerCase();
      var score = 0;
      var matchedAll = true;
      for (var t = 0; t < terms.length; t++) {
        var term = terms[t].toLowerCase();
        var s = 0;
        if (titleL.indexOf(term) !== -1) s += 10;
        if (catL.indexOf(term) !== -1) s += 5;
        if (bodyL.indexOf(term) !== -1) s += 2;
        if (s === 0) {
          matchedAll = false;
          break;
        }
        score += s;
      }
      if (matchedAll) {
        scored.push({ item: it, score: score });
      }
    }
    scored.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return String(b.item.date || '').localeCompare(String(a.item.date || ''));
    });
    return {
      terms: terms,
      items: scored.slice(0, 20).map(function (s) { return s.item; }),
      isRecent: false
    };
  }

  function renderResults() {
    if (!listEl) return;
    if (!indexData) {
      listEl.innerHTML = '<div class="search-empty">正在加载全站索引…</div>';
      if (countEl) countEl.textContent = '';
      return;
    }
    var res = searchItems(inputEl ? inputEl.value : '');
    currentResults = res.items;
    if (activeIdx >= currentResults.length) activeIdx = 0;

    if (countEl) {
      countEl.textContent = res.isRecent
        ? (activeType === 'all' ? '共收录 ' + indexData.length + ' 条内容' : (TYPE_LABELS[activeType] || '') + ' · 共 ' + res.totalPool + ' 条')
        : '找到 ' + currentResults.length + ' 条结果';
    }

    if (!currentResults.length) {
      listEl.innerHTML = '<div class="search-empty">没有找到与「' + escHtml(inputEl ? inputEl.value.trim() : '') + '」相关的内容</div>';
      return;
    }

    var html = res.isRecent ? '<div class="search-group-label">最近收录</div>' : '';
    html += currentResults.map(function (it, idx) {
      var badge = TYPE_LABELS[it.type] || it.type;
      var snippet = buildSnippet(it, res.terms);
      var metaParts = [];
      if (it.category) metaParts.push(escHtml(it.category));
      if (it.date) metaParts.push(escHtml(it.date));
      return (
        '<button type="button" class="search-item' + (idx === activeIdx ? ' is-active' : '') + '" data-idx="' + idx + '">' +
          '<div class="search-item-top">' +
            '<span class="search-badge" data-type="' + escHtml(it.type) + '">' + escHtml(badge) + '</span>' +
            '<span class="search-item-title">' + highlightText(it.title, res.terms) + '</span>' +
            (metaParts.length ? '<span class="search-item-meta">' + metaParts.join(' · ') + '</span>' : '') +
          '</div>' +
          (snippet ? '<div class="search-item-excerpt">' + highlightText(snippet, res.terms) + '</div>' : '') +
        '</button>'
      );
    }).join('');

    listEl.innerHTML = html;
    var rows = listEl.querySelectorAll('.search-item');
    rows.forEach(function (row) {
      row.addEventListener('mouseenter', function () {
        var idx = parseInt(row.getAttribute('data-idx') || '0', 10);
        if (!isNaN(idx)) {
          activeIdx = idx;
          updateActiveRow();
        }
      });
      row.addEventListener('click', function () {
        var idx = parseInt(row.getAttribute('data-idx') || '0', 10);
        if (!isNaN(idx) && currentResults[idx]) {
          openItem(currentResults[idx]);
        }
      });
    });
  }

  function openSearch() {
    ensureModal();
    isOpen = true;
    modalEl.classList.add('open');
    document.body.style.overflow = 'hidden';
    renderResults();
    setTimeout(function () {
      if (inputEl) {
        inputEl.focus();
        inputEl.select();
      }
    }, 20);
    fetchIndex().then(function () {
      if (isOpen) renderResults();
    });
  }

  function closeSearch() {
    if (!modalEl || !isOpen) return;
    isOpen = false;
    modalEl.classList.remove('open');
    document.body.style.overflow = '';
  }

  function mountTriggers() {
    var slot = document.querySelector('#navSearchSlot');
    if (slot && !slot.querySelector('.nav-search-btn')) {
      slot.innerHTML =
        '<button type="button" class="nav-search-btn" title="站内搜索 (Ctrl + K)" aria-label="站内搜索">' +
          '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
        '</button>';
      slot.querySelector('.nav-search-btn').addEventListener('click', openSearch);
    }
    var mobileBtn = document.querySelector('#headerSearchBtn');
    if (mobileBtn && !mobileBtn.dataset.bound) {
      mobileBtn.dataset.bound = '1';
      mobileBtn.hidden = false;
      mobileBtn.addEventListener('click', openSearch);
    }
  }

  function init() {
    mountTriggers();
    if (window.StraycatSearch && typeof window.StraycatSearch.register === 'function') {
      window.StraycatSearch.register({ open: openSearch, close: closeSearch });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

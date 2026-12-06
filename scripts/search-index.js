'use strict';

function stripHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function fmtDate(val) {
  if (!val) return '';
  if (typeof val.format === 'function') return val.format('YYYY-MM-DD');
  var s = String(val).trim();
  return s.slice(0, 16);
}

hexo.extend.generator.register('straycat_search_index', function (locals) {
  var items = [];

  // Build collection slug -> display name map
  var collMap = {};
  var collections = (locals.data && Array.isArray(locals.data.collections)) ? locals.data.collections : [];
  collections.forEach(function (c) {
    if (c && c.slug && c.name) collMap[c.slug] = c.name;
  });

  // 1. Posts
  (locals.posts || []).forEach(function (post) {
    var plain = stripHtml(post.content || '');
    var desc = String(post.description || '').trim();
    var rawCat = post.categories && post.categories.length ? post.categories.first().name : '';
    var category = (rawCat && collMap[rawCat]) || rawCat || '文章';
    var url = '/' + String(post.path || '').replace(/^\/+/, '');
    items.push({
      type: 'post',
      title: String(post.title || '无标题文章'),
      url: url,
      date: fmtDate(post.date),
      category: category,
      excerpt: desc || plain.slice(0, 220),
      body: plain.slice(0, 3000)
    });
  });

  // 2. Dynamics
  var dynamics = (locals.data && Array.isArray(locals.data.dynamics)) ? locals.data.dynamics : [];
  dynamics.forEach(function (dyn, idx) {
    var text = String(dyn.text || '').trim();
    var firstLine = text.split(/\r?\n/)[0] || '';
    items.push({
      type: 'dynamic',
      index: idx,
      tag: dyn.tag || 'note',
      title: String(dyn.title || firstLine.slice(0, 42) || '动态记录'),
      url: '/dynamics/#moment-' + idx,
      date: String(dyn.date || ''),
      excerpt: text.replace(/\s+/g, ' ').slice(0, 260),
      body: text.slice(0, 1500)
    });
  });

  // 3. Anime
  var watching = (locals.data && Array.isArray(locals.data.watching)) ? locals.data.watching : [];
  var statusLabel = { watching: '在追', finished: '已看完', preparing: '准备追', dropped: '弃番' };
  watching.forEach(function (a) {
    if (!a || !a.title) return;
    var parts = [];
    if (a.series) parts.push(a.series);
    if (a.status && statusLabel[a.status]) parts.push(statusLabel[a.status]);
    if (a.note) parts.push(String(a.note).trim());
    items.push({
      type: 'anime',
      title: String(a.title),
      url: '/anime/',
      date: String(a.date || ''),
      category: a.series || statusLabel[a.status] || '番剧',
      excerpt: parts.join(' · ').slice(0, 220),
      body: [a.title, a.series, a.note, a.episodes].filter(Boolean).join(' ')
    });
  });

  // 4. Gallery albums
  var albums = (locals.data && locals.data.gallery && Array.isArray(locals.data.gallery.albums))
    ? locals.data.gallery.albums
    : [];
  albums.forEach(function (al) {
    if (!al || !al.name) return;
    var imgs = Array.isArray(al.images) ? al.images : [];
    var latest = imgs.length && imgs[0].date ? String(imgs[0].date) : '';
    items.push({
      type: 'album',
      title: String(al.name),
      url: '/images/',
      date: latest,
      category: imgs.length + ' 张照片',
      excerpt: String(al.desc || (imgs.length ? '收录 ' + imgs.length + ' 张摄影记录' : '相册')).slice(0, 200),
      body: [al.name, al.desc].filter(Boolean).join(' ')
    });
  });

  return {
    path: 'search.json',
    data: JSON.stringify(items)
  };
});

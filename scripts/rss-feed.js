'use strict';

function escXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function cdata(str) {
  return '<![CDATA[' + String(str || '').replace(/\]\]>/g, ']]]]><![CDATA[>') + ']]>';
}

function toDate(val) {
  if (!val) return new Date(0);
  if (val instanceof Date) return isNaN(val.getTime()) ? new Date(0) : val;
  if (typeof val.toDate === 'function') return val.toDate();
  var s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(s)) {
    s = s.replace(/\s+/, 'T') + '+08:00';
  }
  var d = new Date(s);
  return isNaN(d.getTime()) ? new Date(0) : d;
}

hexo.extend.generator.register('straycat_rss_feed', function (locals) {
  var cfg = this.config || {};
  var siteMeta = (locals.data && locals.data.site) || {};
  var baseUrl = String(cfg.url || 'https://xuzhunzhi.github.io').replace(/\/+$/, '');
  var siteTitle = cfg.title || '流浪猫的避难所';
  var siteDesc = cfg.description || siteMeta.homeSubtitle || '';
  var author = siteMeta.authorName || cfg.author || '许纯之';

  var entries = [];

  (locals.posts || []).forEach(function (post) {
    var link = baseUrl + '/' + String(post.path || '').replace(/^\/+/, '');
    var dt = toDate(post.date);
    var summary = post.description || String(post.content || '').replace(/<[^>]+>/g, '').slice(0, 240);
    entries.push({
      title: post.title || '无标题文章',
      link: link,
      guid: link,
      date: dt,
      category: post.categories && post.categories.length ? post.categories.first().name : '文章',
      summary: summary,
      html: post.content || ('<p>' + escXml(summary) + '</p>')
    });
  });

  var dynamics = (locals.data && Array.isArray(locals.data.dynamics)) ? locals.data.dynamics : [];
  dynamics.forEach(function (dyn, idx) {
    var dt = toDate(dyn.date);
    var text = String(dyn.text || '').trim();
    var firstLine = text.split(/\r?\n/)[0] || '动态记录';
    var title = dyn.title ? '[动态] ' + dyn.title : '[动态] ' + firstLine.slice(0, 36) + (firstLine.length > 36 ? '…' : '');
    var link = baseUrl + '/dynamics/#moment-' + idx;
    var imgs = Array.isArray(dyn.images) && dyn.images.length
      ? dyn.images
      : (dyn.image ? String(dyn.image).split('|').filter(Boolean) : []);
    var html = '<p>' + escXml(text).replace(/\r?\n/g, '<br>') + '</p>';
    imgs.forEach(function (src) {
      var abs = /^https?:\/\//i.test(src) ? src : baseUrl + '/' + String(src).replace(/^\/+/, '');
      html += '<p><img src="' + escXml(abs) + '" alt=""></p>';
    });
    entries.push({
      title: title,
      link: link,
      guid: link,
      date: dt,
      category: '动态',
      summary: text.slice(0, 240),
      html: html
    });
  });

  entries.sort(function (a, b) {
    return b.date.getTime() - a.date.getTime();
  });
  entries = entries.slice(0, 30);

  var latestDate = entries.length ? entries[0].date : new Date();

  // RSS 2.0
  var rssItems = entries.map(function (it) {
    return [
      '    <item>',
      '      <title>' + escXml(it.title) + '</title>',
      '      <link>' + escXml(it.link) + '</link>',
      '      <guid isPermaLink="true">' + escXml(it.guid) + '</guid>',
      '      <pubDate>' + it.date.toUTCString() + '</pubDate>',
      '      <category>' + escXml(it.category) + '</category>',
      '      <description>' + cdata(it.html) + '</description>',
      '    </item>'
    ].join('\n');
  }).join('\n');

  var rssXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<?xml-stylesheet type="text/xsl" href="/rss.xsl"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    '    <title>' + escXml(siteTitle) + '</title>',
    '    <link>' + escXml(baseUrl + '/') + '</link>',
    '    <atom:link href="' + escXml(baseUrl + '/rss.xml') + '" rel="self" type="application/rss+xml"/>',
    '    <description>' + escXml(siteDesc) + '</description>',
    '    <language>zh-CN</language>',
    '    <lastBuildDate>' + latestDate.toUTCString() + '</lastBuildDate>',
    rssItems,
    '  </channel>',
    '</rss>',
    ''
  ].join('\n');

  // Atom 1.0
  var atomEntries = entries.map(function (it) {
    return [
      '  <entry>',
      '    <title>' + escXml(it.title) + '</title>',
      '    <link href="' + escXml(it.link) + '"/>',
      '    <id>' + escXml(it.guid) + '</id>',
      '    <published>' + it.date.toISOString() + '</published>',
      '    <updated>' + it.date.toISOString() + '</updated>',
      '    <category term="' + escXml(it.category) + '"/>',
      '    <summary type="text">' + escXml(it.summary) + '</summary>',
      '    <content type="html">' + cdata(it.html) + '</content>',
      '  </entry>'
    ].join('\n');
  }).join('\n');

  var atomXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<?xml-stylesheet type="text/xsl" href="/atom.xsl"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    '  <title>' + escXml(siteTitle) + '</title>',
    '  <subtitle>' + escXml(siteDesc) + '</subtitle>',
    '  <link href="' + escXml(baseUrl + '/atom.xml') + '" rel="self" type="application/atom+xml"/>',
    '  <link href="' + escXml(baseUrl + '/') + '"/>',
    '  <id>' + escXml(baseUrl + '/') + '</id>',
    '  <updated>' + latestDate.toISOString() + '</updated>',
    '  <author><name>' + escXml(author) + '</name></author>',
    atomEntries,
    '</feed>',
    ''
  ].join('\n');

  return [
    { path: 'rss.xml', data: rssXml },
    { path: 'atom.xml', data: atomXml }
  ];
});

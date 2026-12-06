'use strict';

function escXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function isoDate(val) {
  if (!val) return new Date().toISOString().slice(0, 10);
  if (typeof val.format === 'function') return val.format('YYYY-MM-DD');
  var d = new Date(val);
  return isNaN(d.getTime()) ? new Date().toISOString().slice(0, 10) : d.toISOString().slice(0, 10);
}

hexo.extend.generator.register('straycat_site_extras', function (locals) {
  var cfg = this.config || {};
  var baseUrl = String(cfg.url || 'https://xuzhunzhi.github.io').replace(/\/+$/, '');
  var today = new Date().toISOString().slice(0, 10);

  var urls = [
    { loc: baseUrl + '/', lastmod: today, priority: '1.0' },
    { loc: baseUrl + '/articles/', lastmod: today, priority: '0.9' },
    { loc: baseUrl + '/dynamics/', lastmod: today, priority: '0.8' },
    { loc: baseUrl + '/images/', lastmod: today, priority: '0.8' },
    { loc: baseUrl + '/anime/', lastmod: today, priority: '0.8' },
    { loc: baseUrl + '/about/', lastmod: today, priority: '0.7' }
  ];

  (locals.posts || []).forEach(function (post) {
    var p = String(post.path || '').replace(/^\/+/, '');
    urls.push({
      loc: baseUrl + '/' + p,
      lastmod: isoDate(post.updated || post.date),
      priority: '0.9'
    });
  });

  var sitemapXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
  ].concat(
    urls.map(function (u) {
      return [
        '  <url>',
        '    <loc>' + escXml(u.loc) + '</loc>',
        '    <lastmod>' + escXml(u.lastmod) + '</lastmod>',
        '    <priority>' + escXml(u.priority) + '</priority>',
        '  </url>'
      ].join('\n');
    })
  ).concat(['</urlset>', '']).join('\n');

  var robotsTxt = [
    'User-agent: *',
    'Allow: /',
    '',
    'Sitemap: ' + baseUrl + '/sitemap.xml',
    ''
  ].join('\n');

  return [
    { path: 'sitemap.xml', data: sitemapXml },
    { path: 'robots.txt', data: robotsTxt },
    {
      path: '404.html',
      layout: ['404', 'page'],
      data: {
        title: '404 · 页面未找到',
        description: '你访问的页面似乎走丢了'
      }
    }
  ];
});

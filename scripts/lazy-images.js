'use strict';

/*
 * Hexo build-time filter: statically inject loading="lazy" and decoding="async"
 * on every <img> rendered from Markdown posts/pages so browsers (desktop & Android)
 * truly defer offscreen images during HTML parsing before scripts run.
 */
hexo.extend.filter.register('after_post_render', function (data) {
  if (!data || typeof data.content !== 'string') return data;
  data.content = data.content.replace(/<img\b([^>]*)>/gi, function (match, attrs) {
    let next = attrs;
    if (!/\bloading\s*=/i.test(next)) next += ' loading="lazy"';
    if (!/\bdecoding\s*=/i.test(next)) next += ' decoding="async"';
    return '<img' + next + '>';
  });
  return data;
});

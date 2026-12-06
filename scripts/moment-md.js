'use strict';

function escHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInline(line) {
  let s = escHtml(line);
  s = s.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, function (_, label, url) {
    return '<a href="' + url + '" target="_blank" rel="noopener" onclick="event.stopPropagation()">' + label + '</a>';
  });
  return s;
}

hexo.extend.helper.register('renderMomentMd', function (text) {
  const lines = String(text || '').split(/\r?\n/);
  return lines
    .map(function (line) {
      const q = line.match(/^\s*>\s?(.*)$/);
      if (q) return '<span class="moment-quote">' + renderInline(q[1]) + '</span>';
      const li = line.match(/^\s*[-*]\s+(.*)$/);
      if (li) return '<span class="moment-li">• ' + renderInline(li[1]) + '</span>';
      return renderInline(line);
    })
    .join('<br>');
});

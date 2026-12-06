<?xml version="1.0" encoding="utf-8"?>
<xsl:stylesheet version="1.0"
  xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:atom="http://www.w3.org/2005/Atom">
  <xsl:output method="html" version="1.0" encoding="UTF-8" indent="yes"/>
  <xsl:template match="/">
    <html lang="zh-CN">
      <head>
        <meta charset="utf-8"/>
        <meta name="viewport" content="width=device-width, initial-scale=1"/>
        <title><xsl:value-of select="/atom:feed/atom:title"/> · Atom Feed</title>
        <style>
          :root{
            --bg:#0a0a08;--surface:#11110e;--border:rgba(255,255,255,.08);
            --border-mid:rgba(255,255,255,.15);--border-accent:rgba(212,162,78,.36);
            --accent:#d4a24e;--accent-soft:rgba(212,162,78,.1);
            --text-p:#ece8df;--text-b:#b7b1a6;--text-m:#8c867b;
          }
          *{box-sizing:border-box;margin:0;padding:0}
          body{
            background:var(--bg);color:var(--text-p);
            font-family:"PingFang SC","Microsoft YaHei",-apple-system,BlinkMacSystemFont,sans-serif;
            line-height:1.7;min-height:100vh;padding:36px 20px 72px;
          }
          .wrap{max-width:740px;margin:0 auto}
          .back{
            display:inline-flex;align-items:center;gap:6px;
            font-size:12.5px;color:var(--text-m);text-decoration:none;
            letter-spacing:.04em;margin-bottom:28px;transition:color .2s ease;
          }
          .back:hover{color:var(--accent)}
          .hero{
            background:var(--surface);border:1px solid var(--border-mid);
            border-top:2px solid var(--accent);border-radius:6px;
            padding:26px 28px;margin-bottom:32px;
          }
          .kicker{
            font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
            font-size:11px;letter-spacing:.16em;color:var(--accent);
            text-transform:uppercase;margin-bottom:8px;
          }
          h1{font-size:28px;font-weight:500;letter-spacing:.02em;margin-bottom:8px}
          .desc{font-size:14px;color:var(--text-b);margin-bottom:18px}
          .copy-row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
          .feed-url{
            flex:1;min-width:220px;background:#0a0a08;color:var(--text-p);
            border:1px solid var(--border-mid);border-radius:4px;
            padding:9px 12px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
            font-size:12.5px;outline:none;
          }
          .copy-btn{
            padding:9px 16px;border-radius:4px;cursor:pointer;
            background:var(--accent-soft);color:var(--accent);
            border:1px solid var(--border-accent);font-size:13px;font-weight:500;
            transition:background .18s ease,color .18s ease;white-space:nowrap;
          }
          .copy-btn:hover{background:var(--accent);color:#0a0a08}
          .hint{font-size:12px;color:var(--text-m);margin-top:12px}
          .sec-hd{
            display:flex;justify-content:space-between;align-items:baseline;
            border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:6px;
          }
          .sec-hd span{
            font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
            font-size:11px;letter-spacing:.14em;color:var(--text-m);text-transform:uppercase;
          }
          .item{
            display:block;text-decoration:none;color:inherit;
            padding:16px 6px;border-bottom:1px solid var(--border);
            transition:border-color .2s ease,background .2s ease;
          }
          .item:hover{border-bottom-color:var(--border-accent);background:rgba(212,162,78,.03)}
          .item-meta{
            display:flex;align-items:center;gap:10px;margin-bottom:6px;
            font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
            font-size:11.5px;color:var(--text-m);
          }
          .badge{
            padding:1px 7px;border-radius:2px;font-size:10.5px;
            color:var(--accent);background:var(--accent-soft);
            border:1px solid rgba(212,162,78,.24);
          }
          .item-title{font-size:16.5px;font-weight:500;color:var(--text-p);transition:color .2s ease}
          .item:hover .item-title{color:var(--accent)}
          @media (max-width:600px){
            .hero{padding:20px 18px}
            h1{font-size:22px}
          }
        </style>
      </head>
      <body>
        <div class="wrap">
          <a class="back">
            <xsl:attribute name="href"><xsl:value-of select="/atom:feed/atom:id"/></xsl:attribute>
            ← 返回 <xsl:value-of select="/atom:feed/atom:title"/>
          </a>
          <section class="hero">
            <div class="kicker">ATOM 1.0 SUBSCRIPTION FEED</div>
            <h1><xsl:value-of select="/atom:feed/atom:title"/></h1>
            <p class="desc">这是一个标准的 Atom 1.0 订阅源。将下方链接复制到 Folo、Inoreader、Feedly、NetNewsWire 或任意阅读器中，即可自动接收最新文章与动态更新。</p>
            <div class="copy-row">
              <input class="feed-url" id="feedUrl" type="text" readonly="readonly">
                <xsl:attribute name="value"><xsl:value-of select="/atom:feed/atom:link[@rel='self']/@href"/></xsl:attribute>
              </input>
              <button class="copy-btn" id="copyBtn" type="button">复制订阅链接</button>
            </div>
            <p class="hint">提示：此页面仅为浏览器友好预览，阅读器会自动解析标准 Atom XML 数据。</p>
          </section>

          <div class="sec-hd">
            <span>RECENT ENTRIES</span>
            <span>共 <xsl:value-of select="count(/atom:feed/atom:entry)"/> 条</span>
          </div>

          <xsl:for-each select="/atom:feed/atom:entry">
            <a class="item">
              <xsl:attribute name="href"><xsl:value-of select="atom:link/@href"/></xsl:attribute>
              <div class="item-meta">
                <span class="badge"><xsl:value-of select="atom:category/@term"/></span>
                <span><xsl:value-of select="substring(atom:published, 1, 10)"/></span>
              </div>
              <div class="item-title"><xsl:value-of select="atom:title"/></div>
            </a>
          </xsl:for-each>
        </div>
        <script><![CDATA[
          (function(){
            var btn = document.getElementById('copyBtn');
            var inp = document.getElementById('feedUrl');
            if(!btn || !inp) return;
            btn.addEventListener('click', function(){
              var val = inp.value;
              function done(){
                btn.textContent = '已复制 ✓';
                setTimeout(function(){ btn.textContent = '复制订阅链接'; }, 1800);
              }
              if(navigator.clipboard && navigator.clipboard.writeText){
                navigator.clipboard.writeText(val).then(done, function(){ inp.select(); document.execCommand('copy'); done(); });
              } else {
                inp.select(); document.execCommand('copy'); done();
              }
            });
          })();
        ]]></script>
      </body>
    </html>
  </xsl:template>
</xsl:stylesheet>

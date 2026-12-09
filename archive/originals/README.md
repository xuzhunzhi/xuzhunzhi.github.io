# Original photos

这些是 WebP 转换前的原始 JPG，仅作仓库存档，不参与 Hexo 构建，也不会发布到 GitHub Pages。

来源：

- `dd8e1b5^`：`2026.8，暴雨/` 下的 7 张相册原图
- `24c0098^`：番剧封面、`avatar.jpg`、动态配图

站点使用 `source/images/**/*.webp`。WebP 本身不携带 EXIF；构建时 `scripts/image-meta.js` 会从本目录同路径的 JPG 读取 EXIF，写入 `source/image_meta.json`，供图片灯箱显示。

<p align="center">
  <img src="../public/logo.svg" width="96" alt="Jhalak">
</p>

<h1 align="center">Jhalak</h1>

<p align="center">Windows 上轻量的视频、图片和 PDF 查看器。</p>

<p align="center">
  <a href="https://jhalak-teal.vercel.app">网站</a> |
  <a href="https://jhalak-teal.vercel.app/download">下载</a> |
  <a href="https://jhalak-teal.vercel.app/docs">使用指南</a>
</p>

<p align="center">
  <img src="https://img.shields.io/github/v/release/Abudora-0/Jhalak?style=flat-square&color=7cf0c4&labelColor=120a24" alt="">
  <img src="https://img.shields.io/badge/license-PolyForm%20Noncommercial-cdbcff?style=flat-square&labelColor=120a24" alt="">
  <img src="https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-ffc3e1?style=flat-square&labelColor=120a24" alt="">
</p>

<p align="center">
  <a href="../README.md">English</a> |
  <a href="README.ur.md">اردو</a> |
  <a href="README.hi.md">हिन्दी</a> |
  <a href="README.es.md">Español</a> |
  <b>简体中文</b> |
  <a href="README.ar.md">العربية</a> |
  <a href="README.fr.md">Français</a> |
  <a href="README.pt-BR.md">Português</a>
</p>

Jhalak 只显示当前文件需要的控件，没有主页，也不需要账号。名字在乌尔都语和印地语中是“一瞥”的意思。

## 能做什么

- 视频：字幕、音轨、从上次位置继续、迷你播放器。
- 图片：裁剪、旋转、调整大小和颜色。
- PDF：高亮、签名、填写表单、合并文件。
- 漫画：支持 CBZ 和图片文件夹，可长条滚动、单页或双页阅读。
- Word、Excel、Markdown 和代码文件可快速打开阅读。
- 最近打开的文件库，并可在应用内更新。
- 离线使用，只有在点击检查更新时才联网。

## 工作原理

<p align="center">
  <img src="../.github/how-it-works.svg" alt="Jhalak: 工作原理">
</p>

1. Jhalak 根据文件类型只加载需要的部分。
2. 视频由 mpv 播放，PDF 页面由 PDF.js 绘制。
3. 只有你选择覆盖时，原文件才会改变。

## 安装

[下载安装程序并运行](https://jhalak-teal.vercel.app/download)。安装程序没有代码签名，首次运行时 Windows SmartScreen 可能会提示。请选择**更多信息**，再选择**仍要运行**。

## 更多

- 这是简短版本。完整说明和编译方法请看[英文 README](../README.md)。
- 欢迎报告问题和提出建议：[CONTRIBUTING](../CONTRIBUTING.md)
- 许可证：[PolyForm Noncommercial 1.0.0](../LICENSE)（仅限非商业用途）

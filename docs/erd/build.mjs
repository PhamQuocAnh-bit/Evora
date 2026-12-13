// Sinh trang ERD v2.0 (HTML tĩnh, mở thẳng bằng trình duyệt): node docs/erd/build.mjs
// Nguồn dữ liệu: .build/report/v2/erd-model.mjs (cấu trúc đọc từ PostgreSQL + thiết kế đích) – cùng nguồn với tài liệu Word.
// Sơ đồ Mermaid được vẽ sẵn thành SVG (Chrome + Playwright) và nhúng vào trang, nên xem offline được.
// Bản v1 (5 service cũ): build-v1.mjs → ERD-thiet-ke-v1.html
import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { services, groups, relations, crossRefs, byName, tableCount, countBy, figuresOf, mermaid } from '../../.build/report/v2/erd-model.mjs'
import { overview, requestFlow, quotationFlow, eventFlow, serviceMap, serviceErd, crossServiceErd, crossPairs, serviceOf } from '../../.build/report/v2/diagrams.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const code = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
const STATE = { impl: ['Đã triển khai', 'impl'], target: ['Triển khai tiếp theo', 'target'], planned: ['Dự kiến GĐ 3–5', 'planned'] }
const tablesOf = (key) => groups.filter((g) => g.service === key).flatMap((g) => g.tables)

// ---------- Vẽ SVG ----------
const diagrams = {
  overview, map: serviceMap(), cross: crossServiceErd(),
  'state-request': requestFlow, 'state-quotation': quotationFlow, 'state-event': eventFlow,
  ...Object.fromEntries(services.map((s) => [`svc-${s.key}`, serviceErd(s.key)])),
  ...Object.fromEntries(groups.flatMap(figuresOf).map((f) => [f.key, mermaid(f.group, 'TB')])),
}
const require = createRequire('D:/PTIT/DoAnTotNghiep/node_modules/')
const { chromium } = require('playwright')
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
const page = await browser.newPage()
await page.setContent('<html><body><div id="out"></div></body></html>')
await page.addScriptTag({ url: 'https://cdn.jsdelivr.net/npm/mermaid@11.6.0/dist/mermaid.min.js' })
await page.evaluate(() => window.mermaid.initialize({
  startOnLoad: false, theme: 'neutral', fontFamily: 'Arial, sans-serif', securityLevel: 'loose',
  er: { useMaxWidth: false, fontSize: 14 }, flowchart: { useMaxWidth: false, htmlLabels: true, nodeSpacing: 22, rankSpacing: 40 }, state: { useMaxWidth: false },
}))
const svg = {}
for (const [name, src] of Object.entries(diagrams)) {
  const result = await page.evaluate(async ({ name, src }) => {
    try { return { svg: (await window.mermaid.render(`d-${name}`, src)).svg } } catch (error) { return { error: String(error) } }
  }, { name, src })
  if (result.error) throw new Error(`Sơ đồ ${name}: ${result.error}`)
  svg[name] = result.svg
}
await browser.close()

// ---------- Mảnh HTML ----------
const badge = (state) => `<span class="badge ${STATE[state][1]}">${STATE[state][0]}</span>`
const keyChips = (cons) => ['PK', 'FK', 'UK'].filter((k) => new RegExp(`\\b${k}\\b`).test(cons)).map((k) => `<span class="key ${k.toLowerCase()}">${k}</span>`).join('')
const figure = (name, caption, opts = {}) => `
      <figure class="diagram${opts.wide ? ' wide' : ''}" data-diagram="${name}">
        <div class="diagram-bar"><figcaption>${caption}</figcaption><button type="button" class="zoom-btn" data-zoom="${name}">Phóng to</button></div>
        <div class="diagram-body">${svg[name]}</div>
      </figure>`

function tableCard(t, service) {
  const rows = t.cols.map(([name, type, cons, desc]) => `
            <tr><td class="c-name"><code>${esc(name)}</code>${keyChips(cons)}</td><td class="c-type"><code>${esc(type)}</code></td><td class="c-cons">${esc(cons)}</td><td class="c-desc">${refLink(desc)}</td></tr>`).join('')
  const extras = [
    ...t.uniques.map((u) => `<li><span class="tag">Ràng buộc</span><code>${esc(u)}</code></li>`),
    ...t.checks.map((c) => `<li><span class="tag">Ràng buộc</span><code>${esc(c)}</code></li>`),
    ...t.indexes.map((i) => `<li><span class="tag">Chỉ mục</span><code>${esc(i)}</code></li>`),
  ].join('')
  // Quan hệ của bảng: cha (bảng này trỏ tới) và con (bảng trỏ tới bảng này)
  const parents = t.fks.filter((f) => f.ref !== t.name).map((f) => `<a href="#t-${f.ref}"><code>${f.ref}</code></a> <span class="muted">(${f.col})</span>`)
  const children = Object.values(byName).flatMap((o) => o.fks.filter((f) => f.ref === t.name && o.name !== t.name).map((f) => `<a href="#t-${o.name}"><code>${o.name}</code></a>`))
  const logical = crossPairs().filter(([from]) => from === t.name).map(([, to, cols]) => `<a href="#t-${to}"><code>${to}</code></a> <span class="muted">(${cols.join(', ')})</span>`)
  const rel = [
    parents.length ? `<div><dt>Thuộc về (khóa ngoại)</dt><dd>${parents.join(', ')}</dd></div>` : '',
    children.length ? `<div><dt>Có các bảng con</dt><dd>${[...new Set(children)].join(', ')}</dd></div>` : '',
    logical.length ? `<div><dt>Tham chiếu sang service khác</dt><dd>${logical.join(', ')}</dd></div>` : '',
  ].join('')
  return `
      <article class="tcard state-${t.state}" id="t-${t.name}" data-search="${esc(`${t.name} ${t.label} ${service.name} ${t.cols.map((c) => c[0]).join(' ')}`.toLowerCase())}">
        <header class="tcard-head">
          <div class="tcard-title"><h4><code>${t.name}</code></h4><span class="tlabel">${esc(t.label)}</span></div>
          <div class="tcard-meta">${badge(t.state)}${t.phase ? `<span class="source">${esc(t.phase)}</span>` : ''}<span class="source">${t.cols.length} cột</span></div>
        </header>
        <p class="tdesc">${code(t.desc)}</p>
        ${rel ? `<dl class="rel">${rel}</dl>` : ''}
        <details${t.state === 'impl' ? '' : ' open'}><summary>Từ điển dữ liệu</summary>
        <div class="scroll"><table class="dict">
          <thead><tr><th>Cột</th><th>Kiểu dữ liệu</th><th>Ràng buộc</th><th>Mô tả</th></tr></thead>
          <tbody>${rows}
          </tbody></table></div>
        ${extras ? `<ul class="extras">${extras}</ul>` : ''}
        </details>
      </article>`
}
const refLink = (desc) => esc(desc).replace(/→ (identity|event)\.(\w+)/g, (m, svc, table) => (byName[table] ? `→ <a href="#t-${table}">${svc}.${table}</a>` : m))

function serviceSection(s, index) {
  const tables = tablesOf(s.key)
  const stat = (state) => tables.filter((t) => t.state === state).length
  const groupBlocks = groups.filter((g) => g.service === s.key).map((g) => {
    const rels = relations(g)
    const title = g.title.split('–').slice(1).join('–').trim() || 'Các bảng'
    return `
    <section class="group" id="g-${g.key}">
      <h3>${index}.${groups.filter((x) => x.service === s.key).indexOf(g) + 1}. ${esc(title.charAt(0).toUpperCase() + title.slice(1))}</h3>
      <div class="chips">${g.tables.map((t) => `<a class="chip state-${t.state}" href="#t-${t.name}"><code>${t.name}</code><span>${esc(t.label)}</span></a>`).join('')}</div>
      ${figuresOf(g).map((f) => figure(f.key, `ERD ${esc(g.title)}${f.caption ? ` – ${esc(f.caption)}` : ''}`)).join('')}
      ${rels.length ? `<details class="rels"><summary>${rels.length} quan hệ khóa ngoại trong nhóm</summary><ul>${rels.map(([a, r, b, label]) => `<li><a href="#t-${a}"><code>${a}</code></a> <span class="card">${r.endsWith('|') ? '1 — 0..1' : '1 — n'}</span> <a href="#t-${b}"><code>${b}</code></a> · ${esc(label)}</li>`).join('')}</ul></details>` : ''}
      <div class="tables">${g.tables.map((t) => tableCard(t, s)).join('')}</div>
    </section>`
  }).join('')
  return `
  <section class="service" id="svc-${s.key}">
    <div class="svc-head">
      <p class="eyebrow">Service ${index}</p>
      <h2>${s.name}</h2>
      <p class="svc-role">${esc(s.role)}</p>
      <dl class="svc-facts">
        <div><dt>Database</dt><dd><code>${s.db}</code></dd></div>
        <div><dt>Cổng</dt><dd>${s.port}</dd></div>
        <div><dt>Số bảng</dt><dd>${tables.length} <span class="muted">(${[['impl', 'đã triển khai'], ['target', 'triển khai tiếp'], ['planned', 'dự kiến']].filter(([k]) => stat(k)).map(([k, l]) => `${stat(k)} ${l}`).join(' · ')})</span></dd></div>
      </dl>
    </div>
    ${figure(`svc-${s.key}`, `ERD toàn bộ ${s.name} – ${tables.length} bảng và các khóa ngoại (chỉ hiện cột khóa và cột chính)`, { wide: true })}
    ${groupBlocks}
  </section>`
}

// ---------- Trang ----------
const toc = `
    <nav class="toc" aria-label="Mục lục">
      <h2>Mục lục</h2>
      <label class="search"><span>Tìm bảng / cột</span><input type="search" id="q" placeholder="vd. quotations, status…" autocomplete="off"></label>
      <ul>
        <li><a href="#tong-quan">Tổng quan</a><ul><li><a href="#ban-do">Bản đồ service – bảng</a></li><li><a href="#kien-truc">Service và database</a></li><li><a href="#nguyen-tac">Nguyên tắc</a></li></ul></li>
        ${services.map((s) => `<li><a href="#svc-${s.key}">${s.name}</a><ul>${groups.filter((g) => g.service === s.key).map((g) => `<li><a href="#g-${g.key}">${esc(g.title.split('–').slice(1).join('–').trim() || 'Các bảng')}</a></li>`).join('')}</ul></li>`).join('')}
        <li><a href="#tham-chieu">Tham chiếu giữa service</a></li>
        <li><a href="#trang-thai">Trạng thái &amp; vòng đời</a></li>
      </ul>
    </nav>`

const crossRows = crossRefs().map(([a, b, c]) => {
  const [table] = a.split('.')
  const target = b.split('.')[1]
  return `<tr><td><a href="#t-${table}"><code>${esc(a)}</code></a></td><td><span class="svc-tag">${esc(services.find((s) => s.key === serviceOf[table]).name)}</span></td><td>${byName[target] ? `<a href="#t-${target}"><code>${esc(b)}</code></a>` : `<code>${esc(b)}</code>`}</td><td>${esc(c)}</td></tr>`
}).join('')

const html = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ERD Evora v2.0</title>
<meta name="description" content="Thiết kế ERD và từ điển dữ liệu hệ thống Evora v2.0 – ${tableCount} bảng, 4 service">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&family=Fraunces:opsz,wght@9..144,600&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>
:root {
  --bg: #f6f5fa; --surface: #ffffff; --surface-2: #f0eef7; --ink: #191530; --muted: #5f5a75; --line: #e1ddeb;
  --accent: #6d28d9; --accent-soft: #ede7fb;
  --impl: #0f7356; --impl-soft: #e3f4ed; --target: #8a5d00; --target-soft: #fff2cc; --planned: #5f5f68; --planned-soft: #ececef;
  --pk: #8a4b00; --fk: #1f5fb8; --uk: #6d28d9;
  --font-display: 'Fraunces', Georgia, serif; --font-body: 'Be Vietnam Pro', 'Segoe UI', system-ui, sans-serif; --font-mono: 'JetBrains Mono', ui-monospace, Consolas, monospace;
}
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {
  --bg: #121019; --surface: #1a1724; --surface-2: #221e2e; --ink: #ece9f5; --muted: #a49fb8; --line: #2f2a3d; --accent: #b69cff; --accent-soft: #2b2342;
  --impl: #5fd3ad; --impl-soft: #133027; --target: #f2c55c; --target-soft: #3a2f12; --planned: #b9b9c4; --planned-soft: #2a2a31;
  --pk: #f2b360; --fk: #8db8ff; --uk: #b69cff; color-scheme: dark } }
:root[data-theme="dark"] {
  --bg: #121019; --surface: #1a1724; --surface-2: #221e2e; --ink: #ece9f5; --muted: #a49fb8; --line: #2f2a3d; --accent: #b69cff; --accent-soft: #2b2342;
  --impl: #5fd3ad; --impl-soft: #133027; --target: #f2c55c; --target-soft: #3a2f12; --planned: #b9b9c4; --planned-soft: #2a2a31;
  --pk: #f2b360; --fk: #8db8ff; --uk: #b69cff; color-scheme: dark }
* { box-sizing: border-box }
html { scroll-behavior: smooth }
body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.6 var(--font-body); padding: 0 max(16px, env(safe-area-inset-right)) 64px max(16px, env(safe-area-inset-left)) }
code { font-family: var(--font-mono); font-size: .86em }
a { color: var(--accent) } a code { color: inherit }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px }
.layout { max-width: 1360px; margin: 0 auto; display: grid; grid-template-columns: 260px minmax(0, 1fr); gap: 40px }
.toc { position: sticky; top: 0; align-self: start; max-height: 100vh; overflow-y: auto; padding-block: 28px; font-size: 13px }
.toc h2 { font: 600 11px/1 var(--font-body); letter-spacing: .14em; text-transform: uppercase; color: var(--muted); margin: 0 0 12px }
.toc ul { list-style: none; margin: 0; padding: 0 } .toc > ul > li { margin-bottom: 12px }
.toc > ul > li > a { font-weight: 600; color: var(--ink); text-decoration: none }
.toc ul ul { margin-top: 5px; padding-left: 10px; border-left: 1px solid var(--line) }
.toc ul ul a { color: var(--muted); text-decoration: none; display: block; padding: 1px 0 }
.toc a:hover { color: var(--accent) !important }
.search { display: block; margin-bottom: 18px } .search span { display: block; font-size: 12px; color: var(--muted); margin-bottom: 4px }
.search input { width: 100%; font: inherit; padding: 7px 10px; border-radius: 8px; border: 1px solid var(--line); background: var(--surface); color: var(--ink) }
main { min-width: 0; padding-block: 36px }
.hero { padding-bottom: 28px; border-bottom: 1px solid var(--line) }
.eyebrow { font: 600 11px/1 var(--font-body); letter-spacing: .16em; text-transform: uppercase; color: var(--accent); margin: 0 0 10px }
h1 { font: 600 clamp(30px, 4vw, 44px)/1.12 var(--font-display); margin: 0; text-wrap: balance }
.lede { max-width: 72ch; color: var(--muted); margin: 14px 0 0 }
.stats { display: flex; flex-wrap: wrap; gap: 28px; margin: 22px 0 0 }
.stats div { display: flex; flex-direction: column } .stats dt { order: 2; font-size: 12px; color: var(--muted) }
.stats dd { margin: 0; font: 600 28px/1.1 var(--font-display); font-variant-numeric: tabular-nums }
.legend { display: flex; flex-wrap: wrap; gap: 10px 18px; margin-top: 18px; font-size: 13px; color: var(--muted); align-items: center }
.badge { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 600; padding: 2px 9px; border-radius: 999px; white-space: nowrap }
.badge::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: currentColor }
.badge.impl { color: var(--impl); background: var(--impl-soft) } .badge.target { color: var(--target); background: var(--target-soft) } .badge.planned { color: var(--planned); background: var(--planned-soft) }
.key { font: 600 10px/1 var(--font-mono); padding: 2px 4px; border-radius: 4px; margin-left: 6px; border: 1px solid currentColor }
.key.pk { color: var(--pk) } .key.fk { color: var(--fk) } .key.uk { color: var(--uk) }
section.block, .service { padding-block: 36px; border-bottom: 1px solid var(--line) }
section.block h2, .svc-head h2 { font: 600 28px/1.2 var(--font-display); margin: 0 0 10px; text-wrap: balance }
section.block h3 { font: 600 18px/1.3 var(--font-display); margin: 26px 0 10px }
.svc-role { max-width: 72ch; color: var(--muted); margin: 0 }
.svc-facts { display: flex; flex-wrap: wrap; gap: 10px 32px; margin: 16px 0 20px }
.svc-facts dt { font-size: 11px; letter-spacing: .1em; text-transform: uppercase; color: var(--muted) } .svc-facts dd { margin: 2px 0 0; font-weight: 500 }
.muted { color: var(--muted); font-weight: 400 }
.group { margin-top: 32px; scroll-margin-top: 12px } .group h3 { font: 600 19px/1.3 var(--font-display); margin: 0 0 12px }
.chips { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px }
.chip { display: inline-flex; gap: 8px; align-items: baseline; padding: 5px 10px; border-radius: 8px; text-decoration: none; color: var(--ink); background: var(--surface); border: 1px solid var(--line); border-left: 3px solid var(--impl); font-size: 13px }
.chip span { color: var(--muted) } .chip.state-target { border-left-color: var(--target) } .chip.state-planned { border-left-color: var(--planned); border-style: dashed solid dashed solid }
.diagram { margin: 14px 0; background: var(--surface); border: 1px solid var(--line); border-radius: 12px; overflow: hidden }
.diagram-bar { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px 14px; border-bottom: 1px solid var(--line) }
.diagram figcaption { font-size: 13px; color: var(--muted) }
.zoom-btn { font: 500 12.5px var(--font-body); padding: 5px 12px; border-radius: 999px; border: 1px solid var(--line); background: var(--surface-2); color: var(--ink); cursor: pointer; white-space: nowrap }
.zoom-btn:hover { border-color: var(--accent); color: var(--accent) }
/* Sơ đồ luôn trên nền sáng để giữ màu Mermaid dễ đọc ở cả chế độ tối */
.diagram-body { background: #fff; overflow: auto; max-height: 900px; padding: 12px; text-align: center }
.diagram-body svg { max-width: 100%; height: auto }
details.rels { margin: 10px 0 4px; font-size: 14px } details.rels ul { margin: 8px 0 0; padding-left: 18px; columns: 2 320px }
details summary { cursor: pointer; color: var(--accent); font-weight: 500 }
.card { font: 600 11px var(--font-mono); color: var(--muted); padding: 0 4px }
.tables { display: grid; gap: 16px; margin-top: 16px }
.tcard { background: var(--surface); border: 1px solid var(--line); border-left: 4px solid var(--impl); border-radius: 12px; padding: 16px 18px 12px; min-width: 0; scroll-margin-top: 12px }
.tcard.state-target { border-left-color: var(--target) } .tcard.state-planned { border-left-color: var(--planned) }
.tcard:target { box-shadow: 0 0 0 3px var(--accent-soft) }
.tcard-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px 16px; align-items: baseline }
.tcard-title { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px }
.tcard h4 { margin: 0; font-size: 17px } .tcard h4 code { font-size: 16px; font-weight: 600 }
.tlabel { color: var(--muted); font-size: 14px }
.tcard-meta { display: flex; flex-wrap: wrap; gap: 8px; align-items: center } .source { font-size: 12px; color: var(--muted) }
.tdesc { margin: 8px 0 10px; color: var(--muted); font-size: 14px; max-width: 85ch }
.rel { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 6px 20px; margin: 0 0 10px; font-size: 13.5px; padding: 10px 12px; background: var(--surface-2); border-radius: 8px }
.rel dt { font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: var(--muted) } .rel dd { margin: 2px 0 0 }
.scroll { overflow-x: auto; max-width: 100% }
table { border-collapse: collapse; width: 100%; font-size: 13.5px }
th, td { text-align: left; vertical-align: top; padding: 7px 10px; border-bottom: 1px solid var(--line) }
th { font-size: 11.5px; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); font-weight: 600; background: var(--surface-2) }
.dict { margin-top: 8px; min-width: 760px } .c-name { white-space: nowrap } .c-type { white-space: nowrap; color: var(--muted) } .c-cons { font-size: 12.5px; color: var(--muted); max-width: 300px }
.extras { list-style: none; margin: 10px 0 0; padding: 0; font-size: 12.5px; display: grid; gap: 4px }
.tag { display: inline-block; font-size: 10.5px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); margin-right: 8px; min-width: 70px }
.principles { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px 28px; padding: 0; margin: 16px 0 0; list-style: none }
.principles b { display: block; font-size: 14px; margin-bottom: 2px } .principles span { color: var(--muted); font-size: 14px }
.svc-tag { font-size: 12px; color: var(--muted) }
.svc-dot { display: inline-block; width: 12px; height: 12px; border-radius: 3px; background: var(--c); margin: 0 4px 0 10px; vertical-align: -1px }
.state-tables { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px }
.hidden { display: none !important }
.no-result { color: var(--muted); font-style: italic }
/* Hộp phóng to sơ đồ: lăn chuột để zoom, kéo để di chuyển */
dialog.viewer { width: min(96vw, 1600px); height: 92vh; padding: 0; border: 1px solid var(--line); border-radius: 14px; background: var(--surface); color: var(--ink) }
dialog.viewer::backdrop { background: rgb(10 8 20 / .6) }
.viewer-bar { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 14px; border-bottom: 1px solid var(--line); font-size: 13px }
.viewer-bar .tools { display: flex; gap: 6px }
.viewer-stage { background: #fff; height: calc(100% - 52px); overflow: hidden; cursor: grab; touch-action: none }
.viewer-stage.dragging { cursor: grabbing }
.viewer-stage > div { transform-origin: 0 0; display: inline-block; padding: 20px }
.viewer-stage svg { max-width: none !important; height: auto }
@media (max-width: 960px) {
  .layout { grid-template-columns: minmax(0, 1fr); gap: 0 }
  .toc { position: static; max-height: none; padding-bottom: 0; border-bottom: 1px solid var(--line) }
  .toc > ul { display: none }
}
@media print { .toc, .zoom-btn { display: none } .layout { display: block } .diagram-body { max-height: none } details > * { display: block } }
</style>
</head>
<body>
<div class="layout">
${toc}
  <main>
    <header class="hero">
      <p class="eyebrow">Thiết kế cơ sở dữ liệu · phiên bản 2.0</p>
      <h1>ERD và từ điển dữ liệu Evora</h1>
      <p class="lede">Bốn service, mỗi service một database PostgreSQL. Cấu trúc các bảng “Đã triển khai” được đọc trực tiếp từ CSDL đang chạy; các bảng còn lại là thiết kế đích (tách File/Notification) và bảng dự kiến cho UC-08..18. Bấm “Phóng to” để xem sơ đồ toàn màn hình (lăn chuột để zoom, kéo để di chuyển).</p>
      <dl class="stats">
        <div><dt>Service</dt><dd>${services.length}</dd></div>
        <div><dt>Bảng</dt><dd>${tableCount}</dd></div>
        <div><dt>Đã triển khai</dt><dd>${countBy('impl')}</dd></div>
        <div><dt>Triển khai tiếp theo</dt><dd>${countBy('target')}</dd></div>
        <div><dt>Dự kiến GĐ 3–5</dt><dd>${countBy('planned')}</dd></div>
        <div><dt>Tham chiếu giữa service</dt><dd>${crossPairs().length}</dd></div>
      </dl>
      <div class="legend">${badge('impl')} ${badge('target')} ${badge('planned')}
        <span><span class="key pk">PK</span> khóa chính</span><span><span class="key fk">FK</span> khóa ngoại</span><span><span class="key uk">UK</span> duy nhất</span>
        <span>Nét liền: khóa ngoại · nét đứt: tham chiếu sang database khác</span></div>
    </header>

    <section class="block" id="tong-quan">
      <h2>Tổng quan</h2>
      <h3 id="ban-do">Bản đồ service – bảng</h3>
      <p class="lede">Mỗi khung là một service (và database của nó), bên trong là các nhóm bảng. Mũi tên nét liền đi từ bảng con tới bảng cha (khóa ngoại); nét đứt là tham chiếu sang service khác. Màu: xanh = đã triển khai, vàng = triển khai tiếp theo, xám nét đứt = dự kiến.</p>
      ${figure('map', `Bản đồ ${tableCount} bảng theo service và quan hệ giữa các bảng`, { wide: true })}
      <h3 id="kien-truc">Service và database</h3>
      <div class="scroll"><table>
        <thead><tr><th>Service</th><th>Database</th><th>Cổng</th><th>Bảng</th><th>Dữ liệu sở hữu</th></tr></thead>
        <tbody>${services.map((s) => `<tr><td><a href="#svc-${s.key}">${s.name}</a></td><td><code>${s.db}</code></td><td>${s.port}</td><td>${tablesOf(s.key).map((t) => `<a href="#t-${t.name}"><code>${t.name}</code></a>`).join(', ')}</td><td>${esc(s.role)}</td></tr>`).join('')}</tbody>
      </table></div>
      ${figure('overview', 'Bốn service, bốn database và các luồng trao đổi dữ liệu')}
      <h3 id="nguyen-tac">Nguyên tắc thiết kế</h3>
      <ul class="principles">
        <li><b>Ranh giới theo giao dịch</b><span>Dữ liệu phải đổi cùng nhau trong một giao dịch nằm cùng database.</span></li>
        <li><b>Không khóa ngoại xuyên service</b><span>Cột trỏ sang service khác chỉ lưu UUID, kiểm tra ở tầng ứng dụng.</span></li>
        <li><b>Giữ lịch sử, không ghi đè</b><span>Báo giá theo phiên bản; mọi lần đổi trạng thái ghi vào <code>status_histories</code>.</span></li>
        <li><b>Ràng buộc ở database</b><span><code>CHECK</code> cho trạng thái, số tiền; <code>UNIQUE … WHERE</code> cho quy tắc một bản nháp.</span></li>
        <li><b>Snapshot dữ liệu tham chiếu</b><span>Thông tin khách, tên hạng mục được chụp lại tại thời điểm chốt.</span></li>
        <li><b>Outbox cho thông báo</b><span>Event ghi <code>outbox_events</code> cùng giao dịch; Notification chống trùng bằng <code>processed_events</code>.</span></li>
      </ul>
    </section>

    ${services.map((s, i) => serviceSection(s, i + 1)).join('')}

    <section class="block" id="tham-chieu">
      <h2>Tham chiếu giữa các service</h2>
      <p class="lede">Các cột lưu khóa của bản ghi thuộc database khác – không có khóa ngoại vật lý. Giá trị lấy từ access token hoặc được kiểm tra qua API nội bộ trước khi ghi; tài khoản không bị xóa cứng nên tham chiếu cũ luôn còn hiệu lực.</p>
      <p class="legend"><span class="svc-dot" style="--c:#1f5fb8"></span>Identity <span class="svc-dot" style="--c:#0f7356"></span>Event <span class="svc-dot" style="--c:#b07d00"></span>File <span class="svc-dot" style="--c:#a3216f"></span>Notification</p>
      ${figure('cross', `Sơ đồ quan hệ giữa các service – ${crossPairs().length} cặp bảng; mũi tên đi từ bảng có cột tham chiếu tới bảng được tham chiếu`, { wide: true })}
      <div class="scroll"><table>
        <thead><tr><th>Cột</th><th>Service</th><th>Trỏ tới</th><th>Ý nghĩa</th></tr></thead>
        <tbody>${crossRows}</tbody>
      </table></div>
    </section>

    <section class="block" id="trang-thai">
      <h2>Trạng thái và vòng đời</h2>
      <h3>Hồ sơ sự kiện – <code>event_requests.status</code></h3>
      ${figure('state-request', 'Tiếp nhận → Liên hệ → Lập hồ sơ → Đánh giá → Báo giá → Tạo sự kiện')}
      <div class="state-tables">
        <div>${figure('state-quotation', 'Báo giá – quotations.status')}</div>
        <div>${figure('state-event', 'Sự kiện – events.status')}</div>
      </div>
    </section>
    <p class="muted" style="margin-top:24px;font-size:13px">Sinh tự động bằng <code>node docs/erd/build.mjs</code> · nguồn <code>.build/report/v2/erd-model.mjs</code> · ${new Date().toLocaleDateString('vi-VN')}</p>
  </main>
</div>

<dialog class="viewer" id="viewer" aria-label="Xem sơ đồ">
  <div class="viewer-bar"><span id="viewer-title"></span><div class="tools">
    <button type="button" class="zoom-btn" data-act="out" aria-label="Thu nhỏ">−</button>
    <button type="button" class="zoom-btn" data-act="fit">Vừa khung</button>
    <button type="button" class="zoom-btn" data-act="in" aria-label="Phóng to">+</button>
    <button type="button" class="zoom-btn" data-act="close">Đóng</button></div></div>
  <div class="viewer-stage" id="stage"><div id="canvas"></div></div>
</dialog>
<script>
(() => {
  // Tìm bảng / cột: ẩn thẻ bảng không khớp
  const q = document.getElementById('q')
  const cards = [...document.querySelectorAll('.tcard')]
  q.addEventListener('input', () => {
    const term = q.value.trim().toLowerCase()
    for (const card of cards) card.classList.toggle('hidden', !!term && !card.dataset.search.includes(term))
    if (term) { const first = cards.find((c) => !c.classList.contains('hidden')); if (first) first.scrollIntoView({ block: 'start' }) }
  })
  // Hộp phóng to sơ đồ
  const dialog = document.getElementById('viewer'), stage = document.getElementById('stage'), canvas = document.getElementById('canvas')
  let scale = 1, x = 0, y = 0, drag = null
  const apply = () => { canvas.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')' }
  const fit = () => {
    const svg = canvas.querySelector('svg'); if (!svg) return
    const box = svg.getBoundingClientRect(), w = box.width / scale + 40, h = box.height / scale + 40
    scale = Math.min(stage.clientWidth / w, stage.clientHeight / h, 2); x = (stage.clientWidth - w * scale) / 2; y = 0; apply()
  }
  document.querySelectorAll('[data-zoom]').forEach((btn) => btn.addEventListener('click', () => {
    const fig = btn.closest('figure')
    document.getElementById('viewer-title').textContent = fig.querySelector('figcaption').textContent
    canvas.innerHTML = fig.querySelector('.diagram-body').innerHTML
    scale = 1; x = 0; y = 0; apply(); dialog.showModal(); requestAnimationFrame(fit)
  }))
  const zoomAt = (factor, cx, cy) => { const n = Math.min(6, Math.max(.1, scale * factor)); x = cx - (cx - x) * (n / scale); y = cy - (cy - y) * (n / scale); scale = n; apply() }
  stage.addEventListener('wheel', (e) => { e.preventDefault(); const r = stage.getBoundingClientRect(); zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top) }, { passive: false })
  stage.addEventListener('pointerdown', (e) => { drag = { px: e.clientX - x, py: e.clientY - y }; stage.setPointerCapture(e.pointerId); stage.classList.add('dragging') })
  stage.addEventListener('pointermove', (e) => { if (!drag) return; x = e.clientX - drag.px; y = e.clientY - drag.py; apply() })
  stage.addEventListener('pointerup', () => { drag = null; stage.classList.remove('dragging') })
  dialog.querySelector('.tools').addEventListener('click', (e) => {
    const act = e.target.dataset.act
    if (act === 'close') dialog.close()
    if (act === 'fit') fit()
    if (act === 'in' || act === 'out') zoomAt(act === 'in' ? 1.25 : .8, stage.clientWidth / 2, stage.clientHeight / 2)
  })
})()
</script>
</body>
</html>
`

const out = join(here, 'ERD-thiet-ke.html')
writeFileSync(out, html, 'utf8')
console.log(`Đã sinh ${out} · ${tableCount} bảng · ${Object.keys(svg).length} sơ đồ · ${(html.length / 1024).toFixed(0)} KB`)

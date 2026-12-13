// Sinh trang thiết kế ERD (HTML tĩnh) từ model.mjs: node docs/erd/build.mjs
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crossRefs, services, statusMaps, trace } from './model.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const STATE = {
  impl: ['Đã triển khai', 'impl'],
  ext: ['Mở rộng so với tài liệu', 'ext'],
  new: ['Đề xuất bổ sung', 'new'],
}

const allTables = services.flatMap((s) => s.groups.flatMap((g) => g.tables.map((t) => ({ ...t, service: s }))))
const count = (state) => allTables.filter((t) => t.state === state).length
const newCols = allTables.filter((t) => t.state !== 'new').flatMap((t) => t.cols.filter((c) => c[4] === 'new').map((c) => ({ table: t, col: c })))

// ---------- Mermaid ----------
function mType(type) {
  return type.toLowerCase().replace(/\(.*\)/, '')
}
function mKeys(cons) {
  const keys = []
  if (/\bPK\b/.test(cons)) keys.push('PK')
  if (/\bFK\b/.test(cons)) keys.push('FK')
  if (/\bUK\b/.test(cons)) keys.push('UK')
  return keys.join(', ')
}
function mermaid(group) {
  const lines = ['erDiagram']
  for (const t of group.tables) {
    lines.push(`  ${t.name} {`)
    for (const [name, type, cons] of t.cols) lines.push(`    ${mType(type)} ${name}${mKeys(cons) ? ` ${mKeys(cons)}` : ''}`)
    lines.push('  }')
  }
  for (const [a, card, b, label] of group.rels) lines.push(`  ${a} ${card} ${b} : "${label}"`)
  return lines.join('\n')
}

// ---------- HTML pieces ----------
const badge = (state) => `<span class="badge ${STATE[state][1]}">${STATE[state][0]}</span>`
function keyChips(cons) {
  const chips = []
  if (/\bPK\b/.test(cons)) chips.push('<span class="key pk">PK</span>')
  if (/\bFK\b/.test(cons)) chips.push('<span class="key fk">FK</span>')
  if (/\bUK\b/.test(cons)) chips.push('<span class="key uk">UK</span>')
  return chips.join('')
}
function cleanCons(cons) {
  return cons.replace(/\b(PK|UK)\b\s*/g, '').replace(/\bFK\b\s*/g, '').trim() || '—'
}

function tableCard(t) {
  const rows = t.cols.map(([name, type, cons, desc, flag]) => `
          <tr${flag === 'new' ? ' class="row-new"' : flag === 'ext' ? ' class="row-ext"' : ''}>
            <td class="c-name"><code>${esc(name)}</code>${keyChips(cons)}${flag === 'new' ? '<span class="mini new" title="Cột đề xuất bổ sung">+</span>' : flag === 'ext' ? '<span class="mini ext" title="Cột mở rộng đã triển khai">◆</span>' : ''}</td>
            <td class="c-type"><code>${esc(type)}</code></td>
            <td class="c-cons">${esc(cleanCons(cons))}</td>
            <td class="c-desc">${esc(desc)}</td>
          </tr>`).join('')
  const extras = [
    ...(t.uniques ?? []).map((u) => `<li><span class="tag">Ràng buộc</span><code>${esc(u)}</code></li>`),
    ...(t.indexes ?? []).map((i) => `<li><span class="tag">Index</span><code>${esc(i)}</code></li>`),
  ].join('')
  return `
      <article class="tcard" id="t-${t.name}">
        <header class="tcard-head">
          <div class="tcard-title">
            <h4><code>${t.name}</code></h4>
            <span class="tlabel">${esc(t.label)}</span>
          </div>
          <div class="tcard-meta">${badge(t.state)}<span class="source">${esc(t.source)}</span></div>
        </header>
        <p class="tdesc">${esc(t.desc)}</p>
        <div class="scroll">
          <table class="dict">
            <thead><tr><th>Cột</th><th>Kiểu dữ liệu</th><th>Ràng buộc</th><th>Mô tả</th></tr></thead>
            <tbody>${rows}
            </tbody>
          </table>
        </div>
        ${extras ? `<ul class="extras">${extras}</ul>` : ''}
      </article>`
}

function serviceSection(s, index) {
  const tables = s.groups.flatMap((g) => g.tables)
  const stat = (state) => tables.filter((t) => t.state === state).length
  const groups = s.groups.map((g) => `
    <section class="group">
      ${s.groups.length > 1 ? `<h3>${esc(g.title)}</h3>` : ''}
      <figure class="diagram">
        <div class="scroll"><pre class="mermaid">
${esc(mermaid(g))}
        </pre></div>
        <figcaption>Sơ đồ ERD – ${esc(g.title)} · ${g.tables.length} bảng · ký hiệu crow's foot (||: đúng một, o|: không hoặc một, o{: không hoặc nhiều, |{: một hoặc nhiều)</figcaption>
      </figure>
      <div class="tables">${g.tables.map(tableCard).join('')}
      </div>
    </section>`).join('')
  return `
  <section class="service" id="svc-${s.key}">
    <header class="svc-head">
      <p class="eyebrow">Service ${index + 1} / ${services.length}</p>
      <h2>${esc(s.name)}</h2>
      <p class="svc-role">${esc(s.role)}</p>
      <dl class="svc-facts">
        <div><dt>Schema</dt><dd><code>${s.schema}</code></dd></div>
        <div><dt>Database (dev)</dt><dd><code>${s.db}</code></dd></div>
        <div><dt>Cổng</dt><dd><code>${s.port}</code></dd></div>
        <div><dt>Số bảng</dt><dd>${tables.length} <span class="muted">(${stat('impl') + stat('ext')} đã có · ${stat('new')} đề xuất)</span></dd></div>
      </dl>
    </header>${groups}
  </section>`
}

const overview = `flowchart LR
  FE["Frontend React"] --> GW["API Gateway"]
  GW --> AUTH["Auth Service<br/>auth_schema · 4 bảng"]
  GW --> USER["User Service<br/>user_schema · 7 bảng"]
  GW --> EVENT["Event Service<br/>event_schema · ${services[2].groups.flatMap((g) => g.tables).length} bảng"]
  GW --> FILE["File Service<br/>file_schema · 3 bảng"]
  GW --> NOTI["Notification Service<br/>notification_schema · 3 bảng"]
  AUTH -. "user_id (UUID)" .-> USER
  EVENT -. "customer_id, user_id" .-> USER
  FILE -. "task_id, event_id" .-> EVENT
  EVENT -. "document_id" .-> FILE
  NOTI -. "user_id" .-> USER
  NOTI -. "reference_id" .-> EVENT`

const toc = services.map((s) => `<li><a href="#svc-${s.key}">${esc(s.name)}</a><ul>${s.groups.flatMap((g) => g.tables).map((t) => `<li><a href="#t-${t.name}"><code>${t.name}</code></a></li>`).join('')}</ul></li>`).join('')

const gapTables = allTables.filter((t) => t.state === 'new')
const html = `<title>Thiết kế ERD Evora</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&family=Fraunces:opsz,wght@9..144,500;9..144,600&family=JetBrains+Mono:wght@400;500&display=swap">
<style>
/* Bố cục: mục lục cố định bên trái (màn rộng) + cột nội dung; mỗi service là một chương, mỗi bảng là một thẻ data dictionary */
:root {
  --bg: #f6f5fa; --surface: #ffffff; --surface-2: #f0eef7; --ink: #191530; --muted: #5f5a75; --line: #e1ddeb;
  --accent: #6d28d9; --accent-soft: #ede7fb;
  --impl: #0f7356; --impl-soft: #e3f4ed; --ext: #1f5fb8; --ext-soft: #e5eefb; --new: #9a5300; --new-soft: #fcefdc;
  --pk: #8a4b00; --fk: #1f5fb8; --uk: #6d28d9;
  --font-display: 'Fraunces', Georgia, 'Times New Roman', serif;
  --font-body: 'Be Vietnam Pro', 'Segoe UI', system-ui, sans-serif;
  --font-mono: 'JetBrains Mono', ui-monospace, Consolas, monospace;
}
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {
  --bg: #121019; --surface: #1a1724; --surface-2: #221e2e; --ink: #ece9f5; --muted: #a49fb8; --line: #2f2a3d;
  --accent: #b69cff; --accent-soft: #2b2342; --impl: #5fd3ad; --impl-soft: #133027; --ext: #8db8ff; --ext-soft: #182a45;
  --new: #f2b360; --new-soft: #3a2a13; --pk: #f2b360; --fk: #8db8ff; --uk: #b69cff; color-scheme: dark } }
:root[data-theme="dark"] {
  --bg: #121019; --surface: #1a1724; --surface-2: #221e2e; --ink: #ece9f5; --muted: #a49fb8; --line: #2f2a3d;
  --accent: #b69cff; --accent-soft: #2b2342; --impl: #5fd3ad; --impl-soft: #133027; --ext: #8db8ff; --ext-soft: #182a45;
  --new: #f2b360; --new-soft: #3a2a13; --pk: #f2b360; --fk: #8db8ff; --uk: #b69cff; color-scheme: dark }
* { box-sizing: border-box }
body { background: var(--bg); color: var(--ink); font: 15px/1.6 var(--font-body); padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); padding-block: 0 64px }
code { font-family: var(--font-mono); font-size: .86em }
a { color: var(--accent) }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px }
.layout { max-width: 1320px; margin: 0 auto; display: grid; grid-template-columns: 250px minmax(0, 1fr); gap: 40px }
.toc { position: sticky; top: env(safe-area-inset-top, 0px); align-self: start; max-height: 100vh; overflow-y: auto; padding-block: 32px; font-size: 13px }
.toc h2 { font: 600 11px/1 var(--font-body); letter-spacing: .14em; text-transform: uppercase; color: var(--muted); margin: 0 0 12px }
.toc ul { list-style: none; margin: 0; padding: 0 }
.toc > ul > li { margin-bottom: 14px }
.toc > ul > li > a { font-weight: 600; color: var(--ink); text-decoration: none }
.toc ul ul { margin-top: 6px; padding-left: 10px; border-left: 1px solid var(--line) }
.toc ul ul a { color: var(--muted); text-decoration: none; display: block; padding: 1px 0 }
.toc ul ul a:hover, .toc > ul > li > a:hover { color: var(--accent) }
main { min-width: 0; padding-block: 40px }
.hero { padding-bottom: 32px; border-bottom: 1px solid var(--line) }
.eyebrow { font: 600 11px/1 var(--font-body); letter-spacing: .16em; text-transform: uppercase; color: var(--accent); margin: 0 0 12px }
h1 { font: 600 clamp(30px, 4vw, 44px)/1.12 var(--font-display); margin: 0; letter-spacing: -.01em; text-wrap: balance }
.lede { max-width: 68ch; color: var(--muted); margin: 14px 0 0 }
.stats { display: flex; flex-wrap: wrap; gap: 28px; margin: 24px 0 0; padding: 0 }
.stats div { display: flex; flex-direction: column }
.stats dt { order: 2; font-size: 12px; color: var(--muted) }
.stats dd { margin: 0; font: 600 28px/1.1 var(--font-display); font-variant-numeric: tabular-nums }
.legend { display: flex; flex-wrap: wrap; gap: 10px 18px; margin-top: 22px; font-size: 13px; color: var(--muted); align-items: center }
.badge { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 600; padding: 2px 9px; border-radius: 999px; white-space: nowrap }
.badge::before { content: ""; width: 6px; height: 6px; border-radius: 50% ; background: currentColor }
.badge.impl { color: var(--impl); background: var(--impl-soft) } .badge.ext { color: var(--ext); background: var(--ext-soft) } .badge.new { color: var(--new); background: var(--new-soft) }
.key { font: 600 10px/1 var(--font-mono); padding: 2px 4px; border-radius: 4px; margin-left: 6px; border: 1px solid currentColor }
.key.pk { color: var(--pk) } .key.fk { color: var(--fk) } .key.uk { color: var(--uk) }
.mini { margin-left: 6px; font-weight: 700; font-size: 12px } .mini.new { color: var(--new) } .mini.ext { color: var(--ext) }
section.block { padding-block: 36px; border-bottom: 1px solid var(--line) }
section.block h2, .svc-head h2 { font: 600 28px/1.2 var(--font-display); margin: 0 0 10px; text-wrap: balance }
.principles { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px 28px; padding: 0; margin: 18px 0 0; list-style: none }
.principles li { min-width: 0 }
.principles b { display: block; font-size: 14px; margin-bottom: 2px }
.principles span { color: var(--muted); font-size: 14px }
.service { padding-block: 44px; border-bottom: 1px solid var(--line) }
.svc-role { max-width: 70ch; color: var(--muted); margin: 0 }
.svc-facts { display: flex; flex-wrap: wrap; gap: 10px 32px; margin: 18px 0 0 }
.svc-facts dt { font-size: 11px; letter-spacing: .1em; text-transform: uppercase; color: var(--muted) }
.svc-facts dd { margin: 2px 0 0; font-weight: 500 }
.muted { color: var(--muted); font-weight: 400 }
.group { margin-top: 30px }
.group h3 { font: 600 19px/1.3 var(--font-display); margin: 0 0 14px }
.diagram { margin: 0; background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 16px }
.diagram figcaption { font-size: 12px; color: var(--muted); margin-top: 10px }
.scroll { overflow-x: auto; max-width: 100% }
pre.mermaid { margin: 0; background: transparent; font-size: 12px; min-width: min(100%, 640px) }
.tables { display: grid; gap: 18px; margin-top: 18px }
.tcard { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 18px 18px 14px; min-width: 0; scroll-margin-top: 16px }
.tcard-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px 16px; align-items: baseline }
.tcard-title { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px }
.tcard h4 { margin: 0; font-size: 17px } .tcard h4 code { font-size: 16px; font-weight: 500 }
.tlabel { color: var(--muted); font-size: 14px }
.tcard-meta { display: flex; flex-wrap: wrap; gap: 8px; align-items: center }
.source { font-size: 12px; color: var(--muted); font-family: var(--font-mono) }
.tdesc { margin: 8px 0 12px; color: var(--muted); font-size: 14px; max-width: 80ch }
table { border-collapse: collapse; width: 100%; font-size: 13.5px }
th { text-align: left; font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); font-weight: 600; padding: 8px 10px; border-bottom: 1px solid var(--line); white-space: nowrap }
td { padding: 7px 10px; border-bottom: 1px solid var(--line); vertical-align: top }
tbody tr:last-child td { border-bottom: 0 }
.dict { min-width: 720px }
.c-name { white-space: nowrap } .c-type { white-space: nowrap; color: var(--muted) } .c-cons { font-size: 12.5px; color: var(--muted); min-width: 140px } .c-desc { min-width: 220px }
.row-new { background: var(--new-soft) } .row-ext { background: var(--ext-soft) }
.extras { list-style: none; margin: 12px 0 0; padding: 10px 0 0; border-top: 1px dashed var(--line); display: flex; flex-wrap: wrap; gap: 6px 18px; font-size: 12.5px }
.tag { font-size: 10.5px; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); margin-right: 6px }
.plain { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 6px 8px; margin-top: 16px }
.plain table { min-width: 640px }
.plain td code { white-space: normal; word-break: break-word }
.status-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 460px), 1fr)); gap: 16px; margin-top: 16px }
.status-grid h3 { font: 600 15px/1.4 var(--font-body); margin: 6px 6px 8px }
.gap-list { columns: 2 280px; column-gap: 32px; padding-left: 18px; margin: 14px 0 0 }
.gap-list li { break-inside: avoid; margin-bottom: 6px }
.note { margin-top: 14px; padding: 12px 14px; border-radius: 10px; background: var(--accent-soft); font-size: 14px; max-width: 90ch }
@media (max-width: 960px) { .layout { grid-template-columns: minmax(0, 1fr); gap: 0 } .toc { display: none } main { padding-block: 24px } }
@media (prefers-reduced-motion: reduce) { * { scroll-behavior: auto !important } }
html { scroll-behavior: smooth }
</style>

<div class="layout">
  <nav class="toc" aria-label="Mục lục">
    <h2>Mục lục</h2>
    <ul>
      <li><a href="#nguyen-tac">Nguyên tắc thiết kế</a></li>
      <li><a href="#tong-quan">Tổng quan liên service</a></li>
      ${toc}
      <li><a href="#tham-chieu">Tham chiếu liên service</a></li>
      <li><a href="#trang-thai">Bảng trạng thái</a></li>
      <li><a href="#truy-vet">Truy vết yêu cầu</a></li>
      <li><a href="#thay-doi">Thay đổi cần migration</a></li>
    </ul>
  </nav>
  <main>
    <header class="hero">
      <p class="eyebrow">Đồ án tốt nghiệp · Hệ thống quản lý tổ chức sự kiện Evora</p>
      <h1>Thiết kế ERD chi tiết theo từng service</h1>
      <p class="lede">Bám theo <b>Thiết kế ERD &amp; Data Dictionary v1.0</b>, <b>Tài liệu kiến trúc Microservice Hexagonal v1.0</b> (§6, §7), <b>Mô tả Use Case v2.0</b> và <b>Yêu cầu chức năng v1.1</b>. Mỗi service sở hữu một schema riêng; bảng nào đã có trong migration hiện tại, bảng nào đề xuất bổ sung để đáp ứng use case đều được đánh dấu.</p>
      <dl class="stats">
        <div><dt>Service có dữ liệu</dt><dd>${services.length}</dd></div>
        <div><dt>Bảng</dt><dd>${allTables.length}</dd></div>
        <div><dt>Đã triển khai</dt><dd>${count('impl') + count('ext')}</dd></div>
        <div><dt>Đề xuất bổ sung</dt><dd>${count('new')}</dd></div>
      </dl>
      <div class="legend">
        ${badge('impl')} ${badge('ext')} ${badge('new')}
        <span><span class="key pk">PK</span> khóa chính</span><span><span class="key fk">FK</span> khóa ngoại trong cùng schema</span><span><span class="key uk">UK</span> duy nhất</span>
        <span><b class="mini new">+</b> cột đề xuất</span><span><b class="mini ext">◆</b> cột mở rộng đã có</span>
      </div>
    </header>

    <section class="block" id="nguyen-tac">
      <p class="eyebrow">Nguyên tắc</p>
      <h2>Nguyên tắc thiết kế dữ liệu</h2>
      <ul class="principles">
        <li><b>Mỗi service một schema</b><span>auth_schema, user_schema, event_schema, file_schema, notification_schema trên một PostgreSQL (KT §6); production có thể tách thành database riêng.</span></li>
        <li><b>Không FK xuyên service</b><span>Tham chiếu sang service khác lưu dạng UUID logic; tính toàn vẹn được kiểm tra qua API (KT §7). Ghi chú “→ schema.bảng” trong cột Mô tả.</span></li>
        <li><b>Khóa chính UUID</b><span>gen_random_uuid(); auth_accounts.user_id và users.id dùng chung một UUID cho cùng một người.</span></li>
        <li><b>Tiền tệ BIGINT (VND)</b><span>Thay DECIMAL(14,2) của ERD v1.0: VND không có phần lẻ, tránh sai số; tổng tiền kiểm tra tràn số ở tầng nghiệp vụ.</span></li>
        <li><b>Thời gian TIMESTAMPTZ</b><span>Lưu UTC, hiển thị theo múi giờ người dùng; created_at / updated_at ở mọi bảng nghiệp vụ.</span></li>
        <li><b>Trạng thái là mã chữ thường + CHECK</b><span>Mã ổn định (ví dụ in_progress) ánh xạ sang nhãn tiếng Việt của Use Case; mọi lần đổi trạng thái ghi status_histories.</span></li>
        <li><b>Không xóa cứng dữ liệu nghiệp vụ</b><span>Yêu cầu, báo giá, sự kiện dùng ON DELETE RESTRICT; người dùng chuyển status inactive thay vì xóa.</span></li>
        <li><b>Bảo mật dữ liệu</b><span>Mật khẩu Argon2id, refresh token &amp; OTP chỉ lưu SHA-256; dữ liệu khách chỉ hiển thị khi is_customer_visible = true.</span></li>
      </ul>
    </section>

    <section class="block" id="tong-quan">
      <p class="eyebrow">Kiến trúc dữ liệu</p>
      <h2>Tổng quan liên service</h2>
      <p class="lede">Đường liền: lời gọi API qua Gateway. Đường chấm: tham chiếu UUID logic giữa các schema (không có khóa ngoại vật lý).</p>
      <figure class="diagram" style="margin-top:16px"><div class="scroll"><pre class="mermaid">
${esc(overview)}
      </pre></div></figure>
    </section>
${services.map(serviceSection).join('')}

    <section class="block" id="tham-chieu">
      <p class="eyebrow">KT §7</p>
      <h2>Tham chiếu liên service</h2>
      <div class="plain scroll"><table>
        <thead><tr><th>Cột tham chiếu</th><th>Trỏ tới</th><th>Cách đảm bảo nhất quán</th></tr></thead>
        <tbody>${crossRefs.map(([a, b, c]) => `<tr><td><code>${esc(a)}</code></td><td><code>${esc(b)}</code></td><td>${esc(c)}</td></tr>`).join('')}</tbody>
      </table></div>
    </section>

    <section class="block" id="trang-thai">
      <p class="eyebrow">Use Case v2.0 · Bảng trạng thái</p>
      <h2>Ánh xạ trạng thái tài liệu ↔ mã lưu trong database</h2>
      <p class="lede">Use Case gọi chung “Hồ sơ sự kiện” cho cả giai đoạn yêu cầu và sự kiện. Dữ liệu tách làm hai bảng: trạng thái 1–9 nằm ở <code>event_requests</code>, 10–17 nằm ở <code>events</code> sau khi sự kiện được tạo.</p>
      <div class="status-grid">${statusMaps.map((m) => `
        <div class="plain"><h3>${esc(m.title)}</h3><table>
          <thead><tr><th>#</th><th>Trạng thái (tài liệu)</th><th>Bảng</th><th>Mã lưu trữ</th></tr></thead>
          <tbody>${m.rows.map(([n, label, table, code]) => `<tr><td>${n}</td><td>${esc(label)}</td><td><code>${esc(table)}</code></td><td><code>${esc(code)}</code></td></tr>`).join('')}</tbody>
        </table></div>`).join('')}
      </div>
    </section>

    <section class="block" id="truy-vet">
      <p class="eyebrow">Truy vết</p>
      <h2>Yêu cầu chức năng → bảng dữ liệu</h2>
      <div class="plain scroll"><table>
        <thead><tr><th>Mã</th><th>Chức năng</th><th>Bảng</th></tr></thead>
        <tbody>${trace.map(([code, fn, tables]) => `<tr><td><code>${esc(code)}</code></td><td>${esc(fn)}</td><td><code>${esc(tables)}</code></td></tr>`).join('')}</tbody>
      </table></div>
    </section>

    <section class="block" id="thay-doi">
      <p class="eyebrow">Lộ trình triển khai</p>
      <h2>Thay đổi cần migration so với code hiện tại</h2>
      <p class="lede">${gapTables.length} bảng mới và ${newCols.length} cột mới cần thêm để dữ liệu đáp ứng đủ Use Case. Thêm bằng migration mới, không sửa migration cũ.</p>
      <h3 style="font:600 16px/1.4 var(--font-body);margin:20px 0 0">Bảng mới</h3>
      <ul class="gap-list">${gapTables.map((t) => `<li><code>${t.service.schema}.${t.name}</code> – ${esc(t.label)} <span class="muted">(${esc(t.source)})</span></li>`).join('')}</ul>
      <h3 style="font:600 16px/1.4 var(--font-body);margin:20px 0 0">Cột mới trên bảng đã có</h3>
      <ul class="gap-list">${newCols.map(({ table, col }) => `<li><code>${table.name}.${col[0]}</code> – ${esc(col[3])}</li>`).join('')}</ul>
      <h3 style="font:600 16px/1.4 var(--font-body);margin:20px 0 0">Mở rộng CHECK trạng thái</h3>
      <ul class="gap-list">
        <li><code>events.status</code>: thêm <code>waiting_plan</code> (thay <code>new</code>), <code>plan_review</code>, <code>plan_approved</code>, <code>paused</code></li>
        <li><code>event_tasks.status</code>: thêm <code>pending_review</code> (Chờ xác nhận hoàn thành – UC-12)</li>
        <li><code>event_requests.status</code>: thêm CHECK cho 12 mã hiện có (hiện chưa có ràng buộc)</li>
      </ul>
      <p class="note">Bảng của File Service và Notification Service thuộc hai service chưa được xây dựng; trong MVP, giao diện đang ẩn các chức năng phụ thuộc (minh chứng, tài liệu, thông báo, email) ở chế độ kết nối API.</p>
    </section>
  </main>
</div>
`

const out = join(here, 'ERD-thiet-ke-v1.html')
writeFileSync(out, html, 'utf8')
console.log(`Đã sinh ${out} · ${allTables.length} bảng · ${count('new')} đề xuất · ${newCols.length} cột mới`)

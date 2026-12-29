// Small helpers for drawing the page: safe HTML templates, and an updater that
// changes only what's different so typing, focus and scrolling aren't disturbed.

class Safe { constructor(text) { this.text = text } }
const escape = s => String(s).replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`)
const flat = v => v instanceof Safe ? v.text : Array.isArray(v) ? v.map(flat).join('') : v == null || v === false || v === true ? '' : escape(v)
/// Everything put into a template is escaped unless it came from another template.
export const h = (parts, ...values) => new Safe(parts.reduce((out, part, i) => out + part + (i < values.length ? flat(values[i]) : ''), ''))

let handlers = []
/// Attaches a function to an element: <button ${on('click', () => …)}>
export const on = (event, run) => { handlers.push(run); return new Safe(` data-${event}="${handlers.length - 1}" `) }
export const flag = (name, yes) => new Safe(yes ? ` ${name} ` : '')

const inputs = new Set(['INPUT', 'TEXTAREA', 'SELECT'])
const keyOf = n => n.nodeType === 1 ? n.getAttribute('data-key') : null

function update(old, next) {
  if (old.nodeType === 3) { if (old.data !== next.data) old.data = next.data; return }
  for (const { name } of [...old.attributes]) if (!next.hasAttribute(name)) old.removeAttribute(name)
  for (const { name, value } of next.attributes) if (old.getAttribute(name) !== value) old.setAttribute(name, value)
  if (old.tagName === 'TEXTAREA') {
    if (next.hasAttribute('data-value') && old !== document.activeElement && old.value !== next.getAttribute('data-value')) old.value = next.getAttribute('data-value')
    return
  }
  children(old, next)
  if (!inputs.has(old.tagName)) return
  if (old.type === 'checkbox') old.checked = next.hasAttribute('checked')
  else if (old.tagName === 'SELECT') old.value = next.value
  else if (next.hasAttribute('value') && old !== document.activeElement && old.value !== next.getAttribute('value')) old.value = next.getAttribute('value')
}

function children(old, next) {
  const keyed = new Map([...old.childNodes].filter(keyOf).map(n => [keyOf(n), n]))
  let at = old.firstChild
  for (const want of [...next.childNodes]) {
    const key = keyOf(want)
    let have = key ? keyed.get(key) : at
    if (have && (have.nodeType !== want.nodeType || have.nodeName !== want.nodeName || keyOf(have) !== key)) have = null
    if (!have) { fill(want); old.insertBefore(want, at); continue }
    if (have === at) at = at.nextSibling; else old.insertBefore(have, at)
    update(have, want)
  }
  while (at) { const gone = at; at = at.nextSibling; gone.remove() }
}
const fill = n => { if (n.querySelectorAll) for (const t of [n, ...n.querySelectorAll('textarea')]) if (t.tagName === 'TEXTAREA' && t.hasAttribute('data-value')) t.value = t.getAttribute('data-value') }

/// Draws each root's contents again: draw([[element, () => h`…`], …])
export function draw(roots) {
  handlers = []
  for (const [root, view] of roots) {
    const page = document.createElement('template')
    page.innerHTML = flat(view())
    children(root, page.content)
  }
}

const find = (event, name) => event.target.closest?.(`[data-${name}]`)
const run = (element, name, ...args) => handlers[element.getAttribute(`data-${name}`)]?.(...args)
export function listen(after) {
  for (const name of ['click', 'dblclick', 'contextmenu', 'pointerdown', 'input', 'change']) document.addEventListener(name, event => {
    const element = find(event, name)
    if (!element) return
    if (name === 'contextmenu') event.preventDefault()
    run(element, name, event, element)
    after()
  })
  // data-enter fields hand over their text and clear.
  document.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return
    const element = find(event, 'enter')
    if (element) { const text = element.value.trim(); if (text) { element.value = ''; run(element, 'enter', text); after() }; event.preventDefault() }
    else if (event.target.matches?.('input[data-change]:not([type=checkbox])')) event.target.blur()
    else if (event.target.matches?.('#dialog input')) document.querySelector('#dialog .buttons:last-child .main:enabled')?.click()
  })
}
/// Saves a field that's still being typed in before the screen changes.
export const commit = () => document.activeElement?.blur?.()

// Simple line icons, drawn on a 24-point grid.
const shapes = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/>',
  cap: '<path d="M2.5 9.5 12 5l9.5 4.5L12 14zM6.5 11.5V16c3 2.5 8 2.5 11 0v-4.5M21.5 9.5V15"/>',
  note: '<rect x="5" y="4" width="14" height="16" rx="2"/><path d="M8.5 9h7M8.5 12.5h7M8.5 16h4"/>',
  star: '<path d="m12 4 1.8 5.2L19 11l-5.2 1.8L12 18l-1.8-5.2L5 11l5.2-1.8zM19 16v4M17 18h4"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3M6 6l2.1 2.1M15.9 15.9 18 18M6 18l2.1-2.1M15.9 8.1 18 6"/><circle cx="12" cy="12" r="6.2"/>',
  wind: '<path d="M3 9h11a2.5 2.5 0 1 0-2.4-3.2M3 13h15a2.5 2.5 0 1 1-2.4 3.2M3 17h7"/>',
  flag: '<path d="M6 21V4M6 5h11l-2.5 4L17 13H6"/>', list: '<path d="M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01"/>',
  drop: '<path d="M12 3.5s6 6.4 6 10.7a6 6 0 0 1-12 0C6 9.9 12 3.5 12 3.5z"/>', moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>',
  run: '<path d="M3 12h4l2.5-7 4.5 14 2.5-7H21"/>', repeat: '<path d="M5 11V9a2 2 0 0 1 2-2h11M15 4l3 3-3 3M19 13v2a2 2 0 0 1-2 2H6M9 20l-3-3 3-3"/>',
  book: '<path d="M12 6.5C9.5 4.8 6.5 4.8 4 5.5V18c2.5-.7 5.5-.7 8 1 2.5-1.7 5.5-1.7 8-1V5.5c-2.5-.7-5.5-.7-8 1zM12 6.5V19"/>',
  bars: '<path d="M5 19v-5M10 19V9M15 19v-7M20 19V5"/>', tray: '<path d="M4 13.5 6.5 5h11L20 13.5V19H4zM4 13.5h5l1 2h4l1-2h5"/>',
  flame: '<path d="M12 21a6 6 0 0 0 6-6c0-4-3.5-5.5-4-11-3 2-4 4.5-3.8 7C9 10.5 8.5 9.5 8.5 8.5 7 10 6 12.5 6 15a6 6 0 0 0 6 6z"/>',
  pencil: '<path d="M5 19l1-4L16 5l3 3L9 18z"/>', picture: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m5 17 5-4 3 2.5 3-3 4 4"/>',
  grid: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>', left: '<path d="m14.5 6-6 6 6 6"/>', right: '<path d="m9.5 6 6 6-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', close: '<path d="M6 6l12 12M18 6 6 18"/>', check: '<path d="m6 12.5 4 4 8-9"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>', trash: '<path d="M5 7h14M10 4h4M7 7l1 13h8l1-13"/>', undo: '<path d="M4 5v5h5M4.5 10A8 8 0 1 1 4 14"/>',
  up: '<path d="m6 14.5 6-6 6 6"/>', down: '<path d="m6 9.5 6 6 6-6"/>',
}
export const icon = (name, more = '') => new Safe(`<svg class="icon ${more}" viewBox="0 0 24 24" aria-hidden="true">${shapes[name]}</svg>`)

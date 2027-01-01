// The phone's own layout around the screens shared with the Windows app.
import * as c from './core.mjs'
import { createStore, date, time } from './store.mjs'
import { commit, draw, flag, h, icon, listen, on } from './ui.mjs'
import * as screens from './screens.mjs'
import { chooseFiles, host, sendFile, session, syncMemory } from './host.mjs'
import { createServer, createSync } from './sync.mjs'
import { supabase } from './config.mjs'

window.host = host
const s = createStore(host)
const u = { menu: null, dialog: null, skip: 0, search: '', year: null, newMinutes: 30, adding: false, reading: false, banner: null }
const server = supabase.url ? createServer(supabase, session) : null, sync = server && createSync(s, server, syncMemory), syncing = () => !!server?.signedIn()
let after = [], held = false
const $ = selector => document.querySelector(selector)
const app = {
  s, u,
  then: run => after.push(run),
  focus: selector => app.then(() => $(selector)?.focus()),
  go: screen => { commit(); s.go(screen); u.reading = false; if (screen === 'Week') s.day = s.now },
  openDay: run => { commit(); run() },
  menu: (event, items) => { u.menu = items.filter(Boolean); app.focus('.menu button') },
  dialog: view => { u.dialog = view },
  close: () => { u.dialog = null },
  confirm: (title, text, label, run) => app.dialog(() => h`<div class="sheet"><div class="form"><b>${title}</b><p class="soft">${text}</p></div>
    <div class="buttons"><button class="pill grow" ${on('click', app.close)}>Cancel</button><button class="pill danger grow" ${on('click', () => { app.close(); run() })}>${label}</button></div></div>`),
  addPictures: () => app.choosePictures(true, s.addPictures),
  /// Saves smaller copies, turned the right way up and without location or camera details.
  async choosePictures(many, use) {
    const files = await chooseFiles('image/*', many)
    if (!files.length || u.adding) return
    u.adding = true; redraw()
    const names = []
    for (const file of files) try {
      const image = await createImageBitmap(file), scale = Math.min(1, 1600 / Math.max(image.width, image.height)), canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale))
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height); image.close()
      const name = `${c.uid()}.jpg`
      await host.savePicture(name, await new Promise((done, fail) => canvas.toBlob(b => b ? done(b) : fail(new Error('empty')), 'image/jpeg', 0.85)))
      names.push(name)
    } catch { /* counted below */ }
    u.adding = false
    if (names.length) use(names)
    const failed = files.length - names.length
    if (failed) s.message = failed === 1 ? "One picture couldn't be added." : `${failed} pictures couldn't be added.`
    redraw()
  },
}

// MARK: Backup

async function backUp() {
  commit(); s.flush()
  if (await sendFile(`Daymark ${c.dayKey(new Date())}.json`, JSON.stringify(s.data, null, 2))) { host.remember('daymark-backed-up', c.dayKey(new Date())); redraw() }
}
async function restore() {
  const [file] = await chooseFiles('.json,application/json')
  if (!file) return
  let data
  try { data = c.readData(await file.text()) } catch { s.message = "That isn't a Daymark planner. Choose a backup, or data.json from the Mac or Windows app."; return redraw() }
  const n = data.classes.length + data.goals.length + data.life.habits.length + data.blocks.length + data.life.todos.length + data.notes.length
  app.confirm('Replace the planner on this phone?', `The file has ${n} items. Everything on this phone ${syncing() ? 'and your other synced devices' : 'now'} will be replaced. You can undo right after.`, 'Replace', async () => {
    // Pictures aren't in the file, so forget any this phone doesn't have.
    const look = data.settings.look
    if (look?.pictureNames) { const have = await Promise.all(look.pictureNames.map(host.hasPicture)); look.pictureNames = look.pictureNames.filter((_, i) => have[i]) }
    if (look?.background && !await host.hasPicture(look.background)) delete look.background
    s.focus = null
    s.change(d => { for (const k of Object.keys(d)) delete d[k]; Object.assign(d, data) }, 'Planner replaced')
    app.go('Today'); redraw()
  })
  redraw()
}

// MARK: Sync

const syncStatus = () => !syncing() ? server.account()?.user ? 'Signed out. Sign in to carry on.' : 'Keep your devices the same'
  : sync.state === 'syncing' && !sync.last ? 'Syncing…' : sync.state === 'offline' ? 'Offline. Changes will sync later.' : sync.state === 'failed' ? "Couldn't sync. Tap for details." : sync.last ? `Synced at ${time(sync.last)}` : 'On'

function syncDialog() {
  let email = server.account()?.email ?? '', password = '', busy = false, error = null
  const signIn = async () => {
    if (busy || !email.trim() || !password) return
    busy = true; error = null; redraw()
    try {
      if (await server.signIn(email.trim(), password)) sync.forget()
      password = ''; await sync.now()
    } catch (e) { error = e.message }
    busy = false; redraw()
  }
  const leave = () => app.confirm('Stop syncing on this phone?', 'Your planner stays here, but changes stop going to and from your other devices.', 'Sign out', async () => { await server.signOut(); redraw() })
  app.dialog(() => syncing() && !busy ? h`<div class="sheet"><div class="form" data-key="on"><b>Sync is on</b><p class="soft">${server.account().email}</p><p>${sync.error ?? syncStatus()}</p><p class="small soft">Pictures and the cards you show on Today stay separate on each device.</p></div>
      <div class="buttons"><button class="pill danger" ${on('click', leave)}>Sign out</button><span class="grow"></span><button class="pill" ${on('click', () => { sync.now() })}>Sync now</button><button class="main" ${on('click', app.close)}>Done</button></div></div>`
    : h`<div class="sheet"><div class="form" data-key="off"><b>Sign in to sync</b><p class="small soft">What's on this phone joins your synced planner. Your planner is then also stored online, in this Daymark's Supabase database.</p>
      <label>Email<input type="email" name="email" autocomplete="username" autocapitalize="none" value="${email}" ${on('input', (_, e) => { email = e.value })}></label>
      <label>Password<input type="password" name="password" autocomplete="current-password" value="${password}" ${on('input', (_, e) => { password = e.value })}></label>
      ${error && h`<p class="danger" role="alert">${error}</p>`}</div>
      <div class="buttons"><span class="grow"></span><button class="pill" ${on('click', app.close)}>Cancel</button><button class="main" ${flag('disabled', busy || !email.trim() || !password)} ${on('click', signIn)}>${busy ? 'Signing in…' : 'Sign in'}</button></div></div>`)
}

// MARK: Screens

const tabs = { Today: 'sun', Week: 'calendar', Goals: 'target', Notes: 'note', More: 'list' }
const inMore = ['More', 'Classes', 'Year'], focusYear = () => s.now.getFullYear() + (s.now.getMonth() === 11 ? 1 : 0)
const pages = {
  Today: () => h`${screens.Today(app)}${!s.editingCards && !s.pastDay && h`<button class="pill wide" ${on('click', () => { commit(); s.editingCards = true; app.then(() => { $('main').scrollTop = 0 }) })}>Edit cards</button>`}`,
  Week: week, More: more,
  Goals: () => screens.Goals(app), Notes: () => screens.Notes(app), Classes: () => screens.Classes(app), Year: () => screens.Year(app),
}

/// A week of days across the top, with one day's schedule below.
function week() {
  const day = c.midnight(s.day), first = c.addDays(day, -day.getDay()), days = Array.from({ length: 7 }, (_, i) => c.addDays(first, i)), others = s.data.settings.otherClasses ?? true
  const items = c.itemsOn(day, s.data, others), due = s.data.life.todos.filter(t => !c.isDone(t) && t.due && c.sameDay(t.due, day)), move = n => () => { s.day = c.addDays(s.day, n) }
  const start = c.sameDay(day, s.now) ? c.atMinute(day, Math.min(1380, (s.now.getHours() + 1) * 60)) : c.atMinute(day, s.data.settings.dayStartHour * 60)
  return h`<div class="row"><b class="grow">${date(first, { month: 'long', day: 'numeric' })} to ${date(days[6], { month: 'long', day: 'numeric' })}</b>
      <button class="pill" aria-label="Previous week" ${on('click', move(-7))}>${icon('left')}</button><button class="pill" ${on('click', () => { s.day = s.now })}>Today</button><button class="pill" aria-label="Next week" ${on('click', move(7))}>${icon('right')}</button></div>
    <div class="daystrip">${days.map(d => { const n = c.itemsOn(d, s.data, others).length
      return h`<button class="${c.sameDay(d, day) ? 'on' : ''} ${c.sameDay(d, s.now) ? 'now' : ''}" aria-pressed="${c.sameDay(d, day) ? 'true' : 'false'}" aria-label="${date(d, { weekday: 'long', month: 'long', day: 'numeric' })}, ${n} planned" ${on('click', () => { s.day = d })}><span class="small">${date(d, { weekday: 'narrow' })}</span><span class="number">${d.getDate()}</span><i>${'•'.repeat(Math.min(3, n))}</i></button>` })}</div>
    <section class="panel stack agenda"><div class="row"><h2 class="grow">${date(day, { weekday: 'long', month: 'short', day: 'numeric' })}</h2><button class="main" ${on('click', () => screens.editBlock(app, c.newBlock({ start })))}>Add</button></div>
      ${due.map(t => h`<div class="row" data-key="${t.id}"><button class="check" aria-label="Mark ${t.title} done" ${on('click', () => s.toggleTodo(t.id))}></button><span class="grow one">${t.title}</span><span class="small accent">Due</span></div>`)}
      ${items.map(item => screens.planRow(app, item))}
      ${!items.length && !due.length && h`<p class="soft">Nothing planned.</p>`}</section>
    <div class="fields">${screens.add('Or type it: dinner fri 7:30pm', s.sort, 'week')}</div>
    ${s.data.classes.some(x => x.viewOnly) && h`<label class="row panel choice"><span class="grow">Show other classes</span><input type="checkbox" role="switch" ${flag('checked', others)} ${on('change', (_, e) => s.set('otherClasses', e.checked))}></label>`}`
}

function more() {
  const row = (art, title, detail, run) => h`<button class="choice row" ${on('click', run)}>${icon(art, 'accent')}<span class="grow"><div class="strong">${title}</div>${detail && h`<div class="small soft">${detail}</div>`}</span>${icon('right', 'soft')}</button>`
  const saved = host.recall('daymark-backed-up')
  return h`<div class="panel choices">${row('cap', 'Classes', s.data.classes.length ? `${s.data.classes.length} in your schedule` : 'Plan around your classes', () => app.go('Classes'))}${row('star', `${focusYear()}`, 'Your year, and every day of it', () => app.go('Year'))}
      ${row('gear', 'Settings', 'Working hours and daily targets', () => screens.settings(app))}${row('picture', 'Colors and pictures', null, () => screens.settings(app, 'Appearance'))}</div>
    <h3>Your planner</h3><div class="panel choices">${server && row('repeat', 'Sync', syncStatus(), syncDialog)}${row('up', 'Back up', saved ? `Last backed up ${date(c.fromKey(saved), { month: 'short', day: 'numeric' })}` : 'Save a copy somewhere safe', backUp)}${row('down', 'Bring in a planner', 'From a backup, or from your Mac or Windows PC', restore)}</div>
    <p class="small soft">${syncing() ? 'Your planner is on this phone and in your synced account. Pictures are only on this phone.' : "Your planner stays on this phone and isn't sent anywhere. Clearing this browser's data erases it, so back it up now and then."}</p>
    ${!standalone() && h`<h3>Put Daymark on your home screen</h3><p class="small soft">${/iPhone|iPad/.test(navigator.userAgent) ? 'In Safari, tap the Share button, then Add to Home Screen. Do this before adding your plans: the home screen app keeps its own planner.' : "Open your browser's menu, then choose Install app or Add to Home screen."}</p>`}
    <h3>Good to know</h3><p class="small soft">Press and hold a task, habit, note or class to delete or skip it.</p>`
}
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true

const page = () => {
  const name = s.screen, title = name === 'Year' ? focusYear() : name, back = name === 'Notes' && u.reading && s.data.notes.length ? () => { commit(); u.reading = false } : name === 'Classes' || name === 'Year' ? () => app.go('More') : null
  return h`<header>${name === 'Today' ? h`<div class="row">${screens.daySwitcher(app)}</div>` : back ? h`<button class="pill" ${on('click', back)}>${icon('left')} ${name === 'Notes' ? 'All notes' : 'More'}</button>` : h`<h1 class="number">${title}</h1>`}<span class="grow"></span>
      ${name === 'Today' && s.pastDay && h`<button class="main back" ${on('click', () => app.openDay(() => s.open(s.now)))}>Back to today</button>`}${name === 'Today' && s.editingCards && h`<button class="main" ${on('click', () => { s.editingCards = false })}>Done</button>`}</header>
    <main class="on-${name.toLowerCase()} ${u.reading ? 'reading' : ''}" data-key="${name}-${s.pastDay ? c.dayKey(s.pastDay) : ''}">${pages[name]()}</main>
    <nav class="bottom">${Object.entries(tabs).map(([tab, art]) => h`<button ${tab === name || (tab === 'More' && inMore.includes(name)) ? h`aria-current="page"` : ''} ${on('click', () => app.go(tab))}>${icon(art)}<span>${tab}</span></button>`)}</nav>`
}

const toast = () => s.toast && h`<div class="toast" role="status"><span class="one">${s.toast.text}</span><button class="main" ${on('click', s.undo)}>Undo</button></div>`
const float = () => h`${!u.dialog && toast()}${u.banner && h`<button class="banner" role="alert" ${on('click', () => { u.banner = null })}><b>${u.banner.title}</b><div>${u.banner.text}</div></button>`}
  ${u.menu && h`<div class="shade" ${on('click', () => { u.menu = null })}></div><div class="menu" role="menu">${u.menu.map(([label, run, danger]) => h`<button role="menuitem" class="${danger ? 'danger' : ''}" ${on('click', () => { u.menu = null; run() })}>${label}</button>`)}<button ${on('click', () => { u.menu = null })}>Cancel</button></div>`}`
const message = () => h`<div class="sheet"><div class="form"><b>Daymark</b><p>${s.message}</p></div><div class="buttons"><button class="main grow" ${on('click', () => { s.message = null })}>OK</button></div></div>`

const dialog = $('#dialog'), backdrop = $('#backdrop'), rgb = color => color.map(v => Math.round(v * 255)).join(' ')
function render() {
  const look = s.look(), colors = c.lookOf(look), root = document.documentElement.style, shade = `rgb(14 13 14 / ${c.dimOf(look)})`
  root.setProperty('--accent', `rgb(${rgb(colors.accent)})`); root.setProperty('--pale', `rgb(${rgb(c.mix(colors.accent, [1, 1, 1], 0.5))})`)
  root.setProperty('--hero', rgb(colors.hero)); root.setProperty('--deep', rgb(colors.deep))
  backdrop.className = look.background ? 'picture' : ''
  backdrop.style.backgroundImage = look.background ? `linear-gradient(${shade}, ${shade}), url("pictures/${look.background}")` : ''
  if (u.reading && !s.data.notes.length) u.reading = false
  const view = s.message ? message : u.dialog
  draw([[$('#app'), page], [$('#float'), float], [dialog, () => view ? h`${view()}${toast()}` : h``]])
  if (view && !dialog.open) dialog.showModal(); else if (!view && dialog.open) dialog.close()
  const ready = after; after = []
  ready.forEach(run => run())
  host.remember('daymark-focus', s.focus && { id: s.focus.id, start: +s.focus.start })
}
let waiting = false
const redraw = () => { if (!waiting) { waiting = true; queueMicrotask(() => { waiting = false; render() }) } }

// MARK: Touch

// iPhones don't have a long-press event for web pages, so this makes one.
let press = null
const cancelPress = () => { clearTimeout(press?.timer); press = null }
document.addEventListener('touchstart', event => {
  cancelPress(); held = false
  const element = event.target.closest('[data-contextmenu]'), touch = event.touches[0]
  if (!element || event.touches.length > 1 || event.target.closest('input, textarea')) return
  press = { x: touch.clientX, y: touch.clientY, timer: setTimeout(() => { press = null; held = true; element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })) }, 500) }
}, { passive: true })
document.addEventListener('touchmove', event => { const t = event.touches[0]; if (press && Math.hypot(t.clientX - press.x, t.clientY - press.y) > 10) cancelPress() }, { passive: true })
document.addEventListener('touchend', event => { cancelPress(); if (held && event.cancelable) event.preventDefault(); held = false }) // Letting go shouldn't also tap.
document.addEventListener('touchcancel', () => { cancelPress(); held = false })
// Android has its own long press. Let only one of the two through.
document.addEventListener('contextmenu', event => { if (event.isTrusted && matchMedia('(pointer: coarse)').matches) { event.preventDefault(); event.stopImmediatePropagation() } }, true)

listen(redraw)
// Opening or making a note shows it full screen; deleting it goes back to the list.
document.addEventListener('click', event => {
  if (s.screen !== 'Notes' || !event.target.closest('main')) return
  if (event.target.closest('.pick, .main')) u.reading = true
  if (event.target.closest('[aria-label="Delete note"]')) u.reading = false
}, true) // Before the tap itself is handled, since that redraws the button away.
dialog.addEventListener('cancel', event => { event.preventDefault(); if (s.message) s.message = null; else app.close(); redraw() })
dialog.addEventListener('click', event => { if (event.target === dialog && !s.message) { app.close(); redraw() } })

// MARK: Starting and stopping

host.notify = (title, text) => { const mine = u.banner = { title, text }; navigator.vibrate?.(200); setTimeout(() => { if (u.banner === mine) { u.banner = null; redraw() } }, 15000) }
host.onOutsideChange(() => { s.start(); redraw() })
// Phones close apps without warning, so save whenever Daymark leaves the screen.
document.addEventListener('visibilitychange', () => { if (document.hidden) { commit(); s.flush() } else { s.tick(); redraw() }; sync?.now() })
addEventListener('pagehide', () => { commit(); s.flush() })
s.changed = redraw
app.redraw = redraw
s.start()
const focus = host.recall('daymark-focus'), block = focus && s.block(focus.id)
if (block && !c.isDone(block)) {
  s.focus = { id: focus.id, start: new Date(focus.start), told: false }
  // Forgotten for over an hour past the end: count the planned time and stop.
  if (s.focusLeft(block) < -3600) { s.focus = null; s.change(d => { d.blocks.find(b => b.id === block.id).focusedSeconds = block.minutes * 60 }) }
}
render()
setInterval(() => { s.tick(); if (!document.hidden) redraw() }, 10000)
if (sync) {
  sync.changed = redraw
  sync.start(); sync.now()
  addEventListener('online', () => sync.now())
  setInterval(() => { if (!document.hidden) sync.now() }, 30000)
}
setInterval(() => { if (s.focus && !document.hidden) { s.remind(s.now); redraw() } }, 1000)
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {})
navigator.storage?.persist?.().catch(() => {})

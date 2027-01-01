// What each screen looks like and does.
import * as c from './core.mjs'
import { clockText, date, describe, minutes, monthDay, shortDays, time } from './store.mjs'
import { flag, h, icon, on } from './ui.mjs'

const palette = [['Amber', '#ffb84d'], ['Coral', '#ff7a6b'], ['Sky', '#80bdf2'], ['Sage', '#94cc99'], ['Purple', '#ad5cff'], ['Rose', '#f599bf']]
const paletteColor = n => palette[Math.abs(n) % palette.length][1]
const classColor = item => item?.color == null ? '#94a8cc' : paletteColor(item.color)
const colorOf = ({ s }, item) => item.kind === 'routine' ? '#ccbdad' : item.kind === 'class' ? classColor(s.classMeeting(item.block.id)) : s.goal(item.block.goalID) ? paletteColor(s.goal(item.block.goalID).color) : 'var(--accent)'
const sum = list => list.reduce((a, b) => a + b, 0)
const one = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// MARK: Pieces

const check = (done, label, run, tint) => h`<button class="check ${done ? 'on' : ''}" ${tint ? h`style="--tint:${tint}"` : ''} aria-label="Mark ${label} ${done ? 'not done' : 'done'}" ${on('click', run)}>${done && icon('check')}</button>`
export const add = (prompt, run, id = prompt) => h`<input data-key="${id}" placeholder="${prompt}" aria-label="${prompt}" ${on('enter', run)}>`
const nudge = (label, down, up) => h`<div class="row"><button class="dot" aria-label="Less ${label}" ${on('click', down)}>${icon('minus')}</button><button class="dot on" aria-label="More ${label}" ${on('click', up)}>${icon('plus')}</button></div>`
const card = (title, art, end, body) => h`<section class="card panel"><div class="title">${icon(art)}<h2 style="font:inherit">${title}</h2><span class="end">${end}</span></div>${body}</section>`
const ring = (value, size, inside, fill = 'var(--accent)', track = 'rgb(255 255 255 / .12)') => h`<div class="ring" style="width:${size}px;height:${size}px"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" stroke="${track}"/>${value > 0 && h`<circle cx="50" cy="50" r="44" stroke="${fill}" stroke-dasharray="276.5" stroke-dashoffset="${(276.5 * (1 - Math.min(1, value))).toFixed(1)}"/>`}</svg><div>${inside}</div></div>`
const empty = (art, title, text, button) => h`<div class="empty">${icon(art)}<b>${title}</b><p class="soft">${text}</p>${button}</div>`
const field = (label, input) => h`<label>${label}${input}</label>`
const text = (o, k, more = '') => h`<input value="${o[k]}" ${more} ${on('input', (_, e) => { o[k] = e.value })}>`
const day = (value, set) => h`<input type="date" value="${c.dayKey(value)}" ${on('input', (_, e) => { if (e.value) set(c.fromKey(e.value)) })}>`
const pick = (value, options, set) => h`<select ${on('change', (_, e) => set(options[e.selectedIndex][0]))}>${options.map(([v, label], i) => h`<option value="${i}" ${flag('selected', v === value)}>${label}</option>`)}</select>`
const lengths = value => [...new Set([15, 25, 30, 45, 60, 90, 120, 180, value])].sort((a, b) => a - b).map(m => [m, minutes(m)])
const toggle = (label, value, set) => h`<label>${label}<input type="checkbox" role="switch" ${flag('checked', value)} ${on('change', (_, e) => set(e.checked))}></label>`
const stepper = (label, value, low, high, by, set) => h`<div class="field">${label}<div class="row"><button class="dot" aria-label="Less, ${label}" ${flag('disabled', value <= low)} ${on('click', () => set(Math.max(low, value - by)))}>${icon('minus')}</button><button class="dot" aria-label="More, ${label}" ${flag('disabled', value >= high)} ${on('click', () => set(Math.min(high, value + by)))}>${icon('plus')}</button></div></div>`
/// An editor window: Enter saves, Esc cancels.
const sheet = (app, body, { save, label, ready = true, remove }) => h`<div class="sheet"><div class="form">${body}</div><div class="buttons">
  ${remove && h`<button class="pill danger" ${on('click', () => { app.close(); remove() })}>Delete</button>`}<span class="grow"></span>
  <button class="pill" ${on('click', app.close)}>Cancel</button><button class="main" ${flag('disabled', !ready)} ${on('click', () => { app.close(); save() })}>${label}</button></div></div>`

export function daySwitcher(app) {
  const { s } = app, shown = s.shownDay(), first = s.firstDay()
  return h`<button class="pill" title="Previous day (Ctrl+[)" aria-label="Previous day" ${flag('disabled', c.sameDay(shown, first))} ${on('click', () => app.openDay(() => s.step(-1)))}>${icon('left')}</button>
    <button class="pill" title="Choose a day" ${on('click', () => app.dialog(() => h`<div class="sheet"><div class="form">${field('Go to', h`<input type="date" autofocus min="${c.dayKey(first)}" max="${c.dayKey(s.now)}" value="${c.dayKey(shown)}">`)}</div>
      <div class="buttons"><span class="grow"></span><button class="pill" ${on('click', app.close)}>Cancel</button><button class="main" ${on('click', () => { const v = document.querySelector('#dialog input').value; app.close(); if (v) app.openDay(() => s.open(c.fromKey(v))) })}>Open</button></div></div>`))}>${s.pastDay ? date(s.pastDay, { weekday: 'short', month: 'short', day: 'numeric' }) : 'Today'}</button>
    <button class="pill" title="Next day (Ctrl+])" aria-label="Next day" ${flag('disabled', !s.pastDay)} ${on('click', () => app.openDay(() => s.step(1)))}>${icon('right')}</button>`
}

export const quickAdd = app => {
  let line = ''
  app.dialog(() => { const t = c.quickParse(line, new Date()); return sheet(app, h`<b>Quick add</b><input id="quick" placeholder="Add anything, like call mom 5pm" ${on('input', (_, e) => { line = e.value })} ${on('enter', x => { app.close(); app.s.sort(x) })}>
    <span class="small soft">${t ? describe(t) : 'Daymark files it for you'}</span>`, { save: () => app.s.sort(line), label: 'Add', ready: !!t }) })
  app.focus('#quick')
}

// MARK: Today

const cardNames = { date: 'Date', brainDump: 'Clear your head', topThree: 'Top 3', plan: "Today's plan", water: 'Water', sleep: 'Sleep', move: 'Move', habits: 'Habits',
  reading: 'Reading', checkIn: 'Check-in', list: 'The list', counters: 'Days without', line: 'One line a day', pictures: 'Pictures' }

export function Today(app) {
  const { s, u } = app, editing = s.editingCards
  // Earlier days leave out the cards that are only about right now.
  const cards = s.cards().filter(k => !s.pastDay || (k !== 'brainDump' && k !== 'counters'))
  const { frames, height } = c.cardBoard(cards, Math.max(780, (document.querySelector('main')?.clientWidth || innerWidth) - 40)), drag = u.cardDrag
  const mark = drag?.target && frames[drag.target]
  return h`${editing && tray(app)}
    ${!cards.length && !editing && empty('grid', 'No cards on Today', 'Add some back whenever you like.', h`<button class="main" ${on('click', () => { s.editingCards = true })}>Edit cards</button>`)}
    <div class="board" style="height:${height}px">${cards.map((k, i) => {
      const f = frames[k], held = drag?.card === k
      return h`<div class="slot ${held ? 'held' : ''}" data-key="${k}" style="left:${f.x}px;top:${f.y}px;width:${f.w}px;height:${f.h}px;${held ? `transform:translate(${drag.dx}px,${drag.dy}px)` : ''}">
        <div style="height:100%" ${flag('inert', editing)}>${views[k](app)}</div>${editing && cover(app, k, i, cards, frames)}</div>` })}
      ${mark && h`<div class="drop" style="left:${drag.side === 'before' ? mark.x - 8 : mark.x + mark.w + 4}px;top:${mark.y}px;height:${mark.h}px"></div>`}</div>`
}

/// Sits over a card while editing, so drags move the card rather than its controls.
function cover(app, card, i, cards, frames) {
  const { s, u } = app, name = cardNames[card], button = (art, label, off, run) => h`<button class="dot white" title="${label}" aria-label="${label}" ${flag('disabled', off)} ${on('click', run)}>${icon(art)}</button>`
  return h`<div class="cover" ${on('pointerdown', (event, element) => {
    if (event.button || event.target.closest('button')) return
    const board = element.closest('.board')
    follow(element, event, (dx, dy, e) => {
      const box = board.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top
      const over = cards.find(k => k !== card && x >= frames[k].x && x <= frames[k].x + frames[k].w && y >= frames[k].y && y <= frames[k].y + frames[k].h)
      u.cardDrag = { card, dx, dy, target: over, side: over && x < frames[over].x + frames[over].w / 2 ? 'before' : 'after' }
      app.redraw()
    }, moved => { const d = u.cardDrag; u.cardDrag = null; if (moved && d?.target) s.setCards(c.movedCard(s.cards(), card, d.side, d.target)); app.redraw() })
  })}><b>${name}</b><div class="row">${button('left', `Move ${name} earlier`, i === 0, () => s.setCards(c.movedCard(cards, card, 'before', cards[i - 1])))}
    ${button('right', `Move ${name} later`, i === cards.length - 1, () => s.setCards(c.movedCard(cards, card, 'after', cards[i + 1])))}</div>
    ${button('close', `Remove ${name}`, false, () => s.setCards(cards.filter(k => k !== card), `${name} removed`))}</div>`
}

/// Tracks a drag until the button is let go. Reports `moved` so clicks can be told apart.
function follow(element, start, move, end) {
  let moved = false
  element.setPointerCapture(start.pointerId)
  const onMove = e => { const dx = e.clientX - start.clientX, dy = e.clientY - start.clientY; if (moved || Math.hypot(dx, dy) > 5) { moved = true; move(dx, dy, e) } }
  const stop = e => { for (const [n, f] of [['pointermove', onMove], ['pointerup', stop], ['pointercancel', stop]]) element.removeEventListener(n, f); end(moved && e.type === 'pointerup', e) }
  element.addEventListener('pointermove', onMove); element.addEventListener('pointerup', stop); element.addEventListener('pointercancel', stop)
}

function tray(app) {
  const { s } = app, cards = s.cards(), hidden = c.allCards.filter(k => !cards.includes(k))
  return h`<div class="panel stack" style="padding:14px;margin-bottom:12px;flex:none"><div class="row"><span class="soft grow">Drag cards to rearrange them. Removing a card keeps what you've logged.</span>
    <button class="pill" ${on('click', () => settings(app, 'Appearance'))}>Colors and pictures</button>
    ${String(cards) !== String(c.standardCards) && h`<button class="pill" ${on('click', () => s.setCards([...c.standardCards], 'Layout reset'))}>Reset layout</button>`}</div>
    ${hidden.length > 0 && h`<div class="row" style="flex-wrap:wrap">${hidden.map(k => h`<button class="pill" aria-label="Add ${cardNames[k]}" ${on('click', () => s.setCards([...cards, k]))}>${icon('plus')} ${cardNames[k]}</button>`)}</div>`}</div>`
}

const views = {
  date({ s }) {
    const shown = s.shownDay(), past = s.pastDay, { done, total } = c.dayScore(shown, s.data), year = shown.getFullYear(), hour = s.now.getHours()
    const left = Math.round((new Date(year + 1, 0, 1) - c.midnight(shown)) / 864e5), length = Math.round((new Date(year + 1, 0, 1) - new Date(year, 0, 1)) / 864e5)
    const greeting = past ? c.sameDay(past, c.addDays(s.now, -1)) ? 'Yesterday' : date(past, { weekday: 'long' }) : hour < 5 || hour >= 22 ? 'Still up?' : hour < 12 ? 'Good morning.' : hour < 17 ? 'Good afternoon.' : 'Good evening.'
    const next = c.itemsOn(s.now, s.data).map(i => i.block).find(b => !c.isDone(b) && c.endOf(b) > s.now)
    const line = past ? total ? `${done} of ${total} done` : 'Nothing to tick off' : !next ? 'Nothing else scheduled today' : new Date(next.start) <= s.now ? `Now: ${next.title}` : `Next: ${next.title} at ${time(next.start)}`
    return h`<section class="hero filled"><div class="row" style="align-items:flex-start"><div class="grow"><div class="number big">${date(shown, { month: 'short' }).toUpperCase()} <span>${shown.getDate()}</span></div><div class="strong" style="font-size:17px">${greeting}</div><div class="one">${line}</div></div>
      ${ring(total ? done / total : 0, 84, h`<span class="number" style="font-size:24px" title="${done} of ${total} done">${total ? Math.round(done / total * 100) : 0}%</span>`, '#fff', 'rgb(0 0 0 / .2)')}</div>
      <div style="margin-top:auto" class="strong small">${one(left, 'day')} to ${year + 1}</div><div class="bar" style="--tint:#fff;margin-top:6px;background:rgb(0 0 0 / .2)"><i style="width:${(length - left) / length * 100}%"></i></div></section>`
  },
  brainDump({ s }) {
    const last = s.thoughts.split('\n').filter(l => l.trim()).at(-1), read = last && c.quickParse(last, s.now)
    return card('Clear your head', 'wind', 'One thought per line', h`<textarea class="grow" data-value="${s.thoughts}" aria-label="Clear your head, one thought per line" placeholder="dentist tue 4pm&#10;gym every mon wed fri 7am&#10;buy flowers" ${on('input', (_, e) => { s.thoughts = e.value })}></textarea>
      <div class="row"><span class="small grow one ${read ? '' : 'soft'}">${read ? describe(read) : 'Daymark files each line for you'}</span><button class="main" title="Sort these (Ctrl+Enter)" ${flag('disabled', !last)} ${on('click', () => { if (s.sort(s.thoughts)) s.thoughts = '' })}>Sort it</button></div>`)
  },
  topThree(app) {
    const { s } = app, items = s.log(s.shownDay()).priorities
    return card('Top 3', 'flag', `${items.filter(p => p.done).length} of 3`, h`${items.map((p, i) => h`<div class="row" ${on('contextmenu', e => app.menu(e, [['Remove', () => s.editLog(l => { l.priorities.splice(i, 1) }), true]]))}>${check(p.done, p.title, () => s.editLog(l => { l.priorities[i].done = !l.priorities[i].done }))}<span class="one ${p.done ? 'done' : ''}">${p.title}</span></div>`)}
      ${items.length < 3 && add(items.length ? 'Add another' : s.pastDay ? 'What mattered most?' : 'What matters most today?', title => s.editLog(l => { l.priorities.push({ title, done: false }) }), 'top3')}`)
  },
  plan(app) {
    const { s } = app, past = !!s.pastDay, items = c.itemsOn(s.shownDay(), s.data), missed = past ? [] : s.missed().filter(b => !c.sameDay(b.start, s.now)), focus = s.block(s.focus?.id)
    return card(past ? 'The plan' : "Today's plan", 'list', !past && h`<button class="pill" style="color:#fff" title="Fit your next goal steps into today's free time" ${on('click', s.planToday)}>Plan my day</button>`, h`<div class="scroll">
      ${!items.length && !missed.length && h`<p class="soft">${past ? 'Nothing was planned.' : 'Nothing planned yet. Type something below, or add a goal and choose Plan my day.'}</p>`}
      ${missed.map(b => h`<div class="item">${check(false, b.title, () => s.toggleBlock(b.id))}<div class="grow"><div class="one">${b.title}</div><div class="small soft">Left over from ${date(b.start, { weekday: 'long' })}</div></div><button class="pill" ${on('click', () => s.moveMissed(b.id))}>Move to today</button></div>`)}
      ${items.map(item => planRow(app, item))}</div>
      ${!past && focus && h`<div class="focus row"><span class="number" style="font-size:24px">${clock(s.focusLeft(focus))}</span><span class="one grow">${focus.title}</span><button class="pill" ${on('click', s.stopFocus)}>Pause</button><button class="main" ${on('click', () => s.toggleBlock(focus.id))}>Done</button></div>`}
      ${!past && add('Add to today, like lunch with Sam 1pm', s.sort, 'plan')}`)
  },
  water({ s }) {
    const n = s.log(s.shownDay()).water, goal = s.data.life.waterGoal
    return card('Water', 'drop', '', h`<div class="row grow" style="gap:14px"><div class="glass"><i style="height:${Math.min(1, n / Math.max(1, goal)) * 100}%"></i></div><div class="stack"><div class="row base" style="gap:3px"><span class="number" style="font-size:38px">${n}</span><span class="soft">of ${goal}</span></div>${nudge('water', () => s.editLog(l => { l.water = Math.max(0, l.water - 1) }), () => s.editLog(l => { l.water++ }))}</div></div>`)
  },
  sleep({ s }) {
    const days = c.lastSevenDays(s.shownDay()), hours = days.map(d => s.log(d).sleep ?? null), known = hours.filter(x => x !== null), now = hours[6]
    return card('Sleep', 'moon', known.length > 0 && `Average ${(sum(known) / known.length).toFixed(1)} hr`, h`<div class="row grow" style="gap:16px"><div class="stack"><div class="row base" style="gap:3px"><span class="number" style="font-size:38px">${now ?? '–'}</span><span class="soft">hr</span></div>${nudge('sleep', () => s.editLog(l => { l.sleep = Math.max(0, (l.sleep ?? 8) - 0.5) }), () => s.editLog(l => { l.sleep = Math.min(16, (l.sleep ?? 7) + 0.5) }))}</div>
      <div class="nights">${days.map((d, i) => h`<div title="${date(d, { weekday: 'long' })}: ${hours[i] === null ? 'not logged' : `${hours[i]} hours`}"><i style="height:${Math.max(3, 66 * Math.min(1, (hours[i] ?? 0) / 10))}px"></i>${date(d, { weekday: 'narrow' })}</div>`)}</div></div>`)
  },
  move({ s }) {
    const n = s.log(s.shownDay()).move, goal = s.data.life.moveGoal, change = by => () => s.editLog(l => { l.move = Math.max(0, l.move + by) })
    return card('Move', 'run', `Goal ${goal} min`, h`<div class="row grow" style="gap:14px">${ring(n / Math.max(1, goal), 88, h`<div class="number" style="font-size:26px">${n}</div><div class="small soft">min</div>`)}<div class="stack grow" style="gap:6px"><button class="main" ${on('click', change(10))}>+10</button><button class="pill" style="text-align:center" ${on('click', change(5))}>+5</button><button class="pill" style="text-align:center" ${on('click', change(-5))}>−5</button></div></div>`)
  },
  habits(app) {
    const { s } = app, shown = s.shownDay(), habits = c.habitsOn(shown, s.data), done = s.log(shown).habits, days = c.lastSevenDays(shown)
    return card('Habits', 'repeat', habits.length > 0 && `${habits.filter(x => done.includes(x.id)).length} of ${habits.length}`, h`
      ${!habits.length && (s.pastDay ? h`<p class="soft">No habits yet on this day.</p>` : h`<p class="soft">Pick one or two to start, or write your own.</p><div class="scroll stack" style="align-items:flex-start">${['Move for 30 minutes', 'Read before bed', 'Phone down by 10', 'Plan tomorrow'].map(x => h`<button class="pill" ${on('click', () => s.addHabit(x))}>${icon('plus')} ${x}</button>`)}</div>`)}
      ${habits.length > 0 && h`<div class="scroll stack" style="gap:10px">${habits.map(x => { const streak = c.habitStreak(x.id, shown, s.data)
        return h`<div class="row" data-key="${x.id}" ${on('contextmenu', e => app.menu(e, [['Delete habit', () => s.removeFrom('habits', x.id, 'Habit deleted'), true]]))}>${check(done.includes(x.id), x.title, () => s.editLog(l => { l.habits = l.habits.includes(x.id) ? l.habits.filter(i => i !== x.id) : [...l.habits, x.id] }))}<span class="grow one" title="${x.title}">${x.title}</span>
        <span class="week" aria-hidden="true">${days.map(d => h`<i class="${s.log(d).habits.includes(x.id) ? 'on' : ''}"></i>`)}</span><span class="small soft" style="width:28px;text-align:right" title="${streak}-day streak">${streak}d</span></div>` })}</div>`}
      ${!s.pastDay && add('Add a habit', s.addHabit, 'habit')}`)
  },
  reading({ s }) {
    const n = s.log(s.shownDay()).pages, goal = s.data.life.pagesGoal, change = by => () => s.editLog(l => { l.pages = Math.max(0, l.pages + by) })
    return card('Reading', 'book', '', h`<input class="bare strong" placeholder="Which book?" aria-label="Which book?" value="${s.data.life.book}" ${on('change', (_, e) => s.change(d => { d.life.book = e.value.trim() }))}>
      <div class="row base" style="margin-top:auto;gap:4px"><span class="number" style="font-size:44px">${n}</span><span class="soft one">of ${goal} pages</span></div><div class="bar"><i style="width:${Math.min(1, n / Math.max(1, goal)) * 100}%"></i></div><div class="row">${nudge('pages', change(-1), change(1))}<button class="pill" ${on('click', change(5))}>+5</button></div>`)
  },
  checkIn({ s }) {
    const log = s.log(s.shownDay()), scale = (title, key, names) => h`<div class="stack" style="gap:6px"><div class="row">${title}<span class="accent" style="margin-left:auto">${log[key] ? names[log[key] - 1] : ''}</span></div>
      <div class="scale">${names.map((name, i) => h`<button class="${log[key] === i + 1 ? 'on' : ''}" title="${name}" aria-label="${title}: ${name}" aria-pressed="${log[key] === i + 1 ? 'true' : 'false'}" ${on('click', () => s.editLog(l => { if (l[key] === i + 1) delete l[key]; else l[key] = i + 1 }))}><i style="height:${(i + 1) * 5.5}px"></i></button>`)}</div></div>`
    return card('Check-in', 'bars', '', h`${scale('Mood', 'mood', ['Rough', 'Low', 'Okay', 'Good', 'Great'])}<div style="margin-top:auto"></div>${scale('Energy', 'energy', ['Empty', 'Low', 'Steady', 'High', 'Full'])}`)
  },
  list(app) {
    const { s } = app, past = !!s.pastDay, rank = t => [c.isDone(t) ? 1 : 0, t.due ? +new Date(t.due) : Infinity]
    const items = s.data.life.todos.filter(t => c.isDone(t) ? c.sameDay(t.completedAt, s.shownDay()) : !past).sort((a, b) => { const [x, y] = [rank(a), rank(b)]; return x[0] - y[0] || (x[1] === y[1] ? 0 : x[1] - y[1]) })
    return card('The list', 'tray', past ? `${items.length} done` : `${items.filter(t => !c.isDone(t)).length} open`, h`${past ? !items.length && h`<p class="soft">Nothing on the list was finished this day.</p>` : add('Add something with no set time', s.sort, 'todo')}
      <div class="scroll stack">${items.map(t => h`<div class="row" data-key="${t.id}" ${on('contextmenu', e => app.menu(e, [['Delete', () => s.removeFrom('todos', t.id, `Deleted ${t.title}`), true]]))}>${check(c.isDone(t), t.title, () => s.toggleTodo(t.id))}<span class="grow one ${c.isDone(t) ? 'done' : ''}" title="${t.title}">${t.title}</span>${t.due && h`<span class="small ${!c.isDone(t) && new Date(t.due) < c.midnight(s.now) ? 'accent' : 'soft'}">${monthDay(t.due)}</span>`}</div>`)}</div>`)
  },
  counters(app) {
    const { s } = app
    return card('Days without', 'flame', '', h`<div class="scroll stack" style="gap:10px">${!s.data.life.counters.length && h`<p class="soft">Quitting something? Name it and count the days.</p>`}
      ${s.data.life.counters.map(x => { const n = Math.max(0, Math.round((c.midnight(s.now) - c.midnight(x.since)) / 864e5)), next = [3, 7, 14, 30, 60, 90, 180, 365].find(k => k > n) ?? (Math.floor(n / 365) + 1) * 365
        return h`<div class="row" data-key="${x.id}" style="gap:12px" ${on('contextmenu', e => app.menu(e, [['Delete', () => s.removeFrom('counters', x.id, `Deleted ${x.title}`), true]]))}><span class="number accent" style="font-size:30px;min-width:34px">${n}</span><div class="grow"><div class="one">${x.title}</div><div class="bar" style="margin:3px 0"><i style="width:${n / next * 100}%"></i></div><div class="small soft">Next mark: ${next} days</div></div><button class="plain" title="Start over" aria-label="Start ${x.title} over" ${on('click', () => s.resetCounter(x.id))}>${icon('undo')}</button></div>` })}</div>${add('Add one, like scrolling in bed', s.addCounter, 'counter')}`)
  },
  line({ s }) {
    const key = c.dayKey(s.shownDay()), before = Object.entries(s.data.life.days).filter(([k, l]) => k !== key && l.line).sort((a, b) => a[0] < b[0] ? 1 : -1).slice(0, 5)
    return card('One line a day', 'pencil', '', h`<input data-key="line-${key}" placeholder="What's worth remembering about ${s.pastDay ? 'this day' : 'today'}?" aria-label="One line for this day" value="${s.log(s.shownDay()).line}" ${on('change', (_, e) => s.editLog(l => { l.line = e.value.trim() }, key))}>
      <div class="scroll stack">${before.map(([k, l]) => h`<div class="row base"><span class="small accent" style="width:46px;flex:none">${monthDay(c.fromKey(k))}</span><span>${l.line}</span></div>`)}</div>`)
  },
  pictures(app) {
    const { s, u } = app, look = s.look(), name = c.pictureAt(look, s.now, u.skip), turn = (by, art, label) => h`<button class="dot white" title="${label}" aria-label="${label}" ${on('click', () => { u.skip += by })}>${icon(art)}</button>`
    if (!name) return card('Pictures', 'picture', '', h`<p class="soft">Choose some pictures and they'll take turns here.</p><div><button class="main" ${flag('disabled', u.adding)} ${on('click', app.addPictures)}>${u.adding ? 'Adding…' : 'Choose pictures'}</button></div>`)
    return h`<section class="photo panel" aria-label="Pictures" ${on('contextmenu', e => app.menu(e, [['Add pictures…', app.addPictures], ['Remove this picture', () => s.removePicture(name), true]]))}>
      <div data-key="${name}-${look.whole ? 1 : 0}">${look.whole && h`<img class="blur" src="pictures/${name}" alt="">`}<img class="${look.whole ? 'whole' : ''}" src="pictures/${name}" alt=""></div>${look.pictureNames.length > 1 && h`<div class="row">${turn(-1, 'left', 'Previous picture')}${turn(1, 'right', 'Next picture')}</div>`}</section>`
  },
}

const clock = seconds => { const n = Math.floor(Math.abs(seconds)), two = x => String(x).padStart(2, '0'), hr = Math.floor(n / 3600); return `${seconds < 0 ? '+' : ''}${hr ? `${hr}:${two(Math.floor(n / 60) % 60)}` : Math.floor(n / 60)}:${two(n % 60)}` }

export function planRow(app, item) {
  const { s } = app, { block: b, kind } = item, done = c.isDone(b), lesson = kind === 'class', past = !!s.pastDay
  const detail = [minutes(b.minutes), lesson ? s.classMeeting(b.id)?.location : kind === 'routine' ? 'repeats' : s.goal(b.goalID)?.title].filter(Boolean).join(' · ')
  return h`<div class="item ${done || (lesson && c.endOf(b) <= s.now) ? 'dim' : ''}" data-key="${item.id}" ${on('contextmenu', e => app.menu(e, itemMenu(app, item)))}><span class="when">${time(b.start)}</span><span class="line" style="--tint:${colorOf(app, item)}"></span>
    <${lesson || kind === 'routine' ? h`div` : h`button`} class="grow" ${kind === 'block' ? on('click', () => editBlock(app, b)) : ''}><div class="one ${done ? 'done' : ''}">${b.title}</div><div class="small soft one">${detail}</div></${lesson || kind === 'routine' ? h`div` : h`button`}>
    ${kind === 'block' && !done && !past && s.focus?.id !== b.id && h`<button class="plain" title="Start focus timer" aria-label="Start focus on ${b.title}" ${on('click', () => s.startFocus(b.id))}>${icon('play')}</button>`}
    ${lesson ? h`<span style="color:var(--slate)">${icon('cap')}</span>` : check(done, b.title, () => s.toggle(item))}</div>`
}

function itemMenu(app, item) {
  const { s } = app, { block: b, kind } = item
  if (kind === 'class') return [['No class this day', () => s.skipClass(b.id, b.start)]]
  return [[c.isDone(b) ? 'Mark not done' : 'Mark done', () => s.toggle(item)], ...(kind === 'block' ? [['Delete', () => s.deleteBlock(b.id), true]] : [['Skip this day', () => s.skipRoutine(item)], ['Delete every repeat', () => s.deleteRoutine(b.id), true]])]
}

// MARK: Week

const hourHeight = 46
export function Week(app) {
  const { s, u } = app, others = s.data.settings.otherClasses ?? true, first = c.addDays(c.midnight(s.day), -new Date(s.day).getDay()), days = Array.from({ length: 7 }, (_, i) => c.addDays(first, i))
  const plans = days.map(d => c.itemsOn(d, s.data, others)), all = plans.flat().map(i => i.block), endHour = b => Math.ceil((c.minuteOf(b.start) + b.minutes) / 60)
  const top = Math.min(s.data.settings.calendarStart ?? 5, ...all.map(b => Math.floor(c.minuteOf(b.start) / 60))), bottom = Math.min(24, Math.max(s.data.settings.dayEndHour, 21, ...all.map(endHour)))
  const y = m => (m - top * 60) / 60 * hourHeight, tasks = plans.flat().filter(i => i.kind !== 'class'), done = tasks.filter(i => c.isDone(i.block)), logs = days.map(s.log), sleep = logs.map(l => l.sleep).filter(x => x != null)
  const figure = (value, label) => h`<div><div class="number">${value}</div><div class="small soft">${label}</div></div>`, shift = n => () => { s.day = c.addDays(s.day, n) }
  const event = (item, i, lane) => {
    const b = item.block, held = u.weekDrag?.id === item.id ? u.weekDrag : null, tall = b.minutes >= 45
    return h`<button class="event ${c.isDone(b) ? 'dim' : ''} ${tall ? '' : 'short'} ${held ? 'held' : ''}" data-key="${item.id}" title="${b.title}, ${time(b.start)} to ${time(c.endOf(b))}"
      style="--tint:${colorOf(app, item)};top:${y(c.minuteOf(b.start))}px;height:${Math.max(16, b.minutes / 60 * hourHeight - 2)}px;left:calc(2px + (100% - 4px) * ${lane.lane / lane.count});width:calc((100% - 4px) / ${lane.count} - 2px);${held ? `transform:translate(${held.dx}px,${held.dy}px)` : ''}"
      ${on('contextmenu', e => app.menu(e, itemMenu(app, item)))} ${on('pointerdown', (e, element) => {
        if (e.button) return
        const width = element.closest('.column').clientWidth
        follow(element, e, (dx, dy) => { if (item.kind !== 'class') { u.weekDrag = { id: item.id, dx, dy }; app.redraw() } }, (moved, end) => {
          const drag = u.weekDrag; u.weekDrag = null
          if (moved && drag) {
            const day = Math.min(6, Math.max(0, i + Math.round(drag.dx / width))), minute = Math.min(1425, Math.max(0, Math.round((c.minuteOf(b.start) + drag.dy / hourHeight * 60) / 15) * 15)), start = c.atMinute(days[day], minute)
            if (+start !== +new Date(b.start)) s.move(item, start)
          }
          element.dataset.moved = drag ? '1' : ''
          app.redraw()
        })
      })} ${on('click', (_, element) => { if (element.dataset.moved) { element.dataset.moved = ''; return } if (item.kind === 'block') editBlock(app, b); if (item.kind === 'class') editClass(app, s.classMeeting(b.id)) })}><b class="${c.isDone(b) ? 'done' : ''}">${b.title}</b>${tall && h`<span>${time(b.start)}</span>`}</button>`
  }
  return h`<div class="row" style="margin-bottom:12px;flex:none"><h1 class="number" style="font-size:28px">${date(days[0], { month: 'long', day: 'numeric' })} to ${date(days[6], { month: 'long', day: 'numeric' })}</h1>
      <button class="pill" aria-label="Previous week" ${on('click', shift(-7))}>${icon('left')}</button><button class="pill" ${on('click', () => { s.day = s.now })}>This week</button><button class="pill" aria-label="Next week" ${on('click', shift(7))}>${icon('right')}</button><span class="grow"></span>
      ${s.data.classes.some(x => x.viewOnly) && h`<label class="row small" title="Show or hide view-only classes">Other classes<input type="checkbox" role="switch" ${flag('checked', others)} ${on('change', (_, e) => s.set('otherClasses', e.checked))}></label>`}
      <div style="width:290px;display:grid">${add("Type it like you'd say it: dinner fri 7:30pm", s.sort, 'week')}</div></div>
    <div class="weekbox panel"><div class="names"><span></span>${days.map(d => h`<div class="grow"><div class="small soft">${date(d, { weekday: 'short' })}</div><div class="number ${c.sameDay(d, s.now) ? 'accent' : ''}" style="font-size:24px">${d.getDate()}</div>${s.data.life.todos.filter(t => !c.isDone(t) && t.due && c.sameDay(t.due, d)).map(t => h`<div class="due one" title="${t.title}">${t.title}</div>`)}</div>`)}</div>
      <div class="scroll"><div class="columns" style="height:${(bottom - top) * hourHeight}px">${Array.from({ length: bottom - top + 1 }, (_, i) => h`<div class="hour" style="top:${i * hourHeight}px"><span>${top + i === 24 ? 'Midnight' : new Date(2027, 0, 4, top + i).toLocaleTimeString(undefined, { hour: 'numeric' })}</span></div>`)}
        ${days.map((d, i) => { const lanes = c.lanes(plans[i].map(x => x.block)), today = c.sameDay(d, s.now), now = c.minuteOf(s.now)
          return h`<div class="column ${today ? 'today' : ''}" style="grid-column:${i + 2}" ${on('dblclick', (e, element) => { if (!e.target.closest('.event')) editBlock(app, c.newBlock({ start: c.atMinute(d, Math.min(1425, top * 60 + Math.floor((e.clientY - element.getBoundingClientRect().top) / hourHeight * 4) * 15)) })) })}>
            ${plans[i].map(item => event(item, i, lanes[item.block.id]))}${today && now >= top * 60 && now <= bottom * 60 && h`<div class="nowline" style="top:${y(now)}px"></div>`}</div>` })}</div></div></div>
    <div class="figures panel">${figure(`${done.length} of ${tasks.length}`, 'planned tasks done')}${figure(minutes(sum(done.map(i => i.block.minutes))), 'finished')}${figure(sum(logs.map(l => l.habits.length)), 'habit check-offs')}${figure(sleep.length ? (sum(sleep) / sleep.length).toFixed(1) : '–', 'hours of sleep a night')}${figure(sum(logs.map(l => l.move)), 'minutes moved')}</div>`
}

export function editBlock(app, block) {
  const { s } = app, b = { ...block }, exists = !!s.block(b.id)
  app.dialog(() => { const goal = s.goal(b.goalID)
    return sheet(app, h`${field('What', text(b, 'title', h`id="first"`))}
      ${field('Goal', pick(b.goalID ?? null, [[null, 'None'], ...s.data.goals.map(g => [g.id, g.title])], v => { delete b.stepID; if (v) b.goalID = v; else delete b.goalID }))}
      ${goal?.steps.length > 0 && field('Step', pick(b.stepID ?? null, [[null, 'None'], ...goal.steps.filter(x => !c.isDone(x) || x.id === b.stepID).map(x => [x.id, x.title])], v => { if (!v) { delete b.stepID; return } b.stepID = v; const step = goal.steps.find(x => x.id === v); if (!b.title.trim()) { b.title = step.title; b.minutes = step.minutes } }))}
      ${field('Starts', h`<input type="datetime-local" value="${c.dayKey(b.start)}T${new Date(b.start).toTimeString().slice(0, 5)}" ${on('input', (_, e) => { if (e.value) b.start = c.iso(e.value) })}>`)}
      ${field('Length', pick(b.minutes, lengths(b.minutes), v => { b.minutes = v }))}`,
    { save: () => s.saveBlock({ ...b, title: b.title.trim() }), label: exists ? 'Save' : 'Add block', ready: !!b.title.trim(), remove: exists && (() => s.deleteBlock(b.id)) }) })
  app.focus('#first')
}

// MARK: Goals

function pace(s, goal) {
  if (!goal.steps.length) return 'Add the first small step below.'
  if (!c.remaining(goal)) return 'Every step is done. Nice work.'
  const left = minutes(c.remaining(goal)), days = c.daysLeft(goal, s.now)
  if (days === null) return `${left} of work left`
  return days < 0 ? `${left} of work left, and the target date has passed` : `${left} of work left. About ${minutes(Math.ceil(c.dailyMinutesNeeded(goal, s.now)))} a day gets you there on time.`
}

export function Goals(app) {
  const { s, u } = app, goals = s.data.goals, create = () => newGoal(app)
  if (!goals.length) return empty('target', 'What do you want to get done?', 'Add a goal and break it into small steps. Daymark fits the steps into your day.', h`<button class="main" ${on('click', create)}>Add your first goal</button>`)
  const goal = s.goal(s.selectedGoal) ?? goals[0], tint = paletteColor(goal.color), week = sum(c.lastSevenDays(s.now).map(d => c.completedMinutes(d, s.data, goal.id)))
  const move = (i, by) => () => s.editSteps(goal.id, x => { x.splice(i + by, 0, ...x.splice(i, 1)) })
  return h`<div class="split"><div class="panel"><div class="row"><h1 class="number grow" style="font-size:28px">Goals</h1><button class="main" title="Add a goal (Ctrl+N)" ${on('click', create)}>Add</button></div>
      <div class="scroll">${goals.map(g => h`<button class="pick" data-key="${g.id}" ${g.id === goal.id ? h`aria-current="true"` : ''} ${on('click', () => { s.selectedGoal = g.id })}><div class="strong">${g.title}</div><div class="bar" style="--tint:${paletteColor(g.color)};margin:5px 0"><i style="width:${c.progress(g) * 100}%"></i></div><div class="small soft">${g.steps.length ? `${g.steps.length - c.openSteps(g).length} of ${g.steps.length} steps` : 'No steps yet'}</div></button>`)}</div></div>
    <div class="panel" data-key="${goal.id}"><div class="row"><h2 class="grow" style="font-size:20px">${goal.title}</h2><button class="pill" ${on('click', () => editGoal(app, goal))}>Edit</button><button class="pill danger" ${on('click', () => app.confirm(`Delete “${goal.title}”?`, "Its steps and unfinished blocks are deleted too. This can't be undone.", 'Delete goal', () => s.deleteGoal(goal.id)))}>Delete</button></div>
      ${goal.why && h`<p class="soft">${goal.why}</p>`}${goal.targetDate && h`<p>${icon('flag')} ${date(goal.targetDate, { dateStyle: 'long' })}</p>`}<p>${pace(s, goal)}</p><p class="soft">${minutes(week)} of your ${minutes(goal.weeklyMinutes)} weekly target in the last 7 days</p>
      <div class="scroll" style="border-top:1px solid var(--faint)">${goal.steps.map((x, i) => { const next = s.data.blocks.find(b => b.stepID === x.id && !c.isDone(b) && c.endOf(b) > s.now)
        return h`<div class="step row" data-key="${x.id}" ${on('contextmenu', e => app.menu(e, [i > 0 && ['Move up', move(i, -1)], i < goal.steps.length - 1 && ['Move down', move(i, 1)], ['Delete step', () => s.editSteps(goal.id, l => { l.splice(i, 1) }), true]]))}>${check(c.isDone(x), x.title, () => s.toggleStep(x.id, goal.id), tint)}<span class="grow ${c.isDone(x) ? 'done' : ''}">${x.title}</span>
          <span class="move row"><button class="plain" aria-label="Move ${x.title} up" title="Move up" ${flag('disabled', i === 0)} ${on('click', move(i, -1))}>${icon('up')}</button><button class="plain" aria-label="Move ${x.title} down" title="Move down" ${flag('disabled', i === goal.steps.length - 1)} ${on('click', move(i, 1))}>${icon('down')}</button></span>
          ${next && h`<span class="small soft">${date(next.start, { weekday: 'short' })} ${time(next.start)}</span>`}<span class="small soft" style="width:74px;text-align:right">${minutes(x.minutes)}</span></div>` })}</div>
      <div class="row"><div class="grow" style="display:grid">${add('Add a step, such as “Write the outline”, and press Enter', title => s.editSteps(goal.id, x => { x.push(c.newStep(title, u.newMinutes)) }), 'step')}</div><label class="row small soft">Takes ${pick(u.newMinutes, lengths(u.newMinutes), v => { u.newMinutes = v })}</label></div></div></div>`
}

const newGoal = app => editGoal(app, c.newGoal({ color: app.s.data.goals.length % palette.length }))
function editGoal(app, goal) {
  const { s } = app, g = { ...goal }, exists = !!s.goal(g.id)
  app.dialog(() => sheet(app, h`${field('Goal', text(g, 'title', h`id="first"`))}${field('Why it matters', text(g, 'why'))}
    ${toggle('Target date', !!g.targetDate, yes => { if (yes) { const d = new Date(); d.setMonth(d.getMonth() + 1); g.targetDate = c.iso(d) } else delete g.targetDate })}
    ${g.targetDate && field('Finish by', day(g.targetDate, d => { g.targetDate = c.iso(d) }))}
    ${stepper(`Weekly target: ${minutes(g.weeklyMinutes)}`, g.weeklyMinutes, 30, 2400, 30, v => { g.weeklyMinutes = v })}
    ${field('Color', pick(g.color, palette.map(([name], i) => [i, name]), v => { g.color = v }))}`,
  // Steps come from the saved goal, in case one changed while this was open.
  { save: () => s.saveGoal({ ...g, title: g.title.trim(), steps: s.goal(g.id)?.steps ?? g.steps }), label: exists ? 'Save' : 'Add goal', ready: !!g.title.trim() }))
  app.focus('#first')
}

// MARK: Classes

export function Classes(app) {
  const { s } = app, button = label => h`<button class="main" title="Add a class (Ctrl+N)" ${on('click', () => newClass(app))}>${label}</button>`
  if (!s.data.classes.length) return empty('cap', 'No classes yet', 'Add your classes and Daymark plans around them.', button('Add a class'))
  return h`<div class="panel stack" style="padding:20px;flex:1"><div class="row"><h1 class="number grow" style="font-size:28px">Classes</h1>${button('Add class')}</div>
    <div class="scroll">${[...s.data.classes].sort((a, b) => a.title.localeCompare(b.title) || a.kind.localeCompare(b.kind)).map(x => h`<button class="classrow" data-key="${x.id}" ${on('click', () => editClass(app, x))}><span class="swatch" style="--tint:${classColor(x)}"></span>
      <span class="grow"><div class="strong">${x.title}</div><div class="small soft">${[[x.code, x.kind].filter(Boolean).join(' '), x.instructor, x.viewOnly && 'View only'].filter(Boolean).join(' · ')}</div></span>
      <span style="text-align:right"><div>${[...x.weekdays].sort().map(n => shortDays[n - 1]).join(', ')}, ${clockText(x.startMinute)} to ${clockText(x.endMinute)}</div><div class="small soft">${x.location}</div></span></button>`)}</div></div>`
}

const newClass = app => { const today = c.midnight(new Date()), end = new Date(today); end.setMonth(end.getMonth() + 4); editClass(app, c.newClass({ firstDay: c.iso(today), lastDay: c.iso(end) })) }
function editClass(app, item) {
  const { s } = app, x = structuredClone(item), exists = !!s.classMeeting(x.id)
  const clockField = key => h`<input type="time" value="${String(Math.floor(x[key] / 60)).padStart(2, '0')}:${String(x[key] % 60).padStart(2, '0')}" ${on('input', (_, e) => { if (e.value) { const [a, b] = e.value.split(':').map(Number); x[key] = a * 60 + b } })}>`
  app.dialog(() => sheet(app, h`${field('Class', text(x, 'title', h`id="first"`))}${field('Code', text(x, 'code'))}${field('Type', text(x, 'kind', h`placeholder="Lecture, lab…"`))}${field('Room', text(x, 'location'))}${field('Instructor', text(x, 'instructor'))}
    <div class="field">Days<div class="days">${shortDays.map((name, i) => { const n = i + 1, yes = x.weekdays.includes(n); return h`<button aria-pressed="${yes ? 'true' : 'false'}" ${on('click', () => { x.weekdays = yes ? x.weekdays.filter(k => k !== n) : [...x.weekdays, n].sort() })}>${name}</button>` })}</div></div>
    ${field('Starts', clockField('startMinute'))}${field('Ends', clockField('endMinute'))}${field('First day', day(x.firstDay, d => { x.firstDay = c.iso(d) }))}${field('Last day', day(x.lastDay, d => { x.lastDay = c.iso(d) }))}
    ${field('Color', pick(x.color ?? null, [[null, 'Standard'], ...palette.map(([name], i) => [i, name])], v => { if (v === null) delete x.color; else x.color = v }))}
    ${toggle("View only (no reminders, doesn't block planning)", !!x.viewOnly, yes => { x.viewOnly = yes })}
    ${x.skippedDays.length > 0 && h`<div class="field"><span>Skipped: ${[...x.skippedDays].sort().map(monthDay).join(', ')}</span><button class="pill" ${on('click', () => { x.skippedDays = [] })}>Restore all</button></div>`}`,
  { save: () => s.saveClass({ ...x, title: x.title.trim() }), label: exists ? 'Save' : 'Add class', remove: exists && (() => s.deleteClass(x.id)),
    ready: x.title.trim() && x.weekdays.length && x.endMinute > x.startMinute && new Date(x.lastDay) >= new Date(x.firstDay) }))
  app.focus('#first')
}

// MARK: Notes

const newNote = app => { app.u.search = ''; app.s.newNote(); app.focus('.head') }
export function Notes(app) {
  const { s, u } = app, button = h`<button class="main" title="New note (Ctrl+N)" ${on('click', () => newNote(app))}>New note</button>`
  if (!s.data.notes.length) return empty('note', 'No notes yet', 'Write down anything you want to keep.', button)
  const open = s.openNote(), shown = s.data.notes.filter(n => c.noteMatches(n, u.search)).sort((a, b) => new Date(b.edited) - new Date(a.edited))
  return h`<div class="split"><div class="panel"><div class="row"><h1 class="number grow" style="font-size:28px">Notes</h1>${button}</div><input placeholder="Search notes" aria-label="Search notes" value="${u.search}" ${on('input', (_, e) => { u.search = e.value })}>
      ${!shown.length && h`<p class="soft">No notes match “${u.search}”.</p>`}<div class="scroll">${shown.map(n => h`<button class="pick" data-key="${n.id}" ${n.id === open.id ? h`aria-current="true"` : ''} ${on('click', () => { s.selectedNote = n.id })} ${on('contextmenu', e => app.menu(e, [['Delete note', () => s.deleteNote(n.id), true]]))}>
        <div class="one strong">${c.noteHeading(n)}</div><div class="row small" style="gap:6px"><span class="${n.id === open.id ? '' : 'accent'}" style="white-space:nowrap">${c.sameDay(n.edited, s.now) ? time(n.edited) : monthDay(n.edited)}</span><span class="soft one">${c.notePreview(n)}</span></div></button>`)}</div></div>
    <div class="panel" data-key="${open.id}" style="padding:20px"><div class="row"><input class="bare head" placeholder="Title" aria-label="Title" value="${open.title}" ${on('input', (_, e) => s.editNote(open.id, 'title', e.value))}><button class="pill" title="Delete note" aria-label="Delete note" ${on('click', () => s.deleteNote(open.id))}>${icon('trash')}</button></div>
      <div class="small soft">Edited ${date(open.edited, { dateStyle: 'medium' })}, ${time(open.edited)}</div><textarea class="bare write" placeholder="Start typing" aria-label="Note" data-value="${open.body}" ${on('input', (_, e) => s.editNote(open.id, 'body', e.value))}></textarea></div></div>`
}

export const create = { Goals: newGoal, Classes: newClass, Notes: newNote }

// MARK: Year

export function Year(app) {
  const { s, u } = app, life = s.data.life, focus = s.now.getFullYear() + (s.now.getMonth() === 11 ? 1 : 0), low = life.wheel.includes(0) ? null : life.wheel.indexOf(Math.min(...life.wheel))
  const change = key => on('change', (_, e) => s.change(d => { d.life[key] = e.value.trim() })), point = (i, r) => { const a = i / 8 * 2 * Math.PI - Math.PI / 2; return [150 + Math.cos(a) * 105 * r, 140 + Math.sin(a) * 105 * r].map(v => v.toFixed(1)) }, shape = r => c.areas.map((_, i) => point(i, r(i)).join()).join(' ')
  const year = u.year ?? s.now.getFullYear(), start = new Date(year, 0, 1), count = Math.round((new Date(year + 1, 0, 1) - start) / 864e5), lead = start.getDay(), wins = c.wins(s.data), today = c.dayKey(s.now), total = sum(Object.entries(wins).filter(([k]) => k.startsWith(`${year}-`)).map(([, n]) => n))
  return h`<div class="year" style="height:370px;flex:none"><section class="filled stack" style="padding:20px"><div class="number" style="font-size:88px;color:rgb(0 0 0 / .75)">${focus}</div><label for="word">One word for the year</label><input id="word" class="bare number" style="font-size:42px;line-height:1.2" placeholder="Steady" value="${life.yearWord}" ${change('yearWord')}>
      <label for="aim" style="margin-top:8px">The one thing you want to do</label><input id="aim" class="bare strong" style="font-size:18px" placeholder="Run a half marathon" value="${life.yearAim}" ${change('yearAim')}></section>
    ${card("How's life going?", 'target', low === null ? 'Rate each from 1 to 10' : `Lowest right now: ${c.areas[low]}. Start there.`, h`<div class="row grow" style="gap:24px"><div class="areas">${c.areas.map((name, i) => h`<label for="area${i}">${name}</label><input id="area${i}" type="range" min="0" max="10" value="${life.wheel[i]}" ${on('change', (_, e) => s.change(d => { d.life.wheel[i] = Number(e.value) }))}><span class="number" style="font-size:18px;text-align:right">${life.wheel[i] || '–'}</span>`)}</div>
      <svg width="300" viewBox="0 0 300 280" aria-hidden="true" fill="none" stroke="rgb(255 255 255 / .13)">${[0.25, 0.5, 0.75, 1].map(r => h`<polygon points="${shape(() => r)}"/>`)}${c.areas.map((_, i) => h`<path d="M150 140 L${point(i, 1).join(' ')}"/>`)}<polygon points="${shape(i => life.wheel[i] / 10)}" fill="var(--accent)" fill-opacity=".5" stroke="var(--accent)" stroke-width="2"/>${c.areas.map((name, i) => { const [x, y] = point(i, 1.2); return h`<text x="${x}" y="${y}" dy="4" text-anchor="middle" font-size="12" stroke="none" fill="rgb(255 255 255 / .6)">${name}</text>` })}</svg></div>`)}</div>
    <div style="margin-top:12px;flex:none">${card(`Every day of ${year}`, 'grid', h`<span class="row">${total === 1 ? '1 thing done' : `${total} things done`}<button class="pill" aria-label="Previous year" ${on('click', () => { u.year = year - 1 })}>${icon('left')}</button><button class="pill" aria-label="Next year" ${on('click', () => { u.year = year + 1 })}>${icon('right')}</button></span>`, h`
      <svg class="yeargrid" viewBox="0 0 1080 158" role="img" aria-label="${total} things done in ${year}">${Array.from({ length: count }, (_, i) => { const d = c.addDays(start, i), key = c.dayKey(d), n = wins[key] ?? 0, x = Math.floor((lead + i) / 7) * 20, y = 18 + (lead + i) % 7 * 20
        return h`<rect x="${x}" y="${y}" width="17" height="17" rx="3" fill="${n ? 'var(--accent)' : '#fff'}" fill-opacity="${n ? Math.min(1, 0.3 + n * 0.14).toFixed(2) : key > today ? 0.05 : 0.11}" ${key === today ? h`stroke="#fff" stroke-width="1.5"` : ''}/>${d.getDate() === 1 && h`<text x="${x}" y="10" font-size="11" fill="rgb(255 255 255 / .6)">${date(d, { month: 'short' })}</text>`}` })}</svg>
      <p class="small soft">A square gets brighter with each task, habit and priority you finish that day.</p>`)}</div>`
}

// MARK: Settings

const hourName = n => n === 24 ? 'Midnight' : new Date(2027, 0, 4, n).toLocaleTimeString(undefined, { hour: 'numeric' }), hours = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => [a + i, hourName(a + i)])
export function settings(app, tab = 'General') {
  let login = window.host.opensAtLogin?.()
  const view = () => {
    const { s } = app, x = s.data.settings, life = s.data.life, set = key => v => s.set(key, v), aim = key => v => s.change(d => { d.life[key] = v })
    return h`<div class="sheet"><div class="buttons" style="padding-bottom:4px"><div class="tabs">${['General', 'Appearance'].map(name => h`<button ${name === tab ? h`aria-current="page"` : ''} ${on('click', () => { tab = name })}>${name}</button>`)}</div></div><div class="form" data-key="${tab}">${tab === 'Appearance' ? appearance(app) : h`
      <h3>Calendar</h3>${field('Week starts showing at', pick(x.calendarStart ?? 5, hours(0, 12), set('calendarStart')))}
      <h3>Planning</h3>${field('Day starts', pick(x.dayStartHour, hours(0, x.dayEndHour - 1), set('dayStartHour')))}${field('Day ends', pick(x.dayEndHour, hours(x.dayStartHour + 1, 24), set('dayEndHour')))}
      ${stepper(`Break between blocks: ${x.breakMinutes} min`, x.breakMinutes, 0, 60, 5, set('breakMinutes'))}${stepper(`Most goal work per day: ${minutes(x.maxGoalMinutesPerDay)}`, x.maxGoalMinutesPerDay, 30, 720, 30, set('maxGoalMinutesPerDay'))}
      <h3>Daily targets</h3>${stepper(`Water: ${life.waterGoal} glasses`, life.waterGoal, 1, 20, 1, aim('waterGoal'))}${stepper(`Movement: ${life.moveGoal} min`, life.moveGoal, 5, 240, 5, aim('moveGoal'))}${stepper(`Reading: ${life.pagesGoal} pages`, life.pagesGoal, 5, 200, 5, aim('pagesGoal'))}
      <h3>Daily use</h3>${toggle('Remind me before each block and class', x.remindersOn, set('remindersOn'))}${x.remindersOn && stepper(`Remind me ${x.reminderLeadMinutes} min before`, x.reminderLeadMinutes, 0, 60, 5, set('reminderLeadMinutes'))}
      ${window.host.reminderNote && h`<p class="small soft">${window.host.reminderNote}</p>`}
      ${app.sync && h`<h3>Sync</h3><div class="field">${app.sync.status()}<button class="pill" ${on('click', app.sync.open)}>Sync…</button></div>`}${window.host.openFolder && h`${toggle('Open Daymark when I sign in', login, v => { login = window.host.setOpensAtLogin(v) })}<div class="field">Your planner is saved on this computer<button class="pill" ${on('click', () => window.host.openFolder())}>Open folder</button></div>`}`}</div>
      <div class="buttons"><span class="grow"></span><button class="main" ${on('click', app.close)}>Done</button></div></div>`
  }
  app.dialog(view)
}

function appearance(app) {
  const { s, u } = app, look = s.look(), own = look.accent, theme = c.themeOf(look), names = look.pictureNames ?? [], css = v => `rgb(${v.map(n => Math.round(n * 255)).join(' ')})`
  const hex = '#' + (own ? [own.r, own.g, own.b] : c.themes[theme]).map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('')
  return h`<h3>Color</h3><div class="themes">${Object.entries(c.themes).map(([name, color]) => h`<button aria-pressed="${!own && name === theme ? 'true' : 'false'}" ${on('click', () => s.setTheme(name))}><i style="background:${css(color)}"></i>${name[0].toUpperCase() + name.slice(1)}</button>`)}</div>
    <label>Your own color<span class="row">${own && icon('check')}<input type="color" value="${hex}" ${on('change', (_, e) => s.setAccent([1, 3, 5].map(i => parseInt(e.value.slice(i, i + 2), 16) / 255)))}></span></label>
    <h3>Background picture</h3><div class="field">${look.background ? h`<div class="thumb" style="width:96px;background-image:url('pictures/${look.background}')"></div>` : h`<span class="soft">None</span>`}<span class="row">${look.background && h`<button class="pill" ${on('click', () => s.setBackground(null))}>Remove</button>`}<button class="pill" ${flag('disabled', u.adding)} ${on('click', () => app.choosePictures(false, ([name]) => s.setBackground(name)))}>Choose picture…</button></span></div>
    ${look.background && h`<label>Darken<input type="range" min="0.4" max="0.9" step="0.01" value="${c.dimOf(look)}" ${on('change', (_, e) => s.setLook(l => { l.dimming = Number(e.value) }))}></label>`}
    <h3>Pictures card on Today</h3>${names.length > 0 && h`<div class="thumbs">${names.map(name => h`<div class="thumb" data-key="${name}" style="background-image:url('pictures/${name}')"><button class="dot white" aria-label="Remove picture" ${on('click', () => s.removePicture(name))}>${icon('close')}</button></div>`)}</div>`}
    <div class="field"><span class="soft">${names.length ? one(names.length, 'picture') : 'None yet'}</span><button class="pill" ${flag('disabled', u.adding)} ${on('click', app.addPictures)}>${u.adding ? 'Adding…' : 'Add pictures…'}</button></div>
    ${field('Change picture every', pick(c.intervalOf(look), [[30, '30 seconds'], [60, 'Minute'], [300, '5 minutes'], [3600, 'Hour'], [86400, 'Day']], v => s.setLook(l => { l.interval = v })))}${toggle('Show the whole picture', !!look.whole, v => s.setLook(l => { l.whole = v }))}`
}

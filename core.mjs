// Pure planning logic, the same rules as the Mac app: no screen, no clock, no disk.
// Data uses the Mac app's file format, so dates are kept as text like "2027-03-03T14:00:00Z".

export const uid = () => crypto.randomUUID().toUpperCase()
export const iso = d => new Date(d).toISOString().replace(/\.\d{3}Z$/, 'Z')
const pad2 = n => String(n).padStart(2, '0')

// MARK: Dates (always the computer's own time zone)

export const midnight = d => { d = new Date(d); return new Date(d.getFullYear(), d.getMonth(), d.getDate()) }
export const addDays = (d, n) => { d = new Date(d); d.setDate(d.getDate() + n); return d }
export const sameDay = (a, b) => +midnight(a) === +midnight(b)
export const atMinute = (d, m) => { d = midnight(d); d.setHours(Math.floor(m / 60), m % 60); return d }
export const minuteOf = d => { d = new Date(d); return d.getHours() * 60 + d.getMinutes() }
export const weekdayOf = d => new Date(d).getDay() + 1 // 1 is Sunday
export const dayKey = d => { d = new Date(d); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` }
export const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d) }
const daysBetween = (a, b) => Math.round((midnight(b) - midnight(a)) / 864e5)
const min = 60000

// MARK: Data

export const areas = ['Body', 'Mind', 'Work', 'Money', 'Love', 'Family', 'Fun', 'Growth']
export const newLog = () => ({ water: 0, move: 0, pages: 0, line: '', habits: [], priorities: [] })
export const newBlock = o => ({ id: uid(), title: '', minutes: 60, focusedSeconds: 0, ...o, start: iso(o.start) })
export const newStep = (title, minutes = 30) => ({ id: uid(), title, minutes })
export const newGoal = o => ({ id: uid(), title: '', why: '', weeklyMinutes: 180, color: 0, steps: [], ...o })
export const newClass = o => ({ id: uid(), title: '', code: '', kind: '', location: '', instructor: '', weekdays: [], startMinute: 600, endMinute: 650, skippedDays: [], ...o })
export const newRoutine = o => ({ id: uid(), minutes: 60, doneDays: [], skippedDays: [], ...o })

const newLife = () => ({ routines: [], todos: [], habits: [], counters: [], days: {}, wheel: areas.map(() => 0),
  yearWord: '', yearAim: '', book: '', waterGoal: 8, moveGoal: 30, pagesGoal: 20 })
const newSettings = () => ({ dayStartHour: 9, dayEndHour: 18, breakMinutes: 10, maxGoalMinutesPerDay: 240, remindersOn: true, reminderLeadMinutes: 5 })
export const newData = () => ({ version: 1, goals: [], blocks: [], classes: [], life: newLife(), notes: [], settings: newSettings() })

/// Fills in anything an older file lacks. Throws if it isn't a planner file.
export function readData(text) {
  const raw = JSON.parse(text)
  const list = v => { if (!Array.isArray(v)) throw new Error('Not a planner file'); return v }
  if (!raw || typeof raw !== 'object' || !raw.settings) throw new Error('Not a planner file')
  const data = { ...newData(), ...raw, life: { ...newLife(), ...raw.life }, settings: { ...newSettings(), ...raw.settings } }
  for (const items of [data.goals, data.blocks, data.classes, data.notes, data.life.routines, data.life.todos, data.life.habits, data.life.counters]) list(items)
  for (const goal of data.goals) list(goal.steps)
  for (const dated of [...data.blocks.map(b => b.start), ...data.notes.map(n => n.edited)]) if (isNaN(new Date(dated))) throw new Error('Not a planner file')
  for (const k in data.life.days) data.life.days[k] = { ...newLog(), ...data.life.days[k] }
  return data
}

export const isDone = b => !!b.completedAt
export const endOf = b => new Date(+new Date(b.start) + b.minutes * min)
export const isMissed = (b, now) => !isDone(b) && endOf(b) <= now
export const openSteps = g => g.steps.filter(s => !isDone(s))
export const remaining = g => openSteps(g).reduce((n, s) => n + s.minutes, 0)
export const progress = g => g.steps.length ? 1 - openSteps(g).length / g.steps.length : 0
const byStart = (a, b) => new Date(a.start) - new Date(b.start)

// MARK: What's on a day

export function classBlocks(day, data, viewOnly = false) {
  const date = midnight(day)
  return data.classes.filter(c => (viewOnly || !c.viewOnly) && c.weekdays.includes(weekdayOf(day))
      && date >= midnight(c.firstDay) && date <= midnight(c.lastDay)
      && !c.skippedDays.some(s => sameDay(s, day)) && c.endMinute > c.startMinute)
    .map(c => ({ id: c.id, title: c.title, start: iso(atMinute(day, c.startMinute)), minutes: c.endMinute - c.startMinute, focusedSeconds: 0 }))
    .sort(byStart)
}

export function routineBlocks(day, data) {
  const key = dayKey(day)
  return data.life.routines.filter(r => r.weekdays.includes(weekdayOf(day)) && midnight(day) >= midnight(r.firstDay) && !r.skippedDays.includes(key))
    .map(r => {
      const start = iso(atMinute(day, r.startMinute))
      return { id: r.id, title: r.title, start, minutes: r.minutes, focusedSeconds: 0, ...(r.doneDays.includes(key) && { completedAt: start }) }
    })
}

/// Blocks, routines and classes together, in time order.
export function itemsOn(day, data, viewOnly = false) {
  const tag = kind => block => ({ kind, block, id: `${block.id}-${block.start}` })
  return [...data.blocks.filter(b => sameDay(b.start, day)).map(tag('block')),
    ...routineBlocks(day, data).map(tag('routine')), ...classBlocks(day, data, viewOnly).map(tag('class'))]
    .sort((a, b) => byStart(a.block, b.block) || a.block.title.localeCompare(b.block.title))
}

// MARK: Planning

/// First start where it fits without touching `busy`, keeping a break either side.
function firstFit(minutes, window, busy, breakMinutes) {
  const length = minutes * min, gap = breakMinutes * min
  let cursor = window.start
  for (const block of [...busy].sort(byStart)) {
    const start = +new Date(block.start), end = +endOf(block)
    if (end + gap <= cursor) continue
    if (cursor + length + gap <= start) break
    cursor = Math.max(cursor, end + gap)
  }
  return cursor + length <= window.end ? cursor : null
}

/// Working hours still ahead of us, starting on a 5-minute mark.
function openWindow(day, now, settings) {
  const start = Math.max(+atMinute(day, settings.dayStartHour * 60), Math.ceil(now / (5 * min)) * 5 * min)
  const end = +atMinute(day, settings.dayEndHour * 60)
  return start < end ? { start, end } : null
}

export const daysLeft = (goal, now) => goal.targetDate ? daysBetween(now, goal.targetDate) : null

export function dailyMinutesNeeded(goal, now) {
  if (!remaining(goal)) return 0
  const left = daysLeft(goal, now)
  return left === null ? goal.weeklyMinutes / 7 : remaining(goal) / Math.max(1, left + 1)
}

const busyOn = (day, now, data) => [...data.blocks.filter(b => sameDay(b.start, day) && !isMissed(b, now)), ...classBlocks(day, data), ...routineBlocks(day, data)]

/// Suggests blocks for a day. The most urgent goal goes first, then goals take turns so
/// one deadline can't swallow the day. Steps within a goal always stay in order.
export function planDay(day, now, data) {
  const window = openWindow(day, now, data.settings)
  if (!window) return []
  const busy = busyOn(day, now, data)
  let used = busy.filter(b => b.goalID).reduce((n, b) => n + b.minutes, 0)
  const scheduled = new Set(data.blocks.filter(b => !isDone(b) && !isMissed(b, now)).map(b => b.stepID).filter(Boolean))
  const queues = data.goals.map(goal => ({ goal, need: dailyMinutesNeeded(goal, now), steps: openSteps(goal).filter(s => !scheduled.has(s.id)) }))
    .sort((a, b) => b.need - a.need)
  const result = []
  let placed = true
  while (placed) {
    placed = false
    for (const queue of queues) {
      const step = queue.steps[0]
      if (!step) continue
      const start = (used === 0 || used + step.minutes <= data.settings.maxGoalMinutesPerDay)
        ? firstFit(step.minutes, window, busy, data.settings.breakMinutes) : null
      if (start === null) { queue.steps = []; continue }
      const block = newBlock({ title: step.title, start, minutes: step.minutes, goalID: queue.goal.id, stepID: step.id })
      busy.push(block); result.push(block)
      used += step.minutes
      queue.steps.shift()
      placed = true
    }
  }
  return result
}

/// Unfinished blocks from the past week, skipping any whose step was finished or rebooked.
export function missedBlocks(now, data) {
  const cutoff = addDays(now, -7)
  const settled = new Set([...data.goals.flatMap(g => g.steps).filter(isDone).map(s => s.id),
    ...data.blocks.filter(b => !isMissed(b, now)).map(b => b.stepID).filter(Boolean)])
  return data.blocks.filter(b => isMissed(b, now) && new Date(b.start) > cutoff && !settled.has(b.stepID)).sort(byStart)
}

/// Moves missed blocks (or just one) into today's free time. Blocks that don't fit stay put.
export function moveMissed(now, data, only = null) {
  const window = openWindow(now, now, data.settings)
  if (!window) return []
  const busy = busyOn(now, now, data), moved = []
  for (const block of missedBlocks(now, data)) {
    if (only && block.id !== only) continue
    const start = firstFit(block.minutes, window, busy, data.settings.breakMinutes)
    if (start === null) continue
    const next = { ...block, start: iso(start) }
    busy.push(next); moved.push(next)
  }
  return moved
}

// MARK: Progress

export const lastSevenDays = now => Array.from({ length: 7 }, (_, i) => addDays(midnight(now), i - 6))

export const completedMinutes = (day, data, goalID) => data.blocks
  .filter(b => isDone(b) && sameDay(b.completedAt, day) && (!goalID || b.goalID === goalID)).reduce((n, b) => n + b.minutes, 0)

export function cardsOf(settings) {
  return settings.todayCards ? [...new Set(settings.todayCards)].filter(c => cardInfo[c]) : [...standardCards]
}

/// Habits that existed on a day, plus any ticked off for it.
export function habitsOn(day, data) {
  const key = dayKey(day), done = data.life.days[key]?.habits ?? []
  return data.life.habits.filter(h => (h.addedOn ?? '') <= key || done.includes(h.id))
}

/// Finished and total counts across the plan, top 3 and habits. Classes don't count,
/// and neither do a top 3 or habits whose card is hidden, since they couldn't be ticked off.
export function dayScore(day, data) {
  const plan = itemsOn(day, data).filter(i => i.kind !== 'class')
  const log = data.life.days[dayKey(day)] ?? newLog(), shown = cardsOf(data.settings)
  const habits = shown.includes('habits') ? habitsOn(day, data) : []
  const top = shown.includes('topThree') ? log.priorities : []
  return { done: plan.filter(i => isDone(i.block)).length + top.filter(p => p.done).length + habits.filter(h => log.habits.includes(h.id)).length,
    total: plan.length + top.length + habits.length }
}

export function habitStreak(id, now, data) {
  const did = d => data.life.days[dayKey(d)]?.habits.includes(id) ?? false
  let day = midnight(now), count = 0
  if (!did(day)) day = addDays(day, -1)
  while (did(day)) { count++; day = addDays(day, -1) }
  return count
}

const blankLog = l => !l.water && l.sleep == null && !l.move && !l.pages && l.mood == null && l.energy == null && !l.line && !l.habits.length && !l.priorities.length

/// The earliest day with anything to look back at, or today if there isn't one.
export function firstDay(now, data) {
  const dates = [...Object.entries(data.life.days).filter(([, l]) => !blankLog(l)).map(([k]) => fromKey(k)),
    ...data.blocks.map(b => b.start), ...data.life.todos.map(t => t.completedAt).filter(Boolean),
    ...data.life.routines.map(r => r.firstDay), ...data.classes.filter(c => !c.viewOnly).map(c => c.firstDay)]
  return midnight(Math.min(+now, ...dates.map(d => +new Date(d))))
}

/// Things finished per day, for the year grid.
export function wins(data) {
  const result = {}, add = (k, n = 1) => { result[k] = (result[k] ?? 0) + n }
  for (const x of [...data.blocks, ...data.life.todos]) if (isDone(x)) add(dayKey(x.completedAt))
  for (const r of data.life.routines) r.doneDays.forEach(k => add(k))
  for (const [k, l] of Object.entries(data.life.days)) {
    const n = l.habits.length + l.priorities.filter(p => p.done).length
    if (n) add(k, n)
  }
  return result
}

/// Side-by-side columns for overlapping blocks.
export function lanes(blocks) {
  const result = {}
  let cluster = [], ends = []
  const flush = () => { for (const [id, lane] of cluster) result[id] = { lane, count: ends.length }; cluster = []; ends = [] }
  for (const block of [...blocks].sort(byStart)) {
    const start = new Date(block.start)
    if (ends.length && Math.max(...ends) <= start) flush()
    let lane = ends.findIndex(e => e <= start)
    if (lane < 0) lane = ends.length
    ends[lane] = endOf(block)
    cluster.push([block.id, lane])
  }
  flush()
  return result
}

// MARK: Notes

const noteLines = n => [n.title, ...n.body.split(/\r?\n/)].map(s => s.trim()).filter(Boolean)
export const noteEmpty = n => !noteLines(n).length
export const noteHeading = n => noteLines(n)[0] ?? 'New note'
export const notePreview = n => noteLines(n)[1] ?? ''
const plain = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
export const noteMatches = (n, search) => plain(search).split(/\s+/).filter(Boolean).every(w => plain(n.title).includes(w) || plain(n.body).includes(w))

// MARK: Typed notes, like "dentist tue 4pm" or "gym every mon wed fri 7am"

const D = '(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)'
const FULL = '(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)'
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const weekdayNamed = s => DAYS.indexOf(s.slice(0, 3)) + 1
const capital = s => s.slice(0, 1).toUpperCase() + s.slice(1)

function minuteFrom(hour, mins, half) {
  if (hour == null) return null
  let h = Number(hour)
  const m = Number(mins ?? 0)
  if (half) {
    if (h < 1 || h > 12) return null
    h = h % 12 + (half === 'pm' ? 12 : 0)
  } else if (h >= 1 && h <= 6) h += 12 // "at 4" means the afternoon, "at 9" the morning.
  return h < 24 && m < 60 ? h * 60 + m : null
}

function nextDate(month, day, today) {
  for (const year of [today.getFullYear(), today.getFullYear() + 1]) {
    const date = new Date(year, month - 1, day)
    if (date.getMonth() === month - 1 && date.getDate() === day && date >= today) return date
  }
  return null
}

/// Returns {kind: 'event' | 'routine' | 'habit' | 'todo', ...}, or null for a blank line.
export function quickParse(line, now) {
  const original = line.trim()
  if (!original) return null
  let text = original
  /// Removes the first match and returns its groups.
  const take = pattern => {
    const match = new RegExp(pattern, 'i').exec(text)
    if (!match) return null
    text = `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`.split(/\s+/).filter(Boolean).join(' ')
    return [...match].map(g => g?.toLowerCase())
  }
  const clean = () => {
    text = text.replace(/^[ ,.;\-–]+|[ ,.;\-–]+$/g, '')
    take('\\s(?:at|on|by|due|from)$')
    return capital(text || original)
  }
  const today = midnight(now)

  let repeats = null, g
  if ((g = take(`\\b(?:every|each)\\s+(day|weekday|weekend|${D}s?(?:(?:\\s*,\\s*|\\s+and\\s+|\\s+)${D}s?)*)\\b`))) {
    repeats = { day: [1, 2, 3, 4, 5, 6, 7], weekday: [2, 3, 4, 5, 6], weekend: [1, 7] }[g[1]]
      ?? [...new Set(g[1].split(/[^a-z]+/).filter(w => w && w !== 'and').map(weekdayNamed))].sort()
  } else if (take('\\bdaily\\b')) repeats = [1, 2, 3, 4, 5, 6, 7]
  else if (/\bevery\b/i.test(text)) return { kind: 'todo', title: capital(original), due: null } // a repeat we can't represent, so keep the words

  let minutes = 60, time = null
  if ((g = take('\\bfor\\s+(\\d+(?:\\.\\d+)?|an?)\\s*(hours?|hrs?|h|minutes?|mins?|m)\\b')))
    minutes = Math.min(720, Math.max(5, Math.trunc((Number(g[1]) || 1) * (g[2].startsWith('h') ? 60 : 1))))
  const half = '(am|pm)'
  if ((g = take(`\\b(?:from\\s+)?(\\d{1,2})(?::(\\d\\d))?\\s*${half}?\\s*(?:-|–|to)\\s*(\\d{1,2})(?::(\\d\\d))?\\s*${half}\\b`))) {
    const end = minuteFrom(g[4], g[5], g[6])
    let start = minuteFrom(g[1], g[2], g[3] ?? g[6])
    if (end !== null && start !== null && start >= end && !g[3]) start -= 720
    if (end !== null && start !== null && start >= 0 && start < end) { time = start; minutes = end - start }
  }
  if (time === null && (g = take(`\\b(?:at\\s+)?(\\d{1,2})(?::(\\d\\d))?\\s*${half}\\b`))) time = minuteFrom(g[1], g[2], g[3])
  if (time === null && (g = take('(?:\\bat\\s+|@\\s*)(\\d{1,2})(?::(\\d\\d))?\\b'))) time = minuteFrom(g[1], g[2])
  if (time === null && (g = take('\\b(\\d{1,2}):(\\d\\d)\\b'))) time = minuteFrom(g[1], g[2])
  if (time === null && take('\\b(?:at\\s+)?noon\\b')) time = 720

  if (repeats) {
    const title = clean()
    return time === null && repeats.length === 7 ? { kind: 'habit', title } : { kind: 'routine', title, weekdays: repeats, startMinute: time ?? 540, minutes }
  }

  let date = null, isWeekday = false
  if (take('\\btonight\\b')) { date = today; time ??= 1140 }
  else if (take('\\btoday\\b')) date = today
  else if (take('\\b(?:tomorrow|tmrw|tmr)\\b')) date = addDays(today, 1)
  else if ((g = take(`\\b(?:on\\s+|by\\s+|due\\s+)?(${MONTH})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`))) date = nextDate(MONTHS.indexOf(g[1].slice(0, 3)) + 1, Number(g[2]), today)
  else if ((g = take('\\b(?:on|by|due)\\s+(\\d{1,2})/(\\d{1,2})\\b') ?? take('\\b(\\d{1,2})/(\\d{1,2})$'))) date = nextDate(Number(g[1]), Number(g[2]), today)
  else {
    // Short names like "sun" and "sat" are also words, so they need some context.
    const patterns = [`\\b(?:on|this|next|by|due)\\s+(${D})\\b`, `\\b(${FULL})\\b`, `\\b(${D})$`]
    if (time !== null) patterns.push(`\\b(${D})\\b`)
    for (const pattern of patterns) {
      if (!(g = take(pattern))) continue
      const ahead = (weekdayNamed(g[1]) - weekdayOf(today) + 7) % 7
      date = addDays(today, ahead === 0 && g[0].startsWith('next') ? 7 : ahead)
      isWeekday = true
      break
    }
  }

  const title = clean()
  if (time === null) return { kind: 'todo', title, due: date }
  let start = atMinute(date ?? today, time)
  if (start <= now) {
    if (isWeekday) start = atMinute(addDays(date, 7), time)
    else if (!date) start = atMinute(addDays(today, 1), time)
  }
  return { kind: 'event', title, start, minutes }
}

// MARK: Today cards

// Preferred width (a full row is 24) and least height for each card, in starting order.
export const cardInfo = {
  date: [10, 196], brainDump: [8, 196], topThree: [6, 196], plan: [8, 300], water: [4, 158], sleep: [7, 158], move: [5, 158],
  habits: [7, 250], reading: [4, 250], checkIn: [5, 250], list: [8, 230], counters: [8, 230], line: [8, 230], pictures: [7, 230],
}
export const allCards = Object.keys(cardInfo)
export const standardCards = allCards.filter(c => c !== 'pictures')

/// Puts a card just before or after another one.
export function movedCard(cards, card, side, target) {
  if (card === target || !cards.includes(card) || !cards.includes(target)) return cards
  const order = cards.filter(c => c !== card)
  order.splice(order.indexOf(target) + (side === 'after' ? 1 : 0), 0, card)
  return order
}

/// Arranges cards in order, filling every row edge to edge.
/// The plan is a tall card, so the cards around it stack in rows beside it.
export function cardBoard(cards, width, gap = 12) {
  const frames = {}, wide = row => row.reduce((n, c) => n + cardInfo[c][0], 0), tallest = row => Math.max(...row.map(c => cardInfo[c][1]))
  let height = 0
  const rowsOf = (list, limit) => list.reduce((rows, card) => {
    const last = rows.at(-1)
    if (last && wide(last) + cardInfo[card][0] <= limit) last.push(card); else rows.push([card])
    return rows
  }, [])
  const balanced = rows => {
    // Moves a card down when the last row would otherwise hold one very stretched card.
    if (rows.length > 1 && rows.at(-1).length === 1 && rows.at(-2).length > 2) rows.at(-1).unshift(rows.at(-2).pop())
    return rows
  }
  const place = (rows, x, w, stretch = 1) => {
    for (const row of rows) {
      const top = height ? height + gap : 0, h = tallest(row) * stretch, unit = (w - gap * (row.length - 1)) / wide(row)
      let left = x
      for (const card of row) { frames[card] = { x: left, y: top, w: unit * cardInfo[card][0], h }; left += frames[card].w + gap }
      height = top + h
    }
  }
  let waiting = []
  const rest = [...cards]
  while (rest.length) {
    const card = rest.shift()
    if (card !== 'plan') { waiting.push(card); continue }
    // Full rows stay above the plan. A short leftover row moves beside it, putting the plan on the right.
    const rows = rowsOf(waiting, 24)
    let side = rows.length && wide(rows.at(-1)) < 16 ? rows.pop() : []
    const onRight = side.length > 0
    place(rows, 0, width)
    waiting = []
    while (rest.length && rowsOf([...side, rest[0]], 16).length <= 2) side = [...side, rest.shift()]
    const beside = balanced(rowsOf(side, 16)), top = height ? height + gap : 0, least = cardInfo.plan[1]
    if (!beside.length) { frames.plan = { x: 0, y: top, w: width, h: least }; height = top + least; continue }
    const planWidth = (width - gap) / 3, sideWidth = width - gap - planWidth, gaps = gap * (beside.length - 1)
    const content = beside.reduce((n, row) => n + tallest(row), 0), h = Math.max(least, content + gaps)
    place(beside, onRight ? 0 : planWidth + gap, sideWidth, (h - gaps) / content)
    frames.plan = { x: onRight ? sideWidth + gap : 0, y: top, w: planWidth, h }
    height = top + h
  }
  place(balanced(rowsOf(waiting, 24)), 0, width)
  return { frames, height }
}

// MARK: Colors and pictures

export const themes = { ember: [1, 0.48, 0.16], ocean: [0.25, 0.70, 0.95], forest: [0.42, 0.80, 0.48], violet: [0.70, 0.50, 1],
  rose: [1, 0.47, 0.62], gold: [1, 0.76, 0.28], silver: [0.80, 0.83, 0.88] }
export const mix = (a, b, part) => a.map((v, i) => v + (b[i] - v) * part)
export const luminance = c => { const [r, g, b] = c.map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const shifted = (c, to, ok) => { for (let i = 0; i <= 50; i++) { const m = mix(c, to, i / 50); if (ok(m)) return m } return to }

export const themeOf = look => themes[look?.themeName] ? look.themeName : 'ember'
/// Colors worked out from the theme or custom color, kept light or dark enough to read against.
export function lookOf(look = {}) {
  const own = look.accent && [look.accent.r, look.accent.g, look.accent.b]
  if (!own && themeOf(look) === 'ember') return { accent: themes.ember, hero: themes.ember, deep: [0.80, 0.24, 0.08] }
  const accent = shifted(own ?? themes[themeOf(look)], [1, 1, 1], c => luminance(c) >= 0.2)
  return { accent, hero: shifted(accent, [0, 0, 0], c => luminance(c) <= 0.3), deep: shifted(mix(accent, [0, 0, 0], 0.25), [0, 0, 0], c => luminance(c) <= 0.1) }
}
export const dimOf = look => Math.min(0.9, Math.max(0.4, look?.dimming ?? 0.65))
export const intervalOf = look => Math.max(30, look?.interval ?? 30)

/// The picture due now. `skip` moves forward or back from it.
export function pictureAt(look, date, skip = 0) {
  const names = look?.pictureNames ?? []
  if (!names.length) return null
  const local = +date / 1000 - new Date(date).getTimezoneOffset() * 60, turn = Math.floor(local / intervalOf(look)) + skip
  return names[(turn % names.length + names.length) % names.length]
}

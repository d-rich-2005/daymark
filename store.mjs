// Everything the app knows and can change. The host saves files and shows notifications.
import * as c from './core.mjs'

export function createStore(host, clock = () => new Date()) {
  const s = {
    data: c.newData(), now: clock(), screen: 'Today', day: clock(), pastDay: null, editingCards: false,
    focus: null, toast: null, message: null, thoughts: '', selectedGoal: null, selectedNote: null,
    changed: () => {}, canSave: true,
    saved: () => {}, intact: false, unsaved: false, // For sync: runs after each save, whether an existing planner was read, and whether the last save failed.
  }
  const discarded = new Set() // Pictures to delete on quitting, unless Undo brought them back.
  let typing = null, toastTimer = null, lastTick = clock()

  s.start = () => {
    const { text, error } = host.load()
    if (error) { s.canSave = false; s.message = `Couldn't open your saved data, so changes won't be saved: ${error}`; return }
    if (text == null) return
    try { s.data = c.readData(text); s.intact = true } catch {
      const kept = host.setAside()
      if (kept.error) { s.canSave = false; s.message = `Your saved data couldn't be read, and changes won't be saved: ${kept.error}` }
      else s.message = `Your saved data couldn't be read, so Daymark started fresh. The old file is kept as ${kept.name}.`
    }
  }

  const save = () => {
    clearTimeout(typing); typing = null
    if (!s.canSave) return
    const error = host.save(JSON.stringify(s.data, null, 2))
    s.unsaved = !!error
    if (error) s.message = `Couldn't save: ${error}`
    else s.saved()
  }

  /// Every edit goes through here. Pass `undo` to offer an Undo button for a few seconds.
  s.change = (edit, undo = null) => {
    s.now = clock()
    const before = s.data, next = structuredClone(before)
    edit(next)
    if (JSON.stringify(next) === JSON.stringify(before)) return
    s.data = next
    clearTimeout(toastTimer)
    s.toast = undo ? { text: undo, before } : null
    if (undo) { toastTimer = setTimeout(() => { s.toast = null; s.changed() }, 7000); toastTimer.unref?.() }
    save()
    s.changed()
  }
  s.undo = () => {
    if (!s.toast) return
    const { before } = s.toast
    s.change(d => { for (const k of Object.keys(d)) delete d[k]; Object.assign(d, structuredClone(before)) })
    if (s.focus && !s.block(s.focus.id)) s.focus = null
    s.changed()
  }
  /// Takes in changes from another device. They also go into what Undo would bring back, so Undo only undoes your own edit.
  s.merge = edit => {
    const next = edit(s.data)
    if (s.toast) s.toast.before = edit(s.toast.before)
    s.data = next
    if (s.focus && !s.block(s.focus.id)) s.focus = null
    save()
    s.changed()
  }
  /// Writes typing that hasn't been saved yet.
  s.flush = () => { if (typing) save() }
  /// Writes anything not saved yet. Call before quitting.
  s.finish = () => {
    s.stopFocus()
    if (typing) save()
    const look = s.look()
    if (s.canSave) for (const name of discarded) if (look.background !== name && !(look.pictureNames ?? []).includes(name)) host.deletePicture(name)
  }

  s.tick = () => {
    const before = s.now
    s.now = clock()
    // Follow the calendar past midnight if this week was showing.
    if (!c.sameDay(before, s.now) && c.sameDay(s.day, before)) s.day = s.now
    s.remind(lastTick)
    lastTick = s.now
  }

  // MARK: Reminders

  s.remind = since => {
    const { remindersOn, reminderLeadMinutes } = s.data.settings, lead = reminderLeadMinutes * 60000
    if (remindersOn) for (const day of [s.now, c.addDays(s.now, 1)]) for (const { block } of c.itemsOn(day, s.data)) {
      const start = +new Date(block.start), due = start - lead
      // Skip ones that passed while the computer slept.
      if (!c.isDone(block) && due > since && due <= s.now && start > s.now - 60000) {
        const place = s.data.classes.find(x => x.id === block.id)?.location
        host.notify(block.title, `${time(block.start)}, ${minutes(block.minutes)}${place ? ` · ${place}` : ''}`)
      }
    }
    const b = s.focus && s.block(s.focus.id)
    if (b && !s.focus.told && s.focusLeft(b) <= 0) { s.focus.told = true; host.notify(`Time's up: ${b.title}`, 'Mark it done, or keep going.') }
  }

  // MARK: Lookups

  s.goal = id => s.data.goals.find(g => g.id === id)
  s.block = id => s.data.blocks.find(b => b.id === id)
  s.classMeeting = id => s.data.classes.find(x => x.id === id)
  s.look = () => s.data.settings.look ?? {}
  s.cards = () => c.cardsOf(s.data.settings)
  s.missed = () => c.missedBlocks(s.now, s.data).filter(b => b.id !== s.focus?.id)
  /// What to do now: the running focus, the current block, or the next one today.
  s.upNext = () => s.block(s.focus?.id) ?? c.itemsOn(s.now, s.data).filter(i => i.kind === 'block').map(i => i.block).find(b => !c.isDone(b) && c.endOf(b) > s.now)

  // MARK: Days

  s.go = screen => { s.screen = screen; s.editingCards = false }
  s.shownDay = () => s.pastDay ?? s.now
  s.log = day => s.data.life.days[c.dayKey(day)] ?? c.newLog()
  s.firstDay = () => c.firstDay(s.now, s.data)
  /// Shows an earlier day on Today. Today or later goes back to the live view.
  s.open = day => {
    s.now = clock()
    s.editingCards = false
    const start = c.midnight(Math.max(+new Date(day), +s.firstDay()))
    s.pastDay = start < c.midnight(s.now) ? c.atMinute(start, 720) : null
  }
  s.step = n => s.open(c.addDays(s.shownDay(), n))
  s.editLog = (edit, key = c.dayKey(s.pastDay ?? clock())) => s.change(d => edit(d.life.days[key] ??= c.newLog()))

  // MARK: Schedule

  const upsert = (list, item) => { const i = list.findIndex(x => x.id === item.id); if (i < 0) list.push(item); else list[i] = item }
  const drop = (list, id) => list.splice(0, list.length, ...list.filter(x => x.id !== id))
  const setDone = (x, date) => { if (date) x.completedAt = c.iso(date); else delete x.completedAt }

  s.saveBlock = block => s.change(d => upsert(d.blocks, block))
  s.deleteBlock = id => { if (s.focus?.id === id) s.stopFocus(); s.change(d => drop(d.blocks, id), 'Block deleted') }
  /// Finishing a block also finishes the goal step it was for.
  s.toggleBlock = id => {
    if (s.focus?.id === id) s.stopFocus()
    s.change(d => {
      const b = d.blocks.find(x => x.id === id)
      if (!b) return
      const done = c.isDone(b) ? null : clock()
      setDone(b, done)
      if (b.stepID) for (const g of d.goals) for (const step of g.steps) if (step.id === b.stepID) setDone(step, done)
    })
  }
  s.toggle = item => {
    if (item.kind === 'block') return s.toggleBlock(item.block.id)
    const key = c.dayKey(item.block.start)
    if (item.kind === 'routine') s.change(d => {
      const r = d.life.routines.find(x => x.id === item.block.id)
      r.doneDays = r.doneDays.includes(key) ? r.doneDays.filter(k => k !== key) : [...r.doneDays, key]
    })
  }
  /// Moving one day of a repeating task leaves the other days alone.
  s.move = (item, start) => {
    const label = `Moved to ${new Date(start).toLocaleDateString(undefined, { weekday: 'long' })} at ${time(start)}`
    if (item.kind === 'block') s.change(d => { d.blocks.find(b => b.id === item.block.id).start = c.iso(start) }, label)
    if (item.kind === 'routine') s.change(d => {
      d.life.routines.find(r => r.id === item.block.id).skippedDays.push(c.dayKey(item.block.start))
      d.blocks.push(c.newBlock({ title: item.block.title, start, minutes: item.block.minutes }))
    }, label)
  }
  s.skipRoutine = item => s.change(d => { d.life.routines.find(r => r.id === item.block.id).skippedDays.push(c.dayKey(item.block.start)) }, `Skipped ${item.block.title}`)
  s.deleteRoutine = id => s.change(d => drop(d.life.routines, id), 'Repeating task deleted')
  s.planToday = () => {
    const added = c.planDay(clock(), clock(), s.data)
    if (added.length) return s.change(d => d.blocks.push(...added), added.length === 1 ? 'Planned 1 step' : `Planned ${added.length} steps`)
    s.message = s.data.goals.every(g => !c.openSteps(g).length)
      ? 'Add a goal with a few steps first, then Daymark can plan them for you.'
      : "Nothing to add. Your next steps are already scheduled, or there's no working time left today."
  }
  s.moveMissed = id => {
    const [moved] = c.moveMissed(clock(), s.data, id)
    if (moved) s.saveBlock(moved); else s.message = "There isn't a big enough gap left in today's working hours."
  }
  /// Files each typed line where it belongs.
  s.sort = text => {
    const now = clock(), thoughts = text.split(/\r?\n/).map(l => c.quickParse(l, now)).filter(Boolean)
    if (!thoughts.length) return false
    s.change(d => {
      for (const { kind, title, ...t } of thoughts) {
        if (kind === 'event') d.blocks.push(c.newBlock({ title, start: t.start, minutes: t.minutes }))
        if (kind === 'routine') d.life.routines.push(c.newRoutine({ title, ...t, firstDay: c.iso(now) }))
        if (kind === 'habit') d.life.habits.push({ id: c.uid(), title, addedOn: c.dayKey(now) })
        if (kind === 'todo') d.life.todos.push({ id: c.uid(), title, ...(t.due && { due: c.iso(t.due) }) })
      }
    }, thoughts.length === 1 ? describe(thoughts[0]) : `Sorted ${thoughts.length} thoughts`)
    return true
  }

  // MARK: Life

  s.addHabit = title => s.change(d => d.life.habits.push({ id: c.uid(), title, addedOn: c.dayKey(clock()) }))
  s.removeFrom = (list, id, undo) => s.change(d => drop(d.life[list], id), undo)
  s.toggleTodo = id => s.change(d => { const t = d.life.todos.find(x => x.id === id); setDone(t, c.isDone(t) ? null : clock()) })
  s.addCounter = title => s.change(d => d.life.counters.push({ id: c.uid(), title, since: c.iso(clock()) }))
  s.resetCounter = id => s.change(d => { d.life.counters.find(x => x.id === id).since = c.iso(clock()) }, 'Back to day 0')

  // MARK: Goals

  s.saveGoal = goal => { s.selectedGoal = goal.id; s.change(d => upsert(d.goals, goal)) }
  /// Finished blocks stay in the history; open ones for this goal are removed.
  s.deleteGoal = id => {
    if (s.block(s.focus?.id)?.goalID === id) s.stopFocus()
    s.change(d => { drop(d.goals, id); d.blocks = d.blocks.filter(b => b.goalID !== id || c.isDone(b)) })
  }
  s.editSteps = (goalID, edit) => {
    s.change(d => {
      const goal = d.goals.find(g => g.id === goalID)
      edit(goal.steps)
      const ids = new Set(goal.steps.map(x => x.id))
      d.blocks = d.blocks.filter(b => b.goalID !== goalID || c.isDone(b) || !b.stepID || ids.has(b.stepID))
    })
    if (s.focus && !s.block(s.focus.id)) s.focus = null
  }
  /// Ticking a step off closes blocks that have started and clears ones still ahead.
  s.toggleStep = (id, goalID) => {
    if (s.block(s.focus?.id)?.stepID === id) s.stopFocus()
    const now = clock()
    s.change(d => {
      const step = d.goals.find(g => g.id === goalID).steps.find(x => x.id === id)
      if (c.isDone(step)) return setDone(step, null)
      setDone(step, now)
      d.blocks = d.blocks.filter(b => b.stepID !== id || c.isDone(b) || new Date(b.start) <= now)
      for (const b of d.blocks) if (b.stepID === id && !c.isDone(b)) setDone(b, now)
    })
  }

  // MARK: Focus

  s.startFocus = id => { s.stopFocus(); const b = s.block(id); if (b && !c.isDone(b)) s.focus = { id, start: clock(), told: b.focusedSeconds >= b.minutes * 60 }; s.changed() }
  s.stopFocus = () => {
    if (!s.focus) return
    const { id, start } = s.focus
    s.focus = null
    s.change(d => { const b = d.blocks.find(x => x.id === id); if (b) b.focusedSeconds += (clock() - start) / 1000 })
  }
  s.focusLeft = b => b.minutes * 60 - b.focusedSeconds - (s.focus?.id === b.id ? Math.max(0, clock() - s.focus.start) / 1000 : 0)

  // MARK: Classes

  s.saveClass = item => s.change(d => upsert(d.classes, item))
  s.deleteClass = id => s.change(d => drop(d.classes, id), 'Class deleted')
  s.skipClass = (id, day) => s.change(d => d.classes.find(x => x.id === id).skippedDays.push(c.iso(c.midnight(day))), 'Class skipped that day')

  // MARK: Notes

  s.openNote = () => s.data.notes.find(n => n.id === s.selectedNote) ?? [...s.data.notes].sort((a, b) => new Date(b.edited) - new Date(a.edited))[0]
  /// Opens a blank note, reusing one if it's already there.
  s.newNote = () => {
    const blank = s.data.notes.find(c.noteEmpty)
    const note = blank ?? { id: c.uid(), title: '', body: '', edited: c.iso(clock()) }
    s.selectedNote = note.id
    if (!blank) s.change(d => d.notes.push(note))
  }
  /// Updates as you type, and writes to disk once you pause.
  s.editNote = (id, field, text) => {
    const note = s.data.notes.find(n => n.id === id)
    if (!note || note[field] === text) return
    s.selectedNote = id
    s.data = { ...s.data, notes: s.data.notes.map(n => n.id === id ? { ...n, [field]: text, edited: c.iso(clock()) } : n) }
    s.toast = null // Undoing something older would also undo this typing.
    clearTimeout(typing)
    typing = setTimeout(() => { save(); s.changed() }, 500)
  }
  s.deleteNote = id => {
    const note = s.data.notes.find(n => n.id === id)
    if (note) s.change(d => drop(d.notes, id), c.noteEmpty(note) ? null : 'Note deleted')
  }

  // MARK: Settings and appearance

  s.set = (key, value, undo) => s.change(d => { d.settings[key] = value }, undo)
  s.setCards = (cards, undo) => s.set('todayCards', cards, undo)
  s.setLook = (edit, undo) => s.change(d => edit(d.settings.look ??= {}), undo)
  s.setTheme = name => s.setLook(l => { l.themeName = name; delete l.accent })
  s.setAccent = ([r, g, b]) => s.setLook(l => { l.accent = { r, g, b } })
  s.setBackground = name => {
    const old = s.look().background
    if (old) discarded.add(old)
    s.setLook(l => { if (name) l.background = name; else delete l.background }, name ? null : 'Background removed')
  }
  s.addPictures = names => s.change(d => {
    const look = d.settings.look ??= {}
    look.pictureNames = [...look.pictureNames ?? [], ...names]
    const cards = c.cardsOf(d.settings)
    if (!cards.includes('pictures')) d.settings.todayCards = [...cards, 'pictures']
  })
  s.removePicture = name => { discarded.add(name); s.setLook(l => { l.pictureNames = l.pictureNames.filter(n => n !== name) }, 'Picture removed') }

  return s
}

// MARK: Words

export const time = d => new Date(d).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
export const clockText = m => time(c.atMinute(new Date(2027, 0, 4), m))
export const minutes = m => m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} hr ${m % 60} min` : `${m / 60} hr`
export const shortDays = Array.from({ length: 7 }, (_, i) => new Date(2027, 0, 3 + i).toLocaleDateString(undefined, { weekday: 'short' }))
export const date = (d, options) => new Date(d).toLocaleDateString(undefined, options)
export const monthDay = d => date(d, { month: 'short', day: 'numeric' })
export function describe(t) {
  if (t.kind === 'event') return `${t.title} → ${date(t.start, { weekday: 'short', month: 'short', day: 'numeric' })}, ${time(t.start)}`
  if (t.kind === 'routine') return `${t.title} → ${t.weekdays.length === 7 ? 'every day' : t.weekdays.map(n => shortDays[n - 1]).join(', ')} at ${clockText(t.startMinute)}`
  return `${t.title} → ${t.kind === 'habit' ? 'habits' : `list${t.due ? `, ${monthDay(t.due)}` : ''}`}`
}

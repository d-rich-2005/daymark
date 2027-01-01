// Keeps planners on several devices the same. The planner is split into small records, one for each item or setting,
// so changes to different things on different devices are all kept. For the same thing, the newest edit wins.
import * as c from './core.mjs'

// MARK: Planner to records and back

const lists = { goal: d => d.goals, block: d => d.blocks, class: d => d.classes, note: d => d.notes, routine: d => d.life.routines, todo: d => d.life.todos, habit: d => d.life.habits, counter: d => d.life.counters }
const ordered = ['goal', 'class', 'routine', 'todo', 'habit', 'counter'] // The rest are always shown by time.
const lifeLists = ['routines', 'todos', 'habits', 'counters', 'days']
const local = ['todayCards', 'look'] // Card layout and pictures belong to each device.
const sharedLook = ['themeName', 'accent']

/// JSON with sorted keys, because the database doesn't keep their order.
export const text = v => JSON.stringify(v, (_, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x)
const same = (a, b) => text(a ?? null) === text(b ?? null)

/// Anything still at its default is left out, so a new device's defaults never replace real settings.
export function toRecords(data) {
  const out = new Map(), put = (key, value, normal) => { if (value != null && !same(value, normal)) out.set(key, value) }
  const order = (key, items) => put(`order/${key}`, items.map(x => x.id), [])
  for (const [kind, list] of Object.entries(lists)) {
    for (const item of list(data)) {
      if (kind !== 'goal') { put(`${kind}/${item.id}`, item); continue }
      const { steps, ...goal } = item
      put(`goal/${goal.id}`, goal)
      for (const step of steps) put(`step/${goal.id}/${step.id}`, step)
      order(`step/${goal.id}`, steps)
    }
    if (ordered.includes(kind)) order(kind, list(data))
  }
  const log = c.newLog(), life = c.newData().life, settings = c.newData().settings
  for (const [day, { habits, ...rest }] of Object.entries(data.life.days)) {
    for (const [field, value] of Object.entries(rest)) put(`day/${day}/${field}`, value, log[field])
    for (const id of habits) put(`did/${day}/${id}`, true)
  }
  for (const [key, value] of Object.entries(data.life)) if (!lifeLists.includes(key)) put(`life/${key}`, value, life[key])
  for (const [key, value] of Object.entries(data.settings)) if (!local.includes(key)) put(`setting/${key}`, value, settings[key])
  for (const key of sharedLook) put(`look/${key}`, data.settings.look?.[key])
  return out
}

/// Puts records into a planner, keeping what belongs only to this device. Throws if the result isn't a planner.
export function fromRecords(records, device) {
  const fresh = c.newData(), d = { ...device, goals: [], blocks: [], classes: [], notes: [], life: fresh.life, settings: fresh.settings }, steps = new Map(), look = { ...device.settings.look }
  for (const key of local) if (device.settings[key] !== undefined) d.settings[key] = device.settings[key]
  for (const key of sharedLook) delete look[key]
  const sorted = (items, key) => {
    const place = new Map((records.get(`order/${key}`) ?? []).map((id, i) => [id, i])), rank = x => place.get(x.id) ?? Infinity
    return items.sort((a, b) => rank(a) === rank(b) ? (a.id < b.id ? -1 : 1) : rank(a) - rank(b))
  }
  const named = (object, key) => { if (key === '__proto__') throw new Error('Bad record'); return object }
  for (const [key, stored] of records) {
    if (stored == null) continue
    const value = structuredClone(stored), [kind, a, b] = key.split('/')
    if (kind === 'goal') d.goals.push({ ...value, steps: [] })
    else if (lists[kind]) lists[kind](d).push(value)
    else if (kind === 'step') steps.set(a, [...steps.get(a) ?? [], value])
    else if (kind === 'day' || kind === 'did') {
      if (!/^\d{4}-\d\d-\d\d$/.test(a)) throw new Error('Bad record')
      const log = d.life.days[a] ??= c.newLog()
      if (kind === 'did') log.habits.push(b); else named(log, b)[b] = value
    } else if (kind === 'life') named(d.life, a)[a] = value
    else if (kind === 'setting') named(d.settings, a)[a] = value
    else if (kind === 'look' && sharedLook.includes(a)) look[a] = value
  }
  for (const goal of d.goals) goal.steps = sorted(steps.get(goal.id) ?? [], `step/${goal.id}`)
  for (const kind of ordered) sorted(lists[kind](d), kind)
  for (const log of Object.values(d.life.days)) log.habits.sort()
  if (Object.keys(look).length) d.settings.look = look; else delete d.settings.look
  return c.readData(JSON.stringify(d))
}

// MARK: Syncing

// What each device remembers: `known` is the online copy as last seen, `pending` is edits not sent yet,
// both as key -> [value, time edited], with null for deleted. `seen` is how far through the online changes it has read.
const blank = () => ({ known: {}, pending: {}, seen: 0, joined: false })
const old = '1970-01-01T00:00:00.000Z'
const overlay = m => new Map(Object.entries({ ...m.known, ...m.pending }).map(([k, [v]]) => [k, v]))

/// `server` talks to the database, `memory` loads and saves what this device remembers.
export function createSync(store, server, memory, clock = () => new Date()) {
  const sync = { state: 'idle', error: null, last: null, changed: () => {} }
  let running = null, again = false
  const read = () => memory.load() ?? blank()

  /// Call once the planner is loaded.
  sync.start = () => {
    // With the planner missing or unreadable, its items weren't deleted by anyone. Forget, and get them back from online.
    if (!store.intact && memory.load()) memory.save(blank())
    store.saved = () => { store.intact = true; if (server.signedIn()) { sync.note(); sync.soon() } }
  }
  /// Starts over, for a different account.
  sync.forget = () => { memory.save(null); Object.assign(sync, { state: 'idle', error: null, last: null }) }
  /// Waits for any sync still going, so it can't carry on into another account.
  sync.rest = async () => { while (running) await running }

  /// Works out what changed on this device since last time.
  sync.note = () => {
    const m = read(), now = toRecords(store.data), before = toRecords(fromRecords(overlay(m), store.data))
    let changed = false
    const edit = (key, value) => {
      const last = (m.pending[key] ?? m.known[key])?.[1]
      // Later than what it replaces, even if this device's clock is slow. On joining, the account's version wins.
      const time = !m.joined ? old : new Date(Math.max(+clock(), last ? +new Date(last) + 1 : 0)).toISOString()
      m.pending[key] = [value, time]; changed = true
    }
    for (const [key, value] of now) if (!same(value, before.get(key))) edit(key, value)
    for (const key of before.keys()) if (!now.has(key)) edit(key, null)
    if (changed) memory.save(m)
  }

  async function once() {
    sync.note()
    const sending = Object.entries(read().pending)
    for (let i = 0; i < sending.length; i += 200) {
      const part = sending.slice(i, i + 200)
      await server.push(part.map(([key, [value, edited]]) => ({ key, value, edited })))
      const m = read()
      for (const [key, [value, edited]] of part) if (m.pending[key]?.[1] === edited) { m.known[key] = [value, edited]; delete m.pending[key] }
      memory.save(m)
    }
    // Read every page before using any, so a goal never turns up without its steps.
    const incoming = []
    let seen = read().seen
    for (;;) {
      const page = await server.pull(seen)
      if (!page.length) break
      incoming.push(...page); seen = page.at(-1).seq
    }
    sync.note() // Typing may have carried on meanwhile.
    const m = read()
    for (const { key, value, edited } of incoming) {
      m.known[key] = [value ?? null, edited]
      if (m.pending[key] && new Date(m.pending[key][1]) <= new Date(edited)) delete m.pending[key]
    }
    m.seen = seen; m.joined = true
    const records = overlay(m), next = fromRecords(records, store.data)
    if (text([...toRecords(next)]) !== text([...toRecords(store.data)]) && !same(next, store.data)) {
      const fresh = new Map(incoming.map(r => [r.key, records.get(r.key)]))
      const quiet = store.saved
      store.saved = () => {}
      // The planner is saved before the memory of it. The other way round, a crash between them would look like edits.
      try {
        store.merge(data => data === store.data ? next : fromRecords(new Map([...toRecords(data), ...fresh]), data))
        // Remembering changes that weren't saved would make the old planner look like new edits next time.
        if (store.unsaved) throw failure("This device is out of space, so syncing is paused.")
      } finally { store.saved = quiet }
    }
    memory.save(m)
  }

  /// Sends and receives everything. Safe to call at any time.
  sync.now = () => {
    if (!server.signedIn() || !store.canSave || store.unsaved) return Promise.resolve()
    if (running) { again = true; return running }
    const show = (state, error = null) => { sync.state = state; sync.error = error; sync.changed() }
    show('syncing')
    return running = (async () => {
      try {
        await memory.alone(async () => { do { again = false; await once() } while (again) })
        sync.last = clock(); show('idle')
      } catch (error) { show(error.offline ? 'offline' : error.signedOut ? 'signedOut' : 'failed', error.message) } finally { running = null }
    })()
  }
  let timer = null
  sync.soon = (ms = 1500) => { clearTimeout(timer); timer = setTimeout(sync.now, ms) }
  return sync
}

// MARK: Supabase

const failure = (message, more) => Object.assign(new Error(message), more)
const plain = {
  invalid_credentials: "That email and password don't match.", signup_disabled: "New accounts aren't open yet.", otp_expired: 'That code is wrong or too old. Check it, or send a new one.',
  email_address_invalid: "That email address doesn't look right.", validation_failed: "That email address doesn't look right.", email_not_confirmed: "Your email isn't confirmed yet.",
  over_email_send_rate_limit: 'Too many emails were sent. Wait a few minutes, then try again.', over_request_rate_limit: 'Too many tries. Wait a few minutes, then try again.',
}
export const shortestPassword = 8

/// Uses Supabase's web addresses directly, so the app needs no extra library.
export function createServer({ url, key }, session, fetcher = (...x) => fetch(...x)) {
  const call = async (path, { token, method = 'POST', body } = {}) => {
    let response
    try {
      response = await fetcher(url + path, { method, headers: { apikey: key, ...(token && { authorization: `Bearer ${token}` }), 'content-type': 'application/json' }, body: body && JSON.stringify(body).replaceAll('\\u0000', ''), signal: AbortSignal.timeout(20000) })
    } catch { throw failure("Can't reach the internet. Daymark will catch up later.", { offline: true }) }
    const text = await response.text()
    let answer = null
    try { answer = text ? JSON.parse(text) : null } catch { /* not JSON */ }
    if (!response.ok) throw failure(plain[answer?.error_code] ?? answer?.msg ?? answer?.message ?? answer?.error_description ?? `The sync service answered with error ${response.status}.`, { status: response.status, code: answer?.error_code ?? answer?.code, offline: response.status >= 500 || response.status === 429 })
    return answer
  }
  const keep = a => session.save({ access: a.access_token, refresh: a.refresh_token, until: Date.now() + a.expires_in * 1000, user: a.user.id, email: a.user.email })
  async function refresh() {
    try { keep(await call('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: session.load().refresh } })) } catch (error) {
      if (error.offline) throw error
      session.save({ ...session.load(), access: null, refresh: null })
      throw failure('Sign in again to keep syncing.', { signedOut: true })
    }
  }
  const authed = async (path, options) => {
    if (!session.load()?.refresh) throw failure('Sign in again to keep syncing.', { signedOut: true })
    if (session.load().until < Date.now() + 60000) await refresh()
    try { return await call(path, { ...options, token: session.load().access }) } catch (error) {
      if (error.status !== 401) throw error
      await refresh()
      return call(path, { ...options, token: session.load().access })
    }
  }
  const passwordSignIn = (email, password) => call('/auth/v1/token?grant_type=password', { body: { email, password } })
  const enter = answer => { const before = session.load()?.user; keep(answer); return before !== answer.user.id }
  // Waiting for a code is remembered, because phones often close the app while someone reads their email.
  const wait = (type, email) => { const { access, refresh, until, ...last } = session.load() ?? {}; session.save({ ...last, waiting: type && { type, email, at: Date.now() } }) }
  let proved = null // A code works only once, so keep what it gave in case setting the password fails.
  return {
    signedIn: () => !!session.load()?.refresh,
    account: () => session.load(),
    /// Gives back whether this is a different account from last time.
    async signIn(email, password) {
      return enter(await passwordSignIn(email, password))
    },
    waiting() { const w = session.load()?.waiting; return w && Date.now() - w.at < 36e5 ? w : null },
    stopWaiting: () => wait(null),
    /// Starts a new account. A code arrives by email, unless that address already has one.
    async create(email, password) { await call('/auth/v1/signup', { body: { email, password } }); wait('signup', email) },
    async sendCode(type, email) { await (type === 'signup' ? call('/auth/v1/resend', { body: { type, email } }) : call('/auth/v1/recover', { body: { email } })); wait(type, email) },
    /// Finishes a new account or a forgotten password, and signs in. Gives back the same as signIn.
    async confirm(type, email, code, password) {
      code = code.replace(/\s/g, '')
      if (proved?.email !== email || proved.code !== code) proved = { email, code, answer: await call('/auth/v1/verify', { body: { type, email, token: code } }) }
      // Supabase keeps the first password typed for an unconfirmed address, which may be a stranger's. Whoever has the email decides.
      try { await call('/auth/v1/user', { method: 'PUT', token: proved.answer.access_token, body: { password } }) } catch (error) { if (error.code !== 'same_password') throw error }
      const { answer } = proved
      proved = null
      return enter(answer)
    },
    /// Erases the account and its online planner. The planner on this device stays.
    async deleteAccount(password) {
      const { access_token: token } = await passwordSignIn(session.load().email, password)
      await call('/rest/v1/rpc/delete_account', { token, body: {} })
      session.save(null)
    },
    async signOut() {
      const { access, user, email } = session.load()
      session.save({ user, email, refresh: null }) // Remembers who it was, so signing back in carries on from here.
      await call('/auth/v1/logout?scope=local', { token: access }).catch(() => {})
    },
    push: changes => authed('/rest/v1/rpc/push_planner', { body: { changes } }),
    pull: seen => authed(`/rest/v1/planner_records?select=key,value,edited,seq&seq=gt.${seen}&order=seq.asc&limit=500`, { method: 'GET' }),
  }
}

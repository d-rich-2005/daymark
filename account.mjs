// Signing in, making an account, and everything else about syncing that has a screen. The phone app uses it too.
import { time } from './store.mjs'
import { shortestPassword } from './sync.mjs'
import { flag, h, on } from './ui.mjs'

export const syncStatus = (server, sync) => !server.signedIn() ? server.waiting() ? 'Enter the code from your email' : server.account()?.user ? 'Signed out. Sign in to carry on.' : 'Keep your devices the same'
  : sync.state === 'syncing' && !sync.last ? 'Syncing…' : sync.state === 'offline' ? 'Offline. Changes will sync later.' : sync.state === 'failed' ? "Couldn't sync. Open for details." : sync.last ? `Synced at ${time(sync.last)}` : 'On'

/// `here` is what to call this device, such as "this phone". `privacy` opens the privacy page.
export function accountDialog(app, server, sync, { here, privacy }) {
  const waiting = server.waiting(), last = server.account()?.user && server.account().email
  let at = waiting ? 'code' : 'in', kind = waiting?.type ?? 'signup', email = waiting?.email ?? last ?? '', password = '', code = '', busy = false, error = null, note = null, ask = true // for a password along with the code
  const go = to => () => { at = to; error = note = null; password = code = '' }
  const attempt = run => async () => {
    if (busy) return
    busy = true; error = note = null; app.redraw()
    try { await run() } catch (e) {
      // The password was right, so finish confirming the address.
      if (e.code === 'email_not_confirmed') try { await server.sendCode('signup', email); kind = 'signup'; at = 'code'; ask = !strong() } catch (again) { error = again.message }
      else { error = e.message; if (e.code === 'weak_password') ask = true }
    }
    busy = false; app.redraw()
  }
  const enter = async signIn => {
    await sync.rest()
    if (await signIn()) sync.forget()
    password = code = ''; at = 'in'
    await sync.now()
  }
  const address = () => { email = email.trim(); return email }
  const signIn = attempt(() => enter(() => server.signIn(address(), password)))
  const create = attempt(async () => { await server.create(address(), password); kind = 'signup'; at = 'code'; ask = false })
  const forgot = attempt(async () => { await server.sendCode('recovery', address()); kind = 'recovery'; at = 'code'; password = ''; ask = true })
  const resend = attempt(async () => { await server.sendCode(kind, email); note = 'A new code is on its way.' })
  const confirm = attempt(() => enter(() => server.confirm(kind, email, code, password)))
  const erase = attempt(async () => { await sync.rest(); await server.deleteAccount(password); sync.forget(); password = ''; app.close(); app.s.message = `Your account and its online planner are deleted. Your planner is still on ${here}.` })
  const signOut = () => app.confirm(`Stop syncing on ${here}?`, 'Your planner stays here, but changes stop going to and from your other devices.', 'Sign out', async () => { await server.signOut(); app.redraw() })

  const emailField = () => h`<label>Email<input type="email" name="email" autocomplete="username" autocapitalize="none" spellcheck="false" value="${email}" ${on('input', (_, e) => { email = e.value })}></label>`
  const passwordField = (label, fresh) => h`<label>${label}<input type="password" name="password" autocomplete="${fresh ? 'new-password' : 'current-password'}" value="${password}" ${on('input', (_, e) => { password = e.value })}></label>
    ${fresh && h`<p class="small soft">At least ${shortestPassword} characters. Use one you don't use anywhere else.</p>`}`
  const privacyLink = () => h`<button class="pill" ${on('click', privacy)}>Privacy</button>`
  const sheet = (title, body, actions, extra = false) => h`<div class="sheet"><div class="form" data-key="${at}"><b>${title}</b>${body}
      ${note && h`<p role="status">${note}</p>`}${error && h`<p class="danger" role="alert">${error}</p>`}${extra && h`<div class="row wrap">${extra}</div>`}</div>
    <div class="buttons">${actions}</div></div>`
  const main = (label, doing, ready, run) => h`<button class="main" ${flag('disabled', busy || !ready)} ${on('click', run)}>${busy ? doing : label}</button>`
  const cancel = () => h`<span class="grow"></span><button class="pill" ${on('click', app.close)}>Cancel</button>`, back = (to = 'in') => h`<button class="pill" ${on('click', go(to))}>Back</button><span class="grow"></span>`
  const mail = () => email.trim().includes('@'), strong = () => password.length >= shortestPassword

  const views = {
    in: () => sheet('Sign in to sync', h`<p class="small soft">What's on ${here} joins your synced planner, which is also stored online.${last && h` ${here[0].toUpperCase() + here.slice(1)} last synced with ${last}.`}</p>${emailField()}${passwordField('Password')}`,
      h`${cancel()}${main('Sign in', 'Signing in…', mail() && password, signIn)}`,
      h`<button class="pill" ${on('click', go('create'))}>Create account</button><button class="pill" ${on('click', go('forgot'))}>Forgot password?</button>${privacyLink()}`),
    create: () => sheet('Create account', h`<p class="small soft">Your planner will be stored online so your devices can share it. The person who runs this Daymark could technically read it.</p>${emailField()}${passwordField('Password', true)}`,
      h`${back()}${main('Create account', 'Creating…', mail() && strong(), create)}`, privacyLink()),
    forgot: () => sheet('Forgot your password?', h`<p class="small soft">Daymark emails you a code to choose a new one. Your other devices will need to sign in again.</p>${emailField()}`, h`${back()}${main('Email me a code', 'Sending…', mail(), forgot)}`),
    code: () => sheet('Check your email', h`<p class="small soft">${kind === 'signup' ? `If ${email} is new to Daymark, a code is on its way. Nothing there? Look in spam. If you already have an account, go back and sign in.` : `If ${email} has an account, a code is on its way. Look in spam too.`}</p>
        <label>Code<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="12" value="${code}" ${on('input', (_, e) => { code = e.value })}></label>${ask && passwordField(kind === 'recovery' ? 'New password' : 'Password', true)}`,
      h`<button class="pill" ${on('click', () => { server.stopWaiting(); go('in')() })}>Back</button><span class="grow"></span>${main(kind === 'signup' ? 'Confirm' : 'Set password', 'Checking…', code.trim().length >= 6 && strong(), confirm)}`,
      h`<button class="pill" ${flag('disabled', busy)} ${on('click', resend)}>Send a new code</button>`),
    delete: () => sheet('Delete your account?', h`<p>This erases your account and your online planner for good. It can't be undone.</p><p class="small soft">Planners already on your devices stay there, but stop syncing.</p>${passwordField('Password')}`,
      h`${back()}<button class="main danger-fill" ${flag('disabled', busy || !password)} ${on('click', erase)}>${busy ? 'Deleting…' : 'Delete account'}</button>`),
    on: () => sheet('Sync is on', h`<p class="soft">${server.account().email}</p><p>${sync.error ?? syncStatus(server, sync)}</p><p class="small soft">Pictures and the cards you show on Today stay separate on each device.</p>`,
      h`<button class="pill danger" ${on('click', signOut)}>Sign out</button><span class="grow"></span><button class="pill" ${on('click', () => { sync.now() })}>Sync now</button><button class="main" ${on('click', app.close)}>Done</button>`,
      h`${privacyLink()}<button class="pill danger" ${on('click', go('delete'))}>Delete account…</button>`),
  }
  app.dialog(() => views[server.signedIn() && !busy && at !== 'delete' ? 'on' : at]())
}

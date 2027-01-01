// The phone side of saving: the planner lives in this browser's storage and pictures in its cache.
const key = 'daymark-data'
const pictureCache = () => caches.open('daymark-pictures')
const pictureURL = name => new URL(`pictures/${name}`, location.href).pathname
let lastText = null

export const host = {
  reminderNote: 'On a phone, reminders only show while Daymark is open.',
  load() { try { lastText = localStorage.getItem(key); return { text: lastText } } catch (error) { return { error: error.message } } },
  save(text) {
    try { localStorage.setItem(key, text); lastText = text; return null } catch { return "this phone's browser is out of space for Daymark, or private browsing is on." }
  },
  setAside() {
    const name = `daymark-unreadable-${Date.now()}`
    try { localStorage.setItem(name, localStorage.getItem(key)); localStorage.removeItem(key); return { name } } catch (error) { return { error: error.message } }
  },
  async savePicture(name, blob) { await (await pictureCache()).put(pictureURL(name), new Response(blob, { headers: { 'content-type': 'image/jpeg' } })) },
  async deletePicture(name) { try { await (await pictureCache()).delete(pictureURL(name)) } catch { /* nothing to delete */ } },
  async hasPicture(name) { try { return !!await (await pictureCache()).match(pictureURL(name)) } catch { return false } },
  notify: () => {}, // Replaced once the screen is ready.
  /// Runs when another tab has saved a newer planner.
  onOutsideChange(run) { addEventListener('storage', event => { if (event.key === key && event.newValue !== lastText) run() }) },
  remember(name, value) { try { if (value == null) localStorage.removeItem(name); else localStorage.setItem(name, JSON.stringify(value)) } catch { /* only a convenience */ } },
  recall(name) { try { return JSON.parse(localStorage.getItem(name)) } catch { return null } },
}

const stored = name => ({
  load() { try { return JSON.parse(localStorage.getItem(name)) } catch { return null } },
  // If this can't be saved, the next sync works it out again.
  save(value) { try { if (value) localStorage.setItem(name, JSON.stringify(value)); else localStorage.removeItem(name) } catch { /* see above */ } },
})
export const session = stored('daymark-session')
/// One tab syncs at a time.
export const syncMemory = { ...stored('daymark-sync'), alone: run => navigator.locks ? navigator.locks.request('daymark-sync', run) : run() }

/// Hands the planner to the phone's share sheet, or downloads it where that isn't offered.
export async function sendFile(name, text) {
  const file = new File([text], name, { type: 'application/json' })
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true } catch (error) { if (error.name === 'AbortError') return false }
  }
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name })
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
  return true
}

export const chooseFiles = (accept, multiple = false) => new Promise(done => {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept, multiple, hidden: true })
  const finish = files => { input.remove(); done(files) }
  input.onchange = () => finish([...input.files]); input.oncancel = () => finish([])
  document.body.append(input) // Safari ignores the choice if the field isn't on the page.
  input.click()
})

# Daymark

A daily planner for your schedule, goals, habits and notes, made for phones.

**[Open Daymark](https://d-rich-2005.github.io/daymark/)**

- Type plans the way you'd say them, such as `dentist fri 4pm` or `gym every mon wed fri 7am`, and Daymark files them for you.
- Fits steps toward your goals into the free time around your classes.
- Tracks habits, sleep, water, reading and mood, with a view of every past day.
- Works offline and installs to your home screen.
- Your planner stays in your browser. There's no account, and nothing you add is sent anywhere.

## Put it on your phone

- **iPhone:** open the link in Safari, tap Share, then Add to Home Screen.
- **Android:** open the link in Chrome, then choose Install app or Add to Home screen from the menu.

## How it's built

Plain JavaScript modules, HTML and CSS, with no framework or dependencies.

| File | Contents |
|---|---|
| `core.mjs` | Planning rules and typed-plan parsing, separate from the screen and storage |
| `store.mjs` | The planner's data, undo, reminders and the focus timer |
| `screens.mjs`, `ui.mjs`, `phone.mjs` | Screens, page updates and phone layout |
| `host.mjs` | Saving in the browser, pictures, backup files |
| `sw.js` | Offline copy of the app |

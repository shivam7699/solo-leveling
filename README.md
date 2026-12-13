# Solo Leveling - Habit RPG

A browser-based habit and goal tracker with RPG progression (XP, 15 levels, achievements), inspired by *Solo Leveling*.
Everything runs client-side; data lives in your browser's localStorage.

## Run

ES modules need an HTTP server (opening the file directly will not work):

```
npx serve .
```

## Features

- Daily habits with a weekly view, streaks, and optional *progressive* targets (e.g. 1.0 L, 1.5 L, ... up to a max).
- Edit a habit's name and icon from the pencil button on its card.
- Goals with milestones (25/50/75/100%) that pay bonus XP.
- **Habits feed goals.** Link a habit to one or more goals; every check-in adds progress automatically (details below).
- XP, levels 1-15, tier colours, 12 achievements, daily bonus for completing every habit.
- Weekly and monthly charts (Chart.js) and a month calendar heatmap.
- JSON backup: Save Today, Export All, Export Month, and Import (merge).
- Optional profile photo with crop.

## Linking habits to goals

- Link from either side: the goal form or the **Link habits** button on a goal, or **Counts toward goals** in the habit form.
- Each link has an amount per check-in (for example Walk 30 min = +1 walk, or +30 minutes).
- Goal progress is **derived**: manual adjustment + (check-ins since the link was created x amount), capped at the target.
  Unchecking a day lowers the goal again. Check-ins from before the link was created do not count.
- One habit can feed several goals (each gets the full amount; the habit XP is paid once). One goal can have several habits (they add up).
- Milestone XP (25/50/75/100%) is paid once per goal and never taken back.
- The +/- buttons on a goal are a manual adjustment on top of the linked progress.
- Goals with a deadline and linked habits show the last 7 days of progress and an on-track / behind hint.
- Deleting a habit or goal removes its links. Old goals are migrated automatically (their stored value becomes the manual adjustment).

## Rules worth knowing

- Completing a habit: +10 XP (unchecking removes it). All habits done today: +50 bonus, once per day.
- A streak stays alive until the day ends: if today is not done yet, it counts back from yesterday.
- Today's progressive target is based on completions *before* today.
- Weekly completion % only counts days up to today.
- Creating a goal gives +10 XP; deleting an untouched goal refunds it.
- Level is always derived from XP.

## Tests

```
npm test
```

Uses Node's built-in test runner (no dependencies).

## Reminders and install

- **Daily reminder:** click the bell in the top bar, turn it on and pick a time. If habits are still open after that time you get a browser notification and an in-app banner (once per day).
  Reminders only fire while the app is open or installed and running; a browser cannot wake a closed page without a push server.
- **Install and offline:** served over http(s) the app registers a service worker, caches itself (including Tailwind, Chart.js and the font) and can be installed from the browser's address bar. It then starts without a network connection.
- After changing the list of app files, bump `VERSION` in `sw.js` so old caches are dropped.

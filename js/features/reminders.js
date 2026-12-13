import { state } from '../core/state.js';
import { toLocalDateKey } from '../core/dates.js';

const STORAGE_KEY = 'reminder';
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const DEFAULT_REMINDER = Object.freeze({ enabled: false, time: '20:00', lastNotified: null });

function clean(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    return {
        enabled: r.enabled === true,
        time: typeof r.time === 'string' && TIME_RE.test(r.time) ? r.time : DEFAULT_REMINDER.time,
        lastNotified: typeof r.lastNotified === 'string' && DATE_RE.test(r.lastNotified) ? r.lastNotified : null
    };
}

/** Reminder settings. Corrupt or missing storage falls back to the defaults. */
export function getReminder() {
    try {
        return clean(JSON.parse(localStorage.getItem(STORAGE_KEY)));
    } catch {
        return { ...DEFAULT_REMINDER };
    }
}

/** Merge a partial update, validate it and persist it. Returns the saved reminder. */
export function saveReminder(partial) {
    const next = clean({ ...getReminder(), ...partial });
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
        /* storage unavailable: the setting just won't persist */
    }
    return next;
}

export function countIncompleteToday(habits = state.habits, today = toLocalDateKey()) {
    return habits.filter(h => !(h.completedDates || []).includes(today)).length;
}

/**
 * Should a reminder fire right now?
 * Yes when it is enabled, the reminder time has passed, nothing was sent today
 * and at least one habit is still not done.
 */
export function shouldNotify(reminder = getReminder(), habits = state.habits, now = new Date()) {
    const remaining = countIncompleteToday(habits, toLocalDateKey(now));
    if (!reminder.enabled || !TIME_RE.test(reminder.time)) return { notify: false, remaining };

    const [h, m] = reminder.time.split(':').map(Number);
    const reached = now.getHours() * 60 + now.getMinutes() >= h * 60 + m;
    const alreadySent = reminder.lastNotified === toLocalDateKey(now);

    return { notify: reached && !alreadySent && remaining > 0, remaining };
}

export function markNotified(now = new Date()) {
    return saveReminder({ lastNotified: toLocalDateKey(now) });
}

export function reminderMessage(remaining) {
    return remaining === 1
        ? '1 habit left today. You can still keep your streak!'
        : `${remaining} habits left today. You can still keep your streaks!`;
}

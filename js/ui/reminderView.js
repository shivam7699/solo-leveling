import { escapeHtml } from '../core/state.js';
import { getReminder, markNotified, reminderMessage, saveReminder, shouldNotify } from '../features/reminders.js';

const TITLE = 'Solo Leveling';
let onOpenHabits = null;

function notificationsSupported() {
    return typeof Notification !== 'undefined';
}

/** Show a system notification (through the service worker when available). Returns true if shown. */
async function showSystemNotification(body) {
    if (!notificationsSupported() || Notification.permission !== 'granted') return false;
    const options = {
        body,
        icon: './icons/icon-192.png',
        badge: './icons/icon-192.png',
        tag: 'habit-reminder'
    };
    try {
        const registration = await navigator.serviceWorker?.getRegistration();
        if (registration) {
            await registration.showNotification(TITLE, options);
            return true;
        }
    } catch {
        /* fall through to the page-level API */
    }
    try {
        new Notification(TITLE, options);
        return true;
    } catch {
        return false;
    }
}

function showToast(message) {
    document.querySelector('.reminder-toast')?.remove();
    const toast = document.createElement('div');
    toast.className = 'reminder-toast';
    toast.setAttribute('role', 'status');
    toast.innerHTML = `
        <p class="text-sm mb-2"><strong>Reminder</strong><br>${escapeHtml(message)}</p>
        <div class="flex gap-2">
            <button type="button" data-toast-action="open" class="px-3 py-1 rounded-lg text-sm font-semibold" style="background: var(--accent); color: var(--bg);">Open habits</button>
            <button type="button" data-toast-action="dismiss" class="px-3 py-1 rounded-lg text-sm" style="background: var(--border); color: var(--fg);">Dismiss</button>
        </div>
    `;
    toast.addEventListener('click', e => {
        const action = e.target.closest('[data-toast-action]')?.dataset.toastAction;
        if (!action) return;
        if (action === 'open') onOpenHabits?.();
        toast.remove();
    });
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 60000);
}

/** Called on start-up, every 30 seconds and when the tab becomes visible again. */
export async function checkReminder() {
    const { notify, remaining } = shouldNotify();
    if (!notify) return false;
    markNotified(); // mark first so overlapping checks cannot send it twice
    const message = reminderMessage(remaining);
    await showSystemNotification(message);
    showToast(message);
    return true;
}

function statusText(reminder) {
    if (!reminder.enabled) return 'Reminders are off.';
    if (!notificationsSupported()) {
        return 'This browser has no notification support, so you will see an in-app reminder.';
    }
    if (Notification.permission === 'denied') {
        return 'Notifications are blocked in your browser settings, so you will see an in-app reminder instead.';
    }
    if (Notification.permission === 'default') {
        return 'Allow notifications when your browser asks. Until then you will see an in-app reminder.';
    }
    return `You will be reminded at ${reminder.time} if habits are still open. Reminders show while the app is open or installed.`;
}

export function initReminderUI(openHabitsCallback) {
    onOpenHabits = openHabitsCallback;
    const modal = document.getElementById('reminder-modal');
    const enabled = document.getElementById('reminder-enabled');
    const time = document.getElementById('reminder-time');
    const status = document.getElementById('reminder-status');
    if (!modal || !enabled || !time || !status) return;

    const refreshStatus = () => {
        status.textContent = statusText({ enabled: enabled.checked, time: time.value || '20:00' });
    };

    const open = () => {
        const reminder = getReminder();
        enabled.checked = reminder.enabled;
        time.value = reminder.time;
        refreshStatus();
        modal.classList.add('active');
    };

    document.getElementById('btn-reminders')?.addEventListener('click', open);
    document.getElementById('reminder-cancel')?.addEventListener('click', closeReminderModal);
    modal.addEventListener('click', e => {
        if (e.target.id === 'reminder-modal') closeReminderModal();
    });
    enabled.addEventListener('change', refreshStatus);
    time.addEventListener('input', refreshStatus);

    document.getElementById('reminder-save')?.addEventListener('click', async () => {
        if (enabled.checked && notificationsSupported() && Notification.permission === 'default') {
            try {
                await Notification.requestPermission();
            } catch {
                /* the in-app reminder still works */
            }
        }
        // Changing the time or turning reminders on again should allow today's reminder to fire.
        saveReminder({ enabled: enabled.checked, time: time.value, lastNotified: null });
        refreshStatus();
        closeReminderModal();
        checkReminder();
    });

    document.getElementById('reminder-test')?.addEventListener('click', async () => {
        if (notificationsSupported() && Notification.permission === 'default') {
            try {
                await Notification.requestPermission();
            } catch {
                /* ignore */
            }
        }
        const message = 'This is a test reminder. Your daily reminder will look like this.';
        await showSystemNotification(message);
        showToast(message);
        refreshStatus();
    });
}

export function closeReminderModal() {
    document.getElementById('reminder-modal')?.classList.remove('active');
}

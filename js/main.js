import {
    state,
    loadState,
    getLastBackupDate,
    setLastBackupDate,
    getSavedTab,
    saveTab
} from './core/state.js';
import { toLocalDateKey } from './core/dates.js';
import { checkDailyReset } from './features/gamification.js';
import {
    applyImportData,
    buildFullExport,
    buildMonthExport,
    buildTodayBackup,
    clearAllDataStorage,
    downloadJSON,
    validateImportPayload
} from './features/backup.js';
import {
    closeCropModal,
    collapsePlayerCard,
    initPlayerUI,
    renderAchievements,
    renderPlayerCard
} from './ui/playerView.js';
import {
    closeHabitModal,
    initHabitsUI,
    openHabitModal,
    renderHabits,
    renderWeekDays,
    updateStats,
    updateWeekLabel
} from './ui/habitsView.js';
import {
    closeGoalModal,
    closeLinkModal,
    initGoalsUI,
    openGoalModal,
    renderGoals
} from './ui/goalsView.js';
import { checkReminder, closeReminderModal, initReminderUI } from './ui/reminderView.js';
import {
    loadMonthData,
    populateMonthSelector,
    resetMonthlyView,
    updateWeeklyCharts
} from './ui/chartsView.js';

function updateDateTime() {
    const now = new Date();
    const dateEl = document.getElementById('current-date');
    const greetingEl = document.getElementById('greeting');
    if (dateEl) {
        dateEl.textContent = now.toLocaleDateString('en-US', {
            weekday: 'long',
            month: 'long',
            day: 'numeric'
        });
    }
    if (greetingEl) {
        const hour = now.getHours();
        let greeting = 'Good evening Shivam';
        if (hour < 12) greeting = 'Good morning Shivam';
        else if (hour < 16) greeting = 'Good afternoon Shivam';
        greetingEl.textContent = greeting;
    }
}

function switchTab(tab) {
    state.activeTab = tab;
    saveTab(tab);
    const goalsSection = document.getElementById('goals-section');
    const habitsSection = document.getElementById('habits-section');
    const tabGoals = document.getElementById('tab-goals');
    const tabHabits = document.getElementById('tab-habits');

    const isGoals = tab === 'goals';
    if (goalsSection) goalsSection.style.display = isGoals ? 'block' : 'none';
    if (habitsSection) habitsSection.style.display = isGoals ? 'none' : 'block';

    if (tabGoals) {
        tabGoals.style.background = isGoals ? 'var(--accent)' : 'var(--bg-secondary)';
        tabGoals.style.color = isGoals ? 'var(--bg)' : 'var(--fg)';
    }
    if (tabHabits) {
        tabHabits.style.background = isGoals ? 'var(--bg-secondary)' : 'var(--accent)';
        tabHabits.style.color = isGoals ? 'var(--fg)' : 'var(--bg)';
    }
}

function refreshChartsAndMonths() {
    updateWeeklyCharts();
    populateMonthSelector();
    if (document.getElementById('monthSelector')?.value) {
        loadMonthData();
    }
}

function refreshAllViews() {
    updateWeekLabel();
    renderWeekDays();
    renderHabits();
    renderGoals();
    updateStats();
    renderPlayerCard();
    renderAchievements();
    refreshChartsAndMonths();
}

function handleSaveToday() {
    const { filename, payload } = buildTodayBackup({
        bestStreak: document.getElementById('best-streak')?.textContent || '0',
        weekCompletion: document.getElementById('week-completion')?.textContent || '0%'
    });
    downloadJSON(filename, payload);
    setLastBackupDate(toLocalDateKey());
    alert("✅ Today's data saved!");
}

function handleExportAll() {
    const { filename, payload } = buildFullExport();
    downloadJSON(filename, payload);
}

function handleExportMonth() {
    const month = document.getElementById('monthSelector')?.value;
    if (!month) {
        alert('Please select a month first');
        return;
    }
    const { filename, payload } = buildMonthExport(month, {
        daysCompleted: document.getElementById('monthDaysCompleted')?.textContent || '0',
        completionRate: document.getElementById('monthCompletionRate')?.textContent || '0%',
        bestDay: document.getElementById('monthBestDay')?.textContent || '-',
        totalCheckins: document.getElementById('monthTotalCheckins')?.textContent || '0'
    });
    downloadJSON(filename, payload);
}

function handleImportFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = e => {
        try {
            const importedData = validateImportPayload(e.target.result);
            const dateStr = importedData.exportDate
                ? new Date(importedData.exportDate).toLocaleDateString()
                : 'backup file';
            const confirmed = confirm(
                `📥 Import data from ${dateStr}?\n\n${importedData.rawHabits.length} habits will be merged with your existing data.`
            );
            if (!confirmed) {
                event.target.value = '';
                return;
            }

            const summary = applyImportData(importedData);
            refreshAllViews();
            alert(
                `✅ Import successful!\n\n${summary.habitsCount} total habits · ${summary.goalsCount} total goals\nLevel ${summary.level} · ${summary.xp} XP`
            );
        } catch (error) {
            alert(`❌ Error importing file: ${error.message}`);
        } finally {
            event.target.value = '';
        }
    };
    reader.readAsText(file);
}

function handleClearAllData() {
    const confirmClear = confirm(
        '⚠️ WARNING: This will DELETE ALL data:\n- All habits\n- All goals\n- All achievements\n- Player stats\n- Profile photo\n\nThis action cannot be undone. Continue?'
    );
    if (!confirmClear) return;

    const typed = prompt('Type "YES" to permanently delete all data:');
    if (typed !== 'YES') return;

    clearAllDataStorage();
    resetMonthlyView();
    refreshAllViews();
    alert('✅ All data has been cleared!');
}

function checkForAutoBackup() {
    const today = toLocalDateKey();
    if (getLastBackupDate() === today || state.habits.length === 0) return;

    const reminderDiv = document.createElement('div');
    reminderDiv.className = 'backup-toast';
    reminderDiv.innerHTML = `
        <p class="text-sm mb-2">📁 Save today's progress?</p>
        <div class="flex gap-2">
            <button type="button" data-toast-action="save" class="px-3 py-1 rounded-lg text-sm font-semibold" style="background: var(--accent); color: var(--bg);">Save</button>
            <button type="button" data-toast-action="later" class="px-3 py-1 rounded-lg text-sm" style="background: var(--border); color: var(--fg);">Later</button>
        </div>
    `;
    reminderDiv.addEventListener('click', e => {
        const action = e.target.closest('[data-toast-action]')?.dataset.toastAction;
        if (action === 'save') {
            handleSaveToday();
            reminderDiv.remove();
        } else if (action === 'later') {
            setLastBackupDate(today);
            reminderDiv.remove();
        }
    });
    document.body.appendChild(reminderDiv);
    setTimeout(() => reminderDiv.remove(), 30000);
}

function init() {
    loadState();
    checkDailyReset();
    updateDateTime();

    initPlayerUI();
    initHabitsUI(refreshChartsAndMonths);
    initGoalsUI(renderHabits);
    initReminderUI(() => switchTab('habits'));

    document.getElementById('btn-add-habit')?.addEventListener('click', openHabitModal);
    document.getElementById('btn-empty-add-habit')?.addEventListener('click', openHabitModal);
    document.getElementById('btn-add-goal')?.addEventListener('click', openGoalModal);
    document.getElementById('btn-empty-add-goal')?.addEventListener('click', openGoalModal);

    document.getElementById('btn-save-today')?.addEventListener('click', handleSaveToday);
    document.getElementById('btn-export-all')?.addEventListener('click', handleExportAll);
    document.getElementById('btn-import-all')?.addEventListener('click', () => {
        document.getElementById('import-file-input')?.click();
    });
    document.getElementById('import-file-input')?.addEventListener('change', handleImportFile);
    document.getElementById('btn-clear-all')?.addEventListener('click', handleClearAllData);

    document.getElementById('tab-goals')?.addEventListener('click', () => switchTab('goals'));
    document.getElementById('tab-habits')?.addEventListener('click', () => switchTab('habits'));

    document.getElementById('btn-prev-week')?.addEventListener('click', () => {
        state.selectedWeekOffset -= 1;
        updateWeekLabel();
        renderWeekDays();
        renderHabits();
        updateStats();
        updateWeeklyCharts();
    });
    document.getElementById('btn-next-week')?.addEventListener('click', () => {
        state.selectedWeekOffset += 1;
        updateWeekLabel();
        renderWeekDays();
        renderHabits();
        updateStats();
        updateWeeklyCharts();
    });

    document.getElementById('monthSelector')?.addEventListener('change', loadMonthData);
    document.getElementById('btn-export-month')?.addEventListener('click', handleExportMonth);

    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            closeHabitModal();
            closeGoalModal();
            closeLinkModal();
            closeReminderModal();
            closeCropModal();
            collapsePlayerCard();
        }
    });

    refreshAllViews();
    switchTab(getSavedTab()); // reopen on the tab that was open last time
    let lastSeenDay = toLocalDateKey();
    setInterval(() => {
        updateDateTime();
        // The tab may stay open past midnight: reset the daily flag and redraw "today".
        const today = toLocalDateKey();
        if (today !== lastSeenDay) {
            lastSeenDay = today;
            checkDailyReset();
            refreshAllViews();
        }
    }, 60000);
    setTimeout(checkForAutoBackup, 2000);

    // Daily reminder: check on start-up, every 30 s, and whenever the tab becomes visible again.
    setTimeout(checkReminder, 3000);
    setInterval(checkReminder, 30000);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkReminder();
    });

    // Offline support + installable app (needs http(s); skipped on file://).
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
        navigator.serviceWorker.register('./sw.js').catch(() => { /* app still works without it */ });
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}

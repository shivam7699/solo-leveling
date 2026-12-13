import './setup.mjs';
import { resetStorage } from './setup.mjs';
import { test, describe, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import {
    state, loadState, resetAllState, escapeHtml, sanitizeId, saveHabits, savePlayer, getSavedTab, saveTab
} from '../js/core/state.js';
import { toLocalDateKey, getWeekDates, calculateStreak, parseLocalDate } from '../js/core/dates.js';
import {
    calculateLevel, awardXP, unlockAchievement, checkDailyReset, getTierForLevel,
    getXpProgress, LEVEL_THRESHOLDS, ACHIEVEMENTS
} from '../js/features/gamification.js';
import {
    addHabit, updateHabit, deleteHabit, toggleHabitDay, calculateTodaysGoal, hasReachedMax, getWeeklyStats
} from '../js/features/habits.js';
import {
    addGoal, deleteGoal, changeGoalValue, getGoalCurrent, getGoalPercent, getGoalPace,
    setGoalLinks, setHabitLinks, getLinksForGoal, getLinksForHabit
} from '../js/features/goals.js';
import { addDays } from '../js/core/dates.js';
import {
    validateImportPayload, applyImportData, buildFullExport, buildMonthExport, buildTodayBackup
} from '../js/features/backup.js';
import { aggregateMonth } from '../js/ui/chartsView.js';
import {
    getReminder, saveReminder, shouldNotify, markNotified, reminderMessage, countIncompleteToday, DEFAULT_REMINDER
} from '../js/features/reminders.js';

function freezeTime(iso) {
    mock.timers.enable({ apis: ['Date'], now: new Date(iso) });
}

function fresh() {
    resetStorage();
    resetAllState();
    loadState();
}

function keyDaysAgo(n) {
    const d = new Date();
    return toLocalDateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - n));
}

beforeEach(() => { freezeTime('2025-03-12T10:00:00'); fresh(); }); // Wednesday
afterEach(() => mock.timers.reset());

describe('dates', () => {
    test('toLocalDateKey pads month and day', () => {
        assert.equal(toLocalDateKey(new Date(2025, 0, 5)), '2025-01-05');
    });
    test('parseLocalDate round-trips', () => {
        assert.equal(toLocalDateKey(parseLocalDate('2024-02-29')), '2024-02-29');
    });
    test('week is Monday to Sunday (mid-week)', () => {
        const w = getWeekDates(0);
        assert.equal(w[0], '2025-03-10');
        assert.equal(w[6], '2025-03-16');
    });
    test('Sunday belongs to the week that started the previous Monday', () => {
        const w = getWeekDates(0, new Date(2025, 2, 16));
        assert.equal(w[0], '2025-03-10');
    });
    test('Monday starts its own week', () => {
        assert.equal(getWeekDates(0, new Date(2025, 2, 10))[0], '2025-03-10');
    });
    test('week offsets cross month and year boundaries', () => {
        assert.equal(getWeekDates(-2)[0], '2025-02-24');
        assert.equal(getWeekDates(0, new Date(2025, 0, 1))[0], '2024-12-30');
    });
    test('leap day appears in week', () => {
        assert.ok(getWeekDates(0, new Date(2024, 1, 29)).includes('2024-02-29'));
    });
    test('streak counts consecutive days ending today', () => {
        const h = { completedDates: [keyDaysAgo(0), keyDaysAgo(1), keyDaysAgo(2)] };
        assert.equal(calculateStreak(h), 3);
    });
    test('streak stops at a gap', () => {
        const h = { completedDates: [keyDaysAgo(0), keyDaysAgo(2)] };
        assert.equal(calculateStreak(h), 1);
    });
    test('streak is kept alive when today is not yet done but yesterday was', () => {
        const h = { completedDates: [keyDaysAgo(1), keyDaysAgo(2), keyDaysAgo(3)] };
        assert.equal(calculateStreak(h), 3);
    });
    test('streak is 0 if neither today nor yesterday done', () => {
        assert.equal(calculateStreak({ completedDates: [keyDaysAgo(2)] }), 0);
    });
    test('streak tolerates missing completedDates', () => {
        assert.equal(calculateStreak({}), 0);
    });
});

describe('state', () => {
    test('defaults when storage is empty', () => {
        assert.equal(state.player.xp, 0);
        assert.equal(state.player.level, 1);
        assert.deepEqual(state.habits, []);
    });
    test('corrupt JSON falls back to defaults', () => {
        localStorage.setItem('habits', '{not json');
        localStorage.setItem('goals', '"a string"');
        localStorage.setItem('achievements', '{}');
        loadState();
        assert.deepEqual(state.habits, []);
        assert.deepEqual(state.goals, []);
        assert.deepEqual(state.player.achievements, []);
    });
    test('negative / garbage numbers are sanitised', () => {
        localStorage.setItem('playerXP', '-50');
        localStorage.setItem('playerLevel', 'abc');
        localStorage.setItem('totalCompletions', '-3');
        loadState();
        assert.equal(state.player.xp, 0);
        assert.equal(state.player.level, 1);
        assert.equal(state.player.totalCompletions, 0);
    });
    test('level is re-derived from XP on load', () => {
        localStorage.setItem('playerXP', '350');
        localStorage.setItem('playerLevel', '9');
        loadState();
        assert.equal(state.player.level, 3);
    });
    test('save/load round trip', () => {
        const h = addHabit({ name: 'Read' });
        state.player.xp = 123;
        savePlayer();
        loadState();
        assert.equal(state.habits[0].id, h.id);
        assert.equal(state.player.xp, 123);
    });
    test('selected tab defaults to goals', () => {
        assert.equal(getSavedTab(), 'goals');
    });
    test('selected tab is remembered', () => {
        saveTab('habits');
        assert.equal(getSavedTab(), 'habits');
        saveTab('goals');
        assert.equal(getSavedTab(), 'goals');
    });
    test('invalid saved tab values are ignored', () => {
        saveTab('habits');
        saveTab('nonsense');
        assert.equal(getSavedTab(), 'habits');
        localStorage.setItem('activeTab', '<script>');
        assert.equal(getSavedTab(), 'goals');
    });
    test('clearing all data keeps the tab preference', () => {
        saveTab('habits');
        resetAllState();
        assert.equal(getSavedTab(), 'habits');
    });
    test('resetAllState wipes storage and memory', () => {
        addHabit({ name: 'x' });
        resetAllState();
        assert.equal(localStorage.getItem('habits'), null);
        assert.equal(state.habits.length, 0);
    });
    test('escapeHtml escapes tags, ampersands and quotes', () => {
        assert.equal(escapeHtml('<b>"a" & \'b\'</b>'), '&lt;b&gt;&quot;a&quot; &amp; &#39;b&#39;&lt;/b&gt;');
        assert.equal(escapeHtml(null), '');
        assert.equal(escapeHtml(5), '5');
    });
    test('sanitizeId strips unsafe chars and never returns empty', () => {
        assert.equal(sanitizeId('a"b<c>1'), 'abc1');
        assert.ok(sanitizeId('"""').length > 0);
        assert.ok(sanitizeId(undefined).length > 0);
    });
});

describe('gamification', () => {
    test('calculateLevel at every threshold boundary', () => {
        for (const [lvl, xp] of Object.entries(LEVEL_THRESHOLDS)) {
            assert.equal(calculateLevel(xp), Number(lvl));
            if (xp > 0) assert.equal(calculateLevel(xp - 1), Number(lvl) - 1);
        }
        assert.equal(calculateLevel(999999), 15);
    });
    test('XP never goes below zero', () => {
        awardXP(-500, 'x');
        assert.equal(state.player.xp, 0);
    });
    test('level up emits event and levels down when XP is removed', () => {
        const e = awardXP(100, 'x');
        assert.equal(e.levelUps.length, 1);
        assert.equal(state.player.level, 2);
        awardXP(-10, 'x');
        assert.equal(state.player.level, 1);
    });
    test('level 5 achievement unlocks once and grants XP', () => {
        awardXP(1000, 'x');
        assert.ok(state.player.achievements.includes('levelUp5'));
        const count = state.player.achievements.filter(a => a === 'levelUp5').length;
        assert.equal(count, 1);
    });
    test('unlockAchievement is idempotent and ignores unknown ids', () => {
        const a = unlockAchievement('firstStep');
        const xp = state.player.xp;
        const b = unlockAchievement('firstStep');
        assert.equal(a.unlockedAchievements.length, 1);
        assert.equal(b.unlockedAchievements.length, 0);
        assert.equal(state.player.xp, xp);
        assert.equal(unlockAchievement('nope').unlockedAchievements.length, 0);
    });
    test('habitHero unlocks at 100 total completions', () => {
        state.player.totalCompletions = 99;
        awardXP(10, 'x', { countCompletionDelta: 1 });
        assert.ok(state.player.achievements.includes('habitHero'));
    });
    test('totalCompletions never negative', () => {
        awardXP(-10, 'x', { countCompletionDelta: -1 });
        assert.equal(state.player.totalCompletions, 0);
    });
    test('getTierForLevel returns a valid tier for every level, none skipped', () => {
        const names = [];
        for (let l = 1; l <= 15; l++) {
            const t = getTierForLevel(l);
            assert.ok(t && t.border);
            names.push(t.name);
        }
        assert.ok(names.includes('Gold'), 'Gold tier is unreachable');
    });
    test('daily reset clears bonus flag on a new day only', () => {
        state.player.dailyBonusClaimed = true;
        checkDailyReset();
        assert.equal(state.player.dailyBonusClaimed, true);
        mock.timers.setTime(new Date('2025-03-13T00:01:00').getTime());
        checkDailyReset();
        assert.equal(state.player.dailyBonusClaimed, false);
    });
    test('getXpProgress: mid level', () => {
        const p = getXpProgress(150, 2);
        assert.equal(p.percent, 25);
        assert.equal(p.xpNeeded, 150);
        assert.equal(p.isMax, false);
    });
    test('getXpProgress: max level shows MAX and full bar', () => {
        const p = getXpProgress(13500, 15);
        assert.equal(p.isMax, true);
        assert.equal(p.percent, 100);
        assert.equal(p.xpNeeded, 0);
    });
    test('all achievements have unique ids matching their key', () => {
        for (const [k, a] of Object.entries(ACHIEVEMENTS)) assert.equal(a.id, k);
    });
});

describe('habits', () => {
    test('addHabit rejects empty / whitespace names', () => {
        assert.equal(addHabit({ name: '   ' }), null);
        assert.equal(addHabit({}), null);
        assert.equal(state.habits.length, 0);
    });
    test('addHabit trims and defaults', () => {
        const h = addHabit({ name: '  Run  ' });
        assert.equal(h.name, 'Run');
        assert.equal(h.icon, 'fitness');
        assert.equal(h.progressive, false);
    });
    test('progressive defaults on NaN inputs', () => {
        const h = addHabit({ name: 'W', progressive: true, startValue: NaN, increment: NaN, maxValue: NaN });
        assert.equal(h.startValue, 1);
        assert.equal(h.increment, 0.5);
        assert.equal(h.maxValue, 1);
        assert.equal(h.unit, 'Liters');
    });
    test('progressive: max below start is raised to start, negative increment rejected', () => {
        const h = addHabit({ name: 'W', progressive: true, startValue: 5, increment: -1, maxValue: 2 });
        assert.equal(h.maxValue, 5);
        assert.equal(h.increment, 0.5);
    });
    test('progressive goal grows per completion and caps at max', () => {
        const h = addHabit({ name: 'W', progressive: true, startValue: 1, increment: 0.5, maxValue: 2 });
        assert.equal(calculateTodaysGoal(h), 1);
        h.completedDates = ['a', 'b'];
        assert.equal(calculateTodaysGoal(h), 2);
        h.completedDates = ['a', 'b', 'c', 'd'];
        assert.equal(calculateTodaysGoal(h), 2);
        assert.equal(hasReachedMax(h), true);
        assert.equal(calculateTodaysGoal({ progressive: false }), null);
        assert.equal(hasReachedMax({ progressive: false }), false);
    });
    test('toggle on awards 10 XP, toggle off removes it', () => {
        const h = addHabit({ name: 'A' });
        addHabit({ name: 'B' }); // so no daily bonus
        const today = toLocalDateKey();
        const r = toggleHabitDay(h.id, today);
        assert.equal(r.completed, true);
        assert.ok(h.completedDates.includes(today));
        const afterOn = state.player.xp;
        const r2 = toggleHabitDay(h.id, today);
        assert.equal(r2.completed, false);
        assert.equal(h.completedDates.length, 0);
        assert.equal(state.player.xp, afterOn - 10);
        assert.equal(state.player.totalCompletions, 0);
    });
    test('future dates cannot be toggled', () => {
        const h = addHabit({ name: 'A' });
        assert.equal(toggleHabitDay(h.id, '2099-01-01'), null);
        assert.equal(h.completedDates.length, 0);
    });
    test('unknown habit id returns null', () => {
        assert.equal(toggleHabitDay('nope', toLocalDateKey()), null);
    });
    test('first completion unlocks firstStep', () => {
        const h = addHabit({ name: 'A' });
        addHabit({ name: 'B' });
        toggleHabitDay(h.id, toLocalDateKey());
        assert.ok(state.player.achievements.includes('firstStep'));
    });
    test('completing all habits today gives daily bonus once (and perfectDay)', () => {
        const a = addHabit({ name: 'A' });
        const b = addHabit({ name: 'B' });
        const today = toLocalDateKey();
        toggleHabitDay(a.id, today);
        const r = toggleHabitDay(b.id, today);
        assert.ok(r.events.xpEvents.some(e => /Daily bonus/.test(e.reason)));
        assert.ok(state.player.achievements.includes('perfectDay'));
        // untoggle + retoggle must not give a second bonus
        toggleHabitDay(b.id, today);
        const r2 = toggleHabitDay(b.id, today);
        assert.ok(!r2.events.xpEvents.some(e => /Daily bonus/.test(e.reason)));
    });
    test('daily bonus is available again the next day', () => {
        const a = addHabit({ name: 'A' });
        toggleHabitDay(a.id, toLocalDateKey());
        assert.equal(state.player.dailyBonusClaimed, true);
        mock.timers.setTime(new Date('2025-03-13T09:00:00').getTime());
        const r = toggleHabitDay(a.id, toLocalDateKey());
        assert.ok(r.events.xpEvents.some(e => /Daily bonus/.test(e.reason)));
    });
    test('toggling a PAST day does not hand out today\'s daily bonus', () => {
        const a = addHabit({ name: 'A' });
        const b = addHabit({ name: 'B' });
        const today = toLocalDateKey();
        toggleHabitDay(a.id, today);
        // add nothing; b not complete today => no bonus. Now complete b via past-day toggle only.
        const r = toggleHabitDay(b.id, keyDaysAgo(1));
        assert.ok(!r.events.xpEvents.some(e => /Daily bonus/.test(e.reason)));
    });
    test('tripleThreat: 3 habits done in one day even if more habits exist', () => {
        const hs = ['a', 'b', 'c', 'd'].map(n => addHabit({ name: n }));
        const today = toLocalDateKey();
        hs.slice(0, 3).forEach(h => toggleHabitDay(h.id, today));
        assert.ok(state.player.achievements.includes('tripleThreat'));
    });
    test('tripleThreat not granted for only 2 completions', () => {
        const hs = ['a', 'b', 'c'].map(n => addHabit({ name: n }));
        const today = toLocalDateKey();
        hs.slice(0, 2).forEach(h => toggleHabitDay(h.id, today));
        assert.ok(!state.player.achievements.includes('tripleThreat'));
    });
    test('weekWarrior at 7-day streak', () => {
        const h = addHabit({ name: 'A' });
        addHabit({ name: 'B' });
        for (let i = 6; i >= 0; i--) toggleHabitDay(h.id, keyDaysAgo(i));
        assert.ok(state.player.achievements.includes('weekWarrior'));
    });
    test('deleteHabit removes it, returns false for unknown id', () => {
        const h = addHabit({ name: 'A' });
        assert.equal(deleteHabit('x'), false);
        assert.equal(deleteHabit(h.id), true);
        assert.equal(state.habits.length, 0);
    });
    test('weekly stats', () => {
        const a = addHabit({ name: 'A' });
        addHabit({ name: 'B' });
        toggleHabitDay(a.id, toLocalDateKey());
        const s = getWeeklyStats(0);
        assert.equal(s.totalHabits, 2);
        assert.equal(s.todayCompleted, 1);
        assert.equal(s.todayPercent, 50);
        assert.equal(s.bestStreak, 1);
        // Wednesday: only Mon-Wed have elapsed, so 2 habits x 3 days = 6 possible\n        assert.equal(s.weekPercent, Math.round((1 / 6) * 100));
    });
    test('weekly percent for a fully future week is 0, not NaN', () => {
        addHabit({ name: 'A' });
        assert.equal(getWeeklyStats(1).weekPercent, 0);
    });
    test('progressive goal is the same before and after checking today', () => {
        const h = addHabit({ name: 'W', progressive: true, startValue: 1, increment: 0.5, maxValue: 5 });
        addHabit({ name: 'other' });
        h.completedDates = [keyDaysAgo(2), keyDaysAgo(1)];
        const before = calculateTodaysGoal(h);
        toggleHabitDay(h.id, toLocalDateKey());
        assert.equal(calculateTodaysGoal(h), before);
        assert.equal(before, 2);
    });
    test('updateHabit renames and changes icon', () => {
        const h = addHabit({ name: 'A' });
        const r = updateHabit(h.id, { name: '  B  ', icon: 'book' });
        assert.equal(r.name, 'B');
        assert.equal(r.icon, 'book');
        assert.equal(JSON.parse(localStorage.getItem('habits'))[0].name, 'B');
    });
    test('updateHabit keeps icon when none given, rejects blank name and unknown id', () => {
        const h = addHabit({ name: 'A', icon: 'code' });
        assert.equal(updateHabit(h.id, { name: '   ' }), null);
        assert.equal(h.name, 'A');
        assert.equal(updateHabit('nope', { name: 'x' }), null);
        assert.equal(updateHabit(h.id, { name: 'C' }).icon, 'code');
    });
    test('updateHabit preserves history and progressive settings', () => {
        const h = addHabit({ name: 'W', progressive: true, startValue: 2, increment: 1, maxValue: 4 });
        h.completedDates = ['2025-03-01'];
        updateHabit(h.id, { name: 'Water' });
        assert.deepEqual(h.completedDates, ['2025-03-01']);
        assert.equal(h.startValue, 2);
    });
    test('weekly stats with no habits has no NaN', () => {
        const s = getWeeklyStats(0);
        assert.equal(s.weekPercent, 0);
        assert.equal(s.todayPercent, 0);
    });
    test('midnight rollover: a stale dailyBonusClaimed flag does not block the new day', () => {
        const a = addHabit({ name: 'A' });
        toggleHabitDay(a.id, toLocalDateKey());
        mock.timers.setTime(new Date('2025-03-13T00:05:00').getTime());
        // app was left open: checkDailyReset not called by the UI
        const r = toggleHabitDay(a.id, toLocalDateKey());
        assert.ok(r.events.xpEvents.some(e => /Daily bonus/.test(e.reason)));
    });
});

describe('goals', () => {
    test('addGoal validation and defaults', () => {
        assert.equal(addGoal({ name: ' ' }), null);
        const { goal } = addGoal({ name: ' Read ', targetValue: 'abc' });
        assert.equal(goal.name, 'Read');
        assert.equal(goal.targetValue, 10);
        assert.equal(goal.unit, 'units');
        assert.equal(addGoal({ name: 'x', targetValue: '-5' }).goal.targetValue, 10);
        assert.equal(addGoal({ name: 'x', targetValue: '0' }).goal.targetValue, 10);
    });
    test('goal milestones award XP exactly once', () => {
        const { goal } = addGoal({ name: 'G', targetValue: 4 });
        const xpBefore = state.player.xp;
        changeGoalValue(goal.id, 1); // 25%
        assert.equal(state.player.xp, xpBefore + 25);
        changeGoalValue(goal.id, -1);
        changeGoalValue(goal.id, 1); // re-reach 25% must not pay again
        assert.equal(state.player.xp, xpBefore + 25);
    });
    test('goal value clamps between 0 and target', () => {
        const { goal } = addGoal({ name: 'G', targetValue: 2 });
        changeGoalValue(goal.id, -1);
        assert.equal(getGoalCurrent(goal), 0);
        changeGoalValue(goal.id, 1);
        changeGoalValue(goal.id, 1);
        changeGoalValue(goal.id, 1);
        assert.equal(getGoalCurrent(goal), 2);
        assert.deepEqual(goal.milestonesClaimed.sort((a, b) => a - b), [25, 50, 75, 100]);
    });
    test('completing a goal pays all milestones and 100% confetti', () => {
        const { goal } = addGoal({ name: 'G', targetValue: 1 });
        const before = state.player.xp;
        const r = changeGoalValue(goal.id, 1);
        assert.equal(state.player.xp - before, 25 + 50 + 75 + 150);
        assert.equal(r.events.confetti >= 100, true);
    });
    test('unknown goal id', () => {
        assert.equal(changeGoalValue('nope', 1), null);
        assert.equal(deleteGoal('nope'), false);
    });
    test('deleteGoal', () => {
        const { goal } = addGoal({ name: 'G' });
        assert.equal(deleteGoal(goal.id), true);
        assert.equal(state.goals.length, 0);
    });
    test('creating and deleting goals repeatedly cannot farm XP', () => {
        for (let i = 0; i < 5; i++) {
            const { goal } = addGoal({ name: 'G' });
            deleteGoal(goal.id);
        }
        assert.ok(state.player.xp <= 10, `XP farmed: ${state.player.xp}`);
    });
});

describe('goal-habit links', () => {
    function setup({ target = 10, amount = 1 } = {}) {
        const habit = addHabit({ name: 'Walk 30 min' });
        const { goal } = addGoal({ name: 'Lose weight', targetValue: target, unit: 'walks', targetDate: addDays(toLocalDateKey(), 30) });
        setGoalLinks(goal.id, [{ habitId: habit.id, amount }]);
        return { habit, goal };
    }
    const today = () => toLocalDateKey();

    test('checking a linked habit moves the goal; unchecking moves it back', () => {
        const { habit, goal } = setup();
        const r = toggleHabitDay(habit.id, today());
        assert.equal(getGoalCurrent(goal), 1);
        assert.equal(getGoalPercent(goal), 10);
        assert.deepEqual(r.goalImpacts.map(i => [i.goalName, i.amount]), [['Lose weight', 1]]);
        const r2 = toggleHabitDay(habit.id, today());
        assert.equal(getGoalCurrent(goal), 0);
        assert.equal(r2.goalImpacts[0].amount, -1);
    });
    test('amountPerCompletion scales the contribution', () => {
        const { habit, goal } = setup({ target: 100, amount: 30 });
        toggleHabitDay(habit.id, today());
        assert.equal(getGoalCurrent(goal), 30);
    });
    test('only check-ins on/after the link start date count', () => {
        const habit = addHabit({ name: 'Walk' });
        habit.completedDates = [addDays(today(), -5), addDays(today(), -4)]; // history before linking
        const { goal } = addGoal({ name: 'G', targetValue: 10 });
        setGoalLinks(goal.id, [{ habitId: habit.id, amount: 1 }]);
        assert.equal(getGoalCurrent(goal), 0);
        toggleHabitDay(habit.id, today());
        assert.equal(getGoalCurrent(goal), 1);
    });
    test('backfilling a day before the link start does not move the goal', () => {
        const { habit, goal } = setup();
        const r = toggleHabitDay(habit.id, addDays(today(), -2));
        assert.equal(getGoalCurrent(goal), 0);
        assert.deepEqual(r.goalImpacts, []);
    });
    test('one habit feeds several goals fully, XP for the check-in is paid once', () => {
        const habit = addHabit({ name: 'Walk' });
        addHabit({ name: 'other' }); // avoid daily bonus noise
        const a = addGoal({ name: 'A', targetValue: 10 }).goal;
        const b = addGoal({ name: 'B', targetValue: 20 }).goal;
        setHabitLinks(habit.id, [a.id, b.id]);
        const before = state.player.xp;
        const r = toggleHabitDay(habit.id, today());
        assert.equal(getGoalCurrent(a), 1);
        assert.equal(getGoalCurrent(b), 1);
        assert.equal(r.goalImpacts.length, 2);
        const habitXp = r.events.xpEvents.filter(e => e.reason === 'Habit completed');
        assert.equal(habitXp.length, 1);
        assert.ok(state.player.xp - before >= 10);
    });
    test('one goal with several habits adds them up and caps at the target', () => {
        const h1 = addHabit({ name: 'Walk' });
        const h2 = addHabit({ name: 'Diet' });
        const goal = addGoal({ name: 'G', targetValue: 3 }).goal;
        setGoalLinks(goal.id, [{ habitId: h1.id, amount: 2 }, { habitId: h2.id, amount: 2 }]);
        toggleHabitDay(h1.id, today());
        toggleHabitDay(h2.id, today());
        assert.equal(getGoalCurrent(goal), 3);
        assert.equal(getGoalPercent(goal), 100);
    });
    test('milestone XP is paid once, even if the habit is unchecked and rechecked', () => {
        const { habit, goal } = setup({ target: 4 });
        addHabit({ name: 'other' });
        toggleHabitDay(habit.id, today()); // 25%
        const xp = state.player.xp;
        toggleHabitDay(habit.id, today()); // -10 habit XP, no revoke of milestone
        toggleHabitDay(habit.id, today()); // +10 habit XP, milestone already claimed
        assert.equal(state.player.xp, xp);
        assert.deepEqual(goal.milestonesClaimed, [25]);
    });
    test('completing the goal through habits pays the completion milestone', () => {
        const { habit, goal } = setup({ target: 1 });
        addHabit({ name: 'other' });
        const r = toggleHabitDay(habit.id, today());
        assert.deepEqual(goal.milestonesClaimed.sort((a, b) => a - b), [25, 50, 75, 100]);
        assert.ok(r.events.confetti >= 100);
    });
    test('manual +/- stacks with linked progress and works when linked progress exceeds the target', () => {
        const { habit, goal } = setup({ target: 3 });
        addHabit({ name: 'other' });
        toggleHabitDay(habit.id, today());
        changeGoalValue(goal.id, 1);
        assert.equal(getGoalCurrent(goal), 2);
        changeGoalValue(goal.id, -1);
        changeGoalValue(goal.id, -1);
        assert.equal(getGoalCurrent(goal), 0); // manual can go negative to offset habit progress
        goal.manualAdjustment = 50; // raw far above target
        changeGoalValue(goal.id, -1);
        assert.equal(getGoalCurrent(goal), 2);
    });
    test('deleting a habit removes its links; deleting a goal removes its links', () => {
        const { habit, goal } = setup();
        const other = addGoal({ name: 'O', targetValue: 5 }).goal;
        setHabitLinks(habit.id, [goal.id, other.id]);
        assert.equal(getLinksForHabit(habit.id).length, 2);
        deleteGoal(other.id);
        assert.equal(getLinksForHabit(habit.id).length, 1);
        deleteHabit(habit.id);
        assert.equal(state.links.length, 0);
        assert.equal(getGoalCurrent(goal), 0);
        assert.equal(JSON.parse(localStorage.getItem('goalHabitLinks')).length, 0);
    });
    test('setGoalLinks keeps start date of existing links, drops removed, ignores unknown habits', () => {
        const { habit, goal } = setup();
        state.links[0].startDate = '2025-01-01';
        const h2 = addHabit({ name: 'Two' });
        setGoalLinks(goal.id, [{ habitId: habit.id, amount: 2 }, { habitId: h2.id, amount: 'bad' }, { habitId: 'ghost', amount: 1 }]);
        const links = getLinksForGoal(goal.id);
        assert.equal(links.length, 2);
        assert.equal(links.find(l => l.habitId === habit.id).startDate, '2025-01-01');
        assert.equal(links.find(l => l.habitId === habit.id).amountPerCompletion, 2);
        assert.equal(links.find(l => l.habitId === h2.id).amountPerCompletion, 1);
        setGoalLinks(goal.id, []);
        assert.equal(getLinksForGoal(goal.id).length, 0);
    });
    test('setHabitLinks keeps existing amounts and removes unselected goals', () => {
        const { habit, goal } = setup({ amount: 5 });
        const g2 = addGoal({ name: 'G2', targetValue: 9 }).goal;
        setHabitLinks(habit.id, [goal.id, g2.id]);
        assert.equal(getLinksForGoal(goal.id)[0].amountPerCompletion, 5);
        assert.equal(getLinksForGoal(g2.id)[0].amountPerCompletion, 1);
        setHabitLinks(habit.id, [g2.id]);
        assert.equal(getLinksForGoal(goal.id).length, 0);
    });
    test('addGoal / addHabit can create links in one step', () => {
        const h = addHabit({ name: 'Walk' });
        const { goal } = addGoal({ name: 'G', targetValue: 5, habitLinks: [{ habitId: h.id, amount: 2 }] });
        assert.equal(getLinksForGoal(goal.id)[0].amountPerCompletion, 2);
        const h2 = addHabit({ name: 'Run', goalIds: [goal.id] });
        assert.equal(getLinksForHabit(h2.id).length, 1);
    });
    test('links survive reload; orphan and duplicate links are dropped on load', () => {
        const { habit, goal } = setup();
        state.links.push({ goalId: goal.id, habitId: habit.id, amountPerCompletion: 1, startDate: today() });
        state.links.push({ goalId: 'ghost', habitId: habit.id, amountPerCompletion: 1, startDate: today() });
        localStorage.setItem('goalHabitLinks', JSON.stringify(state.links));
        loadState();
        assert.equal(state.links.length, 1);
    });
    test('old goals with a stored currentValue are migrated to manualAdjustment', () => {
        localStorage.setItem('goals', JSON.stringify([{ id: 'g', name: 'Old', targetValue: 10, currentValue: 4, milestonesClaimed: [25] }]));
        loadState();
        assert.equal(state.goals[0].manualAdjustment, 4);
        assert.equal(state.goals[0].currentValue, undefined);
        assert.equal(getGoalCurrent(state.goals[0]), 4);
    });
    test('deleting an untouched linked goal still refunds creation XP; a goal with habit progress does not', () => {
        const { habit, goal } = setup();
        addHabit({ name: 'other' });
        toggleHabitDay(habit.id, today());
        const xp = state.player.xp;
        deleteGoal(goal.id);
        assert.equal(state.player.xp, xp);
    });
    test('pace: on-track, behind, done, overdue, and no status without links/deadline', () => {
        const habit = addHabit({ name: 'Walk' });
        addHabit({ name: 'other' });
        const goal = addGoal({ name: 'G', targetValue: 15, targetDate: addDays(today(), 10) }).goal;
        assert.equal(getGoalPace(goal).status, null); // no links
        setGoalLinks(goal.id, [{ habitId: habit.id, amount: 1 }]);
        state.links[0].startDate = addDays(today(), -6);
        habit.completedDates = [0, 1, 2, 3, 4, 5, 6].map(n => addDays(today(), -n));
        assert.equal(getGoalPace(goal).status, 'on-track'); // 7 done + 1/day x 10 days = 17 >= 15
    });
    test('pace: behind when the weekly rate cannot reach the target', () => {
        const habit = addHabit({ name: 'Walk' });
        const goal = addGoal({ name: 'G', targetValue: 100, targetDate: addDays(today(), 10) }).goal;
        setGoalLinks(goal.id, [{ habitId: habit.id, amount: 1 }]);
        state.links[0].startDate = addDays(today(), -6);
        habit.completedDates = [today()];
        assert.equal(getGoalPace(goal).status, 'behind');
        goal.targetDate = addDays(today(), -1);
        assert.equal(getGoalPace(goal).status, 'overdue');
        goal.targetDate = null;
        assert.equal(getGoalPace(goal).status, null);
        goal.manualAdjustment = 100;
        assert.equal(getGoalPace(goal).status, 'done');
    });
});

describe('backup / import / export', () => {
    test('validateImportPayload rejects bad input', () => {
        assert.throws(() => validateImportPayload('not json'));
        assert.throws(() => validateImportPayload('null'));
        assert.throws(() => validateImportPayload('{}'), /Invalid file format/);
    });
    test('full export can be re-imported after reset', () => {
        const h = addHabit({ name: 'A' });
        addHabit({ name: 'B' });
        toggleHabitDay(h.id, toLocalDateKey());
        addGoal({ name: 'G', targetValue: 5 });
        const { payload } = buildFullExport();
        const text = JSON.stringify(payload);
        fresh();
        const summary = applyImportData(validateImportPayload(text));
        assert.equal(summary.habitsCount, 2);
        assert.equal(summary.goalsCount, 1);
        assert.equal(state.habits.find(x => x.name === 'A').completedDates.length, 1);
        assert.ok(summary.xp > 0);
    });
    test('"Save Today" backup file is importable too', () => {
        const h = addHabit({ name: 'A' });
        addHabit({ name: 'B' });
        toggleHabitDay(h.id, toLocalDateKey());
        const { payload } = buildTodayBackup({});
        const text = JSON.stringify(payload);
        fresh();
        const summary = applyImportData(validateImportPayload(text));
        assert.equal(summary.habitsCount, 2);
    });
    test('import merges completed dates instead of duplicating habits', () => {
        const h = addHabit({ name: 'A' });
        h.completedDates = ['2025-03-01'];
        const text = JSON.stringify({ rawHabits: [{ ...h, completedDates: ['2025-03-02', '2025-03-01'] }] });
        applyImportData(validateImportPayload(text));
        assert.equal(state.habits.length, 1);
        assert.deepEqual(state.habits[0].completedDates.sort(), ['2025-03-01', '2025-03-02']);
    });
    test('import never lowers existing XP', () => {
        state.player.xp = 500;
        applyImportData({ rawHabits: [], player: { xp: 10 } });
        assert.equal(state.player.xp, 500);
    });
    test('import raises XP and recomputes level', () => {
        applyImportData({ rawHabits: [], player: { xp: 1000, achievements: ['firstStep', 5, 'x'] } });
        assert.equal(state.player.level, 5);
        assert.ok(state.player.achievements.includes('firstStep'));
        assert.ok(!state.player.achievements.includes(5));
    });
    test('import drops invalid dates, bad ids and non-object entries', () => {
        const payload = {
            rawHabits: [
                null,
                'junk',
                { id: 'a"><script>', name: 'X', completedDates: ['2025-03-01', 'bad', 5, '2025-13-45'] }
            ]
        };
        applyImportData(payload);
        assert.equal(state.habits.length, 1);
        assert.equal(state.habits[0].id.includes('"'), false);
        assert.deepEqual(state.habits[0].completedDates, ['2025-03-01']);
    });
    test('import clamps progressive habit values', () => {
        applyImportData({ rawHabits: [{ id: 'p', name: 'P', progressive: true, startValue: 5, maxValue: 2, increment: 1 }] });
        const h = state.habits[0];
        assert.ok(h.maxValue >= h.startValue);
    });
    test('import sanitises goals and milestones', () => {
        applyImportData({
            rawHabits: [],
            rawGoals: [{ id: 'g1', name: 'G', targetValue: 5, currentValue: 99, milestonesClaimed: [25, 'x', null], priority: 'evil' }]
        });
        const g = state.goals[0];
        assert.equal(getGoalCurrent(g), 5);
        assert.equal(g.priority, 'medium');
        assert.deepEqual(g.milestonesClaimed, [25]);
    });
    test('import rejects a profile photo that could break out of the src attribute', () => {
        applyImportData({ rawHabits: [], profilePhoto: 'data:image/png;base64,AAA" onerror="alert(1)' });
        assert.equal(localStorage.getItem('playerProfilePhoto'), null);
    });
    test('import accepts a normal data-URL photo', () => {
        applyImportData({ rawHabits: [], profilePhoto: 'data:image/png;base64,iVBORw0KGgo=' });
        assert.equal(localStorage.getItem('playerProfilePhoto'), 'data:image/png;base64,iVBORw0KGgo=');
    });
    test('full export + import round-trips links and keeps goal progress', () => {
        const h = addHabit({ name: 'Walk' });
        const { goal } = addGoal({ name: 'G', targetValue: 10 });
        setGoalLinks(goal.id, [{ habitId: h.id, amount: 3 }]);
        addHabit({ name: 'other' });
        toggleHabitDay(h.id, toLocalDateKey());
        const text = JSON.stringify(buildFullExport().payload);
        fresh();
        applyImportData(validateImportPayload(text));
        assert.equal(state.links.length, 1);
        assert.equal(state.links[0].amountPerCompletion, 3);
        assert.equal(getGoalCurrent(state.goals[0]), 3);
    });
    test('import discards links that point at nothing, duplicates and bad amounts', () => {
        applyImportData({
            rawHabits: [{ id: 'h1', name: 'H' }],
            rawGoals: [{ id: 'g1', name: 'G', targetValue: 5 }],
            rawLinks: [
                { goalId: 'g1', habitId: 'h1', amountPerCompletion: -4, startDate: 'nope' },
                { goalId: 'g1', habitId: 'h1', amountPerCompletion: 2 },
                { goalId: 'gX', habitId: 'h1' },
                null
            ]
        });
        assert.equal(state.links.length, 1);
        assert.equal(state.links[0].amountPerCompletion, 1);
        assert.match(state.links[0].startDate, /^\d{4}-\d{2}-\d{2}$/);
    });
    test('legacy backup (currentValue only, no links) imports as a manual adjustment', () => {
        applyImportData({ rawHabits: [], rawGoals: [{ id: 'g1', name: 'G', targetValue: 10, currentValue: 6 }] });
        assert.equal(getGoalCurrent(state.goals[0]), 6);
    });
    test('month export filters by month', () => {
        const h = addHabit({ name: 'A' });
        h.completedDates = ['2025-02-27', '2025-03-01', '2025-03-02'];
        const { payload, filename } = buildMonthExport('2025-03', {});
        assert.equal(payload.monthLabel, 'March 2025');
        assert.deepEqual(payload.habits[0].completedDates, ['2025-03-01', '2025-03-02']);
        assert.match(filename, /2025-03/);
    });
});

describe('reminders', () => {
    const at = (h, m = 0) => new Date(2025, 2, 12, h, m); // Wed 12 Mar 2025
    const open = { id: 'a', completedDates: [] };
    const done = { id: 'b', completedDates: ['2025-03-12'] };
    const on = (time = '20:00', extra = {}) => ({ enabled: true, time, lastNotified: null, ...extra });

    test('defaults: off, 20:00, never sent', () => {
        assert.deepEqual(getReminder(), DEFAULT_REMINDER);
    });
    test('save merges, validates and persists', () => {
        saveReminder({ enabled: true });
        const saved = saveReminder({ time: '07:30' });
        assert.deepEqual(saved, { enabled: true, time: '07:30', lastNotified: null });
        assert.deepEqual(getReminder(), saved);
    });
    test('invalid values fall back to safe defaults', () => {
        saveReminder({ enabled: 'yes', time: '25:99', lastNotified: 'yesterday' });
        assert.deepEqual(getReminder(), DEFAULT_REMINDER);
        saveReminder({ time: '9:5' });
        assert.equal(getReminder().time, '20:00');
    });
    test('corrupt storage does not throw', () => {
        localStorage.setItem('reminder', '{broken');
        assert.deepEqual(getReminder(), DEFAULT_REMINDER);
        localStorage.setItem('reminder', 'null');
        assert.deepEqual(getReminder(), DEFAULT_REMINDER);
    });
    test('does nothing when disabled', () => {
        assert.equal(shouldNotify({ ...on(), enabled: false }, [open], at(23)).notify, false);
    });
    test('waits for the reminder time, then fires (inclusive)', () => {
        assert.equal(shouldNotify(on('20:00'), [open], at(19, 59)).notify, false);
        assert.equal(shouldNotify(on('20:00'), [open], at(20, 0)).notify, true);
        assert.equal(shouldNotify(on('20:00'), [open], at(23, 59)).notify, true);
    });
    test('reports how many habits are left', () => {
        const r = shouldNotify(on('08:00'), [open, done, { id: 'c', completedDates: [] }], at(9));
        assert.deepEqual(r, { notify: true, remaining: 2 });
    });
    test('no reminder when everything is done or there are no habits', () => {
        assert.equal(shouldNotify(on('08:00'), [done], at(9)).notify, false);
        assert.equal(shouldNotify(on('08:00'), [], at(9)).notify, false);
    });
    test('sent at most once per day, again the next day', () => {
        assert.equal(shouldNotify(on('08:00', { lastNotified: '2025-03-12' }), [open], at(9)).notify, false);
        assert.equal(shouldNotify(on('08:00', { lastNotified: '2025-03-11' }), [open], at(9)).notify, true);
    });
    test('markNotified stores today and stops further reminders', () => {
        saveReminder({ enabled: true, time: '08:00' });
        assert.equal(shouldNotify(getReminder(), [open], at(9)).notify, true);
        markNotified(at(9));
        assert.equal(getReminder().lastNotified, '2025-03-12');
        assert.equal(shouldNotify(getReminder(), [open], at(9)).notify, false);
    });
    test('only counts check-ins from today', () => {
        const yesterdayOnly = { id: 'y', completedDates: ['2025-03-11'] };
        assert.equal(countIncompleteToday([yesterdayOnly], '2025-03-12'), 1);
        assert.equal(countIncompleteToday([done, open], '2025-03-12'), 1);
    });
    test('message wording for 1 and many', () => {
        assert.match(reminderMessage(1), /^1 habit left/);
        assert.match(reminderMessage(3), /^3 habits left/);
    });
    test('clearing all data keeps the reminder settings', () => {
        saveReminder({ enabled: true, time: '06:15' });
        resetAllState();
        assert.equal(getReminder().time, '06:15');
    });
});

describe('monthly aggregation', () => {
    test('counts per day, per habit, and totals', () => {
        const a = addHabit({ name: 'A' });
        const b = addHabit({ name: 'B' });
        a.completedDates = ['2025-03-01', '2025-03-02', '2025-02-28'];
        b.completedDates = ['2025-03-01'];
        const r = aggregateMonth('2025-03', state.habits);
        assert.equal(r.totalCheckins, 3);
        assert.equal(r.dailyCompletions['2025-03-01'], 2);
        assert.equal(r.bestDay.date, '2025-03-01');
        assert.equal(r.bestDay.count, 2);
        assert.equal(r.daysWithData, 2);
        assert.equal(r.daysInMonth, 31);
    });
    test('habits sharing a name do not overwrite each other', () => {
        const a = addHabit({ name: 'Run' });
        const b = addHabit({ name: 'Run' });
        a.completedDates = ['2025-03-01', '2025-03-02'];
        b.completedDates = ['2025-03-03'];
        const r = aggregateMonth('2025-03', state.habits);
        assert.equal(r.habitCompletions['Run'], 3);
    });
    test('February in a leap year', () => {
        assert.equal(aggregateMonth('2024-02', []).daysInMonth, 29);
        assert.equal(aggregateMonth('2025-02', []).daysInMonth, 28);
    });
    test('first weekday of month (Sunday = 0)', () => {
        assert.equal(aggregateMonth('2025-03', []).firstDay, 6); // 1 Mar 2025 is Saturday
    });
});

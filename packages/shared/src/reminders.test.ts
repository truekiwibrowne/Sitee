import { describe, expect, it } from 'vitest';
import { handedOut, reminderWindowOpen, remindersOf, stillToDo, streakAtRisk } from './reminders.js';
import type { Task } from './work.js';

const nz = { timezone: 'Pacific/Auckland' };
/** An instant at a given Auckland wall-clock time in December (NZDT, UTC+13). */
const at = (hhmm: string) => {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(2026, 11, 17, h - 13, m));
};
type T = Pick<Task, 'date' | 'status' | 'assigneeId' | 'assignedById' | 'kind'>;
const task = (over: Partial<T> = {}): T => ({ date: '2026-12-18', status: 'open', assigneeId: 'u1', assignedById: null, kind: 'recurring', ...over });

describe('reminder windows', () => {
  it('sends the morning list from 6 am until 11 am, project time', () => {
    expect(reminderWindowOpen('morning', nz, at('05:59'))).toBe(false);
    expect(reminderWindowOpen('morning', nz, at('06:00'))).toBe(true);
    expect(reminderWindowOpen('morning', nz, at('10:59'))).toBe(true);
    expect(reminderWindowOpen('morning', nz, at('11:00'))).toBe(false);
  });
  it('warns about the streak in the two hours before knock-off', () => {
    expect(reminderWindowOpen('streak', nz, at('14:59'))).toBe(false);
    expect(reminderWindowOpen('streak', nz, at('15:00'))).toBe(true);
    expect(reminderWindowOpen('streak', nz, at('16:59'))).toBe(true);
    expect(reminderWindowOpen('streak', nz, at('17:00'))).toBe(false);
    expect(reminderWindowOpen('streak', { ...nz, knockOffTime: '16:00' }, at('14:30'))).toBe(true);
  });
  it('tells about new tasks for today between 6 am and knock-off', () => {
    expect(reminderWindowOpen('newToday', nz, at('05:30'))).toBe(false);
    expect(reminderWindowOpen('newToday', nz, at('13:00'))).toBe(true);
    expect(reminderWindowOpen('newToday', nz, at('17:30'))).toBe(false);
  });
});

describe('reminder rules', () => {
  it('has every reminder on unless the person turned it off', () => {
    expect(remindersOf({})).toEqual({ morning: true, streak: true, newToday: true });
    expect(remindersOf({ emailReminders: { morning: false, streak: true, newToday: true } }).morning).toBe(false);
  });
  it('counts only today’s tasks not yet done', () => {
    const tasks = [task(), task({ status: 'submitted' }), task({ status: 'excused' }), task({ date: '2026-12-19' })];
    expect(stillToDo(tasks, '2026-12-18')).toHaveLength(1);
  });
  it('warns only with a streak to lose and something left', () => {
    expect(streakAtRisk(5, [task()], '2026-12-18')).toBe(true);
    expect(streakAtRisk(0, [task()], '2026-12-18')).toBe(false);
    expect(streakAtRisk(5, [task({ status: 'reviewed' })], '2026-12-18')).toBe(false);
  });
  it('treats only tasks a person handed out as new work', () => {
    expect(handedOut(task({ assignedById: 'boss', kind: 'assigned' }))).toBe(true);
    expect(handedOut(task())).toBe(false);
    expect(handedOut(task({ assignedById: 'u1' }))).toBe(false);
    expect(handedOut(task({ assignedById: 'boss', kind: 'review' }))).toBe(false);
  });
});

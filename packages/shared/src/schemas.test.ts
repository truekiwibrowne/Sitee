import { describe, expect, it } from 'vitest';
import { timestamp } from './common.js';
import { weekId } from './game.js';
import { STARTER_FORMS } from './formLibrary.js';
import { answersSchemaFor, formRunsOn, lessonRetryDate, lessonSchema, lessonXp, markQuiz, taskTemplateSchema, templateBodySchema, videoEmbedUrl, type TemplateField } from './templates.js';
import { starsSchema } from './work.js';

const ts = { seconds: 1, nanoseconds: 0, toMillis: () => 1000 };

const dailyReportFields: TemplateField[] = [
  { id: 'weather', label: 'Weather', type: 'pickList', required: true, options: ['Sunny', 'Rain'] },
  { id: 'labour', label: 'Labour', type: 'number', required: true, min: 0 },
  { id: 'photos', label: 'Photos', type: 'photo', required: true, minPhotos: 3 },
  { id: 'delays', label: 'Delays', type: 'text', required: false },
  { id: 'tomorrow', label: 'Tomorrow', type: 'text', required: true },
];

const goodAnswers = {
  weather: 'Sunny',
  labour: 14,
  photos: ['p1', 'p2', 'p3'],
  delays: null,
  tomorrow: 'Pour slab B',
};

describe('answersSchemaFor', () => {
  const schema = answersSchemaFor(dailyReportFields);

  it('accepts a complete report', () => {
    expect(schema.safeParse(goodAnswers).success).toBe(true);
  });

  it('rejects an option that is not on the pick list', () => {
    expect(schema.safeParse({ ...goodAnswers, weather: 'Snow' }).success).toBe(false);
  });

  it('rejects a number below the minimum', () => {
    expect(schema.safeParse({ ...goodAnswers, labour: -1 }).success).toBe(false);
  });

  it('enforces the minimum photo count', () => {
    expect(schema.safeParse({ ...goodAnswers, photos: ['p1', 'p2'] }).success).toBe(false);
  });

  it('rejects a blank required text answer', () => {
    expect(schema.safeParse({ ...goodAnswers, tomorrow: '   ' }).success).toBe(false);
  });

  it('rejects answers for fields the template does not have', () => {
    expect(schema.safeParse({ ...goodAnswers, sneaky: 'x' }).success).toBe(false);
  });
});

describe('taskTemplateSchema', () => {
  const template = {
    name: 'Daily site report',
    role: 'foreman',
    frequency: 'workday',
    dueTime: '18:00',
    xp: 50,
    reviewRule: 'siteManager',
    unlockRules: [],
    fields: dailyReportFields,
    active: true,
    createdAt: ts,
  };

  it('accepts a valid template', () => {
    expect(taskTemplateSchema.safeParse(template).success).toBe(true);
  });

  it('rejects duplicate field ids', () => {
    const fields = [...dailyReportFields, { ...dailyReportFields[0]! }];
    expect(taskTemplateSchema.safeParse({ ...template, fields }).success).toBe(false);
  });

  it('rejects a malformed due time', () => {
    expect(taskTemplateSchema.safeParse({ ...template, dueTime: '6pm' }).success).toBe(false);
  });
});

describe('small schemas', () => {
  it('timestamp accepts SDK-style Timestamps but not Dates', () => {
    expect(timestamp.safeParse(ts).success).toBe(true);
    expect(timestamp.safeParse(new Date()).success).toBe(false);
  });

  it('stars are 1 to 3', () => {
    expect(starsSchema.safeParse(3).success).toBe(true);
    expect(starsSchema.safeParse(4).success).toBe(false);
  });

  it('weekId is an ISO week', () => {
    expect(weekId.safeParse('2026-W44').success).toBe(true);
    expect(weekId.safeParse('2026-44').success).toBe(false);
  });
});

describe('forms: schedules and the starter library', () => {
  const schedule = { weekdays: [], monthDays: [], yearDates: [], onceDate: null };

  it('runs on the right days', () => {
    // 2 Nov 2026 is a Monday; 1 Nov a Sunday; Feb 2027 has 28 days.
    expect(formRunsOn({ ...schedule, frequency: 'workday' }, '2026-11-01')).toBe(false);
    expect(formRunsOn({ ...schedule, frequency: 'weekly', weekdays: [1, 3] }, '2026-11-02')).toBe(true);
    expect(formRunsOn({ ...schedule, frequency: 'monthly', monthDays: [31] }, '2027-02-28')).toBe(true);
    expect(formRunsOn({ ...schedule, frequency: 'yearly', yearDates: ['11-02'] }, '2026-11-02')).toBe(true);
    expect(formRunsOn({ ...schedule, frequency: 'once', onceDate: '2026-11-03' }, '2026-11-02')).toBe(false);
    expect(formRunsOn({ ...schedule, frequency: 'onDemand' }, '2026-11-02')).toBe(false);
  });

  it('reads forms saved in the old format', () => {
    const old = taskTemplateSchema.parse({
      name: 'Daily site report',
      role: 'foreman',
      frequency: 'workday',
      dueTime: '18:00',
      xp: 50,
      reviewRule: 'siteManagerPlusCrossSite',
      unlockRules: [],
      fields: dailyReportFields,
      active: true,
      createdAt: ts,
    });
    expect(old).toMatchObject({ category: 'dailyReport', dueTimes: ['18:00'], reviewRule: 'levelAbove', countsForStreak: true, projectIds: [] });
  });

  it('every starter form is valid', () => {
    for (const form of Object.values(STARTER_FORMS)) expect(templateBodySchema.safeParse(form).success).toBe(true);
  });
});

describe('lessons', () => {
  it('takes YouTube and Vimeo links and plays them in their own player', () => {
    expect(videoEmbedUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(videoEmbedUrl('https://youtu.be/dQw4w9WgXcQ')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(videoEmbedUrl('https://m.youtube.com/shorts/dQw4w9WgXcQ')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(videoEmbedUrl(' https://vimeo.com/76979871 ')).toBe('https://player.vimeo.com/video/76979871');
    expect(['https://example.com/video.mp4', 'youtube.com/watch?v=abc', 'not a link', 'https://vimeo.com/channels/staff'].map(videoEmbedUrl)).toEqual([null, null, null, null]);
  });

  it('a lesson is worth XP for every question, and old forms read as not lessons', () => {
    const lesson = lessonSchema.parse({
      videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
      questions: [
        { id: 'q1', question: 'When do you clip on?', options: ['Always above 2 m', 'Only in wind'] },
        { id: 'q2', question: 'Who signs the permit?', options: ['Anyone', 'The site manager'] },
      ],
      passMark: 0.8,
      xpPerCorrect: 10,
      failMovesTo: 'nextDay',
    });
    expect(lessonXp(lesson)).toBe(20);
    // Marking: 80% to pass, so both right. Unanswered counts as wrong.
    expect(markQuiz(lesson, { q1: 0, q2: 1 }, { q1: 0, q2: 1 })).toEqual({ correct: 2, total: 2, wrong: [], passed: true });
    expect(markQuiz(lesson, { q1: 0, q2: 1 }, { q1: 0 })).toEqual({ correct: 1, total: 2, wrong: ['q2'], passed: false });
    expect(markQuiz({ ...lesson, passMark: 0.5 }, { q1: 0, q2: 1 }, { q1: 0, q2: 0 }).passed).toBe(true);
    expect([lessonRetryDate('2026-11-30', 'nextDay'), lessonRetryDate('2026-11-30', 'nextWeek')]).toEqual(['2026-12-01', '2026-12-07']);
    expect(lessonSchema.safeParse({ ...lesson, videoUrl: 'https://example.com/a.mp4' }).success).toBe(false);
    expect(taskTemplateSchema.parse({ ...STARTER_FORMS['daily-site-report'], lesson: undefined, createdAt: ts }).lesson).toBeNull();
  });
});

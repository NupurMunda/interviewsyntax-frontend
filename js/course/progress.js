// Lesson progress, stored in this browser only (localStorage). No account, no network, nothing sent anywhere.
// Shape: { [lessonSlug]: { done?: 'YYYY-MM-DD', quiz?: { best, total } } }. Every storage call is guarded: private windows and blocked
// storage throw, and then progress simply lives in memory for the page's lifetime and the UI says so.
export const STORAGE_KEY = 'interviewsyntax:lessons:v1';

export function createProgress(getStorage = () => globalThis.localStorage) {
  let memory = {};
  let persistent = true;
  const read = () => {
    try {
      const parsed = JSON.parse(getStorage().getItem(STORAGE_KEY));
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      persistent = false;
      return memory;
    }
  };
  const write = (data) => {
    memory = data;
    try {
      getStorage().setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      persistent = false;
    }
  };
  const update = (slug, change) => {
    const data = { ...read() };
    const entry = { ...(data[slug] ?? {}), ...change };
    for (const key of Object.keys(entry)) if (entry[key] === undefined) delete entry[key];
    if (Object.keys(entry).length) data[slug] = entry; else delete data[slug];
    write(data);
  };
  return {
    get: (slug) => read()[slug] ?? {},
    isDone: (slug) => Boolean(read()[slug]?.done),
    setDone: (slug, done, today = new Date().toISOString().slice(0, 10)) => update(slug, { done: done ? today : undefined }),
    // Keeps the best score, so retaking a quiz never lowers it.
    saveQuiz: (slug, score, total) => {
      const best = Math.max(score, read()[slug]?.quiz?.best ?? 0);
      update(slug, { quiz: { best, total } });
    },
    doneCount: (slugs) => slugs.filter((slug) => Boolean(read()[slug]?.done)).length,
    get persistent() { read(); return persistent; },
  };
}

export const progress = createProgress();

// A quiz answer sheet is one choice index per question (or undefined). Returns the score and the indexes that were wrong.
export function gradeQuiz(quiz, answers) {
  const wrong = [];
  quiz.forEach((q, n) => { if (answers[n] !== q.answer) wrong.push(n); });
  return { score: quiz.length - wrong.length, total: quiz.length, wrong };
}

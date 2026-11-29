// The course index (course/index.json): modules in dependency order, and which published lesson relates to which practice question.
// Questions are identified by their existing resource ids; nothing here changes the question data.
export async function loadCatalog() {
  const response = await fetch('/course/index.json', { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`course index answered ${response.status}`);
  return indexCatalog(await response.json());
}

export function indexCatalog(raw) {
  const lessons = raw.modules.flatMap((module) => module.lessons.map((lesson) => ({ ...lesson, module })));
  const bySlug = new Map(lessons.map((lesson) => [lesson.slug, lesson]));
  const forQuestion = new Map();
  for (const lesson of lessons) {
    for (const id of lesson.questionIds ?? []) forQuestion.set(id, [...(forQuestion.get(id) ?? []), lesson]);
  }
  const published = lessons.filter((lesson) => lesson.status === 'published');
  return {
    raw, lessons, bySlug, published,
    // Practice question id -> the published lessons that teach what it needs.
    lessonsForQuestion: (id) => forQuestion.get(id) ?? [],
    neighbours(slug) {
      const at = published.findIndex((lesson) => lesson.slug === slug);
      return { prev: at > 0 ? published[at - 1] : null, next: at >= 0 && at < published.length - 1 ? published[at + 1] : null };
    },
  };
}

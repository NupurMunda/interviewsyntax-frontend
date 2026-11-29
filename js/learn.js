import { $, REDUCED_MOTION, api, initTheme, markNav, showLoading, showStatus } from './common.js?v=15';
import { attachLesson } from './account.js?v=15';
import { loadCatalog } from './course/catalog.js';
import { renderLesson } from './course/render.js';

const slug = location.pathname.split('/')[2] ?? '';
const root = $('lesson');

// Titles of the practice questions (the same public list the System design page shows). Without it the lesson still works.
async function questionTitles() {
  try {
    const result = await api('prep/system-design', { limit: 50 });
    return new Map(result.data.map((q) => [q.id, q.title]));
  } catch {
    return new Map();
  }
}

async function load() {
  showLoading(root, 'Loading lesson…');
  let catalog;
  try {
    catalog = await loadCatalog();
  } catch {
    showStatus(root, 'The course could not be loaded. Please try again.', load);
    return;
  }
  const entry = /^[a-z0-9-]+$/.test(slug) ? catalog.bySlug.get(slug) : undefined;
  if (!entry || entry.status !== 'published') {
    showStatus(root, entry ? 'This lesson is planned but not written yet.' : 'Lesson not found.');
    return;
  }
  let lesson;
  try {
    const [response, questions] = await Promise.all([fetch(`/course/lessons/${slug}.json`, { headers: { Accept: 'application/json' } }), questionTitles()]);
    if (!response.ok) throw new Error(`lesson answered ${response.status}`);
    lesson = await response.json();
    document.title = `${lesson.title} · System Design Foundations · InterviewSyntax`;
    renderLesson(root, lesson, { catalog, questions, reducedMotion: REDUCED_MOTION, track: attachLesson });
  } catch {
    showStatus(root, 'This lesson could not be loaded. Please try again.', load);
    return;
  }
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}

initTheme();
markNav('/prep/system-design');
load();

// The Foundations section of the System design page: the course outline, with the lessons that exist and the ones that are planned.
// Progress is shown here but marked on each lesson's own page. A finished lesson, and a module whose lessons are all finished, are drawn darker.
import { el, plural } from '../common.js?v=15';
import { progress } from './progress.js';

const MARK = { done: '✓ Done', revisit: '↻ Revisit' };

export function renderFoundations(container, catalog, ctx = {}) {
  const published = catalog.published;
  // A lesson's status: from the account when signed in and loaded, otherwise from this device.
  const statusOf = (slug) => { const s = ctx.statusOf?.(slug); return s == null ? (progress.isDone(slug) ? 'done' : 'none') : s; };
  const paints = [];

  const intro = el('section', 'card');
  const overall = el('progress', 'course-bar');
  const overallText = el('p', 'course-count');
  intro.append(el('h2', null, catalog.raw.title), el('p', null, catalog.raw.intro), overall, overallText,
    el('p', 'muted', `${plural(published.length, 'lesson')} across ${catalog.raw.modules.length} modules, listed in the order to learn them: each builds on the ones before it. Open a lesson to mark it Done or Revisit. Your progress is saved on this device, and in your account when you are signed in.`));
  paints.push(() => {
    const done = published.filter((l) => statusOf(l.slug) === 'done').length;
    const revisit = published.filter((l) => statusOf(l.slug) === 'revisit').length;
    overall.max = Math.max(published.length, 1);
    overall.value = done;
    overall.setAttribute('aria-label', `Course progress: ${done} of ${published.length} lessons done`);
    overallText.textContent = `${done} of ${published.length} lessons done${revisit ? ` · ${revisit} to revisit` : ''}`;
  });
  container.append(intro);

  for (const module of catalog.raw.modules) {
    const box = el('section', 'module');
    const title = el('h3');
    const count = el('span', 'mod-count');
    title.append(el('span', 'num', `Module ${module.number}`), module.title, count);
    const bar = el('progress', 'mod-bar');
    box.append(title, bar, el('p', 'muted', module.summary));
    const now = module.lessons.filter((l) => l.status === 'published');
    const rows = [];
    if (now.length) {
      const list = el('ul', 'lesson-list');
      for (const lesson of now) {
        const li = el('li');
        const a = el('a', null, lesson.title);
        a.href = `/learn/${lesson.slug}`;
        const mark = el('span', 'mark');
        li.append(a, el('span', `pill-tag${lesson.level === 'advanced' ? ' adv' : ''}`, lesson.level === 'advanced' ? 'Advanced' : 'Core'), el('span', 'muted small', `${lesson.minutes} min`), mark);
        rows.push([lesson.slug, li, mark]);
        list.append(li);
      }
      box.append(list);
    }
    paints.push(() => {
      let done = 0;
      for (const [slug, li, mark] of rows) {
        const status = statusOf(slug);
        if (status === 'done') done += 1;
        li.classList.toggle('done', status === 'done');
        li.classList.toggle('revisit', status === 'revisit');
        mark.textContent = MARK[status] ?? '';
      }
      bar.max = Math.max(rows.length, 1);
      bar.value = done;
      bar.hidden = !rows.length;
      bar.setAttribute('aria-label', `${module.title}: ${done} of ${rows.length} lessons done`);
      count.textContent = rows.length ? `${done} of ${rows.length} done` : '';
      box.classList.toggle('complete', rows.length > 0 && done === rows.length);
    });
    const later = module.lessons.filter((l) => l.status !== 'published');
    if (later.length) {
      const more = el('details');
      more.append(el('summary', null, `${now.length ? 'Also planned' : 'Planned'}: ${plural(later.length, 'lesson')}`));
      const list = el('ul', 'lesson-list');
      for (const lesson of later) {
        const li = el('li');
        li.append(el('span', 'soon', lesson.title), el('span', 'pill-tag', 'Coming soon'));
        list.append(li);
      }
      more.append(list);
      box.append(more);
    }
    container.append(box);
  }
  const paintAll = () => { for (const paint of paints) paint(); };
  paintAll();
  ctx.watch?.(paintAll);
}

// Lesson JSON -> DOM. createElement and text nodes only (never innerHTML), so lesson text can never inject markup.
import { el, plural } from '../common.js?v=15';
import { progress } from './progress.js';
import { mountScene } from './player.js';
import { renderQuiz } from './quiz.js';
import { SCENES } from './scenes/index.js';
import { drawDiagram, svgRoot } from './svg.js';

// Inline marks in lesson text: `code`, **bold**, *italic*.
export function inline(parent, text) {
  for (const part of text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/)) {
    if (!part) continue;
    if (part.startsWith('`')) parent.append(el('code', null, part.slice(1, -1)));
    else if (part.startsWith('**')) parent.append(el('strong', null, part.slice(2, -2)));
    else if (part.startsWith('*')) parent.append(el('em', null, part.slice(1, -1)));
    else parent.append(part);
  }
  return parent;
}

const para = (text, className) => inline(el('p', className), text);

function blockNode(block, ctx) {
  switch (block.type) {
    case 'p': return para(block.text);
    case 'h': return el('h3', null, block.text);
    case 'list': case 'steps': {
      const list = el(block.type === 'steps' ? 'ol' : 'ul');
      for (const item of block.items) list.append(inline(el('li'), item));
      return list;
    }
    case 'code': {
      const pre = el('pre', 'code');
      pre.tabIndex = 0; // a scrollable region must be reachable by keyboard
      pre.setAttribute('role', 'region');
      pre.setAttribute('aria-label', 'Code example');
      pre.append(el('code', null, block.text));
      return pre;
    }
    case 'callout': return para(block.text, `callout${block.tone === 'warn' ? ' warn' : ''}`);
    case 'diagram': {
      const figure = el('figure', 'diagram');
      const svg = svgRoot(block.width ?? 640, block.height ?? 240, block.alt);
      drawDiagram(svg, block);
      figure.append(svg);
      if (block.caption) figure.append(el('figcaption', null, block.caption));
      return figure;
    }
    case 'scene': {
      const holder = el('div');
      mountScene(holder, SCENES[block.ref], { reducedMotion: ctx.reducedMotion });
      return holder;
    }
    default: throw new Error(`unknown block type: ${block.type}`);
  }
}

function section(title, id) {
  const card = el('section', 'card');
  card.id = id;
  card.append(el('h2', null, title));
  return card;
}

const blocksSection = (title, id, blocks, ctx) => {
  const card = section(title, id);
  for (const block of blocks) card.append(blockNode(block, ctx));
  return card;
};

function pairs(items, fields) {
  const grid = el('div', 'pairs');
  for (const item of items) {
    const box = el('div', 'pair');
    box.append(inline(el('h3'), item[fields[0][0]]));
    const dl = el('dl');
    for (const [key, label] of fields.slice(1)) dl.append(el('dt', null, label), inline(el('dd'), item[key]));
    box.append(dl);
    grid.append(box);
  }
  return grid;
}

function prerequisiteList(lesson, catalog) {
  const list = el('ul');
  for (const slug of lesson.prerequisites) {
    const item = el('li');
    const target = catalog.bySlug.get(slug);
    if (target?.status === 'published') {
      const a = el('a', null, target.title);
      a.href = `/learn/${slug}`;
      item.append(a, progress.isDone(slug) ? el('span', 'tick', ' ✓ done') : '');
    } else {
      item.append(el('span', 'muted', `${target?.title ?? slug} (coming soon)`));
    }
    list.append(item);
  }
  return list;
}

function questionList(lesson, catalog, questions) {
  const ids = catalog.bySlug.get(lesson.slug)?.questionIds ?? [];
  const list = el('ul', 'related');
  for (const id of ids) {
    const a = el('a', null, questions.get(id) ?? `Practice question ${id}`);
    a.href = `/prep/system-design#q-${id}`;
    const item = el('li');
    item.append(a);
    list.append(item);
  }
  return list;
}

export function renderLesson(root, lesson, ctx) {
  const { catalog, questions } = ctx;
  const meta = catalog.bySlug.get(lesson.slug);
  const page = el('article', 'lesson');

  const head = el('header', 'stack');
  const crumbs = el('p', 'crumbs');
  const back = el('a', null, 'Foundations');
  back.href = '/prep/system-design';
  crumbs.append(back, ` › Module ${meta.module.number}: ${meta.module.title}`);
  const badges = el('div', 'lesson-meta');
  badges.append(el('span', `pill-tag${lesson.level === 'advanced' ? ' adv' : ''}`, lesson.level === 'advanced' ? 'Advanced' : 'Core'), el('span', 'muted small', `${lesson.minutes} min read, plus the simulation`));
  head.append(crumbs, el('h1', null, lesson.title), el('p', 'muted lead', lesson.summary), badges);

  const bar = el('div', 'progress-bar');
  const done = el('button', 'btn small local-done');
  done.type = 'button';
  const hint = el('span', 'hint');
  const where = el('span', 'where');
  const score = el('span', 'score');
  hint.append(where, score);
  const paintProgress = () => {
    const isDone = progress.isDone(lesson.slug);
    done.setAttribute('aria-pressed', String(isDone));
    done.textContent = isDone ? '✓ Lesson complete' : 'Mark lesson complete';
    const quiz = progress.get(lesson.slug).quiz;
    where.textContent = progress.persistent ? 'Saved on this device' : 'Could not save: this browser blocks storage, so progress lasts only while this page is open';
    score.textContent = quiz ? `best quiz score ${quiz.best} of ${quiz.total}` : '';
  };
  done.addEventListener('click', () => { progress.setDone(lesson.slug, !progress.isDone(lesson.slug)); paintProgress(); });
  bar.append(done, hint);
  // With sign-in on, the account control (Not Started / Done / Revisit, the same as a question) goes first; once signed in it replaces the
  // device-only button (css/learn.css hides that button and its "Saved on this device" note next to a signed-in control).
  ctx.track?.(bar, { slug: lesson.slug, title: lesson.title }, (node) => bar.insertBefore(node, done));
  head.append(bar);
  page.append(head);

  const goals = section('What you will learn', 'objectives');
  const goalList = el('ul');
  for (const goal of lesson.objectives) goalList.append(inline(el('li'), goal));
  goals.append(goalList);
  if (lesson.prerequisites.length) goals.append(el('h3', null, 'Before this lesson'), prerequisiteList(lesson, catalog));
  page.append(goals);

  page.append(blocksSection('The problem', 'problem', lesson.problem, ctx));
  page.append(blocksSection('How it works', 'mechanics', lesson.mechanics, ctx));
  page.append(blocksSection('A worked example', 'example', lesson.example, ctx));

  const tradeoffs = section('Trade-offs', 'tradeoffs');
  tradeoffs.append(pairs(lesson.tradeoffs, [['choice'], ['gain', 'You gain'], ['cost', 'You pay']]));
  page.append(tradeoffs);

  const failures = section('Failure scenarios', 'failures');
  failures.append(pairs(lesson.failures, [['scenario'], ['impact', 'What happens'], ['mitigation', 'What to do']]));
  page.append(failures);

  const real = section('In real systems', 'real-world');
  real.append(pairs(lesson.realWorld, [['tech'], ['usage', 'How it is used']]));
  page.append(real);

  const interview = section('In the interview', 'interview');
  interview.append(el('h3', null, 'Questions to expect'));
  const expect = el('ul');
  for (const q of lesson.interview.expect) expect.append(inline(el('li'), q));
  const listen = el('ul');
  for (const q of lesson.interview.listenFor) listen.append(inline(el('li'), q));
  interview.append(expect, el('h3', null, 'What interviewers listen for'), listen);
  page.append(interview);

  const check = section('Check your understanding', 'quiz');
  renderQuiz(check, lesson.slug, lesson.quiz);
  check.addEventListener('quiz-graded', paintProgress);
  page.append(check);

  const ids = meta.questionIds ?? [];
  if (ids.length) {
    const related = section('Practice this lesson', 'practice');
    related.append(el('p', 'muted', `${plural(ids.length, 'question')} in the System design practice list use this lesson:`), questionList(lesson, catalog, questions));
    page.append(related);
  }

  const refs = section('References and further reading', 'references');
  const refList = el('ul', 'refs');
  for (const r of lesson.references) {
    const item = el('li');
    const a = el('a', null, r.title);
    Object.assign(a, { href: r.url, target: '_blank', rel: 'noopener noreferrer' });
    item.append(a, el('span', 'muted small', ` · ${r.note} · link checked ${r.checked}`));
    refList.append(item);
  }
  refs.append(refList);
  page.append(refs);

  if (lesson.video?.youtube) {
    const watch = section('Watch', 'watch');
    watch.classList.add('watch');
    const a = el('a', null, 'Watch the video walkthrough on YouTube');
    Object.assign(a, { href: `https://www.youtube.com/watch?v=${encodeURIComponent(lesson.video.youtube)}`, target: '_blank', rel: 'noopener noreferrer' });
    watch.append(a);
    page.append(watch);
  }

  const { prev, next } = catalog.neighbours(lesson.slug);
  const pager = el('nav', 'pager');
  pager.setAttribute('aria-label', 'More lessons');
  for (const [target, label] of [[prev, '← Previous'], [next, 'Next →']]) {
    if (!target) { pager.append(el('span')); continue; }
    const a = el('a', 'btn', `${label}: ${target.title}`);
    a.href = `/learn/${target.slug}`;
    pager.append(a);
  }
  page.append(pager);

  paintProgress();
  root.replaceChildren(page);
}

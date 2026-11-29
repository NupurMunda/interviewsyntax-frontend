import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { indexCatalog } from '../js/course/catalog.js';
import { createProgress, gradeQuiz, STORAGE_KEY } from '../js/course/progress.js';
import { SCENES } from '../js/course/scenes/index.js';

// The Foundations course is data (course/index.json and course/lessons/*.json). These tests check that the data has the shape the
// page expects, that the dependency order holds, and that every link into the practice questions points at a real question.
const read = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const raw = read('course/index.json');
const catalog = indexCatalog(raw);
const questions = new Map(read('tests/fixtures/system-design-questions.json').questions.map((q) => [q.id, q.title]));
const BLOCKS = new Set(['p', 'h', 'list', 'steps', 'code', 'callout', 'diagram', 'scene']);

const texts = (value) => (typeof value === 'string' ? [value] : Array.isArray(value) ? value.flatMap(texts) : value && typeof value === 'object' ? Object.values(value).flatMap(texts) : []);
const blocksOf = (lesson) => [...lesson.problem, ...lesson.mechanics, ...lesson.example];

describe('course index', () => {
  it('has modules numbered in order, each depending only on earlier modules', () => {
    raw.modules.forEach((m, n) => assert.equal(m.number, n, `${m.id} number`));
    const number = new Map(raw.modules.map((m) => [m.id, m.number]));
    assert.equal(number.size, raw.modules.length, 'module ids are unique');
    for (const m of raw.modules) for (const dep of m.dependsOn) assert.ok(number.has(dep) && number.get(dep) < m.number, `${m.id} depends on ${dep}, which must come earlier`);
  });

  it('has unique lesson slugs, valid levels and statuses, and a file for every published lesson', () => {
    assert.equal(new Set(catalog.lessons.map((l) => l.slug)).size, catalog.lessons.length, 'slugs are unique');
    const files = new Set(readdirSync(new URL('../course/lessons/', import.meta.url)).map((f) => f.replace(/\.json$/, '')));
    for (const l of catalog.lessons) {
      assert.match(l.slug, /^[a-z0-9-]+$/);
      assert.ok(['core', 'advanced'].includes(l.level), `${l.slug} level`);
      assert.ok(['published', 'planned'].includes(l.status), `${l.slug} status`);
      assert.equal(files.has(l.slug), l.status === 'published', `${l.slug}: a lesson file exists exactly when it is published`);
      if (l.status !== 'published') assert.equal(l.questionIds, undefined, `${l.slug}: planned lessons link no questions yet`);
    }
    assert.equal(catalog.published.length, catalog.lessons.length, 'the whole course is published');
    assert.equal(catalog.lessons.length, 77);
  });

  it('links lessons to real practice questions, and the reverse lookup agrees', () => {
    for (const l of catalog.published) {
      const ids = l.questionIds ?? [];
      assert.equal(new Set(ids).size, ids.length, `${l.slug}: no duplicate ids`);
      for (const id of ids) {
        assert.ok(questions.has(id), `${l.slug}: ${id} is not one of the 45 questions`);
        assert.ok(catalog.lessonsForQuestion(id).some((x) => x.slug === l.slug), `${id} -> ${l.slug}`);
      }
    }
    assert.ok(catalog.lessonsForQuestion(4036).some((l) => l.slug === 'rate-limiting'));
    assert.ok(catalog.lessonsForQuestion(4034).some((l) => l.slug === 'consistent-hashing'));
    assert.ok(catalog.lessonsForQuestion(4054).some((l) => l.slug === 'caching'));
    const linked = new Set(catalog.lessons.flatMap((l) => l.questionIds ?? []));
    // Four questions (4038, 4041, 4050, 4052) are not about a Foundations concept and stay unlinked on purpose.
    assert.ok(linked.size >= 40, `${linked.size} of ${questions.size} questions are linked from a lesson`);
  });

  // Needs the backend repo checked out next to this one (it is not there on Netlify, which builds this repo alone).
  const workerList = new URL('../../roundwise-backend/src/user/lesson-slugs.ts', import.meta.url);
  it('is the same list of lessons the Worker accepts progress for (roundwise-backend/src/user/lesson-slugs.ts)', { skip: !existsSync(workerList) && 'backend repo not checked out next to this one' }, () => {
    const source = readFileSync(workerList, 'utf8');
    const theirs = [...source.matchAll(/^ {2}'([a-z0-9-]+)',\r?$/gm)].map((m) => m[1]);
    assert.deepEqual(theirs, catalog.lessons.map((l) => l.slug));
  });

  it('navigates between published lessons in course order', () => {
    const order = catalog.published.map((l) => l.slug);
    assert.equal(catalog.neighbours(order[0]).prev, null);
    assert.equal(catalog.neighbours(order[0]).next.slug, order[1]);
    assert.equal(catalog.neighbours(order[order.length - 1]).next, null);
    assert.ok(order.indexOf('caching') < order.indexOf('consistent-hashing') && order.indexOf('consistent-hashing') < order.indexOf('rate-limiting'));
  });
});

for (const entry of catalog.published) {
  describe(`lesson: ${entry.slug}`, () => {
    const lesson = read(`course/lessons/${entry.slug}.json`);

    it('matches the index and has every part of the template', () => {
      assert.equal(lesson.slug, entry.slug);
      assert.equal(lesson.module, entry.module.id);
      assert.equal(lesson.level, entry.level);
      assert.equal(lesson.title, entry.title);
      assert.equal(lesson.minutes, entry.minutes);
      assert.match(lesson.written, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(lesson.summary.length > 20);
      assert.ok(lesson.objectives.length >= 3);
      for (const part of ['problem', 'mechanics', 'example']) assert.ok(lesson[part].length >= 2, part);
      assert.ok(lesson.tradeoffs.length >= 4);
      assert.ok(lesson.failures.length >= 4);
      assert.ok(lesson.realWorld.length >= 3);
      assert.ok(lesson.interview.expect.length >= 3 && lesson.interview.listenFor.length >= 3);
      assert.ok(lesson.quiz.length >= 3);
      assert.ok(lesson.references.length >= 3);
      assert.ok(lesson.video === null || /^[\w-]{11}$/.test(lesson.video.youtube));
      for (const t of lesson.tradeoffs) assert.ok(t.choice && t.gain && t.cost);
      for (const f of lesson.failures) assert.ok(f.scenario && f.impact && f.mitigation);
      for (const r of lesson.realWorld) assert.ok(r.tech && r.usage);
    });

    it('has blocks of known types, at least one diagram and only simulations that exist', () => {
      const blocks = blocksOf(lesson);
      for (const b of blocks) assert.ok(BLOCKS.has(b.type), `unknown block ${b.type}`);
      assert.ok(blocks.some((b) => b.type === 'diagram'), 'an architecture diagram');
      const scenes = blocks.filter((b) => b.type === 'scene');
      for (const s of scenes) assert.ok(SCENES[s.ref], `scene ${s.ref} exists`);
    });

    it('has diagrams whose edges and boxes are consistent and inside the picture', () => {
      for (const d of blocksOf(lesson).filter((b) => b.type === 'diagram')) {
        assert.ok(d.alt && d.alt.length > 20, 'alt text describes the diagram');
        const ids = new Set(d.nodes.map((n) => n.id));
        assert.equal(ids.size, d.nodes.length);
        for (const e of d.edges) assert.ok(ids.has(e.from) && ids.has(e.to), `edge ${e.from} -> ${e.to}`);
        for (const n of d.nodes) {
          assert.ok(n.x >= 0 && n.y >= 0 && n.x + (n.w ?? 120) <= d.width && n.y + (n.h ?? 44) <= d.height, `${n.id} is inside ${d.width}x${d.height}`);
        }
      }
    });

    it('has prerequisites that exist, come earlier in the course, and never loop back', () => {
      const seen = new Set();
      const visit = (slug, trail) => {
        assert.ok(!trail.includes(slug), `prerequisite cycle: ${[...trail, slug].join(' -> ')}`);
        const l = catalog.bySlug.get(slug);
        assert.ok(l, `prerequisite ${slug} is in the index`);
        if (seen.has(slug)) return;
        seen.add(slug);
        const lessonFile = l.status === 'published' ? read(`course/lessons/${slug}.json`) : { prerequisites: [] };
        for (const p of lessonFile.prerequisites) {
          assert.ok(catalog.bySlug.get(p).module.number <= l.module.number, `${slug} <- ${p} must not come from a later module`);
          visit(p, [...trail, slug]);
        }
      };
      visit(entry.slug, []);
      for (const p of lesson.prerequisites) assert.notEqual(p, entry.slug);
    });

    it('has quiz questions with one valid answer and an explanation', () => {
      for (const q of lesson.quiz) {
        assert.ok(q.q.length > 15 && q.why.length > 30);
        assert.ok(q.choices.length >= 3 && new Set(q.choices).size === q.choices.length, 'distinct choices');
        assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.choices.length);
      }
      assert.ok(new Set(lesson.quiz.map((q) => q.answer)).size > 1, 'the right answer is not always in the same position');
    });

    it('cites https references with a check date, and writes no markup into text', () => {
      for (const r of lesson.references) {
        assert.match(r.url, /^https:\/\//);
        assert.ok(r.title && r.note);
        assert.match(r.checked, /^\d{4}-\d{2}-\d{2}$/);
      }
      // Code blocks are shown as plain text and may contain < and >; everything else must not look like a tag.
      const prose = [...blocksOf(lesson).filter((b) => b.type !== 'code'), lesson.tradeoffs, lesson.failures, lesson.realWorld, lesson.interview, lesson.quiz, lesson.objectives, lesson.summary];
      for (const t of texts(prose)) assert.doesNotMatch(t, /<\/?[a-zA-Z!]/, `markup in: ${t.slice(0, 60)}`);
    });
  });
}

describe('lesson progress (browser only)', () => {
  const memoryStorage = () => { const data = {}; return { getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; }, data }; };

  it('stores completion and the best quiz score under one key, and survives a "reload" (a new instance on the same storage)', () => {
    const storage = memoryStorage();
    const first = createProgress(() => storage);
    first.setDone('caching', true, '2026-11-29');
    first.saveQuiz('caching', 3, 4);
    first.saveQuiz('caching', 2, 4);
    const reloaded = createProgress(() => storage);
    assert.deepEqual(reloaded.get('caching'), { done: '2026-11-29', quiz: { best: 3, total: 4 } });
    assert.equal(reloaded.isDone('caching'), true);
    assert.equal(reloaded.doneCount(['caching', 'rate-limiting']), 1);
    assert.deepEqual(Object.keys(JSON.parse(storage.data[STORAGE_KEY])), ['caching']);
    reloaded.setDone('caching', false);
    assert.equal(reloaded.isDone('caching'), false);
    assert.deepEqual(reloaded.get('caching').quiz, { best: 3, total: 4 });
  });

  it('copes with corrupt data, and with storage that throws', () => {
    const corrupt = createProgress(() => ({ getItem: () => '{not json', setItem() {} }));
    assert.deepEqual(corrupt.get('x'), {});
    const array = createProgress(() => ({ getItem: () => '[1,2]', setItem() {} }));
    assert.equal(array.isDone('x'), false);
    const blocked = createProgress(() => { throw new Error('SecurityError'); });
    blocked.setDone('caching', true);
    assert.equal(blocked.persistent, false, 'the page can tell the learner nothing is saved');
    assert.equal(blocked.isDone('caching'), true, 'it still works for this page view, held in memory');
  });

  it('grades a quiz and reports the wrong answers', () => {
    const quiz = [{ answer: 1 }, { answer: 0 }, { answer: 2 }];
    assert.deepEqual(gradeQuiz(quiz, [1, 1, 2]), { score: 2, total: 3, wrong: [1] });
    assert.deepEqual(gradeQuiz(quiz, [1, 0]), { score: 2, total: 3, wrong: [2] });
  });
});

describe('what the course ships must be allowed by the site\'s CSP and safe', () => {
  const files = [
    ...readdirSync(new URL('../js/course/', import.meta.url), { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => `js/course/${f}`),
    'js/learn.js', 'js/prep.js', 'learn.html', 'css/learn.css',
  ];
  it('uses no inline styles, HTML parsing or dynamic code', () => {
    for (const file of files) {
      const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
      for (const bad of [/\.innerHTML/, /outerHTML/, /insertAdjacentHTML/, /\beval\(/, /new Function\(/, /\.style\./, /\bstyle=/, /setAttribute\(\s*['"]style['"]/, /document\.write/, /<script>/]) {
        assert.doesNotMatch(source, bad, `${file} matches ${bad}`);
      }
    }
  });
  it('has no stylesheet or script from outside the site in the lesson page', () => {
    const html = readFileSync(new URL('../learn.html', import.meta.url), 'utf8');
    const external = [...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="(https?:[^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(external.filter((u) => !/^https:\/\/fonts\.(googleapis|gstatic)\.com/.test(u)), []);
  });
});

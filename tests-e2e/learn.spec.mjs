import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// System Design Foundations, in a real browser: the lessons, the simulations' controls, quizzes, local progress, the links to and from the
// practice questions, themes and phone widths. Runs against the sign-in-off copy of the site (as production's default).
const OFF = 'http://127.0.0.1:8802';
const QUESTIONS = [4034, 4036, 4054, 4070].map((id) => ({ id, title: `Question ${id}`, topics: [], written: null, summary: '', concepts: [], links: [{ url: 'https://example.com/x', label: 'Solution' }] }));
const LESSONS = ['caching', 'rate-limiting', 'consistent-hashing'];

test.beforeEach(async ({ context }) => {
  await context.route(/fonts.(googleapis|gstatic).com/, (route) => route.abort());
  await context.route('**/api/v1/prep/system-design*', (route) => route.fulfill({ json: { data: QUESTIONS, meta: { total: 4, questions: 4, topics: [], companies: [] } } }));
});

async function open(page, path) {
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text()); });
  await page.goto(`${OFF}${path}`);
  return problems;
}
const dd = (scene, label) => scene.locator('.scene-stats > div').filter({ hasText: label }).locator('dd');

test('each lesson renders every part of the template, with a diagram and a simulation', async ({ page }) => {
  for (const slug of LESSONS) {
    const problems = await open(page, `/learn/${slug}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    for (const heading of ['What you will learn', 'The problem', 'How it works', 'A worked example', 'Trade-offs', 'Failure scenarios', 'In real systems', 'In the interview', 'Check your understanding', 'Practice this lesson', 'References and further reading']) {
      await expect(page.getByRole('heading', { level: 2, name: heading }), `${slug}: ${heading}`).toBeVisible();
    }
    await expect(page.locator('figure.diagram svg')).toBeVisible();
    await expect(page.locator('.scene svg')).toBeVisible();
    await expect(page.locator('a[href^="https://"][target="_blank"]').first()).toHaveAttribute('rel', /noopener/);
    expect(problems, slug).toEqual([]);
  }
});

test('an unknown lesson says so instead of breaking', async ({ page }) => {
  await open(page, '/learn/not-a-lesson');
  await expect(page.getByText('Lesson not found.')).toBeVisible();
});

test('cache simulation: step, play, pause, back, reset, speed, TTL expiry and the stampede', async ({ page }) => {
  await open(page, '/learn/caching');
  const scene = page.locator('.scene');
  await expect(dd(scene, 'Requests')).toHaveText('0');
  await scene.getByRole('button', { name: 'Step', exact: true }).click();
  await scene.getByRole('button', { name: 'Step', exact: true }).click();
  await expect(dd(scene, 'Requests')).toHaveText('2');
  await expect(scene.locator('.scene-caption')).toContainText('GET B: miss');
  await scene.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(dd(scene, 'Requests')).toHaveText('1');
  await scene.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(dd(scene, 'Requests')).toHaveText('0');

  await scene.getByRole('button', { name: '2×', exact: true }).click();
  await expect(scene.getByRole('button', { name: '2×', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await scene.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(scene.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await expect(dd(scene, 'Requests')).not.toHaveText('0');
  await scene.getByRole('button', { name: 'Pause', exact: true }).click();
  const paused = await dd(scene, 'Requests').textContent();
  await page.waitForTimeout(900);
  await expect(dd(scene, 'Requests')).toHaveText(paused);
  await scene.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(scene.getByRole('button', { name: 'Finished' })).toBeDisabled({ timeout: 15_000 });
  await expect(dd(scene, 'Requests')).toHaveText('14');
  await expect(scene.getByRole('button', { name: 'Step', exact: true })).toBeDisabled();

  // The stampede costs 5 database reads, or 1 with single-flight.
  await scene.getByRole('button', { name: 'Reset', exact: true }).click();
  await scene.getByRole('button', { name: 'Expire a hot key under load' }).click();
  await expect(dd(scene, 'Database reads')).toHaveText('5');
  await scene.getByLabel('Single-flight').selectOption('on');
  await expect(dd(scene, 'Database reads')).toHaveText('0');
  await scene.getByRole('button', { name: 'Expire a hot key under load' }).click();
  await expect(dd(scene, 'Database reads')).toHaveText('1');

  // A scan bigger than the cache never hits.
  await scene.getByLabel('Traffic').selectOption('scan');
  await scene.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(scene.getByRole('button', { name: 'Finished' })).toBeDisabled({ timeout: 15_000 });
  await expect(dd(scene, 'Hits')).toHaveText('0');
});

test('rate limiter simulation: the boundary burst, and the failure policy', async ({ page }) => {
  await open(page, '/learn/rate-limiting');
  const scene = page.locator('.scene');
  const run = async () => { for (let i = 0; i < 24; i += 1) await scene.getByRole('button', { name: 'Step', exact: true }).click(); };
  await run();
  await expect(dd(scene, 'Allowed')).toHaveText('10'); // fixed window lets 2 x the limit through at the boundary
  for (const [algorithm, allowed] of [['sliding-window', '5'], ['token-bucket', '5']]) {
    await scene.getByLabel('Algorithm').selectOption(algorithm);
    await run();
    await expect(dd(scene, 'Allowed'), algorithm).toHaveText(allowed);
    await expect(dd(scene, 'Rejected (429)'), algorithm).toHaveText('5');
  }
  await scene.getByLabel('Algorithm').selectOption('token-bucket');
  await scene.getByRole('button', { name: 'Break or restore the counter store' }).click();
  await expect(dd(scene, 'Store')).toContainText('down (fail-open)');
  await scene.getByLabel('If the store fails').selectOption('fail-closed');
  await expect(dd(scene, 'Store')).toHaveText('up'); // changing a parameter restarts the run
  await scene.getByRole('button', { name: 'Break or restore the counter store' }).click();
  await run();
  await expect(dd(scene, 'Allowed')).toHaveText('0');
});

test('hash ring simulation: adding a server moves fewer keys than hash mod N, and a crash keeps every key owned', async ({ page }) => {
  await open(page, '/learn/consistent-hashing');
  const scene = page.locator('.scene');
  await scene.getByLabel('Points per server').selectOption('32');
  await scene.getByRole('button', { name: 'Add a server' }).click();
  await expect(dd(scene, 'Servers')).toHaveText('A, B, C, D');
  const moved = (await dd(scene, 'Keys moved by the last change').textContent()).match(/(\d+) \(ring\) vs (\d+) \(mod N\)/);
  expect(Number(moved[1])).toBeLessThan(Number(moved[2]) / 2);
  await scene.getByRole('button', { name: 'Crash the busiest server' }).click();
  await expect(dd(scene, 'Servers')).not.toHaveText('A, B, C, D');
  const per = (await dd(scene, 'Keys per server').textContent()).match(/\d+$/g);
  expect(per).not.toBeNull();
  const total = (await dd(scene, 'Keys per server').textContent()).split('·').reduce((n, part) => n + Number(part.split(':')[1]), 0);
  expect(total).toBe(120);
});

test('quiz: asks for every answer, grades, explains, and the score is remembered', async ({ page }) => {
  await open(page, '/learn/caching');
  const quiz = page.locator('form.quiz');
  await quiz.getByRole('button', { name: 'Check my answers' }).click();
  await expect(quiz.locator('.qz-result')).toHaveText('Answer every question first.');
  const fieldsets = quiz.locator('fieldset');
  for (let n = 0; n < 4; n += 1) await fieldsets.nth(n).getByRole('radio').first().check(); // 4 first choices: not all right
  await quiz.getByRole('button', { name: 'Check my answers' }).click();
  await expect(quiz.locator('.qz-result')).toContainText(/You scored \d of 4/);
  await expect(quiz.locator('.qz-why')).toHaveCount(4);
  await expect(quiz.locator('fieldset.wrong').first()).toBeVisible();
  await expect(quiz.locator('.qz-why').first()).toContainText(/Correct\.|Not quite\./);
  await page.reload();
  await expect(page.locator('.progress-bar .hint')).toContainText('best quiz score');
});

test('progress is saved on this device, survives a reload, and shows on the Foundations list', async ({ page }) => {
  await open(page, '/learn/consistent-hashing');
  await expect(page.locator('.progress-bar .hint')).toContainText('Saved on this device');
  await page.getByRole('button', { name: 'Mark lesson complete' }).click();
  await expect(page.getByRole('button', { name: /Lesson complete/ })).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.getByRole('button', { name: /Lesson complete/ })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('interviewsyntax:lessons:v1'))))).toEqual(['consistent-hashing']);
  await page.goto(`${OFF}/prep/system-design#foundations`);
  await expect(page.locator('.lesson-list li.done')).toHaveCount(1);
  await expect(page.locator('.lesson-list li.done .mark')).toHaveText('✓ Done');
  await expect(page.getByText('1 of 77 lessons done')).toBeVisible();
  await expect(page.locator('.module.complete')).toHaveCount(0);
  await page.goto(`${OFF}/prep/system-design#practice`);
  await expect(page.locator('#q-4034 a.chip', { hasText: 'Consistent hashing' })).toContainText('✓');
  // Nothing about lessons was sent anywhere.
  const sent = await page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name).filter((u) => /lesson|progress/i.test(u) && !u.includes('/course/')));
  expect(sent).toEqual([]);
});

test('Foundations comes first; links work in both directions and the practice list is intact', async ({ page }) => {
  await open(page, '/prep/system-design');
  await expect(page.getByRole('button', { name: 'Foundations course' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'System Design Foundations' })).toBeVisible();
  await expect(page.locator('.qs')).toBeHidden();
  const order = await page.locator('.seg .btn').allTextContents();
  expect(order).toEqual(['Foundations course', 'Practice questions']);
  await page.getByRole('button', { name: 'Practice questions' }).click();
  await expect(page).toHaveURL(/#practice$/);
  await expect(page.locator('.qs > li')).toHaveCount(4);
  await expect(page.locator('#q-4036 .chips a.chip')).toHaveText(['Rate limiting', 'Walkthrough: a distributed rate limiter']);
  await expect(page.locator('#q-4038 a.chip[href^="/learn/"]')).toHaveCount(0); // a question with no lesson shows no chip
  await page.locator('#q-4036 a.chip', { hasText: 'Rate limiting' }).click();
  await expect(page).toHaveURL(/\/learn\/rate-limiting$/);
  await expect(page.locator('.related a', { hasText: 'Question 4036' })).toHaveAttribute('href', '/prep/system-design#q-4036');
  await page.locator('.related a', { hasText: 'Question 4036' }).click();
  await expect(page).toHaveURL(/\/prep\/system-design#q-4036$/);
  await expect(page.locator('#q-4036')).toBeInViewport();
  await page.goto(`${OFF}/prep/system-design`);
  await page.getByRole('link', { name: 'Caching', exact: true }).click();
  await expect(page).toHaveURL(/\/learn\/caching$/);
  await page.getByRole('link', { name: 'Foundations', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Foundations course' })).toHaveAttribute('aria-pressed', 'true');
});

test('the AI prep page is unchanged', async ({ page }) => {
  await open(page, '/prep/ai');
  await expect(page.getByRole('button', { name: 'Foundations course' })).toHaveCount(0);
  await expect(page.locator('.qs > li')).toHaveCount(2);
});

test('themes: lessons follow the light and dark theme and the toggle works', async ({ page }) => {
  await open(page, '/learn/caching');
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.emulateMedia({ colorScheme: 'light' });
  const light = await bg();
  await page.getByRole('button', { name: /Dark mode|Light mode/ }).click();
  const toggled = await bg();
  expect(toggled).not.toBe(light);
  const nodeFill = await page.locator('figure.diagram .viz-node').first().evaluate((n) => getComputedStyle(n).fill);
  expect(nodeFill).not.toBe('none');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await expect(page.locator('.scene-caption')).toBeVisible();
});

test('no sideways scroll and big enough targets at phone widths', async ({ browser }) => {
  for (const width of [320, 375, 390, 768]) {
    const context = await browser.newContext({ viewport: { width, height: 760 }, isMobile: width < 768, hasTouch: width < 768 });
    await context.route(/fonts.(googleapis|gstatic).com/, (route) => route.abort());
    await context.route('**/api/v1/prep/system-design*', (route) => route.fulfill({ json: { data: QUESTIONS, meta: { total: 4, questions: 4, topics: [], companies: [] } } }));
    const page = await context.newPage();
    for (const path of [...LESSONS.map((s) => `/learn/${s}`), '/prep/system-design#foundations']) {
      await page.goto(`${OFF}${path}`);
      await page.locator('.scene svg, .module').first().waitFor();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${path} at ${width}`).toBe(true);
      const small = await page.locator('.scene .btn, .progress-bar .btn, .seg .btn').evaluateAll((nodes) => nodes.filter((n) => { const r = n.getBoundingClientRect(); return r.width > 0 && (r.height < 32 || r.width < 32); }).map((n) => n.textContent));
      expect(small, `${path} at ${width}: targets under 32px`).toEqual([]);
    }
    await context.close();
  }
});

test('accessibility: no serious axe violations on a lesson or the Foundations list', async ({ page }) => {
  for (const path of ['/learn/rate-limiting', '/prep/system-design#foundations']) {
    await open(page, path);
    await page.locator('.scene svg, .module').first().waitFor();
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
    const blocking = violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    expect(blocking.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`), path).toEqual([]);
    if (violations.length) console.log(`[axe] ${path}: ${violations.map((v) => `${v.impact} ${v.id}`).join(', ')}`);
  }
});

test('reduced motion: autoplay is replaced by stepping', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  await context.route(/fonts.(googleapis|gstatic).com/, (route) => route.abort());
  const page = await context.newPage();
  await page.goto(`${OFF}/learn/caching`);
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeHidden();
  await expect(page.getByText('Autoplay is off')).toBeVisible();
  await page.getByRole('button', { name: 'Step', exact: true }).click();
  await expect(dd(page.locator('.scene'), 'Requests')).toHaveText('1');
  await context.close();
});

test('every one of the 77 lessons opens, shows a diagram, a quiz and its scenes without errors', async ({ page }) => {
  test.setTimeout(240000);
  const index = await (await page.request.get(`${OFF}/course/index.json`)).json();
  const slugs = index.modules.flatMap((m) => m.lessons.map((l) => l.slug));
  expect(slugs).toHaveLength(77);
  for (const slug of slugs) {
    const problems = await open(page, `/learn/${slug}`);
    await expect(page.getByRole('heading', { level: 1 }), slug).toBeVisible();
    await expect(page.locator('figure.diagram svg').first(), slug).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Check your understanding' }), slug).toBeVisible();
    const body = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
    expect(body.match(/.{25}(\*\*|`).{25}/g) ?? [], `${slug}: markdown marks left in the text`).toEqual([]);
    expect(problems, slug).toEqual([]);
  }
});

test('the other five simulations: each steps, runs its action and resets', async ({ page }) => {
  const cases = [['load-balancing', 'Load balancer'], ['replication', 'Replication'], ['sharding-and-partitioning', 'Sharding'], ['queues-vs-logs', 'queue'], ['partial-failure', 'failure']];
  for (const [slug] of cases) {
    const problems = await open(page, `/learn/${slug}`);
    const scene = page.locator('.scene').first();
    await expect(scene.locator('svg')).toBeVisible();
    const stats = () => scene.locator('.scene-stats').innerText();
    const before = await stats();
    await scene.getByRole('button', { name: 'Step', exact: true }).click();
    await scene.getByRole('button', { name: 'Step', exact: true }).click();
    await scene.getByRole('button', { name: 'Step', exact: true }).click();
    await expect.poll(stats, `${slug}: stepping changes the numbers`).not.toBe(before);
    const action = scene.locator('.scene-actions button, .scene-controls button').filter({ hasNotText: /^(Step|Play|Pause|Back|Reset)/ }).first();
    if (await action.count()) await action.click();
    await scene.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect.poll(stats, `${slug}: reset restores the start`).toBe(before);
    expect(problems, slug).toEqual([]);
  }
});

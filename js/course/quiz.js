// Knowledge check: one radio group per question, checked on demand, each answer comes with its explanation.
import { el } from '../common.js?v=15';
import { gradeQuiz, progress } from './progress.js';
import { inline } from './render.js';

export function renderQuiz(container, slug, quiz) {
  const answers = [];
  const form = el('form', 'quiz');
  form.noValidate = true;
  quiz.forEach((q, n) => {
    const set = el('fieldset', 'qz');
    set.append(inline(el('legend', 'qz-q'), `${n + 1}. ${q.q}`));
    q.choices.forEach((text, c) => {
      const id = `${slug}-q${n}-c${c}`;
      const label = el('label', 'qz-choice');
      label.htmlFor = id;
      const input = el('input');
      Object.assign(input, { type: 'radio', name: `${slug}-q${n}`, id, value: String(c) });
      input.addEventListener('change', () => { answers[n] = c; set.querySelector('.qz-why')?.remove(); set.classList.remove('right', 'wrong'); });
      label.append(input, inline(el('span'), text));
      set.append(label);
    });
    form.append(set);
  });
  const check = el('button', 'btn', 'Check my answers');
  check.type = 'submit';
  const result = el('p', 'qz-result');
  result.setAttribute('role', 'status');
  form.append(check, result);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (quiz.some((_, n) => answers[n] === undefined)) {
      result.textContent = 'Answer every question first.';
      return;
    }
    const { score, total, wrong } = gradeQuiz(quiz, answers);
    form.querySelectorAll('fieldset').forEach((set, n) => {
      set.querySelector('.qz-why')?.remove();
      set.classList.toggle('right', !wrong.includes(n));
      set.classList.toggle('wrong', wrong.includes(n));
      const verdict = wrong.includes(n) ? 'Not quite. ' : 'Correct. ';
      const why = el('p', 'qz-why');
      why.append(el('strong', null, verdict));
      inline(why, `${quiz[n].choices[quiz[n].answer] === undefined ? '' : `Answer: ${quiz[n].choices[quiz[n].answer]}. `}${quiz[n].why}`);
      set.append(why);
    });
    progress.saveQuiz(slug, score, total);
    result.textContent = `You scored ${score} of ${total}.${wrong.length ? ' Read the explanations, change your answers and check again.' : ' Nicely done.'}`;
    form.dispatchEvent(new CustomEvent('quiz-graded', { bubbles: true, detail: { score, total } }));
  });
  container.append(form);
}

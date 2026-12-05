import { $, api, el, errorMessage, initTheme, link, plural, showLoading, showStatus, track } from './common.js?v=15';
import { attachCompany, attachProgress } from './account.js?v=15';

const PAGE_SIZE = 20;
const slug = location.pathname.split('/')[2] ?? '';
const root = $('company');

const CATEGORIES = [
  { key: 'dsa', label: 'DSA' },
  { key: 'hld', label: 'HLD' },
  { key: 'ai', label: 'AI' },
  { key: 'behavioral', label: 'Behavioral' },
];
const WINDOWS = [['30d', 'Last 30 days'], ['3m', 'Last 3 months'], ['6m', 'Last 6 months'], ['all', 'All time']];
const DIFFICULTIES = [['', 'Any difficulty'], ['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']];

function field(labelText, options, value, onChange) {
  const wrapper = el('label', 'field', labelText);
  const select = el('select', 'select');
  for (const [optionValue, text] of options) {
    const option = el('option', null, text);
    option.value = optionValue;
    select.append(option);
  }
  select.value = value;
  select.addEventListener('change', () => onChange(select.value));
  wrapper.append(select);
  return wrapper;
}

function chips(items) {
  const row = el('div', 'chips');
  for (const item of items) row.append(el('span', 'chip', item));
  return row;
}

// Fetches page after page into a list that `build` creates on the first rows.
function pager(host, { fetchPage, build, emptyText, onMeta }) {
  const view = el('div');
  const status = el('div');
  const more = el('button', 'btn', 'Load more');
  more.type = 'button';
  more.hidden = true;
  host.replaceChildren(view, status, more);
  let page = 0;
  let loaded = 0;
  let run = 0;
  let append = null;

  async function next() {
    const mine = run;
    more.disabled = true;
    showLoading(status, 'Loading…');
    try {
      const result = await fetchPage(page + 1);
      if (mine !== run) return;
      page += 1;
      status.replaceChildren();
      if (!append && !result.data.length) {
        showStatus(status, emptyText);
        more.hidden = true;
        onMeta?.(result.meta, 0);
        return;
      }
      append ??= build(view);
      append(result.data);
      loaded += result.data.length;
      onMeta?.(result.meta, loaded);
      more.textContent = 'Load more';
      more.hidden = loaded >= result.meta.total;
    } catch (error) {
      if (mine !== run) return;
      showStatus(status, errorMessage(error));
      more.textContent = 'Try again';
      more.hidden = false;
    } finally {
      if (mine === run) more.disabled = false;
    }
  }

  more.addEventListener('click', next);
  return {
    restart() {
      run += 1;
      page = 0;
      loaded = 0;
      append = null;
      view.replaceChildren();
      more.hidden = true;
      next();
    },
  };
}

function dsaPanel(host) {
  const filters = { time_window: '6m', difficulty: '' };
  const note = el('p', 'note');
  const count = el('p', 'muted mono');
  const results = el('div');
  note.hidden = true;
  const windowLabel = () => WINDOWS.find(([value]) => value === filters.time_window)[1].toLowerCase();

  const list = pager(results, {
    fetchPage: (page) => api(`companies/${encodeURIComponent(slug)}/dsa`, { ...filters, page, limit: PAGE_SIZE }),
    emptyText: 'No problems match these filters.',
    build(view) {
      const wrap = el('div', 'table-wrap');
      const table = el('table');
      const head = el('tr');
      for (const name of ['Problem', 'Difficulty', 'Topics']) head.append(el('th', null, name));
      const statusHead = el('th', 'status-col', 'Status'); // shown only once the progress control is placed (sign-in on)
      statusHead.hidden = true;
      head.append(statusHead);
      const body = el('tbody');
      table.append(el('thead'), body);
      table.tHead.append(head);
      wrap.append(table);
      view.append(wrap);
      return (rows) => {
        for (const row of rows) {
          const tr = el('tr');
          const title = el('td');
          title.append(link(row.url, row.title));
          const status = el('td', 'status-col');
          status.hidden = true;
          attachProgress(tr, { type: 'company_dsa', id: row.id, title: row.title }, (node) => { status.append(node); status.hidden = false; statusHead.hidden = false; });
          tr.append(title, el('td', row.difficulty ?? '', row.difficulty ?? '—'));
          const topics = el('td');
          topics.append(chips(row.topics));
          tr.append(topics, status);
          body.append(tr);
        }
      };
    },
    onMeta(meta, loaded) {
      note.hidden = !meta.fallback;
      note.textContent = meta.fallback ? `Fewer than 5 problems in the ${windowLabel()}, so these are all-time results.` : '';
      count.textContent = meta.total ? `Showing ${loaded} of ${meta.total}` : '';
    },
  });

  const controls = el('div', 'controls');
  controls.append(
    field('Time window', WINDOWS, filters.time_window, (value) => { filters.time_window = value; list.restart(); }),
    field('Difficulty', DIFFICULTIES, filters.difficulty, (value) => { filters.difficulty = value; list.restart(); }),
  );
  host.replaceChildren(controls, note, count, results);
  list.restart();
}

function hldPanel(host) {
  pager(host, {
    fetchPage: (page) => api(`companies/${encodeURIComponent(slug)}/hld`, { page, limit: PAGE_SIZE }),
    emptyText: 'No system design questions yet.',
    build(view) {
      const ul = el('ul', 'qs');
      view.append(ul);
      return (rows) => {
        for (const row of rows) {
          const li = el('li');
          li.append(el('strong', null, row.title));
          if (row.summary) li.append(el('p', 'muted qsum', row.summary));
          // Our own collected links come first; the older matched solutions are only a fallback.
          const found = row.links.length ? row.links.map((l) => ({ url: l.url, title: l.label })) : row.solutions;
          const solutions = el('div', 'chips');
          if (found.length) {
            solutions.append(el('span', 'mono muted', 'Solutions'));
            for (const s of found) solutions.append(link(s.url, s.title, 'chip'));
          } else {
            solutions.append(el('span', 'mono muted', 'No solution links yet'));
          }
          li.append(solutions);
          attachProgress(li, { type: 'system_design', id: row.id, title: row.title }, (node) => li.append(node));
          ul.append(li);
        }
      };
    },
  }).restart();
}

function aiPanel(host) {
  pager(host, {
    fetchPage: (page) => api(`companies/${encodeURIComponent(slug)}/ai`, { page, limit: PAGE_SIZE }),
    emptyText: 'No AI questions yet.',
    build(view) {
      const ul = el('ul', 'qs');
      view.append(ul);
      return (rows) => {
        for (const row of rows) {
          const li = el('li');
          if (row.has_answer) {
            // Our written answer, not the original source page.
            const anchor = el('a', null, row.title);
            anchor.href = `/q/${row.id}`;
            li.append(anchor, el('span', 'badge', 'Answer'));
          } else {
            li.append(el('span', null, row.title));
            const more = el('div', 'chips');
            more.append(el('span', 'muted small', 'No written answer yet'));
            if (row.url) more.append(link(row.url, 'Original question', 'chip'));
            li.append(more);
          }
          if (row.topics.length) li.append(chips(row.topics));
          attachProgress(li, { type: 'ai', id: row.id, title: row.title }, (node) => li.append(node));
          ul.append(li);
        }
      };
    },
  }).restart();
}

async function behavioralPanel(host) {
  showLoading(host, 'Loading…');
  try {
    const { data } = await api(`companies/${encodeURIComponent(slug)}/behavioral`);
    if (!data.values.length && !data.topics.length) {
      showStatus(host, 'No behavioral data yet.');
      return;
    }
    const parts = [];
    if (data.values.length) {
      const ul = el('ul', 'qs');
      for (const value of data.values) {
        const li = el('li');
        li.append(el('strong', null, value.name));
        if (value.blurb) li.append(el('span', 'muted', value.blurb));
        if (value.official_source_url) li.append(link(value.official_source_url, 'Official source', 'chip'));
        ul.append(li);
      }
      parts.push(el('h2', null, 'Company values'), ul);
    }
    if (data.topics.length) {
      const cards = el('div', 'cards');
      for (const topic of data.topics) {
        const card = el('div', 'topic');
        card.append(el('strong', null, topic.name));
        if (topic.question_types) card.append(el('span', 'muted', topic.question_types));
        if (topic.typical_round && topic.typical_round !== 'unknown') card.append(el('span', 'mono muted', topic.typical_round));
        cards.append(card);
      }
      parts.push(el('h2', null, 'Common topics'), cards);
    }
    host.replaceChildren(...parts);
  } catch (error) {
    showStatus(host, errorMessage(error), () => behavioralPanel(host));
  }
}

const PANELS = { dsa: dsaPanel, hld: hldPanel, ai: aiPanel, behavioral: behavioralPanel };

// The summary, numbered rounds, other steps, notes and sources of one profile (the default one or one role's).
function profileBody(profile) {
  const body = el('div', 'profile-body');
  if (profile.summary) body.append(el('p', null, profile.summary));
  if (profile.rounds.length) {
    const steps = el('ol', 'steps');
    for (const round of profile.rounds) {
      const li = el('li');
      if (round.stage) li.append(el('strong', null, `${round.stage}: `));
      li.append(document.createTextNode(round.text));
      steps.append(li);
    }
    body.append(steps);
  }
  if (profile.other_steps.length) {
    const other = el('ul', 'steps');
    for (const step of profile.other_steps) other.append(el('li', null, step));
    body.append(el('strong', null, 'Other steps'), other);
  }
  if (profile.notes) body.append(el('p', 'muted', profile.notes));
  const foot = el('div', 'chips');
  foot.append(el('span', 'mono muted', `Last checked ${profile.last_reviewed}`));
  profile.source_urls.forEach((url, i) => foot.append(link(url, `Source ${i + 1}`, 'chip')));
  body.append(foot);
  return body;
}

const DEFAULT_ROLE = 'Software engineer';

// One tab per role that has data: the default profile first (labelled for software engineers), then each role the API returns.
// With a single profile there is no tab bar, so a company without role data looks exactly as before.
function profileCard(profile, roleProfiles = []) {
  const card = el('section', 'card');
  const heading = el('h2', null, 'Interview rounds');
  const tabs = [...(profile ? [{ label: DEFAULT_ROLE, profile }] : []), ...roleProfiles.map((r) => ({ label: r.role, profile: r }))];
  if (!tabs.length) {
    card.append(heading, el('p', 'muted', 'No rounds summary yet.'));
    return card;
  }
  card.append(heading);
  if (tabs.length === 1) {
    card.append(profileBody(tabs[0].profile));
    return card;
  }
  const bar = el('div', 'role-tabs');
  bar.setAttribute('role', 'tablist');
  bar.setAttribute('aria-label', 'Interview rounds by role');
  const panel = el('div', 'role-panel');
  panel.setAttribute('role', 'tabpanel');
  const buttons = tabs.map((tab, i) => {
    const button = el('button', 'role-tab', tab.label);
    button.type = 'button';
    button.id = `role-tab-${i}`;
    button.setAttribute('role', 'tab');
    return button;
  });
  const select = (index, focus = false) => {
    buttons.forEach((button, i) => {
      button.setAttribute('aria-selected', String(i === index));
      button.tabIndex = i === index ? 0 : -1;
    });
    panel.setAttribute('aria-labelledby', buttons[index].id);
    panel.replaceChildren(profileBody(tabs[index].profile));
    if (focus) buttons[index].focus();
  };
  buttons.forEach((button, i) => {
    button.addEventListener('click', () => select(i));
    button.addEventListener('keydown', (event) => {
      const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: buttons.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      select((next + buttons.length) % buttons.length, true);
    });
  });
  bar.append(...buttons);
  card.append(bar, panel);
  select(0);
  return card;
}

const MIX_WINDOWS = [['6m', 'Last 6 months'], ['all', 'All time']];

// What this company's reported coding questions are like: difficulty split and most common topics. Counted from the questions listed
// below, so it says nothing about which interview round a question came up in.
function mixCard(mix) {
  if (!mix) return null;
  const options = MIX_WINDOWS.filter(([key]) => mix.windows[key]);
  if (!options.length) return null;
  const card = el('section', 'card');
  const body = el('div', 'mix-body');
  const buttons = el('div', 'chips');
  const paint = (key) => {
    const w = mix.windows[key];
    const rows = el('div', 'mix-rows');
    for (const [level, label] of [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']]) {
      const row = el('div', 'mix-row');
      const bar = el('progress', `mix-bar ${level}`);
      bar.max = w.total;
      bar.value = w[level];
      bar.setAttribute('aria-label', `${label}: ${w[level]} of ${w.total} questions`);
      row.append(el('span', 'mix-label', label), bar, el('span', 'mono muted', `${w[level]} (${Math.round((100 * w[level]) / w.total)}%)`));
      rows.append(row);
    }
    const topics = el('div', 'chips');
    for (const t of w.topics) topics.append(el('span', 'chip', `${t.name} ${t.n}`));
    body.replaceChildren(el('p', 'muted', `${w.total} coding questions reported`), rows, el('strong', null, 'Most common topics'), topics);
    for (const b of buttons.children) b.setAttribute('aria-pressed', String(b.dataset.key === key));
  };
  for (const [key, label] of options) {
    const b = el('button', 'btn small', label);
    b.type = 'button';
    b.dataset.key = key;
    b.addEventListener('click', () => paint(key));
    buttons.append(b);
  }
  card.append(el('h2', null, 'Question mix'), buttons, body);
  paint(options[0][0]);
  return card;
}

function render(company) {
  document.title = `${company.name} · InterviewSyntax`;
  const back = el('a', 'back', '← All companies');
  back.href = '/';
  const heading = el('h1', null, company.name);
  root.replaceChildren(back, heading, profileCard(company.profile, company.role_profiles ?? []), ...[mixCard(company.mix)].filter(Boolean));
  attachCompany(heading, { slug, name: company.name }, (node) => heading.after(node));

  const available = CATEGORIES.filter((c) => company.categories[c.key] > 0);
  const card = el('section', 'card');
  if (!available.length) {
    card.append(el('p', 'muted', 'No questions for this company yet.'));
    root.append(card);
    return;
  }
  const panel = el('div');
  const options = available.map((c) => [c.key, `${c.label} (${company.categories[c.key]})`]);
  const initial = available.find((c) => c.key === location.hash.slice(1))?.key ?? available[0].key;
  const show = (key) => {
    history.replaceState(null, '', `#${key}`);
    track({ kind: 'query', company: slug, category: key });
    PANELS[key](panel);
  };
  card.append(field('Category', options, initial, show), panel);
  root.append(card);
  track({ kind: 'query', company: slug, category: initial });
  PANELS[initial](panel);
}

async function load() {
  showLoading(root, 'Loading…');
  try {
    const { data } = await api(`companies/${encodeURIComponent(slug)}`);
    track({ kind: 'view', page: 'company', company: slug });
    render(data);
  } catch (error) {
    const back = el('a', 'back', '← All companies');
    back.href = '/';
    const message = el('div');
    showStatus(message, errorMessage(error), error.status === 404 ? undefined : load);
    root.replaceChildren(back, message);
  }
}

initTheme();
if (/^[a-z0-9-]+$/.test(slug)) {
  load();
} else {
  showStatus(root, 'Not found.');
}

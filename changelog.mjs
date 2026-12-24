// Shows the version number and what changed in each one. CHANGELOG.md is the only source for both.

export function parseChangelog(text) {
  const releases = [];
  let release = null, group = null;
  for (const line of String(text).split(/\r?\n/)) {
    const heading = line.match(/^## \[([^\]]+)\](?: - (\d{4}-\d{2}-\d{2}))?/);
    if (heading) {
      release = { version: heading[1], date: heading[2] || '', groups: [] };
      group = null;
      if (/^\d+\.\d+\.\d+$/.test(release.version)) releases.push(release);
    } else if (release && line.startsWith('### ')) release.groups.push(group = { name: line.slice(4).trim(), items: [] });
    else if (group && line.startsWith('- ')) group.items.push(line.slice(2).trim());
  }
  return releases;
}

const make = (tag, text = '', className = '') => Object.assign(document.createElement(tag), { textContent: text, className });

function showDate(date) {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

function openChangelog(releases) {
  document.querySelectorAll('.modal-backdrop').forEach(item => item.remove());
  const before = document.activeElement;
  const modal = make('div', '', 'modal-backdrop'), card = make('section', '', 'settings-card changelog-card');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-labelledby', 'changelogTitle');
  const title = make('h2', 'What’s new in WordSifter');
  title.id = 'changelogTitle';
  const list = make('div', '', 'changelog-list');
  list.tabIndex = 0;
  releases.forEach((release, index) => {
    const entry = make('article');
    entry.append(make('h3', `Version ${release.version}${index ? '' : ' (this version)'}`), make('time', showDate(release.date)));
    for (const group of release.groups) {
      const items = make('ul');
      items.append(...group.items.map(item => make('li', item)));
      entry.append(make('h4', group.name), items);
    }
    list.append(entry);
  });
  const actions = make('div', '', 'settings-actions'), close = make('button', 'Close', 'btn');
  close.type = 'button';
  actions.append(close);
  card.append(title, list, actions);
  modal.append(card);
  document.body.append(modal);
  const finish = () => { modal.remove(); before?.focus?.({ preventScroll: true }); };
  close.onclick = finish;
  modal.addEventListener('mousedown', event => { if (event.target === modal) finish(); });
  modal.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); finish(); } });
  close.focus();
}

export async function startChangelog({ badge, menuItem }) {
  const response = await fetch('./CHANGELOG.md');
  if (!response.ok) throw new Error('The changelog is missing');
  const releases = parseChangelog(await response.text());
  if (!releases.length) throw new Error('The changelog has no versions');
  const { version } = releases[0];
  badge.textContent = `v${version}`;
  badge.setAttribute('aria-label', `WordSifter version ${version}. See what’s new`);
  menuItem.textContent = `What’s new · v${version}`;
  for (const button of [badge, menuItem]) {
    button.hidden = false;
    button.onclick = () => openChangelog(releases);
  }
}

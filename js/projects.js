// Projects screen: all saved projects as cards. Open, create, rename,
// duplicate and delete.
import { el, button, icon, openModal, showMenu } from './util.js';

function ago(t) {
  if (!t) return '';
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(t).toLocaleDateString();
}

// Small dialog that asks for a line of text. Resolves to the text or null.
export function askText(title, value, okLabel = 'OK') {
  return new Promise((resolve) => {
    let done = false;
    const input = el('input', { type: 'text', class: 'text-input', value });
    const finish = (v) => {
      if (done) return;
      done = true;
      m.close();
      resolve(v);
    };
    const m = openModal(
      [
        el('div', { class: 'modal-head' }, el('h2', {}, title)),
        input,
        el('div', { class: 'modal-actions' },
          button({ label: 'Cancel', cls: 'ghost', onClick: () => finish(null) }),
          button({ label: okLabel, cls: 'primary', onClick: () => finish(input.value.trim() || null) })),
      ],
      { cls: 'ask-modal', onClose: () => finish(null) },
    );
    m.onEnter = () => finish(input.value.trim() || null);
    setTimeout(() => { input.focus(); input.select(); });
  });
}

export function confirmBox(title, text, okLabel = 'Delete') {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      m.close();
      resolve(v);
    };
    const m = openModal(
      [
        el('div', { class: 'modal-head' }, el('h2', {}, title)),
        el('p', { class: 'muted' }, text),
        el('div', { class: 'modal-actions' },
          button({ label: 'Cancel', cls: 'ghost', onClick: () => finish(false) }),
          button({ label: okLabel, cls: 'primary danger-fill', onClick: () => finish(true) })),
      ],
      { cls: 'ask-modal', onClose: () => finish(false) },
    );
  });
}

export function openProjects(app) {
  const grid = el('div', { class: 'proj-grid' });
  const m = openModal(
    [
      el('div', { class: 'modal-head' }, el('h2', {}, 'Projects'), el('div', { class: 'spacer' }),
        button({ icon: 'close', cls: 'ghost icon-only', title: 'Close', onClick: () => m.close() })),
      el('div', { class: 'proj-scroll' }, grid),
    ],
    { cls: 'projects-modal' },
  );

  function render() {
    grid.innerHTML = '';
    grid.append(
      el('button', { class: 'proj-card proj-new', onclick: () => { m.close(); app.newProject(); } },
        el('div', { class: 'proj-thumb' }, icon('plus')),
        el('div', { class: 'proj-name' }, 'New Project')),
    );
    const list = [...app.index.projects].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    for (const pr of list) {
      const more = el('button', { class: 'proj-more', title: 'More' }, icon('more'));
      more.addEventListener('click', (e) => {
        e.stopPropagation();
        showMenu(more, [
          { label: 'Rename…', icon: 'newDoc', action: async () => { const n = await askText('Rename Project', pr.name, 'Rename'); if (n) { await app.renameProject(pr.id, n); render(); } } },
          { label: 'Duplicate', icon: 'copy', action: async () => { await app.duplicateProject(pr.id); render(); } },
          '-',
          { label: 'Delete…', icon: 'trash', danger: true, action: async () => {
            if (await confirmBox('Delete project?', `"${pr.name}" will be deleted. This can't be undone.`)) { await app.deleteProject(pr.id); render(); }
          } },
        ]);
      });
      const card = el('div', { class: 'proj-card' + (pr.id === (app.projectId || app.index.lastOpenId) ? ' current' : ''), role: 'button', tabindex: 0 },
        el('div', { class: 'proj-thumb' }, pr.thumb ? el('img', { src: pr.thumb, alt: '' }) : el('span', { class: 'proj-empty' })),
        el('div', { class: 'proj-info' },
          el('div', { class: 'proj-name', title: pr.name }, pr.name),
          el('small', {}, `${pr.slides || 1} slide${(pr.slides || 1) > 1 ? 's' : ''} · ${pr.ratio || ''} · ${ago(pr.updatedAt)}`)),
        more,
      );
      card.addEventListener('click', async () => {
        m.close();
        if (pr.id !== app.projectId) await app.openProject(pr.id);
      });
      grid.append(card);
    }
  }
  render();
  return m;
}

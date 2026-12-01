// Saved projects and their original photos.
//   index   = { lastOpenId, projects: [{ id, name, updatedAt, ratio, slides, thumb }] }
//   project = the project JSON (see state.js)
// Mac app: files in ~/Library/Application Support/Gridly via the Swift bridge
//   projects/index.json, projects/<id>.json, images/<id>
// Browser: IndexedDB ('kv' store: index, project:<id>; 'images' store).
import { isMacApp, native, blobToBase64 } from './platform.js';

export function createStorage() {
  return isMacApp ? nativeStore() : idbStore();
}

const parse = (t) => {
  try {
    return t ? JSON.parse(t) : null;
  } catch {
    return null;
  }
};

function nativeStore() {
  // null = the file does not exist; any other failure throws, so callers
  // never mistake a read error for "no saved data" and overwrite it
  const read = async (path) => {
    const r = await fetch('/_store/' + path, { cache: 'no-store' });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Could not read ${path} (${r.status})`);
    return r.text();
  };
  const write = (path, text) => native('writeText', { path, text });
  const remove = (path) => native('deletePath', { path });
  return {
    loadIndex: async () => parse(await read('projects/index.json')),
    saveIndex: (idx) => write('projects/index.json', JSON.stringify(idx)),
    loadProject: async (id) => parse(await read(`projects/${id}.json`)),
    saveProject: (id, json) => write(`projects/${id}.json`, json),
    // deleted projects go to projects/trash/ so they can still be recovered
    async deleteProject(id) {
      const t = await read(`projects/${id}.json`);
      if (t) await write(`projects/trash/${id}.json`, t);
      await remove(`projects/${id}.json`);
    },
    loadTrashed: async (id) => parse(await read(`projects/trash/${id}.json`)),
    // the single autosave file used before projects existed
    loadLegacy: async () => parse(await read('project.json')),
    deleteLegacy: () => remove('project.json'),
    saveImage: async (id, blob) => native('saveImage', { id, base64: await blobToBase64(blob) }),
    async loadImage(id) {
      const r = await fetch('/_store/images/' + encodeURIComponent(id), { cache: 'no-store' });
      return r.ok ? new Blob([await r.arrayBuffer()]) : null;
    },
    listImages: () => native('listImages'),
    deleteImage: (id) => native('deleteImage', { id }),
    setTitle: (title) => native('setTitle', { title }),
  };
}

function idbStore() {
  const dbp = new Promise((res, rej) => {
    const r = indexedDB.open('seamless', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('kv');
      r.result.createObjectStore('images');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const tx = async (store, mode, fn) => {
    const db = await dbp;
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => res(req ? req.result : undefined);
      t.onerror = () => rej(t.error);
    });
  };
  const get = (k) => tx('kv', 'readonly', (st) => st.get(k));
  const put = (k, v) => tx('kv', 'readwrite', (st) => st.put(v, k));
  const del = (k) => tx('kv', 'readwrite', (st) => st.delete(k));
  return {
    loadIndex: async () => parse(await get('index')),
    saveIndex: (idx) => put('index', JSON.stringify(idx)),
    loadProject: async (id) => parse(await get('project:' + id)),
    saveProject: (id, json) => put('project:' + id, json),
    async deleteProject(id) {
      const t = await get('project:' + id);
      if (t) await put('trash:' + id, t);
      await del('project:' + id);
    },
    loadTrashed: async (id) => parse(await get('trash:' + id)),
    loadLegacy: async () => parse(await get('project')),
    deleteLegacy: () => del('project'),
    saveImage: (id, blob) => tx('images', 'readwrite', (st) => st.put(blob, id)),
    loadImage: (id) => tx('images', 'readonly', (st) => st.get(id)),
    listImages: () => tx('images', 'readonly', (st) => st.getAllKeys()),
    deleteImage: (id) => tx('images', 'readwrite', (st) => st.delete(id)),
    setTitle: (title) => { document.title = title; },
  };
}

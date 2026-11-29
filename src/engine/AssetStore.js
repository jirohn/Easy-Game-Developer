// Almacén de archivos binarios (modelos FBX/GLB, animaciones): memoria + IndexedDB + disco (Electron)
const mem = new Map();
let dbPromise = null;

function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      try {
        const r = indexedDB.open('egd-assets', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('a');
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      } catch (e) { reject(e); }
    });
  }
  return dbPromise;
}

const idb = async (mode, fn) => {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction('a', mode);
    const req = fn(tx.objectStore('a'));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  });
};

export const AssetStore = {
  // En Electron: async (id, meta) => ArrayBuffer leído junto al proyecto
  resolver: null,

  has(id) { return mem.has(id); },

  async put(id, buffer) {
    mem.set(id, buffer);
    try { await idb('readwrite', (s) => s.put(buffer, id)); } catch { /* sin IndexedDB: solo memoria */ }
  },

  async get(id, meta) {
    if (mem.has(id)) return mem.get(id);
    try {
      const b = await idb('readonly', (s) => s.get(id));
      if (b) { mem.set(id, b); return b; }
    } catch { /* sigue */ }
    if (this.resolver) {
      const b = await this.resolver(id, meta);
      if (b) { await this.put(id, b); return b; }
    }
    throw new Error('No se encuentra el archivo del modelo: ' + (meta?.name || id));
  },

  async remove(id) {
    mem.delete(id);
    try { await idb('readwrite', (s) => s.delete(id)); } catch { /* nada */ }
  },
};

export function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}

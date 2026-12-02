// Puente seguro entre la interfaz y el sistema de archivos
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('egd', {
  saveProject: (json, filePath, maps, assets, extra = {}) => ipcRenderer.invoke('project:save', { json, filePath, maps, assets, ...extra }),
  projects: {
    list: () => ipcRenderer.invoke('projects:list'),
    read: (file) => ipcRenderer.invoke('projects:read', file),
    import: () => ipcRenderer.invoke('projects:import'),
    folder: () => ipcRenderer.invoke('projects:folder'),
    forget: (file) => ipcRenderer.invoke('projects:forget', file),
  },
  backups: {
    list: (file) => ipcRenderer.invoke('backups:list', file),
    read: (file) => ipcRenderer.invoke('backups:read', file),
    folder: (file) => ipcRenderer.invoke('backups:folder', file),
  },
  // actualizaciones (GitHub Releases)
  update: {
    check: () => ipcRenderer.invoke('update:check'),
    state: () => ipcRenderer.invoke('update:state'),
    download: () => ipcRenderer.invoke('update:download'),
    prepare: () => ipcRenderer.invoke('update:prepare'),
    install: () => ipcRenderer.invoke('update:install'),
    open: () => ipcRenderer.invoke('update:open'),
    onStatus: (cb) => { const fn = (_e, d) => cb(d); ipcRenderer.on('update:status', fn); return () => ipcRenderer.removeListener('update:status', fn); },
  },
  // cerrar la app: la interfaz pregunta si hay cambios sin guardar
  app: {
    onCloseRequest: (cb) => { const fn = () => cb(); ipcRenderer.on('app:close-request', fn); return () => ipcRenderer.removeListener('app:close-request', fn); },
    close: (ok) => ipcRenderer.invoke('app:close', ok),
  },
  openProject: () => ipcRenderer.invoke('project:open'),
  readAsset: (projectFile, rel) => ipcRenderer.invoke('asset:read', { projectFile, rel }),
  downloadAsset: (url) => ipcRenderer.invoke('asset:download', url),
  saveAsset: (payload) => ipcRenderer.invoke('asset:saveAs', payload),
  saveAssets: (files) => ipcRenderer.invoke('asset:saveMany', files),
  searchModels: (query, opts) => ipcRenderer.invoke('model:search', { query, opts }),
  searchSounds: (query, opts) => ipcRenderer.invoke('sound:search', { query, opts }),
  downloadSound: (url) => ipcRenderer.invoke('sound:download', url),
  saveMap: (json, name) => ipcRenderer.invoke('map:save', { json, name }),
  openMap: () => ipcRenderer.invoke('map:open'),
  exportGame: (json, name, assets, branding) => ipcRenderer.invoke('project:export', { json, name, assets, branding }),
  voiceTTS: (req) => ipcRenderer.invoke('voice:tts', req),
  voiceList: (req) => ipcRenderer.invoke('voice:voices', req),
  audioSfx: (req) => ipcRenderer.invoke('audio:sfx', req),
  audioMusic: (req) => ipcRenderer.invoke('audio:music', req),
  onAudioProgress: (cb) => { const fn = (_e, d) => cb(d); ipcRenderer.on('audio:progress', fn); return () => ipcRenderer.removeListener('audio:progress', fn); },
  aiChat: (payload) => ipcRenderer.invoke('ai:chat', payload),
  aiModels: (payload) => ipcRenderer.invoke('ai:models', payload),
  aiCatalog: (payload) => ipcRenderer.invoke('ai:catalog', payload || {}),
  aiCancel: (id) => ipcRenderer.invoke('ai:cancel', id),
  onAIProgress: (cb) => { const fn = (_e, d) => cb(d); ipcRenderer.on('ai:progress', fn); return () => ipcRenderer.removeListener('ai:progress', fn); },
  github: {
    user: (token) => ipcRenderer.invoke('github:user', { token }),
    push: (payload) => ipcRenderer.invoke('github:push', payload),
    status: (payload) => ipcRenderer.invoke('github:status', payload),
    onProgress: (cb) => {
      const fn = (_e, msg) => cb(msg);
      ipcRenderer.on('github:progress', fn);
      return () => ipcRenderer.removeListener('github:progress', fn);
    },
  },
  openExternal: (url) => ipcRenderer.invoke('shell:open', url),
  onOpenPath: (cb) => { const fn = (_e, file) => cb(file); ipcRenderer.on('project:open-path', fn); return () => ipcRenderer.removeListener('project:open-path', fn); },
  // 🧍 Mixamo dentro de EGD (sesión propia del usuario): las descargas llegan a la biblioteca de animaciones
  mixamo: {
    open: () => ipcRenderer.invoke('mixamo:open'),
    onFile: (cb) => { const fn = (_e, f) => cb(f); ipcRenderer.on('mixamo:file', fn); return () => ipcRenderer.removeListener('mixamo:file', fn); },
  },
  launcher: {
    choose: (choice) => ipcRenderer.invoke('launcher:choose', choice),
    consume: () => ipcRenderer.invoke('launcher:consume'),
    ready: () => ipcRenderer.invoke('launcher:ready'),
    about: () => ipcRenderer.invoke('launcher:about'),
    onOpen: (cb) => { const fn = () => cb(); ipcRenderer.on('launcher:open', fn); return () => ipcRenderer.removeListener('launcher:open', fn); },
    onChoice: (cb) => { const fn = (_e, choice) => cb(choice); ipcRenderer.on('launcher:choice', fn); return () => ipcRenderer.removeListener('launcher:choice', fn); },
  },
  // galería compartida entre proyectos (personajes, vehículos, objetos, modelos…)
  gallery: {
    list: () => ipcRenderer.invoke('gallery:list'),
    get: (gid) => ipcRenderer.invoke('gallery:get', gid),
    put: (entry, assets) => ipcRenderer.invoke('gallery:put', { entry, assets }),
    hasAssets: (list) => ipcRenderer.invoke('gallery:hasAssets', list),
    asset: (id, ext) => ipcRenderer.invoke('gallery:asset', { id, ext }),
    remove: (gid) => ipcRenderer.invoke('gallery:delete', gid),
    folder: () => ipcRenderer.invoke('gallery:folder'),
  },
});

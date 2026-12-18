'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// Tutto ciò che l'interfaccia React può chiedere al sistema passa da qui.
contextBridge.exposeInMainWorld('fidati', {
  listDisks: () => ipcRenderer.invoke('fidati:disks'),
  info: () => ipcRenderer.invoke('fidati:info'),
  listUnmounted: () => ipcRenderer.invoke('fidati:unmounted'),
  mountReadOnly: (id) => ipcRenderer.invoke('fidati:mount-readonly', id),
  listFolders: (diskId) => ipcRenderer.invoke('fidati:folders', diskId),
  setExcluded: (diskId, folder, excluded) => ipcRenderer.invoke('fidati:set-excluded', diskId, folder, excluded),
  pickExcluded: (diskId) => ipcRenderer.invoke('fidati:pick-excluded', diskId),
  scan: (diskId) => ipcRenderer.invoke('fidati:scan', diskId),
  remove: (ids) => ipcRenderer.invoke('fidati:remove', ids),
  reveal: (id) => ipcRenderer.invoke('fidati:reveal', id),
  adobeRunning: () => ipcRenderer.invoke('fidati:adobe-running'),
  openPrivacy: () => ipcRenderer.invoke('fidati:open-privacy'),
  checkUpdate: () => ipcRenderer.invoke('fidati:update-check'),
  installUpdate: () => ipcRenderer.invoke('fidati:update-install'),
  onUpdateProgress: (cb) => {
    const fn = (_e, p) => cb(p);
    ipcRenderer.on('fidati:update-progress', fn);
    return () => ipcRenderer.removeListener('fidati:update-progress', fn);
  },
  // Riorganizza
  orgOptions: (diskId) => ipcRenderer.invoke('org:options', diskId),
  orgSetOptions: (opts) => ipcRenderer.invoke('org:set-options', opts),
  orgPickSource: (diskId) => ipcRenderer.invoke('org:pick-source', diskId),
  orgPickDest: (diskId) => ipcRenderer.invoke('org:pick-dest', diskId),
  orgAnalyze: (diskId, source) => ipcRenderer.invoke('org:analyze', diskId, source),
  orgPreview: (id, client, series, project) => ipcRenderer.invoke('org:preview', id, client, series, project),
  orgApply: (jobs) => ipcRenderer.invoke('org:apply', jobs),
  orgReveal: (p) => ipcRenderer.invoke('org:reveal', p),
  onOrgProgress: (cb) => {
    const fn = (_e, p) => cb(p);
    ipcRenderer.on('org:progress', fn);
    return () => ipcRenderer.removeListener('org:progress', fn);
  },
  // Rubrica
  rubList: () => ipcRenderer.invoke('rub:list'),
  rubPut: (voce) => ipcRenderer.invoke('rub:put', voce),
  rubRemove: (id) => ipcRenderer.invoke('rub:remove', id),
  // Cronologia
  logList: () => ipcRenderer.invoke('log:list'),
  logRestore: (kind, ids, force) => ipcRenderer.invoke('log:restore', kind, ids, force),
  logForget: (kind, sessionId) => ipcRenderer.invoke('log:forget', kind, sessionId),
  logReveal: (kind, entryId) => ipcRenderer.invoke('log:reveal', kind, entryId),
  transfer: {
    pick: (which, diskId) => ipcRenderer.invoke('transfer:pick', which, diskId),
    analyze: () => ipcRenderer.invoke('transfer:analyze'),
    plan: (depth, roles) => ipcRenderer.invoke('transfer:plan', depth, roles),
    chooseDest: (id) => ipcRenderer.invoke('transfer:choose-dest', id),
    useSuggestion: (id, index) => ipcRenderer.invoke('transfer:use-suggestion', id, index),
    resetDest: (id) => ipcRenderer.invoke('transfer:reset-dest', id),
    run: (ids) => ipcRenderer.invoke('transfer:run', ids),
    stop: () => ipcRenderer.invoke('transfer:stop'),
    reveal: (id, side) => ipcRenderer.invoke('transfer:reveal', id, side),
    onProgress: (cb) => {
      const fn = (_e, p) => cb(p);
      ipcRenderer.on('fidati:transfer-progress', fn);
      return () => ipcRenderer.removeListener('fidati:transfer-progress', fn);
    },
  },
  lockup: {
    config: () => ipcRenderer.invoke('lockup:config'),
    setConfig: (cfg) => ipcRenderer.invoke('lockup:set-config', cfg),
    pickFolder: () => ipcRenderer.invoke('lockup:pick-folder'),
    clients: () => ipcRenderer.invoke('lockup:clients'),
    createClient: (name) => ipcRenderer.invoke('lockup:create-client', name),
    createProject: (c, name) => ipcRenderer.invoke('lockup:create-project', c, name),
    project: (c, p) => ipcRenderer.invoke('lockup:project', c, p),
    updateProject: (c, p, patch) => ipcRenderer.invoke('lockup:update-project', c, p, patch),
    pickAsset: (c, p, kind) => ipcRenderer.invoke('lockup:pick-asset', c, p, kind),
    asset: (c, p, kind, id) => ipcRenderer.invoke('lockup:asset', c, p, kind, id),
    fontInfo: (c, p) => ipcRenderer.invoke('lockup:font-info', c, p),
    renameLogo: (c, p, id, name) => ipcRenderer.invoke('lockup:rename-logo', c, p, id, name),
    removeLogo: (c, p, id) => ipcRenderer.invoke('lockup:remove-logo', c, p, id),
    loadVariant: (c, p, v) => ipcRenderer.invoke('lockup:load-variant', c, p, v),
    bollini: () => ipcRenderer.invoke('lockup:bollini'),
    importBollini: () => ipcRenderer.invoke('lockup:import-bollini'),
    removeBollino: (id) => ipcRenderer.invoke('lockup:remove-bollino', id),
    load: (c, p, f, v) => ipcRenderer.invoke('lockup:load', c, p, f, v),
    save: (c, p, f, data) => ipcRenderer.invoke('lockup:save', c, p, f, data),
    remove: (c, p, f, v) => ipcRenderer.invoke('lockup:delete', c, p, f, v),
    preview: (c, p, f, v) => ipcRenderer.invoke('lockup:preview', c, p, f, v),
    download: (c, p, items) => ipcRenderer.invoke('lockup:download', c, p, items),
  },
  onProgress: (cb) => {
    const fn = (_e, p) => cb(p);
    ipcRenderer.on('fidati:progress', fn);
    return () => ipcRenderer.removeListener('fidati:progress', fn);
  },
});

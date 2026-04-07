const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('clipLibrary', {
  getState: () => ipcRenderer.invoke('app:get-state'),
  createLibrary: (payload) => ipcRenderer.invoke('library:create', payload),
  updateLibrary: (payload) => ipcRenderer.invoke('library:update', payload),
  createItem: (payload) => ipcRenderer.invoke('item:create', payload),
  updateItem: (payload) => ipcRenderer.invoke('item:update', payload),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
})

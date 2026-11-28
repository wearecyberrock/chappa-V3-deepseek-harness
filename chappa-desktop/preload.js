const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("chappaDesktop", {
  platform: process.platform,
  checkForUpdates: () => ipcRenderer.invoke("chappa:check-updates"),
  openDataFolder: (which) => ipcRenderer.invoke("chappa:open-folder", which),
});

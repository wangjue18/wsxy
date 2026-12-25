const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('wsyx',Object.freeze({
  state:()=>ipcRenderer.invoke('state'),
  chooseExe:id=>ipcRenderer.invoke('choose-exe',id),
  launch:id=>ipcRenderer.invoke('launch',id),
  importRecords:id=>ipcRenderer.invoke('import',id),
  group:(ids,label)=>ipcRenderer.invoke('group',ids,label),
  ungroup:id=>ipcRenderer.invoke('ungroup',id)
}));

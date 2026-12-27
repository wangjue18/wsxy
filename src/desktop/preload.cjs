const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('wsxy',Object.freeze({
  tactics:(type,data)=>ipcRenderer.invoke('tactics',type,data),
  onTactics:fn=>ipcRenderer.on('tactics-event',(_event,body)=>fn(body)),
  state:()=>ipcRenderer.invoke('state'),
  chooseExe:id=>ipcRenderer.invoke('choose-exe',id),
  launch:id=>ipcRenderer.invoke('launch',id),
  importRecords:id=>ipcRenderer.invoke('import',id),
  group:(ids,label)=>ipcRenderer.invoke('group',ids,label),
  ungroup:id=>ipcRenderer.invoke('ungroup',id)
}));

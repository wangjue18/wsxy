const {contextBridge,ipcRenderer}=require('electron');
const invoke=(name,...args)=>ipcRenderer.invoke('live-workbench:'+name,...args);
contextBridge.exposeInMainWorld('wsxy',Object.freeze({
  nativeLive:true,
  ready:()=>invoke('ready'),
  tactics:(type,data)=>invoke('tactics',type,data),
  onTactics:fn=>ipcRenderer.on('tactics-event',(_event,body)=>fn(body)),
  state:()=>invoke('state'),
  importRecords:id=>invoke('import',id),
  group:(ids,label)=>invoke('group',ids,label),
  ungroup:id=>invoke('ungroup',id),
}));

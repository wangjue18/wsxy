// Generate Live's self-contained workbench from the canonical modules in this repository.
const {existsSync,cpSync,mkdirSync,writeFileSync}=require('node:fs');
const {resolve,join}=require('node:path');
function syncWorkbench() {
  const root=resolve(__dirname,'../../..');
  const target=resolve(__dirname,'../vendor/wsyx');
  if(!existsSync(join(root,'src/desktop/live-host.js'))) {
    if(existsSync(join(target,'src/desktop/live-host.js')))return;
    throw Error('Live workbench sources are missing');
  }
  mkdirSync(target,{recursive:true});
  writeFileSync(join(target,'package.json'),JSON.stringify({name:'live-workbench',private:true,type:'module'}));
  cpSync(join(root,'src'),join(target,'src'),{recursive:true,filter:source=>source!==join(root,'src','desktop','main.js')});
}
module.exports={syncWorkbench};
if(require.main===module)syncWorkbench();

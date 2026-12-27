import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {existsSync,readFileSync} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {normalizePanelSections,PANEL_SECTIONS} from '../upstreams/arknights-live/src/shared/overlay-panel.ts';
import {normalizeOverlayPreferences as normalizeUI} from '../upstreams/arknights-live/ui/shared/phase-layout.ts';
const require=createRequire(import.meta.url);

test('panel feature preferences whitelist booleans and preserve earlier independent switches',()=>{
  const first=normalizePanelSections({tactics:false,shop:'false',unknown:false});
  assert.equal(first.tactics,false);assert.equal(first.shop,true);assert.equal(first.unknown,undefined);
  const second=normalizePanelSections({enemy:false},first);
  assert.equal(second.tactics,false);assert.equal(second.enemy,false);
  assert.equal(second.equipment,true);
  assert.equal(Object.keys(second).length,PANEL_SECTIONS.length);
  const old=normalizeUI({disabledWidgets:{sim:true},panelCollapsed:'true'});
  assert.equal(old.panelCollapsed,false);assert.equal(old.disabledWidgets.sim,true);
  assert.ok(Object.values(old.panelSections).every(Boolean));
});

test('embedded bounty decision stacks waves and enemy names inside the narrow panel',()=>{
  const css=readFileSync(new URL('../upstreams/arknights-live/ui/overlay/overlay.css',import.meta.url),'utf8');
  // The standalone bottom banner is 1152px wide. Its embedded override must win
  // over both fixed-width rules and collapse the two waves into one readable column.
  assert.match(css,/\.unified-live-panel \.ov-bh-card\.is-dual,\s*\.unified-live-panel \.ov-bh-card\.is-single\s*\{[^}]*width:100%;max-width:100%/);
  assert.match(css,/\.unified-live-panel \.ov-bh-dual\s*\{grid-template-columns:minmax\(0,1fr\)/);
  assert.match(css,/\.unified-live-panel \.ov-bh-wrap\s*\{[^}]*flex-direction:column;flex-wrap:nowrap/);
  assert.match(css,/\.unified-live-panel \.ov-bh-name\s*\{[^}]*white-space:normal;[^}]*overflow:visible/);
});

const built=new URL('../upstreams/arknights-live/dist/main/overlay-window.js',import.meta.url);
test('Live persists folding and partial feature changes, and reset restores visibility',
  {skip:!existsSync(built)},async()=>{
  const {OverlayController}=require(fileURLToPath(built));
  const dir=await mkdtemp(join(tmpdir(),'overlay-panel-'));
  const file=join(dir,'prefs.json');
  const options={preferencesFile:file,createWindow(){throw Error('No window needed');},displays:{},watch(){return()=>{};}};
  let controller;
  try {
    controller=new OverlayController(options);
    controller.setPreferences({panelCollapsed:true,panelSections:{tactics:false}});
    controller.setPreferences({panelSections:{enemy:false}});
    const actual=controller.getPreferences();
    assert.equal(actual.panelCollapsed,true);assert.equal(actual.panelSections.tactics,false);
    assert.equal(actual.panelSections.enemy,false);assert.equal(actual.panelSections.equipment,true);
    const reopened=new OverlayController(options);
    assert.deepEqual(reopened.getPreferences().panelSections,actual.panelSections);
    assert.equal(reopened.getPreferences().panelCollapsed,true);
    const ui=normalizeUI(actual);
    assert.deepEqual(ui.panelSections,actual.panelSections);
    const reset=controller.resetLayout();
    assert.equal(reset.panelCollapsed,false);assert.ok(Object.values(reset.panelSections).every(Boolean));
  } finally {controller?.stop();await rm(dir,{recursive:true,force:true});}
});

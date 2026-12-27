import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');

test('enemy hover attribute card renders a fixed-size image with icon fallback',()=>{
  const details=read('../upstreams/arknights-live/ui/overlay/widgets/EnemyDetails.tsx');
  const app=read('../upstreams/arknights-live/ui/overlay/OverlayApp.tsx');
  const css=read('../upstreams/arknights-live/ui/overlay/overlay.css');
  assert.match(details,/assetsBase:\s*string/);
  assert.match(details,/enemyIconUrl\(assetsBase,\s*enemyId\)/);
  assert.match(details,/onError=\{[\s\S]*?handleEnemyIconError\(/);
  assert.match(details,/setImageFailed\(true\)/);
  assert.match(details,/ov-enemy-profile-art/);
  assert.match(details,/ov-enemy-profile-heading/);
  const call=app.slice(app.indexOf('<EnemyDetails'));
  assert.match(call.slice(0,600),/assetsBase=\{assetsBase\}/);
  const compact=css.replace(/\s+/g,'');
  assert.match(compact,/\.ov-enemy-profile-art\{[^}]*flex:0084px;[^}]*width:84px;[^}]*height:84px;/);
  assert.match(compact,/\.ov-enemy-profile-artimg\{[^}]*width:100%;[^}]*height:100%;[^}]*object-fit:cover;/);
});

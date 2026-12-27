"""Package the already-built standalone Live application, including its native workbench."""
import argparse
import hashlib
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LIVE_DIR = ROOT / 'upstreams' / 'arknights-live' / 'release' / 'win-unpacked'
VERSION = json.loads((ROOT / 'upstreams/arknights-live/package.json').read_text(encoding='utf-8'))['version']
NAME = f'Live-v{VERSION}-integrated-win-x64'
REQUIRED = (
    'arknights-live.exe', 'resources/app/dist/main/main.js',
    'resources/app/dist/engine/engine.js', 'resources/app/dist/ui/studio/index.html',
    'resources/scripts/sim-spec-builder.mjs', 'resources/scripts/enemy-intel.cjs',
    'resources/vendor/wsxy/package.json',
    'resources/vendor/wsxy/src/desktop/live-host.js',
    'resources/vendor/wsxy/src/desktop/live-preload.cjs',
    'resources/vendor/wsxy/src/desktop/index.html',
    'resources/vendor/wsxy/src/tactics/worker.js',
    'resources/vendor/wsxy/src/tactics/exporter.cjs',
    'resources/vendor/stronghold-sim/server/match/board.js',
    'resources/bin/WinDivert.dll',
    'resources/bin/WinDivert64.sys',
    'resources/licenses/WinDivert-LICENSE.txt',
)
NOTICE = """Live integrated build
Source and modifications: https://github.com/wangjue18/wsxy
Live upstream: https://github.com/c-x-b/arknights-live
Live is GPL-3.0-or-later. See resources/LICENSE and the source repository.
The workbench, tactics, historical import and comparison modules are bundled inside Live.
Start arknights-live.exe. WSXY.exe and StrongholdAssistant.exe are not required.
Online auto-update is removed; the fork is updated by installing a newer WSXY package.
The experimental opt-in WinDivert 2.2.2 backend bundles WinDivert.dll, WinDivert64.sys
and their license (LGPL-3.0-or-later / GPL-2.0-or-later).
"""
def package(live_dir, out):
    missing = [rel for rel in REQUIRED if not (live_dir / rel).is_file()]
    if missing:
        raise SystemExit('Incomplete Live build. Run npm run build:live on Windows first. Missing ' + ', '.join(missing))
    for forbidden in ('resources/bin/ak-updater.exe', 'resources/app/dist/main/updater.js'):
        if (live_dir / forbidden).exists():
            raise SystemExit('Build still contains removed updater component: ' + forbidden + '. Rebuild with "npm run build:live".')
    out.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for file in sorted(live_dir.rglob('*')):
            if file.is_file():
                archive.write(file, NAME + '/' + file.relative_to(live_dir).as_posix())
        archive.writestr(NAME + '/INTEGRATED-SOURCE-NOTICE.txt', NOTICE)
        archive.writestr(NAME + '/START-HERE.txt', (ROOT / 'docs/QUICKSTART.txt').read_bytes())
    with zipfile.ZipFile(out) as archive:
        names = set(archive.namelist())
        if not all(NAME + '/' + rel in names for rel in REQUIRED):
            raise SystemExit('Archive verification failed')
    digest = hashlib.sha256(out.read_bytes()).hexdigest()
    out.with_suffix(out.suffix + '.sha256').write_text(digest + '  ' + out.name + '\n')
    print(out)
    print(digest)

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--live-dir', type=Path, default=LIVE_DIR)
    parser.add_argument('--out', type=Path, default=ROOT / 'dist' / (NAME + '.zip'))
    args = parser.parse_args()
    package(args.live_dir, args.out)

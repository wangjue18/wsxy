"""Build the WSYX Windows x64 ZIP from the official Electron runtime (Python 3.10+)."""
import argparse
import hashlib
import json
import shutil
import tempfile
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = json.loads((ROOT / 'package.json').read_text(encoding='utf8'))
ELECTRON = PACKAGE['devDependencies']['electron']
RUNTIME = f'electron-v{ELECTRON}-win32-x64.zip'
# Pin the Windows artifact independently from the download. Update with Electron.
CHECKSUMS = {'45.3.2': 'cd1ab0d49c2f76838c0c9ff75afefb4d9d85ca59036691932bf35be8eceba98b'}
NAME = f"WSYX-v{PACKAGE['version']}-win-x64"
LIVE_DIR = ROOT / 'upstreams' / 'arknights-live' / 'release' / 'win-unpacked'
LIVE_PREFIX = f'{NAME}/resources/upstreams/arknights-live/'
LIVE_REQUIRED = (
    'arknights-live.exe',
    'resources/app/dist/engine/engine.js',
    'resources/app/dist/main/main.js',
    'resources/app/data/versions.json',
    'resources/scripts/sim-spec-builder.mjs',
    'resources/scripts/enemy-intel.cjs',
    'resources/scripts/validate-boss-sim.mjs',
    'resources/scripts/sim-record-sources.mjs',
    'resources/dist/engine/record.js',
    'resources/package.json',
    'resources/vendor/stronghold-sim/server/match/board.js',
    'resources/bin/ak-cap.exe',
    'resources/bin/ak-win.exe',
    'resources/LICENSE',
)
LIVE_NOTICE = """WSYX embedded upstream notice
================================

This package bundles a modified fork of Arknights Live v0.3.1 for the WSYX workbench.
Upstream project: https://github.com/c-x-b/arknights-live
Baseline source: d0ad634639818660bf15aa88abaeb30b249950cb (main, 2026-12-24)
License: GPL-3.0-or-later (see resources/LICENSE and resources/ASSETS.md).

Changes made for WSYX:
- src/main/main.ts: opt-in read-only preparation export hook for the WSYX launcher.
  It only runs when WSYX sets both WSYX_EXPORT=1 and WSYX_EXPORT_MODULE.
- ui/overlay/widgets/WsyxTacticsWidget.tsx and ui/shared/wsyx-tactics.ts display
  WSYX recommendations, future waves and separate screening and simulation counts.
- electron-builder.yml and packaging/resources-package.json: package the offline boss
  evaluation scripts/engine/data under resources/ and scope that subtree as CommonJS.

The modified source lives under upstreams/arknights-live in the WSYX source tree.
The build script is tools/build-live.mjs in the same source revision.
"""
STRONGHOLD_DIR = ROOT / 'upstreams' / 'stronghold-assistant' / 'out' / 'embed-publish'
STRONGHOLD_PREFIX = f'{NAME}/resources/upstreams/stronghold-assistant/'
STRONGHOLD_REQUIRED = (
    'StrongholdAssistant.exe',
    'app/StrongholdAssistant.exe',
    'app/sa.exe',
    'ui/index.html',
    'data/operators.json',
    'app/runtimes/win-x64/native/msvcp140.dll',
    'app/runtimes/win-x64/native/vcruntime140.dll',
    'app/licenses/SOURCE.txt',
    'LICENSE',
    'LICENSE.upstream',
    'NOTICE',
)
STRONGHOLD_NOTICE = """WSYX embedded upstream notice
================================

This package bundles a self-contained build of StrongholdAssistant v1.5.0
(高效雅雅·卫戍协议助手) for the WSYX workbench.
Upstream project: https://github.com/LBEILC/StrongholdAssistant
Baseline source: 7deea81f2eca54d3bf0c5391ed3ef67f1a48d981 (main, Release v1.5.0)
License: GPL-3.0-only for StrongholdAssistant; third-party notices and source
information are under app/licenses/ in this built-in directory.

The WSYX fork keeps the upstream runtime behavior and self-contained publishing steps.
It adds only build hygiene (.gitignore) and the WSYX build/packaging integration.
Source lives under upstreams/stronghold-assistant in the WSYX source tree; the
corresponding build script is tools/build-stronghold.mjs.
"""


def digest(path):
    sha = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            sha.update(chunk)
    return sha.hexdigest()


def build(runtime, out):
    if digest(runtime) != CHECKSUMS[ELECTRON]:
        raise ValueError(f'Unexpected checksum for {RUNTIME}')
    if PACKAGE.get('dependencies'):
        raise ValueError('Review runtime dependencies before packaging')
    missing_live = [rel for rel in LIVE_REQUIRED if not (LIVE_DIR / rel).is_file()]
    if missing_live:
        raise ValueError('Built-in Arknights Live sidecar is missing. Run "npm run build:live" first. Missing: '
                         + ', '.join(missing_live))
    missing_stronghold = [rel for rel in STRONGHOLD_REQUIRED if not (STRONGHOLD_DIR / rel).is_file()]
    if missing_stronghold:
        raise ValueError('Built-in StrongholdAssistant sidecar is missing. Run "npm run build:stronghold" first. Missing: '
                         + ', '.join(missing_stronghold))
    app = f'{NAME}/resources/app/'
    with zipfile.ZipFile(runtime) as source, zipfile.ZipFile(
        out, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6
    ) as dest:
        for info in source.infolist():
            if info.is_dir() or info.filename == 'resources/default_app.asar':
                continue
            name = 'WSYX.exe' if info.filename == 'electron.exe' else info.filename
            with source.open(info) as src, dest.open(f'{NAME}/{name}', 'w') as dst:
                shutil.copyfileobj(src, dst, 1024 * 1024)
        # Keep resources/app unpacked for the forked simulation worker.
        manifest = {key: PACKAGE[key] for key in ('name', 'version', 'main', 'type', 'description')}
        dest.writestr(app + 'package.json', json.dumps(manifest, ensure_ascii=False))
        for path in sorted((ROOT / 'src').rglob('*')):
            if path.suffix in {'.js', '.cjs', '.html', '.css'} and path.is_file():
                dest.write(path, app + path.relative_to(ROOT).as_posix())
        guide = (ROOT / 'docs/QUICKSTART.txt').read_text(encoding='utf8')
        dest.writestr(f'{NAME}/START-HERE.txt', guide.replace('\n', '\r\n').encode('utf-8-sig'))
        # Built-in upstream sidecar: a pinned fork compiled by tools/build-live.mjs.
        for path in sorted(LIVE_DIR.rglob('*')):
            if path.is_file():
                dest.write(path, LIVE_PREFIX + path.relative_to(LIVE_DIR).as_posix())
        dest.writestr(LIVE_PREFIX + 'WSYX-FORK-NOTICE.txt', LIVE_NOTICE.replace('\n', '\r\n').encode('utf-8'))
        # Built-in StrongholdAssistant sidecar: the self-contained .NET publish of the vendored fork.
        for path in sorted(STRONGHOLD_DIR.rglob('*')):
            if path.is_file():
                dest.write(path, STRONGHOLD_PREFIX + path.relative_to(STRONGHOLD_DIR).as_posix())
        dest.writestr(STRONGHOLD_PREFIX + 'WSYX-FORK-NOTICE.txt', STRONGHOLD_NOTICE.replace('\n', '\r\n').encode('utf-8'))
    with zipfile.ZipFile(out) as archive:
        required = {f'{NAME}/{file}' for file in ('WSYX.exe', 'LICENSE', 'LICENSES.chromium.html',
                    'locales/zh-CN.pak', 'resources.pak', 'icudtl.dat')}
        required.update(app + file for file in (PACKAGE['main'], 'src/desktop/preload.cjs',
                        'src/desktop/index.html', 'src/desktop/renderer.js', 'src/tactics/worker.js'))
        required.update(LIVE_PREFIX + rel for rel in LIVE_REQUIRED)
        required.add(LIVE_PREFIX + 'WSYX-FORK-NOTICE.txt')
        required.update(STRONGHOLD_PREFIX + rel for rel in STRONGHOLD_REQUIRED)
        required.add(STRONGHOLD_PREFIX + 'WSYX-FORK-NOTICE.txt')
        missing = required.difference(archive.namelist())
        if missing or archive.testzip():
            raise ValueError(f'Invalid package or missing entries: {missing}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--runtime', type=Path, help='Local copy of ' + RUNTIME)
    args = parser.parse_args()
    dist = ROOT / 'dist'
    dist.mkdir(exist_ok=True)
    out = dist / (NAME + '.zip')
    with tempfile.TemporaryDirectory(dir=dist) as temp:
        runtime = args.runtime or Path(temp) / RUNTIME
        if not args.runtime:
            url = f'https://github.com/electron/electron/releases/download/v{ELECTRON}/{RUNTIME}'
            urllib.request.urlretrieve(url, runtime)
        staging = Path(temp) / out.name
        build(runtime, staging)
        staging.replace(out)
    line = f'{digest(out)}  {out.name}\n'
    out.with_suffix('.zip.sha256').write_text(line, encoding='ascii', newline='\n')
    print(line, end='')


if __name__ == '__main__':
    main()

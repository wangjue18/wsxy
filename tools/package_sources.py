"""Build the corresponding-source archive that ships beside a Windows release zip.

The Windows release bundles GPL-3.0-or-later components (the Arknights Live fork
and the vendored stronghold-sim engine) plus WinDivert (LGPL-3.0-or-later /
GPL-2.0-or-later).  GPL requires the distributor to provide the corresponding
source along with the object code.  This script writes a source zip from a clean
git commit so the archive can be attached to the same download/group-file as the
binary zip.

Usage (from the repository root, after committing all intended changes):
    python tools/package_sources.py --out dist/wsxy-source-r12.zip \
        --binary-label Live-v0.3.1-integrated-win-x64-r12.zip --build-commit b3ef56a
"""
from __future__ import annotations

import argparse
import datetime as _dt
import hashlib
import json
import subprocess
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# Only what is needed to build/run the distributed Windows package.  The old
# StrongholdAssistant tree is intentionally not included: it is not part of the
# r12 build and no longer distributed.  WinDivert source is in third_party/.
SOURCE_PATHS = [
    '.github',
    '.gitignore',
    'README.md',
    'package.json',
    'package-lock.json',
    'todo.txt',
    'src',
    'tools',
    'docs',
    'third_party',
    'upstreams/arknights-live',
]
UPSTREAM_COMPONENTS = [
    {
        'name': 'Arknights Live (wsxy fork)',
        'license': 'GPL-3.0-or-later',
        'upstream': 'https://github.com/c-x-b/arknights-live',
        'upstream_base': 'd0ad634639818660bf15aa88abaeb30b249950cb (v0.3.1)',
        'path_in_bundle': 'upstreams/arknights-live',
        'notes': 'Modified fork; includes winDivert capture support, native ak-cap/ak-win helpers, UI/workbench embed changes. License in upstreams/arknights-live/LICENSE.',
    },
    {
        'name': 'stronghold-sim (headless battle simulation engine)',
        'license': 'GPL-3.0-or-later',
        'upstream': 'https://github.com/sganggs/Stronghold-Protocol',
        'upstream_snapshot': 'v0.4.2 fde0305e74d372a5250370fec6c9659e5952b326 (2026-12-20)',
        'path_in_bundle': 'upstreams/arknights-live/vendor/stronghold-sim',
        'notes': 'Trimmed headless pure-JS subset; local patches listed in UPSTREAM.json and git history (layer telemetry, cap calculation, ai/targeting, op-hodrer). License in vendor/stronghold-sim/LICENSE.',
    },
    {
        'name': 'WinDivert 2.2.2 (WinDivert.dll, WinDivert64.sys)',
        'license': 'LGPL-3.0-or-later OR GPL-2.0-or-later',
        'upstream': 'https://github.com/basil00/WinDivert',
        'upstream_snapshot': 'v2.2.2 (commit 1789526ecfb9ff5397c94f9f54c1a3dc2fb60440)',
        'path_in_bundle': 'third_party/WinDivert-v2.2.2-source.zip',
        'notes': 'Unmodified official 2.2.2 binaries; source archive included in third_party/. License text is also shipped in resources/licenses/WinDivert-LICENSE.txt.',
    },
]


def git(*args: str) -> str:
    return subprocess.check_output(['git', '-C', str(ROOT), *args], text=True, encoding='utf-8').strip()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda: f.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', type=Path, default=None,
                        help='output source zip (default dist/wsxy-source-<short>.zip)')
    parser.add_argument('--binary-label', default='Live-v0.3.1-integrated-win-x64-r12.zip',
                        help='name of the binary zip this source archive accompanies')
    parser.add_argument('--build-commit', default=None,
                        help='commit from which the binary was built (default: HEAD)')
    parser.add_argument('--allow-dirty', action='store_true', help='dev only: allow a dirty tree (NOT for distribution)')
    args = parser.parse_args()

    dirty = git('status', '--porcelain')
    if dirty and not args.allow_dirty:
        raise SystemExit('Refusing to package from a dirty worktree; commit or stash first:\n' + dirty[:2000])
    commit = git('rev-parse', 'HEAD')
    short = commit[:8]
    build_commit = args.build_commit or commit
    out = args.out
    if out is None:
        out = ROOT / 'dist' / f'wsxy-source-{short}.zip'
    elif not out.is_absolute():
        out = ROOT / out
    out = out.resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    prefix = 'wsxy-source'
    tmp = out.with_suffix('.tmp.zip')
    if tmp.exists():
        tmp.unlink()
    project_version = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))['version']
    live_version = json.loads((ROOT / 'upstreams/arknights-live/package.json').read_text(encoding='utf-8'))['version']

    subprocess.run(['git', '-C', str(ROOT), 'archive', '--format=zip', '--prefix=' + prefix + '/',
                    '--output', str(tmp), commit, '--', *SOURCE_PATHS], check=True)

    manifest = {
        'schema': 'wsxy.source-bundle/1',
        'project': 'wsxy / 卫戍协议助手',
        'project_version': project_version,
        'arknights_live_version': live_version,
        'source_commit': commit,
        'source_commit_short': short,
        'binary_build_commit': build_commit,
        'binary_artifact': args.binary_label,
        'generated_at': _dt.datetime.now(_dt.timezone.utc).isoformat(timespec='seconds'),
        'repository': 'https://github.com/wangjue18/wsxy',
        'components': UPSTREAM_COMPONENTS,
        'build_notes': [
            'See README.md (开发运行 / 构建 Windows x64 免安装包) and docs/EMBEDDED.md.',
            'Prerequisites for rebuilding the Windows package from source: Windows 10/11 x64, Node.js 22+, npm, Python 3.10+, MSVC C++ build tools for native ak-cap/ak-win helpers.',
            'Expected commands from the repo root: npm install; (cd upstreams/arknights-live && npm ci); npm run build:live; python tools/package_windows.py.',
            'The packaged executable is built from upstreams/arknights-live; src/ is embedded into resources/vendor/wsxy by build-live.mjs. The old StrongholdAssistant application is not part of this release and is not required to build or run it.',
        ],
        'distribution_requirement': 'The source repository https://github.com/wangjue18/wsxy is public; still ship this source archive together with the binary zip (same folder/share/group message) and keep it available at no extra charge. Do not offer the binary alone.',
        'win_divert_source_sha256': '65ec79c9e6afa99f648a3f4d1f6db794640b40d0b65bd438770ea503ee14ecb7',
    }
    readme = f"""wsxy Corresponding Source bundle
================================
Accompanies binary: {args.binary_label}
Source commit:      {commit}
Binary build commit:{build_commit}
Generated (UTC):    {manifest['generated_at']}

This archive contains the complete source needed to build and run the GPL / LGPL
components shipped in the Windows release:

  * upstreams/arknights-live/                    Arknights Live fork (GPL-3.0-or-later)
  * upstreams/arknights-live/vendor/stronghold-sim/  pinned Stronghold-Protocol subset (GPL-3.0-or-later)
  * third_party/WinDivert-v2.2.2-source.zip       WinDivert 2.2.2 source (LGPL-3.0-or-later / GPL-2.0-or-later)
  * src/, tools/, docs/ and package files         wsxy workbench, tactics, build scripts

License texts are included in the paths listed above and in docs/GPL-COMPLIANCE.md.
Read docs/GPL-COMPLIANCE.md for the full source-availability statement, component
provenance, local modifications and a distribution checklist.

Reminder for the distributor: send this archive together with the binary zip.
The source repository is public (https://github.com/wangjue18/wsxy), but for
file-share distribution keep the binary and this source archive together in the
same place so recipients receive the corresponding source directly.
"""
    with zipfile.ZipFile(tmp, 'a', zipfile.ZIP_DEFLATED) as z:
        z.writestr(prefix + '/SOURCE-README.txt', readme.encode('utf-8'))
        z.writestr(prefix + '/SOURCE-MANIFEST.json', json.dumps(manifest, ensure_ascii=False, indent=2).encode('utf-8'))

    if out.exists():
        out.unlink()
    tmp.replace(out)
    digest = sha256_file(out)
    (out.with_suffix(out.suffix + '.sha256')).write_text(digest + '  ' + out.name + '\n', encoding='utf-8')
    print(out)
    print(digest)


if __name__ == '__main__':
    main()

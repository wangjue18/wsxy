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
    with zipfile.ZipFile(out) as archive:
        required = {f'{NAME}/{file}' for file in ('WSYX.exe', 'LICENSE', 'LICENSES.chromium.html',
                    'locales/zh-CN.pak', 'resources.pak', 'icudtl.dat')}
        required.update(app + file for file in (PACKAGE['main'], 'src/desktop/preload.cjs',
                        'src/desktop/index.html', 'src/desktop/renderer.js', 'src/tactics/worker.js'))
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

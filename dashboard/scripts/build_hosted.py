"""Build the public site from source with a fresh synthetic archive."""

import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory

from backend.forecast import run
from backend.prepare import ROOT, build
from .make_demo import create


def main():
    hosted = ROOT / 'hosted_data'
    hosted.mkdir(exist_ok=True)
    database = hosted / 'demo.duckdb'
    artifact = hosted / 'demo.forecast.json'
    with TemporaryDirectory(prefix='ats-demo-') as temp:
        source = Path(temp) / 'demo.zip'
        create(source)
        build(source, database, 'demo', 2)
    run(database, artifact, 48)
    artifact.with_suffix('.joblib').unlink()
    for name in ('README.md', 'REPORT.md'):
        shutil.copyfile(ROOT.parent / name, hosted / name)

    npm = shutil.which('npm.cmd' if os.name == 'nt' else 'npm')
    if npm is None:
        raise RuntimeError('npm is required to build the hosted dashboard.')
    subprocess.run([npm, 'ci', '--no-audit', '--no-fund'], cwd=ROOT, check=True)
    subprocess.run([npm, 'run', 'build'], cwd=ROOT, check=True,
                   env={**os.environ, 'SIGNAL_ATLAS_HOSTED_EXPORT': '1'})
    output = ROOT / 'out'
    site = hosted / 'site'
    shutil.copytree(output / '_next', site / '_next', dirs_exist_ok=True)
    for page in ('index.html', 'presentation.html'):
        shutil.copyfile(output / page, site / page)


if __name__ == '__main__':
    main()

"""Offline build-profile checks. Supply an npm-pack directory; see BUILD.md."""
import argparse
from base64 import b64encode
from hashlib import file_digest
import json
from pathlib import Path
import tarfile

from jsonschema import Draft7Validator

PROJECT = Path(__file__).resolve().parents[1]
# From dist.integrity at https://repo.harmonyos.com/npm/@ohos/{hvigor,hvigor-ohos-plugin}.
# Pin the archives, not just the versions. Never unpack or execute plugin code.
ARCHIVES = {
    'ohos-hvigor-ohos-plugin-5.2.2.tgz':
        'qknUZgzig/emXmxp8w7bRgnqBuEooFz2KwhAkWtDtLffaAxwpxmGGr1N0h/x3mflpL2Gr0k5VEXwUthI8gaYxQ==',
    'ohos-hvigor-ohos-plugin-6.26.22.tgz':
        'QITLPlivvu26JLa1/jlBQTS/nqibRGr6RLBKkG8OAoqDEj7SebiFK1hLDGv7PduXJlhuO+CEyoWHimqtQ9TIew==',
    'ohos-hvigor-6.26.22.tgz':
        'cKS9QDMToViRRHKNkWRBbcBJpThxSSfj67hgUtF5PeU+wNcu9FAidIIHCqzaL/A8rwGR+RJs8VNnOVQPLrwJ4g==',
}
PLUGIN = {
    'package/res/schemas/ohos-project-build-profile-schema.json': 'build-profile.json5',
    'package/res/schemas/ohos-module-build-profile-schema.json': 'entry/build-profile.json5',
}
HVIGOR = {'package/res/hvigor-config-schema.json': 'hvigor/hvigor-config.json5'}


def check_archive(path, expected_digest):
    if not path.is_file():
        raise SystemExit(f'Missing {path.name}. See harmony/BUILD.md for the npm pack command.')
    with path.open('rb') as archive:
        digest = b64encode(file_digest(archive, 'sha512').digest()).decode()
        if digest != expected_digest:
            raise SystemExit(f'Unexpected SHA-512: {path.name}')
        archive.seek(0)
        pending = (PLUGIN if 'ohos-plugin' in path.name else HVIGOR).copy()
        with tarfile.open(fileobj=archive, mode='r|gz') as stream:
            for member in stream:
                if member.name not in pending or not member.isfile():
                    continue
                target = pending.pop(member.name)
                schema = json.loads(stream.extractfile(member).read())
                config = json.loads((PROJECT / target).read_text(encoding='utf-8'))
                error = next(Draft7Validator(schema).iter_errors(config), None)
                if error:
                    # Report a path and rule, never values from local signing settings.
                    raise SystemExit(f'{path.name}: {target} at {error.json_path}: {error.validator} failed')
                print(f'OK {path.name}: {target}')
                if not pending:
                    break
        if pending:
            raise SystemExit(f'Missing schema in {path.name}: {list(pending)}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive_dir', type=Path)
    args = parser.parse_args()
    for name, expected in ARCHIVES.items():
        check_archive(args.archive_dir / name, expected)

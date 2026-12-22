#!/usr/bin/env python3
"""Optional visual diagnostic, not a release certificate. Pillow is required."""
import argparse
import hashlib
import json
import math
import pathlib
from PIL import Image, ImageChops, ImageStat

p = argparse.ArgumentParser(description=__doc__)
p.add_argument('android_baseline', type=pathlib.Path)
p.add_argument('harmony_capture', type=pathlib.Path)
p.add_argument('--system-top', type=int, default=0, help='Pixels of system UI at top, excluded from both images.')
p.add_argument('--system-bottom', type=int, default=0, help='Pixels of system UI at bottom, excluded from both images.')
p.add_argument('--diff-png', type=pathlib.Path, help='Optional diagnostic, not an app screenshot.')
a = p.parse_args()
def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()
with Image.open(a.android_baseline) as base, Image.open(a.harmony_capture) as port:
    if base.size != port.size:
        p.error(f'Viewport mismatch: {base.size} / {port.size}. Re-capture at the same size; do not rescale.')
    width, height = base.size
    if min(a.system_top, a.system_bottom) < 0 or a.system_top + a.system_bottom >= height // 4:
        p.error('Only trim explicit, shared system UI; never mask app content.')
    area = (0, a.system_top, width, height - a.system_bottom)
    delta = ImageChops.difference(base.convert('RGB').crop(area), port.convert('RGB').crop(area))
    values = ImageStat.Stat(delta)
    if a.diff_png:
        delta.save(a.diff_png)
    print(json.dumps({
        'size': [width, height], 'app_area': list(area),
        'android_sha256': digest(a.android_baseline), 'harmony_sha256': digest(a.harmony_capture),
        'mean_channel_delta_0_to_255': round(sum(values.mean) / 3, 4),
        'root_mean_square_delta_0_to_255': round(math.sqrt(sum(x*x for x in values.rms) / 3), 4),
        'note': 'Review page structure, states, type and actions manually. This metric cannot approve parity.'
    }, ensure_ascii=False, indent=2))

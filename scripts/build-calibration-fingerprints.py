"""Derive a tiny ink-landmark fingerprint from the reviewed structural masks.
No student photos or full-page pixels are embedded in the runtime fingerprint.
Run after deliberately changing the public reference assets.
"""
from pathlib import Path
import json, statistics
from PIL import Image
root=Path(__file__).resolve().parents[1]/'public/calibration-templates'
manifest=json.loads((root/'template-seeds.json').read_text())
for kind,spec in manifest['templates'].items():
    image=Image.open(root/spec['reference']).convert('L')
    mask=Image.open(root/spec['mask']).convert('L')
    points=[];grid=spec['grid']
    for column,(left,right) in enumerate(spec['labelBands']):
        for row in range(spec['printedColumnLengths'][column]):
            center=grid['firstBox'][1]+row*grid['rowPitch']
            ink=[(x,y) for y in range(max(0,int(center-grid['rowPitch']*.48)),min(image.height,int(center+grid['rowPitch']*.48))) for x in range(left,right+1) if mask.getpixel((x,y))>128 and image.getpixel((x,y))<155]
            if ink:points.append({'x':round(statistics.median(p[0] for p in ink)), 'y':round(statistics.median(p[1] for p in ink)), 'column':column})
    spec['referenceInk']=points
(root/'template-seeds.json').write_text(json.dumps(manifest,indent=2)+'\n')

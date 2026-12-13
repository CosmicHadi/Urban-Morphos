"""Acquire small comparison windows from the public official OSM API.
One sequential request per window; no restricted data or city-wide downloads.
"""
import subprocess, sys, urllib.request, json, hashlib
from pathlib import Path
from datetime import datetime, timezone
areas=[('msheireb',[51.520,25.278,51.533,25.289]),('lusail',[51.524,25.398,51.540,25.412]),('kafd',[46.633,24.756,46.650,24.773])]
root=Path(__file__).resolve().parent.parent
for name,bbox in areas:
    uri='https://api.openstreetmap.org/api/0.6/map?bbox='+','.join(map(str,bbox))
    target=root/'data'/f'{name}.osm'
    if not target.exists():
        request=urllib.request.Request(uri,headers={'User-Agent':'AdaptiveMorphologyResearchPrototype/0.1'})
        with urllib.request.urlopen(request,timeout=90) as response: target.write_bytes(response.read())
    subprocess.run([sys.executable,str(root/'scripts'/'convert_osm.py'),str(target),str(root/'dist'/f'{name}-osm.json')],check=True)
    print(name,hashlib.sha256(target.read_bytes()).hexdigest(),flush=True)

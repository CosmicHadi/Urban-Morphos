"""Convert an official OSM XML bounding-box download to Overpass-shaped JSON."""
import json, sys, xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
root=ET.parse(sys.argv[1]).getroot()
nodes={int(n.attrib['id']):n for n in root.findall('node')}
elements=[]
for n in nodes.values():
    tags={t.attrib['k']:t.attrib['v'] for t in n.findall('tag')}
    if tags: elements.append({'type':'node','id':int(n.attrib['id']),'lat':float(n.attrib['lat']),'lon':float(n.attrib['lon']),'tags':tags})
for w in root.findall('way'):
    ids=[int(n.attrib['ref']) for n in w.findall('nd')]
    if any(i not in nodes for i in ids): continue
    elements.append({'type':'way','id':int(w.attrib['id']),'nodes':ids,'tags':{t.attrib['k']:t.attrib['v'] for t in w.findall('tag')},'geometry':[{'lat':float(nodes[i].attrib['lat']),'lon':float(nodes[i].attrib['lon'])} for i in ids]})
for rel in root.findall('relation'):
    tags={t.attrib['k']:t.attrib['v'] for t in rel.findall('tag')}
    if tags: elements.append({'type':'relation','id':int(rel.attrib['id']),'tags':tags,'members':[{'type':m.attrib['type'],'ref':int(m.attrib['ref']),'role':m.attrib.get('role','')} for m in rel.findall('member')]})
stamp=root.find('meta')
result={'version':.6,'generator':'Official OSM API XML conversion','acquiredAt':datetime.fromtimestamp(Path(sys.argv[1]).stat().st_mtime,timezone.utc).isoformat(),'osm3s':{'timestamp_osm_base':stamp.attrib.get('osm_base') if stamp is not None else None,'copyright':'© OpenStreetMap contributors, ODbL'},'elements':elements}
Path(sys.argv[2]).write_text(json.dumps(result,separators=(',',':')),encoding='utf-8')
print(f'Converted {len(elements)} tagged nodes and ways; OSM date {result["osm3s"]["timestamp_osm_base"]}')

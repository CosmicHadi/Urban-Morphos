"""Research spatial modules; geographic input, projected calculations."""
from shapely.geometry import shape, mapping
from shapely.ops import transform, unary_union, polygonize
from pyproj import Transformer
import numpy as np

def projector(lon,lat):
    epsg=(32600 if lat>=0 else 32700)+int((lon+180)//6)+1
    forward=Transformer.from_crs(4326,epsg,always_xy=True).transform
    backward=Transformer.from_crs(epsg,4326,always_xy=True).transform
    return forward,backward,epsg

def blocks(collection,center):
    """Polygonised road centreline faces, NOT cadastral blocks or parcels."""
    forward,backward,epsg=projector(*center)
    streets=[];buildings=[]
    for f in collection['features']:
        geom=transform(forward,shape(f['geometry']))
        if not geom.is_valid: continue
        kind=f.get('properties',{}).get('kind')
        if kind=='road' and geom.geom_type=='LineString': streets.append(geom)
        if kind=='building' and geom.geom_type=='Polygon': buildings.append(geom)
    footprints=unary_union(buildings)
    result=[]
    for i,b in enumerate(polygonize(unary_union(streets))):
        if b.area<100: continue
        coverage=b.intersection(footprints).area/b.area*100
        rect=b.minimum_rotated_rectangle
        c=list(rect.exterior.coords)
        sides=[np.linalg.norm(np.array(c[j+1])-c[j]) for j in range(4)]
        result.append({'type':'Feature','id':f'block/{i}','geometry':mapping(transform(backward,b)),'properties':{'kind':'block','area_m2':b.area,'width_m':min(sides),'length_m':max(sides),'coverage_pct':coverage,'building_count':sum(b.intersects(g) for g in buildings),'status':'Inferred','method':'Road-centreline polygonisation; not surveyed street-edge/cadastral block','crs':epsg,'permeability':None,'plot_size':None}})
    return {'type':'FeatureCollection','features':result}

def geometry_audit(collection):
    report=[]
    for f in collection['features']:
        try:
            g=shape(f['geometry'])
            if not g.is_valid or g.is_empty: report.append({'id':f.get('id'),'issue':'Invalid or empty geometry'})
        except Exception: report.append({'id':f.get('id'),'issue':'Unreadable geometry'})
    return report

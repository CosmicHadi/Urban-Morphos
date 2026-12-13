from pathlib import Path
import json
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
from .spatial import blocks, geometry_audit
from .ml import quality, cluster, predict

app=FastAPI(title='Adaptive Morphology Evidence API',version='0.1.0')
AREAS=[{'id':'al-jaddaf','center':[55.333,25.222],'utc_offset':4},{'id':'msheireb','center':[51.526,25.284],'utc_offset':3},{'id':'lusail','center':[51.531,25.405],'utc_offset':3},{'id':'kafd','center':[46.641,24.764],'utc_offset':3}]
class Matrix(BaseModel):
    rows:list[list[float]]=Field(max_length=10000)
    k:int=Field(default=3,ge=2,le=10)
class Prediction(Matrix):
    target:list[float]
    groups:list[str]
    independent_labels:bool=False
class Spatial(BaseModel):
    collection:dict
    center:tuple[float,float]=(55.333,25.222)

@app.get('/health')
def health(): return {'status':'ok','prototype':True}
@app.get('/api/areas')
def areas(): return AREAS
@app.post('/api/blocks')
def get_blocks(payload:Spatial):
    try: return blocks(payload.collection,payload.center)
    except (ValueError,KeyError) as e: raise HTTPException(422,str(e))
@app.post('/api/audit')
def audit(payload:Spatial): return geometry_audit(payload.collection)
@app.post('/api/quality')
def get_quality(payload:Matrix):
    try: return quality(payload.rows)
    except ValueError as e: raise HTTPException(422,str(e))
@app.post('/api/cluster')
def get_cluster(payload:Matrix):
    try: return cluster(payload.rows,payload.k)
    except ValueError as e: raise HTTPException(422,str(e))
@app.post('/api/predict')
def get_prediction(payload:Prediction):
    try: return predict(payload.rows,payload.target,payload.groups,payload.independent_labels)
    except ValueError as e: raise HTTPException(422,str(e))

# The browser query module handles only calculated evidence. Free-text querying is
# intentionally absent until typed evidence retrieval and authentication exist.

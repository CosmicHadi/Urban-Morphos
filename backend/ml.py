"""Iterative quality inspection and spatially grouped predictive validation."""
import numpy as np
from sklearn.cluster import KMeans
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import adjusted_rand_score, mean_squared_error, mean_absolute_error, r2_score
from sklearn.model_selection import GroupKFold
from sklearn.dummy import DummyRegressor
from sklearn.linear_model import LinearRegression
from sklearn.ensemble import RandomForestRegressor, GradientBoostingRegressor

def quality(rows):
    a=np.asarray(rows,dtype=float)
    if a.ndim!=2 or not len(a): raise ValueError('Need a nonempty numeric observation matrix')
    missing=np.isnan(a).sum(axis=0).tolist()
    complete=a[np.isfinite(a).all(axis=1)]
    corr=np.corrcoef(complete,rowvar=False) if len(complete)>2 else None
    return {'observations':len(a),'missing_by_column':missing,'complete_rows':len(complete),'correlation':np.nan_to_num(corr,nan=0).tolist() if corr is not None else None,'warning':'Constant columns have undefined correlation; zero here is a display placeholder, not a finding.'}

def cluster(rows,k=3):
    a=np.asarray(rows,dtype=float)
    if a.ndim!=2 or len(a)<k or not np.isfinite(a).all(): raise ValueError('Complete numeric observations required; no silent imputation')
    x=StandardScaler().fit_transform(a)
    m=KMeans(n_clusters=k,n_init=10,random_state=41).fit(x)
    comparisons=[adjusted_rand_score(m.labels_,KMeans(n_clusters=k,n_init=10,random_state=s).fit_predict(x)) for s in [7,19,83]]
    return {'labels':m.labels_.tolist(),'centers_standardised':m.cluster_centers_.tolist(),'inertia':m.inertia_,'stability_ARI':comparisons,'warning':'Recurring pattern only; frequency is not performance.'}

def predict(rows,target,groups,independent_labels=False):
    if not independent_labels: return {'status':'No Data','reason':'Independent labelled observations and explicit audit confirmation required'}
    x=np.asarray(rows,dtype=float); y=np.asarray(target,dtype=float); groups=np.asarray(groups)
    if len(y)<100 or len(np.unique(groups))<4: return {'status':'No Data','reason':'Prototype guard: at least 100 labels and 4 independent spatial groups required; sufficiency must also be audited'}
    if len(x)!=len(y) or len(groups)!=len(y) or not np.isfinite(x).all() or not np.isfinite(y).all(): raise ValueError('Aligned complete finite data required')
    models={'mean_baseline':DummyRegressor(),'linear':LinearRegression(),'random_forest':RandomForestRegressor(n_estimators=100,random_state=41),'gradient_boosting':GradientBoostingRegressor(random_state=41)}
    scores={}
    for name,model in models.items():
        p=np.zeros(len(y))
        for train,test in GroupKFold(n_splits=min(5,len(np.unique(groups)))).split(x,y,groups):
            model.fit(x[train],y[train]);p[test]=model.predict(x[test])
        scores[name]={'RMSE':float(np.sqrt(mean_squared_error(y,p))),'MAE':float(mean_absolute_error(y,p)),'R2':float(r2_score(y,p))}
    return {'status':'Inferred','validation':'Spatial group cross-validation; input groups require manual audit','scores':scores,'warning':'Predictive association, not causation; SHAP not computed by this endpoint'}

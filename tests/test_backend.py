import unittest
from backend.spatial import blocks, geometry_audit
from backend.ml import predict, cluster

class ResearchValidationTests(unittest.TestCase):
    def test_centreline_faces_are_explicitly_inferred(self):
        ring=[[55.33,25.22],[55.331,25.22],[55.331,25.221],[55.33,25.221],[55.33,25.22]]
        features=[{'id':'road','type':'Feature','geometry':{'type':'LineString','coordinates':ring},'properties':{'kind':'road'}}]
        result=blocks({'type':'FeatureCollection','features':features},[55.33,25.22])
        self.assertEqual(len(result['features']),1)
        p=result['features'][0]['properties']
        self.assertEqual(p['status'],'Inferred')
        self.assertTrue(9000<p['area_m2']<13000)
        self.assertIsNone(p['permeability'])
    def test_prediction_refuses_missing_independent_labels(self):
        result=predict([[1],[2]],[3,4],['a','b'])
        self.assertEqual(result['status'],'No Data')
    def test_cluster_returns_seed_stability(self):
        result=cluster([[0,0],[0,.1],[10,10],[10,10.1]],2)
        self.assertEqual(len(result['stability_ARI']),3)
        self.assertTrue(all(v>.99 for v in result['stability_ARI']))
    def test_geometry_audit_flags_bow_tie(self):
        f={'id':'invalid','geometry':{'type':'Polygon','coordinates':[[[0,0],[1,1],[0,1],[1,0],[0,0]]]}}
        self.assertEqual(geometry_audit({'features':[f]})[0]['id'],'invalid')

if __name__=='__main__': unittest.main()

import { diagramMapSVG } from './map-output.js';
// The site's feature data is sent once and kept here; later thumbnails for the same site
// arrive with `reuseData` instead of another full copy of every feature.
let siteData = null;
self.onmessage = ({ data }) => {
  try {
    const scene = data.scene;
    if (data.reuseData) {
      if (!siteData) throw Error('Preview data is unavailable.');
      scene.data = siteData;
    } else siteData = scene.data;
    self.postMessage({ drawing: diagramMapSVG(scene) });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};

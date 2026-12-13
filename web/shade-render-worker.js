import { shadeDrawing } from './shade-drawing.js';
let prepared, result;
self.onmessage = ({ data }) => {
  try {
    if (data.prepared) prepared = data.prepared;
    if (data.result) result = data.result;
    result.frames[data.index] = data.frame;
    const left = shadeDrawing(prepared, result, {
        ...data.config,
        ...data.mapViews.left,
        coverageOutline: false,
      }),
      right = shadeDrawing(prepared, result, {
        ...data.config,
        ...data.mapViews.right,
        combined: true,
      });
    self.postMessage({ id: data.id, left, right });
  } catch (error) {
    self.postMessage({ id: data.id, error: error.message });
  }
};

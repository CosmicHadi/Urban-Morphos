// Mask only the outside ground/basemap. Extruded buildings must render above it.
export function placeGroundMask(map) {
  if (!map.getLayer?.('screen-mask')) return;
  const layers = map.getStyle?.()?.layers || [],
    mask = layers.findIndex((l) => l.id === 'screen-mask'),
    anchor = layers.findIndex((l) => l.id === 'area-fill');
  if (anchor >= 0 && mask !== anchor - 1) map.moveLayer('screen-mask', 'area-fill');
}
export const solidBuildingOpacity = () => 1;

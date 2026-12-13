// Selection hypotheses are prompts for inspecting each saved window, not claims
// that every part of its named neighbourhood has the same morphology.
export const referenceSelection = {
  'dubai-marina': { condition: 'Waterfront edge and taller massing', relevance: 'Compare open-water exposure with landward pedestrian shade.' },
  'downtown-dubai': { condition: 'Central mixed-use streets', relevance: 'Examine links between building frontages, entrances and public space.' },
  'business-bay': { condition: 'Canal-side streets with varied massing', relevance: 'Compare inland approaches with waterfront connections.' },
  'al-barsha': { condition: 'Residential and service streets', relevance: 'Include everyday journeys away from the main waterfront districts.' },
  'al-fahidi': { condition: 'Compact historic street fabric', relevance: 'Test a contrasting pattern of enclosure and pedestrian space.' },
};

const bearingDifference = (a, b) => Math.min(Math.abs(a - b), 180 - Math.abs(a - b));
export function streetSelectionReasons(streets = []) {
  return streets.map((street, index) => {
    const bearing = Number.isFinite(street.angle) ? `${street.angle.toFixed(1)}° clockwise from north` : 'bearing unavailable';
    const others = streets.filter((_, i) => i !== index && Number.isFinite(street.angle) && Number.isFinite(streets[i].angle));
    const distinct = others.length ? Math.max(...others.map(other => bearingDifference(street.angle, other.angle))) : null;
    const alignment = distinct == null ? 'Alignment contrast not established' : distinct >= 22.5 ? 'Adds an alignment contrast' : 'Nearly parallel to the other selected streets; review frontage and location before treating it as a distinct condition';
    return { id: street.id, name: street.name, bearing, alignment,
      enclosure: Number.isFinite(street.frontageMedian) ? `Median mapped frontage height ${street.frontageMedian.toFixed(1)} m` : 'Frontage-height distinction not recorded',
      source: street.evidence || 'Mapped OSM street geometry; selection rationale requires site inspection' };
  });
}

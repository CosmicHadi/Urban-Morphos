export const researchSections = [
  {
    "id": "setup",
    "name": "Study Setup",
    "description": "Select the city, boundary and source data.",
    "tools": [
      [
        "setup",
        "Study Area",
        "site",
        "setup"
      ],
      [
        "assumptions",
        "Data sources",
        "workflow",
        "assumptions"
      ],
      [
        "projects",
        "Projects",
        "workflow",
        "projects"
      ]
    ]
  },
  {
    "id": "form",
    "name": "Urban Form",
    "description": "Analyse building configuration, land use and urban grain.",
    "tools": [
      [
        "morphology",
        "Maps",
        "site",
        "diagram"
      ],
      [
        "building-use",
        "Building use",
        "context",
        "program",
        {
          "mode": "use",
          "tools": [
            "program"
          ],
          "parentTool": "morphology"
        }
      ],
      [
        "primary",
        "Street measures",
        "workflow",
        "primary"
      ],
      [
        "profile",
        "Sections",
        "site",
        "section"
      ],
      [
        "explode",
        "Exploded layers",
        "site",
        "explode",
        {
          "parentTool": "profile"
        }
      ],
      [
        "form-ratios",
        "Context",
        "site",
        "ratios"
      ],
      [
        "uses",
        "Mapped places",
        "context",
        "activity",
        {
          "tools": [
            "activity",
            "publicspaces"
          ],
          "parentTool": "form-ratios"
        }
      ]
    ]
  },
  {
    "id": "access",
    "name": "Access & Activity",
    "description": "Analyse networks, destinations and reachable services.",
    "tools": [
      [
        "network",
        "Networks",
        "site",
        "diagram"
      ],
      [
        "routes-spaces",
        "Routes & Spaces",
        "workflow",
        "routes-spaces"
      ],
      [
        "periods",
        "Activity Periods",
        "workflow",
        "periods"
      ],
      [
        "access-tools",
        "Access Analysis",
        "context",
        "walkability",
        {
          "tools": [
            "walkability",
            "isochrones",
            "syntax",
            "pedflow",
            "transit"
          ]
        }
      ]
    ]
  },
  {
    "id": "environment",
    "name": "Environment",
    "description": "Investigate climate, shade and street sections.",
    "tools": [
      [
        "climate",
        "Climate",
        "site",
        "analysis"
      ],
      [
        "shade",
        "Solar & Shade",
        "shade",
        null
      ],
      [
        "exposure",
        "Sunlight",
        "context",
        "insolation",
        {
          "tools": [
            "insolation"
          ],
          "parentTool": "shade"
        }
      ],
      [
        "street",
        "Street study",
        "street",
        null
      ]
    ]
  },
  {
    "id": "comparison",
    "name": "Compare",
    "description": "Compare matched city-site samples and completed studies.",
    "tools": [
      [
        "compare",
        "Compare areas",
        "site",
        "compare"
      ]
    ]
  }
];
export const contextScopes = {
  form: ['program', 'activity', 'publicspaces'],
  access: [
    'walkability',
    'syntax',
    'pedflow',
    'carflow',
    'transit',
    'cycling',
    'isochrones',
    'noise',
  ],
  environment: ['insolation', 'wind', 'heat'],
};
export const researchSection = (id) =>
  researchSections.find((s) => s.id === id) || researchSections[0];
export function researchRoute(section, tool) {
  const s = researchSection(section),
    t = s.tools.find((t) => t[0] === tool) || s.tools[0];
  return {
    section: s.id,
    tool: t[0],
    label: t[4]?.parentTool
      ? s.tools.find((p) => p[0] === t[4].parentTool)?.[1] + ' / ' + t[1]
      : t[1],
    program: t[2],
    target: t[3],
    options: t[4] || null,
  };
}
const networkPresets = new Set([
  'traffic',
  'noise',
  'business',
  'facilities',
  'congestion',
  'walkshed',
]);
const environmentalPresets = new Set([
  'wind',
  'sunpath',
  'shadow',
  'sunhours',
  'radiation',
  'comfort',
  'sky',
  'flood',
  'temperature',
]);
export function diagramSection(preset) {
  return networkPresets.has(preset)
    ? 'access'
    : environmentalPresets.has(preset)
      ? 'environment'
      : 'form';
}
export function layerInSection(section, layer) {
  const group = layer.group,
    key = layer.key;
  if (['base', 'text', 'boundary', 'background'].includes(group)) return true;
  if (section === 'setup') return true;
  if (group === 'environment')
    return section === 'environment'
      ? !['slope', 'ndvi', 'population', 'congestion', 'walkshed', 'trees'].includes(key)
      : section === 'access'
        ? ['congestion', 'walkshed'].includes(key)
        : section === 'form'
          ? ['slope', 'ndvi', 'population', 'trees', 'view'].includes(key)
          : false;
  if (section === 'comparison') return ['building', 'traffic', 'green', 'water'].includes(group);
  if (section === 'form' && group === 'traffic' && key === 'hierarchy') return true;
  if (section === 'access')
    return ['building', 'traffic', 'facilities', 'businesses'].includes(group);
  if (section === 'environment') return ['building', 'green', 'water'].includes(group);
  return [
    'building',
    'building-info',
    'cadastre',
    'green',
    'water',
    'contour',
    'infrastructure',
  ].includes(group);
}
export function ratioInSection(section, name) {
  return section === 'access'
    ? ['Transport', 'Facilities'].includes(name)
    : !['Transport', 'Facilities'].includes(name);
}
export const legacyResearchRoute = (program) =>
  program === 'shade'
    ? researchRoute('environment', 'shade')
    : program === 'street'
      ? researchRoute('environment', 'street')
      : program === 'context'
        ? researchRoute('access', 'access-tools')
        : researchRoute('form', 'morphology');

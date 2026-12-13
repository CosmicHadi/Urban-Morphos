export const contextCategories = [
  {
    id: 'people',
    name: 'Use & People',
    tools: [
      ['program', 'Land use program'],
      ['activity', 'Activity points'],
      ['publicspaces', 'Public spaces'],
      ['walkability', 'Walkability'],
    ],
  },
  {
    id: 'movement',
    name: 'Movement',
    tools: [
      ['syntax', 'Space syntax'],
      ['pedflow', 'Pedestrian movement potential'],
      ['carflow', 'Vehicle movement scenario'],
      ['transit', 'Public transport'],
      ['cycling', 'Cycling'],
      ['isochrones', 'Isochrones'],
      ['noise', 'Traffic noise'],
    ],
  },
  {
    id: 'environment',
    name: 'Environment',
    tools: [
      ['insolation', 'Insolation & shadows'],
      ['wind', 'Pedestrian wind'],
      ['heat', 'Heat island'],
    ],
  },
  { id: 'view', name: 'View', tools: [] },
];
export const contextTool = (id) =>
  contextCategories
    .flatMap((c) => c.tools.map(([id, name]) => ({ id, name, category: c.id })))
    .find((t) => t.id === id);
const field = (id, label, type, items, value, note = '') => ({
  id,
  label,
  type,
  items,
  value,
  note,
});
export function toolControls(id) {
  const select = (id, label, items, value) => field(id, label, 'select', items, value),
    number = (id, label, value, min = 0, max = 100000, step = 1) => ({
      ...field(id, label, 'number', null, value),
      min,
      max,
      step,
    }),
    check = (id, label, value) => field(id, label, 'checkbox', null, value),
    modes = (items) => select('mode', 'Measure', items, items[0][0]),
    time = () =>
      select(
        'time',
        'Time of day',
        [
          ['8', 'Morning · 08:00'],
          ['13', 'Midday · 13:00'],
          ['18', 'Evening · 18:00'],
          ['22', 'Night · 22:00'],
        ],
        '13',
      );
  const categories = [
    ['all', 'All services'],
    ['Groceries', 'Groceries'],
    ['Food and drink', 'Food & drink'],
    ['Health', 'Health'],
    ['Education', 'Education'],
    ['Sport and leisure', 'Parks, sport & leisure'],
    ['Transport', 'Transit'],
    ['Shops', 'Shops'],
    ['Services', 'Services'],
    ['Culture', 'Culture'],
  ];
  return (
    {
      program: [
        modes([
          ['use', 'Building use'],
          ['landuse', 'Mapped land use'],
          ['cover', 'Satellite land cover · 2021'],
          ['mix', 'Use mix'],
          ['source', 'Source coverage'],
        ]),
        check('places', 'Show activity places', true),
      ],
      activity: [
        modes([
          ['points', 'Points'],
          ['density', 'Density'],
          ['diversity', 'Diversity'],
        ]),
        select('category', 'Category', categories, 'all'),
      ],
      population: [
        modes([
          ['residents', 'Residents'],
          ['density', 'Residential density'],
          ['jobs', 'Jobs'],
          ['jobdensity', 'Job density'],
        ]),
        check('scenario', 'Enable floor-area scenario', false),
        number('livingSpace', 'Living space / person · m²', 35, 10, 150),
        number('jobSpace', 'Floor area / job · m²', 30, 5, 200),
      ],
      economy: [
        modes([
          ['index', 'Recorded value'],
          ['price', 'Sale price / m²'],
          ['rent', 'Rent / m²'],
        ]),
      ],
      access: [
        select(
          'minutes',
          'Walking time · min',
          [
            [5, '5'],
            [10, '10'],
            [15, '15'],
            [20, '20'],
          ],
          15,
        ),
        select('category', 'Services', categories, 'all'),
      ],
      publicspaces: [
        modes([
          ['mapped', 'Mapped public spaces'],
          ['quality', 'Recorded amenity tags'],
          ['active', 'Nearby active edges'],
          ['access', 'Walking access'],
          ['green', 'Green share'],
        ]),
      ],
      walkability: [
        select(
          'measure',
          'Indicator',
          [
            ['access', 'Reachable daily services'],
            ['connectivity', 'Network connectivity'],
            ['sidewalk', 'Mapped sidewalk evidence'],
          ],
          'access',
        ),
        select(
          'minutes',
          'Walking time · min',
          [
            [5, '5'],
            [10, '10'],
            [15, '15'],
            [20, '20'],
          ],
          15,
        ),
      ],
      syntax: [
        select(
          'mode',
          'Calculation',
          [
            ['angular', 'Angular segment analysis'],
            ['metric', 'Metric network measures'],
          ],
          'angular',
        ),
        select(
          'measure',
          'Angular measure',
          [
            ['nain', 'NAIN · integration'],
            ['nach', 'NACH · choice'],
            ['meanDepth', 'Mean angular depth'],
          ],
          'nain',
        ),
        select(
          'network',
          'Network',
          [
            ['walking', 'Walking'],
            ['driving', 'Driving'],
          ],
          'walking',
        ),
        select(
          'radius',
          'Radius · m',
          [
            [400, '400'],
            [800, '800'],
            [1200, '1200'],
            [2000, '2000'],
          ],
          800,
        ),
        select(
          'metricMeasure',
          'Metric measure',
          [
            ['reach', 'Reach'],
            ['integration', 'Closeness'],
            ['choice', 'Betweenness'],
          ],
          'reach',
        ),
      ],
      pedflow: [
        time(),
        number('trips', 'Trips / mapped origin / hour', 2, 0, 20, 0.25),
        check('scenario', 'Model routed trips (estimated)', true),
        select(
          'style',
          'Display',
          [
            ['lines', 'Lines by volume'],
            ['heat', 'Heatmap'],
          ],
          'lines',
        ),
      ],
      carflow: [
        time(),
        number('carShare', 'Scenario car share · %', 35, 0, 100),
        number('trips', 'Trips / mapped origin / hour', 2, 0, 20, 0.25),
        check('scenario', 'Model routed trips (estimated)', true),
        select(
          'style',
          'Display',
          [
            ['lines', 'Lines by volume'],
            ['heat', 'Heatmap'],
          ],
          'lines',
        ),
      ],
      transit: [
        modes([
          ['access', 'Walking access'],
          ['stops', 'Stops & stations'],
          ['routes', 'Mapped routes'],
        ]),
        select(
          'transitMode',
          'Transit mode',
          [
            ['all', 'All'],
            ['bus', 'Bus'],
            ['tram', 'Tram'],
            ['rail', 'Rail / metro'],
            ['ferry', 'Ferry'],
          ],
          'all',
        ),
      ],
      cycling: [
        modes([
          ['infrastructure', 'Infrastructure'],
          ['stress', 'Traffic-stress proxy'],
        ]),
        check('showAll', 'Show streets without infrastructure', true),
      ],
      isochrones: [
        select(
          'travel',
          'Travel',
          [
            ['walking', 'Walking'],
            ['cycling', 'Cycling'],
            ['driving', 'Driving'],
          ],
          'walking',
        ),
        select(
          'minutes',
          'Reach · minutes',
          [
            [5, '5'],
            [10, '10'],
            [15, '15'],
            [20, '20'],
            [30, '30'],
          ],
          15,
        ),
      ],
      parking: [
        check('includePrivate', 'Include mapped private parking', false),
        check('estimate', 'Estimate capacity from mapped area', false),
        number('carOwnership', 'Scenario cars / 1,000 people', 300, 0, 1000),
      ],
      insolation: [
        modes([
          ['hours', 'Ground sunlight hours'],
          ['shadows', 'Selected-time shadows'],
        ]),
        field('date', 'Study date', 'date', null, '2026-03-20'),
        number('hour', 'Solar time · hour', 12, 0, 24, 0.5),
        number('norm', 'Sunlight threshold · hours', 2, 0, 12, 0.5),
      ],
      wind: [field('date', 'Weather day', 'date', null, new Date().toISOString().slice(0, 10))],
      noise: [
        modes([
          ['observed', 'Supplied noise observations'],
          ['proxy', 'Road-proximity screening'],
        ]),
        time(),
      ],
      rain: [
        select(
          'mode',
          'Calculation',
          [
            ['simulation', 'Terrain water simulation'],
            ['screening', 'Runoff screening'],
          ],
          'simulation',
        ),
        select(
          'view',
          'Display',
          [
            ['anim', 'Live water'],
            ['max', 'Maximum depth'],
            ['end', 'After the storm'],
            ['flow', 'Runoff flow'],
          ],
          'anim',
        ),
        select(
          'rain',
          'Rain intensity · mm/h',
          [
            [15, '15 · shower'],
            [30, '30 · heavy'],
            [60, '60 · cloudburst'],
            [100, '100 · extreme'],
          ],
          30,
        ),
        number('duration', 'Duration · hours', 1, 0.25, 6, 0.25),
        select(
          'drain',
          'Drainage allowance · mm/h',
          [
            [0, 'None'],
            [10, '10 · weak'],
            [20, '20 · normal'],
            [35, '35 · good'],
          ],
          0,
        ),
      ],
      green: [
        modes([
          ['trees', 'Mapped trees'],
          ['cover', 'Satellite tree / vegetation cover · 2021'],
          ['canopy', 'Supplied canopy cover'],
          ['parks', 'Distance to mapped green space'],
        ]),
      ],
      heat: [
        modes([
          ['observed', 'Supplied surface temperature'],
          ['proxy', 'Surface-cover screening'],
        ]),
      ],
      solar: [
        modes([
          ['irradiation', 'Annual horizontal irradiation'],
          ['yield', 'Roof PV scenario'],
        ]),
        number('coverage', 'Usable roof area · %', 60, 0, 100),
        number('efficiency', 'PV efficiency · %', 20, 1, 35),
        number('performance', 'System performance ratio · %', 80, 1, 100),
      ],
    }[id] || []
  );
}

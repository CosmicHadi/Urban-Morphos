import { studyCity } from '../web/site-policy.js';
import { dayWindURL, parseDayWind } from '../web/daily-wind.js';
// Authenticated fixed-provider day-weather adapter; never accepts a remote URL.
export async function dayWindResponse(request, { fetcher = fetch } = {}) {
  const json = (status, error) =>
      new Response(JSON.stringify({ error }), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    url = new URL(request.url);
  if (url.pathname !== '/api/day-wind') return null;
  if (request.method !== 'GET') return json(405, 'Use GET for day weather.');
  const city = studyCity(url.searchParams.get('city')),
    lat = Number(url.searchParams.get('lat')),
    lon = Number(url.searchParams.get('lon')),
    date = url.searchParams.get('date');
  if (
    !city ||
    !url.searchParams.has('lat') ||
    !url.searchParams.has('lon') ||
    ![lat, lon].every(Number.isFinite)
  )
    return json(400, 'Choose a valid five-city study location.');
  const study = { ...city, center: [lon, lat] };
  let source;
  try {
    source = dayWindURL(study, date);
  } catch (error) {
    return json(400, error.message);
  }
  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(25000)]),
      response = await fetcher(source.url, { signal, redirect: 'manual' });
    if (!response.ok) {
      await response.body?.cancel();
      return json(
        response.status === 429 ? 429 : 502,
        'Day-weather source returned HTTP ' + response.status + '. Retry this date.',
      );
    }
    if (Number(response.headers.get('content-length')) > 256000) {
      await response.body?.cancel();
      return json(502, 'Day-weather response exceeded its size limit.');
    }
    const reader = response.body?.getReader();
    if (!reader) throw Error('Missing weather body');
    const chunks = [];
    let count = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      count += value.byteLength;
      if (count > 256000) {
        await reader.cancel();
        throw Error('Day-weather response exceeded its size limit.');
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(count);
    let offset = 0;
    for (const b of chunks) {
      bytes.set(b, offset);
      offset += b.length;
    }
    const text = new TextDecoder().decode(bytes),
      data = JSON.parse(text);
    parseDayWind(data, study, date, source);
    return new Response(text, {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=300' },
    });
  } catch (error) {
    if (request.signal.aborted) return json(499, 'Day-weather request cancelled.');
    return json(
      502,
      error.name === 'TimeoutError' ? 'Day-weather request timed out.' : error.message,
    );
  }
}

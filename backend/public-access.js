// Open access is the default for the free, open-source release: anyone can view, search and
// read the example project. Saving data still requires the password session. A deployment can
// switch to private mode with URBAN_PUBLIC_ACCESS=false (the desktop build does).
export const publicAccess = (env) => env.URBAN_PUBLIC_ACCESS !== 'false';
// The entry page stays; only its password form is replaced by a short description,
// a four-step workflow and an "Enter workspace" button.
const OPEN_ENTRY = `<div class="entry-open reveal">
            <p class="entry-about">A free, open-source tool that shows when and where buildings shade the sidewalks of a neighbourhood, so street layouts can be compared hour by hour.</p>
            <ol class="entry-workflow">
              <li><b>1</b> Choose a city</li>
              <li><b>2</b> Draw a study area</li>
              <li><b>3</b> Load open map data</li>
              <li><b>4</b> Compare shade by hour</li>
            </ol>
            <button class="entry-enter" id="enter-open" type="button">Enter workspace <svg class="arrow-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19 19 5M5 5h14v14" /></svg></button>
          </div>`;
export function publicShell(html) {
  const start = html.indexOf('<form id="login-form"'),
    end = html.indexOf('</form>', start);
  if (start >= 0 && end > start) html = html.slice(0, start) + OPEN_ENTRY + html.slice(end + 7);
  return html
    .replace('<html ', '<html data-access="public" ')
    .replaceAll('PRIVATE WORKSPACE', 'FREE AND OPEN-SOURCE');
}

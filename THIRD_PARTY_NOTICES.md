# Third-party notices

`web/vendor/clipper.js` wraps the CommonJS distribution of `clipper-lib` 6.4.2 as an ES module (package SHA-1 `f2444d87913aaea8312f9e26421b0843f4149e87`). Upstream: https://github.com/junmer/clipper-lib. Its embedded copyright, Boost Software License 1.0 and JSBN attribution notices are retained. It supplies a millimetre integer-coordinate fallback only when floating-point shade-boundary union fails on nearly coincident geometry; it does not change calculated shade durations.

`web/vendor/transliteration.js` is the browser ESM distribution of `transliteration` 2.3.5, obtained from the npm registry (package SHA-1 `8f92309575f69e4a8a525dab4ff705ebcf961c45`). Upstream: https://github.com/yf-hk/transliteration. MIT license is retained in `web/vendor/transliteration-LICENSE.txt`.

This self-contained, offline Unicode romanizer is used only when a mapped proper name has no supplied English label. Romanized names are not represented as official translations. Native source names remain available in feature properties. No translation service receives site data.

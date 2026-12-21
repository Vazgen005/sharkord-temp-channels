# Third-party notices

This project is licensed under **GPL-3.0-only**; see [LICENSE](LICENSE).
Vendored Sharkord code and dependencies retain their original licenses.

The vendored SDK/shared sources are from
[Sharkord v0.0.35](https://github.com/Sharkord/sharkord/tree/v0.0.35),
commit `0ab00eb30cfe7087b6c63fd7f96773974acac931`. Their original license
is also preserved in `vendor/LICENSE`. The shared barrel omits the unused
application-router export; upstream tests and fixtures are not included.
See `docs/RELEASE.md` for the compatibility audit.

The released source tree references the following MIT-licensed components.
Unused components may be removed from production bundles by tree-shaking.

| Component  | Copyright                                            |
| ---------- | ---------------------------------------------------- |
| Sharkord   | Copyright (c) 2025 Sharkord Team                     |
| Zod        | Copyright (c) 2025 Colin McDonnell                   |
| linkify-it | Copyright (c) 2015 Vitaly Puzrin                     |
| uc.micro   | Copyright Mathias Bynens <https://mathiasbynens.be/> |
| js-sha256  | Copyright (c) 2014–2026 Chen, Yi-Cyuan               |

## MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

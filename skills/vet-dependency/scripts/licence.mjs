/*
 * Reads a stated licence. Only an SPDX expression made of known identifiers comes back as text, in its canonical
 * spelling; anything else is reported as stated but non-standard, because the field is free text written by the
 * publisher. A few long names that PyPI classifiers and old manifests use are translated.
 */
const FAMILY = (id) => [id, `${id}-only`, `${id}-or-later`];
const IDS = [
  ...'0BSD AFL-3.0 Apache-1.1 Apache-2.0 Artistic-1.0 Artistic-2.0 BlueOak-1.0.0 BSD-1-Clause BSD-2-Clause BSD-2-Clause-Patent BSD-3-Clause BSD-3-Clause-Clear BSD-4-Clause BSL-1.0 BUSL-1.1 bzip2-1.0.6 CC0-1.0 CC-BY-3.0 CC-BY-4.0 CC-BY-SA-3.0 CC-BY-SA-4.0 CC-BY-NC-4.0 CDDL-1.0 CDDL-1.1 curl ECL-2.0 Elastic-2.0 EPL-1.0 EPL-2.0 EUPL-1.1 EUPL-1.2 FTL HPND ICU ISC JSON libpng-2.0 MIT MIT-0 MIT-CMU MPL-1.1 MPL-2.0 MS-PL MS-RL NCSA OFL-1.1 OLDAP-2.8 OpenSSL PHP-3.01 PostgreSQL PSF-2.0 Python-2.0 Python-2.0.1 Ruby SSPL-1.0 TCL Unicode-3.0 Unicode-DFS-2016 Unlicense UPL-1.0 Vim W3C W3C-20150513 WTFPL X11 Zlib ZPL-2.1'.split(' '),
  ...['GPL-2.0', 'GPL-3.0', 'LGPL-2.0', 'LGPL-2.1', 'LGPL-3.0', 'AGPL-3.0'].flatMap(FAMILY)
];
const KNOWN = new Map(IDS.map((id) => [id.toLowerCase(), id]));
const EXCEPTIONS = new Map(['Classpath-exception-2.0', 'LLVM-exception', 'GCC-exception-3.1', 'OpenSSL-exception', 'Font-exception-2.0'].map((id) => [id.toLowerCase(), id]));
const LONG = new Map(
  Object.entries({
    'MIT': ['mit license', 'the mit license', 'the mit license (mit)'],
    'Apache-2.0': ['apache 2.0', 'apache-2', 'apache license 2.0', 'apache license, version 2.0', 'apache software license', 'apache software license 2.0'],
    'BSD-3-Clause': ['bsd 3-clause', '3-clause bsd license', 'bsd 3-clause license', 'new bsd license'],
    'ISC': ['isc license', 'isc license (iscl)'],
    'MPL-2.0': ['mozilla public license 2.0 (mpl 2.0)'],
    'PSF-2.0': ['python software foundation license'],
    'GPL-3.0-only': ['gnu general public license v3 (gplv3)'],
    'GPL-3.0-or-later': ['gnu general public license v3 or later (gplv3+)'],
    'AGPL-3.0-only': ['gnu affero general public license v3']
  }).flatMap(([id, names]) => names.map((n) => [n, id]))
);

export function spdx(value) {
  const text = String(value).trim();
  if (!text || text.length > 200) return null;
  if (LONG.has(text.toLowerCase())) return LONG.get(text.toLowerCase());
  const out = [];
  let depth = 0;
  let want = 'id';
  for (const token of text.match(/[()]|[^\s()]+/g)) {
    if (want === 'id' && token === '(') depth++;
    else if (want === 'id' || want === 'exception') {
      const plus = want === 'id' && token.endsWith('+');
      const id = want === 'id' ? KNOWN.get((plus ? token.slice(0, -1) : token).toLowerCase()) : EXCEPTIONS.get(token.toLowerCase());
      if (!id) return null;
      out.push(plus ? `${id}+` : id);
      want = want === 'id' ? 'after' : 'join';
      continue;
    } else if (token === ')' && depth > 0) {
      depth--;
      want = 'join';
    } else if (/^(and|or)$/i.test(token)) want = 'id';
    else if (/^with$/i.test(token) && want === 'after') want = 'exception';
    else return null;
    out.push(token === '(' || token === ')' ? token : token.toUpperCase());
  }
  if (depth !== 0 || want === 'id' || want === 'exception') return null;
  return out.join(' ').replace(/\( /g, '(').replace(/ \)/g, ')');
}

export function licence(...places) {
  const stated = places.map((p) => p.filter((v) => typeof v === 'string' && v.trim())).filter((p) => p.length);
  for (const place of stated) {
    const ids = [...new Set(place.map(spdx))];
    if (!ids.includes(null)) return { stated: true, id: ids.length === 1 ? ids[0] : ids.map((id) => (id.includes(' ') ? `(${id})` : id)).join(' AND ') };
  }
  return { stated: stated.length > 0, id: null };
}

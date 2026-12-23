// Estimates sung syllables from spelling, so counts update instantly and offline. English spelling is irregular:
// rules cover the common patterns and EXCEPTIONS lists words that break them.
const EXCEPTIONS = new Map(Object.entries({
  1: 'clothes eye eyes eyed queue queues vs yeah',
  2: 'business businessman wednesday evening evenings chocolate every different diamond diamonds science cafe maybe naked wicked rugged jagged ragged crooked wretched beloved ok okay tv dj mc mr mrs dr argue rescue value statue virtue issue tissue venue someone lion lions chaos duo naive cashier soldier soldiers goin doin bein seein nike goddamn persuade',
  3: 'area areas recipe recipes karate coyote coyotes finale versace beyonce anyone everyone everything oasis koala museum hawaii genuine element elements implement supplement complement suicide patio avenue continue continued interesting comfortable scientist'
}).flatMap(([count, words]) => words.split(' ').map(word => [word, Number(count)])));
const INTERJECTIONS = /^(?:h+m+|m+h*m*|s+h+|b+r+|p+f+t*|p+s+t+|n+th|t+s+k+|g+r+|z+)$/;
const COMPOUND = /([aeiouy][^aeiouy]+)e(?=(?:thing|some|where|body|times?|man|men|land|works?|way|day|boy|girl|ball|walk|ship|fly|light|line|box|birds?|house|town|made|proof|stone|book|board|back|style|guard|what|how|ful|less|ness|ty)(?:s|ly|ness)?$)/;
const ONES = [0, 1, 1, 1, 1, 1, 1, 2, 1, 1, 1, 3, 1, 2, 2, 2, 2, 3, 2, 2];

function spokenNumber(digits) {
  if (/^0/.test(digits) || digits.length > 6) return [...digits].reduce((total, digit) => total + (digit === '0' ? 2 : ONES[digit]), 0);
  const value = Number(digits);
  if (value < 20) return ONES[value];
  if (value < 100) return (value >= 70 && value < 80 ? 3 : 2) + ONES[value % 10];
  // Said the way people say them: 808 is "eight oh eight" and 1999 is "nineteen ninety-nine".
  if (value < 1000) return ONES[Math.floor(value / 100)] + (value % 100 === 0 ? 2 : value % 100 < 10 ? 1 + ONES[value % 10] : spokenNumber(String(value % 100)));
  if (value > 1099 && value < 2100 && !(value >= 2000 && value < 2010)) return spokenNumber(String(Math.floor(value / 100))) + (value % 100 === 0 ? 2 : value % 100 < 10 ? 1 + ONES[value % 10] : spokenNumber(String(value % 100)));
  return spokenNumber(String(Math.floor(value / 1000))) + 2 + (value % 1000 ? spokenNumber(String(value % 1000)) : 0);
}

function wordSyllables(raw) {
  const number = raw.match(/^(\d+)(.*)$/);
  if (number) return spokenNumber(number[1]) + (/^(?:s|st|nd|rd|th|k)?$/.test(number[2]) ? (number[2] === 'k' ? 1 : 0) : wordSyllables(number[2]));
  const word = raw.replace(/'/g, '').replace(/[^a-z]/g, '');
  if (!word) return 0;
  if (EXCEPTIONS.has(word)) return EXCEPTIONS.get(word);
  const possessive = raw.match(/^(.+)'s$/);
  if (possessive && EXCEPTIONS.has(possessive[1])) return EXCEPTIONS.get(possessive[1]);
  if (!/[aeiouy]/.test(word)) return word.length <= 4 && !INTERJECTIONS.test(word) ? [...word].reduce((total, letter) => total + (letter === 'w' ? 3 : 1), 0) : 1;

  const spoken = word.replace(COMPOUND, '$1').replace(/(^|[^aeiouy])ever(?=y)/, '$1evr');
  let count = spoken.match(/[aeiouy]+/g)?.length || 1;
  const has = pattern => pattern.test(spoken);
  // Letters that are written but not sung.
  if (has(/[^aeiouy]e$/) && !has(/[^aeiouylr]le$/) && !has(/[bcgt]re$/)) count -= 1;
  else if (has(/[^aeiouy]es$/) && !has(/(?:[sxzcg]|[cs]h)es$/) && !has(/[^aeiouylr]les$/)) count -= 1;
  else if (has(/[^aeiouy]ed$/) && !has(/(?:[td]|[^aeiouylr]l|[^aeiouyr]r)ed$/)) count -= 1;
  if (has(/[aeiouy].*[gq]ues?$/)) count -= 1;
  if (has(/[aeiouy][^aeiouy]*[^aeiouyl]e(?:ly|ment|ments)$/)) count -= 1;
  // Neighbouring vowels that are sung separately.
  for (const pattern of [
    /[^cts]ia(?!ge)/, /io$|ios$|^lion|[^cstgxln]io/, /[dmrvl]iu/, /(?<!^p|l|j|[gk]|^y|s)eo(?!ple)|^geo(?!rge)/, /[^gq]ua(?!de)/, /[^gq]ue[lnt]/, /[rl]ui[nd]/,
    /creat(?!ure)|^react|^idea|theat|reali/, /coop/, /poe[mt]/, /[aeou]y[aeou](?!d$|s$)/, /[^aeouwy]yer/, /[aeiouy]ing/, /[^aeiou]yin$/,
    /[^cst]ie(?:t|nce|nt)/, /[aeiouy].*[^aeiouct]ie(?:r|st)$/, /[^cstgx]uous/, /[ae]ic$/, /(?:th|s)ms?$/
  ]) if (has(pattern)) count += 1;
  if (/[dst]n't$|[dt]'(?:ve|ll|d)$/.test(raw) && !/[aeiouy][^aeiouy]*[aeiouy].*'(?:ve)$/.test(raw)) count += 1;
  return Math.max(1, count);
}

export function countSyllables(text) {
  return (String(text ?? '').normalize('NFKD').replace(/\p{M}/gu, '').replace(/\[[^\]]*\]/g, ' ').replace(/[’‘`]/g, "'").replace(/(\d),(?=\d{3})/g, '$1').toLowerCase().match(/[a-z0-9]+(?:'[a-z]+)*/g) || [])
    .reduce((total, word) => total + wordSyllables(word), 0);
}

// What the bars around this one usually run to, or null when there is nothing to compare with.
export function usualSyllables(counts) {
  const sorted = counts.filter(count => count > 0).sort((a, b) => a - b);
  return sorted.length < 2 ? null : sorted[Math.floor(sorted.length / 2)];
}

// Which word a suggestion should replace, and how long the new one must be for the bar to match its neighbours.
export function wordToFit(bar, { word = '', at = -1 } = {}, usual = null) {
  if (!word || bar.slice(at, at + word.length) !== word) {
    const last = [...bar.matchAll(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)].at(-1);
    if (!last) return null;
    word = last[0];
    at = last.index;
  }
  const current = countSyllables(word);
  const needed = usual === null ? current : usual - (countSyllables(bar) - current);
  return { word, at, current, syllables: needed >= 1 && needed <= current + 3 ? needed : current };
}

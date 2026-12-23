// Finds rhymes by sound, instantly and offline. Sounds come from pronunciations.txt; words it does not know borrow the
// ending of a known word that is spelled alike.
import { countSyllables } from './syllables.mjs';

const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*['’]?/gu;
const SMALL_WORDS = new Set("a an the and or but nor so if of to in on at by for from with as is am are was were be been do does did has had have i i'm i'll i'd you your you're he him his she her it it's its we us our they them their this that these those there not no can will would could should just all up out then than when what who how my me".split(' '));
const PERFECT_REACH = 8;
const SLANT_REACH = 2;
const SOUND_CLASS = new Map(Object.entries({ stop: 'P T K', voiced: 'B D G', nasal: 'M N NG', hiss: 'F TH S SH', buzz: 'V DH Z ZH', burst: 'CH JH' })
  .flatMap(([name, phones]) => phones.split(' ').map(phone => [phone, name])));
const isVowel = phone => /\d$/.test(phone);
const plain = phone => /^(?:AH|IH)0$/.test(phone) ? 'ə' : phone.replace(/\d$/, '');

function soundFrom(phones) {
  let start = phones.findLastIndex(phone => /[12]$/.test(phone));
  if (start < 0) start = phones.findLastIndex(isVowel);
  if (start < 0) return null;
  const tail = phones.slice(start);
  return {
    whole: phones.map(plain).join(' '),
    perfect: tail.map(plain).join(' '),
    slant: tail.map(phone => isVowel(phone) ? plain(phone) : SOUND_CLASS.get(phone) || phone).join(' '),
    onset: phones[start - 1] || '',
    vowels: tail.filter(isVowel).length
  };
}

const matchKind = (a, b) => !a || !b || a.whole === b.whole ? null : a.perfect === b.perfect ? 'perfect' : a.slant === b.slant ? 'slant' : null;
export const normalWord = text => String(text).normalize('NFKD').replace(/\p{M}/gu, '').replace(/’/g, "'").toLowerCase();

export function createRhymeBook(source) {
  const [commonRows, otherRows = ''] = source.replace(/\r/g, '').split('\n\n');
  const phonesOf = new Map();
  const common = [];
  const load = (rows, onWord) => {
    for (const row of rows.split('\n')) {
      const space = row.indexOf(' ');
      if (space > 0) { phonesOf.set(row.slice(0, space), row.slice(space + 1)); onWord?.(row.slice(0, space)); }
    }
  };
  load(commonRows, word => common.push(word));
  load(otherRows);

  const phones = word => phonesOf.get(word)?.split(' ');
  const dropG = list => list?.at(-1) === 'NG' && list.filter(isVowel).length > 1 ? [...list.slice(0, -1), 'N'] : null;
  let endings = null;
  function guess(word) {
    if (!/[aeiouy]/.test(word)) return null;
    if (!endings) {
      endings = new Map();
      for (const known of common) for (let size = 3; size <= Math.min(7, known.length); size += 1) {
        const ending = known.slice(-size);
        if (!endings.has(ending)) endings.set(ending, known);
      }
    }
    for (let size = Math.min(7, word.length); size >= 3; size -= 1) {
      const known = endings.get(word.slice(-size));
      if (known) return [`?${word}`, ...phones(known)];
    }
    return null;
  }
  function lookUp(word) {
    const bare = word.replace(/'$/, '');
    if (word.endsWith("in'")) { const sung = dropG(phones(`${bare}g`)); if (sung) return sung; }
    const known = phones(word) || phones(bare);
    if (known) return known;
    if (bare.endsWith('in')) { const sung = dropG(phones(`${bare}g`)); if (sung) return sung; }
    if (bare.endsWith("'s")) {
      const owner = lookUp(bare.slice(0, -2));
      if (owner) return [...owner, ...(/^(?:S|Z|SH|ZH|CH|JH)$/.test(owner.at(-1)) ? ['IH0', 'Z'] : /^(?:P|T|K|F|TH)$/.test(owner.at(-1)) ? ['S'] : ['Z'])];
    }
    if (bare.includes('-')) return lookUp(bare.split('-').at(-1));
    return guess(bare);
  }

  const cache = new Map();
  function sound(text) {
    const word = normalWord(text);
    if (!cache.has(word)) { const found = lookUp(word); cache.set(word, found ? soundFrom(found) : null); }
    return cache.get(word);
  }

  let byEnding = null;
  function ideas(text, { limit = 4, favourites = new Map(), skip = [] } = {}) {
    const target = sound(text);
    if (!target) return [];
    if (!byEnding) {
      byEnding = new Map();
      const add = word => { const key = sound(word)?.perfect; if (key) { if (!byEnding.has(key)) byEnding.set(key, []); byEnding.get(key).push(word); } };
      for (const word of common) { add(word); if (word.endsWith('ing') && dropG(phones(word))) add(`${word.slice(0, -1)}'`); }
    }
    const avoid = new Set([normalWord(text), ...skip.map(normalWord)]);
    const uses = word => { const found = favourites.get(word) ?? favourites.get(word.replace(/in'$/, 'ing')); return Array.isArray(found) ? found.length : found || 0; };
    const seen = new Set();
    const known = byEnding.get(target.perfect) || [];
    const own = [...favourites.keys()].filter(word => sound(word)?.perfect === target.perfect);
    return [...new Set([...own, ...known])]
      .filter(word => {
        const other = sound(word);
        // Words that only differ before the rhyming syllable, like kind and unkind, make a flat rhyme.
        if (avoid.has(word) || other.whole === target.whole || other.onset === target.onset || seen.has(other.whole)) return false;
        seen.add(other.whole);
        return true;
      })
      .map((word, rank) => ({ word, rank, uses: uses(word) }))
      .sort((a, b) => b.uses - a.uses || a.rank - b.rank)
      .slice(0, limit).map(item => item.word);
  }

  return { sound, ideas, compare: (a, b) => matchKind(sound(a), sound(b)) };
}

// Every word in the song with its position and rhyme group. A group is null when nothing nearby rhymes with the word.
export function findRhymes(lines, book) {
  const words = [];
  lines.forEach((line, bar) => {
    const found = [...line.matchAll(WORD)];
    found.forEach((match, index) => {
      const key = normalWord(match[0]), last = index === found.length - 1;
      words.push({ text: match[0], key, bar, start: match.index, end: match.index + match[0].length, last, group: null, sound: last || !SMALL_WORDS.has(key) ? book.sound(match[0]) : null });
    });
  });

  const parent = words.map((_, index) => index);
  const root = index => { while (parent[index] !== index) index = parent[index] = parent[parent[index]]; return index; };
  const rhymes = words.map(() => []);
  const buckets = new Map();
  words.forEach((word, index) => {
    if (!word.sound) return;
    const bucket = buckets.get(word.sound.slant) || [];
    for (let at = bucket.length - 1; at >= 0; at -= 1) {
      const other = words[bucket[at]], gap = word.bar - other.bar;
      if (gap > PERFECT_REACH) break;
      const kind = matchKind(word.sound, other.sound);
      // A slant rhyme on one short vowel is everywhere, so it only counts between nearby bar endings.
      if (!kind || (kind === 'slant' && (gap > SLANT_REACH || !((word.last && other.last) || word.sound.vowels > 1)))) continue;
      rhymes[index].push({ to: bucket[at], kind });
      rhymes[bucket[at]].push({ to: index, kind });
      parent[root(index)] = root(bucket[at]);
    }
    bucket.push(index);
    buckets.set(word.sound.slant, bucket);
  });

  const numbers = new Map();
  words.forEach((word, index) => {
    if (!rhymes[index].length) return;
    const top = root(index);
    if (!numbers.has(top)) numbers.set(top, numbers.size);
    word.group = numbers.get(top);
    word.rhymes = rhymes[index];
  });
  return { words };
}

export function wordAt(result, bar, offset) {
  return result.words.find(word => word.bar === bar && word.start <= offset && offset < word.end) || null;
}

export function describeWord(result, word, book, favourites) {
  const nearest = [...(word.rhymes || [])].map(({ to, kind }) => ({ word: result.words[to], kind }))
    .sort((a, b) => (a.kind === 'slant') - (b.kind === 'slant') || Math.abs(a.word.bar - word.bar) - Math.abs(b.word.bar - word.bar));
  const seen = new Set();
  const rhymes = nearest.filter(item => !seen.has(item.word.key) && seen.add(item.word.key))
    .map(item => ({ text: item.word.text, bar: item.word.bar + 1, kind: item.kind }));
  const alsoIn = SMALL_WORDS.has(word.key) ? [] : [...new Set(result.words.filter(other => other.key === word.key && other.bar !== word.bar).map(other => other.bar + 1))];
  return {
    text: word.text,
    syllables: countSyllables(word.text),
    rhymes,
    alsoIn,
    ideas: book.ideas(word.text, { favourites, skip: result.words.map(other => other.text) })
  };
}

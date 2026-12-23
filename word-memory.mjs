import { STOP_WORDS, lyricBars, lyricWords } from './suno-match.mjs';

export function containsWords(words, phrase) {
  if (!phrase.length) return false;
  for (let index = words.indexOf(phrase[0]); index >= 0; index = words.indexOf(phrase[0], index + 1)) {
    if (phrase.every((word, offset) => words[index + offset] === word)) return true;
  }
  return false;
}

const keyOf = text => lyricWords(text).join(' ');

// Index every distinct bar in the offline Suno lyrics by the words it uses, with its neighbours for meaning.
export function createWordUsage(songs = []) {
  const byWord = new Map();
  const seen = new Set();
  for (const song of songs) {
    const bars = lyricBars(song.lyrics);
    const title = keyOf(song.title);
    bars.forEach((text, index) => {
      const words = lyricWords(text);
      const id = `${title}\n${words.join(' ')}`;
      if (!words.length || seen.has(id)) return;
      seen.add(id);
      const use = { bar: text, previousBar: bars[index - 1] || '', nextBar: bars[index + 1] || '', song: song.title, titleKey: title, words };
      for (const word of new Set(words)) {
        if (STOP_WORDS.has(word)) continue;
        const list = byWord.get(word);
        if (list) list.push(use); else byWord.set(word, [use]);
      }
    });
  }
  return byWord;
}

function usesOf(phrase, usage, skipTitle, limit) {
  // The rarest word gives the shortest list to check. A phrase made only of stop words has no index entry.
  const lists = phrase.filter(word => !STOP_WORDS.has(word)).map(word => usage.get(word) || []);
  if (!lists.length) return [];
  const shortest = lists.reduce((best, list) => list.length < best.length ? list : best);
  const matches = shortest.filter(use => use.titleKey !== skipTitle && (phrase.length === 1 || containsWords(use.words, phrase)));
  const titles = new Set();
  const varied = [];
  const others = [];
  for (const use of matches) {
    if (titles.has(use.titleKey)) others.push(use);
    else { titles.add(use.titleKey); varied.push(use); }
    if (varied.length >= limit) break;
  }
  return [...varied, ...others].slice(0, limit).map(({ bar, previousBar, nextBar, song }) => ({ bar, previousBar, nextBar, song }));
}

// Choose what the AI should remember: saved meanings first, then past uses of this bar's most distinctive words.
export function selectWordMemory({ bar = '', song = '', title = '', entries = [], usage = new Map(), limit = 20, usesPerWord = 4 } = {}) {
  const barWords = lyricWords(bar);
  const songWords = lyricWords(song);
  const skipTitle = keyOf(title);
  const chosen = new Map();
  const add = (word, phrase, saved) => {
    const key = phrase.join(' ');
    if (chosen.has(key) || chosen.size >= limit) return;
    const uses = usesOf(phrase, usage, skipTitle, usesPerWord);
    if (!saved && !uses.length) return;
    chosen.set(key, { word, ...(saved && { meaning: saved.meaning, meaningFrom: saved.source === 'writer' ? 'writer' : 'earlier AI guess' }), uses });
  };
  const saved = entries.map(item => ({ ...item, phrase: lyricWords(item.word) })).filter(item => item.phrase.length);
  const ranked = [...saved.filter(item => item.source === 'writer'), ...saved.filter(item => item.source !== 'writer')];
  for (const item of ranked) if (containsWords(barWords, item.phrase)) add(item.word, item.phrase, item);
  const distinctive = [...new Set(barWords)].filter(word => !STOP_WORDS.has(word))
    .sort((a, b) => (usage.get(a)?.length || 0) - (usage.get(b)?.length || 0));
  // Leave room for saved meanings used elsewhere in the song.
  for (const word of distinctive) if (chosen.size < Math.ceil(limit * 0.7)) add(word, [word], null);
  for (const item of ranked) if (containsWords(songWords, item.phrase)) add(item.word, item.phrase, item);
  return [...chosen.values()];
}

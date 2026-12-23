// Colors rhymes as you type and explains words on hover. Colors are painted with the CSS Highlight API, so nothing is
// ever added to the lyrics themselves.
import { createRhymeBook, describeWord, findRhymes, wordAt } from './rhymes.mjs';
import { countSyllables } from './syllables.mjs';

const COLORS = ['#ffe08a', '#bfe3ff', '#ffc9d6', '#c9efc4', '#dccffb', '#ffd2ad', '#b9ece6', '#e3e0a8'];
const SETTING = 'wordsifter-rhyme-colors';
const PAUSE = 450;
const GAP = 6;
const STYLE = `${COLORS.map((color, index) => `::highlight(rhyme-${index}){background-color:${color};color:#11110f}`).join('')}
.live-tip{position:fixed;z-index:1100;box-sizing:border-box;width:max-content;max-width:min(320px,calc(100vw - 16px));padding:9px 12px;border:1.5px solid #11110f;border-radius:10px;background:#fffdf8;color:#302d28;box-shadow:0 12px 28px rgba(22,19,14,.18);font:12px/1.5 ui-sans-serif,system-ui;pointer-events:none;overflow-wrap:anywhere}
.live-tip[hidden]{display:none}.live-tip header{display:flex;justify-content:space-between;gap:18px;color:#6f685d}.live-tip b{color:#11110f;font:700 15px/1.35 Georgia,serif}.live-tip small{color:#6f685d;font-size:11px}`;

function readSetting() { try { return localStorage.getItem(SETTING) !== 'off'; } catch { return true; } }
function writeSetting(on) { try { localStorage.setItem(SETTING, on ? 'on' : 'off'); } catch {} }
const many = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const contains = (box, x, y) => box.left <= x && x <= box.right && box.top <= y && y <= box.bottom;
const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

// A bar can hold several text nodes after editing, so walk them to turn letter positions into a range.
function rangeFor(line, start, end) {
  const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT), range = document.createRange();
  let passed = 0, started = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const next = passed + node.length;
    if (!started && start < next) { range.setStart(node, start - passed); started = true; }
    if (started && end <= next) { range.setEnd(node, end - passed); return range; }
    passed = next;
  }
  return null;
}

export async function startLiveRhymes({ editor, menu, usualFor, favourites, isBusy }) {
  const response = await fetch(new URL('./pronunciations.txt', import.meta.url));
  if (!response.ok) throw new Error('The pronunciation list is missing');
  const book = createRhymeBook(await response.text());
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.append(style);
  const tip = document.createElement('div');
  tip.id = 'liveTip';
  tip.className = 'live-tip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  document.body.append(tip);

  const canPaint = typeof Highlight === 'function' && !!globalThis.CSS?.highlights;
  const layers = canPaint ? COLORS.map((_, index) => { const layer = new Highlight(); CSS.highlights.set(`rhyme-${index}`, layer); return layer; }) : [];
  let on = readSetting(), lines = [], result = { words: [] }, updateTimer = null, pauseTimer = null, target = null;

  function update() {
    clearTimeout(updateTimer);
    updateTimer = null;
    lines = [...editor.querySelectorAll('.line')];
    result = findRhymes(lines.map(line => line.textContent), book);
    for (const layer of layers) layer.clear();
    if (!on) return;
    for (const word of result.words) {
      if (word.group === null || !layers.length) continue;
      const range = rangeFor(lines[word.bar], word.start, word.end);
      if (range) layers[word.group % layers.length].add(range);
    }
  }
  function schedule() { if (!updateTimer) updateTimer = setTimeout(update, 80); }

  function hide() {
    clearTimeout(pauseTimer);
    pauseTimer = null;
    target = null;
    tip.hidden = true;
  }

  function findTarget(event) {
    if (updateTimer) update();
    const line = event.target.closest?.('.line') || lines.find(item => { const box = item.getBoundingClientRect(); return box.top <= event.clientY && event.clientY <= box.bottom; });
    const bar = lines.indexOf(line);
    if (bar < 0) return null;
    const box = line.getBoundingClientRect(), column = parseFloat(editor.style.getPropertyValue('--count-column')) || box.width;
    const numberRight = box.left + column - 8;
    if (line.dataset.syllables && !line.classList.contains('suno-repeat') && numberRight - 34 <= event.clientX && event.clientX <= numberRight) return { id: `${bar}:count`, line, bar, x: numberRight - 24 };
    const caret = document.caretPositionFromPoint?.(event.clientX, event.clientY), old = caret ? null : document.caretRangeFromPoint?.(event.clientX, event.clientY);
    const node = caret?.offsetNode || old?.startContainer;
    if (!node || !line.contains(node)) return null;
    const before = document.createRange();
    before.selectNodeContents(line);
    before.setEnd(node, caret ? caret.offset : old.startOffset);
    const at = before.toString().length;
    // The caret can land on either side of a letter, and also snaps to text from empty space, so check the word's own box.
    for (const word of [wordAt(result, bar, at), wordAt(result, bar, at - 1)]) {
      const hit = word && [...(rangeFor(line, word.start, word.end)?.getClientRects() || [])].find(rect => contains(rect, event.clientX, event.clientY));
      if (hit) return { id: `${bar}:${word.start}:${word.text}`, line, bar, word, x: hit.left };
    }
    return null;
  }

  function addRow(text, tag = 'div') {
    const row = document.createElement(tag);
    row.textContent = text;
    tip.append(row);
    return row;
  }
  function fillHeader(title, count) {
    const header = document.createElement('header'), name = document.createElement('b'), number = document.createElement('span');
    name.textContent = title;
    number.textContent = many(count, 'syllable');
    header.append(name, number);
    tip.append(header);
  }
  function fillWord(word) {
    const info = describeWord(result, word, book, favourites());
    const list = kind => info.rhymes.filter(item => item.kind === kind).slice(0, 3).map(item => `${item.text} (bar ${item.bar})`).join(', ');
    fillHeader(info.text, info.syllables);
    if (list('perfect')) addRow(`Rhymes with ${list('perfect')}`);
    if (list('slant')) addRow(`Slant rhyme with ${list('slant')}`);
    if (info.alsoIn.length) addRow(`Also in ${info.alsoIn.length === 1 ? 'bar' : 'bars'} ${info.alsoIn.slice(0, 5).join(', ')}${info.alsoIn.length > 5 ? '…' : ''}`);
    if (info.ideas.length) addRow(`Try ${info.ideas.join(' · ')}`);
  }
  function fillCount({ line, bar }) {
    const text = line.textContent, usual = usualFor(line);
    fillHeader(`Bar ${bar + 1}`, countSyllables(text));
    addRow(result.words.filter(word => word.bar === bar).map(word => `${word.text}\u00a0${countSyllables(word.text)}`).join(' · '));
    if (usual !== null) addRow(`Nearby bars usually have ${usual}. Counts are estimates.`, 'small');
  }

  function show() {
    pauseTimer = null;
    if (!target?.line.isConnected || isBusy()) return hide();
    if (updateTimer) update();
    tip.replaceChildren();
    if (target.word) fillWord(target.word); else fillCount(target);
    tip.hidden = false;
    const size = tip.getBoundingClientRect(), own = target.line.getBoundingClientRect(), current = editor.querySelector('.line.selected')?.getBoundingClientRect();
    // The bar's syllable number sits to the right of its text, so keep that clear too.
    const selected = current && { left: current.left, top: current.top, bottom: current.bottom, right: Math.max(current.right, current.left + (parseFloat(editor.style.getPropertyValue('--count-column')) || 0)) };
    const ceiling = document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0;
    const left = Math.max(8, Math.min(target.x, innerWidth - size.width - 8));
    const place = [own.top - size.height - GAP, own.bottom + GAP].find(top => {
      const box = { left, right: left + size.width, top, bottom: top + size.height };
      return top >= ceiling && box.bottom <= innerHeight && !(selected && overlaps(box, selected));
    });
    // With no free spot, showing nothing is better than covering the bar being written.
    if (place === undefined) return hide();
    tip.style.left = `${left}px`;
    tip.style.top = `${place}px`;
  }

  editor.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch' || event.buttons || isBusy()) return hide();
    const next = findTarget(event);
    if (!next) return hide();
    if (next.id === target?.id && next.line === target.line) return;
    hide();
    target = next;
    pauseTimer = setTimeout(show, PAUSE);
  }, { passive: true });
  editor.addEventListener('pointerleave', hide);
  for (const type of ['keydown', 'input', 'pointerdown', 'contextmenu', 'scroll', 'wheel']) document.addEventListener(type, hide, { capture: true, passive: true });
  for (const type of ['blur', 'resize']) window.addEventListener(type, hide);

  const button = document.createElement('button');
  button.className = 'btn';
  button.id = 'rhymeColorsBtn';
  const label = () => { button.textContent = `Rhyme colors: ${on ? 'on' : 'off'}`; button.setAttribute('aria-pressed', String(on)); };
  button.title = canPaint ? 'Color words that rhyme as you write' : 'This browser cannot color rhymes. Tooltips still work';
  button.disabled = !canPaint;
  button.addEventListener('click', () => { on = !on; writeSetting(on); label(); update(); });
  label();
  menu.prepend(button);

  new MutationObserver(schedule).observe(editor, { childList: true, subtree: true, characterData: true });
  update();
}

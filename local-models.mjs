// AI models that run on this computer through Ollama. The server, the editor and the shared page all use this file.
import { requestPrompt, schema, systemPrompt } from './ai-task.mjs';

export const OLLAMA_URL = 'http://127.0.0.1:11434';
export const OLLAMA_DOWNLOAD = 'https://ollama.com/download';
// Where each paid service hands out keys.
export const KEY_PAGES = {
  openai: 'https://platform.openai.com/api-keys',
  anthropic: 'https://platform.claude.com/settings/keys',
  gemini: 'https://aistudio.google.com/apikey',
  openrouter: 'https://openrouter.ai/settings/keys'
};

// Best for lyrics first, smallest last, from trying each one on WordSifter's own tools.
// `needs` is the memory in GB for the model and a whole song.
export const PICKS = [
  { model: 'gemma4:12b', match: /gemma-?4.*12b/i, download: 7.6, needs: 10 },
  { model: 'qwen3.5:9b', match: /qwen-?3\.5.*9b/i, download: 6.6, needs: 9 },
  { model: 'qwen3.5:4b', match: /qwen-?3\.5.*4b/i, download: 3.4, needs: 5 }
];

// Leaves out models that run online, only compare text, or are made for code.
export function listModels(tags) {
  return (tags?.models || [])
    .filter(item => item?.name && item.size > 0 && !/[:-]cloud$/i.test(item.name) && !/embed|bge-|minilm|coder|devstral|code/i.test(item.name))
    .map(item => ({ name: String(item.name), sizeGB: Math.round(item.size / 1e8) / 10 }));
}

// `memoryGB` is the graphics memory, or null when it is unknown.
export function recommend(models, memoryGB = null) {
  const fits = needs => memoryGB === null || needs <= memoryGB;
  const pick = PICKS.find(item => fits(item.needs)) || PICKS.at(-1);
  const ranked = PICKS.filter(item => fits(item.needs)).map(item => models.find(model => item.match.test(model.name))).filter(Boolean);
  const smallest = [...models].sort((a, b) => a.sizeGB - b.sizeGB);
  const installed = ranked[0] || smallest.find(model => fits(model.sizeGB * 1.2 + 1)) || smallest[0] || null;
  const hasPick = !!installed && pick.match.test(installed.name);
  return { use: installed?.name || '', get: hasPick ? null : { model: pick.model, download: pick.download } };
}

// Ollama silently drops the start of a prompt that does not fit its context window, so size the window to the request.
function contextSize(prompt) {
  const needed = Math.ceil((systemPrompt.length + prompt.length) / 3) + 2400;
  return [8192, 16_384, 32_768].find(size => size >= needed) || 65_536;
}

// How many suggestions each tool asks for. Without a minimum, some local models only comment and return none.
const LEAST = { rewrite: 4, rhyme: 8, words: 16 };

export function ollamaBody(model, input) {
  const prompt = requestPrompt(input), minItems = LEAST[input.task];
  const { suggestions } = schema.properties;
  return {
    model,
    stream: false,
    // Models that think first can spend minutes on it before writing a line.
    think: false,
    format: minItems ? { ...schema, properties: { ...schema.properties, suggestions: { ...suggestions, minItems } } } : schema,
    options: { temperature: 0.7, num_ctx: contextSize(prompt), num_predict: 2400 },
    messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: prompt }]
  };
}

// Fills the "on this computer" part of an AI settings window. `state` is { running, models, memoryGB, use, get }.
export function showLocalModels(box, state, chosen, blocked = '') {
  box.replaceChildren();
  const add = (tag, text, props = {}) => { const item = Object.assign(document.createElement(tag), props); item.textContent = text; box.append(item); return item; };
  if (!state.running) {
    add('p', `Ollama did not answer. It is a free program that runs AI on your own computer. Install and start it, then choose Check. ${blocked}`);
    add('a', 'Get Ollama', { href: OLLAMA_DOWNLOAD, target: '_blank', rel: 'noopener noreferrer' });
  }
  let select = null;
  if (state.models.length) {
    const label = add('label', '', { className: 'settings-field' });
    label.append(Object.assign(document.createElement('strong'), { textContent: 'Model on this computer' }));
    select = Object.assign(document.createElement('select'), { id: 'localModel' });
    for (const model of state.models) select.append(new Option(`${model.name} (${model.sizeGB} GB)${model.name === state.use ? ', best for lyrics' : ''}`, model.name));
    select.value = state.models.some(model => model.name === chosen) ? chosen : state.use;
    label.append(select);
  }
  if (state.get) {
    add('p', `${state.models.length ? 'A better model for lyrics' : 'The best model for lyrics'}${state.memoryGB ? ` on this computer (${state.memoryGB} GB of graphics memory)` : ''} is ${state.get.model}, a ${state.get.download} GB download. To get it, run this in a terminal, then choose Check:`);
    const row = add('div', '', { className: 'settings-row local-command' });
    const code = document.createElement('code'), copy = Object.assign(document.createElement('button'), { className: 'btn', type: 'button', textContent: 'Copy' });
    code.textContent = `ollama pull ${state.get.model}`;
    copy.onclick = () => navigator.clipboard.writeText(code.textContent).then(() => { copy.textContent = 'Copied'; }, () => { copy.textContent = 'Select and copy'; });
    row.append(code, copy);
  }
  if (state.running) add('p', 'Free to use, and your lyrics stay on this computer. It is slower than a paid service, most of all while a game or another heavy program is using the graphics card.');
  return select;
}

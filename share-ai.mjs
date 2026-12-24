// AI for the version of WordSifter that people open from a link. There is no server, so each person uses their own key
// or a model on their own computer, and the request goes straight from their browser to the one they chose. No key is ever part of the published files.
import { checkTask, cleanRequest, normalizeResult, parseStructuredText, requestPrompt, schema, systemPrompt } from './ai-task.mjs';
import { KEY_PAGES, listModels, ollamaBody, OLLAMA_URL, recommend, showLocalModels } from './local-models.mjs';

const STORE = 'wordsifter-share-ai-v1';
const TIMEOUT_MS = 90_000;
const LOCAL_TIMEOUT_MS = 290_000;

const jsonSchema = { name: 'wordsifter_result', strict: true, schema };
const joined = parts => (parts || []).map(part => part.text || '').join('');

const SERVICES = {
  gemini: {
    label: 'Google Gemini', short: 'Gemini', model: 'gemini-3.7-flash', keys: KEY_PAGES.gemini,
    request: (key, model, prompt) => [`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { 'x-goog-api-key': key }, {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: 2400, responseMimeType: 'application/json', responseJsonSchema: schema }
    }],
    read: body => joined(body.candidates?.[0]?.content?.parts)
  },
  openai: {
    label: 'OpenAI', short: 'OpenAI', model: 'gpt-5.6-terra', keys: KEY_PAGES.openai,
    request: (key, model, prompt) => ['https://api.openai.com/v1/responses', { Authorization: `Bearer ${key}` }, {
      model, store: false, max_output_tokens: 2400, instructions: systemPrompt, input: prompt,
      text: { format: { type: 'json_schema', ...jsonSchema } },
      ...(/^(o[1-9]|gpt-5)/i.test(model) && { reasoning: { effort: 'low' } })
    }],
    read: body => joined((body.output || []).flatMap(item => item.content || []).filter(item => item.type === 'output_text'))
  },
  anthropic: {
    label: 'Anthropic Claude', short: 'Claude', model: 'claude-sonnet-5', keys: KEY_PAGES.anthropic,
    request: (key, model, prompt) => ['https://api.anthropic.com/v1/messages', { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, {
      model, max_tokens: 3200, system: systemPrompt, messages: [{ role: 'user', content: prompt }]
    }],
    read: body => joined((body.content || []).filter(item => item.type === 'text'))
  },
  openrouter: {
    label: 'OpenRouter', short: 'OpenRouter', model: '~openai/gpt-latest', keys: KEY_PAGES.openrouter,
    request: (key, model, prompt) => ['https://openrouter.ai/api/v1/chat/completions', { Authorization: `Bearer ${key}` }, {
      model, max_tokens: 2400, messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: prompt }],
      response_format: { type: 'json_schema', json_schema: jsonSchema }
    }],
    read: body => { const content = body.choices?.[0]?.message?.content; return typeof content === 'string' ? content : joined(content); }
  },
  ollama: {
    label: 'This computer (Ollama)', short: 'Ollama', local: true,
    request: (key, model, prompt, input) => [`${OLLAMA_URL}/api/chat`, {}, ollamaBody(model, input)],
    read: body => body.message?.content
  }
};

async function findLocalModels() {
  let running = false, models = [];
  try {
    // The browser may be waiting for the visitor to allow this page to reach their computer.
    const response = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(60_000) });
    if (response.ok) { models = listModels(await response.json()); running = true; }
  } catch {}
  return { running, models, memoryGB: null, ...recommend(models) };
}

function readStore() {
  for (const name of ['sessionStorage', 'localStorage']) {
    try {
      const saved = JSON.parse(window[name].getItem(STORE));
      if (SERVICES[saved?.service] && typeof saved.key === 'string' && (saved.key || (SERVICES[saved.service].local && saved.model))) return { ...saved, remembered: name === 'localStorage' };
    } catch {}
  }
  return null;
}

function writeStore(settings) {
  for (const name of ['sessionStorage', 'localStorage']) try { window[name].removeItem(STORE); } catch {}
  if (!settings) return;
  const { remembered, ...saved } = settings;
  try { window[remembered ? 'localStorage' : 'sessionStorage'].setItem(STORE, JSON.stringify(saved)); } catch {}
}

function failure(status, body, service, key) {
  if (service.local) return String(body?.error || '').slice(0, 300) || `Ollama could not answer (${status}).`;
  const said = String(body?.error?.message || body?.message || '').split(key).join('[key]').slice(0, 300);
  if (status === 401 || status === 403 || /api key/i.test(said)) return `${service.label} did not accept this key. Check it in AI setup.`;
  if (status === 429) return `${service.label} says this key has reached its limit. Wait a moment, or check your plan with them.`;
  return said || `${service.label} could not answer (${status}).`;
}

export function startShareAI({ onChange, toast }) {
  let settings = readStore();

  async function ask(request, signal) {
    checkTask(request);
    const input = cleanRequest(request);
    const service = SERVICES[settings.service];
    const { key } = settings;
    const model = settings.model || service.model;
    const [url, headers, body] = service.request(key, model, requestPrompt(input), input);
    const slow = AbortSignal.timeout(service.local ? LOCAL_TIMEOUT_MS : TIMEOUT_MS);
    let response, answer;
    try {
      response = await fetch(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, slow]) : slow, referrerPolicy: 'no-referrer' });
      answer = await response.json().catch(error => { if (signal?.aborted || slow.aborted) throw error; return {}; });
    } catch (error) {
      if (signal?.aborted) throw error;
      if (service.local && !slow.aborted) throw new Error('Ollama did not answer. Start it, then open AI setup to check it.');
      throw new Error(slow.aborted ? `${service.label} took too long to answer. Try again.` : `${service.label} could not be reached. Check your connection and try again.`);
    }
    if (!response.ok) throw new Error(failure(response.status, answer, service, key));
    return { result: normalizeResult(parseStructuredText(service.read(answer)), input.task, input.context), provider: settings.service, providerLabel: service.label, model };
  }

  function setup() {
    document.querySelectorAll('.modal-backdrop').forEach(item => item.remove());
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.innerHTML = `<section class="settings-card" role="dialog" aria-modal="true" aria-labelledby="shareAiTitle"><h2 id="shareAiTitle">Set up AI</h2>
      <p>AI is optional. Use a paid service with your own key, or a free model on your own computer.</p>
      <p data-online>Paste a key from your account there. That service may charge you for use. When you use an AI tool, the open song and its notes go straight from this browser to that service. The key goes nowhere else.</p>
      <form><div class="settings-grid"><label class="settings-field"><strong>Service</strong><select id="shareAiService">${Object.entries(SERVICES).map(([id, item]) => `<option value="${id}">${item.label}</option>`).join('')}</select></label>
      <label class="settings-field" data-online><strong>Model (optional)</strong><input id="shareAiModel" autocomplete="off" spellcheck="false"></label>
      <label class="settings-field wide" data-online><strong>Key</strong><input id="shareAiKey" type="password" autocomplete="off" spellcheck="false" required></label></div>
      <p data-online><a id="shareAiLink" target="_blank" rel="noopener noreferrer"></a></p>
      <div data-local hidden></div>
      <p data-online><label><input id="shareAiRemember" type="checkbox"> Remember the key in this browser. Leave this off on a shared computer.</label></p>
      <div class="settings-actions"><button class="btn" type="button" data-check>Check</button><button class="btn" type="button" data-remove>Remove key</button><button class="btn" type="button" data-close>Cancel</button><button class="btn" type="submit">Save</button></div></form></section>`;
    document.body.append(modal);
    const field = selector => modal.querySelector(selector);
    const service = field('#shareAiService'), key = field('#shareAiKey'), model = field('#shareAiModel'), remember = field('#shareAiRemember'), localBox = field('[data-local]');
    let localModel = '';
    const loadLocal = async () => {
      localBox.textContent = 'Looking for models on this computer. If your browser asks to let this page reach it, choose Allow.';
      const found = await findLocalModels();
      if (!SERVICES[service.value].local || !modal.isConnected) return;
      const select = showLocalModels(localBox, found, settings?.service === service.value ? settings.model : '', `If it is already running, it has to allow this page: set the environment variable OLLAMA_ORIGINS to ${location.origin}, then quit Ollama and start it again. Your browser also has to let this page reach apps on your computer.`);
      localModel = select?.value || '';
      if (select) select.onchange = () => { localModel = select.value; };
    };
    const show = () => {
      const chosen = SERVICES[service.value], current = settings?.service === service.value ? settings : null;
      const local = !!chosen.local;
      modal.querySelectorAll('[data-online]').forEach(item => { item.hidden = local; });
      localBox.hidden = field('[data-check]').hidden = !local;
      key.required = !local;
      field('[data-remove]').textContent = settings && SERVICES[settings.service].local ? 'Turn off AI' : 'Remove key';
      if (local) { loadLocal(); return; }
      key.value = current?.key || '';
      model.value = current?.model || '';
      model.placeholder = chosen.model;
      field('#shareAiLink').href = chosen.keys;
      field('#shareAiLink').textContent = `Get ${/^[AO]/.test(chosen.label) ? 'an' : 'a'} ${chosen.label} key`;
    };
    service.value = settings?.service || 'openai';
    remember.checked = !!settings?.remembered;
    field('[data-remove]').hidden = !settings;
    show();
    service.onchange = show;
    const save = (next, message) => { settings = next; writeStore(next); modal.remove(); onChange(); toast(message); };
    field('[data-close]').onclick = () => modal.remove();
    field('[data-check]').onclick = loadLocal;
    field('[data-remove]').onclick = () => save(null, SERVICES[settings.service].local ? 'AI is off' : 'Key removed');
    field('form').onsubmit = event => {
      event.preventDefault();
      if (SERVICES[service.value].local) {
        // There is no key to protect here, so the choice is always remembered.
        if (localModel) save({ service: service.value, key: '', model: localModel, remembered: true }, 'AI is ready');
        else toast('Get a model first, then choose Check');
        return;
      }
      if (key.value.trim()) save({ service: service.value, key: key.value.trim(), model: model.value.trim(), remembered: remember.checked }, 'AI is ready');
    };
    modal.addEventListener('mousedown', event => { if (event.target === modal) modal.remove(); });
    modal.addEventListener('keydown', event => { if (event.key === 'Escape') modal.remove(); });
    key.focus();
  }

  return {
    ready: () => !!settings,
    label: () => settings ? `AI · ${SERVICES[settings.service].short}` : 'AI setup',
    service: () => settings ? SERVICES[settings.service].label : 'AI',
    setup,
    // Stands in for the editor's request to its own server.
    async fetch({ body, signal }) {
      const answer = await ask(JSON.parse(body), signal);
      return { ok: true, status: 200, json: async () => answer };
    }
  };
}

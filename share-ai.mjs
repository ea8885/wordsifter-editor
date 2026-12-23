// AI for the version of WordSifter that people open from a link. There is no server, so each person uses their own key,
// and the request goes straight from their browser to the service they chose. No key is ever part of the published files.
import { checkTask, cleanRequest, normalizeResult, parseStructuredText, requestPrompt, schema, systemPrompt } from './ai-task.mjs';

const STORE = 'wordsifter-share-ai-v1';
const TIMEOUT_MS = 90_000;

const jsonSchema = { name: 'wordsifter_result', strict: true, schema };
const joined = parts => (parts || []).map(part => part.text || '').join('');

const SERVICES = {
  gemini: {
    label: 'Google Gemini', short: 'Gemini', model: 'gemini-3.7-flash', keys: 'https://aistudio.google.com/apikey',
    request: (key, model, prompt) => [`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { 'x-goog-api-key': key }, {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: 2400, responseMimeType: 'application/json', responseJsonSchema: schema }
    }],
    read: body => joined(body.candidates?.[0]?.content?.parts)
  },
  openai: {
    label: 'OpenAI', short: 'OpenAI', model: 'gpt-5.6-terra', keys: 'https://platform.openai.com/api-keys',
    request: (key, model, prompt) => ['https://api.openai.com/v1/responses', { Authorization: `Bearer ${key}` }, {
      model, store: false, max_output_tokens: 2400, instructions: systemPrompt, input: prompt,
      text: { format: { type: 'json_schema', ...jsonSchema } },
      ...(/^(o[1-9]|gpt-5)/i.test(model) && { reasoning: { effort: 'low' } })
    }],
    read: body => joined((body.output || []).flatMap(item => item.content || []).filter(item => item.type === 'output_text'))
  },
  anthropic: {
    label: 'Anthropic Claude', short: 'Claude', model: 'claude-sonnet-5', keys: 'https://console.anthropic.com/settings/keys',
    request: (key, model, prompt) => ['https://api.anthropic.com/v1/messages', { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, {
      model, max_tokens: 3200, system: systemPrompt, messages: [{ role: 'user', content: prompt }]
    }],
    read: body => joined((body.content || []).filter(item => item.type === 'text'))
  },
  openrouter: {
    label: 'OpenRouter', short: 'OpenRouter', model: '~openai/gpt-latest', keys: 'https://openrouter.ai/keys',
    request: (key, model, prompt) => ['https://openrouter.ai/api/v1/chat/completions', { Authorization: `Bearer ${key}` }, {
      model, max_tokens: 2400, messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: prompt }],
      response_format: { type: 'json_schema', json_schema: jsonSchema }
    }],
    read: body => { const content = body.choices?.[0]?.message?.content; return typeof content === 'string' ? content : joined(content); }
  }
};

function readStore() {
  for (const name of ['sessionStorage', 'localStorage']) {
    try {
      const saved = JSON.parse(window[name].getItem(STORE));
      if (SERVICES[saved?.service] && typeof saved.key === 'string' && saved.key) return { ...saved, remembered: name === 'localStorage' };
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
    const [url, headers, body] = service.request(key, model, requestPrompt(input));
    const slow = AbortSignal.timeout(TIMEOUT_MS);
    let response, answer;
    try {
      response = await fetch(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, slow]) : slow, referrerPolicy: 'no-referrer' });
      answer = await response.json().catch(error => { if (signal?.aborted || slow.aborted) throw error; return {}; });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new Error(slow.aborted ? `${service.label} took too long to answer. Try again.` : `${service.label} could not be reached. Check your connection and try again.`);
    }
    if (!response.ok) throw new Error(failure(response.status, answer, service, key));
    return { result: normalizeResult(parseStructuredText(service.read(answer)), input.task, input.context), provider: settings.service, providerLabel: service.label, model };
  }

  function setup() {
    document.querySelectorAll('.modal-backdrop').forEach(item => item.remove());
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.innerHTML = `<section class="settings-card" role="dialog" aria-modal="true" aria-labelledby="shareAiTitle"><h2 id="shareAiTitle">Use AI with your own key</h2>
      <p>AI is optional. Pick a service and paste a key from your account there. That service may charge you for use.</p>
      <p>When you use an AI tool, the open song and its notes go straight from this browser to that service. The key goes nowhere else.</p>
      <form><div class="settings-grid"><label class="settings-field"><strong>Service</strong><select id="shareAiService">${Object.entries(SERVICES).map(([id, item]) => `<option value="${id}">${item.label}</option>`).join('')}</select></label>
      <label class="settings-field"><strong>Model (optional)</strong><input id="shareAiModel" autocomplete="off" spellcheck="false"></label>
      <label class="settings-field wide"><strong>Key</strong><input id="shareAiKey" type="password" autocomplete="off" spellcheck="false" required></label></div>
      <p><a id="shareAiLink" target="_blank" rel="noopener noreferrer"></a></p>
      <p><label><input id="shareAiRemember" type="checkbox"> Remember the key in this browser. Leave this off on a shared computer.</label></p>
      <div class="settings-actions"><button class="btn" type="button" data-remove>Remove key</button><button class="btn" type="button" data-close>Cancel</button><button class="btn" type="submit">Save</button></div></form></section>`;
    document.body.append(modal);
    const field = selector => modal.querySelector(selector);
    const service = field('#shareAiService'), key = field('#shareAiKey'), model = field('#shareAiModel'), remember = field('#shareAiRemember');
    const show = () => {
      const chosen = SERVICES[service.value], current = settings?.service === service.value ? settings : null;
      key.value = current?.key || '';
      model.value = current?.model || '';
      model.placeholder = chosen.model;
      field('#shareAiLink').href = chosen.keys;
      field('#shareAiLink').textContent = `Get a ${chosen.label} key`;
    };
    service.value = settings?.service || 'openai';
    remember.checked = !!settings?.remembered;
    field('[data-remove]').hidden = !settings;
    show();
    service.onchange = show;
    const save = (next, message) => { settings = next; writeStore(next); modal.remove(); onChange(); toast(message); };
    field('[data-close]').onclick = () => modal.remove();
    field('[data-remove]').onclick = () => save(null, 'Key removed');
    field('form').onsubmit = event => {
      event.preventDefault();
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

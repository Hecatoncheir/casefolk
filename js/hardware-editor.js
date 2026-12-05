import { identifyProduct } from './product-query.js';
import { escape } from './config.js';
import { compatibility, components, fieldLabels, numericFields, ozonLink, validHardware } from './hardware.js';
import { lookupIcecat } from './icecat.js';

function formMarkup(key) {
  const fields = components[key].fields.map(field => {
    const hint = field === 'connectors' ? ' placeholder="Например, 2 × 8-pin"' : '';
    const type = numericFields.has(field) ? 'type="number" min="0" max="100000" step="any"' : 'maxlength="120"';
    return `<label class="cf-component-field">${fieldLabels[field]}<input name="${field}" ${type}${hint}></label>`;
  }).join('');
  return `<label class="cf-component-field">Ссылка Ozon, бренд и артикул или штрихкод
      <input name="query" maxlength="1600" placeholder="Например, Kingston KF560C36BBE2K2-32"></label>
    <button class="cf-button cf-light" type="button" data-lookup>Найти в Open Icecat</button>
    <div data-refine hidden><label class="cf-component-field">Производитель<input name="brand" maxlength="80"></label>
    <label class="cf-component-field">Артикул производителя<input name="code" maxlength="100"></label></div>
    <p class="cf-status" role="status" data-feedback></p>
    <div data-manual><label class="cf-component-field">Модель<input name="name" maxlength="160" required placeholder="Введите название вручную или найдите в каталоге"></label>
    <div class="cf-spec-fields">${fields}</div>
    <small data-attribution hidden>Характеристики из <a href="https://icecat.biz/" target="_blank" rel="noopener">Icecat</a> · <a href="https://iceclog.com/open-content-license/" target="_blank" rel="noopener">Условия использования</a>. Проверьте значения перед добавлением.</small></div>
    <div class="cf-actions"><button class="cf-button" type="submit">Применить</button><button type="button" class="cf-text-button" data-cancel>Отмена</button></div>`;
}

function card(key) {
  const section = document.createElement('section');
  section.className = 'cf-hardware-card';
  section.dataset.hardware = key;
  section.innerHTML = `<h3>${components[key].label}</h3><div data-preference></div><p data-chosen hidden></p><small data-credit hidden>Карточка модели · <a href="https://icecat.biz/" target="_blank" rel="noopener">© Icecat.biz</a></small>
    <div class="cf-hardware-actions"><button type="button" class="cf-text-button" data-edit></button>
    <button type="button" class="cf-text-button" data-remove hidden>Убрать</button>
    <a class="cf-text-button" data-product-link target="_blank" rel="noopener noreferrer" hidden>Товар на Ozon</a></div>`;
  return section;
}

export function bindHardware(root, getState, commit, savedBuilds) {
  const cards = new Map();
  let active;
  const shopname = document.querySelector('meta[name="icecat-shopname"]').content;
  for (const key of Object.keys(components)) {
    const section = card(key);
    cards.set(key, section);
    const preference = root.querySelector(`[data-part="${key}"]`)?.closest('label');
    if (preference) {
      preference.replaceWith(section);
      section.querySelector('[data-preference]').append(preference);
      preference.firstChild.textContent = 'Пожелание для мастерской';
    } else {
      root.querySelector(key === 'case' ? '[data-case-part]' : '[data-extra-parts]').append(section);
    }
    section.querySelector('[data-edit]').onclick = () => open(key, section);
    section.querySelector('[data-remove]').onclick = () => {
      close();
      commit(() => { delete getState().hardware[key]; });
      section.querySelector('[data-edit]').focus();
    };
  }

  function waitForModel(form, waiting) {
    form.querySelector('[data-manual]').hidden = waiting;
    form.querySelector('[type=submit]').disabled = waiting;
  }

  function close(focus = false) {
    if (!active) return;
    const { form, controller, section } = active;
    clearTimeout(active.timer);
    active = null;
    controller?.abort();
    form.remove();
    section.querySelector('.cf-hardware-actions').hidden = false;
    if (focus) section.querySelector('[data-edit]').focus();
  }

  function fill(form, key, part) {
    form.elements.name.value = part?.name || '';
    for (const field of components[key].fields) form.elements.namedItem(field).value = part?.specs[field] ?? '';
    form.querySelector('[data-attribution]').hidden = !part?.icecatId;
  }

  function open(key, section) {
    close();
    const part = getState().hardware[key];
    const form = document.createElement('form');
    form.className = 'cf-hardware-form';
    form.innerHTML = formMarkup(key);
    section.append(form);
    section.querySelector('.cf-hardware-actions').hidden = true;
    const session = { form, key, section, icecatId: part?.icecatId, productUrl: part?.productUrl };
    active = session;
    form.elements.query.value = part?.url || '';
    fill(form, key, part);
    form.querySelector('[data-cancel]').onclick = () => close(true);
    form.querySelector('[data-lookup]').onclick = () => search(session);
    form.onkeydown = event => {
      if (event.key === 'Enter' && ['query', 'brand', 'code'].includes(event.target.name)) {
        event.preventDefault();
        search(session);
      }
    };
    form.oninput = event => {
      clearTimeout(session.timer);
      session.controller?.abort();
      waitForModel(form, false);
      form.querySelector('[data-lookup]').disabled = false;
      if (session.icecatId && ['query', 'code', 'brand'].includes(event.target.name)) {
        fill(form, key);
        delete session.icecatId;
      }
      if (event.target.name === 'name') {
        delete session.icecatId;
        form.querySelector('[data-attribution]').hidden = true;
      }
      feedback(form, '');
      if (event.target.name === 'query') {
        form.elements.brand.value = '';
        form.elements.code.value = '';
        form.querySelector('[data-refine]').hidden = true;
        delete session.productUrl;
        delete session.resolved;
        try {
          const { url } = identifyProduct(form.elements.query.value);
          if (ozonLink(url)?.token) {
            waitForModel(form, true);
            session.timer = setTimeout(() => search(session), 300);
          }
        } catch { /* При наборе адрес может быть ещё неполным. */ }
      }
    };
    form.onsubmit = event => {
      event.preventDefault();
      const specs = {};
      for (const field of components[key].fields) {
        const input = form.elements.namedItem(field);
        if (input.value.trim()) specs[field] = numericFields.has(field) ? input.valueAsNumber : input.value.trim();
      }
      const result = { name: form.elements.name.value.trim(), specs };
      try {
        const { url } = identifyProduct(form.elements.query.value);
        if (url) result.url = url;
        if (url && session.productUrl) result.productUrl = session.productUrl;
      } catch (error) { feedback(form, error.message); return; }
      if (session.icecatId) result.icecatId = session.icecatId;
      if (!validHardware({ [key]: result })) return feedback(form, 'Проверьте название и параметры. Количество слотов и модулей должно быть целым.');
      close(true);
      commit(() => { getState().hardware[key] = result; });
    };
    form.elements.query.focus();
  }

  function feedback(form, text) {
    form.querySelector('[data-feedback]').textContent = text;
  }

  function savedPart(key, query) {
    const links = [query.url, query.productUrl].map(url => ozonLink(url)?.url).filter(Boolean);
    return [getState(), ...savedBuilds().map(entry => entry.config)]
      .map(config => config.hardware?.[key]).find(part => part && [part.url, part.productUrl].some(url => links.includes(ozonLink(url)?.url)));
  }

  function useSavedPart(session, query) {
    const previous = query.url && savedPart(session.key, query);
    if (!previous) return false;
    fill(session.form, session.key, previous);
    session.icecatId = previous.icecatId;
    session.productUrl ||= previous.productUrl;
    feedback(session.form, 'Модель найдена в ваших сборках по ссылке Ozon. Проверьте параметры перед применением.');
    return true;
  }

  async function resolveShort(token, signal) {
    const endpoint = document.querySelector('meta[name="ozon-api"]').content;
    const message = 'Сервис раскрытия ссылок Ozon недоступен. Повторите поиск, вставьте полную ссылку или введите модель вручную.';
    let response;
    try {
      response = await fetch(endpoint + token, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!response.headers.get('content-type')?.includes('application/json')) throw new Error();
    } catch { throw new Error(message); }
    const item = await response.json();
    if (!response.ok || !ozonLink(item?.productUrl)?.id) throw new Error(item?.error || message);
    return item;
  }

  async function search(session) {
    const { key, form } = session;
    clearTimeout(session.timer);
    session.controller?.abort();
    const controller = new AbortController();
    session.controller = controller;
    const button = form.querySelector('[data-lookup]');
    const refine = form.querySelector('[data-refine]');
    button.disabled = true;
    try {
      const query = identifyProduct(form.elements.query.value);
      const token = ozonLink(query.url)?.token;
      const brandInput = form.elements.brand;
      const codeInput = form.elements.code;
      if (token && !(brandInput.value.trim() && codeInput.value.trim())) {
        waitForModel(form, true);
        refine.hidden = true;
        feedback(form, 'Открываем карточку товара Ozon…');
        try {
          const item = session.resolved || await resolveShort(token, AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]));
          if (controller.signal.aborted) return;
          session.resolved = item;
          session.productUrl = item.productUrl;
          Object.assign(query, item);
          if (!form.elements.name.value) form.elements.name.value = item.name || [item.brand, item.code].filter(Boolean).join(' ');
        } catch (error) {
          if (controller.signal.aborted || useSavedPart(session, query)) return;
          throw error;
        }
      }
      const brand = brandInput.value.trim() || query.brand;
      const code = codeInput.value.trim() || query.code;
      if (!query.gtin) {
        brandInput.value = brand || '';
        codeInput.value = code || '';
      }
      if (!query.gtin && (!brand || !code)) {
        if (useSavedPart(session, query)) return;
        feedback(form, query.url ? 'Ссылка распознана. Для поиска укажите производителя и артикул с карточки Ozon или введите модель вручную.' : 'Укажите производителя и артикул либо введите параметры вручную.');
        return;
      }
      feedback(form, 'Ищем карточку в Open Icecat…');
      const part = await lookupIcecat(key, { brand, code, gtin: query.gtin }, shopname, AbortSignal.any([controller.signal, AbortSignal.timeout(9000)]));
      if (controller.signal.aborted) return;
      fill(form, key, part);
      session.icecatId = part.icecatId;
      feedback(form, 'Карточка найдена. Сверьте модель и параметры и нажмите «Применить».');
    } catch (error) {
      if (!controller.signal.aborted) feedback(form, error.message);
    } finally {
      if (!controller.signal.aborted) {
        waitForModel(form, false);
        refine.hidden = Boolean(session.icecatId);
        button.disabled = false;
      }
    }
  }

  function render(state) {
    const own = state.caseMode === 'own';
    root.querySelector('[data-case-choice]').hidden = state.stage === 'summary';
    root.querySelector('[data-case-part]').hidden = !own;
    root.querySelector('[data-print-settings]').hidden = own;
    root.querySelector('[data-print-preview]').hidden = own;
    root.querySelector('[data-own-preview]').hidden = !own;
    root.querySelector('[data-own-case-name]').textContent = state.hardware.case?.name || 'Модель пока не указана';
    for (const [key, section] of cards) {
      const part = state.hardware[key];
      const chosen = section.querySelector('[data-chosen]');
      chosen.hidden = !part;
      chosen.textContent = part?.name || '';
      const link = section.querySelector('[data-product-link]');
      link.hidden = !part?.url;
      if (part?.url) link.href = part.productUrl || part.url;
      else link.removeAttribute('href');
      section.querySelector('[data-credit]').hidden = !part?.icecatId;
      section.querySelector('[data-preference]').hidden = Boolean(part);
      section.querySelector('[data-remove]').hidden = !part;
      section.querySelector('[data-edit]').textContent = part ? 'Изменить модель' : 'Указать модель';
    }
    const checks = compatibility(state);
    root.querySelector('[data-fit-panel]').hidden = checks.length === 0;
    root.querySelector('[data-fit-list]').innerHTML = checks.map(([key, result]) => `<div><dt>${escape(key)}</dt><dd>${escape(result)}</dd></div>`).join('');
  }
  return { close, render };
}

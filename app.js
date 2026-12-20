'use strict';

/*
 * Кабинет покупателя — прототип.
 * Данные заявки читаются из data/order.json (учебные данные задания).
 * Состояния обработки и оплаты задаются в STATES ниже; демо-переключатель
 * меняет только статусы, товарные данные и суммы всегда берутся из JSON.
 */

// --- Этапы обработки заявки (то, что делает компания) ---
const STAGES = [
  { id: 'received',  title: 'Заявка получена',       hint: 'Мы получили ваш список товаров' },
  { id: 'matching',  title: 'Подбираем товары',      hint: 'Ищем товары у поставщиков и уточняем цены' },
  { id: 'offer',     title: 'Предложение готово',    hint: 'Проверьте подбор и оплатите счёт' },
  { id: 'assembling',title: 'Собираем заказ',        hint: 'Резервируем товар у поставщиков' },
  { id: 'shipped',   title: 'Отгружено',             hint: 'Заказ передан в доставку' },
  { id: 'done',      title: 'Заказ выполнен',        hint: 'Товары получены' },
];

// --- Статусы оплаты (отдельно от обработки) ---
const PAYMENT = {
  not_due:  { label: 'Оплата пока не нужна', tone: 'neutral' },
  unpaid:   { label: 'Счёт не оплачен',      tone: 'warn' },
  checking: { label: 'Проверяем оплату',     tone: 'info' },
  paid:     { label: 'Оплачено',             tone: 'ok' },
};

// --- Демо-состояния: сочетание этапа, оплаты и судьбы неподобранной позиции ---
const STATES = {
  matching: {
    name: 'Идёт подбор',
    stage: 'matching', payment: 'not_due', pending: 'searching',
    banner: {
      tone: 'info',
      title: 'Подобрали 9 из 10 позиций',
      text: 'Ещё ищем «Тройник DN160/110 45°». Как только найдём, обновим цену и пришлём уведомление. Сейчас от вас ничего не требуется.',
    },
    invoice: 'preliminary',
  },
  offer: {
    name: 'Нужно ваше действие',
    stage: 'offer', payment: 'unpaid', pending: 'not_found',
    banner: {
      tone: 'warn',
      title: 'Предложение готово — проверьте и оплатите счёт',
      text: '«Тройник DN160/110 45°» сейчас нет у поставщиков, он не вошёл в счёт. Можно оплатить 9 позиций, а тройник мы добавим отдельным счётом, когда он появится.',
    },
    invoice: 'final',
  },
  checking: {
    name: 'Оплата отправлена',
    stage: 'offer', payment: 'checking', pending: 'not_found',
    banner: {
      tone: 'info',
      title: 'Проверяем поступление оплаты',
      text: 'Обычно это занимает до 1 рабочего дня. Как только деньги поступят, начнём собирать заказ.',
    },
    invoice: 'final',
  },
  assembling: {
    name: 'Оплачено',
    stage: 'assembling', payment: 'paid', pending: 'not_found',
    banner: {
      tone: 'ok',
      title: 'Оплата получена, собираем заказ',
      text: 'Сроки отгрузки считаются от даты оплаты: 2–3 рабочих дня для большинства позиций, 5–7 для трубы DN160 и обратного клапана.',
    },
    invoice: 'final',
  },
  done: {
    name: 'Выполнен',
    stage: 'done', payment: 'paid', pending: 'not_found',
    banner: {
      tone: 'ok',
      title: 'Заказ выполнен',
      text: 'Спасибо! Если с товаром что-то не так, напишите менеджеру.',
    },
    invoice: 'final',
  },
};

const DEFAULT_STATE = 'matching';

// --- Утилиты ---
const rub = (kopecks) =>
  (kopecks / 100).toLocaleString('ru-RU', { minimumFractionDigits: kopecks % 100 ? 2 : 0, maximumFractionDigits: 2 }) + '\u00a0₽';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function currentStateKey() {
  const key = new URLSearchParams(location.search).get('state');
  return STATES[key] ? key : DEFAULT_STATE;
}

function setState(key) {
  const url = new URL(location.href);
  if (key === DEFAULT_STATE) url.searchParams.delete('state'); else url.searchParams.set('state', key);
  history.replaceState(null, '', url);
  render(window.__order, key);
}

// --- Рендер ---
function renderDemoButtons(active) {
  const box = document.getElementById('demo-buttons');
  box.innerHTML = Object.entries(STATES).map(([key, s]) =>
    `<button type="button" class="chip${key === active ? ' chip--active' : ''}" data-state="${key}" aria-pressed="${key === active}">${esc(s.name)}</button>`
  ).join('');
  box.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => setState(b.dataset.state)));
}

function renderTimeline(stageId) {
  const idx = STAGES.findIndex((s) => s.id === stageId);
  return `<ol class="timeline" aria-label="Этапы обработки заявки">${STAGES.map((s, i) => {
    const cls = i < idx ? 'done' : i === idx ? 'current' : 'todo';
    const mark = i < idx ? '✓' : i + 1;
    return `<li class="timeline__step timeline__step--${cls}"${i === idx ? ' aria-current="step"' : ''}>
      <span class="timeline__dot">${mark}</span>
      <span class="timeline__text"><b>${esc(s.title)}</b><small>${esc(s.hint)}</small></span>
    </li>`;
  }).join('')}</ol>`;
}

function pendingView(mode) {
  return mode === 'searching'
    ? { badge: 'Ищем товар', tone: 'info', note: 'Подбираем у поставщиков. Цена появится после подбора.' }
    : { badge: 'Нет в наличии', tone: 'muted', note: 'Не найден у поставщиков и не вошёл в счёт. Добавим отдельным счётом, когда появится.' };
}

function renderItems(items, state) {
  const pv = pendingView(state.pending);
  const rows = items.map((it, n) => {
    if (it.status !== 'matched') {
      return `<tr class="row row--pending">
        <td class="c-num" data-label="№">${n + 1}</td>
        <td class="c-name" data-label="Позиция">
          <div class="req">${esc(it.clientName)}</div>
          <div class="offer offer--none"><span class="badge badge--${pv.tone}">${pv.badge}</span> ${esc(pv.note)}</div>
        </td>
        <td class="c-qty" data-label="Кол-во">${it.quantity}&nbsp;${esc(it.unit)}</td>
        <td class="c-price" data-label="Цена"><span class="dash" title="Цена пока не известна">—</span></td>
        <td class="c-sum" data-label="Сумма"><span class="dash">не входит в итог</span></td>
        <td class="c-eta" data-label="Отгрузка"><span class="dash">—</span></td>
      </tr>`;
    }
    return `<tr class="row">
      <td class="c-num" data-label="№">${n + 1}</td>
      <td class="c-name" data-label="Позиция">
        <div class="req" title="Как в вашей заявке">${esc(it.clientName)}</div>
        <div class="offer"><span class="arrow" aria-hidden="true">↳</span> <span class="offer__label">Предлагаем:</span> ${esc(it.supplierName)} <span class="sku">арт. ${esc(it.supplierSku)}</span></div>
      </td>
      <td class="c-qty" data-label="Кол-во">${it.quantity}&nbsp;${esc(it.unit)}</td>
      <td class="c-price" data-label="Цена">${rub(it.unitPriceKopecks)}</td>
      <td class="c-sum" data-label="Сумма"><b>${rub(it.lineTotalKopecks)}</b></td>
      <td class="c-eta" data-label="Отгрузка">${esc(it.shippingEta)}</td>
    </tr>`;
  }).join('');

  return `<div class="table-wrap"><table class="items">
    <thead><tr>
      <th class="c-num">№</th><th class="c-name">Ваша позиция → предложенный товар</th>
      <th class="c-qty">Кол-во</th><th class="c-price">Цена</th><th class="c-sum">Сумма</th><th class="c-eta">Срок отгрузки</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table></div>`;
}

function renderTotals(order, state) {
  const matched = order.items.filter((i) => i.status === 'matched');
  const sum = matched.reduce((a, i) => a + i.lineTotalKopecks, 0);
  const pendingCount = order.items.length - matched.length;
  const final = state.invoice === 'final';
  const note = !pendingCount ? '' : state.pending === 'searching'
    ? `Итог предварительный: в нём ${matched.length} из ${order.items.length} позиций. Когда подберём оставшуюся, сумма увеличится.`
    : `В итог и счёт вошли ${matched.length} из ${order.items.length} позиций. Ненайденная позиция не оплачивается.`;
  return `<section class="card totals" aria-label="Итог">
    <div class="totals__row"><span>${final ? 'Итого к оплате' : 'Предварительный итог'}</span><strong class="totals__sum">${rub(sum)}</strong></div>
    <div class="totals__meta">${matched.length} из ${order.items.length} позиций с ценой${pendingCount ? ` · ${pendingCount} без цены` : ''}</div>
    ${note ? `<p class="totals__note">${esc(note)}</p>` : ''}
  </section>`;
}

function renderInvoice(order, state) {
  const inv = order.invoice;
  const payment = PAYMENT[state.payment];
  const label = state.invoice === 'final' ? 'Скачать счёт (PDF)' : 'Скачать предварительный счёт (PDF)';
  return `<section class="card invoice" aria-label="Счёт">
    <div class="invoice__head">
      <h2>Счёт № ${esc(inv.number)}</h2>
      <span class="badge badge--${payment.tone}">${esc(payment.label)}</span>
    </div>
    <p class="muted">${state.invoice === 'final'
      ? 'Оплатите по реквизитам в счёте. После оплаты статус обновится автоматически.'
      : 'Счёт на подобранные позиции. Оплачивать пока не нужно — дождитесь, пока мы закончим подбор.'}</p>
    <a class="btn" href="${esc(inv.url)}" download="${esc(inv.filename)}">⬇ ${label}</a>
    <p class="fine">${esc(inv.note)}</p>
  </section>`;
}

function renderPayer(p) {
  return `<section class="card payer" aria-label="Реквизиты покупателя">
    <h2>Покупатель / плательщик</h2>
    <dl>
      <dt>Организация</dt><dd>${esc(p.name)}</dd>
      <dt>ИНН / КПП</dt><dd>${esc(p.inn)} / ${esc(p.kpp)}</dd>
      <dt>Адрес</dt><dd>${esc(p.address)}</dd>
      <dt>Email</dt><dd>${esc(p.email)}</dd>
    </dl>
    ${p.isFictional ? `<p class="fine">${esc(p.note)}</p>` : ''}
  </section>`;
}

function render(order, key) {
  const state = STATES[key];
  renderDemoButtons(key);
  document.getElementById('payer-short').textContent = order.payer.name;
  const stage = STAGES.find((s) => s.id === state.stage);
  const payment = PAYMENT[state.payment];

  document.getElementById('app').innerHTML = `
    <section class="hero">
      <div>
        <p class="eyebrow">Заявка</p>
        <h1>№ ${esc(order.number)}</h1>
      </div>
      <div class="hero__status">
        <span class="badge badge--stage">${esc(stage.title)}</span>
        <span class="badge badge--${payment.tone}">${esc(payment.label)}</span>
      </div>
    </section>

    <section class="banner banner--${state.banner.tone}" role="status">
      <strong>${esc(state.banner.title)}</strong>
      <p>${esc(state.banner.text)}</p>
    </section>

    <section class="card"><h2 class="sr-only">Этапы</h2>${renderTimeline(state.stage)}</section>

    <div class="grid">
      <div class="grid__main">
        <section class="card card--flush">
          <div class="card__head"><h2>Товары</h2><span class="muted">${order.items.length} позиций в заявке</span></div>
          ${renderItems(order.items, state)}
        </section>
      </div>
      <aside class="grid__side">
        ${renderTotals(order, state)}
        ${renderInvoice(order, state)}
        ${renderPayer(order.payer)}
      </aside>
    </div>`;
  document.title = `Заявка № ${order.number} — ${stage.title}`;
}

fetch('data/order.json')
  .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then((order) => { window.__order = order; render(order, currentStateKey()); })
  .catch(() => {
    document.getElementById('app').innerHTML = '<p class="error">Не удалось загрузить заявку. Обновите страницу.</p>';
  });

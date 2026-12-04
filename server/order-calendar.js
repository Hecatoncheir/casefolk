const monthFormat = new Intl.DateTimeFormat('ru', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayFormat = new Intl.DateTimeFormat('ru', { dateStyle: 'long', timeZone: 'UTC' });
const todayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' });
const isoDate = date => date.toISOString().slice(0, 10);
const utcDate = day => new Date(`${day}T00:00:00Z`);
const shortDate = day => day.split('-').reverse().join('.');
const arrowSteps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

export function bindOrderCalendar(calendar) {
  const find = selector => calendar.querySelector(selector);
  const from = find('[name=from]');
  const to = find('[name=to]');
  const summary = find('summary');
  const grid = find('[data-calendar-days]');
  const today = todayFormat.format(new Date());
  let activeDay = today;
  let pendingFrom = '';

  function render(focus = false) {
    const date = utcDate(activeDay);
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth();
    const start = new Date(Date.UTC(year, month, 1));
    const count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const firstColumn = (start.getUTCDay() + 6) % 7;
    const rangeStart = pendingFrom || from.value || to.value;
    const rangeEnd = pendingFrom || to.value || from.value;
    const buttons = Array.from({ length: count }, (_, index) => {
      const current = new Date(Date.UTC(year, month, index + 1));
      const day = isoDate(current);
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = index + 1;
      button.dataset.day = day;
      button.tabIndex = day === activeDay ? 0 : -1;
      button.setAttribute('aria-label', dayFormat.format(current));
      button.setAttribute('aria-pressed', String(day >= rangeStart && day <= rangeEnd));
      if (day === today) button.setAttribute('aria-current', 'date');
      if (day === rangeStart || day === rangeEnd) button.dataset.rangeEdge = '';
      return button;
    });
    find('[data-month-label]').textContent = monthFormat.format(start);
    find('[data-date-hint]').textContent = pendingFrom ? 'Выберите конец периода.' : 'Выберите начало периода.';
    grid.replaceChildren(...Array.from({ length: firstColumn }, () => document.createElement('span')), ...buttons);
    if (focus) grid.querySelector('[tabindex="0"]').focus();
  }

  function updateSummary() {
    const dates = [];
    if (from.value) dates.push(`с ${shortDate(from.value)}`);
    if (to.value) dates.push(`по ${shortDate(to.value)}`);
    summary.textContent = `Период · ${dates.join(' ') || 'Все даты'}`;
  }

  function apply(start, end) {
    from.value = start;
    to.value = end;
    from.dispatchEvent(new Event('input', { bubbles: true }));
    calendar.open = false;
    summary.focus();
  }

  calendar.addEventListener('toggle', () => {
    pendingFrom = '';
    if (calendar.open) {
      activeDay = from.value || to.value || today;
      render();
    }
  });
  calendar.addEventListener('input', event => {
    if (event.target !== from && event.target !== to) return;
    pendingFrom = '';
    activeDay = event.target.value || activeDay;
    updateSummary();
    render();
  });
  calendar.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-clear-range')) return apply('', '');
    if (button.dataset.monthStep) {
      const date = utcDate(activeDay);
      activeDay = isoDate(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + Number(button.dataset.monthStep), 1)));
      return render();
    }
    if (!button.dataset.day) return;
    activeDay = button.dataset.day;
    if (pendingFrom) return apply(...[pendingFrom, activeDay].sort());
    pendingFrom = activeDay;
    render(true);
  });
  calendar.addEventListener('keydown', event => {
    if (event.key === 'Escape' && calendar.open) {
      event.preventDefault();
      calendar.open = false;
      summary.focus();
      return;
    }
    const step = arrowSteps[event.key];
    if (!step || !event.target.matches('[data-day]')) return;
    event.preventDefault();
    const date = utcDate(event.target.dataset.day);
    date.setUTCDate(date.getUTCDate() + step);
    activeDay = isoDate(date);
    render(true);
  });
  document.addEventListener('click', event => {
    if (calendar.open && !event.composedPath().includes(calendar)) calendar.open = false;
  });
  updateSummary();
}

const monthTitle = document.querySelector('#month-title');
const status = document.querySelector('#status');
const list = document.querySelector('#party-list');
const nextButton = document.querySelector('#next-month');
const budapestTimeZone = 'Europe/Budapest';
const formatter = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: budapestTimeZone });
const currentMonthParts = new Intl.DateTimeFormat('en-US', {
  timeZone: budapestTimeZone, year: 'numeric', month: 'numeric'
}).formatToParts(new Date());
const currentYear = Number(currentMonthParts.find(part => part.type === 'year').value);
const currentMonth = Number(currentMonthParts.find(part => part.type === 'month').value) - 1;
let displayedMonth = new Date(Date.UTC(currentYear, currentMonth, 1));

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function safeDescription(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style, iframe, object, embed').forEach(node => node.remove());
  doc.querySelectorAll('*').forEach(node => {
    [...node.attributes].forEach(attribute => {
      if (attribute.name.toLowerCase().startsWith('on')) node.removeAttribute(attribute.name);
    });
    if (node.tagName === 'A') {
      const href = node.getAttribute('href') || '';
      if (!/^https?:|^mailto:/i.test(href)) node.removeAttribute('href');
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
  });
  return doc.body.innerHTML;
}

function addText(parent, tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = value;
  parent.append(element);
  return element;
}

function renderParty(party) {
  const card = document.createElement('article');
  card.className = `party${party.cancelled ? ' cancelled' : ''}`;
  const top = document.createElement('div');
  top.className = 'party-top';
  addText(top, 'h3', '', party.title);
  if (party.cancelled) addText(top, 'span', 'badge', 'Cancelled');
  card.append(top);

  const start = new Date(party.start);
  const end = new Date(party.end);
  const date = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: budapestTimeZone }).format(start);
  const time = `${new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', timeZone: budapestTimeZone }).format(start)}–${new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', timeZone: budapestTimeZone }).format(end)}`;
  addText(card, 'p', 'meta', `${date} · ${time}${party.location ? ` · ${party.location}` : ''}`);

  if (party.description) {
    const details = document.createElement('details');
    details.className = 'description';
    addText(details, 'summary', '', 'Event details');
    const body = document.createElement('div');
    body.className = 'description-body';
    body.innerHTML = safeDescription(party.description);
    details.append(body);
    card.append(details);
  }
  return card;
}

async function loadMonth() {
  const month = monthKey(displayedMonth);
  monthTitle.textContent = formatter.format(displayedMonth);
  list.replaceChildren();
  status.textContent = 'Loading parties…';
  nextButton.disabled = true;
  try {
    const response = await fetch(`data/${month}.json`, { cache: 'no-cache' });
    if (response.status === 404) {
      status.textContent = 'No parties listed for this month yet.';
      return;
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const parties = await response.json();
    if (!Array.isArray(parties) || parties.length === 0) {
      status.textContent = 'No upcoming parties listed for this month.';
      return;
    }
    status.textContent = '';
    parties.forEach(party => list.append(renderParty(party)));
  } catch (error) {
    status.textContent = 'Party data could not be loaded. Please try again later.';
    console.error(error);
  } finally {
    nextButton.disabled = false;
  }
}

nextButton.addEventListener('click', () => {
  displayedMonth = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth() + 1, 1);
  loadMonth();
});

loadMonth();

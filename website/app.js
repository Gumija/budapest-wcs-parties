const monthTitle = document.querySelector('#month-title');
const status = document.querySelector('#status');
const list = document.querySelector('#party-list');
const calendar = document.querySelector('#calendar');
const selectedDateTitle = document.querySelector('#selected-date');
const previousButton = document.querySelector('#previous-month');
const nextButton = document.querySelector('#next-month');
const refreshIndicator = document.querySelector('#refresh-indicator');
const budapestTimeZone = 'Europe/Budapest';
const formatter = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: budapestTimeZone });
const dateFormatter = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: budapestTimeZone });
const currentMonthParts = new Intl.DateTimeFormat('en-US', {
  timeZone: budapestTimeZone, year: 'numeric', month: 'numeric', day: 'numeric'
}).formatToParts(new Date());
const currentYear = Number(currentMonthParts.find(part => part.type === 'year').value);
const currentMonth = Number(currentMonthParts.find(part => part.type === 'month').value) - 1;
const today = Number(currentMonthParts.find(part => part.type === 'day').value);
let displayedMonth = new Date(Date.UTC(currentYear, currentMonth, 1));
let parties = [];
let selectedDay = today;
const monthCache = new Map();
const databaseName = 'budapest-wcs-parties';

function openMonthDatabase() {
  if (!('indexedDB' in window)) return Promise.resolve(null);
  return new Promise(resolve => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('months', { keyPath: 'month' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

const monthDatabase = openMonthDatabase();

async function readStoredMonth(month) {
  const db = await monthDatabase;
  if (!db) return null;
  return new Promise(resolve => {
    const request = db.transaction('months').objectStore('months').get(month);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => resolve(null);
  });
}

async function storeMonth(month, data) {
  const db = await monthDatabase;
  if (!db) return;
  await new Promise(resolve => {
    const request = db.transaction('months', 'readwrite').objectStore('months').put({ month, ...data, savedAt: Date.now() });
    request.onsuccess = request.onerror = () => resolve();
  });
}

function updateCycleStartedAt(now = new Date()) {
  const cycle = new Date(now);
  cycle.setUTCHours(3, 5, 0, 0);
  if (now < cycle) cycle.setUTCDate(cycle.getUTCDate() - 1);
  return cycle.getTime();
}

async function cleanOldMonths() {
  const db = await monthDatabase;
  if (!db) return;
  const cutoff = new Date(Date.UTC(currentYear, currentMonth - 3, 1));
  const oldestKept = monthKey(cutoff);
  await new Promise(resolve => {
    const request = db.transaction('months', 'readwrite').objectStore('months').openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return resolve();
      if (cursor.value.month < oldestKept) cursor.delete();
      cursor.continue();
    };
    request.onerror = () => resolve();
  });
}

function monthKey(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function dayInBudapest(value) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: budapestTimeZone, year: 'numeric', month: 'numeric', day: 'numeric'
  }).formatToParts(new Date(value));
  return Number(parts.find(part => part.type === 'day').value);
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

function addLocation(parent, location) {
  if (!location || location.trim() === '-' || location.trim() === '- -') return;

  const separator = location.indexOf(',');
  const venue = separator === -1 ? location.trim() : location.slice(0, separator).trim();
  const address = separator === -1 ? '' : location.slice(separator + 1).trim();
  const link = document.createElement('a');
  link.className = 'location';
  link.href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location.trim())}`;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.setAttribute('aria-label', `Open ${venue}${address ? `, ${address}` : ''} in maps`);
  addText(link, 'strong', '', venue);
  if (address) addText(link, 'span', '', address);
  parent.append(link);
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
  const timeFormat = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', timeZone: budapestTimeZone });
  const time = `${timeFormat.format(start)}–${timeFormat.format(end)}`;
  addText(card, 'p', 'meta', time);
  addLocation(card, party.location);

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

function renderCalendar() {
  const year = displayedMonth.getUTCFullYear();
  const month = displayedMonth.getUTCMonth();
  const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const eventsByDay = new Map();
  parties.forEach(party => {
    const day = dayInBudapest(party.start);
    eventsByDay.set(day, (eventsByDay.get(day) || 0) + 1);
  });

  calendar.replaceChildren();
  ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach(day => {
    const label = document.createElement('span');
    label.className = 'weekday';
    label.textContent = day;
    calendar.append(label);
  });
  const mondayOffset = (firstWeekday + 6) % 7;
  for (let i = 0; i < mondayOffset; i += 1) {
    const blank = document.createElement('span');
    blank.className = 'calendar-blank';
    calendar.append(blank);
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const dayEvents = eventsByDay.get(day) || 0;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `calendar-day${dayEvents ? ' has-events' : ''}${day === selectedDay ? ' selected' : ''}${year === currentYear && month === currentMonth && day === today ? ' today' : ''}`;
    button.setAttribute('aria-label', `${day} ${formatter.format(displayedMonth)}${dayEvents ? `, ${dayEvents} ${dayEvents === 1 ? 'event' : 'events'}` : ''}`);
    button.setAttribute('aria-pressed', String(day === selectedDay));
    button.append(document.createTextNode(day));
    if (dayEvents) {
      const marker = document.createElement('span');
      marker.className = 'event-marker';
      marker.setAttribute('aria-hidden', 'true');
      button.append(marker);
    }
    button.addEventListener('click', () => {
      selectedDay = day;
      renderCalendar();
      renderAgenda();
    });
    calendar.append(button);
  }
}

function renderAgenda() {
  const selectedDate = new Date(Date.UTC(displayedMonth.getUTCFullYear(), displayedMonth.getUTCMonth(), selectedDay, 12));
  selectedDateTitle.textContent = dateFormatter.format(selectedDate);
  const selectedParties = parties.filter(party => dayInBudapest(party.start) === selectedDay);
  list.replaceChildren();
  if (!selectedParties.length) {
    addText(list, 'p', 'empty-day', 'No parties on this day. Choose a marked date to see its events.');
    return;
  }
  selectedParties.forEach(party => {
    const card = renderParty(party);
    if (selectedParties.length === 1 && window.matchMedia('(min-width: 701px)').matches) {
      card.querySelector('.description')?.setAttribute('open', '');
    }
    list.append(card);
  });
}

function showMonth(monthData, month) {
  if (monthKey(displayedMonth) !== month) return;
  parties = monthData.parties;
  status.textContent = monthData.missing
    ? 'No parties listed for this month yet.'
    : parties.length ? '' : 'No upcoming parties listed for this month.';
  const monthIsCurrent = displayedMonth.getUTCFullYear() === currentYear && displayedMonth.getUTCMonth() === currentMonth;
  selectedDay = monthIsCurrent ? today : 1;
  renderCalendar();
  renderAgenda();
}

async function loadMonth() {
  const indicatorStartedAt = Date.now();
  const month = monthKey(displayedMonth);
  monthTitle.textContent = formatter.format(displayedMonth);
  const cached = monthCache.get(month) || await readStoredMonth(month);
  if (monthKey(displayedMonth) !== month) return;
  if (cached) {
    monthCache.set(month, cached);
    showMonth(cached, month);
  } else {
    calendar.replaceChildren();
    list.replaceChildren();
    status.textContent = 'Loading parties…';
  }

  // The updater runs at 03:00 UTC. Refresh at most once per cycle, after
  // allowing five minutes for the workflow to publish the new month files.
  if (cached && cached.savedAt >= updateCycleStartedAt()) return;

  refreshIndicator.hidden = false;
  try {
    const response = await fetch(`data/${month}.json`, { cache: 'no-cache' });
    const monthData = response.status === 404
      ? { parties: [], missing: true }
      : response.ok
        ? { parties: await response.json().then(data => Array.isArray(data) ? data : []), missing: false }
        : (() => { throw new Error(`HTTP ${response.status}`); })();
    const downloadedMonth = { ...monthData, savedAt: Date.now() };
    monthCache.set(month, downloadedMonth);
    await storeMonth(month, monthData);
    showMonth(downloadedMonth, month);
    await cleanOldMonths();
  } catch (error) {
    if (!cached && monthKey(displayedMonth) === month) {
      parties = [];
      status.textContent = 'Party data is unavailable offline. Open this month while online to save it.';
    }
    console.error(error);
  } finally {
    const remainingIndicatorTime = 1000 - (Date.now() - indicatorStartedAt);
    if (remainingIndicatorTime > 0) {
      await new Promise(resolve => setTimeout(resolve, remainingIndicatorTime));
    }
    if (monthKey(displayedMonth) === month) refreshIndicator.hidden = true;
  }
}

previousButton.addEventListener('click', () => {
  displayedMonth = new Date(Date.UTC(displayedMonth.getUTCFullYear(), displayedMonth.getUTCMonth() - 1, 1));
  loadMonth();
});
nextButton.addEventListener('click', () => {
  displayedMonth = new Date(Date.UTC(displayedMonth.getUTCFullYear(), displayedMonth.getUTCMonth() + 1, 1));
  loadMonth();
});

loadMonth();
cleanOldMonths();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('service-worker.js').catch(error => console.error('Offline support could not start:', error)));
}

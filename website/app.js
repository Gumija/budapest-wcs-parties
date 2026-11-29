const monthTitle = document.querySelector('#month-title');
const status = document.querySelector('#status');
const list = document.querySelector('#party-list');
let calendar = document.querySelector('#calendar');
const calendarTrack = document.createElement('div');
calendarTrack.className = 'calendar-track';
calendar.parentNode.insertBefore(calendarTrack, calendar);
calendarTrack.append(calendar);
const selectedDateTitle = document.querySelector('#selected-date');
const previousButton = document.querySelector('#previous-month');
const nextButton = document.querySelector('#next-month');
const calendarColumn = document.querySelector('.calendar-column');
const refreshIndicator = document.querySelector('#refresh-indicator');
const languagePicker = document.querySelector('.language-picker');
const budapestTimeZone = 'Europe/Budapest';
const supportedLanguages = ['en', 'hu'];
const savedLanguage = localStorage.getItem('budapest-wcs-language');
let language = supportedLanguages.includes(savedLanguage) ? savedLanguage
  : (navigator.languages || [navigator.language]).map(value => value.toLowerCase().split('-')[0]).find(value => supportedLanguages.includes(value)) || 'en';
let translations = {};
let formatter;
let dateFormatter;
let timeFormatter;
const currentMonthParts = new Intl.DateTimeFormat('en-US', {
  timeZone: budapestTimeZone, year: 'numeric', month: 'numeric', day: 'numeric'
}).formatToParts(new Date());
const currentYear = Number(currentMonthParts.find(part => part.type === 'year').value);
const currentMonth = Number(currentMonthParts.find(part => part.type === 'month').value) - 1;
const today = Number(currentMonthParts.find(part => part.type === 'day').value);
let displayedMonth = new Date(Date.UTC(currentYear, currentMonth, 1));
let parties = [];
let selectedDay = today;
let currentMonthMissing = false;
const monthCache = new Map();
const databaseName = 'budapest-wcs-parties';

function t(key, values = {}) {
  return (translations[key] || key).replace(/\{(\w+)\}/g, (_, name) => values[name] ?? '');
}

function setFormatters() {
  formatter = new Intl.DateTimeFormat(language, { month: 'long', year: 'numeric', timeZone: budapestTimeZone });
  dateFormatter = new Intl.DateTimeFormat(language, { weekday: 'long', day: 'numeric', month: 'long', timeZone: budapestTimeZone });
  timeFormatter = new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit', timeZone: budapestTimeZone });
}

async function setLanguage(nextLanguage) {
  language = supportedLanguages.includes(nextLanguage) ? nextLanguage : 'en';
  try {
    const response = await fetch(`locales/${language}.json`, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    translations = await response.json();
  } catch (error) {
    if (language !== 'en') {
      language = 'en';
      const response = await fetch('locales/en.json');
      translations = await response.json();
    } else {
      console.error('Translations could not be loaded:', error);
    }
  }
  document.documentElement.lang = language;
  document.querySelector('link[rel="manifest"]').href = `manifest-${language}.webmanifest`;
  document.querySelector('meta[name="apple-mobile-web-app-title"]').content = language === 'hu' ? 'WCS Bulik' : 'WCS Parties';
  document.querySelectorAll('.language-option').forEach(option => {
    option.setAttribute('aria-pressed', String(option.dataset.language === language));
  });
  document.querySelectorAll('[data-i18n]').forEach(element => { element.textContent = t(element.dataset.i18n); });
  document.title = t('pageTitle');
  document.querySelectorAll('[data-i18n-aria-label]').forEach(element => { element.setAttribute('aria-label', t(element.dataset.i18nAriaLabel)); });
  setFormatters();
}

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
  link.setAttribute('aria-label', t('openInMaps', { place: `${venue}${address ? `, ${address}` : ''}` }));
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
  if (party.cancelled) addText(top, 'span', 'badge', t('cancelled'));
  card.append(top);

  const start = new Date(party.start);
  const end = new Date(party.end);
  const time = `${timeFormatter.format(start)}–${timeFormatter.format(end)}`;
  addText(card, 'p', 'meta', time);
  addLocation(card, party.location);

  if (party.description) {
    const details = document.createElement('details');
    details.className = 'description';
    addText(details, 'summary', '', t('eventDetails'));
    const body = document.createElement('div');
    body.className = 'description-body';
    body.innerHTML = safeDescription(party.description);
    details.append(body);
    card.append(details);
  }
  return card;
}

function renderCalendar(target = calendar, monthDate = displayedMonth, monthParties = parties, selected = selectedDay, interactive = true) {
  const year = monthDate.getUTCFullYear();
  const month = monthDate.getUTCMonth();
  const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const eventsByDay = new Map();
  monthParties.forEach(party => {
    const day = dayInBudapest(party.start);
    eventsByDay.set(day, (eventsByDay.get(day) || 0) + 1);
  });

  target.replaceChildren();
  const weekdayFormatter = new Intl.DateTimeFormat(language, { weekday: 'short', timeZone: 'UTC' });
  const weekdays = Array.from({ length: 7 }, (_, index) => weekdayFormatter.format(new Date(Date.UTC(2024, 0, index + 1))));
  weekdays.forEach(day => {
    const label = document.createElement('span');
    label.className = 'weekday';
    label.textContent = day;
    target.append(label);
  });
  const mondayOffset = (firstWeekday + 6) % 7;
  for (let i = 0; i < mondayOffset; i += 1) {
    const blank = document.createElement('span');
    blank.className = 'calendar-blank';
    target.append(blank);
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const dayEvents = eventsByDay.get(day) || 0;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `calendar-day${dayEvents ? ' has-events' : ''}${day === selected ? ' selected' : ''}${year === currentYear && month === currentMonth && day === today ? ' today' : ''}`;
    const eventCount = new Intl.NumberFormat(language).format(dayEvents);
    button.setAttribute('aria-label', `${day} ${formatter.format(monthDate)}${dayEvents ? `, ${t(dayEvents === 1 ? 'eventCountOne' : 'eventCountMany', { count: eventCount })}` : ''}`);
    button.setAttribute('aria-pressed', String(day === selected));
    button.append(document.createTextNode(day));
    if (dayEvents) {
      const marker = document.createElement('span');
      marker.className = 'event-marker';
      marker.setAttribute('aria-hidden', 'true');
      button.append(marker);
    }
    if (interactive) button.addEventListener('click', () => {
      selectedDay = day;
      renderCalendar();
      renderAgenda();
    });
    target.append(button);
  }
}

async function getMonthParties(date) {
  const key = monthKey(date);
  const cached = monthCache.get(key) || await readStoredMonth(key);
  if (cached) return cached.parties;
  try {
    const response = await fetch(`data/${key}.json`, { cache: 'no-cache' });
    if (!response.ok) return [];
    const items = await response.json();
    return Array.isArray(items) ? items : [];
  } catch { return []; }
}

function renderAgenda() {
  const selectedDate = new Date(Date.UTC(displayedMonth.getUTCFullYear(), displayedMonth.getUTCMonth(), selectedDay, 12));
  const formattedDate = dateFormatter.format(selectedDate);
  selectedDateTitle.textContent = language === 'hu'
    ? formattedDate.charAt(0).toLocaleUpperCase(language) + formattedDate.slice(1)
    : formattedDate;
  const selectedParties = parties.filter(party => dayInBudapest(party.start) === selectedDay);
  list.replaceChildren();
  if (!selectedParties.length) {
    addText(list, 'p', 'empty-day', t('emptyDay'));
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
  currentMonthMissing = monthData.missing;
  status.textContent = currentMonthMissing
    ? t('monthMissing')
    : parties.length ? '' : t('monthEmpty');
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
    status.textContent = t('loading');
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
      status.textContent = t('offlineUnavailable');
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

let swipeStart = null;
let swipeAnimating = false;
let adjacentCalendar = null;
let adjacentReady = false;
let dragDirection = 0;
async function navigateMonth(direction) {
  if (swipeAnimating || swipeStart) return;
  swipeAnimating = true;
  dragDirection = direction;
  const nextMonth = new Date(Date.UTC(displayedMonth.getUTCFullYear(), displayedMonth.getUTCMonth() + direction, 1));
  adjacentCalendar = document.createElement('div');
  adjacentCalendar.className = 'calendar calendar-adjacent';
  const adjacent = adjacentCalendar;
  const data = await getMonthParties(nextMonth);
  renderCalendar(adjacent, nextMonth, data, 1, false);
  if (direction > 0) calendarTrack.append(adjacent);
  else calendarTrack.prepend(adjacent);
  calendarTrack.classList.add('calendar-track-active');
  calendarTrack.style.width = '200%';
  calendarTrack.style.transition = 'none';
  calendarTrack.style.transform = direction > 0 ? 'translateX(0)' : 'translateX(-50%)';
  // Commit layout before starting the same 220ms slide used by touch swipes.
  calendarTrack.offsetWidth;
  calendarTrack.style.transition = 'transform 220ms ease-out';
  calendarTrack.style.transform = direction > 0 ? 'translateX(-50%)' : 'translateX(0)';

  let completed = false;
  const complete = () => {
    if (completed) return;
    completed = true;
    calendarTrack.style.transition = '';
    displayedMonth = nextMonth;
    calendar.replaceWith(adjacent);
    adjacent.id = 'calendar';
    adjacent.classList.remove('calendar-adjacent');
    calendarTrack.replaceChildren(adjacent);
    calendar = adjacent;
    adjacentCalendar = null;
    dragDirection = 0;
    calendarTrack.style.width = '';
    calendarTrack.classList.remove('calendar-track-active');
    calendarTrack.style.transform = '';
    swipeAnimating = false;
    loadMonth();
  };
  calendarTrack.addEventListener('transitionend', complete, { once: true });
  setTimeout(complete, 260);
}

previousButton.addEventListener('click', () => navigateMonth(-1));
nextButton.addEventListener('click', () => navigateMonth(1));

function prepareAdjacent(direction) {
  if (dragDirection === direction) return;
  dragDirection = direction;
  adjacentCalendar?.remove();
  adjacentCalendar = document.createElement('div');
  adjacentCalendar.className = 'calendar calendar-adjacent';
  adjacentReady = false;
  const date = new Date(Date.UTC(displayedMonth.getUTCFullYear(), displayedMonth.getUTCMonth() + direction, 1));
  (async () => {
    const data = await getMonthParties(date);
    if (!swipeStart || dragDirection !== direction) return;
    renderCalendar(adjacentCalendar, date, data, 1, false);
    if (direction > 0) calendarTrack.append(adjacentCalendar);
    else calendarTrack.prepend(adjacentCalendar);
    calendarTrack.classList.add('calendar-track-active');
    calendarTrack.style.width = '200%';
    if (direction < 0) calendarTrack.style.transform = 'translateX(-50%)';
    adjacentReady = true;
  })();
}
function finishCalendarSwipe(event, cancelled = false) {
  if (!swipeStart || event.pointerId !== swipeStart.pointerId) return;
  const { x, y } = swipeStart;
  swipeStart = null;
  const deltaX = event.clientX - x;
  const deltaY = event.clientY - y;
  const swipeable = !cancelled && Math.abs(deltaX) >= Math.min(90, calendarColumn.clientWidth * 0.22)
    && Math.abs(deltaX) > Math.abs(deltaY) * 1.25;
  const direction = deltaX < 0 ? 1 : -1;
  const canCommit = swipeable && adjacentReady && dragDirection === direction;
  calendarTrack.style.transition = 'transform 220ms ease-out';
  calendarTrack.style.transform = canCommit
    ? (direction > 0 ? 'translateX(-50%)' : 'translateX(0)')
    : 'translateX(0)';
  swipeAnimating = true;
  let completed = false;
  const complete = () => {
    if (completed) return;
    completed = true;
    calendarTrack.style.transition = '';
    swipeAnimating = false;
    if (canCommit) {
      displayedMonth = new Date(Date.UTC(displayedMonth.getUTCFullYear(), displayedMonth.getUTCMonth() + direction, 1));
      calendar.replaceWith(adjacentCalendar);
      adjacentCalendar.id = 'calendar';
      adjacentCalendar.classList.remove('calendar-adjacent');
      calendarTrack.replaceChildren(adjacentCalendar);
      calendar = adjacentCalendar;
      calendarTrack.style.width = '';
      calendarTrack.classList.remove('calendar-track-active');
      calendarTrack.style.transform = '';
      // Keep the reference used by rendering and all subsequent gestures.
      adjacentCalendar = null;
      dragDirection = 0;
      loadMonth();
    } else {
      adjacentCalendar?.remove();
      adjacentCalendar = null;
      dragDirection = 0;
      calendarTrack.style.transform = '';
      calendarTrack.style.width = '';
      calendarTrack.classList.remove('calendar-track-active');
    }
  };
  calendarTrack.addEventListener('transitionend', complete, { once: true });
  setTimeout(complete, 260);
  if (calendarColumn.hasPointerCapture(event.pointerId)) calendarColumn.releasePointerCapture(event.pointerId);
}

calendarColumn.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0 || swipeAnimating) return;
  swipeStart = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
});
calendarColumn.addEventListener('pointermove', event => {
  if (!swipeStart || event.pointerId !== swipeStart.pointerId) return;
  const deltaX = event.clientX - swipeStart.x;
  const deltaY = event.clientY - swipeStart.y;
  if (Math.abs(deltaY) > Math.abs(deltaX) * 1.25 && Math.abs(deltaY) > 8) {
    swipeStart = null;
    if (calendarColumn.hasPointerCapture(event.pointerId)) calendarColumn.releasePointerCapture(event.pointerId);
    return;
  }
  if (Math.abs(deltaX) > 4) {
    // Preserve the native click target for taps. Capture only after the
    // pointer has moved far enough to be treated as a swipe.
    if (!calendarColumn.hasPointerCapture(event.pointerId)) {
      calendarColumn.setPointerCapture(event.pointerId);
    }
    event.preventDefault();
    const direction = deltaX < 0 ? 1 : -1;
    prepareAdjacent(direction);
    calendarTrack.style.transform = direction > 0
      ? `translateX(${deltaX}px)`
      : `translateX(calc(-50% + ${deltaX}px))`;
  }
});
calendarColumn.addEventListener('pointerup', event => finishCalendarSwipe(event));
calendarColumn.addEventListener('pointercancel', event => finishCalendarSwipe(event, true));
calendarColumn.addEventListener('lostpointercapture', event => finishCalendarSwipe(event, true));

document.querySelectorAll('.language-option').forEach(option => option.addEventListener('click', async () => {
  languagePicker.open = false;
  const selectedDate = selectedDay;
  localStorage.setItem('budapest-wcs-language', option.dataset.language);
  await setLanguage(option.dataset.language);
  selectedDay = selectedDate;
  status.textContent = currentMonthMissing
    ? t('monthMissing')
    : parties.length ? '' : t('monthEmpty');
  renderCalendar();
  renderAgenda();
}));

setLanguage(language).then(() => {
  loadMonth();
  cleanOldMonths();
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('service-worker.js').catch(error => console.error('Offline support could not start:', error)));
}

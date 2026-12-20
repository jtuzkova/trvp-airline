import { departureInputValue, errorText, formatDeparture, message, request } from './common.js';

const form = document.querySelector('#form');
const submit = form.querySelector('button');
const aircraftSelect = form.elements.aircraftId;
const flightsBody = document.querySelector('#flights');
const listStatus = document.querySelector('#list-status');
const formStatus = document.querySelector('#form-status');

const cancelEdit = document.querySelector('#cancel-edit');
const formTitle = document.querySelector('#new-flight');
let editingId = null;
let busy = true;
let aircraftReady = false;

function setBusy(value) {
  busy = value;
  for (const control of form.elements) control.disabled = busy || !aircraftReady;
  for (const button of flightsBody.querySelectorAll('button')) {
    button.disabled = busy || (button.dataset.action === 'edit' && !aircraftReady);
  }
}

function finishEdit() {
  editingId = null;
  form.reset();
  formTitle.textContent = 'Новый рейс';
  submit.textContent = 'Добавить рейс';
  cancelEdit.hidden = true;
}

function editFlight(flight) {
  editingId = flight.id;
  form.elements.destination.value = flight.destination;
  form.elements.departureAt.value = departureInputValue(flight.departureAt);
  aircraftSelect.value = flight.aircraftId;
  formTitle.textContent = 'Редактирование рейса';
  submit.textContent = 'Сохранить изменения';
  cancelEdit.hidden = false;
  message(formStatus, '');
  form.elements.destination.focus();
}

cancelEdit.addEventListener('click', () => {
  finishEdit();
  message(formStatus, '');
  form.elements.destination.focus();
});

function actionButton(cell, title, action, callback) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = title;
  button.dataset.action = action;
  button.disabled = busy || (action === 'edit' && !aircraftReady);
  button.addEventListener('click', callback);
  cell.append(button);
}

async function deleteFlight(flight) {
  if (busy) return;
  const question = 'Удалить рейс в ' + flight.destination + ' с вылетом ' + formatDeparture(flight.departureAt) + '?';
  if (!window.confirm(question)) return;

  setBusy(true);
  try {
    await request('/api/flights/' + encodeURIComponent(flight.id), { method: 'DELETE' });
    if (editingId === flight.id) {
      finishEdit();
      message(formStatus, '');
    }
    await loadFlights();
  } catch (error) {
    message(listStatus, errorText(error), true);
  } finally {
    setBusy(false);
  }
}

function renderFlightRow(flight) {
  const row = flightsBody.insertRow();
  const values = [
    formatDeparture(flight.departureAt),
    flight.destination,
    flight.aircraftName,
    flight.id,
  ];
  for (const value of values) row.insertCell().textContent = value;

  const actions = row.insertCell();
  actions.className = 'flight-actions';
  const bookings = document.createElement('a');
  bookings.href = '/bookings.html?flight=' + encodeURIComponent(flight.id);
  bookings.textContent = 'Брони';
  bookings.className = 'bookings-link';
  actions.append(bookings);
  actionButton(actions, 'Изменить', 'edit', () => editFlight(flight));
  actionButton(actions, 'Удалить', 'delete', () => deleteFlight(flight));
}

async function loadFlights() {
  try {
    const flights = await request('/api/flights');
    flightsBody.replaceChildren();
    flights.forEach(renderFlightRow);
    message(listStatus, flights.length ? '' : 'Рейсов пока нет. Добавьте первый рейс.');
  } catch {
    message(listStatus, 'Не удалось обновить расписание. Обновите страницу.', true);
  }
}

async function loadAircraft() {
  try {
    const aircraft = await request('/api/aircraft');
    aircraftSelect.replaceChildren(new Option('Выберите самолёт', ''));
    for (const item of aircraft) {
      aircraftSelect.add(new Option(`${item.name} · ${item.id}`, item.id));
    }
    aircraftReady = aircraft.length > 0;
    if (!aircraft.length) message(formStatus, 'Справочник самолётов пуст.', true);
  } catch {
    aircraftSelect.replaceChildren(new Option('Список недоступен', ''));
    message(formStatus, 'Не удалось загрузить самолёты. Обновите страницу.', true);
  }
}

// Одна форма обслуживает создание рейса и правку по его ID.
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy || !aircraftReady) return;
  const flight = Object.fromEntries(new FormData(form));
  const id = editingId;
  setBusy(true);
  message(formStatus, 'Сохраняем рейс…');
  try {
    await request(id ? '/api/flights/' + encodeURIComponent(id) : '/api/flights', {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(flight),
    });
    finishEdit();
    message(formStatus, id ? 'Изменения сохранены.' : 'Рейс добавлен.');
    await loadFlights();
  } catch (error) {
    message(formStatus, errorText(error), true);
  } finally {
    setBusy(false);
  }
});

setBusy(true);
await Promise.all([loadFlights(), loadAircraft()]);
setBusy(false);

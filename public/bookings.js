import { request, formatDeparture, message, errorText } from './common.js';

const flightId = new URLSearchParams(location.search).get('flight');
const path = `/api/flights/${encodeURIComponent(flightId || '')}/bookings`;
const form = document.querySelector('#form');
const nameInput = form.elements.passengerName;
const submit = form.querySelector('button[type="submit"]');
const list = document.querySelector('#bookings');
const listStatus = document.querySelector('#list-status');
const formStatus = document.querySelector('#form-status');
const seats = document.querySelector('#seats');
const targetLabel = document.querySelector('#target-label');
const target = form.elements.targetFlightId;
const cancel = document.querySelector('#cancel-booking');
const heading = document.querySelector('#new-booking');
const availability = document.querySelector('#availability');

let flight = null;
let editing = null;
let busy = true;

function updateControls() {
  const full = flight && flight.freeSeats <= 0;
  const unavailable = editing && target.selectedOptions[0]?.disabled;
  const blocked = busy || !flight || (!editing && full);

  nameInput.disabled = blocked;
  submit.disabled = blocked || Boolean(unavailable);
  target.disabled = busy || !editing || !flight;
  cancel.disabled = busy;
  for (const button of list.querySelectorAll('button')) button.disabled = busy;

  let warning = '';
  if (full && !editing) {
    warning = 'На рейсе нет свободных мест. Добавить бронь нельзя.';
  } else if (unavailable) {
    warning = 'Выбранный рейс недоступен. Выберите другой рейс.';
  } else if (editing && [...target.options].some(option => option.disabled)) {
    warning = 'Рейсы без свободных мест недоступны для переноса.';
  }
  message(availability, warning, Boolean(warning));
}

function setBusy(value) {
  busy = value;
  updateControls();
}

function finishEditing() {
  editing = null;
  form.reset();
  target.replaceChildren();
  targetLabel.hidden = true;
  cancel.hidden = true;
  heading.textContent = 'Новая бронь';
  submit.textContent = 'Добавить бронь';
}

cancel.addEventListener('click', () => {
  finishEditing();
  message(formStatus, '');
  updateControls();
});
target.addEventListener('change', updateControls);

function currentOption() {
  return new Option('Текущий рейс · ' + formatDeparture(flight.departureAt), flight.flightId);
}

// Сервер отдаёт только рейсы в тот же пункт назначения.
async function loadTargets(selectedId) {
  const options = await request(path + '/transfer-options');
  target.replaceChildren(currentOption());
  for (const item of options) {
    const places = item.freeSeats > 0 ? 'свободно ' + item.freeSeats : 'нет мест';
    const label = `${formatDeparture(item.departureAt)} · ${item.aircraftName} · ${places}`;
    const option = new Option(label, item.id);
    option.disabled = item.freeSeats <= 0;
    target.add(option);
  }
  if (![...target.options].some(option => option.value === selectedId)) {
    const missing = new Option('Выбранный рейс больше недоступен', selectedId);
    missing.disabled = true;
    target.add(missing);
  }
  target.value = selectedId;
  return options.length;
}

async function editBooking(booking) {
  if (busy || !flight) return;
  // Запоминаем ФИО при открытии формы для проверки изменений из другой вкладки.
  editing = { ...booking };
  nameInput.value = booking.passengerName;
  targetLabel.hidden = false;
  cancel.hidden = false;
  heading.textContent = 'Изменение брони';
  submit.textContent = 'Сохранить изменения';
  target.replaceChildren(currentOption());
  setBusy(true);
  message(formStatus, 'Загружаем рейсы…');
  try {
    const count = await loadTargets(flight.flightId);
    message(formStatus, count ? '' : 'Других рейсов в этот пункт назначения пока нет.');
  } catch (error) {
    message(formStatus, 'Не удалось загрузить рейсы для переноса. ' + errorText(error), true);
  } finally {
    setBusy(false);
    nameInput.focus();
  }
}

function passengerRow(booking) {
  const row = document.createElement('li');
  const person = document.createElement('div');
  person.textContent = booking.passengerName;
  const id = document.createElement('small');
  id.textContent = 'ID брони: ' + booking.id;
  person.append(id);
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = 'Снять бронь';
  remove.addEventListener('click', () => removeBooking(booking));
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.textContent = 'Изменить / перенести';
  edit.addEventListener('click', () => editBooking(booking));
  const actions = document.createElement('div');
  actions.className = 'booking-actions';
  actions.append(edit, remove);
  row.append(person, actions);
  return row;
}

async function refresh() {
  try {
    flight = await request(path);
    document.querySelector('#title').textContent = `Брони рейса в ${flight.destination}`;
    document.querySelector('#details').textContent =
      `${formatDeparture(flight.departureAt)} · ${flight.aircraftName}`;
    seats.textContent = `Свободных мест: ${flight.freeSeats} из ${flight.capacity}`;
    list.replaceChildren(...flight.bookings.map(passengerRow));
    message(listStatus, flight.bookings.length ? '' : 'На этот рейс пока нет броней.');
  } catch (error) {
    flight = null;
    list.replaceChildren();
    seats.textContent = '';
    message(listStatus, `${errorText(error)} Обновите страницу.`, true);
  }
}

async function handleConflict(error) {
  message(formStatus, errorText(error), true);
  if (error.status !== 409 && error.status !== 404) return;

  await refresh();
  if (!flight || !editing) return;
  const actual = flight.bookings.find(item => item.id === editing.id);
  if (!actual) {
    finishEditing();
    message(formStatus, 'Бронь снята или перенесена. Список обновлён.', true);
    return;
  }
  if (actual.passengerName !== editing.passengerName) {
    finishEditing();
    message(formStatus, 'ФИО уже изменено. Проверьте список и откройте редактирование заново.', true);
    return;
  }

  // Если место успели занять, сохраняем ввод и обновляем доступные рейсы.
  try {
    await loadTargets(target.value);
  } catch {
    message(formStatus, errorText(error) + ' Обновите страницу для выбора рейса.', true);
  }
}

function showTransferLink(id) {
  const link = document.createElement('a');
  link.href = '/bookings.html?flight=' + encodeURIComponent(id);
  link.textContent = 'Открыть новый рейс';
  formStatus.append(' ', link);
}

async function changeBooking(method, bookingId, payload, success) {
  const url = bookingId ? path + '/' + encodeURIComponent(bookingId) : path;
  const moved = method === 'PUT' && payload.targetFlightId !== flight.flightId;
  setBusy(true);
  try {
    await request(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (method !== 'DELETE' || editing?.id === bookingId) finishEditing();
    message(formStatus, moved ? 'Бронь перенесена.' : success);
    if (moved) showTransferLink(payload.targetFlightId);
    await refresh();
  } catch (error) {
    await handleConflict(error);
  } finally {
    setBusy(false);
  }
}

form.addEventListener('submit', event => {
  event.preventDefault();
  if (submit.disabled) return;
  const passengerName = nameInput.value;
  if (!editing) {
    return changeBooking('POST', null, { passengerName }, 'Бронь добавлена.');
  }
  return changeBooking('PUT', editing.id, {
    passengerName,
    originalPassengerName: editing.passengerName,
    targetFlightId: target.value,
  }, 'Изменения сохранены.');
});

function removeBooking(booking) {
  if (busy || !window.confirm(`Снять бронь пассажира «${booking.passengerName}»?`)) return;
  return changeBooking('DELETE', booking.id, {
    originalPassengerName: booking.passengerName,
  }, 'Бронь снята.');
}

if (flightId) {
  await refresh();
} else {
  message(listStatus, 'Выберите рейс в расписании.', true);
}
setBusy(false);

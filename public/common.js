export function message(element, text, error = false) {
  element.textContent = text;
  element.classList.toggle('error', error);
}

export function errorText(error) {
  return error instanceof TypeError ? 'Нет связи с сервером.' : error.message;
}

// Вылет задан местными часами без часового пояса. Читаем и выводим
// одни и те же компоненты через UTC, чтобы браузер не сдвигал время.
function parseDates(key, value) {
  if (key === 'departureAt' && typeof value === 'string') {
    return new Date(value + 'Z');
  }
  return value;
}

export async function request(path, options) {
  const response = await fetch(path, options);
  if (response.status === 204) return null;
  const data = JSON.parse(await response.text(), parseDates);
  if (!response.ok) {
    const error = new Error(data.error || 'Сервер отклонил запрос.');
    error.status = response.status;
    throw error;
  }
  return data;
}

export function departureInputValue(date) {
  return date.toISOString().slice(0, 19);
}

export function formatDeparture(value) {
  const [date, time] = departureInputValue(value).split('T');
  const clock = time.endsWith(':00') ? time.slice(0, 5) : time;
  return `${date.split('-').reverse().join('.')} · ${clock}`;
}

import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { pool, withTransaction } from '../db.js';
import { problem } from './problem.js';

const router = Router({ mergeParams: true });

router.get('/', async (request, response) => {
  const [rows] = await pool.execute(`
    SELECT f.id AS flightId, f.destination,
           DATE_FORMAT(f.departure_at, '%Y-%m-%dT%H:%i:%s') AS departureAt,
           a.name AS aircraftName, a.capacity, b.id, b.passenger_name AS passengerName
    FROM flights AS f
    JOIN aircraft AS a ON a.id = f.aircraft_id
    LEFT JOIN bookings AS b ON b.flight_id = f.id
    WHERE f.id = ?
    ORDER BY b.passenger_name, b.id
  `, [request.params.flightId]);
  if (!rows.length) throw problem(404, 'Рейс не найден.');
  const { flightId, destination, departureAt, aircraftName, capacity } = rows[0];
  const bookings = rows.filter(row => row.id !== null)
    .map(({ id, passengerName }) => ({ id, passengerName }));
  response.json({ flightId, destination, departureAt, aircraftName, capacity,
    freeSeats: capacity - bookings.length, bookings });
});

// MySQL сравнивает города так же, как при проверке дублей рейсов.
router.get('/transfer-options', async (request, response) => {
  const [rows] = await pool.execute(`
    SELECT t.id, DATE_FORMAT(t.departure_at, '%Y-%m-%dT%H:%i:%s') AS departureAt,
           a.name AS aircraftName, CAST(a.capacity AS SIGNED) - (
             SELECT COUNT(*) FROM bookings b WHERE b.flight_id = t.id
           ) AS freeSeats
    FROM flights s
    LEFT JOIN flights t ON t.destination = s.destination AND t.id <> s.id
    LEFT JOIN aircraft a ON a.id = t.aircraft_id
    WHERE s.id = ?
    ORDER BY t.departure_at, t.id
  `, [request.params.flightId]);
  if (!rows.length) throw problem(404, 'Исходный рейс не найден.');
  response.json(rows.filter(row => row.id !== null));
});

function validatePassengerName(value) {
  const name = typeof value === 'string'
    ? value.normalize('NFC').trim().replace(/\s+/gu, ' ')
    : '';
  if (!name || [...name].length > 200) {
    throw problem(400, 'Укажите ФИО пассажира длиной до 200 символов.');
  }
  return name;
}

// При встречных переносах берём блокировки в одном порядке.
async function getFlightsForBooking(db, sourceId, targetId) {
  const [flights] = await db.execute(`
    SELECT id, aircraft_id, id = ? AS isSource, id = ? AS isTarget
    FROM flights FORCE INDEX (PRIMARY)
    WHERE id IN (?, ?) ORDER BY id FOR UPDATE
  `, [sourceId, targetId, sourceId, targetId]);

  const source = flights.find(flight => flight.isSource);
  const target = flights.find(flight => flight.isTarget);
  if (!source) throw problem(404, 'Исходный рейс не найден.');
  if (!target) throw problem(404, 'Выбранный рейс не найден.');
  return { source, target };
}

// Сравниваем ФИО с тем, которое сотрудник видел при открытии формы.
async function getCurrentBooking(db, flightId, bookingId, originalPassengerName) {
  const [rows] = await db.execute(`
    SELECT id, passenger_name AS passengerName
    FROM bookings WHERE id = ? AND flight_id = ? FOR UPDATE
  `, [bookingId, flightId]);

  const booking = rows[0];
  if (!booking) throw problem(404, 'Бронь на выбранном рейсе не найдена.');
  if (originalPassengerName !== undefined && originalPassengerName !== booking.passengerName) {
    throw problem(409, 'ФИО уже изменено в другой вкладке. Проверьте данные пассажира и повторите действие.');
  }
  return booking;
}

async function checkDestination(db, sourceId, targetId) {
  if (sourceId === targetId) return;

  const [[pair]] = await db.execute(`
    SELECT s.destination = t.destination AS sameDestination
    FROM flights s JOIN flights t ON t.id = ? WHERE s.id = ?
  `, [targetId, sourceId]);
  if (!pair.sameDestination) {
    throw problem(409, 'Перенос возможен только в тот же пункт назначения.');
  }
}

// Текущую бронь исключаем из проверки, чтобы можно было исправить ФИО.
async function checkPassengerConflict(db, flightId, passengerName, bookingId) {
  const [rows] = await db.execute(`
    SELECT b.flight_id
    FROM bookings b JOIN flights f ON f.id = b.flight_id
    JOIN flights t ON t.id = ? AND t.departure_at = f.departure_at
    WHERE b.passenger_name = ? AND b.id <> ?
    LIMIT 1
  `, [flightId, passengerName, bookingId]);

  if (!rows.length) return;
  if (rows[0].flight_id === flightId) {
    throw problem(409, 'У пассажира уже есть бронь на этот рейс.');
  }
  throw problem(409, 'У пассажира уже есть бронь на другой рейс с таким же временем вылета.');
}

async function checkAvailableSeats(db, flight, bookingId) {
  const [[{ capacity, occupied }]] = await db.execute(`
    SELECT a.capacity, (
      SELECT COUNT(*) FROM bookings WHERE flight_id = ? AND id <> ?
    ) AS occupied
    FROM aircraft a WHERE a.id = ?
  `, [flight.id, bookingId, flight.aircraft_id]);

  if (occupied >= capacity) throw problem(409, 'На выбранном рейсе нет свободных мест.');
}

async function saveBooking(request, response) {
  const { flightId, bookingId } = request.params;
  const passengerName = validatePassengerName(request.body?.passengerName);
  const targetId = bookingId ? request.body.targetFlightId : flightId;
  if (typeof targetId !== 'string' || !targetId.trim() || [...targetId].length > 36) {
    throw problem(400, 'Выберите рейс для брони.');
  }

  const result = await withTransaction(async db => {
    const { source, target } = await getFlightsForBooking(db, flightId, targetId);
    const current = bookingId
      ? await getCurrentBooking(db, source.id, bookingId, request.body.originalPassengerName)
      : null;
    const id = current?.id ?? randomUUID();

    await checkDestination(db, source.id, target.id);
    await checkPassengerConflict(db, target.id, passengerName, id);
    await checkAvailableSeats(db, target, id);

    if (current) {
      await db.execute(`
        UPDATE bookings SET flight_id = ?, passenger_name = ?
        WHERE id = ? AND flight_id = ?
      `, [target.id, passengerName, id, source.id]);
      return { id, flightId: target.id, passengerName };
    }

    await db.execute(
      'INSERT INTO bookings (id, flight_id, passenger_name) VALUES (?, ?, ?)',
      [id, target.id, passengerName]
    );
    return { id, passengerName };
  });

  response.status(bookingId ? 200 : 201).json(result);
}

router.post('/', saveBooking);
router.put('/:bookingId', saveBooking);

router.delete('/:bookingId', async (request, response) => {
  const { flightId, bookingId } = request.params;
  await withTransaction(async db => {
    const booking = await getCurrentBooking(db, flightId, bookingId, request.body?.originalPassengerName);
    await db.execute('DELETE FROM bookings WHERE id = ? AND flight_id = ?', [booking.id, flightId]);
  });
  response.status(204).end();
});

export default router;

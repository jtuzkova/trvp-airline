import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { pool, withTransaction } from '../db.js';
import bookingsRouter from './bookings.js';
import { problem } from './problem.js';

const router = Router();
router.use('/:flightId/bookings', bookingsRouter);

function parseDeparture(value) {
  if (
    typeof value !== 'string' ||
    !/^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)
  ) {
    return null;
  }

  const timestamp = value.length === 16 ? `${value}:00` : value;
  const date = new Date(`${timestamp}Z`);
  if (!Number.isFinite(date.getTime())) return null;
  // UTC используется только для проверки календаря. В MySQL сохраняем местное время.
  return date.toISOString().slice(0, 19) === timestamp ? timestamp : null;
}

router.get('/', async (_request, response) => {
  const [flights] = await pool.query(`
    SELECT f.id, f.destination,
           DATE_FORMAT(f.departure_at, '%Y-%m-%dT%H:%i:%s') AS departureAt,
           a.id AS aircraftId, a.name AS aircraftName, a.capacity
    FROM flights AS f
    JOIN aircraft AS a ON a.id = f.aircraft_id
    ORDER BY f.departure_at, f.destination, f.id
  `);
  response.json(flights);
});

function prepareFlight(request, response, next) {
  const { destination, departureAt, aircraftId } = request.body ?? {};
  const city = typeof destination === 'string' ? destination.trim().replace(/\s+/gu, ' ') : '';
  const timestamp = parseDeparture(departureAt);

  if (!city || [...city].length > 120) {
    return response.status(400).json({ error: 'Укажите пункт назначения длиной до 120 символов.' });
  }
  if (!timestamp) {
    return response.status(400).json({ error: 'Укажите корректные дату и время вылета.' });
  }
  if (typeof aircraftId !== 'string' || !aircraftId.trim() || [...aircraftId].length > 36) {
    return response.status(400).json({ error: 'Выберите самолёт из справочника.' });
  }

  response.locals.flight = { destination: city, departureAt: timestamp, aircraftId: aircraftId.trim() };
  next();
}

async function findPlane(db, id) {
  const [rows] = await db.execute('SELECT id, name, capacity FROM aircraft WHERE id = ?', [id]);
  if (!rows.length) throw problem(400, 'Выбранный самолёт отсутствует в справочнике.');
  return rows[0];
}

function flightResult(id, flight, plane) {
  return { ...flight, id, aircraftId: plane.id, aircraftName: plane.name, capacity: plane.capacity };
}

router.post('/', prepareFlight, async (_request, response) => {
  const flight = response.locals.flight;
  const plane = await findPlane(pool, flight.aircraftId);
  const id = randomUUID();
  await pool.execute(
    'INSERT INTO flights (id, destination, departure_at, aircraft_id) VALUES (?, ?, ?, ?)',
    [id, flight.destination, flight.departureAt.replace('T', ' '), plane.id]
  );
  response.status(201).json(flightResult(id, flight, plane));
});

async function getFlightForUpdate(db, id) {
  const [rows] = await db.execute(`
    SELECT id, DATE_FORMAT(departure_at, '%Y-%m-%dT%H:%i:%s') AS departureAt
    FROM flights WHERE id = ? FOR UPDATE
  `, [id]);
  if (!rows.length) throw problem(404, 'Рейс не найден.');
  return rows[0];
}

// Самолёт должен вмещать всех пассажиров с действующими бронями.
async function checkAircraftCapacity(db, flightId, capacity) {
  const [[{ occupied }]] = await db.execute(
    'SELECT COUNT(*) AS occupied FROM bookings WHERE flight_id = ?', [flightId]
  );
  if (occupied > capacity) {
    throw problem(409, 'В выбранном самолёте меньше мест, чем уже забронировано.');
  }
}

// При смене времени проверяем другие рейсы каждого пассажира.
async function checkDepartureConflicts(db, flightId, departureAt) {
  const [conflicts] = await db.execute(`
    SELECT 1
    FROM bookings AS own
    JOIN bookings AS other ON other.passenger_name = own.passenger_name
    JOIN flights AS f ON f.id = other.flight_id
    WHERE own.flight_id = ? AND f.id <> ? AND f.departure_at = ?
    LIMIT 1
  `, [flightId, flightId, departureAt]);
  if (conflicts.length) {
    throw problem(409, 'У пассажира этого рейса уже есть бронь на другой рейс с таким же временем вылета.');
  }
}

router.put('/:id', prepareFlight, async (request, response) => {
  const flight = response.locals.flight;
  const departureAt = flight.departureAt.replace('T', ' ');

  const result = await withTransaction(async db => {
    const current = await getFlightForUpdate(db, request.params.id);
    const plane = await findPlane(db, flight.aircraftId);

    await checkAircraftCapacity(db, current.id, plane.capacity);
    if (current.departureAt !== flight.departureAt) {
      await checkDepartureConflicts(db, current.id, departureAt);
    }

    await db.execute(
      'UPDATE flights SET destination = ?, departure_at = ?, aircraft_id = ? WHERE id = ?',
      [flight.destination, departureAt, plane.id, current.id]
    );
    return flightResult(current.id, flight, plane);
  });

  response.json(result);
});

router.delete('/:id', async (request, response) => {
  const [result] = await pool.execute('DELETE FROM flights WHERE id = ?', [request.params.id]);
  if (!result.affectedRows) throw problem(404, 'Рейс не найден.');
  response.status(204).end();
});

router.use((error, _request, response, next) => {
  if (error.flightStatus) return response.status(error.flightStatus).json({ error: error.message });
  if (error.code === 'ER_DUP_ENTRY' && error.sqlMessage?.includes('uq_flights_destination_departure')) {
    return response.status(409).json({ error: 'Рейс в этот пункт назначения на выбранные дату и время уже есть.' });
  }
  if (error.code === 'ER_DUP_ENTRY' && error.sqlMessage?.includes('uq_bookings_flight_passenger')) {
    return response.status(409).json({ error: 'У пассажира уже есть бронь на этот рейс.' });
  }
  if (error.code === 'ER_NO_REFERENCED_ROW_2') {
    return response.status(400).json({ error: 'Выбранный самолёт отсутствует в справочнике.' });
  }
  if (error.code === 'ER_ROW_IS_REFERENCED_2') {
    return response.status(409).json({ error: 'У рейса есть брони. Перенесите или снимите их перед удалением.' });
  }
  if (['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(error.code)) {
    return response.status(409).json({ error: 'Данные меняются в другом запросе. Повторите операцию.' });
  }
  next(error);
});

export default router;

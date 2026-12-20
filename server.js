import express from 'express';
import { pool } from './db.js';

import { fileURLToPath } from 'node:url';
import flightsRouter from './routes/flights.js';

const app = express();
const port = Number(process.env.PORT || 3000);

app.use(express.json({ limit: '16kb' }));
app.use('/api/flights', flightsRouter);
app.use(express.static(fileURLToPath(new URL('./public/', import.meta.url))));

app.get('/api/aircraft', async (_request, response) => {
  try {
    const [aircraft] = await pool.query(
      'SELECT id, name, capacity FROM aircraft ORDER BY id'
    );
    response.json(aircraft);
  } catch (error) {
    console.error('Ошибка чтения справочника самолётов:', error.code);
    response.status(500).json({ error: 'Не удалось получить список самолётов.' });
  }
});

app.use((error, _request, response, next) => {
  if (response.headersSent) return next(error);
  if (error.type === 'entity.parse.failed') {
    return response.status(400).json({ error: 'Некорректный формат JSON.' });
  }
  if (error.type === 'entity.too.large') {
    return response.status(413).json({ error: 'Слишком большой объём данных.' });
  }
  console.error('Ошибка запроса:', error.code || error.name);
  response.status(500).json({ error: 'Не удалось обработать запрос.' });
});

app.listen(port, '127.0.0.1', (error) => {
  if (error) {
    console.error('Ошибка запуска сервера:', error.code);
    process.exitCode = 1;
    return;
  }
  console.log(`Кабинет сотрудника: http://127.0.0.1:${port}/`);
});

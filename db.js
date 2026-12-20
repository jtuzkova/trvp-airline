import mysql from 'mysql2/promise';

export const pool = mysql.createPool({
  socketPath: process.env.DB_SOCKET,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  connectionLimit: 5,
  charset: 'utf8mb4',
});

// Проверки и запись проходят на одном соединении. При ошибке отменяем всю операцию.
export async function withTransaction(callback) {
  const db = await pool.getConnection();
  try {
    await db.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
    await db.beginTransaction();
    const result = await callback(db);
    await db.commit();
    return result;
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    db.release();
  }
}

# Система бронирования авиабилетов

Домашнее задание по курсу «Технологии разработки веб-приложений», вариант 016.

В личном кабинете сотрудник авиакомпании может создавать, редактировать и удалять рейсы, просматривать список пассажиров, добавлять и снимать брони, исправлять ФИО и переносить бронь на другой рейс в тот же город.

Приложение проверяет наличие свободных мест и предупреждает о дубликатах рейсов и броней. Пассажиры определяются по ФИО. Одновременными считаются рейсы с одинаковой датой и временем вылета.

## Технологии

- Клиент — HTML, CSS, JavaScript.
- Сервер — Node.js, Express, REST-like API.
- База данных — MySQL, подключение через `mysql2`.

## Запуск приложения

Для Windows, macOS и Linux понадобятся Node.js 22 или новее с npm, MySQL Server 8.0.18 или новее и консольный клиент `mysql`. Запустите MySQL на локальном порту `3306`.

### 1. Установите зависимости

```bash
git clone https://github.com/jtuzkova/trvp-airline.git
cd trvp-airline
npm ci
```

Если вы скачали ZIP-архив, распакуйте его и выполните `npm ci` в папке с `package.json`.

### 2. Создайте базу данных

Из корневой папки проекта откройте консоль MySQL под учётной записью администратора.

```bash
mysql -u root -p
```

Введите пароль администратора. В консоли MySQL выполните команды для создания таблиц и загрузки справочника самолётов.

```sql
SOURCE sql/schema.sql
SOURCE sql/seed.sql
```

При первой настройке создайте пользователя приложения. Сохраните пароль, который MySQL покажет после команды `CREATE USER`.

```sql
CREATE USER 'trvp016_app'@'localhost' IDENTIFIED BY RANDOM PASSWORD;

GRANT SELECT ON trvp016_airline.aircraft
  TO 'trvp016_app'@'localhost';

GRANT SELECT, INSERT, UPDATE (destination, departure_at, aircraft_id), DELETE
  ON trvp016_airline.flights TO 'trvp016_app'@'localhost';

GRANT SELECT, INSERT, UPDATE (flight_id, passenger_name), DELETE
  ON trvp016_airline.bookings TO 'trvp016_app'@'localhost';
```

Выйдите из консоли MySQL командой `exit`.

### 3. Настройте подключение

Создайте файл `.env` рядом с `package.json` и подставьте пароль пользователя приложения.

```dotenv
DB_NAME=trvp016_airline
DB_USER=trvp016_app
DB_PASSWORD="пароль_из_MySQL"
PORT=3000
```

### 4. Запустите сервер

```bash
npm start
```

Откройте [расписание рейсов](http://127.0.0.1:3000/) в браузере. При первом запуске расписание пустое. Добавьте рейс через форму «Новый рейс», затем нажмите «Брони» в его строке.

Для остановки сервера нажмите `Ctrl+C` в терминале.

CREATE DATABASE IF NOT EXISTS trvp016_airline
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_0900_as_ci;

USE trvp016_airline;

CREATE TABLE IF NOT EXISTS aircraft (
    id VARCHAR(36) NOT NULL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    capacity SMALLINT UNSIGNED NOT NULL,
    CONSTRAINT chk_aircraft_name CHECK (CHAR_LENGTH(TRIM(name)) > 0),
    CONSTRAINT chk_aircraft_capacity CHECK (capacity > 0)
) ENGINE = InnoDB;

CREATE TABLE IF NOT EXISTS flights (
    id VARCHAR(36) NOT NULL PRIMARY KEY,
    departure_at DATETIME NOT NULL,
    destination VARCHAR(120) NOT NULL,
    aircraft_id VARCHAR(36) NOT NULL,
    CONSTRAINT chk_flights_destination CHECK (CHAR_LENGTH(TRIM(destination)) > 0),
    CONSTRAINT uq_flights_destination_departure UNIQUE (destination, departure_at),
    CONSTRAINT fk_flights_aircraft FOREIGN KEY (aircraft_id)
        REFERENCES aircraft (id) ON DELETE RESTRICT
) ENGINE = InnoDB;

CREATE TABLE IF NOT EXISTS bookings (
    id VARCHAR(36) NOT NULL PRIMARY KEY,
    flight_id VARCHAR(36) NOT NULL,
    passenger_name VARCHAR(200) NOT NULL,
    CONSTRAINT chk_bookings_passenger_name CHECK (CHAR_LENGTH(TRIM(passenger_name)) > 0),
    CONSTRAINT uq_bookings_flight_passenger UNIQUE (flight_id, passenger_name),
    CONSTRAINT fk_bookings_flight_restrict FOREIGN KEY (flight_id)
        REFERENCES flights (id) ON DELETE RESTRICT
) ENGINE = InnoDB;

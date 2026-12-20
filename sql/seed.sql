USE trvp016_airline;
SET NAMES utf8mb4;

INSERT INTO aircraft (id, name, capacity)
VALUES
    ('AC-001', 'Airbus A320', 180),
    ('AC-002', 'Boeing 737-800', 189),
    ('AC-003', 'Sukhoi Superjet 100', 98),
    ('TEST-1', 'Учебный самолёт', 1)
ON DUPLICATE KEY UPDATE id = aircraft.id;

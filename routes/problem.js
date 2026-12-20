export function problem(status, message) {
  return Object.assign(new Error(message), { flightStatus: status });
}

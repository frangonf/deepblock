export function formatLocalDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function todayString() {
  return formatLocalDate(new Date());
}

export function shiftDate(date: string, deltaDays: number) {
  const next = new Date(`${date}T00:00:00`);
  next.setDate(next.getDate() + deltaDays);
  return formatLocalDate(next);
}

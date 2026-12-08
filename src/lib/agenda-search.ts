export interface SearchableAppointment {
  id: number;
  date: string;
  time: string;
  clientName: string;
  status: string;
}

export function normalizeSearchText(value: string): string {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function filterAppointmentsByClientName<T extends SearchableAppointment>(
  appointments: T[],
  query: string,
  todayStr = ""
): T[] {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return [];

  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];

  const matched = appointments.filter((appt) => {
    const normalizedName = normalizeSearchText(appt.clientName);
    return tokens.every((token) => normalizedName.includes(token));
  });

  return matched.sort((a, b) => {
    const aUpcoming =
      Boolean(todayStr) && a.status !== "cancelado" && a.date >= todayStr;
    const bUpcoming =
      Boolean(todayStr) && b.status !== "cancelado" && b.date >= todayStr;

    if (aUpcoming !== bUpcoming) {
      return aUpcoming ? -1 : 1;
    }

    if (aUpcoming && bUpcoming) {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.time.localeCompare(b.time);
    }

    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return b.time.localeCompare(a.time);
  });
}

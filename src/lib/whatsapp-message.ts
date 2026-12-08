export function getFirstName(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) return "";
  return trimmed.split(/\s+/)[0] ?? "";
}

export function buildAppointmentReminderMessage(params: {
  clientName: string;
  serviceName: string;
  date: string;
  time: string;
}): string {
  const firstName = getFirstName(params.clientName);
  const greeting = firstName ? `Eii, ${firstName}!` : "Eii!";
  const trimmedDate = params.date.trim();
  const formattedDate = /^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)
    ? trimmedDate.split("-").reverse().join("/")
    : trimmedDate;

  return `${greeting} ✨ Passando para te lembrar do seu horário de *${params.serviceName}* no dia *${formattedDate}* às *${params.time}*.`;
}

import { prisma } from "@/lib/prisma";
import { syncClientsFromAppointments } from "@/lib/loyalty-server";

async function main() {
  const report = await syncClientsFromAppointments();
  const totalClients = await prisma.client.count();
  const stillUnlinked = await prisma.appointment.count({
    where: { clientId: null },
  });

  console.log("Sincronização de clientes concluída:");
  console.log(`- Novas clientes criadas: ${report.createdClients}`);
  console.log(`- Atendimentos vinculados: ${report.linkedAppointments}`);
  console.log(
    `- Atendimentos ignorados (sem WhatsApp válido): ${report.skippedInvalidPhoneAppointments}`
  );
  console.log(`- Total de clientes na tabela Client: ${totalClients}`);
  console.log(`- Atendimentos ainda sem clientId: ${stillUnlinked}`);
}

main()
  .catch((err) => {
    console.error("Erro ao sincronizar clientes:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildAppointmentReminderMessage,
  getFirstName,
} from "@/lib/whatsapp-message";

describe("whatsapp-message", () => {
  it("extrai apenas o primeiro nome ignorando espaços extras", () => {
    assert.equal(getFirstName("Maria Silva Souza"), "Maria");
    assert.equal(getFirstName("  Ana   Paula  "), "Ana");
    assert.equal(getFirstName("Beatriz"), "Beatriz");
    assert.equal(getFirstName("   "), "");
  });

  it("monta a mensagem de lembrete usando apenas o primeiro nome do contato", () => {
    const message = buildAppointmentReminderMessage({
      clientName: "Maria Silva Souza",
      serviceName: "Tufinho",
      date: "2026-12-08",
      time: "14:00",
    });

    assert.equal(
      message,
      "Eii, Maria! ✨ Passando para te lembrar do seu horário de *Tufinho* no dia *08/12/2026* às *14:00*."
    );
  });

  it("omite o nome quando o contato está vazio", () => {
    const message = buildAppointmentReminderMessage({
      clientName: "   ",
      serviceName: "Tufinho",
      date: "2026-12-08",
      time: "14:00",
    });

    assert.equal(
      message,
      "Eii! ✨ Passando para te lembrar do seu horário de *Tufinho* no dia *08/12/2026* às *14:00*."
    );
  });
});

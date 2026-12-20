import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LOYALTY_STAMPS_PER_REWARD,
  LOYALTY_TOKEN_TTL_DAYS,
  applyFreeMaintenanceRedemption,
  applyStampDecrement,
  applyStampIncrement,
  buildLoyaltyQrWhatsappMessage,
  buildLoyaltyRedeemUrl,
  computeTokenExpiresAt,
  executeAdjustClientStamps,
  executeRedeemFreeMaintenance,
  executeRedeemLoyaltyToken,
  filterAndSortClients,
  formatClientPhoneBR,
  getCardVisualProgress,
  isValidBrazilianPhone,
  maskClientPhone,
  normalizeClientPhone,
  resolveEffectiveTokenStatus,
  type LoyaltyClientRecord,
  type LoyaltyCounters,
  type LoyaltyTokenRecord,
} from "@/lib/loyalty";

function makeCounters(partial: Partial<LoyaltyCounters> = {}): LoyaltyCounters {
  return {
    loyaltyStampsTotal: 0,
    loyaltyCurrentStamps: 0,
    freeMaintenancesAvailable: 0,
    freeMaintenancesRedeemed: 0,
    ...partial,
  };
}

describe("loyalty — regras do cartão fidelidade e clientes", () => {
  it("normaliza, valida, formata e mascara telefones brasileiros", () => {
    assert.equal(normalizeClientPhone("+55 (77) 98835-0460"), "77988350460");
    assert.equal(normalizeClientPhone("11988887777"), "11988887777");
    assert.equal(isValidBrazilianPhone("(77) 98835-0460"), true);
    assert.equal(isValidBrazilianPhone("1133445566"), true);
    assert.equal(isValidBrazilianPhone("12345"), false);
    assert.equal(formatClientPhoneBR("77988350460"), "(77) 98835-0460");
    assert.equal(maskClientPhone("77988350460"), "(77) *****-0460");
    assert.equal(maskClientPhone("1133445566"), "(11) ****-5566");
  });

  it("incrementa carimbos e libera 1 procedimento gratuito a cada 5 preenchimentos", () => {
    let state = makeCounters();

    for (let i = 1; i <= 4; i++) {
      const step = applyStampIncrement(state, 1);
      assert.equal(step.rewardsEarned, 0);
      assert.equal(step.next.loyaltyCurrentStamps, i);
      assert.equal(step.next.loyaltyStampsTotal, i);
      assert.equal(step.next.freeMaintenancesAvailable, 0);
      state = step.next;
    }

    // 5th stamp -> earns 1 free procedure and resets cycle to 0
    const fifth = applyStampIncrement(state, 1);
    assert.equal(fifth.rewardsEarned, 1);
    assert.equal(fifth.next.loyaltyStampsTotal, 5);
    assert.equal(fifth.next.loyaltyCurrentStamps, 0);
    assert.equal(fifth.next.freeMaintenancesAvailable, 1);

    // Visual progress highlights 5/5 full card while reward is available and next cycle hasn't started
    const fullVisual = getCardVisualProgress(fifth.next);
    assert.equal(fullVisual.filledSlots, LOYALTY_STAMPS_PER_REWARD);
    assert.equal(fullVisual.isCardFullHighlight, true);

    // 6th stamp starts next cycle without losing the earned reward
    const sixth = applyStampIncrement(fifth.next, 1);
    assert.equal(sixth.rewardsEarned, 0);
    assert.equal(sixth.next.loyaltyStampsTotal, 6);
    assert.equal(sixth.next.loyaltyCurrentStamps, 1);
    assert.equal(sixth.next.freeMaintenancesAvailable, 1);

    const nextCycleVisual = getCardVisualProgress(sixth.next);
    assert.equal(nextCycleVisual.filledSlots, 1);
    assert.equal(nextCycleVisual.remainingForNextReward, 4);
    assert.equal(nextCycleVisual.isCardFullHighlight, false);
  });

  it("permite decrementar selo manual inclusive desfazendo um 5º carimbo recém-completado", () => {
    const empty = applyStampDecrement(makeCounters());
    assert.equal(empty.ok, false);

    const from3 = applyStampDecrement(
      makeCounters({ loyaltyStampsTotal: 3, loyaltyCurrentStamps: 3 })
    );
    assert.equal(from3.ok, true);
    if (from3.ok) {
      assert.equal(from3.rewardRevoked, false);
      assert.equal(from3.next.loyaltyCurrentStamps, 2);
      assert.equal(from3.next.loyaltyStampsTotal, 2);
    }

    const fromFullReward = applyStampDecrement(
      makeCounters({
        loyaltyStampsTotal: 5,
        loyaltyCurrentStamps: 0,
        freeMaintenancesAvailable: 1,
      })
    );
    assert.equal(fromFullReward.ok, true);
    if (fromFullReward.ok) {
      assert.equal(fromFullReward.rewardRevoked, true);
      assert.equal(fromFullReward.next.loyaltyCurrentStamps, 4);
      assert.equal(fromFullReward.next.loyaltyStampsTotal, 4);
      assert.equal(fromFullReward.next.freeMaintenancesAvailable, 0);
    }
  });

  it("resgata procedimento gratuito descontando crédito e incrementando contador de resgates", () => {
    const denied = applyFreeMaintenanceRedemption(makeCounters());
    assert.equal(denied.ok, false);

    const redeemed = applyFreeMaintenanceRedemption(
      makeCounters({
        loyaltyStampsTotal: 7,
        loyaltyCurrentStamps: 1,
        freeMaintenancesAvailable: 1,
        freeMaintenancesRedeemed: 0,
      })
    );
    assert.equal(redeemed.ok, true);
    if (redeemed.ok) {
      assert.equal(redeemed.next.freeMaintenancesAvailable, 0);
      assert.equal(redeemed.next.freeMaintenancesRedeemed, 1);
      assert.equal(redeemed.next.loyaltyCurrentStamps, 1);
    }
  });

  it("calcula expiração de 7 dias e status efetivo do token", () => {
    const now = new Date("2026-12-20T12:00:00.000Z");
    const expiresAt = computeTokenExpiresAt(now);
    assert.equal(
      expiresAt.getTime() - now.getTime(),
      LOYALTY_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000
    );

    assert.equal(
      resolveEffectiveTokenStatus({ status: "pendente", expiresAt }, now),
      "pendente"
    );
    assert.equal(
      resolveEffectiveTokenStatus(
        { status: "pendente", expiresAt },
        new Date(expiresAt.getTime() + 1)
      ),
      "expirado"
    );
    assert.equal(
      resolveEffectiveTokenStatus(
        { status: "resgatado", expiresAt },
        new Date(expiresAt.getTime() + 10000)
      ),
      "resgatado"
    );
  });

  it("executa resgate atômico do QR Code (uso único, bloqueia duplicado, expirado e cancelado)", async () => {
    const now = new Date("2026-12-20T15:00:00.000Z");
    let client: LoyaltyClientRecord = {
      id: 10,
      phone: "77988350460",
      name: "Ana Clara",
      loyaltyStampsTotal: 4,
      loyaltyCurrentStamps: 4,
      freeMaintenancesAvailable: 0,
      freeMaintenancesRedeemed: 0,
    };

    const tokenRow: LoyaltyTokenRecord = {
      id: 99,
      token: "tok_unique_123",
      clientId: 10,
      clientPhone: "77988350460",
      appointmentId: 501,
      serviceName: "Volume Brasileiro",
      status: "pendente",
      expiresAt: computeTokenExpiresAt(now),
      redeemedAt: null,
    };

    const events: Array<{ type: string; deltaStamps: number; deltaRewards: number }> = [];

    const tx = {
      findTokenByString: async (t: string) =>
        t === tokenRow.token ? { ...tokenRow, client: { ...client } } : null,
      markTokenExpired: async () => {
        tokenRow.status = "expirado";
      },
      claimPendingToken: async (_id: number, redeemedAt: Date) => {
        if (tokenRow.status !== "pendente") return false;
        tokenRow.status = "resgatado";
        tokenRow.redeemedAt = redeemedAt;
        return true;
      },
      updateClientCounters: async (_clientId: number, counters: LoyaltyCounters) => {
        client = { ...client, ...counters };
        return { ...client };
      },
      createLoyaltyEvent: async (data: {
        type: string;
        deltaStamps: number;
        deltaRewards: number;
      }) => {
        events.push(data);
      },
    };

    // First redemption succeeds and triggers 5th stamp reward!
    const first = await executeRedeemLoyaltyToken(tx, {
      token: "tok_unique_123",
      now,
    });
    assert.equal(first.ok, true);
    if (first.ok) {
      assert.equal(first.rewardsEarned, 1);
      assert.equal(first.client.loyaltyStampsTotal, 5);
      assert.equal(first.client.loyaltyCurrentStamps, 0);
      assert.equal(first.client.freeMaintenancesAvailable, 1);
    }
    assert.equal(events.length, 1);
    assert.equal(events[0].type, "qr_stamp");
    assert.equal(events[0].deltaRewards, 1);

    // Second redemption attempt fails with 409 already_redeemed and never double stamps
    const second = await executeRedeemLoyaltyToken(tx, {
      token: "tok_unique_123",
      now,
    });
    assert.equal(second.ok, false);
    if (!second.ok) {
      assert.equal(second.status, 409);
      assert.equal(second.code, "already_redeemed");
      assert.equal(second.client?.loyaltyStampsTotal, 5);
    }
    assert.equal(events.length, 1);

    // Expired token fails with 410 and marks status expired
    tokenRow.status = "pendente";
    const expiredRes = await executeRedeemLoyaltyToken(tx, {
      token: "tok_unique_123",
      now: new Date(tokenRow.expiresAt.getTime() + 60_000),
    });
    assert.equal(expiredRes.ok, false);
    if (!expiredRes.ok) {
      assert.equal(expiredRes.status, 410);
      assert.equal(expiredRes.code, "expired");
    }
    assert.equal(tokenRow.status, "expirado");
  });

  it("executa ajuste manual de selos e resgate de procedimento gratuito em agendamento", async () => {
    let client: LoyaltyClientRecord = {
      id: 1,
      phone: "11988887777",
      name: "Beatriz Lima",
      loyaltyStampsTotal: 4,
      loyaltyCurrentStamps: 4,
      freeMaintenancesAvailable: 0,
      freeMaintenancesRedeemed: 0,
    };

    const events: string[] = [];
    let appointmentZeroed = false;
    let tokensCanceled = false;

    const addRes = await executeAdjustClientStamps(
      {
        findClientById: async () => ({ ...client }),
        updateClientCounters: async (_id, counters) => {
          client = { ...client, ...counters };
          return { ...client };
        },
        createLoyaltyEvent: async (e) => {
          events.push(e.type);
        },
      },
      { clientId: 1, delta: 1 }
    );

    assert.equal(addRes.ok, true);
    if (addRes.ok) {
      assert.equal(addRes.rewardsDelta, 1);
      assert.equal(addRes.client.freeMaintenancesAvailable, 1);
    }

    const redeemRes = await executeRedeemFreeMaintenance(
      {
        findClientById: async () => ({ ...client }),
        findAppointmentById: async () => ({
          id: 42,
          clientId: 1,
          clientPhone: "11988887777",
          serviceName: "Manutenção Volume Brasileiro",
          status: "agendado",
          loyaltyFreeMaintenanceUsed: false,
        }),
        markAppointmentFreeMaintenance: async () => {
          appointmentZeroed = true;
        },
        cancelPendingTokensForAppointment: async () => {
          tokensCanceled = true;
        },
        updateClientCounters: async (_id, counters) => {
          client = { ...client, ...counters };
          return { ...client };
        },
        createLoyaltyEvent: async (e) => {
          events.push(e.type);
        },
      },
      { clientId: 1, appointmentId: 42 }
    );

    assert.equal(redeemRes.ok, true);
    if (redeemRes.ok) {
      assert.equal(redeemRes.appointmentUpdated, true);
      assert.equal(redeemRes.client.freeMaintenancesAvailable, 0);
      assert.equal(redeemRes.client.freeMaintenancesRedeemed, 1);
    }
    assert.equal(appointmentZeroed, true);
    assert.equal(tokensCanceled, true);
    assert.deepEqual(events, ["manual_add", "reward_redeemed"]);
  });

  it("filtra e ordena clientes em ordem alfabética (ignorando acentos e caixa), telefone e filtro de prêmio", () => {
    const list = [
      {
        id: 1,
        name: "Juliana Rossi",
        phone: "11988882222",
        freeMaintenancesAvailable: 0,
        loyaltyCurrentStamps: 2,
        loyaltyStampsTotal: 2,
      },
      {
        id: 2,
        name: "Érica Souza",
        phone: "77991112233",
        freeMaintenancesAvailable: 1,
        loyaltyCurrentStamps: 0,
        loyaltyStampsTotal: 6,
      },
      {
        id: 3,
        name: "Beatriz Lima",
        phone: "11988881111",
        freeMaintenancesAvailable: 0,
        loyaltyCurrentStamps: 5,
        loyaltyStampsTotal: 5,
      },
      {
        id: 4,
        name: "diana Alves",
        phone: "11988883333",
        freeMaintenancesAvailable: 0,
        loyaltyCurrentStamps: 0,
        loyaltyStampsTotal: 0,
      },
    ];

    const sortedAll = filterAndSortClients(list);
    assert.deepEqual(
      sortedAll.map((c) => c.id),
      [3, 4, 2, 1]
    );

    const byName = filterAndSortClients(list, { query: "erica" });
    assert.deepEqual(
      byName.map((c) => c.id),
      [2]
    );

    const byPhone = filterAndSortClients(list, { query: "98888-1111" });
    assert.deepEqual(
      byPhone.map((c) => c.id),
      [3]
    );

    const onlyReward = filterAndSortClients(list, { onlyWithReward: true });
    assert.deepEqual(
      onlyReward.map((c) => c.id),
      [2]
    );
  });

  it("monta URL de resgate e mensagem de WhatsApp do QR Code", () => {
    const url = buildLoyaltyRedeemUrl("https://lashgenda.com/", "abc123");
    assert.equal(url, "https://lashgenda.com/fidelidade/resgatar/abc123");

    const msg = buildLoyaltyQrWhatsappMessage({
      clientName: "Mariana Sampaio",
      serviceName: "Volume Egípcio",
      redeemUrl: url,
    });
    assert.ok(msg.includes("Oi Mariana!"));
    assert.ok(msg.includes("Volume Egípcio"));
    assert.ok(msg.includes(url));
  });
});

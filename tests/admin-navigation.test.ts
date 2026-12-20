import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_ADMIN_NAV_STATE,
  buildAdminNavUrl,
  parseAdminNavFromSearch,
} from "@/lib/admin-navigation";

describe("admin-navigation — histórico de navegação no painel", () => {
  it("gera e restaura URLs para abas e sub-abas do painel da profissional", () => {
    const start = buildAdminNavUrl(DEFAULT_ADMIN_NAV_STATE, "admin");
    assert.equal(start, "/admin");

    const catalogUrl = buildAdminNavUrl(
      { ...DEFAULT_ADMIN_NAV_STATE, bottomTab: "catalogo" },
      "admin"
    );
    assert.equal(catalogUrl, "/admin?tab=catalogo");
    assert.equal(
      parseAdminNavFromSearch(catalogUrl.split("?")[1] || "").bottomTab,
      "catalogo"
    );

    const clientsUrl = buildAdminNavUrl(
      { ...DEFAULT_ADMIN_NAV_STATE, bottomTab: "clientes" },
      "admin"
    );
    assert.equal(clientsUrl, "/admin?tab=clientes");
    assert.equal(
      parseAdminNavFromSearch(clientsUrl.split("?")[1] || "").bottomTab,
      "clientes"
    );

    const agendaSettingsUrl = buildAdminNavUrl(
      {
        ...DEFAULT_ADMIN_NAV_STATE,
        bottomTab: "agenda",
        agendaSubTab: "configuracoes",
      },
      "admin"
    );
    assert.equal(agendaSettingsUrl, "/admin?tab=agenda&agendaSub=configuracoes");
    const parsedAgenda = parseAdminNavFromSearch(
      agendaSettingsUrl.split("?")[1] || ""
    );
    assert.equal(parsedAgenda.bottomTab, "agenda");
    assert.equal(parsedAgenda.agendaSubTab, "configuracoes");

    const financeUrl = buildAdminNavUrl(
      {
        ...DEFAULT_ADMIN_NAV_STATE,
        bottomTab: "configuracoes",
        configSubTab: "financeiro",
      },
      "admin"
    );
    assert.equal(
      financeUrl,
      "/admin?tab=configuracoes&configSub=financeiro"
    );
    const parsedFinance = parseAdminNavFromSearch(
      financeUrl.split("?")[1] || ""
    );
    assert.equal(parsedFinance.bottomTab, "configuracoes");
    assert.equal(parsedFinance.configSubTab, "financeiro");
  });

  it("preserva data selecionada na aba Início ao navegar a partir da Agenda", () => {
    const url = buildAdminNavUrl(
      {
        ...DEFAULT_ADMIN_NAV_STATE,
        bottomTab: "inicio",
        agendaDate: "2026-12-20",
      },
      "admin"
    );
    assert.equal(url, "/admin?date=2026-12-20");

    const parsed = parseAdminNavFromSearch(url.split("?")[1] || "");
    assert.equal(parsed.bottomTab, "inicio");
    assert.equal(parsed.agendaDate, "2026-12-20");
  });

  it("gera e restaura abas de SuperAdmin e alternância para o painel do estúdio", () => {
    const contasUrl = buildAdminNavUrl(
      {
        ...DEFAULT_ADMIN_NAV_STATE,
        superTab: "contas",
        superViewStudioMode: false,
      },
      "superadmin"
    );
    assert.equal(contasUrl, "/admin?superTab=contas");
    const parsedContas = parseAdminNavFromSearch(contasUrl.split("?")[1] || "");
    assert.equal(parsedContas.superTab, "contas");
    assert.equal(parsedContas.superViewStudioMode, false);

    const studioAgendaUrl = buildAdminNavUrl(
      {
        ...DEFAULT_ADMIN_NAV_STATE,
        bottomTab: "agenda",
        agendaSubTab: "agenda",
        superViewStudioMode: true,
      },
      "superadmin"
    );
    assert.equal(studioAgendaUrl, "/admin?studio=1&tab=agenda");
    const parsedStudio = parseAdminNavFromSearch(
      studioAgendaUrl.split("?")[1] || ""
    );
    assert.equal(parsedStudio.superViewStudioMode, true);
    assert.equal(parsedStudio.bottomTab, "agenda");
  });

  it("preserva busca por nome da cliente na aba Agenda", () => {
    const url = buildAdminNavUrl(
      {
        ...DEFAULT_ADMIN_NAV_STATE,
        bottomTab: "agenda",
        agendaSubTab: "agenda",
        agendaSearch: "Maria Clara",
      },
      "admin"
    );
    assert.equal(url, "/admin?tab=agenda&q=Maria+Clara");

    const parsed = parseAdminNavFromSearch(url.split("?")[1] || "");
    assert.equal(parsed.bottomTab, "agenda");
    assert.equal(parsed.agendaSubTab, "agenda");
    assert.equal(parsed.agendaSearch, "Maria Clara");
  });

  it("ignora parâmetros inválidos e aplica fallback seguro", () => {
    const parsed = parseAdminNavFromSearch(
      "?tab=inexistente&agendaSub=x&configSub=y&superTab=z&date=invalida"
    );
    assert.deepEqual(parsed, DEFAULT_ADMIN_NAV_STATE);
  });
});

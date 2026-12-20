export type AdminBottomTab =
  | "inicio"
  | "catalogo"
  | "agenda"
  | "clientes"
  | "configuracoes";
export type AdminAgendaSubTab = "agenda" | "horarios" | "configuracoes";
export type AdminConfigSubTab = "linktree" | "financeiro" | "clientes";
export type SuperAdminTab =
  | "visao_geral"
  | "contas"
  | "smtp_seguranca"
  | "sistema";

export interface AdminNavState {
  bottomTab: AdminBottomTab;
  agendaSubTab: AdminAgendaSubTab;
  configSubTab: AdminConfigSubTab;
  superTab: SuperAdminTab;
  superViewStudioMode: boolean;
  agendaDate?: string;
  agendaSearch?: string;
}

export const DEFAULT_ADMIN_NAV_STATE: AdminNavState = {
  bottomTab: "inicio",
  agendaSubTab: "agenda",
  configSubTab: "linktree",
  superTab: "visao_geral",
  superViewStudioMode: false,
};

const VALID_BOTTOM_TABS = new Set<AdminBottomTab>([
  "inicio",
  "catalogo",
  "agenda",
  "clientes",
  "configuracoes",
]);
const VALID_AGENDA_SUB_TABS = new Set<AdminAgendaSubTab>([
  "agenda",
  "horarios",
  "configuracoes",
]);
const VALID_CONFIG_SUB_TABS = new Set<AdminConfigSubTab>([
  "linktree",
  "financeiro",
  "clientes",
]);
const VALID_SUPER_TABS = new Set<SuperAdminTab>([
  "visao_geral",
  "contas",
  "smtp_seguranca",
  "sistema",
]);
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function parseAdminNavFromSearch(
  search: string,
  fallback: Partial<AdminNavState> = {}
): AdminNavState {
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search
  );

  const rawTab = params.get("tab") as AdminBottomTab | null;
  const rawAgendaSub = params.get("agendaSub") as AdminAgendaSubTab | null;
  const rawConfigSub = params.get("configSub") as AdminConfigSubTab | null;
  const rawSuperTab = params.get("superTab") as SuperAdminTab | null;
  const rawStudio = params.get("studio");
  const rawDate = params.get("date");
  const rawSearch = params.get("q")?.trim();

  const bottomTab: AdminBottomTab =
    rawTab && VALID_BOTTOM_TABS.has(rawTab)
      ? rawTab
      : fallback.bottomTab && VALID_BOTTOM_TABS.has(fallback.bottomTab)
      ? fallback.bottomTab
      : DEFAULT_ADMIN_NAV_STATE.bottomTab;

  const agendaSubTab: AdminAgendaSubTab =
    rawAgendaSub && VALID_AGENDA_SUB_TABS.has(rawAgendaSub)
      ? rawAgendaSub
      : DEFAULT_ADMIN_NAV_STATE.agendaSubTab;

  const configSubTab: AdminConfigSubTab =
    rawConfigSub && VALID_CONFIG_SUB_TABS.has(rawConfigSub)
      ? rawConfigSub
      : DEFAULT_ADMIN_NAV_STATE.configSubTab;

  const superTab: SuperAdminTab =
    rawSuperTab && VALID_SUPER_TABS.has(rawSuperTab)
      ? rawSuperTab
      : DEFAULT_ADMIN_NAV_STATE.superTab;

  const superViewStudioMode =
    rawStudio === "1" ||
    (rawStudio !== "0" &&
      !rawSuperTab &&
      Boolean(rawTab || rawAgendaSub || rawConfigSub));

  const agendaDate =
    rawDate && ISO_DATE_PATTERN.test(rawDate) ? rawDate : undefined;

  return {
    bottomTab,
    agendaSubTab,
    configSubTab,
    superTab,
    superViewStudioMode,
    ...(agendaDate ? { agendaDate } : {}),
    ...(rawSearch ? { agendaSearch: rawSearch } : {}),
  };
}

export function buildAdminNavUrl(
  state: AdminNavState,
  role: "admin" | "superadmin" = "admin"
): string {
  const params = new URLSearchParams();

  if (role === "superadmin" && !state.superViewStudioMode) {
    if (state.superTab !== "visao_geral") {
      params.set("superTab", state.superTab);
    }
    const query = params.toString();
    return query ? `/admin?${query}` : "/admin";
  }

  if (role === "superadmin" && state.superViewStudioMode) {
    params.set("studio", "1");
  }

  if (state.bottomTab !== "inicio") {
    params.set("tab", state.bottomTab);
  }

  if (state.bottomTab === "agenda" && state.agendaSubTab !== "agenda") {
    params.set("agendaSub", state.agendaSubTab);
  }

  if (
    state.bottomTab === "agenda" &&
    state.agendaSubTab === "agenda" &&
    state.agendaSearch?.trim()
  ) {
    params.set("q", state.agendaSearch.trim());
  }

  if (state.bottomTab === "configuracoes" && state.configSubTab !== "linktree") {
    params.set("configSub", state.configSubTab);
  }

  if (
    state.bottomTab === "inicio" &&
    state.agendaDate &&
    ISO_DATE_PATTERN.test(state.agendaDate)
  ) {
    params.set("date", state.agendaDate);
  }

  const query = params.toString();
  return query ? `/admin?${query}` : "/admin";
}

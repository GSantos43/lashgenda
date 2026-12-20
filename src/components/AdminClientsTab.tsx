"use client";

import React, { useMemo, useState } from "react";
import {
  ChevronRight,
  Gift,
  Loader2,
  Search,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { AnimatedModal } from "@/components/AnimatedModal";
import type { LoyaltyTokenDTO } from "@/components/LoyaltyQrModal";
import {
  LOYALTY_STAMPS_PER_REWARD,
  filterAndSortClients,
  formatClientPhoneBR,
  getCardVisualProgress,
} from "@/lib/loyalty";

export interface AdminLoyaltyEventItem {
  id: number;
  type: string;
  deltaStamps: number;
  deltaRewards: number;
  appointmentId: number | null;
  tokenId: number | null;
  serviceName: string;
  note: string;
  createdAt: string;
}

export interface AdminClientItem {
  id: number;
  phone: string;
  name: string;
  address: string;
  notes: string;
  loyaltyStampsTotal: number;
  loyaltyCurrentStamps: number;
  freeMaintenancesAvailable: number;
  freeMaintenancesRedeemed: number;
  appointmentsCount: number;
  completedAppointmentsCount: number;
  lastAppointmentDate: string | null;
  createdAt: string;
  updatedAt: string;
  loyaltyEvents: AdminLoyaltyEventItem[];
  loyaltyTokens: LoyaltyTokenDTO[];
}

export interface ClientAppointmentSummary {
  id: number;
  clientId?: number | null;
  clientPhone: string;
  serviceName: string;
  price: number;
  date: string;
  time: string;
  status: string;
  loyaltyFreeMaintenanceUsed?: boolean;
}

interface AdminClientsTabProps {
  clients: AdminClientItem[];
  onRefresh: () => Promise<void>;
  onOpenClient: (clientId: number) => void;
  showToast: (msg: string, isError?: boolean) => void;
}

function formatDateShortBR(isoOrYmd: string | null): string {
  if (!isoOrYmd) return "—";
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrYmd)) {
    const [y, m, d] = isoOrYmd.split("-");
    return `${d}/${m}/${y}`;
  }
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(isoOrYmd));
  } catch {
    return isoOrYmd;
  }
}

export function AdminClientsTab({
  clients,
  onRefresh,
  onOpenClient,
  showToast,
}: AdminClientsTabProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [onlyWithReward, setOnlyWithReward] = useState(false);
  const [savingClient, setSavingClient] = useState(false);

  // Create Client Modal
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [formName, setFormName] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formAddress, setFormAddress] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [formError, setFormError] = useState("");

  const filteredClients = useMemo(
    () =>
      filterAndSortClients(clients, {
        query: searchQuery,
        onlyWithReward,
      }),
    [clients, searchQuery, onlyWithReward]
  );

  const totalRewardsAvailable = useMemo(
    () => clients.reduce((sum, c) => sum + c.freeMaintenancesAvailable, 0),
    [clients]
  );

  const totalStampsGiven = useMemo(
    () => clients.reduce((sum, c) => sum + c.loyaltyStampsTotal, 0),
    [clients]
  );

  const openCreateModal = () => {
    setFormName("");
    setFormPhone("");
    setFormAddress("");
    setFormNotes("");
    setFormError("");
    setFormModalOpen(true);
  };

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    setSavingClient(true);
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_client",
          name: formName,
          phone: formPhone,
          address: formAddress,
          notes: formNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || "Não foi possível cadastrar a cliente.");
        return;
      }
      setFormModalOpen(false);
      await onRefresh();
      showToast(data.message || "Cliente cadastrada!");
      if (data.client?.id) {
        onOpenClient(data.client.id);
      }
    } catch {
      setFormError("Erro de conexão ao cadastrar cliente.");
    } finally {
      setSavingClient(false);
    }
  };

  return (
    <main key="tab-clientes" className="px-5 pt-5 space-y-5">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 animate-card">
        <div>
          <h2 className="text-[20px] font-extrabold text-[#111111]">
            Clientes & Fidelidade
          </h2>
          <p className="text-xs text-[#78716C]">
            Cada cliente salva pelo WhatsApp com cartão de 5 carimbos.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="px-3.5 py-2.5 rounded-2xl bg-[#141519] hover:bg-zinc-800 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs smooth-press cursor-pointer shrink-0"
        >
          <UserPlus className="w-3.5 h-3.5" />
          <span>Nova</span>
        </button>
      </div>

      {/* Summary KPI Row */}
      <div
        className="grid grid-cols-3 gap-2.5 animate-card"
        style={{ animationDelay: "40ms" }}
      >
        <div className="p-3.5 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(0,0,0,0.025)]">
          <span className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[#A8A29E] block">
            Clientes
          </span>
          <span className="text-xl font-black text-[#111111] mt-0.5 block">
            {clients.length}
          </span>
        </div>
        <div className="p-3.5 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(0,0,0,0.025)]">
          <span className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[#A8A29E] block">
            Carimbos
          </span>
          <span className="text-xl font-black text-[#111111] mt-0.5 block">
            {totalStampsGiven}
          </span>
        </div>
        <div className="p-3.5 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(0,0,0,0.025)]">
          <span className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[#A8A29E] block">
            Grátis Disp.
          </span>
          <span className="text-xl font-black text-[#10B981] mt-0.5 block">
            {totalRewardsAvailable}
          </span>
        </div>
      </div>

      {/* Search & Filter */}
      <div
        className="space-y-2.5 animate-card"
        style={{ animationDelay: "70ms" }}
      >
        <div className="relative">
          <Search className="w-4 h-4 text-[#78716C] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por nome ou WhatsApp..."
            className="w-full pl-10 pr-9 py-3.5 rounded-[20px] bg-white shadow-[0_2px_12px_rgba(0,0,0,0.025)] text-xs font-medium text-[#111111] placeholder:text-[#A8A29E] focus:outline-none focus:ring-2 focus:ring-[#111111]/15"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Limpar busca"
              className="w-6 h-6 rounded-full bg-[#F4F1EC] flex items-center justify-center text-[#78716C] absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 p-1.5 rounded-2xl bg-[#F4F1EC]">
          <button
            type="button"
            onClick={() => setOnlyWithReward(false)}
            className={`py-2 px-3 rounded-xl text-xs font-bold smooth-press cursor-pointer ${
              !onlyWithReward
                ? "bg-[#141519] text-white shadow-xs"
                : "text-[#78716C] hover:text-[#111111]"
            }`}
          >
            Todas ({clients.length})
          </button>
          <button
            type="button"
            onClick={() => setOnlyWithReward(true)}
            className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 smooth-press cursor-pointer ${
              onlyWithReward
                ? "bg-[#141519] text-white shadow-xs"
                : "text-[#78716C] hover:text-[#111111]"
            }`}
          >
            <Gift className="w-3.5 h-3.5 text-[#10B981]" />
            <span>
              Grátis (
              {clients.filter((c) => c.freeMaintenancesAvailable > 0).length})
            </span>
          </button>
        </div>
      </div>

      {/* Clients Cards List */}
      <section className="space-y-2.5">
        <span className="block text-[11px] font-extrabold uppercase tracking-[0.08em] text-[#A8A29E] px-1">
          {onlyWithReward
            ? `PROCEDIMENTO GRATUITO DISPONÍVEL (${filteredClients.length})`
            : `CLIENTES CADASTRADAS (${filteredClients.length})`}
        </span>

        {filteredClients.length === 0 ? (
          <div className="p-8 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(0,0,0,0.025)] text-center space-y-2 animate-card">
            <Users className="w-8 h-8 mx-auto text-[#A8A29E]" />
            <p className="text-sm font-extrabold text-[#111111]">
              Nenhuma cliente encontrada
            </p>
            <p className="text-xs text-[#78716C]">
              {searchQuery || onlyWithReward
                ? "Tente limpar os filtros de busca."
                : "As clientes serão cadastradas automaticamente ao agendar ou pelo botão + Nova."}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredClients.map((client, idx) => {
              const visual = getCardVisualProgress(client);
              const initial = (client.name || "C").trim().charAt(0).toUpperCase();
              const hasReward = client.freeMaintenancesAvailable > 0;
              return (
                <div
                  key={client.id}
                  style={{ animationDelay: `${Math.min(idx, 8) * 35}ms` }}
                  onClick={() => onOpenClient(client.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      onOpenClient(client.id);
                    }
                  }}
                  className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(0,0,0,0.025)] flex items-center justify-between gap-3 cursor-pointer relative overflow-hidden animate-card smooth-card"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className={`w-11 h-11 rounded-2xl flex flex-col items-center justify-center shrink-0 font-extrabold text-[15px] ${
                        hasReward
                          ? "bg-[#10B981]/15 text-[#059669]"
                          : "bg-[#EADCE0] text-[#111111]"
                      }`}
                    >
                      {hasReward ? <Gift className="w-5 h-5" /> : initial}
                    </div>

                    <div className="min-w-0">
                      <h4 className="text-[15px] font-extrabold text-[#111111] truncate">
                        {client.name}
                      </h4>
                      <p className="text-[12px] font-medium text-[#78716C] truncate mt-0.5">
                        {formatClientPhoneBR(client.phone)}
                      </p>
                      <p className="text-[11px] font-medium text-[#A8A29E] truncate mt-0.5">
                        {client.completedAppointmentsCount}{" "}
                        {client.completedAppointmentsCount === 1
                          ? "atendimento"
                          : "atendimentos"}
                        {client.lastAppointmentDate
                          ? ` • ${formatDateShortBR(client.lastAppointmentDate)}`
                          : ""}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    {hasReward && (
                      <span className="px-2.5 py-1 rounded-full bg-[#10B981]/15 text-[#10B981] text-[10px] font-extrabold inline-flex items-center gap-1">
                        <Gift className="w-3 h-3" />
                        <span>{client.freeMaintenancesAvailable} grátis</span>
                      </span>
                    )}

                    <div className="px-2.5 py-1.5 rounded-full bg-[#F4F1EC] flex items-center gap-1.5">
                      <div className="flex items-center gap-1">
                        {Array.from(
                          { length: LOYALTY_STAMPS_PER_REWARD },
                          (_, i) => (
                            <span
                              key={i}
                              className={`w-1.5 h-1.5 rounded-full ${
                                i < visual.filledSlots
                                  ? visual.isCardFullHighlight
                                    ? "bg-[#10B981]"
                                    : "bg-[#C5A880]"
                                  : "bg-[#A8A29E]/35"
                              }`}
                            />
                          )
                        )}
                      </div>
                      <span className="text-[11px] font-extrabold text-[#111111]">
                        {visual.filledSlots}/{LOYALTY_STAMPS_PER_REWARD}
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 text-[#78716C]" />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ==================== CREATE CLIENT MODAL ==================== */}
      <AnimatedModal
        open={formModalOpen}
        onClose={() => setFormModalOpen(false)}
        maxWidthClass="max-w-[400px]"
        roundedClass="rounded-[26px]"
        paddingClass="p-5"
        centerOnMobile
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-[#111111]">
            Cadastrar Nova Cliente
          </h3>
          <button
            type="button"
            onClick={() => setFormModalOpen(false)}
            aria-label="Fechar"
            className="w-8 h-8 rounded-full bg-[#F4F1EC] flex items-center justify-center text-[#111111] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleCreateClient} className="space-y-3">
          <div>
            <label className="block text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#78716C] mb-1">
              Nome Completo *
            </label>
            <input
              type="text"
              required
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder="Ex: Maria Clara"
              className="w-full bg-[#FAF8F5] border border-[#E5E0D8] rounded-xl px-3 py-2.5 text-xs text-[#111111]"
            />
          </div>

          <div>
            <label className="block text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#78716C] mb-1">
              WhatsApp com DDD *
            </label>
            <input
              type="tel"
              required
              value={formPhone}
              onChange={(e) => setFormPhone(e.target.value)}
              placeholder="(77) 98835-0460"
              className="w-full bg-[#FAF8F5] border border-[#E5E0D8] rounded-xl px-3 py-2.5 text-xs text-[#111111]"
            />
          </div>

          <div>
            <label className="block text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#78716C] mb-1">
              Endereço (opcional)
            </label>
            <input
              type="text"
              value={formAddress}
              onChange={(e) => setFormAddress(e.target.value)}
              placeholder="Rua, número, bairro"
              className="w-full bg-[#FAF8F5] border border-[#E5E0D8] rounded-xl px-3 py-2.5 text-xs text-[#111111]"
            />
          </div>

          <div>
            <label className="block text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#78716C] mb-1">
              Observações / Preferências (opcional)
            </label>
            <textarea
              rows={2}
              value={formNotes}
              onChange={(e) => setFormNotes(e.target.value)}
              placeholder="Mapping preferido, alergias, etc."
              className="w-full bg-[#FAF8F5] border border-[#E5E0D8] rounded-xl px-3 py-2.5 text-xs text-[#111111] resize-none"
            />
          </div>

          {formError && (
            <p className="text-xs font-bold text-red-600 bg-red-50 border border-red-100 rounded-xl p-2.5">
              {formError}
            </p>
          )}

          <button
            type="submit"
            disabled={savingClient}
            className="w-full py-3 rounded-2xl bg-[#141519] hover:bg-zinc-800 text-white font-extrabold text-xs flex items-center justify-center gap-2 smooth-press cursor-pointer disabled:opacity-50"
          >
            {savingClient && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Cadastrar Cliente</span>
          </button>
        </form>
      </AnimatedModal>
    </main>
  );
}

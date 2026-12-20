"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  Gift,
  Loader2,
  MapPin,
  Minus,
  Pencil,
  Phone,
  Plus,
  QrCode,
  Sparkles,
  User,
  X,
} from "lucide-react";
import { AnimatedModal } from "@/components/AnimatedModal";
import { LoyaltyCardVisual } from "@/components/LoyaltyCardVisual";
import {
  LoyaltyQrModal,
  type LoyaltyTokenDTO,
} from "@/components/LoyaltyQrModal";
import { useNavigationLoader } from "@/components/NavigationLoader";
import type {
  AdminClientItem,
  ClientAppointmentSummary,
} from "@/components/AdminClientsTab";
import { formatClientPhoneBR, normalizeClientPhone } from "@/lib/loyalty";

const MONTHS_SHORT_PT = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];

function formatDateTimeBR(iso: string): string {
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatBRL(v: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(v || 0);
}

function parseYmd(dateStr: string): { day: string; monthShort: string } {
  const [, m, d] = (dateStr || "").split("-");
  const monthIdx = Math.max(0, Math.min(11, (Number(m) || 1) - 1));
  return {
    day: (d || "01").padStart(2, "0"),
    monthShort: MONTHS_SHORT_PT[monthIdx],
  };
}

function ClientDetailFallback() {
  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#111111] pb-16 font-sans">
      <div className="max-w-[440px] mx-auto min-h-screen bg-[#FAF8F5] animate-pulse" />
    </div>
  );
}

export default function AdminClientDetailPage() {
  return (
    <Suspense fallback={<ClientDetailFallback />}>
      <AdminClientDetailContent />
    </Suspense>
  );
}

function AdminClientDetailContent() {
  const router = useRouter();
  const params = useParams();
  const { startNavigation, hasInAppHistory } = useNavigationLoader();
  const navigate = (href: string) => {
    startNavigation();
    router.push(href);
  };

  const rawId = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const clientId = Number(rawId);

  const isValidClientId = Boolean(
    clientId && Number.isInteger(clientId) && clientId > 0
  );

  const [loading, setLoading] = useState(isValidClientId);
  const [client, setClient] = useState<AdminClientItem | null>(null);
  const [appointments, setAppointments] = useState<ClientAppointmentSummary[]>(
    []
  );
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; isError?: boolean } | null>(
    null
  );

  // Edit client modal
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [formName, setFormName] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formAddress, setFormAddress] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [formError, setFormError] = useState("");

  // Loyalty actions
  const [qrServiceInput, setQrServiceInput] = useState("");
  const [activeQrToken, setActiveQrToken] = useState<LoyaltyTokenDTO | null>(
    null
  );
  const [confirmRedeemOpen, setConfirmRedeemOpen] = useState(false);

  const showToast = (text: string, isError = false) => {
    setToast({ text, isError });
    setTimeout(() => setToast(null), 3500);
  };

  const loadClientData = useCallback(async () => {
    try {
      const res = await fetch("/api/admin", { cache: "no-store" });
      if (res.status === 401) {
        startNavigation();
        router.push("/admin");
        return;
      }
      const data = await res.json();
      if (data.authenticated) {
        const list: AdminClientItem[] = Array.isArray(data.clients)
          ? data.clients
          : [];
        const found = list.find((c) => Number(c.id) === clientId) || null;
        setClient(found);
        setAppointments(
          Array.isArray(data.appointments) ? data.appointments : []
        );
      }
    } catch (err) {
      console.error("Erro ao carregar ficha da cliente:", err);
    } finally {
      setLoading(false);
    }
  }, [clientId, router, startNavigation]);

  useEffect(() => {
    if (!isValidClientId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/admin", { cache: "no-store" });
        if (cancelled) return;
        if (res.status === 401) {
          startNavigation();
          router.push("/admin");
          return;
        }
        const data = await res.json();
        if (cancelled) return;
        if (data.authenticated) {
          const list: AdminClientItem[] = Array.isArray(data.clients)
            ? data.clients
            : [];
          const found = list.find((c) => Number(c.id) === clientId) || null;
          setClient(found);
          setAppointments(
            Array.isArray(data.appointments) ? data.appointments : []
          );
        }
      } catch (err) {
        console.error("Erro ao carregar ficha da cliente:", err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [clientId, isValidClientId, router, startNavigation]);

  const clientAppointments = useMemo(() => {
    if (!client) return [];
    const normPhone = normalizeClientPhone(client.phone);
    return appointments
      .filter(
        (a) =>
          a.clientId === client.id ||
          normalizeClientPhone(a.clientPhone) === normPhone
      )
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return (b.time || "").localeCompare(a.time || "");
      });
  }, [appointments, client]);

  const totalSpent = useMemo(
    () =>
      clientAppointments
        .filter((a) => a.status === "concluido" && !a.loyaltyFreeMaintenanceUsed)
        .reduce((sum, a) => sum + (Number(a.price) || 0), 0),
    [clientAppointments]
  );

  const pendingTokens = useMemo(
    () => (client?.loyaltyTokens || []).filter((t) => t.status === "pendente"),
    [client]
  );

  const openEditModal = () => {
    if (!client) return;
    setFormName(client.name);
    setFormPhone(formatClientPhoneBR(client.phone));
    setFormAddress(client.address || "");
    setFormNotes(client.notes || "");
    setFormError("");
    setEditModalOpen(true);
  };

  const handleSaveClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!client) return;
    setFormError("");
    setBusyAction("save-client");
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_client",
          id: client.id,
          name: formName,
          phone: formPhone,
          address: formAddress,
          notes: formNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || "Não foi possível salvar os dados.");
        return;
      }
      setEditModalOpen(false);
      await loadClientData();
      showToast(data.message || "Dados da cliente atualizados!");
    } catch {
      setFormError("Erro de conexão ao salvar os dados.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateStandaloneQr = async () => {
    if (!client) return;
    setBusyAction("gen-qr");
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate_loyalty_qr",
          clientId: client.id,
          serviceName: qrServiceInput.trim() || "Atendimento avulso",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Erro ao gerar QR Code.", true);
        return;
      }
      setQrServiceInput("");
      await loadClientData();
      if (data.loyaltyToken) {
        setActiveQrToken(data.loyaltyToken);
      }
    } catch {
      showToast("Erro de conexão ao gerar QR Code.", true);
    } finally {
      setBusyAction(null);
    }
  };

  const handleAdjustStamp = async (delta: 1 | -1) => {
    if (!client) return;
    setBusyAction(`stamp-${delta}`);
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "adjust_client_stamps",
          clientId: client.id,
          delta,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Não foi possível ajustar o selo.", true);
        return;
      }
      await loadClientData();
      showToast(data.message || "Cartão atualizado!");
    } catch {
      showToast("Erro de conexão ao ajustar selo.", true);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRedeemFreeMaintenance = async () => {
    if (!client) return;
    setBusyAction("redeem-free");
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "redeem_free_maintenance",
          clientId: client.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(
          data.error || "Não foi possível resgatar o procedimento gratuito.",
          true
        );
        return;
      }
      setConfirmRedeemOpen(false);
      await loadClientData();
      showToast(data.message || "Procedimento Gratuito resgatado!");
    } catch {
      showToast("Erro de conexão ao resgatar procedimento gratuito.", true);
    } finally {
      setBusyAction(null);
    }
  };

  const openWhatsApp = (phone: string, name: string) => {
    const clean = phone.replace(/\D/g, "");
    const full = clean.startsWith("55") ? clean : `55${clean}`;
    const firstName = name.trim().split(/\s+/)[0] || "";
    const text = firstName ? `Oi ${firstName}! ✨` : "Oi! ✨";
    window.open(
      `https://api.whatsapp.com/send?phone=${full}&text=${encodeURIComponent(text)}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  const handleCopyAddress = async (addr: string) => {
    try {
      await navigator.clipboard.writeText(addr);
      showToast("Endereço copiado!");
    } catch {
      // ignore clipboard errors
    }
  };

  const handleBack = () => {
    if (hasInAppHistory) {
      startNavigation();
      router.back();
    } else {
      navigate("/admin?tab=clientes");
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FAF8F5] text-[#111111] pb-16 font-sans">
        <div className="max-w-[440px] mx-auto min-h-screen bg-[#FAF8F5] animate-pulse">
          <header className="sticky top-0 z-30 bg-[#FAF8F5]/95 px-5 pt-5 pb-4 border-b border-[#EFECE6] flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 -ml-1.5 rounded-full bg-[#E8E2D9]" />
              <div className="space-y-1.5">
                <div className="h-2.5 w-24 rounded bg-[#EDE8E0]" />
                <div className="h-5 w-40 rounded-lg bg-[#E8E2D9]" />
              </div>
            </div>
            <div className="w-9 h-9 rounded-full bg-[#E8E2D9]" />
          </header>
          <main className="px-5 pt-5 space-y-4">
            <div className="h-52 rounded-[26px] bg-white" />
            <div className="h-36 rounded-[26px] bg-white" />
            <div className="h-48 rounded-[26px] bg-[#E8E2D9]" />
          </main>
        </div>
      </div>
    );
  }

  if (!client) {
    return (
      <div className="min-h-screen bg-[#FAF8F5] text-[#111111] flex items-center justify-center px-5 font-sans">
        <div className="w-full max-w-[400px] p-7 rounded-[26px] bg-white border border-[#EFECE6] text-center space-y-4">
          <User className="w-10 h-10 mx-auto text-[#A8A29E]" />
          <div className="space-y-1">
            <h1 className="text-base font-extrabold text-[#111111]">
              Cliente não encontrada
            </h1>
            <p className="text-xs text-[#78716C]">
              Este registro não foi encontrado ou foi removido.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate("/admin?tab=clientes")}
            className="w-full py-3.5 rounded-2xl bg-[#141519] text-white text-xs font-extrabold cursor-pointer"
          >
            Voltar para Clientes
          </button>
        </div>
      </div>
    );
  }

  const initial = (client.name || "C").trim().charAt(0).toUpperCase();

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#111111] pb-16 font-sans">
      {toast && (
        <div
          className={`fixed top-4 left-1/2 -translate-x-1/2 z-[10000] px-4 py-2.5 rounded-2xl text-xs font-bold shadow-xl border animate-card ${
            toast.isError
              ? "bg-red-600 text-white border-red-500"
              : "bg-[#141519] text-white border-[#36322E]"
          }`}
        >
          {toast.text}
        </div>
      )}

      <div className="max-w-[440px] mx-auto min-h-screen bg-[#FAF8F5]">
        {/* Sticky Header */}
        <header className="sticky top-0 z-30 bg-[#FAF8F5]/95 backdrop-blur-md px-5 pt-5 pb-4 border-b border-[#EFECE6] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={handleBack}
              aria-label="Voltar"
              className="w-9 h-9 -ml-1.5 rounded-full bg-white border border-[#E5E0D8] hover:bg-[#F4F1EC] flex items-center justify-center text-[#111111] shrink-0 smooth-press cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <span className="block text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#78716C]">
                Ficha da Cliente
              </span>
              <h1 className="text-[17px] font-extrabold text-[#111111] truncate leading-tight">
                {client.name}
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={openEditModal}
            aria-label="Editar cliente"
            className="px-3 py-2 rounded-full bg-white border border-[#E5E0D8] hover:bg-[#F4F1EC] text-[#111111] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 smooth-press cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>Editar</span>
          </button>
        </header>

        <main className="px-5 pt-5 space-y-5">
          {/* ==================== 1. DADOS PRINCIPAIS (NOME, NÚMERO, ENDEREÇO) ==================== */}
          <section className="p-5 rounded-[26px] bg-white shadow-[0_4px_20px_rgba(0,0,0,0.025)] space-y-4 animate-card">
            {/* Identity + KPIs */}
            <div className="flex items-center gap-3.5 pb-4 border-b border-[#F2EFE9]">
              <div
                className={`w-13 h-13 rounded-2xl flex items-center justify-center font-extrabold text-lg shrink-0 ${
                  client.freeMaintenancesAvailable > 0
                    ? "bg-[#10B981]/15 text-[#059669]"
                    : "bg-[#EADCE0] text-[#111111]"
                }`}
              >
                {initial}
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-extrabold text-[#111111] truncate">
                  {client.name}
                </h2>
                <p className="text-xs font-semibold text-[#78716C] mt-0.5">
                  {client.completedAppointmentsCount}{" "}
                  {client.completedAppointmentsCount === 1
                    ? "atendimento concluído"
                    : "atendimentos concluídos"}{" "}
                  • {formatBRL(totalSpent)}
                </p>
              </div>
            </div>

            <div className="space-y-3.5">
              {/* Número / WhatsApp */}
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-2xl bg-[#FAF8F5] border border-[#EFECE6] flex items-center justify-center shrink-0">
                  <Phone className="w-4 h-4 text-[#111111]" />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="block text-[10px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
                    WHATSAPP
                  </span>
                  <p className="text-sm font-extrabold text-[#111111] mt-0.5">
                    {formatClientPhoneBR(client.phone)}
                  </p>
                </div>
              </div>

              {/* Endereço */}
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-2xl bg-[#FAF8F5] border border-[#EFECE6] flex items-center justify-center shrink-0">
                  <MapPin className="w-4 h-4 text-[#111111]" />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="block text-[10px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
                    ENDEREÇO
                  </span>
                  {client.address ? (
                    <div className="space-y-2 mt-0.5">
                      <p className="text-xs font-semibold text-[#111111] leading-relaxed">
                        {client.address}
                      </p>
                      <button
                        type="button"
                        onClick={() => handleCopyAddress(client.address)}
                        className="px-2.5 py-1 rounded-lg bg-[#FAF8F5] hover:bg-[#F2EFE9] border border-[#E5E0D8] text-[11px] font-bold text-[#111111] inline-flex items-center gap-1.5 smooth-press cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Copiar endereço</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={openEditModal}
                      className="text-xs font-semibold text-[#78716C] hover:text-[#111111] mt-0.5 underline underline-offset-2 cursor-pointer"
                    >
                      Não informado • tocar para adicionar
                    </button>
                  )}
                </div>
              </div>

              {/* Observações */}
              {client.notes && (
                <div className="flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-2xl bg-[#FAF8F5] border border-[#EFECE6] flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4 text-[#111111]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="block text-[10px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
                      OBSERVAÇÕES / PREFERÊNCIAS
                    </span>
                    <p className="text-xs font-medium text-[#111111] mt-0.5 leading-relaxed">
                      {client.notes}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Quick Contact Button */}
            <button
              type="button"
              onClick={() => openWhatsApp(client.phone, client.name)}
              className="w-full py-3.5 px-5 rounded-[18px] bg-[#059669] hover:bg-[#047857] text-[#D8F3DC] font-extrabold text-xs flex items-center justify-center gap-2 shadow-xs smooth-press cursor-pointer"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="w-4 h-4 text-[#D8F3DC]"
              >
                <path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21" />
                <path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1" />
              </svg>
              <span>Conversar no WhatsApp</span>
            </button>
          </section>

          {/* ==================== 2. HISTÓRICO DE ATENDIMENTOS ==================== */}
          <section
            className="space-y-2.5 animate-card"
            style={{ animationDelay: "50ms" }}
          >
            <div className="flex items-center justify-between px-1">
              <span className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-[#A8A29E]">
                ATENDIMENTOS ({clientAppointments.length})
              </span>
            </div>

            {clientAppointments.length === 0 ? (
              <div className="p-6 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(0,0,0,0.025)] text-center space-y-1.5">
                <Calendar className="w-6 h-6 mx-auto text-[#A8A29E]" />
                <p className="text-xs font-bold text-[#111111]">
                  Nenhum agendamento vinculado
                </p>
                <p className="text-[11px] text-[#78716C]">
                  Os agendamentos feitos com este WhatsApp aparecerão aqui.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {clientAppointments.map((appt) => {
                  const { day, monthShort } = parseYmd(appt.date);
                  const isCanceled = appt.status === "cancelado";
                  const isCompleted = appt.status === "concluido";

                  return (
                    <button
                      key={appt.id}
                      type="button"
                      onClick={() => navigate(`/atendimento/${appt.id}`)}
                      className="w-full p-3.5 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(0,0,0,0.025)] flex items-center justify-between gap-3 text-left smooth-card smooth-press cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-11 h-11 rounded-2xl flex flex-col items-center justify-center shrink-0 ${
                            isCanceled
                              ? "bg-red-50 text-red-600"
                              : isCompleted
                              ? "bg-[#10B981]/15 text-[#059669]"
                              : "bg-[#EADCE0] text-[#111111]"
                          }`}
                        >
                          <span className="text-[15px] font-extrabold leading-none">
                            {day}
                          </span>
                          <span className="text-[9px] font-bold uppercase mt-0.5 opacity-80">
                            {monthShort}
                          </span>
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="text-[14px] font-extrabold text-[#111111] truncate">
                              {appt.serviceName}
                            </p>
                            {appt.loyaltyFreeMaintenanceUsed && (
                              <span className="px-2 py-0.5 rounded-full bg-[#C5A880]/20 border border-[#C5A880]/45 text-[#B48A5A] dark:text-[#E5CCA2] text-[9px] font-extrabold uppercase shrink-0 inline-flex items-center gap-1">
                                <Gift className="w-2.5 h-2.5" />
                                Fidelidade
                              </span>
                            )}
                          </div>
                          <p className="text-[12px] font-medium text-[#78716C] truncate mt-0.5">
                            {appt.time} •{" "}
                            {isCompleted
                              ? "Concluído"
                              : isCanceled
                              ? "Cancelado"
                              : "Agendado"}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-xs font-extrabold text-[#111111]">
                          {appt.loyaltyFreeMaintenanceUsed
                            ? "Grátis 🎁"
                            : formatBRL(appt.price)}
                        </span>
                        <ChevronRight className="w-4 h-4 text-[#A8A29E]" />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* ==================== 3. CARTÃO FIDELIDADE (LÁ EM BAIXO) ==================== */}
          <section
            className="space-y-3.5 pt-2 animate-card"
            style={{ animationDelay: "90ms" }}
          >
            <span className="block text-[11px] font-extrabold uppercase tracking-[0.08em] text-[#A8A29E] px-1">
              CARTÃO FIDELIDADE
            </span>

            <LoyaltyCardVisual
              clientName={client.name}
              loyaltyStampsTotal={client.loyaltyStampsTotal}
              loyaltyCurrentStamps={client.loyaltyCurrentStamps}
              freeMaintenancesAvailable={client.freeMaintenancesAvailable}
              freeMaintenancesRedeemed={client.freeMaintenancesRedeemed}
            />

            {/* Loyalty Controls */}
            <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(0,0,0,0.025)] space-y-3.5">
              {/* Generate Standalone QR */}
              <div className="space-y-2">
                <label className="block text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#78716C]">
                  Gerar QR Code Avulso (sem agendamento)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={qrServiceInput}
                    onChange={(e) => setQrServiceInput(e.target.value)}
                    placeholder="Ex: Volume Brasileiro (opcional)"
                    className="flex-1 min-w-0 bg-[#FAF8F5] border border-[#E5E0D8] rounded-xl px-3 py-2.5 text-xs text-[#111111]"
                  />
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={handleGenerateStandaloneQr}
                    className="px-3.5 py-2.5 rounded-xl bg-[#141519] hover:bg-zinc-800 text-white text-xs font-bold flex items-center gap-1.5 smooth-press cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    {busyAction === "gen-qr" ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <QrCode className="w-3.5 h-3.5 text-[#C5A880]" />
                    )}
                    <span>Gerar QR</span>
                  </button>
                </div>
              </div>

              {/* Redeem Free Maintenance */}
              {client.freeMaintenancesAvailable > 0 && (
                <div className="pt-2.5 border-t border-[#F2EFE9]">
                  {!confirmRedeemOpen ? (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => setConfirmRedeemOpen(true)}
                      className="w-full py-3 px-4 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-extrabold text-xs flex items-center justify-center gap-2 smooth-press cursor-pointer"
                    >
                      <Gift className="w-4 h-4" />
                      <span>
                        Resgatar Procedimento Gratuito (
                        {client.freeMaintenancesAvailable} disp.)
                      </span>
                    </button>
                  ) : (
                    <div className="p-3 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] space-y-2.5">
                      <p className="text-xs font-bold text-[#065F46]">
                        Confirmar resgate de 1 Procedimento Gratuito para{" "}
                        {client.name}?
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmRedeemOpen(false)}
                          className="py-2 rounded-lg bg-white border border-[#A7F3D0] text-[#065F46] text-xs font-bold cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={handleRedeemFreeMaintenance}
                          className="py-2 rounded-lg bg-[#059669] text-white text-xs font-extrabold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          {busyAction === "redeem-free" ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                          <span>Confirmar</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Manual Stamp Adjust */}
              <div className="pt-2.5 border-t border-[#F2EFE9] flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#78716C]">
                  Ajuste manual de selos
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={
                      busyAction !== null ||
                      (client.loyaltyCurrentStamps === 0 &&
                        client.freeMaintenancesAvailable === 0)
                    }
                    onClick={() => handleAdjustStamp(-1)}
                    aria-label="Remover 1 selo"
                    className="w-9 h-9 rounded-xl bg-[#FAF8F5] hover:bg-[#F2EFE9] border border-[#E5E0D8] flex items-center justify-center text-[#111111] cursor-pointer disabled:opacity-40"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => handleAdjustStamp(1)}
                    aria-label="Adicionar 1 selo"
                    className="w-9 h-9 rounded-xl bg-[#FAF8F5] hover:bg-[#F2EFE9] border border-[#E5E0D8] flex items-center justify-center text-[#111111] cursor-pointer disabled:opacity-40"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Pending QR Codes */}
            {pendingTokens.length > 0 && (
              <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(0,0,0,0.025)] space-y-2.5">
                <h4 className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-[#78716C]">
                  QR Codes Pendentes
                </h4>
                <div className="space-y-2">
                  {pendingTokens.map((tk) => (
                    <button
                      key={tk.id}
                      type="button"
                      onClick={() => setActiveQrToken(tk)}
                      className="w-full p-3 rounded-xl bg-[#FAF8F5] hover:bg-[#F2EFE9] border border-[#E5E0D8] flex items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#111111] truncate">
                          {tk.serviceName || "Atendimento"}
                        </p>
                        <p className="text-[10px] text-[#78716C]">
                          Expira em {formatDateTimeBR(tk.expiresAt)}
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-[#141519] text-[#C5A880] text-[10px] font-extrabold shrink-0">
                        Ver QR
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Loyalty Card History */}
            <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(0,0,0,0.025)] space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-[#78716C]">
                  Histórico do Cartão
                </h4>
                <span className="text-[10px] font-bold text-[#78716C]">
                  {client.freeMaintenancesRedeemed} resgatado(s)
                </span>
              </div>

              {client.loyaltyEvents.length === 0 ? (
                <p className="text-xs text-[#A8A29E] py-2">
                  Nenhum carimbo ou resgate registrado ainda.
                </p>
              ) : (
                <div className="space-y-2">
                  {client.loyaltyEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="p-3 rounded-xl bg-[#FAF8F5] flex items-start justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-[#111111] flex items-center gap-1.5">
                          {ev.type === "reward_redeemed" ? (
                            <Gift className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5 text-[#C5A880] shrink-0" />
                          )}
                          <span className="truncate">
                            {ev.serviceName || ev.note}
                          </span>
                        </p>
                        {ev.serviceName && ev.note && (
                          <p className="text-[10px] text-[#78716C] mt-0.5">
                            {ev.note}
                          </p>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        {ev.deltaStamps !== 0 && (
                          <span
                            className={`text-[10px] font-extrabold block ${
                              ev.deltaStamps > 0
                                ? "text-[#10B981]"
                                : "text-red-500"
                            }`}
                          >
                            {ev.deltaStamps > 0
                              ? `+${ev.deltaStamps} selo`
                              : `${ev.deltaStamps} selo`}
                          </span>
                        )}
                        {ev.deltaRewards !== 0 && (
                          <span
                            className={`text-[10px] font-extrabold block ${
                              ev.deltaRewards > 0
                                ? "text-[#C5A880]"
                                : "text-[#10B981]"
                            }`}
                          >
                            {ev.type === "reward_refunded"
                              ? "Devolvido"
                              : ev.deltaRewards > 0
                              ? "+1 grátis"
                              : "Resgatado"}
                          </span>
                        )}
                        <span className="text-[10px] text-[#A8A29E]">
                          {formatDateTimeBR(ev.createdAt)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </main>
      </div>

      {/* Edit Client Modal */}
      <AnimatedModal
        open={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        maxWidthClass="max-w-[400px]"
        roundedClass="rounded-[26px]"
        paddingClass="p-5"
        centerOnMobile
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-[#111111]">
            Editar Dados da Cliente
          </h3>
          <button
            type="button"
            onClick={() => setEditModalOpen(false)}
            aria-label="Fechar"
            className="w-8 h-8 rounded-full bg-[#F4F1EC] flex items-center justify-center text-[#111111] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveClient} className="space-y-3">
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
            disabled={busyAction !== null}
            className="w-full py-3 rounded-2xl bg-[#141519] hover:bg-zinc-800 text-white font-extrabold text-xs flex items-center justify-center gap-2 smooth-press cursor-pointer disabled:opacity-50"
          >
            {busyAction === "save-client" && (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            )}
            <span>Salvar Alterações</span>
          </button>
        </form>
      </AnimatedModal>

      <LoyaltyQrModal
        token={activeQrToken}
        onClose={() => setActiveQrToken(null)}
        onRedeemed={() => {
          loadClientData();
          showToast("Cliente escaneou o QR Code e preencheu o cartão!");
        }}
        onCanceled={() => {
          loadClientData();
          showToast("QR Code cancelado.");
        }}
      />
    </div>
  );
}

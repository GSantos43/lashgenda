"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Clock,
  ExternalLink,
  FileText,
  Gift,
  Loader2,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  QrCode,
  RotateCcw,
  Sparkles,
  User,
  X,
  XCircle,
} from "lucide-react";
import { AnimatedModal } from "@/components/AnimatedModal";
import { DatePicker } from "@/components/DatePicker";
import {
  LoyaltyQrModal,
  type LoyaltyTokenDTO,
} from "@/components/LoyaltyQrModal";
import { normalizeClientPhone } from "@/lib/loyalty";
import { useNavigationLoader } from "@/components/NavigationLoader";
import { ScrollArea } from "@/components/ScrollArea";
import {
  isActiveAppointmentStatus,
  normalizeAppointmentTime,
} from "@/lib/appointment-slot";
import {
  slotsForWeekday,
  weekdayForDate,
  type WeeklySlots,
} from "@/lib/schedule";
import { buildAppointmentReminderMessage } from "@/lib/whatsapp-message";
import {
  formatGeoapifyAddress,
  formatGeoapifyAreaSummary,
  isIncompleteCepQuery,
  parseFormattedGeoapifyAddress,
  searchAddressSuggestions,
  type GeoapifyAddressSuggestion,
  type GeoapifyVerifiedAddressBase,
} from "@/lib/geoapify-address";
import {
  calculateTotalWithRemoval,
  hasRemovalAddon,
  isRemovalServiceName,
  resolveRemovalAddon,
  roundCurrency,
  stripRemovalSuffix,
} from "@/lib/removal-addon";
import { readAdminCache, writeAdminCache } from "@/lib/admin-cache";

interface ServiceItem {
  id: number;
  name: string;
  price: number;
  duration: string;
  active: boolean;
}

interface AppointmentItem {
  id: number;
  serviceId: number | null;
  clientId?: number | null;
  serviceName: string;
  price: number;
  duration: string;
  date: string;
  time: string;
  clientName: string;
  clientPhone: string;
  clientAddress?: string;
  clientNotes: string;
  status: string;
  cancelReason: string;
  canceledBy: string;
  loyaltyFreeMaintenanceUsed?: boolean;
  loyaltyToken?: LoyaltyTokenDTO | null;
}

interface MatchedClientSummary {
  id: number;
  name: string;
  phone: string;
  loyaltyCurrentStamps: number;
  loyaltyStampsTotal: number;
  freeMaintenancesAvailable: number;
}

interface EditAppointmentForm {
  serviceId: string;
  price: string;
  date: string;
  time: string;
  clientName: string;
  clientPhone: string;
  clientAddress: string;
  clientNotes: string;
}

const MONTHS_PT = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

const WEEKDAYS_PT = [
  "Domingo",
  "Segunda",
  "Terça",
  "Quarta",
  "Quinta",
  "Sexta",
  "Sábado",
];

function formatFullDatePT(dateStr: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const day = String(d || 1).padStart(2, "0");
  const month = String(m || 1).padStart(2, "0");
  return `${WEEKDAYS_PT[dt.getDay()]}, ${day}/${month}`;
}

function formatPhoneBR(phone: string): string {
  const d = (phone || "").replace(/\D/g, "");
  if (d.length === 11) {
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  }
  if (d.length === 10) {
    return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  }
  return phone;
}

export default function AtendimentoDetailPage() {
  return (
    <Suspense fallback={<AtendimentoDetailFallback />}>
      <AtendimentoDetailContent />
    </Suspense>
  );
}

function AtendimentoDetailFallback() {
  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#111111] pb-16 font-sans">
      <div className="max-w-[440px] mx-auto min-h-screen bg-[#FAF8F5] animate-pulse" />
    </div>
  );
}

function AtendimentoDetailContent() {
  const router = useRouter();
  const { startNavigation, hasInAppHistory } = useNavigationLoader();
  const navigate = (href: string) => {
    startNavigation();
    router.push(href);
  };
  const params = useParams();
  const rawId = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const appointmentId = Number(rawId);

  const [loading, setLoading] = useState(true);
  const [appointment, setAppointment] = useState<AppointmentItem | null>(null);
  const [matchedClient, setMatchedClient] =
    useState<MatchedClientSummary | null>(null);
  const [activeQrToken, setActiveQrToken] = useState<LoyaltyTokenDTO | null>(
    null
  );
  const [allAppointments, setAllAppointments] = useState<AppointmentItem[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [studioSlots, setStudioSlots] = useState<{
    availableSlots: string[];
    weeklySlots: WeeklySlots;
  }>({ availableSlots: [], weeklySlots: {} });
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; isError?: boolean } | null>(null);
  const [confirmCancelModal, setConfirmCancelModal] = useState(false);
  const [confirmCompleteModal, setConfirmCompleteModal] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editForm, setEditForm] = useState<EditAppointmentForm>({
    serviceId: "",
    price: "",
    date: "",
    time: "",
    clientName: "",
    clientPhone: "",
    clientAddress: "",
    clientNotes: "",
  });
  const [editError, setEditError] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editIncludeRemoval, setEditIncludeRemoval] = useState(false);
  const [editAddressStreetQuery, setEditAddressStreetQuery] = useState("");
  const [editAddressNumber, setEditAddressNumber] = useState("");
  const [editAddressComplement, setEditAddressComplement] = useState("");
  const [editAddressVerifiedBase, setEditAddressVerifiedBase] =
    useState<GeoapifyVerifiedAddressBase | null>(null);
  const [editGeoSuggestions, setEditGeoSuggestions] = useState<
    GeoapifyAddressSuggestion[]
  >([]);
  const [editGeoSearchedQuery, setEditGeoSearchedQuery] = useState("");
  const [loadingEditGeo, setLoadingEditGeo] = useState(false);
  const [showEditGeoDropdown, setShowEditGeoDropdown] = useState(false);
  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(
    null
  );
  const [openingRideApp, setOpeningRideApp] = useState<"uber" | "99" | null>(
    null
  );
  const [rideMenuOpen, setRideMenuOpen] = useState(false);
  const rideMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        rideMenuRef.current &&
        !rideMenuRef.current.contains(e.target as Node)
      ) {
        setRideMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const showToast = (msg: string, isError = false) => {
    setToast({ text: msg, isError });
    setTimeout(() => setToast(null), 3500);
  };

  // Geocode clientAddress in background so Uber and 99 deep links have exact dropoff coordinates
  useEffect(() => {
    const addr = appointment?.clientAddress?.trim();
    if (!addr) {
      setCoords(null);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    async function resolveCoordinates(rawAddress: string) {
      try {
        const cleanAddress = rawAddress.replace(/\([^)]*\)/g, "").trim();
        const apiKey =
          process.env.NEXT_PUBLIC_GEOAPIFY_KEY ||
          "3b4d69632b19443ba05956f3a749ebdb";
        const url = `https://api.geoapify.com/v1/geocode/search?text=${encodeURIComponent(
          cleanAddress
        )}&lang=pt&filter=circle:-40.8442,-14.8619,35000&bias=proximity:-40.8442,-14.8619&limit=1&format=json&apiKey=${apiKey}`;

        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) return null;
        const data = await res.json();
        const first = Array.isArray(data?.results) ? data.results[0] : null;
        if (
          first &&
          typeof first.lat === "number" &&
          typeof first.lon === "number"
        ) {
          return { lat: first.lat, lon: first.lon };
        }
      } catch {
        // ignore abort or network error
      }
      return null;
    }

    resolveCoordinates(addr).then((found) => {
      if (!cancelled && found) {
        setCoords(found);
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [appointment?.clientAddress]);

  const handleOpenRideApp = async (provider: "uber" | "99") => {
    const addr = appointment?.clientAddress?.trim();
    if (!addr) return;

    setOpeningRideApp(provider);
    let resolved = coords;

    // Fallback instant lookup if user clicked before background geocode completed
    if (!resolved) {
      try {
        const cleanAddress = addr.replace(/\([^)]*\)/g, "").trim();
        const apiKey =
          process.env.NEXT_PUBLIC_GEOAPIFY_KEY ||
          "3b4d69632b19443ba05956f3a749ebdb";
        const url = `https://api.geoapify.com/v1/geocode/search?text=${encodeURIComponent(
          cleanAddress
        )}&lang=pt&filter=circle:-40.8442,-14.8619,35000&bias=proximity:-40.8442,-14.8619&limit=1&format=json&apiKey=${apiKey}`;
        const res = await fetch(url);
        if (res.ok) {
          const data = await res.json();
          const first = Array.isArray(data?.results) ? data.results[0] : null;
          if (
            first &&
            typeof first.lat === "number" &&
            typeof first.lon === "number"
          ) {
            resolved = { lat: first.lat, lon: first.lon };
            setCoords(resolved);
          }
        }
      } catch {
        // continue with text-only fallback
      }
    }

    const encodedAddr = encodeURIComponent(addr);
    const shortTitle = encodeURIComponent(addr.split(" - ")[0] || addr);

    if (provider === "uber") {
      try {
        if (navigator.clipboard) {
          await navigator.clipboard.writeText(addr);
        }
      } catch {
        // ignore clipboard permissions error
      }

      const isMobile = /Android|iPhone|iPad|iPod/i.test(
        navigator.userAgent || ""
      );

      if (isMobile) {
        // Direct native app scheme so mobile browsers open the Uber app directly with dropoff marked
        const nativeUberUrl = resolved
          ? `uber://?action=setPickup&pickup=my_location&dropoff[latitude]=${resolved.lat}&dropoff[longitude]=${resolved.lon}&dropoff[nickname]=${shortTitle}&dropoff[formatted_address]=${encodedAddr}`
          : `uber://?action=setPickup&pickup=my_location&dropoff[nickname]=${shortTitle}&dropoff[formatted_address]=${encodedAddr}`;

        window.location.href = nativeUberUrl;
        showToast("Abrindo app da Uber com endereço marcado...");
        setTimeout(() => setOpeningRideApp(null), 600);
        return;
      }

      // Desktop/Web fallback: use Uber mobile web JSON dropoff format
      const dropJson = encodeURIComponent(
        JSON.stringify({
          latitude: resolved?.lat,
          longitude: resolved?.lon,
          addressLine1: addr.split(" - ")[0] || addr,
          addressLine2: addr,
        })
      );
      const webUberUrl = `https://m.uber.com/go/home?drop[0]=${dropJson}`;
      window.open(webUberUrl, "_blank", "noopener,noreferrer");
      showToast("Abrindo Uber (endereço também copiado!)");
      setOpeningRideApp(null);
      return;
    }

    // 99 App: copy address to clipboard as helpful backup & trigger 99 deep link with dropoff coordinates and title
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(addr);
      }
    } catch {
      // ignore clipboard permissions error
    }

    const deepLink99 = resolved
      ? `taxis99://call?dropoff_latitude=${resolved.lat}&dropoff_longitude=${resolved.lon}&dropoff_title=${encodedAddr}&deep_link_product_id=316`
      : `taxis99://call?dropoff_title=${encodedAddr}&deep_link_product_id=316`;

    window.location.href = deepLink99;
    showToast("Abrindo 99 com endereço marcado...");
    setTimeout(() => setOpeningRideApp(null), 600);
  };

  const loadAppointment = async () => {
    try {
      const res = await fetch("/api/admin", { cache: "no-store" });
      if (res.status === 401) {
        navigate("/admin");
        return;
      }
      const data = await res.json();
      if (data.authenticated) {
        const list: AppointmentItem[] = data.appointments || [];
        const found = list.find((a) => Number(a.id) === appointmentId) || null;
        setAllAppointments(list);
        setServices(data.services || []);
        setStudioSlots({
          availableSlots: Array.isArray(data.config?.availableSlots)
            ? data.config.availableSlots
            : [],
          weeklySlots:
            data.config?.weeklySlots && typeof data.config.weeklySlots === "object"
              ? data.config.weeklySlots
              : {},
        });
        setAppointment(found);
        const clientsList: MatchedClientSummary[] = Array.isArray(data.clients)
          ? data.clients
          : [];
        if (found) {
          const normPhone = normalizeClientPhone(found.clientPhone);
          const clientMatch =
            clientsList.find(
              (c) => c.id === found.clientId || c.phone === normPhone
            ) || null;
          setMatchedClient(clientMatch);
        } else {
          setMatchedClient(null);
        }
      }
    } catch (err) {
      console.error("Erro ao carregar atendimento:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (appointmentId) {
      loadAppointment();
    } else {
      setLoading(false);
    }
  }, [appointmentId]);

  const formatBRL = (v: number) =>
    new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
    }).format(v || 0);

  const openWhatsAppClient = (phone: string, text: string) => {
    const clean = phone.replace(/\D/g, "");
    const full = clean.startsWith("55") ? clean : `55${clean}`;
    window.open(
      `https://api.whatsapp.com/send?phone=${full}&text=${encodeURIComponent(text)}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  const updateStatus = async (newStatus: string, cancelReason = "") => {
    if (!appointment) return;
    try {
      setBusyAction(newStatus);
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_appointment_status",
          id: appointment.id,
          status: newStatus,
          cancelReason,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        const nextCancelReason = newStatus === "cancelado" ? cancelReason : "";
        const nextToken: LoyaltyTokenDTO | null =
          newStatus === "concluido"
            ? (data.loyaltyToken as LoyaltyTokenDTO | null) ??
              appointment.loyaltyToken ??
              null
            : null;
        const updatedPatch = {
          status: newStatus,
          cancelReason: nextCancelReason,
          canceledBy: newStatus === "cancelado" ? "profissional" : "",
          loyaltyToken: nextToken,
        };
        setAppointment((prev) =>
          prev ? { ...prev, ...updatedPatch } : null
        );
        setAllAppointments((prev) =>
          prev.map((item) =>
            item.id === appointment.id ? { ...item, ...updatedPatch } : item
          )
        );
        const cachedAdmin = readAdminCache();
        if (cachedAdmin) {
          writeAdminCache({
            ...cachedAdmin,
            appointments: cachedAdmin.appointments.map((item) =>
              item.id === appointment.id ? { ...item, ...updatedPatch } : item
            ),
          });
        }
        setConfirmCancelModal(false);
        setConfirmCompleteModal(false);
        showToast(data.message || "Status atualizado!");
        if (
          newStatus === "concluido" &&
          data.loyaltyToken &&
          !data.loyaltyAlreadyRedeemed
        ) {
          setActiveQrToken(data.loyaltyToken as LoyaltyTokenDTO);
        }
      } else {
        showToast(
          data.error || "Não foi possível atualizar o status.",
          true
        );
      }
    } catch (err) {
      console.error(err);
      showToast("Erro de conexão ao atualizar o status.", true);
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenLoyaltyQr = async () => {
    if (!appointment) return;
    try {
      setBusyAction("loyalty-qr");
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate_loyalty_qr",
          appointmentId: appointment.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Não foi possível gerar o QR Code.", true);
        return;
      }
      if (data.loyaltyToken) {
        const token = data.loyaltyToken as LoyaltyTokenDTO;
        setAppointment((prev) =>
          prev ? { ...prev, loyaltyToken: token } : null
        );
        setActiveQrToken(token);
      }
    } catch {
      showToast("Erro de conexão ao gerar QR Code.", true);
    } finally {
      setBusyAction(null);
    }
  };

  const handleApplyFreeMaintenance = async () => {
    if (!appointment || !matchedClient) return;
    try {
      setBusyAction("free-maintenance");
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "redeem_free_maintenance",
          clientId: matchedClient.id,
          appointmentId: appointment.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(
          data.error || "Não foi possível aplicar o procedimento gratuito.",
          true
        );
        return;
      }
      await loadAppointment();
      showToast(
        data.message || "Procedimento Gratuito aplicado (R$ 0,00 no Caixa)!"
      );
    } catch {
      showToast("Erro de conexão ao aplicar procedimento gratuito.", true);
    } finally {
      setBusyAction(null);
    }
  };

  const openEditModal = () => {
    if (!appointment) return;
    const parsedAddress = parseFormattedGeoapifyAddress(
      appointment.clientAddress || ""
    );
    setEditAddressStreetQuery(parsedAddress.streetQuery);
    setEditAddressNumber(parsedAddress.number);
    setEditAddressComplement(parsedAddress.complement);
    setEditAddressVerifiedBase(parsedAddress.verifiedBase);
    setEditGeoSuggestions([]);
    setEditGeoSearchedQuery("");
    setLoadingEditGeo(false);
    setShowEditGeoDropdown(false);
    setEditForm({
      serviceId: appointment.serviceId ? String(appointment.serviceId) : "",
      price: String(appointment.price ?? 0),
      date: appointment.date,
      time: normalizeAppointmentTime(appointment.time) || appointment.time,
      clientName: appointment.clientName || "",
      clientPhone: appointment.clientPhone || "",
      clientAddress: appointment.clientAddress || "",
      clientNotes: appointment.clientNotes || "",
    });
    setEditIncludeRemoval(hasRemovalAddon(appointment.serviceName));
    setEditError("");
    setEditModalOpen(true);
  };

  const formattedEditAddress = formatGeoapifyAddress({
    verifiedBase: editAddressVerifiedBase,
    streetQuery: editAddressStreetQuery,
    number: editAddressNumber,
    complement: editAddressComplement,
  });

  const trimmedEditStreetQuery = editAddressStreetQuery.trim();
  const canSearchEditGeo = Boolean(
    editModalOpen &&
      trimmedEditStreetQuery.length >= 3 &&
      !(
        editAddressVerifiedBase &&
        trimmedEditStreetQuery ===
          (editAddressVerifiedBase.street || editAddressVerifiedBase.formatted)
      )
  );

  // Debounced address autocomplete for appointment edit modal (ViaCEP/BrasilAPI for CEPs + Geoapify for streets)
  useEffect(() => {
    if (!canSearchEditGeo) return;

    if (isIncompleteCepQuery(trimmedEditStreetQuery)) {
      setEditGeoSuggestions([]);
      setEditGeoSearchedQuery(trimmedEditStreetQuery);
      setLoadingEditGeo(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        setLoadingEditGeo(true);
        const mapped = await searchAddressSuggestions(trimmedEditStreetQuery, {
          apiKey: process.env.NEXT_PUBLIC_GEOAPIFY_KEY,
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setEditGeoSuggestions(mapped);
          setEditGeoSearchedQuery(trimmedEditStreetQuery);
        }
      } catch {
        // ignore abort errors
      } finally {
        if (!controller.signal.aborted) {
          setLoadingEditGeo(false);
        }
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [canSearchEditGeo, trimmedEditStreetQuery]);

  const normalizePhoneDigits = (raw: string) => {
    const digits = (raw || "").replace(/\D/g, "");
    if (digits.startsWith("55") && digits.length >= 12) {
      return digits.slice(2);
    }
    return digits;
  };

  const parsedEditPrice = (() => {
    const raw = editForm.price.trim().replace(",", ".");
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
  })();

  const normalizedEditTime = normalizeAppointmentTime(editForm.time);

  const editSlotConflict =
    appointment &&
    isActiveAppointmentStatus(appointment.status) &&
    editForm.date &&
    normalizedEditTime
      ? allAppointments.find(
          (item) =>
            item.id !== appointment.id &&
            item.date === editForm.date &&
            normalizeAppointmentTime(item.time) === normalizedEditTime &&
            isActiveAppointmentStatus(item.status)
        ) || null
      : null;

  const editWeekday = editForm.date ? weekdayForDate(editForm.date) : null;
  const suggestedSlotsForEditDate =
    editWeekday !== null
      ? slotsForWeekday(
          studioSlots.weeklySlots,
          editWeekday,
          studioSlots.availableSlots
        )
      : [];

  const occupiedTimesOnEditDate = new Set(
    allAppointments
      .filter(
        (item) =>
          appointment &&
          item.id !== appointment.id &&
          item.date === editForm.date &&
          isActiveAppointmentStatus(item.status)
      )
      .map((item) => normalizeAppointmentTime(item.time) || item.time)
  );

  const removalAddon = resolveRemovalAddon(services);
  const selectedAdminEditService = services.find(
    (s) => String(s.id) === String(editForm.serviceId)
  );
  const adminEditBaseServiceName = selectedAdminEditService
    ? selectedAdminEditService.name
    : stripRemovalSuffix(appointment?.serviceName);
  const isAdminEditServiceRemoval = isRemovalServiceName(
    adminEditBaseServiceName
  );
  const effectiveAdminEditIncludeRemoval =
    editIncludeRemoval && !isAdminEditServiceRemoval;

  const hasEditChanges = Boolean(
    appointment &&
      (String(appointment.serviceId ?? "") !== editForm.serviceId ||
        effectiveAdminEditIncludeRemoval !==
          hasRemovalAddon(appointment.serviceName) ||
        (parsedEditPrice !== null &&
          Math.abs(parsedEditPrice - appointment.price) > 0.001) ||
        editForm.date !== appointment.date ||
        (normalizedEditTime || editForm.time) !==
          (normalizeAppointmentTime(appointment.time) || appointment.time) ||
        editForm.clientName.trim() !== (appointment.clientName || "").trim() ||
        normalizePhoneDigits(editForm.clientPhone) !==
          normalizePhoneDigits(appointment.clientPhone || "") ||
        formattedEditAddress.trim() !==
          (appointment.clientAddress || "").trim() ||
        editForm.clientNotes.trim() !== (appointment.clientNotes || "").trim())
  );

  const canSaveEdit = Boolean(
    appointment &&
      !savingEdit &&
      hasEditChanges &&
      editForm.clientName.trim() &&
      editForm.date &&
      normalizedEditTime &&
      parsedEditPrice !== null &&
      !editSlotConflict
  );

  const handleSaveEdit = async () => {
    if (!appointment || !canSaveEdit) return;
    setSavingEdit(true);
    setEditError("");
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_appointment",
          id: appointment.id,
          serviceId: editForm.serviceId ? Number(editForm.serviceId) : null,
          price: parsedEditPrice,
          date: editForm.date,
          time: normalizedEditTime,
          clientName: editForm.clientName,
          clientPhone: editForm.clientPhone,
          clientAddress: formattedEditAddress,
          clientNotes: editForm.clientNotes,
          includeRemoval: effectiveAdminEditIncludeRemoval,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setEditError(
          data.error || "Não foi possível salvar as alterações do agendamento."
        );
        return;
      }
      if (data.appointment) {
        setAppointment(data.appointment);
        setAllAppointments((prev) =>
          prev.map((item) =>
            item.id === data.appointment.id ? data.appointment : item
          )
        );
        const cachedAdmin = readAdminCache();
        if (cachedAdmin) {
          writeAdminCache({
            ...cachedAdmin,
            appointments: cachedAdmin.appointments.map((item) =>
              item.id === data.appointment.id ? data.appointment : item
            ),
          });
        }
      }
      setEditModalOpen(false);
      showToast(data.message || "Agendamento atualizado com sucesso!");
    } catch (err) {
      console.error(err);
      setEditError("Erro de conexão ao salvar as alterações.");
    } finally {
      setSavingEdit(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FAF8F5] text-[#111111] pb-16 font-sans">
        <div className="max-w-[440px] mx-auto min-h-screen bg-[#FAF8F5] animate-pulse">
          {/* Header Skeleton */}
          <header className="sticky top-0 z-30 bg-[#FAF8F5]/95 px-5 pt-5 pb-4 border-b border-[#EFECE6] flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 -ml-1.5 rounded-full bg-[#E8E2D9]" />
              <div className="space-y-1.5">
                <div className="h-2.5 w-24 rounded bg-[#EDE8E0]" />
                <div className="h-5 w-44 rounded-lg bg-[#E8E2D9]" />
              </div>
            </div>
            <div className="h-7 w-20 rounded-full bg-[#EADCE0]/70" />
          </header>

          <main className="px-5 pt-5 space-y-4">
            {/* Highlight Card Skeleton */}
            <section className="p-5 rounded-[26px] bg-white shadow-[0_4px_20px_rgba(0,0,0,0.02)] space-y-4">
              <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#F2EFE9]">
                <div className="space-y-2 flex-1">
                  <div className="h-2.5 w-24 rounded bg-[#EDE8E0]" />
                  <div className="h-5 w-44 rounded-lg bg-[#E8E2D9]" />
                  <div className="h-3.5 w-36 rounded bg-[#F3EFEA]" />
                </div>
                <div className="space-y-2 text-right">
                  <div className="h-2.5 w-12 rounded bg-[#EDE8E0] ml-auto" />
                  <div className="h-6 w-20 rounded-lg bg-[#E8E2D9]" />
                </div>
              </div>

              <div className="space-y-3.5">
                {/* Data & Horário Skeleton */}
                <div className="flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-2xl bg-[#FAF8F5] border border-[#EFECE6] shrink-0" />
                  <div className="space-y-1.5 flex-1">
                    <div className="h-2.5 w-24 rounded bg-[#EDE8E0]" />
                    <div className="h-4 w-40 rounded bg-[#E8E2D9]" />
                  </div>
                </div>

                {/* Cliente Skeleton */}
                <div className="flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-2xl bg-[#FAF8F5] border border-[#EFECE6] shrink-0" />
                  <div className="space-y-1.5 flex-1">
                    <div className="h-2.5 w-16 rounded bg-[#EDE8E0]" />
                    <div className="h-4 w-36 rounded bg-[#E8E2D9]" />
                    <div className="h-3 w-28 rounded bg-[#F3EFEA]" />
                  </div>
                </div>

                {/* Endereço + Mapa Skeleton */}
                <div className="space-y-3">
                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-2xl bg-[#FAF8F5] border border-[#EFECE6] shrink-0" />
                    <div className="space-y-1.5 flex-1">
                      <div className="h-2.5 w-40 rounded bg-[#EDE8E0]" />
                      <div className="h-4 w-52 rounded bg-[#E8E2D9]" />
                    </div>
                  </div>
                  <div className="w-full h-44 rounded-2xl bg-[#F3EFEA] border border-[#EFECE6]" />
                </div>
              </div>
            </section>

            {/* Action Buttons Skeleton */}
            <div className="space-y-2.5">
              <div className="h-[52px] w-full rounded-[20px] bg-[#D8F3DC]/70" />
              <div className="h-[48px] w-full rounded-[20px] bg-white border border-[#EFECE6]" />
              <div className="grid grid-cols-2 gap-2.5">
                <div className="h-[52px] rounded-[20px] bg-[#E2DDD5]" />
                <div className="h-[52px] rounded-[20px] bg-[#F3EFEA]" />
              </div>
            </div>
          </main>
        </div>
      </div>
    );
  }

  if (!appointment) {
    return (
      <div className="min-h-screen bg-[#FAF8F5] text-[#111111] p-6 flex flex-col items-center justify-center text-center">
        <div className="w-full max-w-[380px] p-6 rounded-[26px] bg-white border border-[#EFECE6] space-y-4 shadow-xs">
          <h1 className="text-lg font-extrabold text-[#111111]">
            Atendimento não encontrado
          </h1>
          <p className="text-xs text-[#78716C]">
            Não encontramos nenhum agendamento com o código #{rawId}.
          </p>
          <button
            type="button"
            onClick={() => navigate("/admin")}
            className="w-full py-3.5 rounded-2xl bg-[#141519] text-white text-xs font-bold smooth-press cursor-pointer"
          >
            Voltar ao Painel Executivo
          </button>
        </div>
      </div>
    );
  }

  const isCompleted = appointment.status === "concluido";
  const isCanceled = appointment.status === "cancelado";

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#111111] pb-16 font-sans">
      {toast && (
        <div
          role={toast.isError ? "alert" : "status"}
          className={`fixed bottom-8 left-1/2 z-50 font-bold text-xs px-4 py-3 rounded-2xl shadow-xl flex items-center gap-2 max-w-[92vw] animate-toast ${
            toast.isError
              ? "bg-red-700 text-white"
              : "bg-[#0F1115] dark:bg-[#242220] dark:border dark:border-[#3A3531] text-white dark:text-[#F4F0EA] whitespace-nowrap w-max"
          }`}
        >
          {toast.isError ? (
            <AlertTriangle className="w-4 h-4 text-white shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      <div className="max-w-[440px] mx-auto min-h-screen bg-[#FAF8F5]">
        {/* Header */}
        <header className="sticky top-0 z-30 bg-[#FAF8F5]/95 backdrop-blur-md px-5 pt-5 pb-4 border-b border-[#EFECE6] flex items-center justify-between animate-card">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                const hasSameOriginHistory =
                  hasInAppHistory ||
                  (typeof window !== "undefined" &&
                    window.history.length > 1 &&
                    Boolean(document.referrer) &&
                    document.referrer.startsWith(window.location.origin));
                if (hasSameOriginHistory) {
                  startNavigation();
                  router.back();
                } else {
                  navigate("/admin");
                }
              }}
              aria-label="Voltar"
              className="w-9 h-9 -ml-1.5 rounded-full flex items-center justify-center text-[#111111] hover:bg-black/5 smooth-press cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5 stroke-[2.2]" />
            </button>
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-[0.1em] text-[#78716C]">
                ATENDIMENTO #{appointment.id}
              </span>
              <h1 className="text-[18px] font-extrabold text-[#111111] leading-tight">
                Dados do Agendamento
              </h1>
            </div>
          </div>

          {/* Status Pill + Quick Edit */}
          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider shrink-0 ${
                isCompleted
                  ? "bg-emerald-100 text-emerald-800"
                  : isCanceled
                  ? "bg-red-100 text-red-700"
                  : "bg-[#EADCE0] text-[#574147]"
              }`}
            >
              {isCompleted
                ? "Concluído"
                : isCanceled
                ? "Cancelado"
                : "Agendado"}
            </span>
            <button
              type="button"
              onClick={openEditModal}
              aria-label="Editar agendamento"
              title="Editar agendamento"
              className="w-9 h-9 rounded-full bg-white border border-[#EFECE6] hover:bg-[#F3EFEA] text-[#111111] flex items-center justify-center shadow-2xs smooth-press cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5 stroke-[2.2]" />
            </button>
          </div>
        </header>

        <main className="px-5 pt-5 space-y-4">
          {/* Cliente & Procedimento Highlight Card */}
          <section className="p-5 rounded-[26px] bg-white shadow-[0_4px_20px_rgba(0,0,0,0.03)] space-y-4 animate-card">
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#F2EFE9]">
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
                    PROCEDIMENTO
                  </span>
                  {appointment.loyaltyFreeMaintenanceUsed && (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#C5A880]/20 border border-[#C5A880]/50 text-[#9A7243] dark:text-[#E5CCA2] text-[10px] font-extrabold uppercase tracking-wider inline-flex items-center gap-1">
                      <Gift className="w-3 h-3" />
                      Cartão Fidelidade
                    </span>
                  )}
                </div>
                <h2 className="text-[18px] font-extrabold text-[#111111] leading-snug">
                  {appointment.serviceName}
                </h2>
              </div>

              <div className="text-right shrink-0">
                <span className="block text-[10px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
                  VALOR
                </span>
                {appointment.loyaltyFreeMaintenanceUsed &&
                appointment.price === 0 ? (
                  <span className="text-[18px] font-extrabold text-[#059669]">
                    GRÁTIS
                  </span>
                ) : (
                  <span className="text-[20px] font-extrabold text-[#111111]">
                    {formatBRL(appointment.price)}
                  </span>
                )}
              </div>
            </div>

            {/* Info Rows */}
            <div className="space-y-3.5">
              {/* Data & Horário */}
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-2xl bg-[#FAF8F5] border border-[#EFECE6] flex items-center justify-center shrink-0">
                  <Calendar className="w-4 h-4 text-[#111111]" />
                </div>
                <div>
                  <span className="block text-[10px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
                    DATA & HORÁRIO
                  </span>
                  <p className="text-sm font-extrabold text-[#111111] mt-0.5 leading-snug">
                    {formatFullDatePT(appointment.date)}{" "}
                    <span className="text-[#9D5C6D]">
                      - {appointment.time}h
                    </span>
                  </p>
                </div>
              </div>

              {/* Cliente */}
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-2xl bg-[#FAF8F5] border border-[#EFECE6] flex items-center justify-center shrink-0">
                  <User className="w-4 h-4 text-[#111111]" />
                </div>
                <div>
                  <span className="block text-[10px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
                    CLIENTE
                  </span>
                  <p className="text-sm font-extrabold text-[#111111] mt-0.5">
                    {appointment.clientName}
                  </p>
                  <p className="text-xs font-semibold text-[#78716C] flex items-center gap-1 mt-0.5">
                    <Phone className="w-3 h-3" />
                    <span>{formatPhoneBR(appointment.clientPhone)}</span>
                  </p>
                </div>
              </div>

              {/* Endereço Domicílio + Mapa Google Maps */}
              {appointment.clientAddress && (
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className="w-10 h-10 rounded-2xl bg-[#FAF8F5] border border-[#EFECE6] flex items-center justify-center shrink-0">
                        <MapPin className="w-4 h-4 text-[#111111]" />
                      </div>
                      <div className="min-w-0">
                        <span className="block text-[10px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
                          ENDEREÇO (ATENDIMENTO A DOMICÍLIO)
                        </span>
                        <p className="text-sm font-semibold text-[#111111] mt-0.5 leading-snug">
                          {appointment.clientAddress}
                        </p>
                      </div>
                    </div>

                    {/* Select Personalizado Uber / 99 no lugar de Abrir Rota */}
                    <div className="relative shrink-0" ref={rideMenuRef}>
                      <button
                        type="button"
                        onClick={() => setRideMenuOpen((prev) => !prev)}
                        className="px-3 py-2 rounded-xl bg-[#FAF8F5] hover:bg-[#F3EFEA] border border-[#EFECE6] text-[#111111] text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0 smooth-press cursor-pointer"
                      >
                        <span className="px-1.5 py-0.5 rounded bg-[#111111] dark:bg-[#0E0D0C] dark:border dark:border-[#36322E] text-white dark:text-[#F4F0EA] text-[9px] font-black tracking-tight">
                          Uber
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-[#FFB800] text-[#111111] dark:text-[#111111] text-[9px] font-black tracking-tight">
                          99
                        </span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 text-[#78716C] transition-transform duration-200 ${
                            rideMenuOpen ? "rotate-180" : ""
                          }`}
                        />
                      </button>

                      {rideMenuOpen && (
                        <div className="absolute right-0 mt-2 w-44 p-2 rounded-2xl bg-white border border-[#EFECE6] shadow-[0_12px_32px_rgba(0,0,0,0.12)] z-30 space-y-2 animate-card">
                          <button
                            type="button"
                            disabled={openingRideApp !== null}
                            onClick={() => {
                              setRideMenuOpen(false);
                              handleOpenRideApp("uber");
                            }}
                            className="w-full py-2.5 px-3 rounded-xl bg-[#111111] dark:bg-[#0E0D0C] hover:bg-zinc-800 dark:hover:bg-[#1E1C1B] dark:border dark:border-[#36322E] text-white dark:text-[#F4F0EA] font-bold text-xs flex items-center justify-center gap-2 shadow-2xs smooth-press cursor-pointer"
                          >
                            {openingRideApp === "uber" ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                            ) : (
                              <span className="px-1.5 py-0.5 rounded-md bg-white/15 text-[10px] font-black tracking-tight text-white">
                                Uber
                              </span>
                            )}
                            <span>Abrir na Uber</span>
                          </button>

                          <button
                            type="button"
                            disabled={openingRideApp !== null}
                            onClick={() => {
                              setRideMenuOpen(false);
                              handleOpenRideApp("99");
                            }}
                            className="w-full py-2.5 px-3 rounded-xl bg-[#FFB800] hover:bg-[#F2AE00] text-[#111111] dark:text-[#111111] font-extrabold text-xs flex items-center justify-center gap-2 shadow-2xs smooth-press cursor-pointer"
                          >
                            {openingRideApp === "99" ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#111111] dark:text-[#111111]" />
                            ) : (
                              <span className="px-1.5 py-0.5 rounded-md bg-[#111111] dark:bg-[#111111] text-[#FFB800] text-[10px] font-black tracking-tight">
                                99
                              </span>
                            )}
                            <span>Abrir no 99</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="w-full h-64 rounded-2xl overflow-hidden border border-[#EFECE6] bg-[#FAF8F5] shadow-2xs">
                    <iframe
                      title={`Mapa para ${appointment.clientAddress}`}
                      src={`https://maps.google.com/maps?q=${encodeURIComponent(
                        appointment.clientAddress
                      )}&t=&z=16&ie=UTF8&iwloc=&output=embed`}
                      width="100%"
                      height="100%"
                      style={{ border: 0 }}
                      loading="lazy"
                      referrerPolicy="no-referrer-when-downgrade"
                    />
                  </div>
                </div>
              )}

              {/* Observações */}
              {appointment.clientNotes && (
                <div className="flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-2xl bg-[#FAF8F5] border border-[#EFECE6] flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4 text-[#111111]" />
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
                      OBSERVAÇÕES / ALERGIAS
                    </span>
                    <p className="text-xs font-medium text-[#111111] mt-0.5 leading-relaxed">
                      {appointment.clientNotes}
                    </p>
                  </div>
                </div>
              )}

              {/* Motivo de cancelamento se cancelado */}
              {isCanceled && appointment.cancelReason && (
                <div className="p-3.5 rounded-2xl bg-red-50 border border-red-100 text-xs text-red-700 space-y-0.5">
                  <span className="font-extrabold uppercase text-[10px] block">
                    Motivo da Desmarcação
                  </span>
                  <p className="font-medium">{appointment.cancelReason}</p>
                </div>
              )}
            </div>
          </section>

          {/* Actions Section */}
          <section
            className="space-y-2.5 animate-card"
            style={{ animationDelay: "70ms" }}
          >
            {/* Loyalty Free Maintenance Banner / Badge */}
            {appointment.loyaltyFreeMaintenanceUsed ? (
              <div className="p-4 rounded-[20px] bg-[#ECFDF5] border border-[#A7F3D0] flex items-center gap-3 text-xs text-[#065F46]">
                <div className="w-9 h-9 rounded-xl bg-[#059669] text-white flex items-center justify-center shrink-0">
                  <Gift className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-extrabold">
                    Cortesia: Procedimento Gratuito Aplicado
                  </p>
                  <p className="text-[11px] text-[#047857]">
                    Valor zerado para R$ 0,00 no Caixa • não gera novo carimbo.
                  </p>
                </div>
              </div>
            ) : (
              matchedClient &&
              matchedClient.freeMaintenancesAvailable > 0 &&
              !isCanceled && (
                <div className="p-4 rounded-[20px] bg-[#ECFDF5] border border-[#A7F3D0] space-y-2.5">
                  <div className="flex items-center gap-2.5 text-xs text-[#065F46]">
                    <Gift className="w-4 h-4 shrink-0 text-[#059669]" />
                    <p className="font-extrabold">
                      Esta cliente tem {matchedClient.freeMaintenancesAvailable}{" "}
                      Procedimento Gratuito disponível!
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={handleApplyFreeMaintenance}
                    className="w-full py-2.5 px-4 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-extrabold text-xs flex items-center justify-center gap-2 smooth-press cursor-pointer disabled:opacity-50"
                  >
                    {busyAction === "free-maintenance" ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Gift className="w-3.5 h-3.5" />
                    )}
                    <span>Aplicar Procedimento Gratuito (R$ 0,00)</span>
                  </button>
                </div>
              )
            )}

            {/* Loyalty QR Code Action when already completed */}
            {isCompleted && !appointment.loyaltyFreeMaintenanceUsed && (
              appointment.loyaltyToken?.status === "resgatado" ? (
                <div className="p-3.5 rounded-[20px] bg-white border border-[#A7F3D0] flex items-center justify-center gap-2 text-xs font-extrabold text-[#059669]">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Carimbo Fidelidade resgatado pela cliente</span>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={handleOpenLoyaltyQr}
                  className="w-full py-4 px-5 rounded-[20px] bg-[#18181B] hover:bg-zinc-800 text-[#FAF7F2] border border-[#C5A880]/40 font-extrabold text-xs flex items-center justify-center gap-2 shadow-sm smooth-press cursor-pointer disabled:opacity-50"
                >
                  {busyAction === "loyalty-qr" ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#C5A880]" />
                  ) : (
                    <QrCode className="w-4 h-4 text-[#C5A880]" />
                  )}
                  <span>
                    {appointment.loyaltyToken?.status === "pendente"
                      ? "Mostrar QR Code Fidelidade"
                      : "Gerar QR Code Fidelidade"}
                  </span>
                </button>
              )
            )}

            {/* Primary Action: Concluir (swapped into top full-width slot) */}
            {!isCompleted ? (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => setConfirmCompleteModal(true)}
                className="w-full py-4 px-5 rounded-[20px] bg-[#141519] hover:bg-zinc-800 text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow-sm smooth-press cursor-pointer disabled:opacity-50"
              >
                {busyAction === "concluido" ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4 text-[#10B981] stroke-[2.5]" />
                )}
                <span>
                  {appointment.loyaltyFreeMaintenanceUsed
                    ? "Concluir Atendimento"
                    : "Concluir + QR Code"}
                </span>
              </button>
            ) : (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => updateStatus("agendado")}
                className="w-full py-3.5 px-5 rounded-[20px] bg-white border border-[#E5E0D8] hover:bg-[#F4F1EC] text-[#111111] font-extrabold text-xs flex items-center justify-center gap-2 shadow-2xs smooth-press cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Reabrir Horário</span>
              </button>
            )}

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={openEditModal}
              className="w-full py-3.5 px-5 rounded-[20px] bg-white border border-[#E5E0D8] hover:bg-[#F4F1EC] text-[#111111] font-extrabold text-xs flex items-center justify-center gap-2 shadow-2xs smooth-press cursor-pointer"
            >
              <Pencil className="w-4 h-4 stroke-[2.2]" />
              <span>Editar Agendamento</span>
            </button>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={!appointment.clientPhone?.replace(/\D/g, "")}
                onClick={() =>
                  openWhatsAppClient(
                    appointment.clientPhone,
                    buildAppointmentReminderMessage({
                      clientName: appointment.clientName,
                      serviceName: appointment.serviceName,
                      date: appointment.date,
                      time: appointment.time,
                    })
                  )
                }
                className="py-4 px-4 rounded-[20px] bg-[#059669] hover:bg-[#047857] text-[#D8F3DC] font-extrabold text-xs flex items-center justify-center gap-2 shadow-sm smooth-press cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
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
                <span>WhatsApp</span>
              </button>

              {!isCanceled ? (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => setConfirmCancelModal(true)}
                  className="py-4 px-4 rounded-[20px] bg-red-600 hover:bg-red-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm smooth-press cursor-pointer"
                >
                  <XCircle className="w-4 h-4 stroke-[2.2]" />
                  <span>Desmarcar</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => updateStatus("agendado")}
                  className="py-4 px-4 rounded-[20px] bg-white border border-[#E5E0D8] hover:bg-[#F4F1EC] text-[#111111] font-bold text-xs flex items-center justify-center gap-2 smooth-press cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Reativar Horário</span>
                </button>
              )}
            </div>
          </section>
        </main>
      </div>

      {/* Edit Appointment Modal */}
      <AnimatedModal
        open={editModalOpen}
        onClose={() => {
          if (!savingEdit) setEditModalOpen(false);
        }}
        roundedClass="rounded-[32px]"
        cardClassName="max-h-[88vh] flex flex-col"
      >
        <div className="flex items-start justify-between gap-3 shrink-0">
          <div>
            <h3 className="text-base font-extrabold text-[#111111]">
              Editar Agendamento
            </h3>
            <p className="text-xs text-[#78716C] mt-0.5">
              Altere procedimento, valor, horário ou dados do atendimento.
            </p>
          </div>
          <button
            type="button"
            disabled={savingEdit}
            onClick={() => setEditModalOpen(false)}
            aria-label="Fechar"
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#78716C] hover:bg-black/5 smooth-press cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <ScrollArea className="space-y-3 flex-1 min-h-0">
          <div>
            <label
              htmlFor="admin-edit-service"
              className="text-[10px] font-bold uppercase text-[#78716C] block mb-1"
            >
              Procedimento
            </label>
            <select
              id="admin-edit-service"
              disabled={savingEdit}
              value={editForm.serviceId}
              onChange={(e) => {
                const nextId = e.target.value;
                const found = services.find((s) => String(s.id) === nextId);
                const nextRemoval =
                  found && isRemovalServiceName(found.name)
                    ? false
                    : editIncludeRemoval;
                if (found && isRemovalServiceName(found.name)) {
                  setEditIncludeRemoval(false);
                }
                setEditForm((prev) => ({
                  ...prev,
                  serviceId: nextId,
                  price:
                    nextId === String(appointment.serviceId ?? "")
                      ? String(appointment.price ?? 0)
                      : found
                      ? String(
                          calculateTotalWithRemoval(
                            found.price,
                            nextRemoval,
                            removalAddon.price,
                            found.name
                          )
                        )
                      : String(appointment.price ?? 0),
                }));
                setEditError("");
              }}
              className="w-full bg-[#FAF8F5] border border-[#E5E0D8] rounded-xl p-3 text-xs font-bold text-[#111111]"
            >
              {!services.some((s) => s.id === appointment.serviceId) && (
                <option value="">
                  {stripRemovalSuffix(appointment.serviceName)} — {formatBRL(appointment.price)}{" "}
                  (atual)
                </option>
              )}
              {services
                .filter((s) => s.active || s.id === appointment.serviceId)
                .map((s) => (
                  <option key={s.id} value={String(s.id)}>
                    {s.name} — {formatBRL(s.price)}
                    {!s.active ? " (inativo)" : ""}
                    {appointment.serviceId === s.id ? " (atual)" : ""}
                  </option>
                ))}
            </select>
          </div>

          {!isAdminEditServiceRemoval && (
            <button
              type="button"
              role="switch"
              aria-checked={effectiveAdminEditIncludeRemoval}
              disabled={savingEdit}
              onClick={() => {
                const nextRemoval = !effectiveAdminEditIncludeRemoval;
                setEditIncludeRemoval(nextRemoval);
                setEditForm((prev) => {
                  const currentNumeric = Number(
                    prev.price.trim().replace(",", ".")
                  );
                  const baseVal = Number.isFinite(currentNumeric)
                    ? currentNumeric
                    : selectedAdminEditService?.price ?? appointment.price ?? 0;
                  const nextPrice = nextRemoval
                    ? roundCurrency(baseVal + removalAddon.price)
                    : Math.max(0, roundCurrency(baseVal - removalAddon.price));
                  return {
                    ...prev,
                    price: String(nextPrice),
                  };
                });
                setEditError("");
              }}
              className={`w-full px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-left transition-colors cursor-pointer disabled:opacity-50 ${
                effectiveAdminEditIncludeRemoval
                  ? "bg-[#FAF4F6] border-[#D8B8C2]"
                  : "bg-[#FAF8F5] border-[#E5E0D8]"
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-extrabold text-[#111111]">
                    Adicionar {removalAddon.name}
                  </span>
                  <span className="text-[11px] font-bold text-[#574147]">
                    (+ {formatBRL(removalAddon.price)})
                  </span>
                </div>
                <p className="text-[10px] font-medium text-[#78716C] mt-0.5">
                  Soma automaticamente no valor total
                </p>
              </div>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  effectiveAdminEditIncludeRemoval
                    ? "bg-[#141519]"
                    : "bg-[#D8D1C7]"
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${
                    effectiveAdminEditIncludeRemoval
                      ? "translate-x-[18px] dark:bg-[#141519]"
                      : "translate-x-[3px] dark:bg-[#F4F0EA]"
                  }`}
                />
              </span>
            </button>
          )}

          <div>
            <label
              htmlFor="admin-edit-price"
              className="text-[10px] font-bold uppercase text-[#78716C] block mb-1"
            >
              Valor (R$)
            </label>
            <input
              id="admin-edit-price"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              disabled={savingEdit}
              value={editForm.price}
              onChange={(e) => {
                setEditForm((prev) => ({ ...prev, price: e.target.value }));
                setEditError("");
              }}
              placeholder="Ex: 160.00"
              className="w-full bg-[#FAF8F5] border border-[#E5E0D8] rounded-xl p-3 text-xs font-bold text-[#111111]"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <span className="text-[10px] font-bold uppercase text-[#78716C] block mb-1">
                Data
              </span>
              <DatePicker
                variant="input"
                title="Data do Agendamento"
                value={editForm.date}
                onChange={(d) => {
                  setEditForm((prev) => ({ ...prev, date: d }));
                  setEditError("");
                }}
              />
            </div>
            <div>
              <label
                htmlFor="admin-edit-time"
                className="text-[10px] font-bold uppercase text-[#78716C] block mb-1"
              >
                Horário
              </label>
              <input
                id="admin-edit-time"
                type="time"
                disabled={savingEdit}
                value={editForm.time}
                onChange={(e) => {
                  setEditForm((prev) => ({ ...prev, time: e.target.value }));
                  setEditError("");
                }}
                className="w-full bg-[#FAF8F5] border border-[#E5E0D8] rounded-xl p-2.5 text-xs font-medium text-[#111111]"
              />
            </div>
          </div>

          {suggestedSlotsForEditDate.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold uppercase text-[#78716C] block">
                Horários da grade (atalho)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {suggestedSlotsForEditDate.map((slot) => {
                  const isSelected = normalizedEditTime === slot;
                  const isOccupied =
                    isActiveAppointmentStatus(appointment.status) &&
                    occupiedTimesOnEditDate.has(slot);
                  return (
                    <button
                      key={slot}
                      type="button"
                      disabled={savingEdit || isOccupied}
                      onClick={() => {
                        setEditForm((prev) => ({ ...prev, time: slot }));
                        setEditError("");
                      }}
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition smooth-press ${
                        isSelected
                          ? "bg-[#111111] text-white shadow-2xs cursor-pointer"
                          : isOccupied
                          ? "bg-[#F4F1EC] text-[#A8A29E] line-through opacity-60 cursor-not-allowed"
                          : "bg-[#FAF8F5] border border-[#E5E0D8] text-[#111111] hover:bg-[#EADCE0]/60 cursor-pointer"
                      }`}
                    >
                      {slot}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {editSlotConflict && (
            <p
              role="alert"
              className="text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2"
            >
              Já existe um agendamento ativo neste dia e horário (
              {editSlotConflict.clientName}). Escolha outro horário.
            </p>
          )}

          <div>
            <label
              htmlFor="admin-edit-client-name"
              className="text-[10px] font-bold uppercase text-[#78716C] block mb-1"
            >
              Nome da Cliente
            </label>
            <input
              id="admin-edit-client-name"
              type="text"
              disabled={savingEdit}
              value={editForm.clientName}
              onChange={(e) => {
                setEditForm((prev) => ({
                  ...prev,
                  clientName: e.target.value,
                }));
                setEditError("");
              }}
              placeholder="Ex: Maria Clara"
              className="w-full bg-[#FAF8F5] border border-[#E5E0D8] rounded-xl p-3 text-xs font-medium text-[#111111]"
            />
          </div>

          <div>
            <label
              htmlFor="admin-edit-client-phone"
              className="text-[10px] font-bold uppercase text-[#78716C] block mb-1"
            >
              WhatsApp com DDD
            </label>
            <input
              id="admin-edit-client-phone"
              type="tel"
              disabled={savingEdit}
              value={editForm.clientPhone}
              onChange={(e) => {
                setEditForm((prev) => ({
                  ...prev,
                  clientPhone: e.target.value,
                }));
                setEditError("");
              }}
              placeholder="Ex: 77988350460"
              className="w-full bg-[#FAF8F5] border border-[#E5E0D8] rounded-xl p-3 text-xs font-medium text-[#111111]"
            />
          </div>

          {/* ENDEREÇO PARA ATENDIMENTO A DOMICÍLIO (Geoapify Autocomplete + Número e Complemento) */}
          <div className="space-y-2.5">
            <div className="relative">
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="admin-edit-client-address"
                  className="text-[10px] font-bold uppercase text-[#78716C] block"
                >
                  Endereço (Atendimento a Domicílio)
                </label>
                {editAddressVerifiedBase ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-[#10B981]">
                    <Check className="w-3 h-3 stroke-[2.8]" />
                    <span>Localizado no Maps</span>
                  </span>
                ) : (
                  <span className="text-[10px] font-semibold text-[#A8A29E]">
                    Busca no mapa
                  </span>
                )}
              </div>

              <div className="w-full bg-[#FAF8F5] border border-[#E5E0D8] rounded-xl p-3 flex items-center gap-2">
                <MapPin
                  className={`w-4 h-4 shrink-0 transition-colors ${
                    editAddressVerifiedBase
                      ? "text-[#10B981]"
                      : "text-[#9CA3AF]"
                  }`}
                />
                <input
                  id="admin-edit-client-address"
                  type="text"
                  name="geoapify_edit_street_search"
                  autoComplete="new-password"
                  disabled={savingEdit}
                  value={editAddressStreetQuery}
                  onFocus={() => setShowEditGeoDropdown(true)}
                  onBlur={() => {
                    setTimeout(() => setShowEditGeoDropdown(false), 180);
                  }}
                  onChange={(e) => {
                    const nextValue = e.target.value;
                    setEditAddressStreetQuery(nextValue);
                    setEditAddressVerifiedBase(null);
                    if (nextValue.trim().length < 3) {
                      setEditGeoSuggestions([]);
                      setLoadingEditGeo(false);
                    }
                    setShowEditGeoDropdown(true);
                    setEditError("");
                  }}
                  placeholder="Digite a rua, avenida ou CEP..."
                  className="w-full bg-transparent text-xs font-medium text-[#111111] placeholder:text-[#A8A29E] focus:outline-none disabled:opacity-60"
                />
                {canSearchEditGeo && loadingEditGeo && (
                  <Loader2 className="w-3.5 h-3.5 text-[#78716C] animate-spin shrink-0" />
                )}
                {editAddressStreetQuery && !(canSearchEditGeo && loadingEditGeo) && !savingEdit && (
                  <button
                    type="button"
                    aria-label="Limpar endereço"
                    onClick={() => {
                      setEditAddressStreetQuery("");
                      setEditAddressNumber("");
                      setEditAddressComplement("");
                      setEditAddressVerifiedBase(null);
                      setEditGeoSuggestions([]);
                      setEditGeoSearchedQuery("");
                      setLoadingEditGeo(false);
                      setEditError("");
                    }}
                    className="w-5 h-5 rounded-full bg-[#EFECE6] hover:bg-[#E5E0D8] flex items-center justify-center text-[#78716C] shrink-0 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {editAddressVerifiedBase && (
                <p className="text-[11px] font-medium text-[#78716C] mt-1 pl-1 truncate">
                  {formatGeoapifyAreaSummary(editAddressVerifiedBase)}
                </p>
              )}

              {/* Dropdown de sugestões Geoapify */}
              {showEditGeoDropdown &&
                canSearchEditGeo &&
                (editGeoSuggestions.length > 0 ||
                  (!loadingEditGeo &&
                    editGeoSearchedQuery === trimmedEditStreetQuery)) && (
                  <ScrollArea
                    maxHeightClass="max-h-44"
                    className="mt-1.5 p-1.5 rounded-xl bg-white border border-[#E5E0D8] shadow-[0_8px_24px_rgba(0,0,0,0.08)] space-y-1"
                  >
                    {editGeoSuggestions.length === 0 ? (
                      <p className="text-[11px] text-[#78716C] py-2 px-2">
                        {isIncompleteCepQuery(trimmedEditStreetQuery)
                          ? "Digite os 8 dígitos do CEP para localizar o endereço exato."
                          : "Nenhum endereço encontrado. Tente digitar o nome da rua ou o CEP completo."}
                      </p>
                    ) : (
                      editGeoSuggestions.map((item) => (
                        <button
                          key={item.placeId}
                          type="button"
                          disabled={savingEdit}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            setEditAddressStreetQuery(
                              item.street || item.line1
                            );
                            if (
                              item.housenumber &&
                              !editAddressNumber.trim()
                            ) {
                              setEditAddressNumber(item.housenumber);
                            }
                            setEditAddressVerifiedBase({
                              street: item.street || item.line1,
                              suburb: item.suburb,
                              city: item.city,
                              state: item.state,
                              postcode: item.postcode,
                              formatted: item.formatted,
                            });
                            setEditGeoSuggestions([]);
                            setLoadingEditGeo(false);
                            setShowEditGeoDropdown(false);
                            setEditError("");
                          }}
                          className="w-full p-2.5 rounded-xl bg-[#FAF8F5] hover:bg-[#F3EFEA] text-left flex items-start gap-2.5 transition cursor-pointer"
                        >
                          <MapPin className="w-3.5 h-3.5 text-[#111111] shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-[#111111] truncate">
                              {item.line1}
                            </p>
                            {item.line2 && (
                              <p className="text-[11px] font-medium text-[#78716C] truncate">
                                {item.line2}
                              </p>
                            )}
                          </div>
                        </button>
                      ))
                    )}
                  </ScrollArea>
                )}
            </div>

            <div className="grid grid-cols-5 gap-2">
              <div className="col-span-2">
                <label
                  htmlFor="admin-edit-address-num"
                  className="text-[10px] font-bold uppercase text-[#78716C] block mb-1"
                >
                  Número
                </label>
                <input
                  id="admin-edit-address-num"
                  type="text"
                  autoComplete="off"
                  disabled={savingEdit}
                  value={editAddressNumber}
                  onChange={(e) => {
                    setEditAddressNumber(e.target.value);
                    setEditError("");
                  }}
                  placeholder="Ex: 120"
                  className="w-full bg-[#FAF8F5] border border-[#E5E0D8] rounded-xl p-3 text-xs font-medium text-[#111111]"
                />
              </div>
              <div className="col-span-3">
                <label
                  htmlFor="admin-edit-address-comp"
                  className="text-[10px] font-bold uppercase text-[#78716C] block mb-1"
                >
                  Complemento (Opcional)
                </label>
                <input
                  id="admin-edit-address-comp"
                  type="text"
                  autoComplete="off"
                  disabled={savingEdit}
                  value={editAddressComplement}
                  onChange={(e) => {
                    setEditAddressComplement(e.target.value);
                    setEditError("");
                  }}
                  placeholder="Casa, Apto, Ref..."
                  className="w-full bg-[#FAF8F5] border border-[#E5E0D8] rounded-xl p-3 text-xs font-medium text-[#111111]"
                />
              </div>
            </div>
          </div>

          <div>
            <label
              htmlFor="admin-edit-client-notes"
              className="text-[10px] font-bold uppercase text-[#78716C] block mb-1"
            >
              Observações / Alergias
            </label>
            <textarea
              id="admin-edit-client-notes"
              rows={3}
              disabled={savingEdit}
              value={editForm.clientNotes}
              onChange={(e) => {
                setEditForm((prev) => ({
                  ...prev,
                  clientNotes: e.target.value,
                }));
                setEditError("");
              }}
              placeholder="Anotações sobre alergias, preferências, curvatura..."
              className="w-full bg-[#FAF8F5] border border-[#E5E0D8] rounded-xl p-3 text-xs font-medium text-[#111111] resize-none"
            />
          </div>

          {editError && (
            <p
              role="alert"
              className="text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2"
            >
              {editError}
            </p>
          )}
        </ScrollArea>

        <div className="space-y-2 pt-2 border-t border-[#F2EFE9] shrink-0">
          <button
            type="button"
            disabled={!canSaveEdit}
            onClick={handleSaveEdit}
            className="w-full py-3.5 px-5 rounded-[18px] bg-[#141519] hover:bg-zinc-800 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md smooth-press cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {savingEdit ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Salvando...</span>
              </>
            ) : (
              <>
                <Check className="w-4 h-4 stroke-[2.5]" />
                <span>Salvar Alterações</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={savingEdit}
            onClick={() => setEditModalOpen(false)}
            className="w-full py-2 text-center text-xs font-semibold text-[#57534E] hover:text-[#111111] cursor-pointer disabled:opacity-50"
          >
            Cancelar
          </button>
        </div>
      </AnimatedModal>

      {/* Confirm Cancel Modal */}
      <AnimatedModal
        open={confirmCancelModal}
        onClose={() => setConfirmCancelModal(false)}
        roundedClass="rounded-[32px]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 text-red-600 stroke-[2.2]" />
            </div>
            <div>
              <h3 className="text-[17px] font-extrabold text-[#111111] leading-snug">
                Desmarcar Horário
              </h3>
              <p className="text-[12px] text-[#78716C] leading-snug mt-0.5">
                Confirme antes de desmarcar este atendimento
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setConfirmCancelModal(false)}
            aria-label="Fechar"
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#78716C] hover:bg-black/5 smooth-press cursor-pointer"
          >
            <X className="w-4 h-4 stroke-[2.2]" />
          </button>
        </div>

        <div className="p-5 rounded-[22px] bg-[#F4F1EC] border border-[#E8E2D9] space-y-4">
          <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-[#E5DFD5]">
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
                PROCEDIMENTO
              </span>
              <h4 className="text-[16px] font-extrabold text-[#111111] mt-0.5">
                {appointment.serviceName}
              </h4>
            </div>
            <span className="text-[17px] font-extrabold text-[#111111] shrink-0">
              {formatBRL(appointment.price)}
            </span>
          </div>

          <div className="space-y-3.5">
            <div className="flex items-center gap-3">
              <Calendar className="w-4 h-4 text-[#111111] shrink-0 stroke-[2]" />
              <div>
                <span className="block text-[9px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
                  DATA & HORÁRIO
                </span>
                <p className="text-[13px] font-semibold text-[#111111]">
                  {formatFullDatePT(appointment.date)} - {appointment.time}h
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <User className="w-4 h-4 text-[#111111] shrink-0 stroke-[2]" />
              <div>
                <span className="block text-[9px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
                  CLIENTE
                </span>
                <p className="text-[13px] font-semibold text-[#111111]">
                  {appointment.clientName} •{" "}
                  {formatPhoneBR(appointment.clientPhone)}
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            disabled={busyAction === "cancelado"}
            onClick={() =>
              updateStatus("cancelado", "Desmarcado na página do atendimento")
            }
            className="w-full py-4 px-5 rounded-[18px] bg-red-600 hover:bg-red-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md smooth-press cursor-pointer"
          >
            {busyAction === "cancelado" ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <XCircle className="w-4 h-4 stroke-[2.5]" />
            )}
            <span>Confirmar e Desmarcar</span>
          </button>

          <button
            type="button"
            onClick={() => setConfirmCancelModal(false)}
            className="w-full py-2 text-center text-xs font-semibold text-[#57534E] hover:text-[#111111] cursor-pointer"
          >
            Voltar sem desmarcar
          </button>
        </div>
      </AnimatedModal>

      {/* Confirm Complete Modal */}
      <AnimatedModal
        open={confirmCompleteModal}
        onClose={() => {
          if (busyAction !== "concluido") setConfirmCompleteModal(false);
        }}
        roundedClass="rounded-[32px]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#10B981]/15 text-[#059669] flex items-center justify-center shrink-0">
              {appointment.loyaltyFreeMaintenanceUsed ? (
                <CheckCircle2 className="w-5 h-5 stroke-[2.2]" />
              ) : (
                <QrCode className="w-5 h-5 stroke-[2.2]" />
              )}
            </div>
            <div>
              <h3 className="text-[17px] font-extrabold text-[#111111] leading-snug">
                {appointment.loyaltyFreeMaintenanceUsed
                  ? "Concluir atendimento?"
                  : "Concluir e gerar QR Code?"}
              </h3>
              <p className="text-xs text-[#78716C] mt-0.5">
                {appointment.loyaltyFreeMaintenanceUsed
                  ? "Cortesia do Cartão Fidelidade — será finalizado sem gerar novo QR Code."
                  : "O atendimento será concluído e o QR Code Fidelidade será gerado na tela."}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busyAction === "concluido"}
            onClick={() => setConfirmCompleteModal(false)}
            aria-label="Fechar"
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#78716C] hover:bg-black/5 smooth-press cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 rounded-[22px] bg-[#FAF8F5] border border-[#EFECE6] space-y-3">
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#E5DFD5]">
            <div>
              <span className="block text-[9px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
                PROCEDIMENTO
              </span>
              <h4 className="text-sm font-extrabold text-[#111111] mt-0.5">
                {appointment.serviceName}
              </h4>
            </div>
            <span
              className={`text-sm font-extrabold shrink-0 ${
                appointment.loyaltyFreeMaintenanceUsed &&
                appointment.price === 0
                  ? "text-[#059669]"
                  : "text-[#111111]"
              }`}
            >
              {appointment.loyaltyFreeMaintenanceUsed && appointment.price === 0
                ? "GRÁTIS 🎁"
                : formatBRL(appointment.price)}
            </span>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center gap-2.5">
              <Calendar className="w-4 h-4 text-[#111111] shrink-0 stroke-[2]" />
              <div>
                <span className="block text-[9px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
                  DATA & HORÁRIO
                </span>
                <p className="text-[13px] font-semibold text-[#111111]">
                  {formatFullDatePT(appointment.date)} às {appointment.time}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <User className="w-4 h-4 text-[#111111] shrink-0 stroke-[2]" />
              <div>
                <span className="block text-[9px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
                  CLIENTE
                </span>
                <p className="text-[13px] font-semibold text-[#111111]">
                  {appointment.clientName} •{" "}
                  {formatPhoneBR(appointment.clientPhone)}
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            disabled={busyAction === "concluido"}
            onClick={() => updateStatus("concluido")}
            className="w-full py-4 px-5 rounded-[18px] bg-[#141519] hover:bg-zinc-800 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md smooth-press cursor-pointer disabled:opacity-50"
          >
            {busyAction === "concluido" ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Check className="w-4 h-4 text-[#10B981] stroke-[2.5]" />
            )}
            <span>
              {appointment.loyaltyFreeMaintenanceUsed
                ? "Confirmar e Concluir"
                : "Confirmar e Gerar QR Code"}
            </span>
          </button>

          <button
            type="button"
            disabled={busyAction === "concluido"}
            onClick={() => setConfirmCompleteModal(false)}
            className="w-full py-2 text-center text-xs font-semibold text-[#57534E] hover:text-[#111111] cursor-pointer"
          >
            Voltar
          </button>
        </div>
      </AnimatedModal>

      <LoyaltyQrModal
        token={activeQrToken}
        onClose={() => setActiveQrToken(null)}
        onRedeemed={() => {
          loadAppointment();
          showToast("Cliente escaneou o QR Code e preencheu o cartão!");
        }}
        onCanceled={() => {
          loadAppointment();
          showToast("QR Code cancelado.");
        }}
      />
    </div>
  );
}

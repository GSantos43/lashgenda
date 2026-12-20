"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ChevronLeft,
  Calendar,
  Clock,
  CheckCircle2,
  Loader2,
  MessageCircle,
  User,
  AlertCircle,
  Search,
  XCircle,
  Pencil,
  Sunrise,
  Sun,
  Moon,
  IdCard,
  MessageSquare,
  PenLine,
  CalendarCheck,
  ArrowRight,
  X,
  ListChecks,
  Check,
  Smile,
  Sparkles,
  MapPin,
  Gift,
} from "lucide-react";
import { DatePicker } from "@/components/DatePicker";
import { AnimatedModal } from "@/components/AnimatedModal";
import { ScrollArea } from "@/components/ScrollArea";
import { LoyaltyCardVisual } from "@/components/LoyaltyCardVisual";
import { useNavigationLoader } from "@/components/NavigationLoader";
import { CLIENT_LOYALTY_PHONE_STORAGE_KEY } from "@/lib/loyalty";
import {
  isIncompleteCepQuery,
  searchAddressSuggestions,
} from "@/lib/geoapify-address";
import {
  buildEditableTimeOptions,
  hasAppointmentEditChanges,
} from "@/lib/appointment-edit";
import {
  getClosedWeekdays,
  isSameBookingData,
  normalizeBookingPayload,
  readBookingCache,
  writeBookingCache,
  type BookingCacheConfig,
} from "@/lib/booking-cache";
import { readHomeCache } from "@/lib/home-cache";
import {
  DEFAULT_REMOVAL_LABEL,
  DEFAULT_REMOVAL_PRICE,
  calculateTotalWithRemoval,
  formatServiceNameWithRemoval,
  hasRemovalAddon,
  isRemovalServiceName,
  roundCurrency,
  stripRemovalSuffix,
  type RemovalAddonInfo,
} from "@/lib/removal-addon";

type StudioConfig = BookingCacheConfig;

interface ServiceItem {
  id: number;
  name: string;
  category: string;
  description: string;
  price: number;
  duration: string;
  imageUrl: string;
}

interface SlotItem {
  time: string;
  available: boolean;
  reason: string;
}

interface ClientAppointment {
  id: number;
  serviceId?: number | null;
  serviceName: string;
  price: number;
  duration: string;
  date: string;
  time: string;
  clientName: string;
  clientPhone: string;
  clientAddress?: string;
  status: string;
  loyaltyFreeMaintenanceUsed?: boolean;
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

const WEEKDAYS_PT = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
];

const WEEKDAYS_SHORT_PT = [
  "Domingo",
  "Segunda",
  "Terça",
  "Quarta",
  "Quinta",
  "Sexta",
  "Sábado",
];

function getTodayBrazil(): string {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return fmt.format(now);
}

function parseDateParts(dateStr: string) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return {
      day: 22,
      monthIndex: 9,
      year: 2024,
      weekdayIndex: 2,
    };
  }
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return {
    day: d,
    monthIndex: (m || 1) - 1,
    year: y,
    weekdayIndex: dt.getDay(),
  };
}

function formatMonthYearUpper(dateStr: string): string {
  const { monthIndex, year } = parseDateParts(dateStr);
  return `${MONTHS_PT[monthIndex].toUpperCase()} ${year}`;
}

function formatLongDateChip(dateStr: string): string {
  const { day, monthIndex, weekdayIndex } = parseDateParts(dateStr);
  return `${day} de ${MONTHS_PT[monthIndex]} • ${WEEKDAYS_PT[weekdayIndex]}`;
}

function formatShortSubtitleDate(dateStr: string): string {
  const { day, monthIndex, weekdayIndex } = parseDateParts(dateStr);
  return `${WEEKDAYS_SHORT_PT[weekdayIndex]}, ${day} de ${MONTHS_SHORT_PT[monthIndex]}`;
}

function formatModalDateAndTime(dateStr: string, timeStr: string): string {
  const { day, monthIndex, weekdayIndex } = parseDateParts(dateStr);
  const dd = String(day).padStart(2, "0");
  const mm = String(monthIndex + 1).padStart(2, "0");
  return `${WEEKDAYS_SHORT_PT[weekdayIndex]}, ${dd}/${mm} - ${timeStr}h`;
}

function AgendarSkeleton() {
  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#111111] pb-12 font-sans">
      <div className="max-w-[440px] mx-auto min-h-screen bg-[#FAF8F5] relative animate-pulse">
        {/* Header + Stepper Skeleton */}
        <header className="sticky top-0 z-30 bg-[#FAF8F5]/95 border-b border-[#EFECE6]/80">
          <div className="px-5 pt-5 pb-3 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-[#E8E2D9]" />
              <div className="h-5 w-40 rounded-lg bg-[#E8E2D9]" />
            </div>
            <div className="w-10 h-10 rounded-full bg-[#E8E2D9]" />
          </div>

          <div className="px-5 pb-3.5 pt-1 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <div className="w-6 h-6 rounded-full bg-[#EADCE0]" />
              <div className="h-3.5 w-12 rounded bg-[#E8E2D9]" />
            </div>
            <div className="h-[2px] flex-1 bg-[#E8E2D9] rounded-full mx-1" />
            <div className="flex items-center gap-1.5">
              <div className="w-6 h-6 rounded-full bg-[#D6CFC5]" />
              <div className="h-3.5 w-16 rounded bg-[#E8E2D9]" />
            </div>
            <div className="h-[1.5px] flex-1 bg-[#E8E2D9] rounded-full mx-1" />
            <div className="flex items-center gap-1.5">
              <div className="w-6 h-6 rounded-full bg-[#E8E2D9]" />
              <div className="h-3.5 w-12 rounded bg-[#E8E2D9]" />
            </div>
          </div>
        </header>

        <main className="px-5 pt-3 space-y-6">
          {/* Chosen Procedure Card Skeleton */}
          <div className="p-4 rounded-[22px] bg-[#EADCE0]/70 flex items-center justify-between gap-3.5">
            <div className="flex items-center gap-3.5 flex-1">
              <div className="w-14 h-14 rounded-2xl bg-[#D8C5CA] shrink-0" />
              <div className="space-y-2 flex-1">
                <div className="h-2.5 w-28 rounded bg-[#C9B3B9]" />
                <div className="h-4 w-40 rounded bg-[#C9B3B9]" />
                <div className="h-3.5 w-20 rounded bg-[#C9B3B9]" />
              </div>
            </div>
            <div className="w-10 h-10 rounded-full bg-white/80 shrink-0" />
          </div>

          {/* Selecione o dia Skeleton */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="h-4 w-32 rounded-lg bg-[#E8E2D9]" />
              <div className="h-3 w-20 rounded bg-[#E8E2D9]" />
            </div>
            <div className="h-[52px] w-full rounded-[18px] bg-[#EDE8E0]" />
          </div>

          {/* Horários disponíveis Skeleton */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="h-4 w-40 rounded-lg bg-[#E8E2D9]" />
              <div className="h-3 w-24 rounded bg-[#E8E2D9]" />
            </div>
            <div className="p-4 rounded-[22px] bg-white space-y-3 shadow-[0_2px_12px_rgba(0,0,0,0.02)]">
              <div className="h-2.5 w-16 rounded bg-[#E8E2D9]" />
              <div className="grid grid-cols-4 gap-2.5">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-11 rounded-[14px] bg-[#F3EFEA]"
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Seus dados Skeleton */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="h-4 w-48 rounded-lg bg-[#E8E2D9]" />
              <div className="h-3 w-20 rounded bg-[#E8E2D9]" />
            </div>
            <div className="space-y-2.5">
              <div className="h-[66px] rounded-[20px] bg-white p-4 space-y-2">
                <div className="h-2.5 w-24 rounded bg-[#EDE8E0]" />
                <div className="h-4 w-44 rounded bg-[#F3EFEA]" />
              </div>
              <div className="h-[66px] rounded-[20px] bg-white p-4 space-y-2">
                <div className="h-2.5 w-36 rounded bg-[#EDE8E0]" />
                <div className="h-4 w-36 rounded bg-[#F3EFEA]" />
              </div>
              <div className="h-[66px] rounded-[20px] bg-white p-4 space-y-2">
                <div className="h-2.5 w-40 rounded bg-[#EDE8E0]" />
                <div className="h-4 w-52 rounded bg-[#F3EFEA]" />
              </div>
              <div className="grid grid-cols-5 gap-2.5">
                <div className="col-span-2 h-[66px] rounded-[20px] bg-white p-4 space-y-2">
                  <div className="h-2.5 w-14 rounded bg-[#EDE8E0]" />
                  <div className="h-4 w-12 rounded bg-[#F3EFEA]" />
                </div>
                <div className="col-span-3 h-[66px] rounded-[20px] bg-white p-4 space-y-2">
                  <div className="h-2.5 w-28 rounded bg-[#EDE8E0]" />
                  <div className="h-4 w-32 rounded bg-[#F3EFEA]" />
                </div>
              </div>
            </div>
          </div>

          {/* CTA Button Skeleton */}
          <div className="h-14 w-full rounded-[20px] bg-[#E2DDD5]" />
        </main>
      </div>
    </div>
  );
}
function formatPhoneMask(val: string): string {
  const digits = val.replace(/\D/g, "").slice(0, 11);
  if (digits.length === 0) return "";
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

function AgendarContent() {
  const router = useRouter();
  const { startNavigation, hasInAppHistory } = useNavigationLoader();
  const navigate = (href: string) => {
    startNavigation();
    router.push(href);
  };
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const dateInputRef = useRef<HTMLInputElement | null>(null);
  const [enterKey, setEnterKey] = useState(0);

  // Reset booking success and form state whenever entering /agendar (or returning via browser/router)
  const resetBookingState = () => {
    hasUserPickedServiceRef.current = false;
    setBookingSuccess(null);
    setShowReviewModal(false);
    setBookingError("");
    setSelectedServiceId(searchParams.get("serviceId") || "");
    setIncludeRemoval(false);
    setSelectedDate("");
    setSelectedTime("");
    setSlots([]);
    setIsFullDayBlocked(false);
    setBlockReason("");
    setClientName("");
    setClientPhone("");
    setClientAddress("");
    setAddressStreetQuery("");
    setAddressNumber("");
    setAddressComplement("");
    setAddressVerifiedBase(null);
    setGeoSuggestions([]);
    setShowGeoDropdown(false);
    setClientNotes("");
    setAvailableFreeProcedures(0);
    setUseFreeProcedure(false);
    if (rewardNotifyAutoHideTimerRef.current) {
      clearTimeout(rewardNotifyAutoHideTimerRef.current);
      rewardNotifyAutoHideTimerRef.current = null;
    }
    if (rewardNotifyExitTimerRef.current) {
      clearTimeout(rewardNotifyExitTimerRef.current);
      rewardNotifyExitTimerRef.current = null;
    }
    setRewardNotifyVisible(false);
    setRewardNotify(null);
    lastNotifiedRewardPhoneRef.current = "";
  };

  useEffect(() => {
    resetBookingState();
    setEnterKey((k) => k + 1);
  }, [pathname, searchParams]);

  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        resetBookingState();
      }
    };
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, []);

  const [loadingServices, setLoadingServices] = useState(true);
  const [servicesLoadError, setServicesLoadError] = useState("");
  const [servicesRetryTick, setServicesRetryTick] = useState(0);
  const hasUserPickedServiceRef = useRef(false);
  const [config, setConfig] = useState<StudioConfig | null>(null);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [fullDayBlockedDates, setFullDayBlockedDates] = useState<string[]>([]);
  const [removalAddon, setRemovalAddon] = useState<RemovalAddonInfo>({
    serviceId: null,
    name: DEFAULT_REMOVAL_LABEL,
    price: DEFAULT_REMOVAL_PRICE,
  });

  // Form states
  const [selectedServiceId, setSelectedServiceId] = useState<string>("");
  const [includeRemoval, setIncludeRemoval] = useState<boolean>(false);
  const [showServicePicker, setShowServicePicker] = useState<boolean>(false);
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [todayMinDate, setTodayMinDate] = useState<string>("");
  const [selectedTime, setSelectedTime] = useState<string>("");
  const [clientName, setClientName] = useState<string>("");
  const [clientPhone, setClientPhone] = useState<string>("");
  const [availableFreeProcedures, setAvailableFreeProcedures] =
    useState<number>(0);
  const [useFreeProcedure, setUseFreeProcedure] = useState<boolean>(false);
  const [rewardNotify, setRewardNotify] = useState<{
    firstName: string;
    available: number;
  } | null>(null);
  const [rewardNotifyVisible, setRewardNotifyVisible] =
    useState<boolean>(false);
  const rewardNotifyExitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const rewardNotifyAutoHideTimerRef = useRef<ReturnType<
    typeof setTimeout
  > | null>(null);
  const lastNotifiedRewardPhoneRef = useRef<string>("");
  const rewardSwitchRef = useRef<HTMLButtonElement | null>(null);
  const [clientAddress, setClientAddress] = useState<string>("");
  const [addressStreetQuery, setAddressStreetQuery] = useState<string>("");
  const [addressNumber, setAddressNumber] = useState<string>("");
  const [addressComplement, setAddressComplement] = useState<string>("");
  const [addressVerifiedBase, setAddressVerifiedBase] = useState<{
    street: string;
    suburb: string;
    city: string;
    state: string;
    postcode: string;
    formatted: string;
  } | null>(null);
  const [geoSuggestions, setGeoSuggestions] = useState<
    Array<{
      placeId: string;
      street: string;
      suburb: string;
      city: string;
      state: string;
      postcode: string;
      line1: string;
      line2: string;
      formatted: string;
      housenumber?: string;
    }>
  >([]);
  const [loadingGeo, setLoadingGeo] = useState<boolean>(false);
  const [showGeoDropdown, setShowGeoDropdown] = useState<boolean>(false);
  const [clientNotes, setClientNotes] = useState<string>("");

  // Slots loading state
  const slotsAbortRef = useRef<AbortController | null>(null);
  const [loadingSlots, setLoadingSlots] = useState<boolean>(false);
  const [slots, setSlots] = useState<SlotItem[]>([]);
  const [isFullDayBlocked, setIsFullDayBlocked] = useState<boolean>(false);
  const [blockReason, setBlockReason] = useState<string>("");

  // Review modal state (Figma node 1-2)
  const [showReviewModal, setShowReviewModal] = useState<boolean>(false);

  // Booking submission state
  const [submittingBooking, setSubmittingBooking] = useState<boolean>(false);
  const [bookingError, setBookingError] = useState<string>("");
  const [bookingSuccess, setBookingSuccess] =
    useState<ClientAppointment | null>(null);

  // Lookup / Cancel existing appointments modal state
  const [showLookupModal, setShowLookupModal] = useState<boolean>(false);
  const [lookupPhone, setLookupPhone] = useState<string>("");
  const [loadingLookup, setLoadingLookup] = useState<boolean>(false);
  const [lookupResults, setLookupResults] = useState<
    ClientAppointment[] | null
  >(null);
  const [lookupLoyalty, setLookupLoyalty] = useState<{
    clientName: string;
    phone: string;
    loyaltyStampsTotal: number;
    loyaltyCurrentStamps: number;
    freeMaintenancesAvailable: number;
    freeMaintenancesRedeemed: number;
  } | null>(null);
  const [lookupError, setLookupError] = useState<string>("");
  const [lookupFeedback, setLookupFeedback] = useState<string>("");
  const [cancelingId, setCancelingId] = useState<number | null>(null);
  const [togglingLookupRemovalId, setTogglingLookupRemovalId] = useState<
    number | null
  >(null);
  const [confirmCancelClientAppt, setConfirmCancelClientAppt] =
    useState<ClientAppointment | null>(null);
  const [editingAppointment, setEditingAppointment] = useState<ClientAppointment | null>(null);
  const [editServiceId, setEditServiceId] = useState("");
  const [editIncludeRemoval, setEditIncludeRemoval] = useState(false);
  const [editDate, setEditDate] = useState("");
  const [editTime, setEditTime] = useState("");
  const [editSlots, setEditSlots] = useState<SlotItem[]>([]);
  const [editLoading, setEditLoading] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState("");

  useEffect(() => {
    if (!editingAppointment || !editDate) return;
    const controller = new AbortController();
    fetch(`/api/slots?date=${encodeURIComponent(editDate)}`, { signal: controller.signal, cache: "no-store" })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Erro ao consultar horários.");
        setEditSlots(data.slots || []);
        setEditError(
          data.isFullDayBlocked && editDate !== editingAppointment.date
            ? data.blockReason
            : ""
        );
      })
      .catch((err) => { if (!controller.signal.aborted) setEditError(err.message || "Erro ao consultar horários."); })
      .finally(() => { if (!controller.signal.aborted) setEditLoading(false); });
    return () => controller.abort();
  }, [editingAppointment, editDate]);

  const editTimeOptions = editingAppointment
    ? buildEditableTimeOptions({
        editDate,
        appointmentDate: editingAppointment.date,
        appointmentTime: editingAppointment.time,
        slots: editSlots,
      })
    : [];

  const selectedEditService = services.find(
    (srv) => String(srv.id) === String(editServiceId)
  );
  const editBaseServiceName = selectedEditService
    ? selectedEditService.name
    : stripRemovalSuffix(editingAppointment?.serviceName);
  const isEditServiceRemoval = isRemovalServiceName(editBaseServiceName);
  const effectiveEditIncludeRemoval =
    editIncludeRemoval && !isEditServiceRemoval;

  const editPreviewTotalPrice = (() => {
    if (!editingAppointment) return null;
    if (selectedEditService) {
      return calculateTotalWithRemoval(
        selectedEditService.price,
        effectiveEditIncludeRemoval,
        removalAddon.price,
        selectedEditService.name
      );
    }
    const prevHadRemoval = hasRemovalAddon(editingAppointment.serviceName);
    const inferredBase = prevHadRemoval
      ? Math.max(0, roundCurrency(editingAppointment.price - removalAddon.price))
      : editingAppointment.price;
    return calculateTotalWithRemoval(
      inferredBase,
      effectiveEditIncludeRemoval,
      removalAddon.price,
      editBaseServiceName
    );
  })();

  const canSaveEdit = Boolean(
    editingAppointment &&
      !editLoading &&
      !editSaving &&
      hasAppointmentEditChanges({
        appointment: editingAppointment,
        editDate,
        editTime,
        editServiceId,
        editIncludeRemoval: effectiveEditIncludeRemoval,
      })
  );

  const openEditAppointment = (item: ClientAppointment) => {
    const matchedService = item.serviceId
      ? services.find((srv) => srv.id === item.serviceId)
      : undefined;
    setEditingAppointment(item);
    setEditServiceId(matchedService ? String(matchedService.id) : "");
    setEditIncludeRemoval(hasRemovalAddon(item.serviceName));
    setEditDate(item.date);
    setEditTime(item.time);
    setEditError("");
    setEditSlots([]);
    setEditLoading(true);
    setLookupFeedback("");
  };

  const saveReschedule = async () => {
    if (!editingAppointment || !editDate || !editTime || !canSaveEdit) return;
    setEditSaving(true);
    setEditError("");
    try {
      const payload: {
        id: number;
        clientPhone: string;
        date: string;
        time: string;
        serviceId?: number;
        includeRemoval: boolean;
      } = {
        id: editingAppointment.id,
        clientPhone: editingAppointment.clientPhone || lookupPhone,
        date: editDate,
        time: editTime,
        includeRemoval: effectiveEditIncludeRemoval,
      };
      if (editServiceId) {
        payload.serviceId = Number(editServiceId);
      }

      const res = await fetch("/api/appointments", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setEditError(data.error || "Não foi possível alterar o agendamento.");
        return;
      }
      setLookupResults(
        (prev) =>
          prev?.map((item) =>
            item.id === editingAppointment.id ? data.appointment : item
          ) || []
      );
      setEditingAppointment(null);
      setLookupFeedback("Agendamento atualizado com sucesso!");
      fetchSlotsForDate(selectedDate);
    } catch {
      setEditError("Não foi possível alterar o agendamento. Tente novamente.");
    } finally {
      setEditSaving(false);
    }
  };

  const handleToggleLookupRemoval = async (item: ClientAppointment) => {
    const baseName = stripRemovalSuffix(item.serviceName);
    if (isRemovalServiceName(baseName) || togglingLookupRemovalId !== null) {
      return;
    }

    const currentHasRemoval = hasRemovalAddon(item.serviceName);
    const nextIncludeRemoval = !currentHasRemoval;
    const optimisticPrice = nextIncludeRemoval
      ? roundCurrency(item.price + removalAddon.price)
      : Math.max(0, roundCurrency(item.price - removalAddon.price));
    const optimisticItem: ClientAppointment = {
      ...item,
      serviceName: formatServiceNameWithRemoval(baseName, nextIncludeRemoval),
      price: optimisticPrice,
    };

    setTogglingLookupRemovalId(item.id);
    setLookupError("");
    setLookupFeedback("");
    setLookupResults(
      (prev) =>
        prev?.map((entry) => (entry.id === item.id ? optimisticItem : entry)) ||
        []
    );

    try {
      const payload: {
        id: number;
        clientPhone: string;
        date: string;
        time: string;
        serviceId?: number;
        includeRemoval: boolean;
      } = {
        id: item.id,
        clientPhone: item.clientPhone || lookupPhone,
        date: item.date,
        time: item.time,
        includeRemoval: nextIncludeRemoval,
      };
      if (item.serviceId) {
        payload.serviceId = item.serviceId;
      }

      const res = await fetch("/api/appointments", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setLookupResults(
          (prev) =>
            prev?.map((entry) => (entry.id === item.id ? item : entry)) || []
        );
        setLookupError(
          data.error || "Não foi possível atualizar a opção de remoção."
        );
        return;
      }

      if (data.appointment) {
        setLookupResults(
          (prev) =>
            prev?.map((entry) =>
              entry.id === item.id ? data.appointment : entry
            ) || []
        );
      }
      setLookupFeedback(
        nextIncludeRemoval
          ? `${removalAddon.name} adicionada ao seu agendamento!`
          : `${removalAddon.name} removida do seu agendamento!`
      );
    } catch {
      setLookupResults(
        (prev) =>
          prev?.map((entry) => (entry.id === item.id ? item : entry)) || []
      );
      setLookupError("Erro de conexão ao atualizar a remoção. Tente novamente.");
    } finally {
      setTogglingLookupRemovalId(null);
    }
  };

  // Load initial studio & services data progressively (cache-first + lean background revalidation)
  useEffect(() => {
    const today = getTodayBrazil();
    setTodayMinDate(today);

    const querySrvId = searchParams.get("serviceId");
    if (searchParams.get("consultar") === "1") {
      setShowLookupModal(true);
    }

    const cachedBooking = readBookingCache();
    let hadCachedServices = false;

    if (cachedBooking) {
      hadCachedServices = cachedBooking.services.length > 0;
      setConfig(cachedBooking.config);
      setServices(cachedBooking.services);
      setFullDayBlockedDates(cachedBooking.fullDayBlockedDates);
      setRemovalAddon(cachedBooking.removalAddon);
      if (hadCachedServices) {
        setLoadingServices(false);
      }
      if (
        !hasUserPickedServiceRef.current &&
        querySrvId &&
        cachedBooking.services.some((s) => String(s.id) === querySrvId)
      ) {
        setSelectedServiceId(querySrvId);
      }
    } else {
      const cachedHome = readHomeCache();
      if (cachedHome) {
        setConfig({
          studioName: cachedHome.config.studioName,
          professionalName: cachedHome.config.professionalName,
          whatsapp: cachedHome.config.whatsapp,
          logoUrl: cachedHome.config.logoUrl,
          minAdvanceHours: 1,
          availableSlots: [],
          weeklySlots: {},
        });
      }
    }

    const controller = new AbortController();

    async function revalidateBookingData() {
      try {
        if (!hadCachedServices) {
          setLoadingServices(true);
        }
        setServicesLoadError("");

        const res = await fetch("/api/public?scope=booking", {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await res.json();
        if (controller.signal.aborted) return;

        if (!res.ok) {
          throw new Error(data?.error || "Erro ao carregar procedimentos.");
        }

        const normalized = normalizeBookingPayload(
          {
            config: data.config,
            services: data.services,
            fullDayBlockedDates: data.fullDayBlockedDates,
            removalAddon: data.removalAddon,
          },
          { preserveLargeDataImages: true }
        );

        if (normalized) {
          const changed =
            !cachedBooking ||
            !isSameBookingData(
              {
                config: cachedBooking.config,
                services: cachedBooking.services,
                fullDayBlockedDates: cachedBooking.fullDayBlockedDates,
                removalAddon: cachedBooking.removalAddon,
              },
              normalized
            );

          if (changed) {
            setConfig(normalized.config);
            setServices(normalized.services);
            setFullDayBlockedDates(normalized.fullDayBlockedDates);
            setRemovalAddon(normalized.removalAddon);
          }
          writeBookingCache(normalized);

          if (!hasUserPickedServiceRef.current) {
            if (
              querySrvId &&
              normalized.services.some((s) => String(s.id) === querySrvId)
            ) {
              setSelectedServiceId(querySrvId);
            } else if (!querySrvId) {
              setSelectedServiceId((prev) =>
                prev && normalized.services.some((s) => String(s.id) === prev)
                  ? prev
                  : ""
              );
            }
          }
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error("Erro ao carregar agenda:", err);
        if (!hadCachedServices) {
          setServicesLoadError("Não foi possível carregar os procedimentos.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingServices(false);
        }
      }
    }

    revalidateBookingData();
    return () => controller.abort();
  }, [searchParams, servicesRetryTick]);

  // Load slots whenever selectedDate changes
  const fetchSlotsForDate = async (dateStr: string) => {
    if (!dateStr) return;
    slotsAbortRef.current?.abort();
    const controller = new AbortController();
    slotsAbortRef.current = controller;
    try {
      setLoadingSlots(true);
      const res = await fetch(`/api/slots?date=${encodeURIComponent(dateStr)}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const data = await res.json();
      if (controller.signal.aborted) return;
      if (!res.ok) {
        setIsFullDayBlocked(true);
        setBlockReason(data.error || "Erro ao consultar horários disponíveis.");
        setSlots([]);
        setSelectedTime("");
        return;
      }
      setIsFullDayBlocked(Boolean(data.isFullDayBlocked));
      setBlockReason(data.blockReason || "");
      const loadedSlots: SlotItem[] = data.slots || [];
      setSlots(loadedSlots);

      setSelectedTime((prev) => {
        if (
          prev &&
          loadedSlots.some((s) => s.time === prev && s.available)
        ) {
          return prev;
        }
        const eleven = loadedSlots.find(
          (s) => s.time === "11:00" && s.available
        );
        if (eleven) return eleven.time;
        const firstAvail = loadedSlots.find((s) => s.available);
        return firstAvail ? firstAvail.time : "";
      });
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error("Erro ao buscar horários:", err);
      setIsFullDayBlocked(true);
      setBlockReason("Erro de conexão ao buscar horários. Tente novamente.");
      setSlots([]);
      setSelectedTime("");
    } finally {
      if (!controller.signal.aborted) {
        setLoadingSlots(false);
      }
    }
  };

  useEffect(() => {
    if (selectedDate) {
      fetchSlotsForDate(selectedDate);
    }
    return () => {
      slotsAbortRef.current?.abort();
    };
  }, [selectedDate]);

  const selectedService = services.find(
    (s) => String(s.id) === String(selectedServiceId)
  );
  const effectiveUseFreeProcedure =
    useFreeProcedure && availableFreeProcedures > 0;
  const isSelectedServiceRemoval = isRemovalServiceName(selectedService?.name);
  const effectiveIncludeRemoval = includeRemoval && !isSelectedServiceRemoval;
  const bookingGrossSubtotal = selectedService
    ? calculateTotalWithRemoval(
        selectedService.price,
        effectiveIncludeRemoval,
        removalAddon.price,
        selectedService.name
      )
    : 0;
  const loyaltyDiscountAmount =
    selectedService && effectiveUseFreeProcedure ? selectedService.price : 0;
  const bookingTotalPrice = selectedService
    ? calculateTotalWithRemoval(
        effectiveUseFreeProcedure ? 0 : selectedService.price,
        effectiveIncludeRemoval,
        removalAddon.price,
        selectedService.name
      )
    : 0;

  const formatBRL = (val: number) =>
    new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
    }).format(val || 0);

  const formatBRLShort = (val: number) => {
    const num = Number(val || 0);
    if (Number.isInteger(num)) {
      return `R$ ${num}`;
    }
    return formatBRL(num);
  };

  const phoneDigits = clientPhone.replace(/\D/g, "");

  // Keep clientAddress synchronized whenever verified street, number, or complement changes
  useEffect(() => {
    if (!addressVerifiedBase) {
      setClientAddress("");
      return;
    }
    const numPart = addressNumber.trim() || "S/N";
    const streetName =
      addressVerifiedBase.street || addressVerifiedBase.formatted;
    const areaParts = [
      addressVerifiedBase.suburb,
      addressVerifiedBase.city && addressVerifiedBase.state
        ? `${addressVerifiedBase.city} - ${addressVerifiedBase.state}`
        : addressVerifiedBase.city || addressVerifiedBase.state,
      addressVerifiedBase.postcode,
    ].filter(Boolean);

    let full = `${streetName}, ${numPart}`;
    if (areaParts.length > 0) {
      full += ` - ${areaParts.join(", ")}`;
    }
    if (addressComplement.trim()) {
      full += ` (${addressComplement.trim()})`;
    }
    setClientAddress(full);
  }, [addressVerifiedBase, addressNumber, addressComplement]);

  // Debounced address autocomplete (official Correios CEP via ViaCEP/BrasilAPI + Geoapify for streets)
  useEffect(() => {
    const q = addressStreetQuery.trim();
    if (
      addressVerifiedBase &&
      q === (addressVerifiedBase.street || addressVerifiedBase.formatted)
    ) {
      setGeoSuggestions([]);
      setLoadingGeo(false);
      return;
    }
    if (q.length < 3 || isIncompleteCepQuery(q)) {
      setGeoSuggestions([]);
      setLoadingGeo(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        setLoadingGeo(true);
        const mapped = await searchAddressSuggestions(q, {
          apiKey: process.env.NEXT_PUBLIC_GEOAPIFY_KEY,
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setGeoSuggestions(mapped);
        }
      } catch {
        // ignore abort errors
      } finally {
        if (!controller.signal.aborted) {
          setLoadingGeo(false);
        }
      }
    }, 280);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [addressStreetQuery, addressVerifiedBase]);

  const dismissRewardNotify = () => {
    if (rewardNotifyAutoHideTimerRef.current) {
      clearTimeout(rewardNotifyAutoHideTimerRef.current);
      rewardNotifyAutoHideTimerRef.current = null;
    }
    if (rewardNotifyExitTimerRef.current) {
      clearTimeout(rewardNotifyExitTimerRef.current);
      rewardNotifyExitTimerRef.current = null;
    }
    setRewardNotifyVisible(false);
    rewardNotifyExitTimerRef.current = setTimeout(() => {
      setRewardNotify(null);
      rewardNotifyExitTimerRef.current = null;
    }, 320);
  };

  const showRewardNotify = (payload: {
    firstName: string;
    available: number;
  }) => {
    if (rewardNotifyAutoHideTimerRef.current) {
      clearTimeout(rewardNotifyAutoHideTimerRef.current);
      rewardNotifyAutoHideTimerRef.current = null;
    }
    if (rewardNotifyExitTimerRef.current) {
      clearTimeout(rewardNotifyExitTimerRef.current);
      rewardNotifyExitTimerRef.current = null;
    }
    setRewardNotifyVisible(false);
    setRewardNotify(payload);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setRewardNotifyVisible(true);
      });
    });
    rewardNotifyAutoHideTimerRef.current = setTimeout(() => {
      dismissRewardNotify();
    }, 6500);
  };

  useEffect(() => {
    return () => {
      if (rewardNotifyAutoHideTimerRef.current) {
        clearTimeout(rewardNotifyAutoHideTimerRef.current);
      }
      if (rewardNotifyExitTimerRef.current) {
        clearTimeout(rewardNotifyExitTimerRef.current);
      }
    };
  }, []);

  // Check if client phone has an available Free Procedure on their loyalty card
  useEffect(() => {
    if (phoneDigits.length < 10 || phoneDigits.length > 11) {
      setAvailableFreeProcedures(0);
      setUseFreeProcedure(false);
      dismissRewardNotify();
      lastNotifiedRewardPhoneRef.current = "";
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/loyalty?phone=${encodeURIComponent(phoneDigits)}`,
          { cache: "no-store", signal: controller.signal }
        );
        if (!res.ok || controller.signal.aborted) return;
        const data = await res.json();
        if (controller.signal.aborted) return;

        const avail = Number(data?.card?.freeMaintenancesAvailable) || 0;
        setAvailableFreeProcedures(avail);
        if (avail > 0) {
          if (lastNotifiedRewardPhoneRef.current !== phoneDigits) {
            lastNotifiedRewardPhoneRef.current = phoneDigits;
            const rawName = String(data?.card?.clientName || "").trim();
            const firstName = rawName ? rawName.split(/\s+/)[0] : "";
            showRewardNotify({ firstName, available: avail });
          }
        } else {
          setUseFreeProcedure(false);
          dismissRewardNotify();
          lastNotifiedRewardPhoneRef.current = "";
        }
      } catch {
        // ignore abort or network error
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [phoneDigits]);

  const isFormReady = Boolean(
    selectedServiceId &&
      selectedDate &&
      selectedTime &&
      clientName.trim().length >= 2 &&
      phoneDigits.length >= 10 &&
      phoneDigits.length <= 11 &&
      addressVerifiedBase &&
      addressNumber.trim().length >= 1 &&
      clientAddress.trim().length >= 5
  );

  // Validate form and open "Conferir Agendamento" modal (Figma node 1-2)
  const handleOpenReviewModal = (e: React.FormEvent) => {
    e.preventDefault();
    setBookingError("");

    if (!selectedServiceId) {
      setBookingError("Selecione o procedimento desejado.");
      return;
    }
    if (!selectedDate || !selectedTime) {
      setBookingError("Selecione a data e um horário disponível.");
      return;
    }
    if (!clientName.trim() || clientName.trim().length < 2) {
      setBookingError("Informe seu nome completo para confirmação.");
      return;
    }
    const digits = clientPhone.replace(/\D/g, "");
    if (digits.length < 10 || digits.length > 11) {
      setBookingError("Informe seu WhatsApp com DDD (ex: (11) 98765-4321).");
      return;
    }
    if (!addressVerifiedBase) {
      setBookingError(
        "Digite sua rua ou CEP e selecione uma opção válida na lista de sugestões do mapa."
      );
      return;
    }
    if (!addressNumber.trim()) {
      setBookingError(
        "Informe o número do imóvel (ou digite S/N caso não possua número)."
      );
      return;
    }

    setShowReviewModal(true);
  };

  // Final booking submission inside the Review Modal
  const handleFinalConfirmBooking = async () => {
    setBookingError("");
    const digits = clientPhone.replace(/\D/g, "");

    try {
      setSubmittingBooking(true);
      const res = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serviceId: Number(selectedServiceId),
          includeRemoval: effectiveIncludeRemoval,
          date: selectedDate,
          time: selectedTime,
          clientName: clientName.trim(),
          clientPhone: digits,
          clientAddress: clientAddress.trim(),
          clientNotes: clientNotes.trim(),
          useFreeProcedure: effectiveUseFreeProcedure,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setShowReviewModal(false);
        setBookingError(
          data.error || "Não foi possível confirmar o agendamento."
        );
        fetchSlotsForDate(selectedDate);
        return;
      }

      setShowReviewModal(false);
      setBookingSuccess(data.appointment);
      fetchSlotsForDate(selectedDate);
    } catch (err) {
      console.error("Erro ao confirmar agendamento:", err);
      setShowReviewModal(false);
      setBookingError(
        "Erro de conexão ao confirmar agendamento. Tente novamente."
      );
    } finally {
      setSubmittingBooking(false);
    }
  };

  const handleLookupAppointments = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError("");
    setLookupFeedback("");
    const digits = lookupPhone.replace(/\D/g, "");
    if (digits.length < 10) {
      setLookupError("Digite seu WhatsApp com DDD para consultar.");
      return;
    }
    try {
      setLoadingLookup(true);
      const res = await fetch(`/api/appointments?phone=${digits}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        setLookupError(data.error || "Erro ao consultar agendamentos.");
        return;
      }
      setLookupResults(data.appointments || []);
      setLookupLoyalty(data.clientLoyalty || null);
      if (data.clientLoyalty?.phone) {
        try {
          window.localStorage.setItem(
            CLIENT_LOYALTY_PHONE_STORAGE_KEY,
            data.clientLoyalty.phone
          );
        } catch {
          // ignore storage errors
        }
      }
    } catch (err) {
      console.error(err);
      setLookupError("Não foi possível consultar agora.");
    } finally {
      setLoadingLookup(false);
    }
  };

  const handleCancelAppointment = async (appt: ClientAppointment) => {
    try {
      setCancelingId(appt.id);
      const res = await fetch("/api/appointments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: appt.id,
          clientPhone: appt.clientPhone || lookupPhone,
          cancelReason: "Desmarcado pela cliente na consulta online",
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setLookupResults((prev) =>
          prev ? prev.filter((item) => item.id !== appt.id) : []
        );
        if (data.loyaltyRefunded) {
          setLookupLoyalty((prev) =>
            prev
              ? {
                  ...prev,
                  freeMaintenancesAvailable: prev.freeMaintenancesAvailable + 1,
                  freeMaintenancesRedeemed: Math.max(
                    0,
                    prev.freeMaintenancesRedeemed - 1
                  ),
                }
              : prev
          );
        }
        setLookupFeedback(data.message || "Horário desmarcado com sucesso.");
        fetchSlotsForDate(selectedDate);
      } else {
        alert(data.error || "Erro ao desmarcar horário.");
      }
    } catch (err) {
      console.error(err);
      alert("Erro de conexão ao desmarcar horário. Tente novamente.");
    } finally {
      setCancelingId(null);
    }
  };

  const getWhatsAppConfirmationUrl = (appt: ClientAppointment) => {
    const rawPhone = (config?.whatsapp || "5577988350460").replace(/\D/g, "");
    const phone =
      !rawPhone || rawPhone === "11999999999" || rawPhone === "5511999999999"
        ? "5577988350460"
        : rawPhone;
    const fullPhone = phone.startsWith("55") ? phone : `55${phone}`;
    const fmtDate = appt.date.split("-").reverse().join("/");
    const addrLine = appt.clientAddress
      ? `\n📍 *Endereço (Domicílio):* ${appt.clientAddress}`
      : "";
    const msg = encodeURIComponent(
      `Olá ${config?.professionalName || ""}! ✨\nAcabei de agendar meu horário pelo site:\n\n💆‍♀️ *Procedimento:* ${appt.serviceName} (${formatBRL(appt.price)})\n📅 *Data:* ${fmtDate} às *${appt.time}*\n👩 *Cliente:* ${appt.clientName}${addrLine}`
    );
    return `https://api.whatsapp.com/send?phone=${fullPhone}&text=${msg}`;
  };

  // Group slots into MANHÃ (< 12:30), TARDE (12:30 - 17:59), NOITE (>= 18:00)
  const morningSlots = slots.filter((s) => {
    const [h, m] = s.time.split(":").map(Number);
    return h * 60 + m <= 12 * 60;
  });
  const afternoonSlots = slots.filter((s) => {
    const [h, m] = s.time.split(":").map(Number);
    const mins = h * 60 + m;
    return mins > 12 * 60 && mins < 18 * 60;
  });
  const eveningSlots = slots.filter((s) => {
    const [h, m] = s.time.split(":").map(Number);
    return h * 60 + m >= 18 * 60;
  });

  const openDatePicker = () => {
    const el = dateInputRef.current;
    if (!el) return;
    if (typeof el.showPicker === "function") {
      try {
        el.showPicker();
        return;
      } catch {
        // fallback to focus/click
      }
    }
    el.focus();
    el.click();
  };

  const isServicesPending = loadingServices && services.length === 0;
  const closedWeekdays = getClosedWeekdays(config?.weeklySlots);

  return (
    <div
      key={enterKey}
      className={`${
        bookingSuccess
          ? "h-dvh overflow-hidden"
          : "min-h-screen pb-12"
      } bg-[#FAF8F5] text-[#111111] font-sans`}
    >
      <div
        className={`max-w-[440px] mx-auto ${
          bookingSuccess
            ? "h-dvh overflow-hidden flex flex-col"
            : "min-h-screen"
        } bg-[#FAF8F5] relative`}
      >
        {/* TOP BLACK DROP-DOWN NOTIFICATION FOR AVAILABLE FREE PROCEDURE */}
        {rewardNotify && !bookingSuccess && (
          <div
            role="status"
            aria-live="polite"
            style={{ top: "calc(env(safe-area-inset-top, 0px) + 12px)" }}
            className="fixed inset-x-0 z-[90] flex justify-center px-3 pointer-events-none"
          >
            <div
              style={{
                transform: rewardNotifyVisible
                  ? "translate3d(0, 0, 0)"
                  : "translate3d(0, -140%, 0)",
                opacity: rewardNotifyVisible ? 1 : 0,
                transition: rewardNotifyVisible
                  ? "transform 380ms cubic-bezier(0.16, 1, 0.3, 1), opacity 280ms ease-out"
                  : "transform 300ms cubic-bezier(0.4, 0, 1, 1), opacity 240ms ease-in",
              }}
              className="pointer-events-auto w-full max-w-[416px] rounded-2xl bg-[#111111] text-[#FAF7F2] border border-[#C5A880]/45 px-3.5 py-3 shadow-[0_14px_36px_rgba(0,0,0,0.32)] flex items-center gap-3 will-change-transform"
            >
              <button
                type="button"
                onClick={() => {
                  setUseFreeProcedure(true);
                  dismissRewardNotify();
                  requestAnimationFrame(() => {
                    rewardSwitchRef.current?.scrollIntoView({
                      behavior: "smooth",
                      block: "center",
                    });
                  });
                }}
                className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
              >
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#F4DFB4] via-[#DFC086] to-[#C5A880] text-[#111111] flex items-center justify-center shrink-0">
                  <Gift className="w-4 h-4 stroke-[2.3]" />
                </div>
                <div className="min-w-0 leading-snug">
                  <p className="text-[13px] font-extrabold text-[#FAF7F2]">
                    {rewardNotify.firstName
                      ? `Olá, ${rewardNotify.firstName}.`
                      : "Olá!"}
                  </p>
                  <p className="text-xs font-semibold text-[#E5CCA2]">
                    Resgate seu procedimento gratuito
                  </p>
                </div>
              </button>
              <button
                type="button"
                onClick={dismissRewardNotify}
                aria-label="Fechar aviso"
                className="w-7 h-7 rounded-full hover:bg-white/10 text-[#FAF7F2]/60 hover:text-[#FAF7F2] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
        {/* TOP STICKY HEADER + STEPPER BAR (Figma Node 1-214) */}
        <header className="sticky top-0 z-30 bg-[#FAF8F5]/95 backdrop-blur-md border-b border-[#EFECE6]/80 animate-card">
          <div className="px-5 pt-5 pb-3 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  resetBookingState();
                  const canGoBack =
                    hasInAppHistory ||
                    (typeof window !== "undefined" &&
                      window.history.length > 1 &&
                      Boolean(document.referrer) &&
                      document.referrer.startsWith(window.location.origin));
                  if (canGoBack) {
                    startNavigation();
                    router.back();
                  } else {
                    navigate("/");
                  }
                }}
                aria-label="Voltar"
                className="w-8 h-8 -ml-1.5 rounded-full flex items-center justify-center text-[#111111] hover:bg-black/5 smooth-press cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5 stroke-[2.2]" />
              </button>

              <h1 className="text-[17px] font-bold tracking-tight text-[#111111]">
                Novo Agendamento
              </h1>
            </div>

            {/* Right Professional Avatar & Lookup trigger */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Consultar meus horários"
                onClick={() => setShowLookupModal(true)}
                className="w-10 h-10 rounded-full overflow-hidden border border-[#E6DFD5] shadow-sm shrink-0 smooth-press cursor-pointer"
              >
                <img
                  src={config?.logoUrl || "/isa.png"}
                  alt={config?.professionalName || "Profissional"}
                  className="w-full h-full object-cover"
                />
              </button>
            </div>
          </div>

          {/* STEPPER BAR: 1 Serviço --- 2 Data & Hora --- 3 Revisão */}
          {!bookingSuccess && (
            <div className="px-5 pb-3.5 pt-1 flex items-center justify-between gap-2 animate-card">
              {/* Step 1 */}
              <button
                type="button"
                onClick={() => setShowServicePicker(true)}
                className="flex items-center gap-1.5 shrink-0 group smooth-press cursor-pointer"
              >
                <span className="w-6 h-6 rounded-full bg-[#EADCE0] text-[#574147] text-[11px] font-bold flex items-center justify-center transition-transform group-hover:scale-105">
                  1
                </span>
                <span className="text-[12px] font-medium text-[#78716C] group-hover:text-[#111111] transition-colors">
                  Serviço
                </span>
              </button>

              {/* Line 1 -> 2 */}
              <div className="h-[2px] flex-1 bg-[#111111] rounded-full mx-1" />

              {/* Step 2 (Active) */}
              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center transition-all duration-300 ${
                    showReviewModal
                      ? "bg-[#EADCE0] text-[#574147]"
                      : "bg-[#09090B] text-white"
                  }`}
                >
                  2
                </span>
                <span
                  className={`text-[12px] font-bold transition-colors ${
                    showReviewModal ? "text-[#78716C]" : "text-[#111111]"
                  }`}
                >
                  Data & Hora
                </span>
              </div>

              {/* Line 2 -> 3 */}
              <div
                className={`h-[1.5px] flex-1 rounded-full mx-1 transition-colors duration-300 ${
                  showReviewModal ? "bg-[#111111]" : "bg-[#E5E0D8]"
                }`}
              />

              {/* Step 3 */}
              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center transition-all duration-300 ${
                    showReviewModal
                      ? "bg-[#09090B] text-white"
                      : "bg-[#EAE5DF] text-[#9CA3AF]"
                  }`}
                >
                  3
                </span>
                <span
                  className={`text-[12px] font-medium transition-colors ${
                    showReviewModal
                      ? "text-[#111111] font-bold"
                      : "text-[#9CA3AF]"
                  }`}
                >
                  Revisão
                </span>
              </div>
            </div>
          )}
        </header>

        <main
          className={`px-5 ${
            bookingSuccess
              ? "flex-1 flex flex-col justify-center pb-6 overflow-hidden"
              : "pt-2 space-y-6"
          }`}
        >
          {/* SUCCESS SCREEN IF BOOKING COMPLETED */}
          {bookingSuccess ? (
            <div className="p-6 rounded-[24px] bg-white border border-[#E5E0D8] space-y-5 text-center shadow-sm animate-modal">
              <div className="w-28 h-28 mx-auto flex items-center justify-center -my-2">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 512 512"
                  role="img"
                  aria-label="Confirmação concluída"
                  className="w-28 h-28"
                >
                  <g transform="translate(256 256)">
                    <g>
                      <animateTransform
                        attributeName="transform"
                        type="scale"
                        dur="1s"
                        values="0 0; 1.1 1.1; 1 1; 1 1"
                        keyTimes="0; .2; .3; 1"
                        calcMode="spline"
                        keySplines=".2 0 .33 1; .2 0 .33 1; 0 0 1 1"
                        fill="freeze"
                      />
                      <circle r="150" fill="#22c55e" />
                    </g>

                    <g opacity="0">
                      <animate
                        attributeName="opacity"
                        begin=".233s"
                        dur=".4s"
                        values=".7; 0"
                        keyTimes="0; 1"
                        calcMode="spline"
                        keySplines=".2 0 .33 1"
                        fill="freeze"
                      />
                      <animateTransform
                        attributeName="transform"
                        type="scale"
                        begin=".233s"
                        dur=".4s"
                        values="1 1; 1.5 1.5"
                        keyTimes="0; 1"
                        calcMode="spline"
                        keySplines=".2 0 .33 1"
                        fill="freeze"
                      />
                      <circle
                        r="150"
                        fill="none"
                        stroke="#22c55e"
                        strokeWidth="8"
                      />
                    </g>

                    <g>
                      <animateTransform
                        attributeName="transform"
                        type="scale"
                        dur="1s"
                        values="1 1; 1 1; 1.12 1.12; 1 1; 1 1"
                        keyTimes="0; .433; .533; .667; 1"
                        calcMode="spline"
                        keySplines="0 0 1 1; .2 0 .33 1; .2 0 .33 1; 0 0 1 1"
                        fill="freeze"
                      />
                      <path
                        d="M-72 4 L-22 54 L78 -50"
                        fill="none"
                        stroke="#fff"
                        strokeWidth="30"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeDasharray="240"
                        strokeDashoffset="240"
                      >
                        <animate
                          attributeName="stroke-dashoffset"
                          begin=".2s"
                          dur=".3s"
                          from="240"
                          to="0"
                          calcMode="spline"
                          keySplines=".2 0 .33 1"
                          fill="freeze"
                        />
                      </path>
                    </g>
                  </g>
                </svg>
              </div>
              <div className="space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-widest text-[#10B981]">
                  Reserva Confirmada
                </span>
                <h2 className="text-xl font-extrabold text-[#111111]">
                  Tudo certo,{" "}
                  {bookingSuccess.clientName.trim().split(/\s+/)[0]}!
                </h2>
                <p className="text-xs text-[#78716C]">
                  Seu horário já está reservado na agenda de{" "}
                  {config?.professionalName}.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-[#F4F1EC] text-left space-y-2.5 text-xs">
                {bookingSuccess.loyaltyFreeMaintenanceUsed && (
                  <div className="pb-2.5 border-b border-[#E5E0D8] flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#18181B] text-[#F4DFB4] text-[10px] font-extrabold uppercase tracking-[0.05em] whitespace-nowrap shrink-0">
                      <Gift className="w-3 h-3 shrink-0" />
                      <span>Cartão Fidelidade</span>
                    </span>
                    <span className="text-[11px] font-extrabold text-[#059669] whitespace-nowrap text-right">
                      Prêmio resgatado
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <span className="text-[#78716C]">Procedimento:</span>
                  <span className="font-bold text-[#111111] text-right">
                    {bookingSuccess.serviceName}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#78716C]">Valor:</span>
                  <span className="font-extrabold text-[#111111]">
                    {bookingSuccess.loyaltyFreeMaintenanceUsed &&
                    bookingSuccess.price === 0
                      ? "GRÁTIS 🎁"
                      : formatBRL(bookingSuccess.price)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#78716C]">Data e Horário:</span>
                  <span className="font-bold text-[#111111]">
                    {bookingSuccess.date.split("-").reverse().join("/")} às{" "}
                    {bookingSuccess.time}
                  </span>
                </div>
                {bookingSuccess.clientAddress && (
                  <div className="flex justify-between gap-3">
                    <span className="text-[#78716C] shrink-0">
                      Endereço (Domicílio):
                    </span>
                    <span className="font-bold text-[#111111] text-right">
                      {bookingSuccess.clientAddress}
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-2.5 pt-1">
                <a
                  href={getWhatsAppConfirmationUrl(bookingSuccess)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-4 px-5 rounded-[18px] bg-[#09090B] hover:bg-zinc-800 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md smooth-press"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="w-4 h-4"
                  >
                    <path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21" />
                    <path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1" />
                  </svg>
                  <span>Enviar Comprovante no WhatsApp</span>
                </a>

                <button
                  type="button"
                  onClick={() => {
                    resetBookingState();
                  }}
                  className="w-full py-3.5 px-4 rounded-[18px] bg-[#F3EFEA] text-[#111111] text-xs font-bold hover:bg-[#EAE4DC] smooth-press cursor-pointer"
                >
                  Fazer Outro Agendamento
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleOpenReviewModal} className="space-y-6">
              {/* CHOSEN PROCEDURE CARD (Blush Pink #EADCE0) */}
              <section
                className="space-y-2.5 animate-card"
                style={{ animationDelay: "30ms" }}
              >
                <div
                  onClick={() => {
                    if (servicesLoadError && services.length === 0) {
                      setServicesRetryTick((n) => n + 1);
                      return;
                    }
                    setShowServicePicker(true);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      if (servicesLoadError && services.length === 0) {
                        setServicesRetryTick((n) => n + 1);
                      } else {
                        setShowServicePicker(true);
                      }
                    }
                  }}
                  className="p-4 rounded-[22px] bg-[#EADCE0] flex items-center justify-between gap-3.5 shadow-[0_2px_10px_rgba(0,0,0,0.02)] cursor-pointer smooth-card"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className={`w-14 h-14 rounded-2xl overflow-hidden bg-[#D8C5CA] shrink-0 shadow-sm flex items-center justify-center ${
                        isServicesPending ? "animate-pulse" : ""
                      }`}
                    >
                      {selectedService ? (
                        selectedService.imageUrl ? (
                          <img
                            src={selectedService.imageUrl}
                            alt={selectedService.name || "Procedimento"}
                            decoding="async"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Sparkles className="w-5 h-5 text-[#574147]/70" />
                        )
                      ) : (
                        <Sparkles className="w-5 h-5 text-[#574147]/70" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <span className="block text-[10px] font-bold uppercase tracking-[0.08em] text-[#7D6B70]">
                        {selectedService ? "PROCEDIMENTO ESCOLHIDO" : "PROCEDIMENTO"}
                      </span>
                      <h2 className="text-[16px] font-extrabold text-[#111111] truncate leading-snug mt-0.5">
                        {selectedService?.name ||
                          (isServicesPending
                            ? searchParams.get("serviceId")
                              ? "Carregando procedimento..."
                              : "Carregando procedimentos..."
                            : servicesLoadError && services.length === 0
                            ? "Toque para recarregar"
                            : "Escolha o procedimento")}
                      </h2>
                      {selectedService ? (
                        <div className="flex items-center gap-2 flex-wrap mt-0.5">
                          {effectiveUseFreeProcedure ? (
                            <>
                              <span className="text-[12px] font-semibold text-[#7D6B70] line-through">
                                {formatBRL(selectedService.price)}
                              </span>
                              <span className="inline-flex items-center gap-1 rounded-full bg-[#18181B] px-2.5 py-0.5 text-[11px] font-extrabold text-[#F4DFB4]">
                                <Gift className="w-3 h-3" />
                                {bookingTotalPrice === 0
                                  ? "GRÁTIS"
                                  : formatBRL(bookingTotalPrice)}
                              </span>
                            </>
                          ) : (
                            <p className="text-[13px] font-bold text-[#111111]">
                              {formatBRL(bookingTotalPrice)}
                            </p>
                          )}
                          {effectiveIncludeRemoval && (
                            <span className="inline-flex items-center rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold text-[#574147]">
                              + {removalAddon.name}
                            </span>
                          )}
                        </div>
                      ) : servicesLoadError && services.length === 0 ? (
                        <p className="text-[11px] font-semibold text-[#7D6B70] truncate">
                          {servicesLoadError}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (servicesLoadError && services.length === 0) {
                        setServicesRetryTick((n) => n + 1);
                        return;
                      }
                      setShowServicePicker(true);
                    }}
                    aria-label={selectedService ? "Trocar procedimento" : "Escolher procedimento"}
                    className="w-10 h-10 rounded-full bg-white text-[#111111] flex items-center justify-center shrink-0 shadow-sm smooth-press cursor-pointer"
                  >
                    {isServicesPending ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#574147]" />
                    ) : (
                      <Pencil className="w-4 h-4 stroke-[2.2]" />
                    )}
                  </button>
                </div>

                {/* TOGGLE DE REMOÇÃO */}
                {!isSelectedServiceRemoval && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={effectiveIncludeRemoval}
                    onClick={() => setIncludeRemoval((prev) => !prev)}
                    className={`w-full px-4 py-3.5 rounded-[20px] border flex items-center justify-between gap-3 text-left transition-colors smooth-press cursor-pointer ${
                      effectiveIncludeRemoval
                        ? "bg-[#FAF4F6] border-[#D8B8C2] shadow-[0_2px_10px_rgba(0,0,0,0.03)]"
                        : "bg-white border-[#ECE7DF] hover:bg-[#FAF8F5] shadow-[0_2px_10px_rgba(0,0,0,0.02)]"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-extrabold text-[#111111]">
                          Adicionar {removalAddon.name}
                        </span>
                        <span
                          className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full ${
                            effectiveIncludeRemoval
                              ? "bg-[#141519] text-white"
                              : "bg-[#F3EFEA] text-[#574147]"
                          }`}
                        >
                          + {formatBRL(removalAddon.price)}
                        </span>
                      </div>
                      <p className="text-[11px] font-medium text-[#78716C] mt-0.5">
                        Retirada de extensão anterior antes do procedimento
                      </p>
                    </div>

                    <span
                      aria-hidden="true"
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 ${
                        effectiveIncludeRemoval
                          ? "bg-[#141519]"
                          : "bg-[#D8D1C7]"
                      }`}
                    >
                      <span
                        className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
                          effectiveIncludeRemoval
                            ? "translate-x-[22px]"
                            : "translate-x-[3px]"
                        }`}
                      />
                    </span>
                  </button>
                )}
              </section>

              {/* SELECIONE O DIA SECTION */}
              <section
                className="space-y-3 animate-card"
                style={{ animationDelay: "70ms" }}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-[18px] h-[18px] text-[#111111] stroke-[2.2]" />
                    <h2 className="text-[16px] font-extrabold text-[#111111] tracking-tight">
                      Selecione o dia
                    </h2>
                  </div>
                  {selectedDate && (
                    <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#78716C]">
                      {formatMonthYearUpper(selectedDate)}
                    </span>
                  )}
                </div>

                {/* Custom DatePicker Component (react-day-picker) */}
                <DatePicker
                  variant="banner"
                  title="Selecione o dia"
                  value={selectedDate}
                  minDate={todayMinDate}
                  disabledDates={fullDayBlockedDates}
                  disabledWeekdays={closedWeekdays}
                  label={
                    selectedDate
                      ? formatLongDateChip(selectedDate)
                      : "Escolher a data"
                  }
                  onChange={(d) => setSelectedDate(d)}
                />
              </section>

              {/* HORÁRIOS DISPONÍVEIS SECTION */}
              <section
                className="space-y-3 animate-card"
                style={{ animationDelay: "110ms" }}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Clock className="w-[18px] h-[18px] text-[#111111] stroke-[2.2]" />
                    <h2 className="text-[16px] font-extrabold text-[#111111] tracking-tight">
                      Horários disponíveis
                    </h2>
                  </div>
                  <span className="text-[12px] font-medium text-[#78716C]">
                    {selectedDate
                      ? formatShortSubtitleDate(selectedDate)
                      : "Escolha uma data"}
                  </span>
                </div>

                {!selectedDate ? (
                  <div className="p-6 rounded-[22px] bg-white text-center space-y-1 shadow-[0_2px_12px_rgba(0,0,0,0.02)]">
                    <p className="text-xs font-bold text-[#111111]">
                      Nenhuma data selecionada
                    </p>
                    <p className="text-[11px] text-[#78716C]">
                      Clique em <b>Escolher a data</b> acima para ver os horários disponíveis.
                    </p>
                  </div>
                ) : loadingSlots ? (
                  <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(0,0,0,0.02)] space-y-3 animate-pulse">
                    <div className="h-2.5 w-16 rounded bg-[#E8E2D9]" />
                    <div className="grid grid-cols-4 gap-2.5">
                      {Array.from({ length: 8 }).map((_, i) => (
                        <div
                          key={i}
                          className="h-11 rounded-[14px] bg-[#F3EFEA]"
                        />
                      ))}
                    </div>
                  </div>
                ) : isFullDayBlocked ? (
                  <div className="p-5 rounded-[22px] bg-white border border-red-200 text-center space-y-1 animate-expand">
                    <p className="text-xs font-bold text-red-600">
                      {blockReason || "Agenda fechada nesta data"}
                    </p>
                    <p className="text-[11px] text-[#78716C]">
                      Toque na data acima para escolher outro dia.
                    </p>
                  </div>
                ) : slots.length === 0 ? (
                  <div className="p-5 rounded-[22px] bg-white text-center animate-expand">
                    <p className="text-xs text-[#78716C]">
                      Nenhum horário cadastrado para este dia.
                    </p>
                  </div>
                ) : (
                  <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(0,0,0,0.02)] smooth-card animate-expand">
                    <div className="grid grid-cols-4 gap-2.5">
                      {slots.map((slot) => {
                        const isSelected = selectedTime === slot.time;
                        return (
                          <button
                            key={slot.time}
                            type="button"
                            disabled={!slot.available}
                            onClick={() => setSelectedTime(slot.time)}
                            className={`py-3 px-2 rounded-[14px] text-[13px] font-bold smooth-press flex items-center justify-center ${
                              !slot.available
                                ? "bg-[#F7F5F2] text-[#C8C3BC] line-through cursor-not-allowed"
                                : isSelected
                                ? "bg-[#09090B] text-white shadow-sm"
                                : "bg-[#F3EFEA] hover:bg-[#E9E4DD] text-[#111111] cursor-pointer"
                            }`}
                          >
                            {slot.time}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              {/* SEUS DADOS PARA CONFIRMAÇÃO SECTION */}
              <section
                className="space-y-3 animate-card"
                style={{ animationDelay: "150ms" }}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <User className="w-[18px] h-[18px] text-[#111111] stroke-[2.2]" />
                    <h2 className="text-[16px] font-extrabold text-[#111111] tracking-tight">
                      Seus dados para confirmação
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowLookupModal(true)}
                    className="text-[11px] font-bold text-[#78716C] hover:text-[#111111] underline cursor-pointer"
                  >
                    Meus horários
                  </button>
                </div>

                <div className="space-y-2.5">
                  {/* NOME COMPLETO */}
                  <div className="px-4 py-3.5 rounded-[20px] bg-white shadow-[0_2px_10px_rgba(0,0,0,0.02)] smooth-card">
                    <label
                      htmlFor="input-client-name"
                      className="block text-[10px] font-bold uppercase tracking-[0.08em] text-[#78716C] mb-1.5"
                    >
                      NOME COMPLETO
                    </label>
                    <div className="flex items-center gap-2.5">
                      <IdCard className="w-4 h-4 text-[#9CA3AF] shrink-0" />
                      <input
                        id="input-client-name"
                        type="text"
                        required
                        autoComplete="off"
                        value={clientName}
                        onChange={(e) => setClientName(e.target.value)}
                        placeholder="Mariana Silveira"
                        className="w-full bg-transparent text-[14px] font-medium text-[#111111] placeholder:text-[#C0B9B0] focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* WHATSAPP PARA LEMBRETE */}
                  <div className="px-4 py-3.5 rounded-[20px] bg-white shadow-[0_2px_10px_rgba(0,0,0,0.02)] smooth-card">
                    <label
                      htmlFor="input-client-phone"
                      className="block text-[10px] font-bold uppercase tracking-[0.08em] text-[#78716C] mb-1.5"
                    >
                      WHATSAPP PARA LEMBRETE
                    </label>
                    <div className="flex items-center gap-2.5">
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="w-4 h-4 text-[#9CA3AF] shrink-0"
                      >
                        <path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21" />
                        <path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1" />
                      </svg>
                      <input
                        id="input-client-phone"
                        type="tel"
                        inputMode="numeric"
                        required
                        autoComplete="off"
                        value={clientPhone}
                        onChange={(e) =>
                          setClientPhone(formatPhoneMask(e.target.value))
                        }
                        placeholder="(11) 98765-4321"
                        className="w-full bg-transparent text-[14px] font-medium text-[#111111] placeholder:text-[#C0B9B0] focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* OPÇÃO DE USAR PROCEDIMENTO GRATUITO (aparece logo após digitar o WhatsApp) */}
                  {availableFreeProcedures > 0 && (
                    <button
                      ref={rewardSwitchRef}
                      type="button"
                      role="switch"
                      aria-checked={effectiveUseFreeProcedure}
                      onClick={() => setUseFreeProcedure((prev) => !prev)}
                      className={`w-full p-4 rounded-[20px] border flex items-center justify-between gap-3 text-left transition-all smooth-press cursor-pointer animate-expand ${
                        effectiveUseFreeProcedure
                          ? "bg-[#18181B] border-[#C5A880] text-[#FAF7F2] shadow-md"
                          : "bg-white border-[#C5A880]/55 text-[#111111] hover:bg-[#FAF8F5] shadow-[0_2px_10px_rgba(0,0,0,0.03)]"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            effectiveUseFreeProcedure
                              ? "bg-gradient-to-br from-[#F4DFB4] via-[#DFC086] to-[#C5A880] text-[#111111]"
                              : "bg-[#FCEEEF] text-[#B48A5A]"
                          }`}
                        >
                          <Gift className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold">
                            Usar Procedimento Gratuito (
                            {availableFreeProcedures} disp.)
                          </p>
                          <p
                            className={`text-[11px] leading-snug mt-0.5 ${
                              effectiveUseFreeProcedure
                                ? "text-[#FAF7F2]/75"
                                : "text-[#78716C]"
                            }`}
                          >
                            {effectiveUseFreeProcedure
                              ? "Desconto de 100% aplicado no procedimento!"
                              : "Toque para resgatar seu prêmio do Cartão Fidelidade (R$ 0,00)."}
                          </p>
                        </div>
                      </div>
                      <div
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                          effectiveUseFreeProcedure
                            ? "bg-[#C5A880]"
                            : "bg-[#E5E0D8]"
                        }`}
                      >
                        <div
                          className={`w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                            effectiveUseFreeProcedure
                              ? "translate-x-5"
                              : "translate-x-0"
                          }`}
                        />
                      </div>
                    </button>
                  )}

                  {/* ENDEREÇO PARA ATENDIMENTO A DOMICÍLIO (Geoapify Autocomplete + Número) */}
                  <div className="space-y-2.5">
                    <div className="px-4 py-3.5 rounded-[20px] bg-white shadow-[0_2px_10px_rgba(0,0,0,0.02)] smooth-card relative">
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="input-client-address"
                          className="block text-[10px] font-bold uppercase tracking-[0.08em] text-[#78716C]"
                        >
                          RUA / ENDEREÇO (BUSCA NO MAPA)
                        </label>
                        {addressVerifiedBase ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-[#10B981]">
                            <Check className="w-3 h-3 stroke-[2.8]" />
                            <span>Localizado no Maps</span>
                          </span>
                        ) : (
                          <span className="text-[10px] font-semibold text-[#A8A29E]">
                            Selecione na lista
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2.5">
                        <MapPin
                          className={`w-4 h-4 shrink-0 transition-colors ${
                            addressVerifiedBase
                              ? "text-[#10B981]"
                              : "text-[#9CA3AF]"
                          }`}
                        />
                        <input
                          id="input-client-address"
                          type="text"
                          required
                          autoComplete="off"
                          value={addressStreetQuery}
                          onFocus={() => setShowGeoDropdown(true)}
                          onBlur={() => {
                            setTimeout(() => setShowGeoDropdown(false), 180);
                          }}
                          onChange={(e) => {
                            setAddressStreetQuery(e.target.value);
                            setAddressVerifiedBase(null);
                            setShowGeoDropdown(true);
                          }}
                          placeholder="Digite sua rua, avenida ou CEP..."
                          className="w-full bg-transparent text-[14px] font-medium text-[#111111] placeholder:text-[#C0B9B0] focus:outline-none"
                        />
                        {loadingGeo && (
                          <Loader2 className="w-4 h-4 text-[#78716C] animate-spin shrink-0" />
                        )}
                        {addressStreetQuery && !loadingGeo && (
                          <button
                            type="button"
                            aria-label="Limpar endereço"
                            onClick={() => {
                              setAddressStreetQuery("");
                              setAddressVerifiedBase(null);
                              setGeoSuggestions([]);
                            }}
                            className="w-5 h-5 rounded-full bg-[#F4F1EC] hover:bg-[#E5E0D8] flex items-center justify-center text-[#78716C] shrink-0 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>

                      {addressVerifiedBase && (
                        <p className="text-[11px] font-medium text-[#78716C] mt-1.5 pl-6 truncate">
                          {[
                            addressVerifiedBase.suburb,
                            addressVerifiedBase.city &&
                            addressVerifiedBase.state
                              ? `${addressVerifiedBase.city} - ${addressVerifiedBase.state}`
                              : addressVerifiedBase.city,
                            addressVerifiedBase.postcode,
                          ]
                            .filter(Boolean)
                            .join(", ")}
                        </p>
                      )}

                      {/* Dropdown de sugestões Geoapify */}
                      {showGeoDropdown &&
                        !addressVerifiedBase &&
                        (geoSuggestions.length > 0 ||
                          (addressStreetQuery.trim().length >= 3 &&
                            !loadingGeo)) && (
                          <ScrollArea
                            maxHeightClass="max-h-56"
                            className="mt-2.5 pt-2 border-t border-[#EFECE6] space-y-1"
                          >
                            {geoSuggestions.length === 0 ? (
                              <p className="text-[11px] text-[#78716C] py-2 px-1">
                                {isIncompleteCepQuery(addressStreetQuery)
                                  ? "Digite os 8 dígitos do CEP para localizar o endereço exato (ex: 45078-212)."
                                  : "Nenhum endereço encontrado. Tente digitar o nome da rua ou o CEP completo."}
                              </p>
                            ) : (
                              geoSuggestions.map((item) => (
                                <button
                                  key={item.placeId}
                                  type="button"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() => {
                                    setAddressStreetQuery(
                                      item.street || item.line1
                                    );
                                    if (
                                      item.housenumber &&
                                      !addressNumber.trim()
                                    ) {
                                      setAddressNumber(item.housenumber);
                                    }
                                    setAddressVerifiedBase({
                                      street: item.street || item.line1,
                                      suburb: item.suburb,
                                      city: item.city,
                                      state: item.state,
                                      postcode: item.postcode,
                                      formatted: item.formatted,
                                    });
                                    setShowGeoDropdown(false);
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

                    {/* NÚMERO E COMPLEMENTO */}
                    <div className="grid grid-cols-5 gap-2.5">
                      <div className="col-span-2 px-4 py-3.5 rounded-[20px] bg-white shadow-[0_2px_10px_rgba(0,0,0,0.02)] smooth-card">
                        <label
                          htmlFor="input-client-address-number"
                          className="block text-[10px] font-bold uppercase tracking-[0.08em] text-[#78716C] mb-1.5"
                        >
                          NÚMERO *
                        </label>
                        <input
                          id="input-client-address-number"
                          type="text"
                          required
                          autoComplete="off"
                          value={addressNumber}
                          onChange={(e) => setAddressNumber(e.target.value)}
                          placeholder="Ex: 120"
                          className="w-full bg-transparent text-[14px] font-medium text-[#111111] placeholder:text-[#C0B9B0] focus:outline-none"
                        />
                      </div>

                      <div className="col-span-3 px-4 py-3.5 rounded-[20px] bg-white shadow-[0_2px_10px_rgba(0,0,0,0.02)] smooth-card">
                        <label
                          htmlFor="input-client-address-comp"
                          className="block text-[10px] font-bold uppercase tracking-[0.08em] text-[#78716C] mb-1.5"
                        >
                          COMPLEMENTO (OPCIONAL)
                        </label>
                        <input
                          id="input-client-address-comp"
                          type="text"
                          autoComplete="off"
                          value={addressComplement}
                          onChange={(e) => setAddressComplement(e.target.value)}
                          placeholder="Casa, Apto, Referência..."
                          className="w-full bg-transparent text-[14px] font-medium text-[#111111] placeholder:text-[#C0B9B0] focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  {/* OBSERVAÇÕES OU ALERGIAS (OPCIONAL) */}
                  <div className="px-4 py-3.5 rounded-[20px] bg-white shadow-[0_2px_10px_rgba(0,0,0,0.02)] smooth-card">
                    <label
                      htmlFor="input-client-notes"
                      className="block text-[10px] font-bold uppercase tracking-[0.08em] text-[#78716C] mb-1.5"
                    >
                      OBSERVAÇÕES OU ALERGIAS (OPCIONAL)
                    </label>
                    <div className="flex items-start gap-2.5">
                      <PenLine className="w-4 h-4 text-[#9CA3AF] shrink-0 mt-0.5" />
                      <textarea
                        id="input-client-notes"
                        rows={2}
                        value={clientNotes}
                        onChange={(e) => setClientNotes(e.target.value)}
                        placeholder="Ex: Primeira vez fazendo extensão, sensibilidade leve a colas..."
                        className="w-full bg-transparent text-[13px] font-medium text-[#111111] placeholder:text-[#C0B9B0] focus:outline-none resize-none leading-relaxed"
                      />
                    </div>
                  </div>
                </div>
              </section>

              {/* SUBTOTAL DO AGENDAMENTO */}
              {selectedService && (
                <div className="p-4 rounded-[20px] bg-white border border-[#EFECE6] shadow-[0_2px_10px_rgba(0,0,0,0.02)] space-y-2 animate-card">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="font-medium text-[#78716C] truncate">
                      {selectedService.name}
                    </span>
                    <span
                      className={`font-bold shrink-0 ${
                        effectiveUseFreeProcedure
                          ? "text-[#A8A29E] line-through"
                          : "text-[#111111]"
                      }`}
                    >
                      {formatBRL(selectedService.price)}
                    </span>
                  </div>

                  {effectiveIncludeRemoval && (
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="font-medium text-[#78716C]">
                        + {removalAddon.name}
                      </span>
                      <span className="font-bold text-[#111111] shrink-0">
                        {formatBRL(removalAddon.price)}
                      </span>
                    </div>
                  )}

                  {effectiveUseFreeProcedure && (
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="font-bold text-[#059669] inline-flex items-center gap-1.5">
                        <Gift className="w-3.5 h-3.5 shrink-0" />
                        <span>Procedimento Gratuito (Fidelidade)</span>
                      </span>
                      <span className="font-extrabold text-[#059669] shrink-0">
                        - {formatBRL(loyaltyDiscountAmount)}
                      </span>
                    </div>
                  )}

                  <div className="pt-2 border-t border-[#EFECE6] flex items-center justify-between gap-3">
                    <span className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-[#78716C]">
                      Subtotal
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      {effectiveUseFreeProcedure &&
                        bookingGrossSubtotal > bookingTotalPrice && (
                          <span className="text-xs font-semibold text-[#A8A29E] line-through">
                            {formatBRL(bookingGrossSubtotal)}
                          </span>
                        )}
                      {effectiveUseFreeProcedure && bookingTotalPrice === 0 ? (
                        <span className="inline-flex items-center gap-1.5 text-[15px] font-extrabold text-[#059669]">
                          <span>R$ 0,00</span>
                          <span className="px-2 py-0.5 rounded-full bg-[#DCFCE7] text-[#047857] text-[10px] font-black uppercase tracking-wider">
                            GRÁTIS
                          </span>
                        </span>
                      ) : (
                        <span className="text-[16px] font-extrabold text-[#111111]">
                          {formatBRL(bookingTotalPrice)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {bookingError && (
                <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 flex items-center gap-2.5 text-xs text-red-700 font-semibold animate-expand">
                  <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                  <span>{bookingError}</span>
                </div>
              )}

              {/* BOTTOM CTA BAR (Figma Node 1-214) */}
              <div
                className="pt-1 pb-4 animate-card"
                style={{ animationDelay: "190ms" }}
              >
                <button
                  type="submit"
                  disabled={submittingBooking || loadingSlots}
                  className={`w-full py-4 px-5 rounded-[20px] text-white flex items-center justify-between transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] smooth-press disabled:opacity-60 cursor-pointer ${
                    isFormReady
                      ? "bg-[#10B981] hover:bg-[#059669] shadow-[0_10px_24px_rgba(16,185,129,0.28)]"
                      : "bg-[#09090B] hover:bg-zinc-800 shadow-[0_10px_24px_rgba(0,0,0,0.14)]"
                  }`}
                >
                  <span className="flex items-center gap-2.5 text-[14px] font-bold">
                    {effectiveUseFreeProcedure ? (
                      <Gift className="w-5 h-5 text-white stroke-[2]" />
                    ) : (
                      <CalendarCheck className="w-5 h-5 text-white stroke-[2]" />
                    )}
                    <span>
                      {effectiveUseFreeProcedure
                        ? "Confirmar Resgate Grátis"
                        : "Confirmar Agendamento"}
                    </span>
                  </span>

                  <span className="flex items-center gap-1.5 text-[16px] font-extrabold">
                    {selectedService && (
                      <span>
                        {effectiveUseFreeProcedure && bookingTotalPrice === 0
                          ? "GRÁTIS"
                          : formatBRLShort(bookingTotalPrice)}
                      </span>
                    )}
                    <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                  </span>
                </button>
              </div>
            </form>
          )}
        </main>
      </div>

      {/* ==================== MODAL: TROCAR PROCEDIMENTO ==================== */}
      <AnimatedModal
        open={showServicePicker}
        onClose={() => setShowServicePicker(false)}
        roundedClass="rounded-[32px]"
        cardClassName={
          services.length >= 8 ? "h-[90vh] max-h-[90vh] flex flex-col" : ""
        }
      >
            <div className="flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-[17px] font-extrabold text-[#111111]">
                  Escolher Procedimento
                </h3>
                <p className="text-xs text-[#78716C]">
                  Selecione o procedimento desejado
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setShowServicePicker(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#78716C] hover:bg-black/5 smooth-press cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ScrollArea
              className={
                services.length >= 8
                  ? "space-y-2 flex-1 min-h-0"
                  : "space-y-2 max-h-72"
              }
            >
              {isServicesPending ? (
                <div className="space-y-2 py-1 animate-pulse">
                  {Array.from({ length: 4 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="w-full p-3 rounded-2xl bg-[#FAF8F5] flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-11 h-11 rounded-xl bg-[#EAE4DC] shrink-0" />
                        <div className="space-y-1.5 flex-1">
                          <div className="h-3 w-36 rounded bg-[#E5DFD6]" />
                          <div className="h-2.5 w-24 rounded bg-[#EFEAE3]" />
                        </div>
                      </div>
                      <div className="h-3 w-14 rounded bg-[#E5DFD6] shrink-0" />
                    </div>
                  ))}
                </div>
              ) : servicesLoadError && services.length === 0 ? (
                <div className="p-5 rounded-2xl bg-[#FAF8F5] text-center space-y-3">
                  <p className="text-xs font-semibold text-[#57534E]">
                    {servicesLoadError}
                  </p>
                  <button
                    type="button"
                    onClick={() => setServicesRetryTick((n) => n + 1)}
                    className="px-4 py-2.5 rounded-xl bg-[#141519] text-white text-xs font-bold smooth-press cursor-pointer"
                  >
                    Tentar novamente
                  </button>
                </div>
              ) : (
                services.map((srv) => {
                  const isCurrent =
                    String(srv.id) === String(selectedServiceId);
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => {
                        const nextId = String(srv.id);
                        hasUserPickedServiceRef.current = true;
                        if (isRemovalServiceName(srv.name)) {
                          setIncludeRemoval(false);
                        }
                        setShowServicePicker(false);
                        requestAnimationFrame(() => {
                          setSelectedServiceId(nextId);
                        });
                      }}
                      className={`w-full p-3 rounded-2xl flex items-center justify-between text-left smooth-press cursor-pointer ${
                        isCurrent
                          ? "bg-[#09090B] text-white shadow-sm"
                          : "bg-[#FAF8F5] hover:bg-[#F3EFEA] text-[#111111]"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {srv.imageUrl ? (
                          <div className="w-11 h-11 rounded-xl overflow-hidden bg-[#EADCE0] shrink-0 relative">
                            <img
                              src={srv.imageUrl}
                              alt={srv.name}
                              loading="eager"
                              decoding="async"
                              className="w-full h-full object-cover"
                            />
                          </div>
                        ) : (
                          <div className="w-11 h-11 rounded-xl bg-[#EADCE0] flex items-center justify-center shrink-0">
                            <Sparkles className="w-4 h-4 text-[#111111]" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold truncate">
                            {srv.name}
                          </p>
                          <p
                            className={`text-[11px] ${
                              isCurrent ? "text-zinc-300" : "text-[#78716C]"
                            }`}
                          >
                            {srv.category}
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-extrabold shrink-0 ml-2">
                        {formatBRL(srv.price)}
                      </span>
                    </button>
                  );
                })
              )}
            </ScrollArea>

            <button
              type="button"
              onClick={() => {
                setShowServicePicker(false);
                navigate("/catalogo");
              }}
              className="w-full py-3 rounded-2xl bg-[#F3EFEA] hover:bg-[#E7E2DA] text-[#111111] text-xs font-bold smooth-press cursor-pointer shrink-0"
            >
              Ver fotos e detalhes no catálogo completo
            </button>
      </AnimatedModal>

      {/* ==================== MODAL: CONFERIR AGENDAMENTO (Figma Node 1-2) ==================== */}
      <AnimatedModal
        open={Boolean(showReviewModal && selectedService)}
        onClose={() => setShowReviewModal(false)}
        roundedClass="rounded-[32px]"
      >
        {selectedService && (
          <>
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-full bg-[#EADCE0] flex items-center justify-center shrink-0">
                  <ListChecks className="w-5 h-5 text-[#111111] stroke-[2]" />
                </div>
                <div>
                  <h3 className="text-[17px] font-extrabold text-[#111111] leading-snug">
                    Conferir Agendamento
                  </h3>
                  <p className="text-[12px] text-[#78716C] leading-snug mt-0.5">
                    Revise os dados antes de
                    <br />
                    finalizar
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowReviewModal(false)}
                aria-label="Fechar"
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#78716C] hover:bg-black/5 smooth-press cursor-pointer"
              >
                <X className="w-4 h-4 stroke-[2.2]" />
              </button>
            </div>

            {/* Summary Cream Box (#F4F1EC) */}
            <div className="p-5 rounded-[22px] bg-[#F4F1EC] border border-[#E8E2D9] space-y-4">
              {/* Top Row: Procedimento & Price */}
              <div className="space-y-2.5 pb-3.5 border-b border-[#E5DFD5]">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="block text-[10px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
                      PROCEDIMENTO
                    </span>
                    <h4 className="text-[16px] font-extrabold text-[#111111] mt-0.5">
                      {selectedService.name}
                    </h4>
                  </div>
                  <div className="text-right shrink-0">
                    {effectiveUseFreeProcedure ? (
                      <div className="flex flex-col items-end">
                        <span className="text-[11px] font-semibold text-[#78716C] line-through">
                          {formatBRL(selectedService.price)}
                        </span>
                        <span className="text-[14px] font-extrabold text-[#059669]">
                          GRÁTIS 🎁
                        </span>
                      </div>
                    ) : (
                      <span className="text-[15px] font-extrabold text-[#111111]">
                        {formatBRL(selectedService.price)}
                      </span>
                    )}
                  </div>
                </div>

                {effectiveIncludeRemoval && (
                  <div className="flex items-center justify-between gap-3 text-[13px]">
                    <span className="font-semibold text-[#574147]">
                      + {removalAddon.name}
                    </span>
                    <span className="font-bold text-[#111111] shrink-0">
                      {formatBRL(removalAddon.price)}
                    </span>
                  </div>
                )}

                {effectiveUseFreeProcedure && (
                  <div className="flex items-center justify-between gap-3 text-[13px]">
                    <span className="font-bold text-[#059669]">
                      Desconto Cartão Fidelidade
                    </span>
                    <span className="font-extrabold text-[#059669] shrink-0">
                      - {formatBRL(loyaltyDiscountAmount)}
                    </span>
                  </div>
                )}

                {(effectiveIncludeRemoval || effectiveUseFreeProcedure) && (
                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#E5DFD5]/80">
                    <span className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-[#78716C]">
                      SUBTOTAL
                    </span>
                    <span
                      className={`text-[17px] font-extrabold shrink-0 ${
                        effectiveUseFreeProcedure && bookingTotalPrice === 0
                          ? "text-[#059669]"
                          : "text-[#111111]"
                      }`}
                    >
                      {effectiveUseFreeProcedure && bookingTotalPrice === 0
                        ? "R$ 0,00 (GRÁTIS)"
                        : formatBRL(bookingTotalPrice)}
                    </span>
                  </div>
                )}
              </div>

              {/* Details Rows */}
              <div className="space-y-3.5">
                {/* DATA & HORÁRIO */}
                <div className="flex items-center gap-3">
                  <Calendar className="w-4 h-4 text-[#111111] shrink-0 stroke-[2]" />
                  <div>
                    <span className="block text-[9px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
                      DATA & HORÁRIO
                    </span>
                    <p className="text-[13px] font-semibold text-[#111111]">
                      {formatModalDateAndTime(selectedDate, selectedTime)}
                    </p>
                  </div>
                </div>

                {/* CLIENTE */}
                <div className="flex items-center gap-3">
                  <User className="w-4 h-4 text-[#111111] shrink-0 stroke-[2]" />
                  <div>
                    <span className="block text-[9px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
                      CLIENTE
                    </span>
                    <p className="text-[13px] font-semibold text-[#111111]">
                      {clientName.trim()} • {formatPhoneMask(clientPhone)}
                    </p>
                  </div>
                </div>

                {/* ENDEREÇO (ATENDIMENTO A DOMICÍLIO) */}
                <div className="flex items-start gap-3">
                  <MapPin className="w-4 h-4 text-[#111111] shrink-0 stroke-[2] mt-0.5" />
                  <div>
                    <span className="block text-[9px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
                      ENDEREÇO (A DOMICÍLIO)
                    </span>
                    <p className="text-[13px] font-semibold text-[#111111] leading-snug">
                      {clientAddress.trim()}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="space-y-3 pt-1">
              <button
                type="button"
                disabled={submittingBooking}
                onClick={handleFinalConfirmBooking}
                className="w-full py-4 px-5 rounded-[18px] bg-[#09090B] hover:bg-zinc-800 text-white font-bold text-[14px] flex items-center justify-center gap-2 shadow-md smooth-press disabled:opacity-60 cursor-pointer"
              >
                {submittingBooking ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Confirmando...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4 stroke-[2.5]" />
                    <span>Confirmar e Agendar</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={submittingBooking}
                onClick={() => setShowReviewModal(false)}
                className="w-full py-2 text-center text-[13px] font-semibold text-[#57534E] hover:text-[#111111] smooth-press cursor-pointer"
              >
                Voltar e editar dados
              </button>
            </div>
          </>
        )}
      </AnimatedModal>

      {/* ==================== MODAL: CONSULTAR / DESMARCAR HORÁRIOS ==================== */}
      <AnimatedModal
        open={showLookupModal}
        onClose={() => {
          setShowLookupModal(false);
          setLookupResults(null);
          setLookupError("");
          setLookupFeedback("");
        }}
        roundedClass="rounded-[32px]"
      >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-[#111111]">
                Consultar Meus Agendamentos
              </h3>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => {
                  setShowLookupModal(false);
                  setLookupResults(null);
                  setLookupError("");
                  setLookupFeedback("");
                }}
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#78716C] hover:bg-black/5 smooth-press cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleLookupAppointments} className="space-y-3">
              <p className="text-xs text-[#78716C]">
                Informe o número de WhatsApp com DDD usado no seu agendamento:
              </p>
              <div className="flex gap-2">
                <input
                  type="tel"
                  inputMode="numeric"
                  value={lookupPhone}
                  onChange={(e) =>
                    setLookupPhone(formatPhoneMask(e.target.value))
                  }
                  placeholder="(11) 98765-4321"
                  className="flex-1 bg-[#FAF8F5] border border-[#E5E0D8] rounded-xl px-3.5 py-3 text-sm text-[#111111] focus:outline-none focus:border-[#111111]"
                />
                <button
                  type="submit"
                  disabled={loadingLookup}
                  className="px-4 py-3 rounded-xl bg-[#09090B] text-white font-bold text-xs flex items-center gap-1.5 smooth-press cursor-pointer"
                >
                  {loadingLookup ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Search className="w-4 h-4" />
                  )}
                  <span>Buscar</span>
                </button>
              </div>
            </form>

            {lookupError && (
              <p className="text-xs text-red-600 bg-red-50 border border-red-200 p-2.5 rounded-xl animate-expand">
                {lookupError}
              </p>
            )}

            {lookupFeedback && (
              <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 p-2.5 rounded-xl flex items-center gap-2 font-semibold animate-expand">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                <span>{lookupFeedback}</span>
              </p>
            )}

            {lookupLoyalty && (
              <div className="space-y-2 animate-card">
                <LoyaltyCardVisual
                  clientName={lookupLoyalty.clientName}
                  loyaltyStampsTotal={lookupLoyalty.loyaltyStampsTotal}
                  loyaltyCurrentStamps={lookupLoyalty.loyaltyCurrentStamps}
                  freeMaintenancesAvailable={
                    lookupLoyalty.freeMaintenancesAvailable
                  }
                  freeMaintenancesRedeemed={
                    lookupLoyalty.freeMaintenancesRedeemed
                  }
                  compact
                  onRedeemClick={
                    lookupLoyalty.freeMaintenancesAvailable > 0
                      ? () => {
                          setShowLookupModal(false);
                          setClientPhone(
                            formatPhoneMask(lookupLoyalty.phone || lookupPhone)
                          );
                        }
                      : undefined
                  }
                />
                <button
                  type="button"
                  onClick={() => {
                    setShowLookupModal(false);
                    navigate("/fidelidade");
                  }}
                  className="w-full py-2.5 px-3 rounded-xl bg-[#FAF8F5] hover:bg-[#F2EFE9] border border-[#E5E0D8] text-[11px] font-extrabold text-[#111111] smooth-press cursor-pointer"
                >
                  Abrir Cartão Fidelidade Completo
                </button>
              </div>
            )}

            {lookupResults !== null && (
              <ScrollArea maxHeightClass="max-h-72" className="space-y-2.5 pt-1">
                {lookupResults.length === 0 ? (
                  <p className="text-xs text-[#78716C] text-center py-4">
                    Nenhum agendamento ativo encontrado para este WhatsApp.
                  </p>
                ) : (
                  lookupResults.map((item, idx) => {
                    const itemBaseName = stripRemovalSuffix(item.serviceName);
                    const itemHasRemoval = hasRemovalAddon(item.serviceName);
                    const itemCanToggleRemoval =
                      !isRemovalServiceName(itemBaseName);
                    const isTogglingThis = togglingLookupRemovalId === item.id;

                    return (
                      <div
                        key={item.id}
                        style={{ animationDelay: `${idx * 40}ms` }}
                        className="p-4 rounded-2xl bg-[#FAF8F5] border border-[#E5E0D8] space-y-2.5 animate-card"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-0.5">
                            {item.loyaltyFreeMaintenanceUsed && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#18181B] text-[#F4DFB4] text-[9px] font-extrabold uppercase tracking-wider">
                                <Gift className="w-2.5 h-2.5" />
                                Cartão Fidelidade
                              </span>
                            )}
                            <p className="text-sm font-bold text-[#111111]">
                              {item.serviceName}
                            </p>
                            <p className="text-xs text-[#78716C]">
                              {item.date.split("-").reverse().join("/")} às{" "}
                              <b className="text-[#111111]">{item.time}</b>
                            </p>
                          </div>
                          <span
                            className={`text-sm font-extrabold shrink-0 ${
                              item.loyaltyFreeMaintenanceUsed &&
                              item.price === 0
                                ? "text-[#059669]"
                                : "text-[#111111]"
                            }`}
                          >
                            {item.loyaltyFreeMaintenanceUsed && item.price === 0
                              ? "GRÁTIS"
                              : formatBRL(item.price)}
                          </span>
                        </div>

                        {itemCanToggleRemoval && (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={itemHasRemoval}
                            disabled={
                              togglingLookupRemovalId !== null ||
                              cancelingId === item.id
                            }
                            onClick={() => handleToggleLookupRemoval(item)}
                            className={`w-full px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-left transition-colors cursor-pointer disabled:opacity-60 ${
                              itemHasRemoval
                                ? "bg-[#FAF4F6] border-[#D8B8C2]"
                                : "bg-white border-[#E5E0D8] hover:bg-[#F4F1EC]"
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs font-extrabold text-[#111111]">
                                  {itemHasRemoval
                                    ? `${removalAddon.name} incluída`
                                    : `Adicionar ${removalAddon.name}`}
                                </span>
                                <span className="text-[11px] font-bold text-[#574147]">
                                  (+ {formatBRL(removalAddon.price)})
                                </span>
                              </div>
                            </div>
                            <span className="flex items-center gap-1.5 shrink-0">
                              {isTogglingThis && (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#574147]" />
                              )}
                              <span
                                aria-hidden="true"
                                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                                  itemHasRemoval
                                    ? "bg-[#141519]"
                                    : "bg-[#D8D1C7]"
                                }`}
                              >
                                <span
                                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${
                                    itemHasRemoval
                                      ? "translate-x-[18px]"
                                      : "translate-x-[3px]"
                                  }`}
                                />
                              </span>
                            </span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => openEditAppointment(item)}
                          className="w-full py-3.5 px-4 rounded-2xl bg-[#141519] hover:bg-zinc-800 text-white text-xs font-bold flex items-center justify-center gap-2 smooth-press cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" /> Editar agendamento
                        </button>
                        <button
                          type="button"
                          disabled={cancelingId === item.id}
                          onClick={() => setConfirmCancelClientAppt(item)}
                          className="w-full py-3.5 px-4 rounded-2xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm smooth-press cursor-pointer"
                        >
                          <XCircle className="w-4 h-4 stroke-[2.2]" />
                          <span>Desmarcar horário</span>
                        </button>
                      </div>
                    );
                  })
                )}
              </ScrollArea>
            )}
      </AnimatedModal>

      <AnimatedModal open={Boolean(editingAppointment)} onClose={() => { if (!editSaving) setEditingAppointment(null); }} roundedClass="rounded-[32px]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-[#111111]">
              Editar agendamento
            </h3>
            <p className="text-xs text-[#78716C] mt-0.5">
              Altere o procedimento, a data ou o horário do seu agendamento.
            </p>
          </div>
          <button
            type="button"
            disabled={editSaving}
            aria-label="Fechar"
            onClick={() => setEditingAppointment(null)}
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#78716C] hover:bg-black/5 smooth-press cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="reschedule-service"
            className="block text-xs font-bold text-[#111111]"
          >
            Procedimento
          </label>
          <select
            id="reschedule-service"
            value={editServiceId}
            onChange={(e) => {
              const nextId = e.target.value;
              setEditServiceId(nextId);
              const picked = services.find((s) => String(s.id) === nextId);
              if (picked && isRemovalServiceName(picked.name)) {
                setEditIncludeRemoval(false);
              }
              setEditError("");
            }}
            disabled={editSaving}
            className="w-full bg-[#FAF8F5] border border-[#E5E0D8] rounded-xl p-3 text-sm text-[#111111]"
          >
            {editingAppointment &&
              !services.some((srv) => srv.id === editingAppointment.serviceId) && (
                <option value="">
                  {stripRemovalSuffix(editingAppointment.serviceName)} — {formatBRL(editingAppointment.price)} (atual)
                </option>
              )}
            {services.map((srv) => (
              <option key={srv.id} value={String(srv.id)}>
                {srv.name} — {formatBRL(srv.price)}
                {editingAppointment?.serviceId === srv.id ? " (atual)" : ""}
              </option>
            ))}
          </select>

          {!isEditServiceRemoval && (
            <button
              type="button"
              role="switch"
              aria-checked={effectiveEditIncludeRemoval}
              disabled={editSaving}
              onClick={() => {
                setEditIncludeRemoval((prev) => !prev);
                setEditError("");
              }}
              className={`w-full px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-left transition-colors cursor-pointer disabled:opacity-50 ${
                effectiveEditIncludeRemoval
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
              </div>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  effectiveEditIncludeRemoval
                    ? "bg-[#141519]"
                    : "bg-[#D8D1C7]"
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${
                    effectiveEditIncludeRemoval
                      ? "translate-x-[18px]"
                      : "translate-x-[3px]"
                  }`}
                />
              </span>
            </button>
          )}

          {editingAppointment &&
            editPreviewTotalPrice !== null &&
            ((selectedEditService &&
              selectedEditService.id !== editingAppointment.serviceId) ||
              effectiveEditIncludeRemoval !==
                hasRemovalAddon(editingAppointment.serviceName)) && (
              <p className="text-[11px] font-semibold text-[#574147]">
                Novo valor: {formatBRL(editPreviewTotalPrice)}
                {effectiveEditIncludeRemoval ? ` (inclui ${removalAddon.name})` : ""}
                {selectedEditService ? ` • ${selectedEditService.duration}` : ""}
              </p>
            )}
        </div>

        <div className="space-y-1.5">
          <span className="block text-xs font-bold text-[#111111]">Data</span>
          <DatePicker
            variant="input"
            title="Escolher data"
            value={editDate}
            minDate={todayMinDate}
            disabledDates={
              editingAppointment
                ? fullDayBlockedDates.filter(
                    (d) => d !== editingAppointment.date
                  )
                : fullDayBlockedDates
            }
            disabledWeekdays={closedWeekdays}
            onChange={(date) => {
              if (date !== editDate) {
                setEditDate(date);
                setEditTime(
                  editingAppointment && date === editingAppointment.date
                    ? editingAppointment.time
                    : ""
                );
                setEditError("");
                setEditSlots([]);
                setEditLoading(true);
              }
            }}
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="reschedule-time"
            className="block text-xs font-bold text-[#111111]"
          >
            Horário
          </label>
          <select
            id="reschedule-time"
            value={editTime}
            onChange={(e) => {
              setEditTime(e.target.value);
              setEditError("");
            }}
            disabled={editLoading || editSaving}
            className="w-full bg-[#FAF8F5] border border-[#E5E0D8] rounded-xl p-3 text-sm text-[#111111]"
          >
            <option value="">
              {editLoading ? "Carregando horários..." : "Escolha um horário"}
            </option>
            {editTimeOptions.map((option) => (
              <option key={option.time} value={option.time}>
                {option.isCurrent ? `${option.time} (horário atual)` : option.time}
              </option>
            ))}
          </select>
        </div>

        {!editLoading && editDate && editTimeOptions.length === 0 && !editError && (
          <p className="text-xs text-[#78716C]">
            Nenhum horário disponível nesta data.
          </p>
        )}
        {editError && (
          <p role="alert" className="text-xs text-red-600">
            {editError}
          </p>
        )}
        <button
          type="button"
          disabled={!canSaveEdit}
          onClick={saveReschedule}
          className="w-full py-3.5 rounded-2xl bg-[#141519] hover:bg-zinc-800 text-white text-xs font-bold disabled:opacity-50 smooth-press cursor-pointer"
        >
          {editSaving ? "Salvando..." : "Salvar alteração"}
        </button>
      </AnimatedModal>

      {/* ==================== MODAL: CONFIRMAR DESMARCAÇÃO PELA CLIENTE ==================== */}
      <AnimatedModal
        open={Boolean(confirmCancelClientAppt)}
        onClose={() => setConfirmCancelClientAppt(null)}
        roundedClass="rounded-[32px]"
      >
        {confirmCancelClientAppt && (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center shrink-0">
                  <AlertCircle className="w-5 h-5 text-red-600 stroke-[2.2]" />
                </div>
                <div>
                  <h3 className="text-[17px] font-extrabold text-[#111111] leading-snug">
                    Desmarcar Horário
                  </h3>
                  <p className="text-[12px] text-[#78716C] leading-snug mt-0.5">
                    Confirme os dados antes de
                    <br />
                    desmarcar seu agendamento
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setConfirmCancelClientAppt(null)}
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
                    {confirmCancelClientAppt.serviceName}
                  </h4>
                </div>
                <span className="text-[17px] font-extrabold text-[#111111] shrink-0">
                  {formatBRL(confirmCancelClientAppt.price)}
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
                      {formatModalDateAndTime(
                        confirmCancelClientAppt.date,
                        confirmCancelClientAppt.time
                      )}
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
                      {confirmCancelClientAppt.clientName}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-1">
              <button
                type="button"
                disabled={cancelingId === confirmCancelClientAppt.id}
                onClick={async () => {
                  await handleCancelAppointment(confirmCancelClientAppt);
                  setConfirmCancelClientAppt(null);
                }}
                className="w-full py-4 px-5 rounded-[18px] bg-red-600 hover:bg-red-700 text-white font-bold text-[14px] flex items-center justify-center gap-2 shadow-md smooth-press disabled:opacity-60 cursor-pointer"
              >
                {cancelingId === confirmCancelClientAppt.id ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Desmarcando...</span>
                  </>
                ) : (
                  <>
                    <XCircle className="w-4 h-4 stroke-[2.5]" />
                    <span>Confirmar e Desmarcar</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setConfirmCancelClientAppt(null)}
                className="w-full py-2 text-center text-[13px] font-semibold text-[#57534E] hover:text-[#111111] smooth-press cursor-pointer"
              >
                Voltar sem desmarcar
              </button>
            </div>
          </>
        )}
      </AnimatedModal>
    </div>
  );
}

export default function AgendarPage() {
  return (
    <Suspense fallback={<AgendarSkeleton />}>
      <AgendarContent />
    </Suspense>
  );
}

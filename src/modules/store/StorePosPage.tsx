import PosPromotionCodeControl,{usePosPromotionCode} from './PosPromotionCodeControl';
import './posRefinement.css';
import {usePosPromotions} from './usePosPromotions';
import ManualDiscountControl, {previewPosDiscount, type ManualDiscount} from './ManualDiscountControl';
import UpcomingDateSelector from './UpcomingDateSelector';
import {searchPosHistory, type HistorySearchPage} from './services/posHistorySearchService';
import { selectedBrowserRange, browserRows, moveBrowserDate, type BrowserMode, type BrowserPeriod } from './orderBrowserModel';
import { posStoreDate, resolvePosAddOrderMeal } from '../../../functions/posWeeklyDay.js';
import OrderManagementActions, {DeletedOrders} from './OrderManagementActions';
import PasteOrderButton, {type PasteDraft} from './PasteOrderButton';
import PosAddressPicker from './PosAddressPicker';
import PosProductAdd from './PosProductAdd';
import { claimPosAdd, posDeliveryDates, currentPosQuote, type PosDestination, type PosQuote } from './posOrderEntryModel';
import GroupDeliveryReviewPanel from './GroupDeliveryReviewPanel';
import OrderFulfilmentDetails from './OrderFulfilmentDetails';
import {productAllowsFulfilmentDate} from '../../../functions/storeProductAvailability.js';
import WeeklyPosPaymentActions, { type WeeklyLinkProvider, type WeeklyPaymentWorkflow } from './WeeklyPosPaymentActions';
import PosWeeklyMenu from './PosWeeklyMenu';
import HistoricalWeeklyOrderLookup from './HistoricalWeeklyOrderLookup';
import type {HealthyLunchChoice} from './HealthyLunchMenu';
import {previewManualLines} from './manualPosPreview';
import {getWeeklyDates,resolveHealthyLunchDay,isFullWeekSelection} from '../../../functions/storeWeeklyMealPlan.js';
import ManualPosOrders from './ManualPosOrders';
import { getOrderTickets } from './orderTickets';
import DailyFulfilmentQueue, { DailyFulfilmentCard } from './DailyFulfilmentQueue';
import { dailyEntries, completedEntriesForPeriod, ticketInDailyView, type DailyView } from './dailyOrderModel';
import OrderTicketPanel from './OrderTicketPanel';
import HealthyLunchPurchasedOptions from './HealthyLunchPurchasedOptions';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BellRing,
  CalendarDays,
  ChefHat,
  ChevronLeft,
  ChevronRight,
  History,
  LoaderCircle,
  Moon,
  PackageCheck,
  Search,
  Store,
  Volume2,
  VolumeX,
  X
} from 'lucide-react';
import { storeOrderService, storeService } from './services';
import { auth, db } from '../../firebase';
import { doc, getDoc } from 'firebase/firestore';
import { formatStoreOrderSetSelection } from './storeOrderSnapshot';
import WhatsAppCustomerButton from './WhatsAppCustomerButton';
import WhatsAppCustomerActions from './WhatsAppCustomerActions';
import { buildGroupKitchenEntries, type GroupKitchenEntry } from './groupKitchenOrderModel';
import {
  countActiveOnlineOrders,
  filterHistoryOrders,
  formatMalaysiaBusinessDate,
  getMalaysiaDateRange,
  getOrderCompletionTimestamp,
  isOrderCompletedOnMalaysiaDate,
  isOrderOperationallyEligible,
  shiftDateKey,
  sortOrdersByDeliverySchedule,
  toActivePosStatus,
  toMalaysiaDateKey,
  type ActivePosStatus,
  type OrderHistoryFilter
} from './posOrderModel';
import type { StoreFulfilmentStatus, StoreOrder } from './types';
import type { StoreOptionGroup, StoreProduct, StoreSet, WorkspaceStore, MealOptionChoice } from './types';
import { getPosSourceLabel, isWalkInOrder, printWalkInReceipt } from './posWalkIn';
import { calculateStoreSetAnalysis, getDefaultStoreSetSelections, getStoreSetUnavailableReason, validateStoreSetSelections } from './storeSetModel';
import { calculateStoreOptionAdjustedPrice, getPickupTimeSlots, getValidPickupDates } from './storeModel';

type ExternalCartItem = {
  key: string;
  label: string;
  quantity: number;
  date?: string;
  time?: string;
  scheduleOverride?: boolean;
  weeklyDayPos?: boolean;
  selection: {
    productId?: string;
    healthyLunchPlanId?: string;
    healthyLunchDate?: string;
    selectedMealOptions?: MealOptionChoice[];
    setId?: string;
    selectedOptions: Array<{ groupId: string; optionId: string }>;
    selectedSetItems?: Array<{ groupId: string; productId: string }>;
  };
};

const ACTIVE_COLUMNS: Array<{
  status: ActivePosStatus;
  label: string;
  border: string;
  tint: string;
  badge: string;
  action: string;
  actionLabel: string;
  icon: typeof BellRing;
}> = [
  { status: 'New', label: 'New', border: 'border-amber-400', tint: 'bg-amber-50', badge: 'bg-amber-200 text-amber-950', action: 'bg-amber-400 text-slate-950', actionLabel: 'Accept → Preparing', icon: BellRing },
  { status: 'Preparing', label: 'Preparing', border: 'border-orange-500', tint: 'bg-orange-50', badge: 'bg-orange-200 text-orange-950', action: 'bg-orange-700 text-white', actionLabel: 'Mark as Ready', icon: ChefHat },
  { status: 'Ready', label: 'Ready', border: 'border-emerald-500', tint: 'bg-emerald-50', badge: 'bg-emerald-700 text-white', action: 'bg-emerald-700 text-white', actionLabel: 'Complete Order', icon: PackageCheck }
];

const CANCELLATION_REASONS = [
  'Customer requested cancellation',
  'Item unavailable',
  'Duplicate order',
  'Store unable to fulfil',
  'Other'
] as const;

const HISTORY_FILTERS: Array<{ id: OrderHistoryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'completed', label: 'Completed' },
  { id: 'cancelled', label: 'Cancelled' },
  { id: 'paid', label: 'Paid' },
  { id: 'pending', label: 'Pending Payment' }
];

const nextFulfilmentStatus = (status: StoreOrder['fulfilmentStatus']): StoreFulfilmentStatus | null => {
  if (status === 'New' || status === 'Paid' || status === 'Confirmed') return 'Preparing';
  if (status === 'Preparing') return 'Ready';
  if (status === 'Ready') return 'Completed';
  return null;
};

const formatRelativeTime = (value: string, now: number) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Time unavailable';
  const seconds = Math.max(0, Math.floor((now - date.getTime()) / 1_000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m ago`;
  return new Intl.DateTimeFormat('en-MY', {
    timeZone: 'Asia/Kuala_Lumpur',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit'
  }).format(date);
};

const formatMalaysiaTimestamp = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Time unavailable';
  return new Intl.DateTimeFormat('en-MY', {
    timeZone: 'Asia/Kuala_Lumpur',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  }).format(date);
};

const paymentStatusLabel = (status: StoreOrder['payment']['status']) => ({
  pending: 'Pending Payment',
  pending_verification: 'Pending Verification',
  processing: 'Processing',
  paid: 'Paid',
  failed: 'Payment Failed',
  cancelled: 'Payment Cancelled',
  rejected: 'Payment Rejected'
})[status];

const createAlertToneUrl = () => {
  const sampleRate = 8_000;
  const durationSeconds = 0.6;
  const sampleCount = Math.floor(sampleRate * durationSeconds);
  const buffer = new ArrayBuffer(44 + sampleCount * 2);
  const view = new DataView(buffer);
  const writeText = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
  };
  writeText(0, 'RIFF');
  view.setUint32(4, 36 + sampleCount * 2, true);
  writeText(8, 'WAVE');
  writeText(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, 'data');
  view.setUint32(40, sampleCount * 2, true);
  for (let index = 0; index < sampleCount; index += 1) {
    const progress = index / sampleCount;
    const envelope = Math.sin(Math.PI * progress) * (1 - progress * 0.55);
    const tone = Math.sin(2 * Math.PI * 880 * index / sampleRate)
      + 0.35 * Math.sin(2 * Math.PI * 1320 * index / sampleRate);
    view.setInt16(44 + index * 2, Math.round(tone * envelope * 24_000), true);
  }
  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
};

interface StorePosPageProps {
  canBookDelivery?: boolean;
  canReviewGroupDelivery?: boolean;
  canRecordReminders?: boolean;
  canPreviewWhatsApp?: boolean;
  storeId: string;
  workspaceId: string;
  workspaceName: string;
  onBack: () => void;
  notificationAction?: ReactNode;
}

export default function StorePosPage({ storeId, workspaceId, workspaceName, onBack, notificationAction, canBookDelivery = false, canRecordReminders = false, canPreviewWhatsApp = false, canReviewGroupDelivery = false }: StorePosPageProps) {
  const [newOrderOpen,setNewOrderOpen]=useState(false);
  const newOrderMenuRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!newOrderOpen)return;
    const closeOutside=(event:PointerEvent)=>{if(!newOrderMenuRef.current?.contains(event.target as Node))setNewOrderOpen(false);};
    const closeEscape=(event:KeyboardEvent)=>{if(event.key==='Escape'){setNewOrderOpen(false);newOrderMenuRef.current?.querySelector<HTMLButtonElement>('[data-new-order-trigger]')?.focus();}};
    newOrderMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    window.addEventListener('pointerdown',closeOutside);window.addEventListener('keydown',closeEscape);
    return()=>{window.removeEventListener('pointerdown',closeOutside);window.removeEventListener('keydown',closeEscape);};
  },[newOrderOpen]);
  const [manualCreateRequest,setManualCreateRequest]=useState(0);
  const [pendingView,setPendingView]=useState(false);
  const [pendingCount,setPendingCount]=useState(0);
  const [manualPanelOpen,setManualPanelOpen]=useState(false);
  const [posSection, setPosSection] = useState<'orders' | 'tickets' | 'group-delivery'>('orders');
  useEffect(() => { setPosSection('orders'); }, [storeId, workspaceId, canReviewGroupDelivery]);
  const [orders, setOrders] = useState<StoreOrder[]>([]);
  const [completedOrders, setCompletedOrders] = useState<StoreOrder[]>([]);
  const [storeDisplayName, setStoreDisplayName] = useState('Loading Store…');
  const [storeNameForMessages, setStoreNameForMessages] = useState('');
  const [storeCountry, setStoreCountry] = useState<'MY' | 'SG' | ''>('');
  const [storePickupSessions, setStorePickupSessions] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [updatingOrderId, setUpdatingOrderId] = useState('');
  const [updatingGroupId, setUpdatingGroupId] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [isNightMode, setIsNightMode] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [activeView, setActiveView] = useState<'live' | 'history'>('live');
  const [historyDateKey, setHistoryDateKey] = useState(() => toMalaysiaDateKey());
  const [historyDateBasis, setHistoryDateBasis] = useState<'created' | 'completed'>('created');
  const [searchPage, setSearchPage] = useState<HistorySearchPage | null>(null);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [allHistoryDates, setAllHistoryDates] = useState(false);
  const historyRequest = useRef(0);
  const [browserMode, setBrowserMode] = useState<BrowserMode>('Day');
  const [browserPeriod, setBrowserPeriod] = useState<BrowserPeriod>('History');
  const [browserPayment, setBrowserPayment] = useState('');
  const [browserMethod, setBrowserMethod] = useState('');
  const [historyFilter, setHistoryFilter] = useState<OrderHistoryFilter>('all');
  const [historySearch, setHistorySearch] = useState('');
  const [isCompletedLoading, setIsCompletedLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const [cancelOrder, setCancelOrder] = useState<StoreOrder | null>(null);
  const [cancellationChoice, setCancellationChoice] = useState('');
  const [otherCancellationReason, setOtherCancellationReason] = useState('');
  const [dailyHistory, setDailyHistory] = useState<Awaited<ReturnType<typeof storeOrderService.getTerminalOrderHistoryPage>> | null>(null);
  const [loadingDailyHistory, setLoadingDailyHistory] = useState(false);
  const loadDailyHistory = async () => {
    if (loadingDailyHistory) return;
    setLoadingDailyHistory(true);
    try {
      const page = await storeOrderService.getTerminalOrderHistoryPage(storeId, workspaceId, dailyHistory?.cursor);
      setDailyHistory(previous => ({...page, orders: [...(previous?.orders || []), ...page.orders]}));
    } catch(error) {setErrorMessage(error instanceof Error ? error.message : 'Unable to load fulfilment history.');}
    finally {setLoadingDailyHistory(false);}
  };
  useEffect(() => {setDailyHistory(null);}, [storeId, workspaceId]);
  const [externalOpen, setExternalOpen] = useState(false);
  const [pasteRequest,setPasteRequest]=useState<{id:string;draft:PasteDraft}|null>(null);
  const [externalStore, setExternalStore] = useState<WorkspaceStore | null>(null);
  const [externalCategory, setExternalCategory] = useState<'all'|'sets'|'weekly'>('all');
  const [externalLoading, setExternalLoading] = useState(false);
  const externalRequestIdRef = useRef(crypto.randomUUID());
  const [externalProducts, setExternalProducts] = useState<StoreProduct[]>([]);
  const [externalPosFullAccess, setExternalPosFullAccess] = useState(false);
  const externalOrderableProducts = externalPosFullAccess ? externalProducts.map(product => ({ ...product, available: true, healthyLunchBlockedDates: [] })) : externalProducts;
  const [externalSets, setExternalSets] = useState<StoreSet[]>([]);
  const [externalOptionGroups, setExternalOptionGroups] = useState<StoreOptionGroup[]>([]);
  const [externalDiscount,setExternalDiscount]=useState<ManualDiscount>();
  const promotionState=usePosPromotions(workspaceId,storeId,externalStore?.slug || '',externalOpen);
  const [externalCart, setExternalCart] = useState<ExternalCartItem[]>([]);
  const [externalSource, setExternalSource] = useState('shopeefood');
  const [externalMethod, setExternalMethod] = useState<'pickup' | 'delivery'>('pickup');
  const [externalAddress, setExternalAddress] = useState('');
  const [externalDestination,setExternalDestination]=useState<PosDestination>();
  const [externalDestinations,setExternalDestinations]=useState<Record<string,PosDestination>>({});
  const [externalQuoteState,setExternalQuoteState]=useState<{quote:PosQuote;key:string}|null>(null);
  const [externalQuoteError,setExternalQuoteError]=useState('');
  const [externalQuoting,setExternalQuoting]=useState(false);
  const [externalManualFee,setExternalManualFee]=useState(false);
  const [externalOverrideKey,setExternalOverrideKey]=useState('');
  const [externalFeeAmount,setExternalFeeAmount]=useState('');
  const [externalFeeReason,setExternalFeeReason]=useState('');
  const externalAddTimes=useRef(new Map<string,number>());

  const [externalDate, setExternalDate] = useState('');
  const [externalTime, setExternalTime] = useState('');
  const [externalNumber, setExternalNumber] = useState('');
  const [externalName, setExternalName] = useState('');
  const [externalPhone, setExternalPhone] = useState('');
  const [externalNotes, setExternalNotes] = useState('');
  const [creatingExternal, setCreatingExternal] = useState(false);
  const [externalError, setExternalError] = useState('');
  const [ordinaryPending, setOrdinaryPending] = useState(false);
  const [weeklyPaymentWorkflow, setWeeklyPaymentWorkflow] = useState<WeeklyPaymentWorkflow>('pending');
  const [savedWeeklyOrder, setSavedWeeklyOrder] = useState<{ order: StoreOrder; workflow: WeeklyPaymentWorkflow }>();
  const [historicalReason, setHistoricalReason] = useState('');
  const [historicalReceipt, setHistoricalReceipt] = useState('');
  const externalSubmitInFlightRef = useRef(false);
  const externalOrderInput = { workspaceId, storeId, slug: externalStore?.slug || '', source: externalSource,
    externalOrderNumber:externalNumber, customerName:externalName, phone:externalPhone, notes:externalNotes,
    fulfilmentMethod:externalMethod, deliveryAddress:externalDestination?.formattedAddress || externalAddress,
    destination:externalDestination, deliveryDestinations:externalDestinations,
    fulfilmentDate:externalDate, fulfilmentTime:externalTime,
    selections:externalCart.map(item=>({...item.selection,quantity:item.quantity})),
    lineSchedules:externalCart.map(item=>({date:item.date || '',time:item.time || ''})),
  };
  const storeToday = externalStore ? posStoreDate(externalStore, now) : '';
  const [historicalCart, setHistoricalCart] = useState(false);
  useEffect(()=>{if(historicalCart)setExternalDiscount(undefined);setExternalCode('');},[historicalCart]);
  const weeklyCart = externalCart.some(item => item.weeklyDayPos);
  const fullWeekCart = externalCart.some(item => isFullWeekSelection(item.selection, externalProducts));
  const pendingCart = weeklyCart || (externalPosFullAccess && ordinaryPending && !fullWeekCart);
  const canChoosePayment = externalPosFullAccess && !fullWeekCart;
  useEffect(() => {
    if (!weeklyCart && weeklyPaymentWorkflow === 'link') setWeeklyPaymentWorkflow('pending');
  }, [weeklyCart, weeklyPaymentWorkflow]);
  const [weeklyLinkProviders, setWeeklyLinkProviders] = useState<WeeklyLinkProvider[]>([]);
  const [externalCode,setExternalCode]=useState('');
  const weeklyManualInput = {
    workspaceId, storeId, slug: externalOrderInput.slug, source: externalSource, weeklyDayPos: weeklyCart, posAddOrder: true, manualPos: true,
    externalOrderNumber: externalNumber, customerName: externalName.trim() || 'Customer', phone:externalPhone, notes: externalNotes,
    lines: externalCart.map(item => {
      const date = item.date || externalDate;
      const destination = externalDestinations[date] || externalDestination;
      return {
        selection: item.selection, quantity: item.quantity, date, time: item.time || externalTime,
        method: externalMethod, deliveryArrangement: externalMethod === 'delivery' ? 'store' : 'customer',
        deliveryAddress: externalMethod === 'delivery' ? destination?.formattedAddress || externalAddress : '',
        ...(externalMethod === 'delivery' && destination ? { destination } : {}),
        notes: '',
      };
    }),
  };
  const externalCodeState=usePosPromotionCode(workspaceId,{...weeklyManualInput,...(externalDiscount?{manualDiscount:externalDiscount}:{})},externalCode);
  const externalAppliedCode=externalCodeState.snapshot;

  const historicalCartReady = externalPosFullAccess && Boolean(historicalReason.trim())
    && !fullWeekCart;
  const externalQuoteKey=JSON.stringify(pendingCart && !historicalCart ? weeklyManualInput : {workspaceId,storeId,slug:externalOrderInput.slug,fulfilmentMethod:externalMethod,
    deliveryAddress:externalOrderInput.deliveryAddress,destination:externalDestination,deliveryDestinations:externalDestinations,
    fulfilmentDate:externalDate,fulfilmentTime:externalTime,selections:externalOrderInput.selections,lineSchedules:externalOrderInput.lineSchedules});
  const externalQuoteKeyRef=useRef(externalQuoteKey);externalQuoteKeyRef.current=externalQuoteKey;
  const deliveryDates=posDeliveryDates(externalCart,externalProducts,externalDate);
  const externalQuote=currentPosQuote(externalQuoteState?.quote || null,externalQuoteState?.key || '',externalQuoteKey,now);
  const externalFee=externalMethod==='pickup'?0:externalManualFee?Number(externalFeeAmount):externalQuote?.customerDeliveryFee;
  const externalFeeReady=externalMethod==='pickup'||(externalManualFee
    ? externalOverrideKey===externalQuoteKey && externalPosFullAccess && externalFeeAmount.trim()!=='' && Number.isFinite(externalFee) && Number(externalFee)>=0 && Number(externalFee)<=100000 && Math.round(Number(externalFee)*100)/100===externalFee && Boolean(externalFeeReason.trim())
    : Boolean(externalQuote));
  useEffect(()=>{
    let active=true;
    setExternalQuoteState(null);setExternalQuoteError('');setExternalQuoting(false);
    setExternalManualFee(false);setExternalFeeAmount('');setExternalFeeReason('');
    if (historicalCart && externalMethod === 'delivery') {
      setExternalManualFee(true);
      setExternalOverrideKey(externalQuoteKey);
      return;
    }
    if(!externalOpen||externalMethod!=='delivery'||!externalCart.length||externalLoading)return;
    const order=JSON.parse(externalQuoteKey);
    if (!(order.manualPos ? order.lines.every((line: { deliveryAddress: string }) => line.deliveryAddress) : order.destination?.formattedAddress)) {setExternalQuoteError('Enter a delivery address.');return;}
    setExternalQuoting(true);
    const timer=setTimeout(()=>{void storeOrderService.quotePosDelivery(order).then(quote=>{if(active)setExternalQuoteState({quote,key:externalQuoteKey});}).catch(error=>{if(active)setExternalQuoteError(error instanceof Error?error.message:'Delivery quotation is unavailable.');}).finally(()=>{if(active)setExternalQuoting(false);});},600);
    return ()=>{active=false;clearTimeout(timer);};
  },[externalOpen,externalMethod,externalQuoteKey,externalLoading,historicalCart]);
  useEffect(()=>{
    if(!externalQuoteState||externalQuoteState.key!==externalQuoteKey)return;
    const timer=setTimeout(()=>{setExternalQuoteState(null);setExternalQuoteError('Delivery estimate expired. Refresh it or enter a manual fee.');},Math.max(0,Date.parse(externalQuoteState.quote.expiresAt)-Date.now()-5000));
    return ()=>clearTimeout(timer);
  },[externalQuoteState,externalQuoteKey]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const hasHydratedRef = useRef(false);
  const alertPlayingRef = useRef(false);
  const pendingAlertsRef = useRef(0);
  const soundEnabledRef = useRef(soundEnabled);
  const todayKey = toMalaysiaDateKey(now);
  const completedQueryDateKey = activeView === 'history' && historyDateBasis === 'completed'
    ? historyDateKey
    : todayKey;

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const url = createAlertToneUrl();
    audio.src = url;
    audio.volume = 1;
    return () => URL.revokeObjectURL(url);
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void storeService.getWorkspaceStore(workspaceId)
      .then(store => {
        if (!cancelled) {
          setStoreDisplayName(store?.name || 'Store not configured');
          setStoreNameForMessages(store?.name || '');
          setStoreCountry(store?.country === 'SG' ? 'SG' : 'MY');
          setStorePickupSessions(store?.pickupSessions || []);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStoreDisplayName('Store unavailable');
          setStoreNameForMessages('');
          setStoreCountry('');
          setStorePickupSessions([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  const playAlert = () => {
    if (!soundEnabledRef.current || !audioRef.current) return;
    if (alertPlayingRef.current) { pendingAlertsRef.current += 1; return; }
    alertPlayingRef.current = true;
    audioRef.current.volume = 1;
    audioRef.current.currentTime = 0;
    void audioRef.current.play().then(() => setAudioBlocked(false)).catch(() => {
      alertPlayingRef.current = false;
      pendingAlertsRef.current = 0;
      setAudioBlocked(true);
    });
  };

  useEffect(() => {
    hasHydratedRef.current = false;
    pendingAlertsRef.current = 0;
    alertPlayingRef.current = false;
    audioRef.current?.pause();
    setIsLoading(true);
    setErrorMessage('');
    return storeOrderService.subscribePosOrders(
      storeId,
      workspaceId,
      (nextOrders, addedNewOrderIds) => {
        setOrders(sortOrdersByDeliverySchedule(nextOrders));
        setLastUpdated(new Date());
        setNow(Date.now());
        setIsLoading(false);
        if (!hasHydratedRef.current) {
          hasHydratedRef.current = true;
          return;
        }
        if (addedNewOrderIds.length > 0) {
          for (const _orderId of addedNewOrderIds) playAlert();
        }
      },
      error => {
        setIsLoading(false);
        setErrorMessage(error.message || 'Unable to load the live order queue.');
      }
    );
  }, [storeId, workspaceId]);

  useEffect(() => {
    let cancelled = false;
    const { start, end } = getMalaysiaDateRange(completedQueryDateKey);
    setIsCompletedLoading(true);
    if (activeView === 'history' && historyDateBasis === 'completed') setHistoryError('');
    void storeOrderService.getCompletedOrdersForBusinessDate(storeId, workspaceId, start, end)
      .then(nextOrders => {
        if (cancelled) return;
        setCompletedOrders(nextOrders);
        setIsCompletedLoading(false);
      })
      .catch(error => {
        if (cancelled) return;
        setIsCompletedLoading(false);
        const message = error instanceof Error ? error.message : 'Unable to load completed orders.';
        if (activeView === 'history' && historyDateBasis === 'completed') setHistoryError(message);
        else setErrorMessage(message);
      });
    return () => {
      cancelled = true;
    };
  }, [activeView, completedQueryDateKey, historyDateBasis, historyRefreshKey, storeId, workspaceId]);

  const [dailyView, setDailyView] = useState<DailyView>('Today');
  const [upcomingDate, setUpcomingDate] = useState(() => shiftDateKey(toMalaysiaDateKey(), 1));
  const dailyOrders = [...new Map([...(dailyHistory?.orders || []), ...completedOrders, ...orders].map(order => [order.id, order])).values()];
  const boardDailyEntries = dailyView === 'History' ? [] : dailyEntries(dailyOrders,dailyView,todayKey,upcomingDate);
  const groupedOrders = useMemo(() => ACTIVE_COLUMNS.reduce<Record<ActivePosStatus, ReturnType<typeof buildGroupKitchenEntries>>>(
    (groups, column) => {
      groups[column.status] = buildGroupKitchenEntries(orders.filter(order => !order.fulfilments?.length && !order.weeklyFulfilments?.length && !getOrderTickets(order).some(ticket => ticket.fulfilmentId) && getOrderTickets(order).some(ticket => ticketInDailyView(ticket.date,dailyView,todayKey,upcomingDate)) && dailyView !== 'History'), column.status, storePickupSessions);
      return groups;
    },
    { New: [], Preparing: [], Ready: [] }
  ), [orders, storePickupSessions, todayKey, dailyView, upcomingDate]);

  const completedPeriodEntries = completedEntriesForPeriod(dailyOrders, dailyView, todayKey, upcomingDate);
  const activeOnlineOrderCount = countActiveOnlineOrders(orders);
  const selectedRange = selectedBrowserRange(browserPeriod, historyDateKey, browserPeriod === 'Upcoming' ? 'Day' : browserMode, todayKey);
  const searchAllDates = browserPeriod === 'History' && allHistoryDates && Boolean(historySearch.trim());
  const historyQueryKey = JSON.stringify([storeId, workspaceId, selectedRange.start, selectedRange.end, historySearch.trim(), searchAllDates, browserPeriod, historyRefreshKey]);
  useEffect(() => {
    if (activeView !== 'history') return;
    const request = ++historyRequest.current;
    setSearchPage(null); setSearchError(''); setSearchBusy(true);
    const timer = setTimeout(() => {
      void searchPosHistory({storeId,workspaceId,...selectedRange,search:historySearch,allDates:searchAllDates})
        .then(page => {if (historyRequest.current === request) setSearchPage(page);})
        .catch(error => {if (historyRequest.current === request) setSearchError(error instanceof Error ? error.message : 'Unable to search history.');})
        .finally(() => {if (historyRequest.current === request) setSearchBusy(false);});
    }, 250);
    return () => {clearTimeout(timer); ++historyRequest.current;};
  }, [historyQueryKey, activeView]);
  const loadSearchPage = async () => {
    if (!searchPage?.cursor || searchBusy) return;
    const request = historyRequest.current;
    setSearchBusy(true); setSearchError('');
    try {
      const page = await searchPosHistory({storeId,workspaceId,...selectedRange,search:historySearch,allDates:searchAllDates},searchPage.cursor);
      if (historyRequest.current === request) setSearchPage(previous => ({...page, orders:[...new Map([...(previous?.orders || []),...page.orders].map(order=>[order.id,order])).values()],scanned:(previous?.scanned||0)+page.scanned}));
    } catch(error) {if(historyRequest.current===request) setSearchError(error instanceof Error?error.message:'Unable to load the next results.');}
    finally {if(historyRequest.current===request) setSearchBusy(false);}
  };
  const historyRows = browserRows(
    filterHistoryOrders(searchPage?.orders || [], historyFilter, ''),
    browserPeriod, todayKey, searchAllDates ? {start:'0000-01-01',end:'9999-12-31'} : selectedRange, historySearch, browserPayment, browserMethod
  );
  const advanceOrder = async (order: StoreOrder) => {
    const nextStatus = nextFulfilmentStatus(order.fulfilmentStatus);
    if (!nextStatus || updatingOrderId) return;
    setUpdatingOrderId(order.id);
    setErrorMessage('');
    try {
      await storeOrderService.updateFulfilment(order.id, nextStatus);
      if (nextStatus === 'Completed') setHistoryRefreshKey(current => current + 1);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Unable to update this order.');
    } finally {
      setUpdatingOrderId('');
    }
  };

  const openExternalOrder = async () => {
    setErrorMessage('');
    setExternalError('');
    setExternalCategory('all');
    setExternalDiscount(undefined);setExternalCode('');
    setExternalPosFullAccess(false);
    setOrdinaryPending(false);
    setWeeklyLinkProviders([]);
    setHistoricalReceipt('');
    setHistoricalCart(false);
    setSavedWeeklyOrder(undefined);
    setExternalOpen(true);
    window.scrollTo({ top: 0 });
    setExternalLoading(true);
    try {
      const uid = auth?.currentUser?.uid || '';
      const [workspaceRecord, memberRecord] = db && uid ? await Promise.all([getDoc(doc(db, 'workspaces', workspaceId)), getDoc(doc(db, 'workspaceMembers', `${workspaceId}_${uid}`))]) : [null, null];
      const member = memberRecord?.data();
      const posFullAccess = Boolean(uid && (workspaceRecord?.data()?.ownerId === uid || (member?.userId === uid && member?.workspaceId === workspaceId && member?.status === 'Active' && ['Owner', 'Manager'].includes(member?.role))));
      const [products, optionGroups, sets, loadedStore, linkProviders] = await Promise.all([
        storeService.listManualPosProducts(workspaceId, storeId, posFullAccess),
        storeService.listOptionGroups(workspaceId),
        storeService.listSets(workspaceId),
        storeService.getWorkspaceStore(workspaceId),
        posFullAccess ? storeOrderService.weeklyPosPaymentProviders(storeId).catch(() => []) : [],
      ]);
      if (!loadedStore || loadedStore.id !== storeId || loadedStore.workspaceId !== workspaceId) throw new Error('This Store does not match the active Workspace.');
      setExternalPosFullAccess(posFullAccess);
      setWeeklyLinkProviders(linkProviders);
      setExternalStore(loadedStore);
      setExternalProducts(products.filter(product => product.storeId === storeId && product.workspaceId === workspaceId && (posFullAccess || product.available)));
      setExternalOptionGroups(optionGroups);
      const setProducts = posFullAccess ? products.map(product => ({ ...product, available: true, healthyLunchBlockedDates: [] })) : products;
      setExternalSets(sets.filter(set => set.available && !getStoreSetUnavailableReason(set, setProducts)));
    } catch (error) {
      setExternalError(error instanceof Error ? error.message : 'Unable to load Store products.');
    } finally { setExternalLoading(false); }
  };

  const createExternalOrder = async () => {
    if (externalSubmitInFlightRef.current || !externalCart.length || creatingExternal) return;
    if (historicalCart && !historicalCartReady) return;
    if (fullWeekCart && ordinaryPending && !weeklyCart) return;
    if (weeklyCart && !historicalCart && !externalPosFullAccess) return;
    externalSubmitInFlightRef.current = true;
    setCreatingExternal(true);
    setExternalError('');
    try {
      const paymentLabel = externalSource === 'shopeefood' ? 'shopeefood_platform_paid' : externalSource === 'walk_in' ? 'walk_in_paid' : 'other_paid';
      const currentStore=await storeService.getWorkspaceStore(workspaceId);
      if(!currentStore?.slug || currentStore.slug!==externalOrderInput.slug) throw new Error('Store details changed. Reload the catalog before retrying.');
      if(externalMethod==='delivery' && !externalManualFee && (!externalQuote || Date.parse(externalQuote.expiresAt)<=Date.now()+5000)) throw new Error('Delivery estimate expired. Refresh before confirming.');
      if (!promotionState.ready) throw new Error(promotionState.error || 'Wait for promotion pricing to load.');
      if (externalDiscountPreview.error) throw new Error(externalDiscountPreview.error);
      if(externalCode.trim()&&!externalAppliedCode)throw new Error('Apply your promotion code to these meals before saving.');
      if (!externalFeeReady) throw new Error('Refresh the delivery estimate or enter an authorized manual fee.');
      if (pendingCart && !historicalCart) {
        const pending = await storeOrderService.saveManualPosOrder({
          ...weeklyManualInput, ...(externalAppliedCode?{promotionCode:externalAppliedCode.code,promotionCodeExpected:{configRevision:externalAppliedCode.configRevision,eligibleSubtotalMinor:externalAppliedCode.eligibleSubtotalMinor,discountMinor:externalAppliedCode.discountMinor}}:{}), expectedPosPricing:externalDiscountPreview.expectation, ...(externalDiscount ? {manualDiscount:externalDiscount,expectedDiscountMinor:externalDiscountPreview.manualAmountMinor} : {}), requestId: externalRequestIdRef.current, expectedSubtotalMinor: Math.round(externalSubtotal * 100),
          ...(externalMethod === 'delivery' ? externalManualFee
            ? { deliveryFeeOverride: { amount: Number(externalFeeAmount), reason: externalFeeReason } }
            : { posDeliveryQuoteId: externalQuote?.id } : {}),
        });
        const order = await storeOrderService.getOrder(pending.orderId);
        if (!order) throw new Error('The pending order was saved. Retry to recover it.');
        setSavedWeeklyOrder({ order, workflow: weeklyPaymentWorkflow });
        if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
        externalRequestIdRef.current = crypto.randomUUID();
        externalAddTimes.current.clear();
        setExternalDiscount(undefined);setExternalCode('');
        setExternalCart([]);
        setExternalNumber(''); setExternalName(''); setExternalPhone(''); setExternalNotes('');
        setExternalMethod('pickup'); setExternalAddress(''); setExternalDestination(undefined); setExternalDestinations({});
        setWeeklyPaymentWorkflow('pending');
        return;
      }
      const result = await storeOrderService.createExternalPosOrder({ ...externalOrderInput, ...(externalAppliedCode?{promotionCode:externalAppliedCode.code,promotionCodeExpected:{configRevision:externalAppliedCode.configRevision,eligibleSubtotalMinor:externalAppliedCode.eligibleSubtotalMinor,discountMinor:externalAppliedCode.discountMinor}}:{}), ...(historicalCart?{}:{expectedPosPricing:externalDiscountPreview.expectation}), ...(externalDiscount ? {manualDiscount:externalDiscount,expectedDiscountMinor:externalDiscountPreview.manualAmountMinor} : {}), requestId: externalRequestIdRef.current,
        ...(historicalCart
          ? { historicalReason, expectedSubtotalMinor: Math.round(externalSubtotal * 100) }
          : { paymentLabel }),
        ...(externalMethod==='delivery' ? externalManualFee ? {deliveryFeeOverride:{amount:Number(externalFeeAmount),reason:externalFeeReason}} : {posDeliveryQuoteId:externalQuote?.id} : {}) });
      if (result.historical) {
        setHistoricalReceipt(result.orderId);
        setHistoricalReason('');
      }
      if (!result.historical && externalSource === 'walk_in') {
        try {
          const createdOrder = await storeOrderService.getOrder(result.orderId);
          if (createdOrder && isWalkInOrder(createdOrder) && createdOrder.payment.status === 'paid') printWalkInReceipt(createdOrder);
        } catch {
          // The persisted order remains available for POS-card reprint.
        }
      }
      setExternalDiscount(undefined);setExternalCode('');
      externalRequestIdRef.current = crypto.randomUUID();
      externalAddTimes.current.clear();
      setExternalOpen(Boolean(result.historical)); setExternalNumber(''); setExternalName(''); setExternalPhone(''); setExternalNotes(''); setExternalCart([]);setExternalDiscount(undefined);setExternalCode(''); setExternalMethod('pickup'); setExternalAddress('');setExternalDestination(undefined);setExternalDestinations({});setExternalQuoteState(null); setExternalDate(''); setExternalTime('');
    } catch (error) {
      setExternalError(error instanceof Error ? error.message : 'Unable to create external order.');
    } finally {
      externalSubmitInFlightRef.current = false;
      setCreatingExternal(false);
    }
  };
  const addExternalProduct = (product: StoreProduct) => {
    if(!claimPosAdd(externalAddTimes.current,`product:${product.id}`,Date.now()))return;
    setExternalCart(current => {
    const date = !externalPosFullAccess && externalStore && product.availableDay && product.availableDay !== 'all' && !productAllowsFulfilmentDate(product,toMalaysiaDateKey()) ? getValidPickupDates(externalStore).find(date=>productAllowsFulfilmentDate(product,date)) || '' : '';
    const time = date && externalStore ? getPickupTimeSlots(externalStore,date)[0] || '' : '';
    const existing = current.find(item => item.key === `product:${product.id}`);
    return existing ? current.map(item => item === existing ? { ...item, quantity: Math.min(externalPosFullAccess ? 10000 : 20, item.quantity + 1) } : item) : [...current, { key: `product:${product.id}`, label: product.name, quantity: 1, date, time, selection: { productId: product.id, selectedOptions: [] } }];
  });
  };
  const addExternalSet = (set: StoreSet) => {
    if(!claimPosAdd(externalAddTimes.current,`set:${set.id}`,Date.now()))return;
    setExternalCart(current => {
    const existing = current.find(item => item.key === `set:${set.id}`);
    return existing ? current.map(item => item === existing ? { ...item, quantity: Math.min(externalPosFullAccess ? 10000 : 20, item.quantity + 1) } : item) : [...current, { key: `set:${set.id}`, label: set.name, quantity: 1, selection: { setId: set.id, selectedOptions: [], selectedSetItems: getDefaultStoreSetSelections(set, externalOrderableProducts) } }];
  });
  };
  const addExternalMenu = (product: StoreProduct, choice: HealthyLunchChoice, time: string) => {
    const serviceDate = choice.fulfilmentDate || choice.date;
    const meal = choice.mode !== 'day' ? product : externalPosFullAccess
      ? resolvePosAddOrderMeal(product, externalProducts, choice.date, serviceDate, storeToday).meal
      : resolveHealthyLunchDay(product, externalProducts, choice.date);
    if (!meal) return;
    if (choice.mode === 'day' && externalPosFullAccess) setOrdinaryPending(true);
    const selection = {productId:meal.id,selectedOptions:[],selectedMealOptions:choice.selectedMealOptions || [],...(choice.mode === 'day'?{healthyLunchPlanId:product.id,healthyLunchDate:choice.date}:{})};
    const key = `menu:${product.id}:${choice.mode}:${choice.date}:${serviceDate}:${time}:${JSON.stringify(selection.selectedMealOptions)}`;
    if(!claimPosAdd(externalAddTimes.current,key,Date.now()))return;
    setExternalCart(current=>current.some(item=>item.key===key)?current.map(item=>item.key===key?{...item,quantity:Math.min(externalPosFullAccess ? 10000 : 20,item.quantity+1)}:item):[...current,{key,label:meal.name,quantity:1,date:serviceDate,time,selection,weeklyDayPos:choice.mode==='day' && externalPosFullAccess}]);
  };
  const updateExternalSetChoice = (key:string,groupId:string,productId:string,maximum:number) => setExternalCart(current=>current.map(item=>{
    if(item.key!==key)return item;
    const choices=item.selection.selectedSetItems || [], selected=choices.filter(choice=>choice.groupId===groupId), others=choices.filter(choice=>choice.groupId!==groupId);
    const next=selected.some(choice=>choice.productId===productId)?selected.filter(choice=>choice.productId!==productId):maximum===1?[{groupId,productId}]:[...selected,{groupId,productId}];
    return {...item,selection:{...item.selection,selectedSetItems:[...others,...next]}};
  }));
  const setExternalCartQuantity = (key: string, quantity: number) => {
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > (externalPosFullAccess ? 10000 : 20)) return;
    setExternalCart(current => current.map(item => item.key === key ? { ...item, quantity } : item));
  };
  const updateExternalCartQuantity = (key: string, change: number) => setExternalCart(current => current.flatMap(item => item.key !== key ? [item] : item.quantity + change < 1 ? [] : [{ ...item, quantity: Math.min(externalPosFullAccess ? 10000 : 20, item.quantity + change) }]));
  const toggleExternalOption = (key: string, group: StoreOptionGroup, optionId: string) => setExternalCart(current => current.map(item => {
    if (item.key !== key) return item;
    const otherGroups = item.selection.selectedOptions.filter(choice => choice.groupId !== group.id);
    const selected = item.selection.selectedOptions.filter(choice => choice.groupId === group.id);
    const next = selected.some(choice => choice.optionId === optionId) ? selected.filter(choice => choice.optionId !== optionId) : group.selectionType === 'single' ? [{ groupId: group.id, optionId }] : [...selected, { groupId: group.id, optionId }];
    return { ...item, selection: { ...item.selection, selectedOptions: [...otherGroups, ...next] } };
  }));
  const hasRequiredExternalOptions = externalCart.every(item => {
    const set = externalSets.find(candidate=>candidate.id===item.selection.setId);
    if (set && validateStoreSetSelections(set,externalOrderableProducts,item.selection.selectedSetItems || [])) return false;
    const product = externalProducts.find(candidate => candidate.id === item.selection.productId);
    return !product || product.optionGroupIds.every(groupId => {
      const group = externalOptionGroups.find(candidate => candidate.id === groupId);
      if (!group || !group.available) return !item.selection.selectedOptions.some(choice=>choice.groupId===groupId);
      const selected = item.selection.selectedOptions.filter(choice=>choice.groupId===groupId);
      if (selected.length > (group.selectionType==='single'?1:group.maximumSelections) || selected.some(choice=>!group.options.some(option=>option.id===choice.optionId&&option.available))) return false;
      return !group?.required || item.selection.selectedOptions.filter(choice => choice.groupId === groupId).length >= Math.max(1, group.minimumSelections || 1);
    });
  });
  const weeklyCartFeedback = (product:StoreProduct) => {
    const lines=externalCart.filter(line=>line.key.startsWith(`menu:${product.id}:`));
    const last=lines.at(-1);
    if(!last)return null;
    const quantity=lines.reduce((sum,line)=>sum+line.quantity,0);
    return <div className="mt-3 border-t pt-3"><p className="mb-1 text-xs text-slate-500">In cart across selected dates · controls adjust the last selection</p><PosProductAdd name={product.name} quantity={quantity} max={quantity+(externalPosFullAccess?10000:20)-last.quantity} disabled={creatingExternal} onAdd={()=>updateExternalCartQuantity(last.key,1)} onDecrease={()=>updateExternalCartQuantity(last.key,-1)}/></div>;
  };

  const externalCartLines = externalCart.map(item => {
    const set = externalSets.find(candidate => candidate.id === item.selection.setId);
    const product = externalProducts.find(candidate => candidate.id === item.selection.productId);
    const adjustments = item.selection.selectedOptions.flatMap(choice => {
      const group = externalOptionGroups.find(candidate => candidate.id === choice.groupId && candidate.available);
      const option = group?.options.find(candidate => candidate.id === choice.optionId && candidate.available);
      return option ? Array(choice.quantity || 1).fill(option.priceAdjustment) : [];
    });
    const menuPreview = product?.productType === 'weekly_meal_plan' || item.selection.healthyLunchPlanId ? previewManualLines([{quantity:item.quantity,date:item.selection.healthyLunchDate || item.date || '',time:item.time || '',method:'pickup',deliveryAddress:'',notes:'',selection:item.selection}],externalProducts,externalSets,externalOptionGroups,externalPosFullAccess).rows[0] : null;
    const fulfilmentDate = item.date || externalDate;
    const scheduleError = !externalPosFullAccess && externalStore && !(product?.productType==='weekly_meal_plan' && !item.selection.healthyLunchDate) ? fulfilmentDate ? (!getValidPickupDates(externalStore).includes(fulfilmentDate) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(item.time || externalTime) ? 'Choose an available fulfilment date and time.' : '') : [product,...(item.selection.selectedSetItems || []).map(choice=>externalProducts.find(product=>product.id===choice.productId))].filter(Boolean).some(product=>!productAllowsFulfilmentDate(product,toMalaysiaDateKey())) ? 'Choose a fulfilment date matching the selected dish’s Available day.' : '' : '';
    const unitPrice = menuPreview ? (menuPreview.unitMinor || 0)/100 : set
      ? calculateStoreSetAnalysis(set, externalProducts, item.selection.selectedSetItems || []).sellingPrice
      : calculateStoreOptionAdjustedPrice(product?.price || 0, adjustments);
    return { ...item, pricingItem: menuPreview?.pricingItem || {productId:product?.id || set?.id,productName:product?.name || set?.name,basePrice:product?.price || 0,itemType:set?'set':'product'}, previewError:menuPreview?.error || scheduleError, unitPrice, lineTotal: Math.round((unitPrice * item.quantity + Number.EPSILON) * 100) / 100 };
  });
  const externalSubtotal = Math.round((externalCartLines.reduce((sum, item) => sum + item.lineTotal, 0) + Number.EPSILON) * 100) / 100;

  const externalDiscountItems = externalCartLines.map(item=>({...item.pricingItem,productId:item.selection.productId || item.selection.setId || item.pricingItem?.productId,quantity:item.quantity,lineTotal:item.lineTotal,...(item.selection.setId?{itemType:'set'}:{})}));
  const externalDiscountPreview = previewPosDiscount(externalDiscountItems,externalDiscount,externalPosFullAccess,historicalCart?[]:promotionState.promotions,promotionState.now);

  const catalogPromotion=(product:StoreProduct)=>previewPosDiscount([{productId:product.id,productName:product.name,basePrice:product.price,lineTotal:product.price,quantity:1}],undefined,false,promotionState.promotions,promotionState.now).automaticPricing;
  const advanceGroup = async (entry: Extract<GroupKitchenEntry, { kind: 'group' }>) => {
    if (!entry.batchAction || updatingGroupId || updatingOrderId) return;
    setUpdatingGroupId(entry.groupId);
    setErrorMessage('');
    try {
      await storeOrderService.updateGroupFulfilment(entry.groupId, entry.batchAction);
      if (entry.batchAction === 'complete') setHistoryRefreshKey(current => current + 1);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Unable to update this Group.');
    } finally {
      setUpdatingGroupId('');
    }
  };

  const openCancellation = (order: StoreOrder) => {
    setCancelOrder(order);
    setCancellationChoice('');
    setOtherCancellationReason('');
  };

  const closeCancellation = () => {
    if (updatingOrderId) return;
    setCancelOrder(null);
    setCancellationChoice('');
    setOtherCancellationReason('');
  };

  const cancellationReason = cancellationChoice === 'Other' ? `Other: ${otherCancellationReason.trim()}` : cancellationChoice;
  const canConfirmCancellation = Boolean(cancelOrder && cancellationChoice && (cancellationChoice !== 'Other' || otherCancellationReason.trim()) && cancellationReason.length <= 240);

  const confirmCancellation = async () => {
    if (!cancelOrder || !canConfirmCancellation || updatingOrderId) return;
    setUpdatingOrderId(cancelOrder.id);
    setErrorMessage('');
    try {
      await storeOrderService.updateFulfilment(cancelOrder.id, 'Cancelled', cancellationReason);
      setCancelOrder(null);
      setHistoryRefreshKey(current => current + 1);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Unable to cancel this order.');
    } finally {
      setUpdatingOrderId('');
    }
  };

  const toggleSound = () => {
    const nextEnabled = audioBlocked || !soundEnabled;
    setSoundEnabled(nextEnabled);
    soundEnabledRef.current = nextEnabled;
    if (nextEnabled) playAlert();
    else {
      audioRef.current?.pause();
      pendingAlertsRef.current = 0;
      alertPlayingRef.current = false;
      setAudioBlocked(false);
    }
  };

  const openHistory = (filter: OrderHistoryFilter = 'all') => {
    setBrowserPeriod('History');
    setHistoryDateKey(toMalaysiaDateKey());
    setHistoryDateBasis('created');
    setHistoryFilter(filter);
    setHistorySearch('');
    setHistoryError('');
    setActiveView('history');
  };

  const selectDailyView = (view: DailyView) => {
    if (view === 'History') {
      openHistory();
      return;
    }
    if (view === 'Upcoming') setUpcomingDate(shiftDateKey(todayKey, 1));
    setDailyView(view);
  };

  const openCompletedHistory = () => {
    setHistoryDateKey(toMalaysiaDateKey());
    setHistoryDateBasis('completed');
    setHistoryFilter('completed');
    setHistorySearch('');
    setHistoryError('');
    setActiveView('history');
  };

  const paymentClass = (order: StoreOrder) => order.payment.status === 'paid'
    ? isNightMode ? 'text-emerald-300' : 'text-emerald-700'
    : isNightMode ? 'text-amber-300' : 'text-amber-700';

  const historyOrderCount=new Set(historyRows.map(row=>row.order.id)).size;
  return (
    <section data-pos-theme={isNightMode ? 'dark' : 'light'} className={`pos-screen flex min-h-screen flex-col transition-colors ${isNightMode ? 'bg-[#07111f] text-white' : 'bg-slate-100 text-slate-950'}`}>
      <audio ref={audioRef} preload="auto" aria-hidden="true" onEnded={() => {
        alertPlayingRef.current = false;
        if (pendingAlertsRef.current > 0) {
          pendingAlertsRef.current -= 1;
          playAlert();
        }
      }} />
      <div hidden={externalOpen}>
      <header className={`pos-shared-header pos-light-surface ${isNightMode ? 'border-white/10 bg-[#0b1727]' : 'border-slate-300 bg-white'}`}>
        <div className="pos-header-identity" title={workspaceName}>
          <button type="button" onClick={onBack} disabled={manualPanelOpen} aria-label="Back to Store" title="Back to Store" className="pos-header-icon"><ArrowLeft size={18} /></button>
          <h1 className="pos-page-title">POS</h1><span className="pos-live-indicator"><span aria-hidden="true" />Live</span>
        </div>
        <div className="pos-header-actions">
          {audioBlocked && <p role="status" className="pos-audio-warning">Tap Sound to enable alerts.</p>}
          {posSection === 'orders' && <div ref={newOrderMenuRef} className="pos-new-order-dropdown" onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node))setNewOrderOpen(false);}}>
            <button data-new-order-trigger type="button" disabled={manualPanelOpen} aria-haspopup="menu" aria-expanded={newOrderOpen} onClick={()=>setNewOrderOpen(value=>!value)} className="pos-new-order-trigger">New Order <span aria-hidden="true">▾</span></button>
            {newOrderOpen && <div role="menu" aria-label="New Order" className="pos-header-menu" onKeyDown={event=>{
              if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;event.preventDefault();
              const items=Array.from((event.currentTarget as HTMLDivElement).querySelectorAll('[role="menuitem"]')) as HTMLButtonElement[];
              const index=items.indexOf(document.activeElement as HTMLButtonElement);
              items[event.key==='Home'?0:event.key==='End'?items.length-1:(index+(event.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus();
            }}>
              <button type="button" role="menuitem" onClick={()=>{setNewOrderOpen(false);setPendingView(false);openExternalOrder();}}>Add Order</button>
              <button type="button" role="menuitem" onClick={()=>{setNewOrderOpen(false);setPendingView(false);setPosSection('orders');setManualCreateRequest(value=>value+1);}}>Create Manual Order</button>
            </div>}
          </div>}
          <button type="button" onClick={() => setIsNightMode(current => !current)} aria-pressed={isNightMode} aria-label="Night Mode" title={isNightMode ? 'Switch to light theme' : 'Switch to dark theme'} className="pos-header-icon"><Moon size={18} /></button>
          <button type="button" onClick={toggleSound} aria-pressed={soundEnabled} aria-label={`Sound ${soundEnabled ? 'On' : 'Off'}`} title={soundEnabled ? 'Mute order alerts' : 'Enable order alerts'} className="pos-header-icon">{soundEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}</button>
          <div className="pos-header-notifications" title="Store notifications">{notificationAction}</div>
          <DeletedOrders compact workspaceId={workspaceId} storeId={storeId} />
        </div>
      </header>

      <nav aria-label="POS sections" className={`flex flex-wrap gap-2 border-b px-4 py-3 ${isNightMode ? 'border-slate-700 bg-[#0b1727]' : 'border-slate-300 bg-white'}`}>
        {([{id:'live',label:'POS Live'},{id:'history',label:'View Orders'},{id:'tickets',label:'Print Tickets'}] as const).map(section => {
          const selected = !pendingView && !manualPanelOpen && (section.id === 'tickets' ? posSection === 'tickets' : posSection === 'orders' && activeView === section.id);
          return <button key={section.id} type="button" disabled={manualPanelOpen} aria-current={selected ? 'page' : undefined} onClick={() => {setPendingView(false);setPosSection(section.id === 'tickets' ? 'tickets' : 'orders'); if(section.id === 'history') openHistory(); else if(section.id === 'live') setActiveView('live');}} className={`min-h-11 rounded-xl px-5 py-2 font-bold ${selected ? 'bg-blue-600 text-white' : isNightMode ? 'bg-slate-800 text-slate-100' : 'bg-slate-100 text-slate-800'}`}>{section.label}</button>;
        })}
        <button type="button" disabled={manualPanelOpen} className={pendingView ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-800"} aria-pressed={pendingView} onClick={()=>{setPosSection('orders');setPendingView(value=>!value);}}>Pending payments ({pendingCount})</button>
        {canReviewGroupDelivery && <button type="button" disabled={manualPanelOpen} aria-current={posSection === 'group-delivery' ? 'page' : undefined} onClick={() => setPosSection('group-delivery')} className={`min-h-11 rounded-xl px-5 py-2 font-bold ${posSection === 'group-delivery' ? 'bg-blue-600 text-white' : isNightMode ? 'bg-slate-800 text-slate-100' : 'bg-slate-100 text-slate-800'}`}>Group Delivery / 团购配送</button>}
      </nav>
      {posSection === 'orders' && activeView === 'live' && !pendingView && !manualPanelOpen && <nav aria-label="Fulfilment period" className="flex flex-wrap gap-2 px-4 py-3">{(['Today','Tomorrow','Upcoming','History'] as const).map(view => <button key={view} type="button" aria-pressed={dailyView === view} onClick={() => selectDailyView(view)} className={`min-h-11 rounded-full border px-5 py-2 font-bold ${dailyView === view ? 'border-blue-600 bg-blue-600 text-white' : isNightMode ? 'border-slate-600 bg-slate-800 text-slate-100' : 'border-slate-300 bg-white text-slate-900'}`}>{view}</button>)}</nav>}
      {posSection === 'group-delivery' && canReviewGroupDelivery ? <GroupDeliveryReviewPanel storeId={storeId} workspaceId={workspaceId} /> : posSection === 'tickets' ? <main className="w-full p-4 lg:p-6">
        <OrderTicketPanel orders={dailyOrders} />
        {(!dailyHistory || dailyHistory.hasMore) && <button type="button" className="mt-3 rounded border px-4 py-2 underline" disabled={loadingDailyHistory} onClick={() => void loadDailyHistory()}>{loadingDailyHistory ? 'Loading…' : 'Load older orders for reprint'}</button>}
      </main> : <main className="flex-1 min-w-0">
      {posSection === 'orders' && <ManualPosOrders refined createRequest={manualCreateRequest} onCreateConsumed={()=>setManualCreateRequest(0)} showPending={pendingView} onPendingCountChange={setPendingCount} onPanelChange={setManualPanelOpen} canManageWeeklyPayments={canBookDelivery} onOrderChanged={()=>setHistoryRefreshKey(key=>key+1)} pasteRequest={pasteRequest} onPasteConsumed={()=>setPasteRequest(null)} workspaceId={workspaceId} storeId={storeId} country={storeCountry || 'MY'} storeName={storeNameForMessages} canRecordReminders={canRecordReminders} canPreviewWhatsApp={canPreviewWhatsApp} />}
      {errorMessage && <p role="alert" className="mx-4 mt-3 rounded-xl border border-red-400 bg-red-950 px-5 py-3 text-sm font-black text-red-100 lg:mx-6">{errorMessage}</p>}

      <div hidden={pendingView || manualPanelOpen}>
      {activeView === 'live' ? dailyView === 'History' ? (
        <div className="p-4 lg:p-6"><DailyFulfilmentQueue canBookDelivery={canBookDelivery} view={dailyView} onUpdated={() => setHistoryRefreshKey(value => value + 1)} orders={dailyOrders} />{(!dailyHistory || dailyHistory.hasMore) && <button type="button" disabled={loadingDailyHistory} onClick={() => void loadDailyHistory()} className="mt-4 min-h-11 rounded-xl border px-4 py-2 font-bold">{loadingDailyHistory ? 'Loading…' : 'Load older fulfilments'}</button>}</div>
      ) : (
        <div className="p-4 lg:p-6" aria-label="Daily fulfilments">
          {dailyView === 'Upcoming' && <UpcomingDateSelector value={upcomingDate} today={todayKey} onChange={setUpcomingDate} night={isNightMode} />}
          <h2 className="pos-readable-heading text-xl font-bold">Daily fulfilments · {dailyView === 'Upcoming' ? formatMalaysiaBusinessDate(upcomingDate) : dailyView} {dailyView === 'Today' ? `(${todayKey}, Malaysia)` : ''}</h2>
          {dailyOrders.some(order => isOrderOperationallyEligible(order) && !['Completed','Cancelled'].includes(order.fulfilmentStatus) && !getOrderTickets(order).length) && <p role="status" className="mt-3 rounded-xl border border-amber-400 bg-amber-50 p-3 font-bold text-amber-950">Schedule review required: some orders have missing or inconsistent item dates. Review them in View Orders before preparation or printing.</p>}
          <p>Counts reflect this fulfilment period, not the parent order status. Future Ready meals are available under Upcoming.</p>
          {dailyView === 'Upcoming' && !isLoading && !boardDailyEntries.length && !ACTIVE_COLUMNS.some(column => groupedOrders[column.status].length) && !completedPeriodEntries.length && <p role="status" className="mt-3 rounded-xl border p-4 text-sm font-bold">No orders scheduled for {formatMalaysiaBusinessDate(upcomingDate)}.</p>}
          <div className="mt-4 grid items-start gap-4">
            <div aria-label="Active kitchen board" className="grid grid-cols-1 items-start gap-3 lg:grid-cols-3">
              {ACTIVE_COLUMNS.map(column => {
                const Icon = column.icon;
                const columnOrders = groupedOrders[column.status];
                const dailyColumn = boardDailyEntries.filter(entry => toActivePosStatus(entry.status) === column.status);
                return (
                  <section key={column.status} aria-labelledby={`pos-column-${column.status}`} className={`flex min-w-0 flex-col rounded-2xl border border-t-4 ${column.border} ${isNightMode ? 'bg-[#0b1727]/90 text-white' : `${column.tint} text-slate-950`} p-2 shadow-sm`}>
                    <div className="mb-3 flex items-center justify-between gap-3 px-1"><h2 data-status={column.status.toLowerCase()} id={`pos-column-${column.status}`} className="pos-status-heading flex items-center gap-2 text-xl font-black tracking-tight"><Icon className="h-6 w-6" /> {column.label}</h2><span className={`flex h-9 min-w-9 items-center justify-center rounded-full px-2.5 text-base font-black ${column.badge}`}>{columnOrders.length + dailyColumn.length}</span></div>
                    <div className="grid min-w-0 grid-cols-1 items-start gap-2">
                      {dailyColumn.map(({order,ticket}) => <div key={ticket.key}><DailyFulfilmentCard canBookDelivery={canBookDelivery} order={order} ticket={ticket} onUpdated={()=>setHistoryRefreshKey(value=>value+1)} /></div>)}
                      {columnOrders.map(entry => entry.kind === 'group' ? (
                        <article key={entry.key} data-group-order-id={entry.groupId} className={`pos-light-surface rounded-xl border p-3 shadow-sm ${isNightMode ? 'border-blue-500/60 bg-[#081321]' : 'border-blue-300 bg-white'}`}>
                          <div className="flex items-start justify-between gap-3"><span className={`rounded-full px-3 py-1 text-xs font-black uppercase tracking-wide ${column.badge}`}>Group Order · {column.label}</span><span className={`text-sm font-black ${isNightMode ? 'text-blue-200' : 'text-blue-800'}`}>{entry.memberCount} members</span></div>
                          <h3 className={`pos-card-title mt-2 text-base font-black leading-none ${isNightMode ? 'text-white' : 'text-slate-950'}`}>{entry.groupName}</h3>
                          <p className={`mt-2 text-sm font-extrabold ${isNightMode ? 'text-slate-200' : 'text-slate-700'}`}>Host: {entry.hostName}</p>
                          <div className={`mt-3 rounded-xl px-3 py-3 ${isNightMode ? 'bg-blue-500/10 text-blue-100' : 'bg-blue-50 text-blue-950'}`}><p className="text-xs font-black uppercase tracking-wide">Group Pickup</p><p className="mt-1 text-base font-black">{formatMalaysiaBusinessDate(entry.pickupDate)} · {entry.pickupSession}</p><p className="mt-1 text-sm font-extrabold">{entry.pickupLocationName}</p></div>
                          <p className={`mt-3 text-sm font-black ${isNightMode ? 'text-slate-200' : 'text-slate-700'}`}>{entry.paidOrderCount} paid · {entry.eligibleOrderCount} eligible</p>
                          <div className={`mt-3 space-y-2 border-t pt-2 ${isNightMode ? 'border-slate-700' : 'border-slate-200'}`}>
                            {entry.members.map(member => {
                              const order = member.order;
                              return <section key={order.id} data-store-order-id={order.id} className={`rounded-xl border p-3 ${isNightMode ? 'border-slate-700 bg-slate-900/60' : 'border-slate-200 bg-slate-50'}`}><div className="flex items-start justify-between gap-3"><div><h4 className="text-base font-black">{member.position} / {member.total} — {order.customerName}</h4><p className={`mt-1 text-xs font-black ${paymentClass(order)}`}>{paymentStatusLabel(order.payment.status)} · {order.fulfilmentStatus || 'New'}</p></div><span className={`text-xs font-black ${isNightMode ? 'text-slate-300' : 'text-slate-600'}`}>{order.orderNumber}</span></div><ul className="mt-3 space-y-2">{order.items.map((item, index) => <li key={`${order.id}-${item.productId}-${index}`} className="flex gap-2 text-base font-black leading-tight"><span className="min-w-7 text-right">{item.quantity}×</span><div>{item.productName}<HealthyLunchPurchasedOptions item={item} />{item.setSnapshot && <span className={`mt-1 block text-sm font-bold ${isNightMode ? 'text-slate-200' : 'text-slate-700'}`}>{item.setSnapshot.selectedGroups.map(selection => formatStoreOrderSetSelection(selection, storeCountry === 'SG' ? 'SGD' : 'MYR')).join(' · ')}</span>}{item.selectedOptions.length > 0 && <span className={`mt-1 block text-sm font-bold ${isNightMode ? 'text-slate-200' : 'text-slate-700'}`}>{item.selectedOptions.map(option => `${option.groupName}: ${option.optionName}`).join(' · ')}</span>}</div></li>)}</ul>{order.notes && <p className="mt-3 rounded-lg bg-amber-100 px-3 py-2 text-sm font-extrabold text-amber-950">Remark: {order.notes}</p>}{member.actionable && <>{storeCountry && <WhatsAppCustomerButton canPreview={canPreviewWhatsApp} order={order} country={storeCountry} storeName={storeNameForMessages} className="mt-2 w-full" />}<button type="button" disabled={Boolean(updatingOrderId || updatingGroupId)} onClick={() => openCancellation(order)} className={`mt-2 min-h-11 w-full rounded-xl border px-3 text-sm font-black ${isNightMode ? 'border-rose-400/50 text-rose-200' : 'border-rose-300 bg-rose-50 text-rose-800'}`}>Cancel Order</button></>}</section>;
                            })}
                          </div>
                          {entry.batchAction ? <button type="button" disabled={Boolean(updatingGroupId || updatingOrderId)} onClick={() => void advanceGroup(entry)} className={`mt-3 min-h-11 w-full rounded-xl px-4 text-base font-black shadow-md active:scale-[0.98] disabled:opacity-50 ${column.action}`}>{updatingGroupId === entry.groupId ? 'Updating Group…' : entry.batchAction === 'start_preparing' ? 'Start Preparing Group' : entry.batchAction === 'mark_ready' ? 'Mark Group Ready' : 'Complete Group'}</button> : entry.awaitingPaymentCount > 0 ? <p className={`mt-4 rounded-xl px-4 py-3 text-center text-sm font-black ${isNightMode ? 'bg-amber-500/10 text-amber-200' : 'bg-amber-50 text-amber-900'}`}>Awaiting payment</p> : null}
                        </article>
                      ) : (() => {
                        const order = entry.order;
                        return <article key={entry.key} className={`pos-light-surface rounded-xl border p-3 shadow-sm ${isNightMode ? 'border-slate-700 bg-[#081321]' : 'border-slate-300 bg-white'}`}><div className="flex items-start justify-between gap-3"><span className={`rounded-full px-3 py-1 text-xs font-black uppercase tracking-wide ${column.badge}`}>{column.label}</span><time className={`shrink-0 text-sm font-black ${isNightMode ? 'text-slate-200' : 'text-slate-700'}`} dateTime={order.createdAt}>{formatRelativeTime(order.createdAt, now)}</time></div><h3 className={`pos-card-title mt-2 text-base font-black leading-none ${isNightMode ? 'text-white' : 'text-slate-950'}`}>{order.orderNumber}</h3><p className="mt-1 break-words text-sm font-bold">{order.customerName || 'Customer not provided'}</p><p className="text-xs font-bold">{getOrderTickets(order).map(ticket => `${ticket.method === 'delivery' ? 'Delivery' : 'Pickup'} · ${ticket.date} ${ticket.time}${ticket.address ? ` · ${ticket.address}` : ''}`).join(' · ')}</p>{order.pickupCode && <p className={`mt-2 inline-flex rounded-lg px-3 py-1.5 text-xl font-black tracking-[0.18em] ${isNightMode ? 'bg-blue-400 text-slate-950' : 'bg-blue-100 text-blue-950'}`}><span className="sr-only">Pickup Code </span>{order.pickupCode}</p>}<p className={`mt-3 text-sm font-extrabold ${isNightMode ? 'text-slate-200' : 'text-slate-700'}`}><span className="capitalize">{getPosSourceLabel(order)}</span><span className="px-1.5">·</span><span className={paymentClass(order)}>{paymentStatusLabel(order.payment.status)}</span></p><ul className={`mt-3 space-y-2 border-t pt-2 ${isNightMode ? 'border-slate-700' : 'border-slate-200'}`}>{order.items.map((item, index) => <li key={`${order.id}-${item.productId}-${index}`} className={`flex gap-2 text-base font-black leading-tight ${isNightMode ? 'text-white' : 'text-slate-950'}`}><span className={`min-w-8 text-right ${isNightMode ? 'text-slate-200' : 'text-slate-700'}`}>{item.quantity}×</span><div>{item.productName}<HealthyLunchPurchasedOptions item={item} />{item.setSnapshot ? <span className={`mt-1 block text-sm font-bold ${isNightMode ? 'text-slate-200' : 'text-slate-700'}`}>{item.setSnapshot.selectedGroups.map(selection => formatStoreOrderSetSelection(selection, storeCountry === 'SG' ? 'SGD' : 'MYR')).join(' · ')}</span> : item.selectedOptions.length > 0 && <span className={`mt-1 block text-sm font-bold ${isNightMode ? 'text-slate-200' : 'text-slate-700'}`}>{item.selectedOptions.map(option => option.optionName).join(', ')}</span>}</div></li>)}</ul>{order.notes && <p className="mt-4 rounded-xl bg-amber-100 px-3 py-2 text-sm font-extrabold text-amber-950">Note: {order.notes}</p>}<button type="button" disabled={Boolean(updatingOrderId)} onClick={() => void advanceOrder(order)} className={`mt-3 min-h-11 w-full rounded-xl px-4 text-base font-black shadow-md active:scale-[0.98] disabled:opacity-50 ${column.action}`}>{updatingOrderId === order.id ? 'Updating…' : column.actionLabel}</button>{column.status === 'New' && order.payment.status === 'paid' && <button disabled={Boolean(updatingOrderId)} className="mt-2 min-h-12 w-full rounded-xl bg-emerald-700 p-3 font-bold text-white" onClick={async()=>{setUpdatingOrderId(order.id);try{await storeOrderService.updateFulfilment(order.id,'Ready');}catch(error){setErrorMessage(error instanceof Error?error.message:'Unable to mark ready.');}finally{setUpdatingOrderId('');}}}>Mark Ready</button>}{isWalkInOrder(order) && order.payment.status === "paid" && <button type="button" onClick={() => printWalkInReceipt(order)} className="mt-2 min-h-12 w-full rounded-xl border px-4 text-sm font-black">Print Receipt</button>}{storeCountry && <WhatsAppCustomerButton canPreview={canPreviewWhatsApp} order={order} country={storeCountry} storeName={storeNameForMessages} className="mt-2 w-full" />}<OrderManagementActions order={order} editOnly /><button type="button" disabled={Boolean(updatingOrderId)} onClick={() => openCancellation(order)} className={`mt-2 min-h-12 w-full rounded-xl border px-4 text-sm font-black ${isNightMode ? 'border-rose-400/50 text-rose-200' : 'border-rose-300 bg-rose-50 text-rose-800'}`}>Cancel Order</button></article>;
                      })())}
                      {!isLoading && columnOrders.length === 0 && dailyColumn.length === 0 && <p className={`px-2 py-2 text-center text-sm font-extrabold ${isNightMode ? 'text-slate-300' : 'text-slate-600'}`}>No orders</p>}
                      {isLoading && <p className={`px-2 py-2 text-center text-sm font-extrabold ${isNightMode ? 'text-slate-300' : 'text-slate-600'}`}>Loading live orders…</p>}
                    </div>
                  </section>
                );
              })}
            </div>

            <details onToggle={event => {if(event.currentTarget.open && !dailyHistory && !loadingDailyHistory) void loadDailyHistory();}} className={`pos-completed pos-light-surface rounded-xl border px-3 py-2 ${isNightMode ? 'border-slate-700 bg-[#0b1727] text-white' : 'border-slate-300 bg-white text-slate-950'}`}>
              <summary className="min-h-11 cursor-pointer content-center text-sm font-black">Completed · {completedPeriodEntries.length} fulfilments · {dailyView}</summary>
              <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{completedPeriodEntries.map(({order,ticket}) => <div key={ticket.key}><DailyFulfilmentCard order={order} ticket={ticket} /></div>)}</div>
              {!completedPeriodEntries.length && <p className="py-2 text-sm">No completed fulfilments for this period.</p>}
              {(!dailyHistory || dailyHistory.hasMore) && <button type="button" disabled={loadingDailyHistory} onClick={() => void loadDailyHistory()} className="mr-2 mt-2 min-h-11 rounded-lg border px-3 text-sm font-bold">{loadingDailyHistory ? 'Loading…' : 'Load older completed fulfilments'}</button>}
              <button type="button" onClick={openCompletedHistory} className="mt-2 min-h-11 rounded-lg border px-3 text-sm font-bold">View Completed Orders</button>
            </details>
          </div>
        </div>
      ) : (
        <div className="flex-1 p-4 lg:p-6">
          <section className={`pos-order-browser pos-light-surface mx-auto max-w-7xl ${isNightMode ? 'bg-[#0b1727] text-white' : 'bg-white text-slate-950'}`}>
            <div className="pos-browser-view-row"><h2>{browserPeriod === 'Upcoming' ? 'Upcoming Orders' : browserPeriod === 'Today' ? 'Today’s Orders' : browserPeriod === 'Tomorrow' ? 'Tomorrow’s Orders' : historyDateBasis === 'completed' ? 'Completed Orders' : 'Order History'}</h2>
            <nav aria-label="Order fulfilment period" className="mb-3 flex flex-wrap gap-2">{(['Today','Tomorrow','Upcoming','History'] as const).map(value => <button type="button" key={value} aria-pressed={browserPeriod === value} onClick={() => {setBrowserPeriod(value); if(value === 'Upcoming') setHistoryDateKey(shiftDateKey(todayKey,1));}} className={`rounded-lg border px-3 py-2 text-sm font-bold ${browserPeriod === value ? 'bg-blue-600 text-white' : ''}`}>{value}</button>)}</nav>
            </div>
            <div className="pos-browser-toolbar">
              <label className="pos-browser-search"><Search size={16} /><span className="sr-only">Search customer or order number</span><input value={historySearch} onChange={event => setHistorySearch(event.target.value)} placeholder="Search order # or customer" /></label>
              <div hidden={searchAllDates || browserPeriod === 'Upcoming' || browserPeriod === 'Today' || browserPeriod === 'Tomorrow'} className="pos-browser-date-actions" aria-label="History date navigation">
                <div className="pos-browser-shortcuts"><button type="button" onClick={() => setHistoryDateKey(toMalaysiaDateKey())}>Today</button>
                <button type="button" onClick={() => setHistoryDateKey(shiftDateKey(toMalaysiaDateKey(), -1))}>Yesterday</button>
                </div><div className="pos-browser-calendar"><button type="button" onClick={() => setHistoryDateKey(moveBrowserDate(historyDateKey, browserMode, -1))} aria-label="Previous date"><ChevronLeft size={16} /></button>
                <label className="pos-browser-date" title="Fulfilment date · Malaysia UTC+8"><span className="sr-only">Select date</span><input type="date" value={historyDateKey} onClick={event=>{try{event.currentTarget.showPicker?.();}catch{}}} onChange={event => event.target.value && setHistoryDateKey(event.target.value)} /></label>
                <button type="button" onClick={() => setHistoryDateKey(moveBrowserDate(historyDateKey, browserMode, 1))} aria-label="Next date"><ChevronRight size={16} /></button></div>
              </div>
              {browserPeriod === 'Upcoming' && <UpcomingDateSelector value={historyDateKey} today={todayKey} onChange={setHistoryDateKey} night={isNightMode} />}
            <details className="pos-browser-filters"><summary>Filters <span aria-hidden="true">▾</span></summary><div className="pos-browser-filter-panel"><div className="mb-3 flex flex-wrap gap-2">{browserPeriod === 'History' && !searchAllDates && (['Day','Week','Month'] as const).map(value => <button type="button" key={value} aria-pressed={browserMode === value} onClick={() => setBrowserMode(value)} className={`rounded-lg border px-3 py-2 text-sm font-bold ${browserMode === value ? 'bg-blue-600 text-white' : ''}`}>{value}</button>)}
              <select aria-label="Payment status" value={browserPayment} onChange={event => setBrowserPayment(event.target.value)} className="pos-control rounded-lg border bg-transparent p-2 text-sm"><option value="">All payments</option>{['pending','processing','paid','pending_verification','failed','cancelled','rejected'].map(value => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}</select>
              <select aria-label="Fulfilment type" value={browserMethod} onChange={event => setBrowserMethod(event.target.value)} className="pos-control rounded-lg border bg-transparent p-2 text-sm"><option value="">All fulfilment types</option><option value="pickup">Pickup</option><option value="delivery">Delivery</option></select>
            </div><div className="flex flex-wrap gap-2">{historyDateBasis === 'created' ? HISTORY_FILTERS.map(filter => <button key={filter.id} type="button" onClick={() => setHistoryFilter(filter.id)} aria-pressed={historyFilter === filter.id} className={`min-h-11 rounded-full px-4 text-sm font-black ${historyFilter === filter.id ? 'bg-blue-600 text-white' : isNightMode ? 'bg-slate-800 text-slate-200' : 'bg-slate-100 text-slate-700'}`}>{filter.label}</button>) : <><button type="button" aria-pressed="true" className="min-h-11 rounded-full bg-blue-600 px-4 text-sm font-black text-white">Completed</button><button type="button" onClick={() => { setHistoryDateBasis('created'); setHistoryFilter('all'); }} className={`min-h-11 rounded-full px-4 text-sm font-black ${isNightMode ? 'bg-slate-800 text-slate-200' : 'bg-slate-100 text-slate-700'}`}>View fulfilment-date History</button></>}</div>{browserPeriod === 'History' && <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={allHistoryDates} onChange={event=>setAllHistoryDates(event.target.checked)} />Search all fulfilment dates (when searching)</label>}</div></details>
            </div>
            <div className="pos-browser-status" aria-live="polite">
              {searchPage && <span title="Number of orders shown">{historyOrderCount} order{historyOrderCount===1?'':'s'} shown</span>}
              {searchBusy && <span>Searching…</span>}
              {searchPage?.hasMore && <span>More orders may be available. Load more to continue.</span>}
              {searchAllDates && <span>Searching all fulfilment dates.</span>}
            </div>
            {searchError && <div role="alert" className="mt-2 text-sm font-bold">{searchError} <button type="button" onClick={()=>setHistoryRefreshKey(value=>value+1)} className="rounded border px-3 py-2">Try again</button></div>}
            <div className="mt-3 hidden grid-cols-6 gap-2 px-3 text-xs font-bold md:grid"><span>Order ID</span><span>Customer</span><span>Fulfilment date / time</span><span>Type</span><span>Payment status</span><span>Order status</span></div>
            {historyError && <p role="alert" className="mt-4 rounded-xl bg-rose-950 px-4 py-3 text-sm font-black text-rose-100">{historyError}</p>}
            {searchBusy && !searchPage ? <p className="py-16 text-center font-black">Loading Order History…</p> : historyRows.length === 0 ? <p className={`py-16 text-center font-black ${isNightMode ? 'text-slate-300' : 'text-slate-600'}`}>{searchBusy ? 'Searching…' : searchError ? 'Results unavailable.' : searchPage?.hasMore ? 'No matches in results checked so far. Load the next page to continue.' : 'No orders for this fulfilment period and filter.'}</p> : <div className="mt-5 space-y-2">{historyRows.map((row, index) => {
              const { order } = row;
              const isCancelled = order.fulfilmentStatus === 'Cancelled';
              const isCompleted = order.fulfilmentStatus === 'Completed';
              const historyTimestamp = historyDateBasis === 'completed' ? getOrderCompletionTimestamp(order) : order.createdAt;
              return <div key={`${row.date}:${order.id}`}>
                {(index === 0 || historyRows[index - 1].date !== row.date) && <h3 className="mt-4 border-b px-3 py-2 text-sm font-black">{formatMalaysiaBusinessDate(row.date)}</h3>}
                <details className={`rounded-2xl border px-3 py-1 ${isCancelled ? isNightMode ? 'border-rose-800 bg-rose-950/40' : 'border-rose-200 bg-rose-50' : isNightMode ? 'border-slate-700 bg-[#081321]' : 'border-slate-200 bg-slate-50'}`}><summary className="grid min-h-11 cursor-pointer grid-cols-2 items-center gap-2 text-xs font-bold md:grid-cols-6"><span>{order.orderNumber}</span><span className="break-words">{order.customerName || 'Customer'}</span><span>{row.date}<br />{row.times.join(', ') || 'Time unavailable'}</span><span className="capitalize">{row.methods.join(', ')}</span><span>Payment: {paymentStatusLabel(order.payment.status)}</span><span>{row.statuses.join(', ')}</span></summary><div className="flex items-start justify-between gap-3"><span className={`rounded-full px-3 py-1 text-xs font-black uppercase ${isCancelled ? 'bg-rose-600 text-white' : isCompleted ? 'bg-slate-600 text-white' : 'bg-blue-600 text-white'}`}>{order.fulfilmentStatus || 'Order'}</span><time className={`text-xs font-black ${isNightMode ? 'text-slate-200' : 'text-slate-600'}`}>{historyDateBasis === 'completed' ? 'Completed' : 'Created'} {formatMalaysiaTimestamp(historyTimestamp)}</time></div><h3 className="pos-readable-heading mt-3 text-xl font-black">{order.orderNumber}</h3>{order.pickupCode && <p className={`mt-2 text-sm font-black tracking-[0.16em] ${isNightMode ? 'text-blue-200' : 'text-blue-800'}`}>Pickup {order.pickupCode}</p>}<p className={`mt-2 text-sm font-bold ${isNightMode ? 'text-slate-200' : 'text-slate-700'}`}><span className="capitalize">{order.orderSource}</span> · <span className={paymentClass(order)}>{paymentStatusLabel(order.payment.status)}</span></p><dl className="mt-3 grid grid-cols-2 gap-2"><OrderFulfilmentDetails order={order} country={storeCountry || 'MY'} /></dl><ul className={`mt-3 space-y-2 border-t pt-3 ${isNightMode ? 'border-slate-700' : 'border-slate-200'}`}>{order.items.map((item, index) => <li key={`${order.id}-history-${index}`} className="font-black">{item.quantity}× {item.productName}<HealthyLunchPurchasedOptions item={item} />{item.setSnapshot ? <span className={`block pl-5 text-sm font-bold ${isNightMode ? 'text-slate-200' : 'text-slate-700'}`}>{item.setSnapshot.selectedGroups.map(selection => formatStoreOrderSetSelection(selection, storeCountry === 'SG' ? 'SGD' : 'MYR')).join(' · ')}</span> : item.selectedOptions.length > 0 && <span className={`block pl-5 text-sm font-bold ${isNightMode ? 'text-slate-200' : 'text-slate-700'}`}>{item.selectedOptions.map(option => option.optionName).join(', ')}</span>}</li>)}</ul>{order.notes && <p className="mt-3 rounded-lg bg-amber-100 px-3 py-2 text-sm font-bold text-amber-950">Note: {order.notes}</p>}{storeCountry && <WhatsAppCustomerActions order={order} country={storeCountry} storeName={storeNameForMessages} canRecordReminder={canRecordReminders} canPreview={canPreviewWhatsApp} className="mt-4" />}{isCancelled && <div className={`mt-3 rounded-xl px-3 py-3 text-sm ${isNightMode ? 'bg-rose-950 text-rose-100' : 'bg-rose-100 text-rose-950'}`}><p className="font-black">Cancellation reason</p><p className="mt-1 font-bold">{order.cancellationReason || 'Not recorded'}</p><p className="mt-2 text-xs font-bold">Cancelled {formatMalaysiaTimestamp(order.cancelledAt)}</p></div>}<OrderManagementActions order={order} onChanged={()=>setHistoryRefreshKey(key=>key+1)} /></details></div>;
            })}</div>}
            {searchPage?.hasMore && <button type="button" disabled={searchBusy} onClick={() => void loadSearchPage()} className="mt-3 rounded-lg border px-4 py-2 text-sm font-bold">{searchBusy ? 'Searching…' : 'Load more results'}</button>}
          </section>
        </div>
      )}

      </div>
      </main>}

      <footer className={`pos-light-surface mx-3 mb-3 grid gap-2 rounded-xl border px-4 py-2 sm:grid-cols-3 lg:mx-4 ${isNightMode ? 'border-slate-700 bg-[#0b1727] text-white' : 'border-slate-300 bg-white text-slate-950'}`}><div className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /><span><span className="block text-[10px] font-bold text-slate-400">Last Updated</span><span className="text-xs font-black">{lastUpdated ? lastUpdated.toLocaleTimeString() : 'Connecting…'}</span></span></div><div className="flex items-center gap-2"><Store className="h-5 w-5 text-slate-400" /><span><span className="block text-[10px] font-bold text-slate-400">Store</span><span className="text-xs font-black">{storeDisplayName}</span></span></div><div className="flex items-center gap-2"><BellRing className="h-5 w-5 text-emerald-500" /><span><span className="block text-[10px] font-bold text-slate-400">Active Online Orders</span><span className="text-xs font-black">{activeOnlineOrderCount}</span></span></div></footer>

      {cancelOrder && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/65 p-4" role="presentation"><section role="dialog" aria-modal="true" aria-labelledby="cancel-order-title" className={`pos-light-surface w-full max-w-lg rounded-2xl border p-5 shadow-2xl ${isNightMode ? 'border-slate-600 bg-[#0b1727] text-white' : 'border-slate-300 bg-white text-slate-950'}`}><div className="flex items-start justify-between gap-4"><div><p className="text-xs font-black uppercase tracking-[0.16em] text-rose-500">Preserves order record</p><h2 id="cancel-order-title" className="pos-readable-heading mt-1 text-2xl font-black">Cancel Order</h2><p className="mt-1 text-lg font-black">{cancelOrder.orderNumber}</p></div><button type="button" onClick={closeCancellation} aria-label="Close cancellation dialog" className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-400"><X className="h-5 w-5" /></button></div><p className={`mt-4 rounded-xl px-4 py-3 text-sm font-bold ${isNightMode ? 'bg-slate-800 text-slate-200' : 'bg-slate-100 text-slate-700'}`}>This removes the order from the active kitchen queue but preserves it in Order History.</p>{cancelOrder.payment.status === 'paid' && <p className="mt-3 flex gap-2 rounded-xl border border-amber-400 bg-amber-100 px-4 py-3 text-sm font-black text-amber-950"><AlertTriangle className="h-5 w-5 shrink-0" />Canceling this order does not refund the payment.</p>}<fieldset className="mt-5"><legend className="text-sm font-black">Cancellation reason</legend><div className="mt-2 grid gap-2 sm:grid-cols-2">{CANCELLATION_REASONS.map(reason => <label key={reason} className={`pos-control flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm font-bold ${cancellationChoice === reason ? 'border-rose-500 bg-rose-50 text-rose-900' : isNightMode ? 'border-slate-600 bg-slate-900' : 'border-slate-300 bg-white'}`}><input type="radio" name="cancellation-reason" value={reason} checked={cancellationChoice === reason} onChange={() => setCancellationChoice(reason)} />{reason}</label>)}</div></fieldset>{cancellationChoice === 'Other' && <label className="mt-3 block text-sm font-black">Explain the reason<textarea autoFocus maxLength={233} value={otherCancellationReason} onChange={event => setOtherCancellationReason(event.target.value)} className="pos-control mt-2 min-h-24 w-full rounded-xl border border-slate-400 bg-white p-3 text-sm font-bold text-slate-950" placeholder="Required" /></label>}<div className="mt-5 grid grid-cols-2 gap-3"><button type="button" onClick={closeCancellation} disabled={Boolean(updatingOrderId)} className={`min-h-12 rounded-xl border px-4 font-black ${isNightMode ? 'border-slate-600 text-white' : 'border-slate-300 text-slate-800'}`}>Keep Order</button><button type="button" onClick={() => void confirmCancellation()} disabled={!canConfirmCancellation || Boolean(updatingOrderId)} className="min-h-12 rounded-xl bg-rose-600 px-4 font-black text-white disabled:opacity-40">{updatingOrderId ? 'Cancelling…' : 'Confirm Cancellation'}</button></div></section></div>}
      </div>
      <div hidden={!externalOpen}>
          <section aria-labelledby="pos-order-entry-title" className="mx-auto w-full max-w-7xl bg-white text-slate-950">
            <header className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3">
              <div>
                <h2 id="pos-order-entry-title" className="text-xl font-black">Add Order</h2>
                <p className="text-xs font-bold text-slate-500">{historicalCart ? 'Historical order' : pendingCart ? 'Order · Pending payment' : externalSource === 'shopeefood' ? 'ShopeeFood · Platform Paid' : externalSource === 'walk_in' ? 'Walk-in · Paid' : externalSource === 'whatsapp' ? 'WhatsApp · Paid' : 'Other · Paid'}</p>
              </div>
              <PasteOrderButton workspaceId={workspaceId} storeId={storeId} slug={externalStore?.slug || ''} products={externalOrderableProducts} sets={externalSets} disabled={externalLoading || creatingExternal} onApply={draft=>{setExternalCart([]);setExternalOpen(false);setActiveView('history');setPosSection('orders');setPasteRequest({id:crypto.randomUUID(),draft});}} />
              <button type="button" onClick={() => { setExternalOpen(false); window.scrollTo({ top: 0 }); }} disabled={creatingExternal} className="inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2 font-bold hover:bg-slate-100 disabled:opacity-40"><ArrowLeft className="h-5 w-5" />Back to POS</button>
            </header>

            {historicalReceipt && <p role="status" className="px-4 py-2 text-sm font-bold">Historical order recorded. Reference {historicalReceipt}.</p>}
            {savedWeeklyOrder && externalStore && <div key={savedWeeklyOrder.order.id} className="border-b px-4 py-3">
              <WeeklyPosPaymentActions order={savedWeeklyOrder.order} slug={externalStore.slug}
                providers={savedWeeklyOrder.order.weeklyDayPos ? weeklyLinkProviders : []} initialWorkflow={savedWeeklyOrder.workflow} />
            </div>}
            {externalPosFullAccess && <div key={`${workspaceId}:${historicalReceipt}`}><HistoricalWeeklyOrderLookup reference={historicalReceipt} /></div>}
            <fieldset disabled={creatingExternal} className="grid shrink-0 grid-cols-2 gap-3 border-b px-4 py-3 disabled:opacity-60">
              <legend className="px-1 text-base font-black">Customer &amp; Fulfilment</legend>
              {externalPosFullAccess && <label className="col-span-2 text-xs font-bold"><input type="checkbox" checked={historicalCart} onChange={event => setHistoricalCart(event.target.checked)} /> Historical Audit</label>}
                <label className="text-xs font-bold text-slate-600">Customer name (optional)
                  <input value={externalName} onChange={event => setExternalName(event.target.value)} placeholder="Customer name (optional)" className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950" />
                </label>
                <label className="text-xs font-bold text-slate-600">Phone (optional)
                  <input type="tel" value={externalPhone} onChange={event => setExternalPhone(event.target.value)} placeholder="Phone (optional)" className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950" />
                </label>
                <label className="col-span-2 text-xs font-bold text-slate-600">Notes (optional)
                  <textarea rows={1} value={externalNotes} onChange={event => setExternalNotes(event.target.value)} placeholder="Notes (optional)" className="mt-1 block w-full resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950" />
                </label>

              <label className="text-xs font-bold text-slate-600">Source
                <select value={externalSource} onChange={event => setExternalSource(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950">
                  <option value="shopeefood">ShopeeFood</option><option value="whatsapp">WhatsApp</option><option value="walk_in">Walk-in</option><option value="other">Other</option>
                </select>
              </label>
              <label className="text-xs font-bold text-slate-600">External order number (optional)
                <input value={externalNumber} onChange={event => setExternalNumber(event.target.value)} placeholder="External order number (optional)" className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-950" />
              </label>
              <label className="text-xs font-bold text-slate-600">Fulfilment method
                <select aria-label="Fulfilment method" value={externalMethod} onChange={event => setExternalMethod(event.target.value as 'pickup' | 'delivery')} className="mt-1 block w-full rounded-lg border p-2"><option value="delivery">Delivery</option><option value="pickup">Pickup</option></select>
              </label>
              {externalMethod === 'delivery' && <div className="col-span-2 space-y-2"><PosAddressPicker label="Customer delivery address" value={externalDestination} disabled={creatingExternal} onChange={value=>{setExternalDestination(value);setExternalAddress(value.formattedAddress);}} />
                {deliveryDates.length>1&&<details className="rounded-lg border p-3 text-sm"><summary className="cursor-pointer font-bold">Different delivery addresses by date</summary>{deliveryDates.map(date=><div key={date} className="mt-3"><label className="text-xs font-bold"><input type="checkbox" checked={Boolean(externalDestinations[date])} onChange={e=>setExternalDestinations(current=>{const next={...current};if(e.target.checked)next[date]={formattedAddress:'',latitude:'',longitude:''};else delete next[date];return next;})}/> Different address for {date}</label>{externalDestinations[date]&&<PosAddressPicker label={`Delivery address for ${date}`} value={externalDestinations[date]} onChange={value=>setExternalDestinations(current=>({...current,[date]:value}))}/>}</div>)}</details>}
              </div>}
              <label className="text-xs font-bold text-slate-600">{externalMethod === 'delivery' ? 'Delivery' : 'Pickup'} date<input aria-label="Order fulfilment date" type="date" value={externalDate} onChange={event => setExternalDate(event.target.value)} className="mt-1 block w-full rounded-lg border p-2" /></label>
              <label className="text-xs font-bold text-slate-600">Exact {externalMethod} time<input aria-label="Order fulfilment time" type="time" value={externalTime} onChange={event => setExternalTime(event.target.value)} className="mt-1 block w-full rounded-lg border p-2" /></label>
              <p className="col-span-2 text-xs text-slate-600">Dates and times above apply to items without their own schedule. Each weekly meal keeps its separately selected menu source and fulfilment schedule. {externalMethod === 'delivery' ? 'Delivery is arranged externally. Confirming this order does not book Lalamove.' : 'Leave both blank for immediate pickup.'}</p>
            </fieldset>

            <div className="pos-entry-layout">
            <div role="region" aria-label="Store products" className="p-4">
              <div role="status" aria-live="polite" className="mb-3 flex justify-between rounded-lg bg-blue-50 p-3 font-bold text-blue-950"><span>{externalCart.reduce((sum,item)=>sum+item.quantity,0)} items in cart</span><span>MYR {externalFeeReady?(Math.round(((externalAppliedCode?externalAppliedCode.finalMerchandiseMinor/100:externalSubtotal-externalDiscountPreview.amountMinor/100)+Number(externalFee))*100)/100).toFixed(2):(externalSubtotal-externalDiscountPreview.amountMinor/100).toFixed(2)}{!externalFeeReady?' · delivery pending':''}</span></div>
              <div aria-label="Catalog categories" className="mb-3 grid grid-cols-3 gap-2 bg-white pb-2">
                {(['all','sets','weekly'] as const).map(category => <button key={category} type="button" aria-pressed={externalCategory === category} onClick={() => setExternalCategory(category)} className={`min-h-11 rounded-lg border px-2 py-2 text-sm font-bold ${externalCategory === category ? 'border-blue-700 bg-blue-700 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>{category === 'all' ? 'All Products' : category === 'sets' ? 'Sets' : 'Weekly'}</button>)}
              </div>
              {externalLoading && <p role="status">Loading Store catalog…</p>}
              {!externalLoading && !externalProducts.length && !externalSets.length && <p>No available products. Review Store products.</p>}
              {!externalLoading && externalCategory === 'sets' && !externalSets.length && <p className="py-6 text-sm text-slate-500">No available sets.</p>}
              {!externalLoading && externalCategory === 'weekly' && !externalProducts.some(product => product.productType === 'weekly_meal_plan') && <p className="py-6 text-sm text-slate-500">No available weekly menus.</p>}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-4">
                {externalCategory === 'all' && externalProducts.filter(product => product.productType !== 'weekly_meal_plan').map(product => (
                  <article key={product.id} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <div className="relative aspect-[16/9] shrink-0 overflow-hidden bg-slate-100">{product.photoUrl ? <img src={product.photoUrl} alt="" className="absolute inset-0 h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-xs font-bold text-slate-400">No image</div>}</div>
                    <div className="flex flex-1 flex-col gap-2 p-3">
                      <h3 className="break-words text-sm font-black">{product.name}</h3>
                      <p className="mt-auto text-sm font-bold text-slate-600">{promotionState.ready && catalogPromotion(product).discountTotal>0 ? <><del className="mr-2 text-xs font-normal">MYR {product.price.toFixed(2)}</del><span>MYR {catalogPromotion(product).discountedMerchandiseTotal.toFixed(2)}</span><small className="block">{catalogPromotion(product).promotionSnapshot.appliedPromotions.map((p:{name:string})=>p.name).join(", ")}</small></> : <>MYR {product.price.toFixed(2)}</>}</p>
                      <PosProductAdd name={product.name} quantity={externalCart.find(item=>item.key===`product:${product.id}`)?.quantity || 0} onAdd={()=>addExternalProduct(product)} onDecrease={()=>updateExternalCartQuantity(`product:${product.id}`,-1)} disabled={creatingExternal} max={externalPosFullAccess?10000:20}/>
                    </div>
                  </article>
                ))}
                {(externalCategory === 'all' || externalCategory === 'sets') && externalSets.map(set => (
                  <article key={set.id} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <div className="relative aspect-[16/9] shrink-0 overflow-hidden bg-slate-100">{set.photoUrl ? <img src={set.photoUrl} alt="" className="absolute inset-0 h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-xs font-bold text-slate-400">Set</div>}</div>
                    <div className="flex flex-1 flex-col gap-2 p-3">
                      <h3 className="break-words text-sm font-black">{set.name}</h3>
                      <p className="mt-auto text-sm font-bold text-slate-600">MYR {set.price.toFixed(2)}</p>
                      <PosProductAdd name={set.name} quantity={externalCart.find(item=>item.key===`set:${set.id}`)?.quantity || 0} onAdd={()=>addExternalSet(set)} onDecrease={()=>updateExternalCartQuantity(`set:${set.id}`,-1)} disabled={creatingExternal} max={externalPosFullAccess?10000:20}/>
                    </div>
                  </article>
                ))}
                {externalStore && externalOrderableProducts.filter(product => product.productType === 'weekly_meal_plan').map(product => <div key={product.id} hidden={externalCategory === 'sets'} className="col-span-full min-w-0"><PosWeeklyMenu defaultDate={externalDate} defaultTime={externalTime} cartFeedback={weeklyCartFeedback(product)} unrestricted={externalPosFullAccess} exactTime disabled={creatingExternal || externalLoading} product={product} products={externalOrderableProducts} store={externalStore} onAdd={(choice,time) => addExternalMenu(product,choice,time)}/></div>)}
              </div>
            </div>

            <div className="border-t bg-slate-50">
            <div className="pos-cart-panel">
            <section aria-label="Order cart" className="px-4 py-3">
              <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-black">Cart</h3><button type="button" disabled={creatingExternal || !promotionState.ready || !externalCart.length} onClick={()=>{if(!window.confirm('Clear this draft? Check View Orders first if a previous submission had a connection error.'))return;setExternalCart([]);setExternalDiscount(undefined);setExternalCode(''); setExternalMethod('pickup'); setExternalAddress('');setExternalDestination(undefined);setExternalDestinations({});setExternalQuoteState(null); setExternalDate(''); setExternalTime('');setExternalNumber('');setExternalName('');setExternalPhone('');setExternalNotes('');setHistoricalReason('');setHistoricalReceipt('');setExternalError('');externalAddTimes.current.clear();externalRequestIdRef.current=crypto.randomUUID();}} className="text-xs underline">Clear draft</button></div>
              <div className="space-y-2">
                {externalCartLines.length === 0 && <p className="py-2 text-sm text-slate-500">Cart is empty</p>}
                {externalCartLines.map((item,index) => <div key={item.key} className="rounded-lg border border-slate-200 bg-white p-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="min-w-0 basis-full sm:basis-auto sm:flex-1"><p className="text-sm font-bold">{item.label}</p><p className="text-xs text-slate-500">MYR {item.unitPrice.toFixed(2)} each</p>
                      {item.selection.healthyLunchDate && item.selection.healthyLunchDate !== item.date && <p className="text-xs text-slate-500">Menu meal from {item.selection.healthyLunchDate}</p>}</div>
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => updateExternalCartQuantity(item.key, -1)} disabled={creatingExternal} aria-label={`Decrease ${item.label} quantity`} className="h-8 w-8 rounded-lg border border-slate-300 font-black disabled:opacity-40">−</button>
                      <input type="number" min={1} max={externalPosFullAccess ? 10000 : 20} step={1} inputMode="numeric" aria-label={`${item.label} quantity`} value={item.quantity} onChange={event => setExternalCartQuantity(item.key, Number(event.target.value))} disabled={creatingExternal} className="w-20 rounded-lg border border-slate-300 px-1 text-center text-sm font-black" />
                      <button type="button" onClick={() => updateExternalCartQuantity(item.key, 1)} disabled={creatingExternal || item.quantity >= (externalPosFullAccess ? 10000 : 20)} aria-label={`Increase ${item.label} quantity`} className="h-8 w-8 rounded-lg border border-slate-300 font-black disabled:opacity-40">+</button>
                    </div>
                    <span className="min-w-20 text-right text-sm font-black">{(externalDiscountPreview.automaticPricing.promotionSnapshot.lineAdjustments[index]?.discountAmount || 0)>0 ? <><del className="block text-xs font-normal">MYR {item.lineTotal.toFixed(2)}</del><span>MYR {externalDiscountPreview.automaticPricing.promotionSnapshot.lineAdjustments[index].finalLineTotal.toFixed(2)}</span><small className="block">Automatic promotion{externalDiscount?.application==='replace'?' · replaced':''}</small></> : <>MYR {item.lineTotal.toFixed(2)}</>}</span>
                  </div>
                  {item.selection.healthyLunchDate && <p className="mt-2 text-xs font-bold">Menu source: {item.selection.healthyLunchDate}</p>}
                  {item.weeklyDayPos && externalPosFullAccess && <div className="mt-2 flex flex-wrap gap-2 text-xs"><label>Fulfilment date<input type="date" value={item.date || ''} onChange={event=>setExternalCart(cart=>cart.map(line=>line.key===item.key?{...line,date:event.target.value}:line))} /></label></div>}
                  {item.date && <p className="mt-2 text-xs font-bold">{item.selection.healthyLunchDate ? item.date : externalProducts.find(product=>product.id===item.selection.productId)?.productType==='weekly_meal_plan' ? getWeeklyDates(item.date).join(' · ') : item.date} · {item.time}</p>}
                  {item.previewError && <p role="alert" className="text-sm text-red-700">{item.previewError}</p>}
                  {!item.selection.healthyLunchPlanId && externalProducts.find(product=>product.id===item.selection.productId)?.productType!=='weekly_meal_plan' && <label className="mt-2 block text-xs font-bold"><input type="checkbox" checked={Boolean(item.scheduleOverride || item.date)} disabled={creatingExternal} onChange={event=>setExternalCart(current=>current.map(line=>line.key===item.key?{...line,scheduleOverride:event.target.checked,date:event.target.checked?externalDate:'',time:event.target.checked?externalTime:''}:line))}/> Override fulfilment schedule for this item</label>}
                  {(item.scheduleOverride || item.date || (item.weeklyDayPos && externalPosFullAccess)) && <div className="mt-2 flex flex-wrap gap-2 text-xs">{!item.selection.healthyLunchPlanId && externalProducts.find(product=>product.id===item.selection.productId)?.productType!=='weekly_meal_plan'&&<label>Item date<input type="date" disabled={creatingExternal} aria-label={`${item.label} fulfilment date`} value={item.date || ''} onChange={event=>setExternalCart(current=>current.map(line=>line.key===item.key?{...line,date:event.target.value}:line))} className="block rounded border p-2"/></label>}<label>Fulfilment time<input type="time" disabled={creatingExternal} aria-label={`${item.label} fulfilment time`} value={item.time || ''} onChange={event=>setExternalCart(current=>current.map(line=>line.key===item.key?{...line,time:event.target.value}:line))} className="block rounded border p-2"/></label></div>}
                  {item.selection.setId && externalSets.find(set=>set.id===item.selection.setId)?.groups.map(group=><fieldset key={group.id} disabled={creatingExternal} className="mt-2 border-t pt-2 text-xs"><legend className="font-bold">{group.name} · choose {group.selectionCount}{group.required?' (required)':''}</legend>{group.options.map(option=>{const product=externalProducts.find(product=>product.id===option.productId);return product && <label key={option.productId} className="mr-3 inline-flex items-center gap-1 py-1"><input type={group.selectionCount===1?'radio':'checkbox'} name={`${item.key}-${group.id}`} checked={item.selection.selectedSetItems?.some(choice=>choice.groupId===group.id&&choice.productId===option.productId)||false} onChange={()=>updateExternalSetChoice(item.key,group.id,option.productId,group.selectionCount)}/>{product.name}{option.priceAdjustment?` (+${option.priceAdjustment.toFixed(2)})`:''}</label>})}</fieldset>)}
                  {item.selection.productId && externalProducts.find(product => product.id === item.selection.productId)?.optionGroupIds.map(groupId => {
                    const group = externalOptionGroups.find(candidate => candidate.id === groupId);
                    return group && <fieldset key={group.id} disabled={creatingExternal} className="mt-2 border-t pt-2 text-xs disabled:opacity-60"><legend className="font-bold">{group.name}{group.required ? ' (required)' : ''}</legend><div className="flex flex-wrap gap-3">{group.options.filter(option => option.available).map(option => <label key={option.id} className="flex items-center gap-1"><input type={group.selectionType === 'single' ? 'radio' : 'checkbox'} name={`${item.key}-${group.id}`} checked={item.selection.selectedOptions.some(choice => choice.groupId === group.id && choice.optionId === option.id)} onChange={() => toggleExternalOption(item.key, group, option.id)} />{option.name}</label>)}</div></fieldset>;
                  })}
                </div>)}
              </div>

            </section>

            <footer className="border-t bg-white px-4 py-3">
              {externalMethod==='delivery'&&<section aria-label="Delivery estimate" className="mb-3 rounded-lg border p-3 text-sm">
                <div className="flex justify-between font-bold"><span>{historicalCart ? 'Historical delivery fee' : 'Delivery estimate'}</span><span>{historicalCart ? (externalFeeReady ? `MYR ${Number(externalFee).toFixed(2)}` : 'Enter fee') : externalQuoting ? 'Getting quote…' : externalQuote ? `MYR ${externalQuote.customerDeliveryFee.toFixed(2)}` : 'Unavailable'}</span></div>
                <p className="mt-1 text-xs text-slate-500">{historicalCart ? 'Enter the recorded fee for externally arranged delivery.' : 'Quote only. No Lalamove booking is created.'}</p>
                {externalQuote&&<><p className="text-xs text-slate-500">Provider estimate: MYR {externalQuote.providerDeliveryFee.toFixed(2)} · Valid until {new Date(externalQuote.expiresAt).toLocaleTimeString('en-MY')}</p>{externalQuote.days.length>1&&externalQuote.days.map(day=><p key={`${day.date}_${day.time}`} className="text-xs">{day.date} {day.time} · MYR {day.customerDeliveryFee.toFixed(2)}{day.freeDeliveryApplied?' · Free delivery applied':''}</p>)}</>}
                {externalQuoteError&&<p role="alert" className="mt-2 text-amber-800">{externalQuoteError} {externalPosFullAccess?'Use a manual fee below if quotation is unavailable.':''}</p>}
                {!historicalCart&&!externalQuote&&!externalQuoting&&externalCart.length>0&&<button type="button" className="mt-2 rounded border px-3 py-2 font-bold" onClick={()=>{setExternalManualFee(false);setExternalQuoteState(null);setExternalQuoteError('');setExternalQuoting(true);const key=externalQuoteKey;void storeOrderService.quotePosDelivery(JSON.parse(key)).then(quote=>{if(key===externalQuoteKeyRef.current)setExternalQuoteState({quote,key});}).catch(error=>{if(key===externalQuoteKeyRef.current)setExternalQuoteError(error.message);}).finally(()=>{if(key===externalQuoteKeyRef.current)setExternalQuoting(false);});}}>Refresh estimate</button>}
                {externalPosFullAccess && !externalQuote && !externalQuoting && <div className="mt-2"><label className="font-bold"><input type="checkbox" disabled={historicalCart} checked={externalManualFee} onChange={e=>{setExternalManualFee(e.target.checked);setExternalOverrideKey(externalQuoteKey);}}/> Manual delivery fee</label>{externalManualFee&&<div className="mt-2 grid gap-2"><label>Customer delivery fee (MYR)<input aria-label="Manual delivery fee" type="number" min="0" max="100000" step="0.01" value={externalFeeAmount} onChange={e=>setExternalFeeAmount(e.target.value)} className="ml-2 w-28 rounded border p-2"/></label><label>Reason<input aria-label="Manual delivery fee reason" value={externalFeeReason} maxLength={240} onChange={e=>setExternalFeeReason(e.target.value)} className="ml-2 rounded border p-2"/></label></div>}</div>}
              </section>}
              {externalPosFullAccess && !historicalCart && externalSource!=='shopeefood' && <PosPromotionCodeControl code={externalCode} onChange={setExternalCode} state={externalCodeState} disabled={creatingExternal}/>}
              <ManualDiscountControl value={externalDiscount} onChange={setExternalDiscount} items={externalDiscountItems} authorized={externalPosFullAccess && externalStore?.currency==='MYR' && !historicalCart} promotions={promotionState.promotions} now={promotionState.now} disabled={creatingExternal || !promotionState.ready || !externalCart.length} />
              {!promotionState.ready && <p role="status">{promotionState.error || "Loading automatic promotion pricing…"}</p>}
              {externalDiscountPreview.error && <p role="alert" className="mb-2 text-sm text-red-700">{externalDiscountPreview.error}</p>}
              <dl className="mb-3 space-y-1 text-sm"><div className="flex justify-between"><dt>Product subtotal</dt><dd>MYR {externalSubtotal.toFixed(2)}</dd></div><div className="flex justify-between"><dt>Automatic promotions</dt><dd>−MYR {(externalDiscountPreview.automaticAmountMinor/100).toFixed(2)}</dd></div><div className="flex justify-between"><dt>Manual discount</dt><dd>−MYR {(externalDiscountPreview.manualAmountMinor/100).toFixed(2)}</dd></div><div className="flex justify-between"><dt>Delivery fee</dt><dd>{externalFeeReady?`MYR ${Number(externalFee).toFixed(2)}`:'Pending estimate'}</dd></div><div className="flex justify-between border-t pt-2 text-base font-black"><dt>Grand total</dt><dd>{externalFeeReady?`MYR ${(Math.round((externalSubtotal-externalDiscountPreview.amountMinor/100+Number(externalFee))*100)/100).toFixed(2)}`:'Pending delivery fee'}</dd></div></dl>
              {canChoosePayment && !historicalCart && <label className="mb-2 block text-sm font-bold">Payment workflow
                <select value={!weeklyCart && !ordinaryPending ? 'external' : weeklyPaymentWorkflow} onChange={event=>{
                  setOrdinaryPending(event.target.value !== 'external');
                  if (event.target.value !== 'external') setWeeklyPaymentWorkflow(event.target.value as WeeklyPaymentWorkflow);
                }} className="ml-2 rounded border p-2">
                  {!weeklyCart && <option value="external">Existing externally-paid workflow</option>}
                  <option value="pending">Save as Pending Payment</option><option value="manual">Manual Payment</option>
                  {weeklyCart && weeklyLinkProviders.length > 0 && <option value="link">Generate Payment Link</option>}
                </select>
              </label>}
              {historicalCart ? <div className="mb-2 space-y-1 text-sm">
                <p>Records this entire cart for historical audit only. No payment confirmation, sales recognition, customer notification or delivery booking is created. Ordinary products use configured prices at entry; weekly meals use the selected menu snapshot.</p>
                {fullWeekCart && <p role="status">Keep 5-Day Plans separate from historical audit entries.</p>}
                <label className="block font-bold">Historical order reason
                  <input value={historicalReason} onChange={event => setHistoricalReason(event.target.value)} maxLength={500} className="mt-1 block w-full rounded-lg border p-2" />
                </label>
              </div> : !pendingCart && <p className="mb-2 text-xs font-bold">Payment status: {externalSource==='shopeefood'?'Platform paid':'Paid externally'} · Confirm only after payment is received.</p>}
              {fullWeekCart && ordinaryPending && !weeklyCart && <p role="status">5-Day Plans retain the existing externally-paid workflow. <button type="button" className="underline" onClick={()=>setOrdinaryPending(false)}>Choose existing externally-paid workflow</button></p>}
              {!hasRequiredExternalOptions && <p className="mb-2 text-sm text-amber-800">Choose the required product options to continue.</p>}
              {externalError && <p id="pos-order-entry-error" role="alert" className="mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-bold text-red-800">{externalError}</p>}
              <button type="button" onClick={() => void createExternalOrder()} disabled={creatingExternal || (Boolean(externalCode.trim())&&!externalAppliedCode) || !promotionState.ready || Boolean(externalDiscountPreview.error) || (fullWeekCart && ordinaryPending && !weeklyCart) || (historicalCart && !historicalCartReady) || !externalFeeReady || !externalCart.length || !hasRequiredExternalOptions || externalLoading || externalCartLines.some(item=>Boolean(item.previewError))} aria-busy={creatingExternal} aria-describedby={externalError ? 'pos-order-entry-error' : undefined} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-3 text-base font-black text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500">
                {creatingExternal && <LoaderCircle aria-hidden="true" className="h-5 w-5 animate-spin" />}{creatingExternal ? 'Creating…' : historicalCart ? 'Record Historical Order' : pendingCart ? (weeklyPaymentWorkflow === 'pending' ? 'Save as Pending Payment' : 'Save and continue to payment') : 'Confirm Order'}
              </button>
            </footer>
            </div>
            </div>
            </div>
          </section>
      </div>
    </section>
  );
}

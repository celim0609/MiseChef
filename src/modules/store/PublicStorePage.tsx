import { LunchAddress, LunchCartSummary } from './LunchGroupDelivery';
import { lunchCall, lunchEnabled, type LunchGroup } from './services/lunchGroupService';
import CompactDeliverySchedule from './CompactDeliverySchedule';
import DeliveryTimeSelect from './DeliveryTimeSelect';
import { deliveryTimeSelectionReducer, emptyDeliveryTimeSelection, finalDeliveryTime, hasDeliveryOverrides, type DeliveryDaySelection } from './deliveryTimeSelection';
import { isDeliveryTimeWithinHours } from '../../../functions/deliveryTimePolicy.js';
import { GroupDeliveryStoreLink } from './PublicGroupDeliveryPage';
import { readWeeklyShare, weeklyShareChoice, weeklySharePhoto, weeklySharePreviewDate } from '../../../functions/weeklyMenuSharing.js';
import {promotionCodeService} from './services/promotionCodeService';
import type {PromotionCodeSnapshot} from './promotionCodeTypes';
import PromotionCodeSummary from './PromotionCodeSummary';
import {normalizePromotionCode, malaysiaPromotionDay} from '../../../functions/promotionCodePricing.js';
import { weeklyPricing } from '../../../functions/storeWeeklyMealPlan.js';
import { resolveSelectionMealOptions, mealOptionSurcharge } from '../../../functions/healthyLunchOptions.js';
import MealOptionSummary from './MealOptionSummary';
import { HealthyLunchCheckoutDates } from './HealthyLunchCheckoutDates';
import HealthyLunchMenu, { type HealthyLunchChoice } from './HealthyLunchMenu';
import { addDatedHealthyLunchLine, groupFulfilmentSchedule, selectionAllowsDate, usesScheduledCheckout, commonPickupTimes, applySharedTime, checkoutDayGroups, scheduleDateLabel, deliveryFeeLabel, type DraftFulfilment } from './storeOrderFulfilments';
import { isWeeklyMealPlan, WEEKLY_DAYS, getWeeklyDates, getWeeklyPickupTimes, validateWeeklyMealPlan, weeklyCartError, datedWeeks, hasDatedMenu, hasRotationMenu, isHealthyLunchWeekBlocked, isDatedWeekOpen, fullWeekDateStore, fullWeekServiceDatesAvailable, weekRangeLabel, validateWeeklyStructure, resolvePlanMeal, resolveHealthyLunchDay, hasEmbeddedMenu, isFullWeekSelection } from '../../../functions/storeWeeklyMealPlan.js';
import { cartAllowsFulfilmentDate, currentFulfilmentDate } from '../../../functions/storeProductAvailability.js';
import { useEffect, useMemo, useRef, useState, useReducer, type FormEvent } from 'react';
import { GoogleAuthProvider, signInWithPopup, signInWithRedirect, type User } from 'firebase/auth';
import {
  ArrowRight,
  Banknote,
  CheckCircle2,
  Clock3,
  Compass,
  CreditCard,
  Landmark,
  Loader2,
  MapPin,
  MessageCircle,
  Minus,
  PackageOpen,
  Plus,
  QrCode,
  ShoppingCart,
  Store as StoreIcon,
  Truck,
  X
} from 'lucide-react';
import { formatRegionCurrency, getRegionConfiguration } from '../../regions';
import StorePaymentCheckout from './StorePaymentCheckout';
import PaymentOrderSummary from './PaymentOrderSummary';
import { isCurlecPaymentLinkRolloutEnabled, shouldUseCurlecPaymentLink } from './paymentProviders/curlecPaymentLinkRollout';
import { customerContactService, storePaymentService, storeService } from './services';
import { publicPromotionService, type PublicPromotion } from './services/publicPromotionService';
import { getPromotionOfferLabel, getPromotionSavingsEstimate } from './promotionCheckoutPreview';
import { storeDeliveryService, type DeliveryQuote } from './services/deliveryService';
import DeliveryDayAddress from './DeliveryDayAddress';
import { getSelectedPlace, searchMalaysiaPlaces, type PlaceSuggestion } from './services/googlePlaces';
import { customerDeliveryFeeChanged, quoteHasSufficientLifetime } from './deliveryQuoteFreshness';
import {
  calculateStoreOptionAdjustedPrice,
  formatStoreOptionSelectionRequirement,
  formatPickupDateLabel,
  formatPickupTimeLabel,
  isAfterOrderCutoff,
  getStoreOptionSelectionLimits,
  getStorePaymentMethodLabel,
  getPickupTimeSlots,
  getValidPickupDates,
  storePaymentMethodRequiresReceipt,
  validateStoreProductOptionSelections
} from './storeModel';
import { resolvePublicStoreProduct } from './storeProductVisibility';
import {
  calculateStoreSetAnalysis,
  getDefaultStoreSetSelections,
  getStoreSetUnavailableReason,
  validateStoreSetSelections
} from './storeSetModel';
import { getBusinessWhatsAppUrl } from './selling';
import { getCustomerOrderConfirmationCopy } from './customerOrderConfirmation';
import { auth } from '../../firebase';
import { beginStoreCustomerSession, setClaimEnvelope, type StoreClaimEnvelope } from './storeCustomerSession';
import type {
  CartSelection,
  PublicStoreData,
  PublicStoreOrderResult,
  PublicGroupOrder,
  PublicOrderGroupContext,
  StorePaymentProviderId,
  StorePaymentMethodId,
  StorePaymentSession,
  StoreProduct,
  StoreSet
} from './types';

// Payment Links are used only when Meta's embedded browser is the actual
// checkout surface. Safari/Chrome keep the existing Curlec Standard Checkout.
const isMetaInAppBrowser = () => /Instagram|FBAN|FBAV|FBIOS|FB_IAB/i.test(navigator.userAgent || '');

interface CartLine extends CartSelection {
  key: string;
}

type CheckoutRecovery = {
  slug: string;
  provider: StorePaymentProviderId;
  paymentSessionId: string;
  checkoutAccessToken: string;
  session?: StorePaymentSession;
};

type PaymentReturnReconciliation = {
  provider: StorePaymentProviderId;
  paymentSessionId: string;
  checkoutAccessToken: string;
  timedOut: boolean;
  weeklyPos?: boolean;
  abandoned?: boolean;
};

type SelectedDeliveryDestination = {
  formattedAddress: string;
  latitude: string;
  longitude: string;
};

const CHECKOUT_RECOVERY_KEY_PREFIX = 'misechef_checkout_recovery_v1:';
const GROUP_DRAFT_KEY_PREFIX = 'misechef_group_checkout_draft_v1:';
const STORE_DRAFT_KEY_PREFIX = 'misechef_store_checkout_draft_v1:';
const CURLEC_RETURN_POLL_INTERVAL_MS = 2_000;
const CURLEC_RETURN_MAX_POLLS = 30;

const readCheckoutRecovery = (key: string, slug: string): CheckoutRecovery | null => {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(key) || '') as Partial<CheckoutRecovery>;
    if (parsed.slug !== slug
      || typeof parsed.provider !== 'string'
      || typeof parsed.paymentSessionId !== 'string'
      || typeof parsed.checkoutAccessToken !== 'string'
      || !parsed.paymentSessionId
      || !parsed.checkoutAccessToken) return null;
    return parsed as CheckoutRecovery;
  } catch {
    return null;
  }
};

const GroupPickupContext = ({ group, country }: {
  group: Pick<PublicOrderGroupContext, 'name' | 'hostName' | 'pickupDate' | 'pickupSession' | 'pickupLocationName'>;
  country: PublicStoreData['store']['country'];
}) => (
  <section className="rounded-2xl border border-secondary/25 bg-secondary/10 p-4">
    <p className="font-sans text-[10px] font-extrabold uppercase tracking-[0.18em] text-secondary">Group Pickup</p>
    <h4 className="mt-2 font-display text-xl font-bold text-primary">{group.name}</h4>
    {group.hostName && <p className="mt-1 font-sans text-xs font-extrabold text-primary">Hosted by {group.hostName}</p>}
    <p className="mt-3 font-sans text-sm font-bold leading-relaxed text-on-surface-variant">
      {formatPickupDateLabel(group.pickupDate, country)}<br />
      {group.pickupSession}<br />
      {group.pickupLocationName}
    </p>
    <p className="mt-3 font-sans text-xs font-extrabold leading-relaxed text-primary">This is a Group Order.<br />Pickup is coordinated with your Group Host.</p>
  </section>
);

const selectionKey = (productId: string, selectedOptions: CartSelection['selectedOptions']) => (
  `${productId}:${selectedOptions.map(option => `${option.groupId}=${option.optionId}x${option.quantity || 1}`).sort().join('|')}`
);

const getPaymentActionLabel = (methodId: StorePaymentMethodId) => {
  if (methodId === 'stripe' || methodId === 'curlec') return 'Continue to Secure Payment';
  if (methodId === 'cash_on_pickup') return 'Place Order';
  return 'Continue to Payment';
};

function PaymentMethodIcon({ methodId }: { methodId: StorePaymentMethodId }) {
  const iconClassName = 'h-5 w-5';
  if (methodId === 'cash_on_pickup') return <Banknote className={iconClassName} aria-hidden="true" />;
  if (methodId === 'stripe' || methodId === 'curlec') return <CreditCard className={iconClassName} aria-hidden="true" />;
  if (methodId === 'bank_transfer') return <Landmark className={iconClassName} aria-hidden="true" />;
  return <QrCode className={iconClassName} aria-hidden="true" />;
}

export default function PublicStorePage({ slug, productSlug, setId, promotionId, groupOrder, currentUser }: { slug: string; productSlug?: string; setId?: string; promotionId?: string; groupOrder?: PublicGroupOrder; currentUser?: User | null }) {
  const [lunchGroupId, setLunchGroupId] = useState(() => lunchEnabled ? new URLSearchParams(window.location.search).get('lunchGroup') || '' : '');
  const [lunchGroup, setLunchGroup] = useState<LunchGroup>();
  const [lunchAddress, setLunchAddress] = useState({placeId: '', unit: ''});
  const [lunchAddresses, setLunchAddresses] = useState<Record<string,{placeId:string;unit:string}>>({});
  const lunchAttempt = useRef(crypto.randomUUID());
  useEffect(()=>{if(lunchGroup){setPickupDate(lunchGroup.dates[0]);setFulfilmentMethod('pickup');}},[lunchGroup?.groupId]);
  useEffect(() => { if (!lunchGroupId) return; let live = true; void lunchCall<LunchGroup>('get', {groupId:lunchGroupId}).then(g => {if(g.storeSlug!==slug)throw new Error('This group belongs to a different Store.');if(live)setLunchGroup(g);}).catch(e => {if(live)setCheckoutError((e as Error).message);}); return () => {live=false;}; }, [lunchGroupId]);
  const catalogueTopRef = useRef<HTMLElement | null>(null);
  const hotDealsSectionRef = useRef<HTMLElement | null>(null);
  const catalogueEndRef = useRef<HTMLDivElement | null>(null);
  const mainSectionRef = useRef<HTMLElement | null>(null);
  const setsSectionRef = useRef<HTMLElement | null>(null);
  const drinksSectionRef = useRef<HTMLElement | null>(null);
  const checkoutSectionRef = useRef<HTMLElement | null>(null);
  const paymentStageRef = useRef<HTMLElement | null>(null);
  const confirmationRef = useRef<HTMLElement | null>(null);
  const restoredStoreDraftSlugRef = useRef('');
  const [data, setData] = useState<PublicStoreData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [configuringProduct, setConfiguringProduct] = useState<StoreProduct | null>(null);
  const [configuringSet, setConfiguringSet] = useState<StoreSet | null>(null);
  const [configuredSetItems, setConfiguredSetItems] = useState<Record<string, string[]>>({});
  const [configuredOptions, setConfiguredOptions] = useState<Record<string, string[]>>({});
  const [cart, setCart] = useState<CartLine[]>([]);
  const [promotionCodeInput,setPromotionCodeInput]=useState('');
  const [promotionCodePreview,setPromotionCodePreview]=useState<{binding:string;snapshot:PromotionCodeSnapshot}|null>(null);
  const [promotionCodeMessage,setPromotionCodeMessage]=useState('');
  const [isApplyingCode,setIsApplyingCode]=useState(false);
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [lineSchedule, setLineSchedule] = useState<Record<string, { date: string; time: string }>>({});
  const [pickupDate, setPickupDate] = useState('');
  const [pickupTime, setPickupTime] = useState('');
  const [pickupSession, setPickupSession] = useState('');
  const [pickupLocationId, setPickupLocationId] = useState('');
  const [fulfilmentMethod, setFulfilmentMethod] = useState<'pickup' | 'delivery'>('pickup');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [deliverySelection, updateDeliverySelection] = useReducer(deliveryTimeSelectionReducer, undefined, emptyDeliveryTimeSelection);
  const {generalTime: deliveryTime, days: deliveryDays} = deliverySelection;
  const setDeliveryTime = (time: string) => updateDeliverySelection({type:'general',time});
  const [deliveryMode, setDeliveryMode] = useState<'preorder' | 'instant'>('preorder');
  const [deliveryAddressQuery, setDeliveryAddressQuery] = useState('');
  const [deliveryDestination, setDeliveryDestination] = useState<SelectedDeliveryDestination | null>(null);
  const [deliveryUnit, setDeliveryUnit] = useState('');
  const [deliveryInstructions, setDeliveryInstructions] = useState('');
  const [deliverySuggestions, setDeliverySuggestions] = useState<PlaceSuggestion[]>([]);
  const [deliveryAddressError, setDeliveryAddressError] = useState('');
  const [isSearchingDeliveryAddress, setIsSearchingDeliveryAddress] = useState(false);
  const [isSelectingDeliveryAddress, setIsSelectingDeliveryAddress] = useState(false);
  const [deliveryQuote, setDeliveryQuote] = useState<DeliveryQuote | null>(null);
  const [isCalculatingDelivery, setIsCalculatingDelivery] = useState(false);
  const [isRefreshingDeliveryQuote, setIsRefreshingDeliveryQuote] = useState(false);
  const [deliveryPriceConfirmation, setDeliveryPriceConfirmation] = useState<{ previousFee: number; currentFee: number } | null>(null);
  const [notes, setNotes] = useState('');
  const [paymentMethodId, setPaymentMethodId] = useState<StorePaymentMethodId>('stripe');
  const [checkoutError, setCheckoutError] = useState('');
  const [isPlacingOrder, setIsPlacingOrder] = useState(false);
  const [paymentSession, setPaymentSession] = useState<StorePaymentSession | null>(null);
  const [placedOrder, setPlacedOrder] = useState<PublicStoreOrderResult | null>(null);
  const [claimableGuestOrder, setClaimableGuestOrder] = useState<StoreClaimEnvelope | null>(null);
  const [paymentReturnReconciliation, setPaymentReturnReconciliation] = useState<PaymentReturnReconciliation | null>(null);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [isCatalogueCartVisible, setIsCatalogueCartVisible] = useState(true);
  const [activeCatalogueSection, setActiveCatalogueSection] = useState<'all' | 'main' | 'sets' | 'drinks' | 'promotions'>('all');
  const [publicPromotions, setPublicPromotions] = useState<PublicPromotion[]>([]);
  const [arePromotionsLoaded, setArePromotionsLoaded] = useState(false);
  const [isHostInfoOpen, setIsHostInfoOpen] = useState(false);
  const [isAccountSuggestionDismissed, setIsAccountSuggestionDismissed] = useState(false);
  const paymentStageKey = paymentSession?.paymentSessionId || '';
  const usesCurlecPaymentLink = (Boolean(promotionCodeInput.trim()) && paymentMethodId === 'curlec' && isCurlecPaymentLinkRolloutEnabled()) || shouldUseCurlecPaymentLink({
    paymentMethodId,
    isMetaInAppBrowser: isMetaInAppBrowser(),
    rolloutEnabled: isCurlecPaymentLinkRolloutEnabled()
  });
  const confirmationKey = placedOrder ? `${placedOrder.orderNumber}:${placedOrder.paymentStatus}` : '';
  const checkoutRecoveryKey = `${CHECKOUT_RECOVERY_KEY_PREFIX}${window.location.pathname}`;
  const storeDraftKey = `${STORE_DRAFT_KEY_PREFIX}${slug}${lunchGroupId ? `:lunch:${lunchGroupId}` : ''}`;
  const deliveryPlacesSessionRef = useRef(crypto.randomUUID());
  const deliveryQuoteRequestRef = useRef(0);
  const deliveryDestinationSelectionRef = useRef(0);
  const checkoutAttemptIdRef = useRef(crypto.randomUUID());
  const paymentStartRef = useRef(false);

  const requestedProduct = useMemo(() => (
    resolvePublicStoreProduct(data?.products || [], productSlug)
  ), [data?.products, productSlug]);
  const deliveryRemarks = [
    deliveryUnit.trim() ? `Unit / Floor: ${deliveryUnit.trim()}` : '',
    deliveryInstructions.trim() ? `Instructions: ${deliveryInstructions.trim()}` : ''
  ].filter(Boolean).join('\n');

  useEffect(() => {
    if (!paymentStageKey) return;
    const frame = window.requestAnimationFrame(() => {
      paymentStageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [paymentStageKey]);

  useEffect(() => {
    if (!confirmationKey) return;
    const frame = window.requestAnimationFrame(() => {
      confirmationRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [confirmationKey]);

  useEffect(() => {
    const restorePaymentCtaAfterProviderBack = (event: PageTransitionEvent) => {
      // Safari can restore this Store page from its back/forward cache after
      // location.assign() has left for Curlec. React state is restored too, so
      // the outbound redirect lock would otherwise remain set indefinitely.
      // A normal reload starts with an unlocked CTA, and a recognized provider
      // return owns paymentReturnReconciliation, so only clear a persisted
      // page when no authoritative payment reconciliation is in progress.
      if (!event.persisted || paymentReturnReconciliation) return;
      paymentStartRef.current = false;
      setIsPlacingOrder(false);
    };
    window.addEventListener('pageshow', restorePaymentCtaAfterProviderBack);
    return () => window.removeEventListener('pageshow', restorePaymentCtaAfterProviderBack);
  }, [paymentReturnReconciliation]);

  useEffect(() => {
    if (deliveryAddressQuery.trim().length < 3 || (deliveryDestination && deliveryAddressQuery === deliveryDestination.formattedAddress)) {
      setDeliverySuggestions([]);
      setIsSearchingDeliveryAddress(false);
      return;
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      setIsSearchingDeliveryAddress(true);
      setDeliveryAddressError('');
      searchMalaysiaPlaces(deliveryAddressQuery, deliveryPlacesSessionRef.current, controller.signal)
        .then(setDeliverySuggestions)
        .catch(error => {
          if (error instanceof DOMException && error.name === 'AbortError') return;
          setDeliverySuggestions([]);
          setDeliveryAddressError(error instanceof Error ? error.message : 'Address search is temporarily unavailable.');
        })
        .finally(() => setIsSearchingDeliveryAddress(false));
    }, 250);
    return () => { controller.abort(); window.clearTimeout(timeout); };
  }, [deliveryDestination, deliveryAddressQuery]);

  useEffect(() => {
    let isCancelled = false;
    setIsLoading(true);
    setHasError(false);

    storeService.getPublicStore(slug, setId)
      .then(storeData => {
        if (isCancelled) return;
        setData(storeData);
        const initialPickupDate = groupOrder?.pickupDate || (storeData ? getValidPickupDates(storeData.store).find(date => getPickupTimeSlots(storeData.store, date).length > 0) || '' : '');
        setPickupDate(initialPickupDate);
        setPickupTime(groupOrder ? '' : (storeData ? getPickupTimeSlots(storeData.store, initialPickupDate)[0] || '' : ''));
        setPickupSession(groupOrder?.pickupSession || storeData?.store.pickupSessions[0] || '');
        setPickupLocationId(groupOrder?.pickupLocationId || storeData?.store.pickupLocations[0]?.id || '');
        const preOrder = storeData?.store.delivery?.fulfilment.preOrder;
        setDeliveryDate(storeData && preOrder ? getValidPickupDates({ ...storeData.store, orderDays: preOrder.orderDays, earliestPickupDays: Math.max(1, preOrder.earliestDays) as typeof preOrder.earliestDays, maximumAdvanceDays: preOrder.maximumAdvanceDays, unavailableDates: preOrder.unavailableDates })[0] || '' : '');
        updateDeliverySelection({type:'reset'});
        setPaymentMethodId(storeData?.store.paymentMethods.find(
          method => method.enabled && method.id !== 'cash_on_pickup'
        )?.id || 'stripe');
      })
      .catch(() => {
        if (!isCancelled) {
          setData(null);
          setHasError(true);
        }
      })
      .finally(() => {
        if (!isCancelled) setIsLoading(false);
      });

    return () => {
      isCancelled = true;
    };
  }, [groupOrder?.id, slug, setId]);

  useEffect(() => {
    if (!currentUser) {
      setCustomerName('');
      setPhone('');
      setCustomerEmail('');
      return;
    }

    let cancelled = false;
    customerContactService.load(currentUser.uid).then(contact => {
      if (cancelled) return;
      setCustomerName(current => current || contact.name || currentUser.displayName?.trim() || '');
      setPhone(current => current || contact.phone);
      setCustomerEmail(current => current || contact.email || currentUser.email?.trim() || '');
    }).catch(() => {
      if (cancelled) return;
      setCustomerName(current => current || currentUser.displayName?.trim() || '');
      setCustomerEmail(current => current || currentUser.email?.trim() || '');
    });
    return () => { cancelled = true; };
  }, [currentUser?.uid]);

  useEffect(() => {
    if (!data || !groupOrder?.id) return;
    const key = `${GROUP_DRAFT_KEY_PREFIX}${groupOrder.id}`;
    try {
      const parsed = JSON.parse(sessionStorage.getItem(key) || '') as {
        groupId?: string;
        cart?: CartLine[];
        customerName?: string;
        phone?: string;
        customerEmail?: string;
        notes?: string;
        paymentMethodId?: StorePaymentMethodId;
      };
      sessionStorage.removeItem(key);
      if (parsed.groupId !== groupOrder.id || !Array.isArray(parsed.cart)) return;
      setCart(parsed.cart.filter(line => line && typeof line.key === 'string' && typeof line.productId === 'string'));
      setCustomerName(current => typeof parsed.customerName === 'string' && parsed.customerName ? parsed.customerName : current);
      setPhone(current => typeof parsed.phone === 'string' && parsed.phone ? parsed.phone : current);
      setCustomerEmail(current => typeof parsed.customerEmail === 'string' && parsed.customerEmail ? parsed.customerEmail : current);
      setNotes(typeof parsed.notes === 'string' ? parsed.notes : '');
      if (parsed.paymentMethodId && data.store.paymentMethods.some(method => method.enabled && method.id === parsed.paymentMethodId)) {
        setPaymentMethodId(parsed.paymentMethodId);
      }
    } catch {
      sessionStorage.removeItem(key);
    }
  }, [data, groupOrder?.id]);

  useEffect(() => {
    if (!data || groupOrder) return;
    try {
      const parsed = JSON.parse(sessionStorage.getItem(storeDraftKey) || '') as {
        slug?: string;
        cart?: CartLine[];
        customerName?: string;
        phone?: string;
        customerEmail?: string;
        notes?: string;
        paymentMethodId?: StorePaymentMethodId;
      };
      if (parsed.slug === slug && Array.isArray(parsed.cart)) {
        setCart(parsed.cart.filter(line => line && typeof line.key === 'string' && typeof line.productId === 'string'));
        setCustomerName(current => typeof parsed.customerName === 'string' && parsed.customerName ? parsed.customerName : current);
        setPhone(current => typeof parsed.phone === 'string' && parsed.phone ? parsed.phone : current);
        setCustomerEmail(current => typeof parsed.customerEmail === 'string' && parsed.customerEmail ? parsed.customerEmail : current);
        setNotes(typeof parsed.notes === 'string' ? parsed.notes : '');
        if (parsed.paymentMethodId && data.store.paymentMethods.some(method => method.enabled && method.id === parsed.paymentMethodId)) {
          setPaymentMethodId(parsed.paymentMethodId);
        }
      }
    } catch {
      sessionStorage.removeItem(storeDraftKey);
    } finally {
      restoredStoreDraftSlugRef.current = slug;
    }
  }, [data, groupOrder, slug, storeDraftKey]);

  useEffect(() => {
    if (groupOrder || restoredStoreDraftSlugRef.current !== slug) return;
    if (cart.length === 0) {
      sessionStorage.removeItem(storeDraftKey);
      return;
    }
    sessionStorage.setItem(storeDraftKey, JSON.stringify({
      slug,
      cart,
      customerName,
      phone,
      customerEmail,
      notes,
      paymentMethodId
    }));
  }, [cart, customerEmail, customerName, groupOrder, notes, paymentMethodId, phone, slug, storeDraftKey]);

  useEffect(() => {
    const sections = [
      ['main', mainSectionRef.current],
      ['sets', setsSectionRef.current],
      ['drinks', drinksSectionRef.current]
    ] as const;
    const visibleSections = sections.filter((entry): entry is readonly ['main' | 'sets' | 'drinks', HTMLElement] => Boolean(entry[1]));
    if (visibleSections.length === 0 || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => {
      const visible = entries
        .filter(entry => entry.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      const section = visibleSections.find(([, element]) => element === visible?.target);
      if (section) setActiveCatalogueSection(section[0]);
    }, { rootMargin: '-20% 0px -65% 0px', threshold: [0.05, 0.4] });
    visibleSections.forEach(([, element]) => observer.observe(element));
    const updateTopSection = () => {
      if ((catalogueTopRef.current?.getBoundingClientRect().top || 0) >= -8) setActiveCatalogueSection('all');
    };
    window.addEventListener('scroll', updateTopSection, { passive: true });
    updateTopSection();
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', updateTopSection);
    };
  }, [data]);

  useEffect(() => {
    const updateCatalogueCartVisibility = () => {
      const top = catalogueTopRef.current?.getBoundingClientRect();
      const end = catalogueEndRef.current?.getBoundingClientRect();
      if (!top || !end) return;
      setIsCatalogueCartVisible(top.top < window.innerHeight && end.top > 0);
    };
    window.addEventListener('scroll', updateCatalogueCartVisibility, { passive: true });
    window.addEventListener('resize', updateCatalogueCartVisibility);
    updateCatalogueCartVisibility();
    return () => {
      window.removeEventListener('scroll', updateCatalogueCartVisibility);
      window.removeEventListener('resize', updateCatalogueCartVisibility);
    };
  }, [data]);

  const verifyPayment = async (
    provider: StorePaymentProviderId,
    paymentSessionId: string,
    checkoutAccessToken: string
  ) => {
    const result = await storePaymentService.getResult(
      slug,
      provider,
      paymentSessionId,
      checkoutAccessToken
    );
    if (['paid', 'pending_verification'].includes(result.paymentStatus)) {
      if (!currentUser && !result.groupOrder) {
        setClaimableGuestOrder({ slug, provider, paymentSessionId, checkoutAccessToken });
      }
      setPlacedOrder(result);
      setPaymentSession(null);
      setCart([]);
      setNotes('');
    setPromotionCodeInput('');setPromotionCodePreview(null);setPromotionCodeMessage('');
      setCheckoutError('');
      sessionStorage.removeItem(storeDraftKey);
      return;
    }
    if (['pending', 'processing'].includes(result.paymentStatus)) {
      setCheckoutError('Your payment is still processing. Please check again in a moment.');
      return;
    }
    throw new Error('Payment was not completed. Please choose a payment method and try again.');
  };

  const saveGuestOrder = async () => {
    if (!claimableGuestOrder || !auth) {
      setCheckoutError('Google sign-in is temporarily unavailable. Please try again.');
      return;
    }
    const returnTo = `/store/${store.slug}`;
    if (!beginStoreCustomerSession(returnTo) || !setClaimEnvelope(claimableGuestOrder)) {
      setCheckoutError('This order could not be prepared to save. Please refresh and try again.');
      return;
    }
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    } catch (error) {
      const code = typeof error === 'object' && error && 'code' in error ? String(error.code) : '';
      if (code === 'auth/popup-blocked') {
        try {
          const provider = new GoogleAuthProvider();
          provider.setCustomParameters({ prompt: 'select_account' });
          await signInWithRedirect(auth, provider);
          return;
        } catch {
          // The claim envelope intentionally remains available for a retry.
        }
      }
      setCheckoutError('Google sign-in was not completed. Your order is still available to save.');
    }
  };

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.has('payment_session_id') || query.has('payment_intent') || query.has('razorpay_payment_link_id')) return;
    const recovery = readCheckoutRecovery(checkoutRecoveryKey, slug);
    if (!recovery) return;
    let cancelled = false;
    storePaymentService.getResult(
      recovery.slug,
      recovery.provider,
      recovery.paymentSessionId,
      recovery.checkoutAccessToken
    ).then(result => {
      if (cancelled) return;
      if (['paid', 'pending_verification'].includes(result.paymentStatus)) {
        if (!currentUser && !result.groupOrder) {
          setClaimableGuestOrder({
            slug: recovery.slug,
            provider: recovery.provider,
            paymentSessionId: recovery.paymentSessionId,
            checkoutAccessToken: recovery.checkoutAccessToken
          });
        }
        setPlacedOrder(result);
        setPaymentSession(null);
      } else if (['pending', 'processing'].includes(result.paymentStatus) && recovery.session) {
        setPaymentSession(recovery.session);
      } else {
        sessionStorage.removeItem(checkoutRecoveryKey);
      }
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [checkoutRecoveryKey, slug, currentUser]);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const returnedProvider = query.get('payment_provider')
      || (query.has('payment_intent') ? 'stripe' : query.has('razorpay_payment_link_id') ? 'curlec' : '');
    const returnedPaymentSessionId = query.get('payment_session_id')
      || query.get('payment_intent')
      || query.get('razorpay_payment_link_id');
    const returnedCheckoutAccessToken = query.get('payment_access_token');
    if (!returnedProvider || !returnedPaymentSessionId || !returnedCheckoutAccessToken) return;
    const isCurlecPaymentLinkReturn = returnedProvider === 'curlec' && query.has('razorpay_payment_link_id');
    const wasCancelled = query.get('payment_cancelled') === '1';
    const isWeeklyPosPaymentReturn = returnedProvider === 'stripe' && query.get('weekly_pos_payment') === '1';
    sessionStorage.setItem(checkoutRecoveryKey, JSON.stringify({
      slug,
      provider: returnedProvider,
      paymentSessionId: returnedPaymentSessionId,
      checkoutAccessToken: returnedCheckoutAccessToken
    } satisfies CheckoutRecovery));
    if (isWeeklyPosPaymentReturn && wasCancelled) {
      sessionStorage.removeItem(checkoutRecoveryKey);
      setIsCheckoutOpen(true);
      setPaymentSession(null);
      setCheckoutError('');
      setPaymentReturnReconciliation({
        provider: 'stripe', paymentSessionId: returnedPaymentSessionId,
        checkoutAccessToken: returnedCheckoutAccessToken, timedOut: false, weeklyPos: true, abandoned: true,
      });
      const cleanUrl = new URL(window.location.href);
      window.history.replaceState({}, '', `${cleanUrl.pathname}${cleanUrl.hash}`);
      return;
    }
    if (isCurlecPaymentLinkReturn || isWeeklyPosPaymentReturn) {
      // A Payment Link opens a full-page provider flow, so its return is a fresh
      // Store page. Re-open the existing checkout context before reading state.
      // The payment session is intentionally not restored: it must never offer
      // another payment CTA while the signed webhook result is being reconciled.
      setIsCheckoutOpen(true);
      setPaymentSession(null);
      setCheckoutError('');
      setPaymentReturnReconciliation({
        provider: returnedProvider,
        paymentSessionId: returnedPaymentSessionId,
        checkoutAccessToken: returnedCheckoutAccessToken,
        timedOut: false,
        ...(isWeeklyPosPaymentReturn ? { weeklyPos: true } : {}),
      });
      const cleanUrl = new URL(window.location.href);
      cleanUrl.search = '';
      window.history.replaceState({}, '', `${cleanUrl.pathname}${cleanUrl.hash}`);

      let cancelled = false;
      const reconcileReturn = async () => {
        for (let poll = 0; poll < CURLEC_RETURN_MAX_POLLS; poll += 1) {
          const result = await storePaymentService.getResult(
            slug,
            returnedProvider,
            returnedPaymentSessionId,
            returnedCheckoutAccessToken
          );
          if (cancelled) return;
          if (['paid', 'pending_verification'].includes(result.paymentStatus)) {
            setPlacedOrder(result);
            setPaymentReturnReconciliation(null);
            setCart([]);
            setNotes('');
    setPromotionCodeInput('');setPromotionCodePreview(null);setPromotionCodeMessage('');
            sessionStorage.removeItem(storeDraftKey);
            return;
          }
          if (!['pending', 'processing'].includes(result.paymentStatus)) {
            throw new Error('Payment was not completed. Please choose a payment method and try again.');
          }
          if (poll + 1 < CURLEC_RETURN_MAX_POLLS) {
            await new Promise<void>(resolve => window.setTimeout(resolve, CURLEC_RETURN_POLL_INTERVAL_MS));
          }
        }
        if (!cancelled) {
          setPaymentReturnReconciliation(current => current ? { ...current, timedOut: true } : current);
          setCheckoutError('Your payment is still processing. Please check again in a moment.');
        }
      };
      void reconcileReturn().catch(error => {
        if (cancelled) return;
        setPaymentReturnReconciliation(current => current ? { ...current, timedOut: true } : current);
        setCheckoutError(error instanceof Error ? error.message : 'We could not verify this payment yet.');
      });
      return () => { cancelled = true; };
    }
    setIsPlacingOrder(true);
    const cancelReturnedPayment = returnedProvider === 'curlec'
      ? Promise.resolve()
      : storePaymentService.cancel(
        slug,
        returnedProvider,
        returnedPaymentSessionId,
        returnedCheckoutAccessToken
      );
    const returnAction = wasCancelled
      ? cancelReturnedPayment.then(() => {
        sessionStorage.removeItem(checkoutRecoveryKey);
        setPaymentSession(null);
        setCheckoutError('Payment was cancelled. Your order has not been paid. You can try again.');
      })
      : verifyPayment(returnedProvider, returnedPaymentSessionId, returnedCheckoutAccessToken);
    returnAction
      .catch(error => {
        setCheckoutError(error instanceof Error ? error.message : 'We could not verify this payment yet.');
      })
      .finally(() => {
        setIsPlacingOrder(false);
        const cleanUrl = new URL(window.location.href);
        cleanUrl.search = '';
        window.history.replaceState({}, '', `${cleanUrl.pathname}${cleanUrl.hash}`);
      });
  // verifyPayment intentionally resolves the payment identified by the current URL once.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkoutRecoveryKey, slug]);

  const optionGroupsById = useMemo(
    () => new Map(data?.optionGroups.map(group => [group.id, group]) || []),
    [data]
  );

  const cartDetails = useMemo(() => cart.map(line => {
    const set = line.setId ? data?.sets.find(candidate => candidate.id === line.setId) : undefined;
    const catalogueProduct = data?.products.find(candidate => candidate.id === line.productId);
    const product = catalogueProduct && hasEmbeddedMenu(catalogueProduct) && line.healthyLunchDate ? resolveHealthyLunchDay(catalogueProduct, data!.products, line.healthyLunchDate) : catalogueProduct;
    const options = line.selectedOptions.map(selection => {
      const group = optionGroupsById.get(selection.groupId);
      const option = group?.options.find(candidate => candidate.id === selection.optionId);
      return { group, option, selection };
    });
    const setSelections = line.selectedSetItems || [];
    const setAnalysis = set ? calculateStoreSetAnalysis(set, data?.products || [], setSelections) : null;
    let mealOptionDays = [];
    let mealOptionError = '';
    try { mealOptionDays = resolveSelectionMealOptions(line, data?.products || [], line.healthyLunchWeekMonday || (fulfilmentMethod === 'delivery' ? deliveryDate : pickupDate)); } catch (error) { mealOptionError = (error as Error).message; }
    let weeklyPriceSnapshot = null;
    try { weeklyPriceSnapshot = product?.productType === 'weekly_meal_plan' && !line.healthyLunchDate ? weeklyPricing(product, data?.products || [], (fulfilmentMethod === 'delivery' ? deliveryDate : pickupDate) || line.healthyLunchWeekMonday) : null; } catch (error) { mealOptionError = (error as Error).message; }
    const baseUnitPrice = setAnalysis?.sellingPrice ?? calculateStoreOptionAdjustedPrice(
      weeklyPriceSnapshot?.finalWeeklyPrice ?? product?.price ?? 0, options.flatMap(item => Array(item.selection.quantity || 1).fill(item.option?.priceAdjustment || 0))
    );
    const unitPrice = mealOptionDays.length ? (Math.round(baseUnitPrice * 100) + mealOptionSurcharge(mealOptionDays)) / 100 : baseUnitPrice;
    const setItems = setSelections.map(selection => ({
      group: set?.groups.find(group => group.id === selection.groupId),
      product: data?.products.find(candidate => candidate.id === selection.productId),
      adjustment: set?.groups.find(group => group.id === selection.groupId)
        ?.options.find(option => option.productId === selection.productId)?.priceAdjustment || 0
    }));
    return { line, product, set, options, weeklyPriceSnapshot, setItems, mealOptionDays, mealOptionError, unitPrice, lineTotal: mealOptionDays.length ? Math.round(unitPrice * 100) * line.quantity / 100 : unitPrice * line.quantity };
  }), [cart, data, optionGroupsById, fulfilmentMethod, deliveryDate, pickupDate]);

  const configuredProductPrice = useMemo(() => {
    if (!configuringProduct) return 0;
    const adjustments = configuringProduct.optionGroupIds.flatMap(groupId => {
      const group = optionGroupsById.get(groupId);
      return (configuredOptions[groupId] || []).map(optionId => (
        group?.options.find(candidate => candidate.id === optionId && candidate.available)
          ?.priceAdjustment || 0
      ));
    });
    return calculateStoreOptionAdjustedPrice(configuringProduct.price, adjustments);
  }, [configuredOptions, configuringProduct, optionGroupsById]);

  const configuredSelections = useMemo<CartSelection['selectedOptions']>(() => (
    Object.keys(configuredOptions).flatMap(groupId => Object.entries(
      configuredOptions[groupId].reduce<Record<string, number>>((counts, optionId) => ({
        ...counts, [optionId]: (counts[optionId] || 0) + 1
      }), {})
    ).map(([optionId, quantity]) => ({ groupId, optionId, ...(Number(quantity) > 1 ? { quantity: Number(quantity) } : {}) })))
  ), [configuredOptions]);

  const configuredSelectionError = useMemo(() => {
    if (!configuringProduct || !data) return '';
    return validateStoreProductOptionSelections(
      configuringProduct,
      data.optionGroups,
      configuredSelections
    );
  }, [configuredSelections, configuringProduct, data]);

  const configuredSetSelections = useMemo<NonNullable<CartSelection['selectedSetItems']>>(() => (
    (Object.entries(configuredSetItems) as Array<[string, string[]]>)
      .flatMap(([groupId, productIds]) => productIds.map(productId => ({ groupId, productId })))
  ), [configuredSetItems]);
  const configuredSetAnalysis = useMemo(() => configuringSet && data
    ? calculateStoreSetAnalysis(configuringSet, data.products, configuredSetSelections)
    : null, [configuredSetSelections, configuringSet, data]);
  const configuredSetError = useMemo(() => configuringSet && data
    ? validateStoreSetSelections(configuringSet, data.products, configuredSetSelections)
    : '', [configuredSetSelections, configuringSet, data]);

  const hasAvailableProductOptions = (product: StoreProduct) => (
    (!isWeeklyMealPlan(product) || Boolean(data && !groupOrder && !(hasDatedMenu(product) ? validateWeeklyStructure(product) : validateWeeklyMealPlan(product, data.products, data.store.id)))) && product.optionGroupIds.every(groupId => {
      const group = optionGroupsById.get(groupId);
      if (!group) return false;
      if (!group.available) return true;
      const { minimum, maximum } = getStoreOptionSelectionLimits(group);
      return group.options.some(option => option.available) && minimum <= maximum;
    })
  );

  const promotionCodeBinding=JSON.stringify([slug,cart,pickupDate,deliveryDate,fulfilmentMethod,lineSchedule,pickupTime,deliveryTime,currentUser?.uid,normalizePromotionCode(promotionCodeInput),groupOrder?.shareCode,data?.products,publicPromotions,malaysiaPromotionDay(new Date())]);
  const appliedPromotionCode=promotionCodePreview?.binding===promotionCodeBinding?promotionCodePreview.snapshot:null;
  const applyPromotionCode=async()=>{
    if(isApplyingCode) return;
    setIsApplyingCode(true);setPromotionCodeMessage('');setPromotionCodePreview(null);
    try {
      const result=await promotionCodeService.preview(slug,normalizePromotionCode(promotionCodeInput),cart.map(({key,...line})=>line),fulfilmentMethod==='delivery'?deliveryDate:pickupDate,groupOrder?.shareCode,{fulfilmentMethod,pickupLocationId,pickupDate,pickupTime,fulfilmentMode:deliveryMode,...(checkoutFulfilments?{fulfilments:checkoutFulfilments}:{})});
      if((result.snapshot.merchandiseSubtotalMinor ?? result.snapshot.eligibleSubtotalMinor)!==Math.round(cartTotal*100)) throw new Error('Product prices changed. Refresh the Store before applying your code.');
      setPromotionCodePreview({binding:promotionCodeBinding,snapshot:result.snapshot});
      checkoutAttemptIdRef.current=crypto.randomUUID();
    } catch(error) {setPromotionCodeMessage((error as Error).message);} finally {setIsApplyingCode(false);}
  };
  const cartTotal = cartDetails.reduce((sum, item) => sum + item.lineTotal, 0);
  const cartPromotionEstimates = cartDetails.filter(item => !item.weeklyPriceSnapshot || item.weeklyPriceSnapshot.legacyPrice || item.weeklyPriceSnapshot.discount.type === 'none').reduce<Array<{ label: string; savings: number }>>((estimates, item) => {
    if (!item.product) return estimates;
    const promotion = publicPromotions.find(candidate => candidate.productId === item.product!.id);
    if (!promotion) return estimates;
    const savings = getPromotionSavingsEstimate({ promotion, quantity: item.line.quantity, baseProductPrice: item.weeklyPriceSnapshot?.finalWeeklyPrice ?? item.product.price, merchandiseSubtotal: cartTotal });
    if (savings <= 0) return estimates;
    const label = getPromotionOfferLabel(promotion);
    const existing = estimates.find(estimate => estimate.label === label);
    if (existing) existing.savings += savings;
    else estimates.push({ label, savings });
    return estimates;
  }, []);
  const cartPromotionEstimate = cartPromotionEstimates.reduce((sum, estimate) => sum + estimate.savings, 0);
  const estimatedMerchandiseTotal = appliedPromotionCode ? appliedPromotionCode.finalMerchandiseMinor/100 : Math.max(0, cartTotal - cartPromotionEstimate);
  const deliveryQuoteMinimumValidityMs = Math.max(0, Number(deliveryQuote?.quote.minimumValidityMs || 5_000));
  const hasDisplayableDeliveryQuote = Boolean(
    deliveryQuote?.quote.quotationId
      && Number.isFinite(deliveryQuote.quote.customerDeliveryFee)
  );
  const deliveryQuoteHasSufficientLifetime = Boolean(
    hasDisplayableDeliveryQuote
      && quoteHasSufficientLifetime({ expiresAt: deliveryQuote!.quote.expiresAt, minimumValidityMs: deliveryQuoteMinimumValidityMs })
  );
  const customerDeliveryFee = hasDisplayableDeliveryQuote ? deliveryQuote!.quote.customerDeliveryFee : 0;
  const checkoutMerchandiseSubtotal = hasDisplayableDeliveryQuote
    ? deliveryQuote!.merchandiseSubtotal
    : estimatedMerchandiseTotal;
  const checkoutTotal = checkoutMerchandiseSubtotal + customerDeliveryFee;
  const deliveryQuoteReady = fulfilmentMethod !== 'delivery' || (hasDisplayableDeliveryQuote && !isRefreshingDeliveryQuote);
  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  const paymentMethods = data?.store.paymentMethods.filter(
    method => method.enabled && method.id !== 'cash_on_pickup'
  ) || [];
  const drinkProductIds = useMemo(() => new Set(
    (data?.sets || []).flatMap(set => set.groups.flatMap(group => /drink/i.test(group.name)
      ? group.options.map(option => option.productId)
      : []))
  ), [data?.sets]);
  const drinkProducts = useMemo(() => (data?.products || []).filter(product => !lunchGroupId && drinkProductIds.has(product.id)), [data?.products, drinkProductIds,lunchGroupId]);
  const mainProducts = useMemo(() => (data?.products || []).filter(product => !drinkProductIds.has(product.id) && (!lunchGroupId || Boolean(lunchGroup?.eligibleProducts[product.id]))), [data?.products, drinkProductIds,lunchGroupId,lunchGroup]);
  const promotionByProduct = useMemo(() => new Map(publicPromotions.map(item => [item.productId, item])), [publicPromotions]);
  const requestedPromotion = useMemo(() => promotionId ? publicPromotions.find(item => item.id === promotionId) || null : null, [promotionId, publicPromotions]);
  const promotionProducts = useMemo(() => (data?.products || []).filter(product => promotionByProduct.has(product.id)), [data?.products, promotionByProduct]);
  useEffect(() => { setArePromotionsLoaded(false); void publicPromotionService.list(slug).then(setPublicPromotions).catch(() => setPublicPromotions([])).finally(() => setArePromotionsLoaded(true)); }, [slug]);
  const [healthyChoices, setHealthyChoices] = useState<Record<string, { mode: 'week' | 'day'; date: string }>>({});
  const healthyDateStore = (method: string) => {
    const store = data!.store;
    const preOrder = store.delivery?.fulfilment.preOrder;
    return method === 'delivery' && preOrder ? { ...store, orderDays: preOrder.orderDays, earliestPickupDays: Math.max(1, preOrder.earliestDays) as typeof preOrder.earliestDays, maximumAdvanceDays: preOrder.maximumAdvanceDays, unavailableDates: preOrder.unavailableDates } : store;
  };
  const availableHealthyDays = (plan: StoreProduct, now = new Date(), includeMissing = false): string[] => {
    const store = data!.store;
    const preOrder = store.delivery?.fulfilment.preOrder;
    const dates = [...new Set([
      ...(store.pickupEnabled ? getValidPickupDates(store, now).filter(date => getPickupTimeSlots(store, date, now).length) : []),
      ...(store.delivery?.enabled && preOrder?.enabled ? getValidPickupDates(healthyDateStore('delivery'), now).filter(date => Date.parse(`${date}T${preOrder.deliveryHours.to}:00+08:00`) > now.getTime()) : [])
    ])].sort();
    return dates.filter(date => { const meal = resolveHealthyLunchDay(plan, data!.products, date); return (includeMissing && plan.rotationCycleLength !== undefined && !meal && !plan.healthyLunchBlockedDates?.includes(date) && new Date(`${date}T00:00:00Z`).getUTCDay() >= 1 && new Date(`${date}T00:00:00Z`).getUTCDay() <= 5) || meal?.available && (hasEmbeddedMenu(plan) || selectionAllowsDate({ productId: meal.id, quantity: 1, selectedOptions: [] }, data!.products, date)); });
  };
  const availablePlanMondays = (plan: StoreProduct, method: string, now = new Date(), includeMissing = false): string[] => {
    const store = healthyDateStore(method);
    if (method === 'pickup' ? !store.pickupEnabled : !store.delivery?.enabled || !store.delivery.fulfilment.preOrder.enabled) return [];
    const dates = getValidPickupDates(fullWeekDateStore(store, plan), now);
    return (plan.weeklyWeeks !== undefined ? datedWeeks(plan).map(week => week.startMonday) : dates.filter(date => getWeeklyDates(date).length === 5))
      .filter(monday => !validateWeeklyMealPlan(plan, data!.products, store.id, includeMissing && plan.rotationCycleLength !== undefined ? undefined : monday) && (!hasDatedMenu(plan) || isDatedWeekOpen(store, monday, now)) && !isHealthyLunchWeekBlocked(plan, monday)
        && (hasDatedMenu(plan) ? fullWeekServiceDatesAvailable(fullWeekDateStore(store, plan), monday, getValidPickupDates, now) : getWeeklyDates(monday).every(date => dates.includes(date)))
        && (method === 'delivery' ? store.delivery?.fulfilment.preOrder.enabled : getWeeklyPickupTimes(fullWeekDateStore(store, plan), monday, getValidPickupDates, getPickupTimeSlots, now, plan).length > 0));
  };
  const weeklyCartPlan = data?.products.find(product => cart.some(line => line.productId === product.id && isFullWeekSelection(line, data!.products)) && isWeeklyMealPlan(product));
  const restrictedWeekdays = new Set(cart.map(line => data?.products.find(product => product.id === line.productId)?.availableDay || 'all').filter(day => day !== 'all'));
  const requiresMultipleDays = Boolean(weeklyCartPlan) || cart.some(line => line.healthyLunchDate) || restrictedWeekdays.size > 1;
  const healthyDayCart = cart.some(line => line.healthyLunchDate);
  const multiScheduleEnabled = !groupOrder && (healthyDayCart || usesScheduledCheckout(cart.length, Boolean(weeklyCartPlan), Boolean(groupOrder), fulfilmentMethod === 'delivery' && deliveryMode === 'instant'));
  useEffect(() => { if (requiresMultipleDays && deliveryMode === 'instant') setDeliveryMode('preorder'); }, [requiresMultipleDays, deliveryMode]);
  const getCheckoutPickupTimes = (date: string) => data ? weeklyCartPlan
    ? getWeeklyPickupTimes(fullWeekDateStore(data.store, weeklyCartPlan), date, getValidPickupDates, getPickupTimeSlots, new Date(), weeklyCartPlan)
    : getPickupTimeSlots(data.store, date) : [];
  const [pickupClock, setPickupClock] = useState(() => new Date());
  useEffect(() => {
    if (!data) return;
    const refresh = () => setPickupClock(new Date());
    const timer = window.setInterval(refresh, 1000);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [data?.store.id, data?.store.orderCutoffTime]);
  const validPickupDates = useMemo(
    () => data ? (weeklyCartPlan ? availablePlanMondays(weeklyCartPlan, 'pickup', pickupClock) : getValidPickupDates(data.store, pickupClock)).filter(date => (multiScheduleEnabled || cartAllowsFulfilmentDate(cart, data.products, date)) && (!weeklyCartPlan || getWeeklyDates(date).length === 5)) : [],
    [data, cart, multiScheduleEnabled, pickupClock]
  );
  const pickupDatesWithTimes = useMemo(
    () => data ? validPickupDates.filter(date => getPickupTimeSlots(data.store, date).length > 0) : [],
    [data, validPickupDates]
  );
  const afterOrderCutoff = Boolean(data && isAfterOrderCutoff(data.store, pickupClock));
  useEffect(() => {
    if (afterOrderCutoff && deliveryMode === 'instant') {
      setDeliveryMode('preorder');
      if (!data?.store.delivery?.fulfilment.preOrder.enabled) setFulfilmentMethod('pickup');
    }
  }, [afterOrderCutoff, deliveryMode, data?.store.delivery?.fulfilment.preOrder.enabled]);
  const validDeliveryDates = useMemo(() => {
    const preOrder = data?.store.delivery?.fulfilment.preOrder;
    return data && preOrder ? (weeklyCartPlan ? availablePlanMondays(weeklyCartPlan, 'delivery', pickupClock) : getValidPickupDates({ ...data.store, orderDays: preOrder.orderDays, earliestPickupDays: Math.max(1, preOrder.earliestDays) as typeof preOrder.earliestDays, maximumAdvanceDays: preOrder.maximumAdvanceDays, unavailableDates: preOrder.unavailableDates }, pickupClock))
      .filter(date => (multiScheduleEnabled || cartAllowsFulfilmentDate(cart, data.products, date)) && (!weeklyCartPlan || getWeeklyDates(date).length === 5)) : [];
  }, [data, cart, multiScheduleEnabled, pickupClock]);
  useEffect(() => {
    if (!groupOrder && !pickupDatesWithTimes.includes(pickupDate)) {
      const nextDate = pickupDatesWithTimes[0] || '';
      setPickupDate(nextDate);
      setPickupTime(data && nextDate ? getCheckoutPickupTimes(nextDate)[0] || '' : '');
    }
  }, [data, groupOrder, pickupDatesWithTimes, pickupDate]);
  useEffect(() => {
    if (!validDeliveryDates.includes(deliveryDate)) setDeliveryDate(validDeliveryDates[0] || '');
  }, [validDeliveryDates, deliveryDate]);
  useEffect(() => {
    if (weeklyCartPlan) {
      if (!getCheckoutPickupTimes(pickupDate).includes(pickupTime)) setPickupTime(getCheckoutPickupTimes(pickupDate)[0] || '');
    }
  }, [data, weeklyCartPlan, pickupDate, pickupTime]);
  const weeklyCheckoutError = data ? weeklyCartError(cart, data.products)
    || (weeklyCartPlan ? validateWeeklyMealPlan(weeklyCartPlan, data.products, data.store.id, fulfilmentMethod === 'delivery' ? deliveryDate : pickupDate)
      || (groupOrder ? 'Weekly Meal Plans cannot join Group Orders.' : '') : '') : '';
  const selectedFulfilmentDate = fulfilmentMethod === 'delivery'
    ? (deliveryMode === 'instant' ? currentFulfilmentDate(getRegionConfiguration(data?.store.country).timeZone) : deliveryDate)
    : pickupDate;
  const scheduleDateStore = data ? weeklyCartPlan ? fullWeekDateStore(healthyDateStore(fulfilmentMethod), weeklyCartPlan) : healthyDateStore(fulfilmentMethod) : null;
  const scheduleDates = scheduleDateStore ? getValidPickupDates(scheduleDateStore, pickupClock) : [];
  const selectedWeekMonday = fulfilmentMethod === 'delivery' ? deliveryDate : pickupDate;
  const scheduleRows = multiScheduleEnabled ? (weeklyCartPlan ? WEEKLY_DAYS.map((day, index) => ({ key: `weekly_${day}`, itemIndex: 0, label: resolvePlanMeal(weeklyCartPlan, data!.products, selectedWeekMonday, day)?.name || day,
    dates: [getWeeklyDates(fulfilmentMethod === 'delivery' ? deliveryDate : pickupDate)[index]].filter(date => hasDatedMenu(weeklyCartPlan) ? Boolean(scheduleDateStore && fullWeekServiceDatesAvailable(scheduleDateStore, selectedWeekMonday, getValidPickupDates, pickupClock)) : scheduleDates.includes(date)) }))
    : cart.map((line, index) => ({ key: `line_${index}_${line.productId || line.setId}`, itemIndex: index,
      label: cartDetails[index]?.product?.name || 'Set',
      dates: scheduleDates.filter(date => data && (!line.healthyLunchDate || line.healthyLunchDate === date) && selectionAllowsDate(line, data.products, date)) }))) : [];
  const rowValue = (row: typeof scheduleRows[number]) => {
    const selected = lineSchedule[row.key];
    const date = row.dates.includes(selected?.date) ? selected.date : row.dates[0] || '';
    return { date, time: fulfilmentMethod === 'delivery' ? finalDeliveryTime(deliverySelection, date) : pickupTime };
  };
  const dayGroups = checkoutDayGroups(scheduleRows.map(row => ({ ...row, date: rowValue(row).date })));
  const sharedPickupTimes = commonPickupTimes(dayGroups.map(group => group.date), date => data ? getPickupTimeSlots(data.store, date) : []);
  useEffect(() => {
    if (multiScheduleEnabled && fulfilmentMethod === 'pickup' && !sharedPickupTimes.includes(pickupTime)) setPickupTime(sharedPickupTimes[0] || '');
  }, [multiScheduleEnabled, fulfilmentMethod, sharedPickupTimes.join('|'), pickupTime]);
  let proposedFulfilments: DraftFulfilment[] | undefined;
  let scheduleError = '';
  if (multiScheduleEnabled) {
    try {
      proposedFulfilments = groupFulfilmentSchedule(scheduleRows.map(row => {
        const value = rowValue(row);
        return { date: value.date, time: value.time, itemIndexes: [row.itemIndex], ...(fulfilmentMethod === 'delivery' && deliveryDays[value.date]?.destination ? { destination: deliveryDays[value.date].destination } : {}) };
      }));
      if (fulfilmentMethod === 'pickup' && !sharedPickupTimes.includes(pickupTime)) throw new Error('Choose a pickup time available on every selected day.');
      if (weeklyCartPlan && cart[0]?.selectedMealOptions?.length && cart[0].healthyLunchWeekMonday !== selectedWeekMonday) throw new Error('The service week changed. Remove the plan and select its meal options again.');
      if (weeklyCartPlan && hasDatedMenu(weeklyCartPlan) && (!isDatedWeekOpen(data!.store, selectedWeekMonday, pickupClock) || isHealthyLunchWeekBlocked(weeklyCartPlan, selectedWeekMonday))) throw new Error('This 5-Day Plan is closed.');
      if (weeklyCartPlan && (hasDatedMenu(weeklyCartPlan) ? !scheduleDateStore || !fullWeekServiceDatesAvailable(scheduleDateStore, selectedWeekMonday, getValidPickupDates, pickupClock) : proposedFulfilments.some(entry => !scheduleDates.includes(entry.date)))) throw new Error('Choose an available Monday–Friday week.');
      if (weeklyCartPlan && proposedFulfilments.length !== 5) throw new Error('Choose an available Monday–Friday week.');
      if (fulfilmentMethod === 'delivery' && deliveryMode !== 'preorder') throw new Error('Choose Pre-order delivery for scheduled meals.');
      if (fulfilmentMethod === 'delivery' && proposedFulfilments.some(entry => entry.destination && (!entry.destination.formattedAddress.trim() || !entry.destination.latitude || !entry.destination.longitude))) throw new Error('Select a delivery location and full address for every day.');
      const hours = data?.store.delivery?.fulfilment.preOrder.deliveryHours;
      if (fulfilmentMethod === 'delivery' && proposedFulfilments.some(entry => !isDeliveryTimeWithinHours(entry.time, hours) || entry.date <= new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).format(new Date()))) throw new Error('Choose delivery times within Store hours.');
    } catch (error) { scheduleError = error instanceof Error ? error.message : 'Choose available days and a time.'; }
  }
  const activeDeliveryDates = dayGroups.map(group => group.date);
  const deliveryOverrides = fulfilmentMethod === 'delivery' && hasDeliveryOverrides(deliverySelection, activeDeliveryDates);
  if (deliveryOverrides && !deliverySelection.overridesConfirmed) scheduleError = 'Confirm the per-date delivery time overrides before continuing.';
  const checkoutFulfilments = proposedFulfilments && (proposedFulfilments.length > 1 || weeklyCartPlan || healthyDayCart || fulfilmentMethod === 'delivery') ? proposedFulfilments : fulfilmentMethod === 'delivery' ? [{ date: deliveryDate, time: deliveryTime, itemIndexes: cart.map((_, index) => index) }] : undefined;
  const scheduleKey = JSON.stringify(proposedFulfilments);
  const cartDateAllowed = Boolean(data && !weeklyCheckoutError && (multiScheduleEnabled ? !scheduleError : cartAllowsFulfilmentDate(cart, data.products, selectedFulfilmentDate)));

  const selectedPickupLocation = data?.store.pickupLocations.find(
    location => location.id === pickupLocationId
  );
  const selectedPaymentMethod = data?.store.paymentMethods.find(
    method => method.id === paymentMethodId && method.enabled && method.id !== 'cash_on_pickup'
  );

  const addConfiguredProduct = (product: StoreProduct, selectedOptions: CartSelection['selectedOptions'], mealChoice?: HealthyLunchChoice) => {
    const selectedMealOptions = mealChoice?.selectedMealOptions || [];
    const key = selectionKey(product.id, selectedOptions) + (mealChoice ? `_${mealChoice.date}_${selectedMealOptions.map(choice => `${choice.serviceDate}:${choice.optionGroupId}:${choice.optionId}`).sort().join('|')}` : '');
    if (data && (weeklyCartError([...cart.filter(line => line.key !== key), { productId: product.id, selectedOptions }], data.products) || (isWeeklyMealPlan(product) && groupOrder))) {
      setCheckoutError('A Weekly Meal Plan must be purchased alone, without Sets, options or Group Orders.'); setIsCheckoutOpen(true); return;
    }
    setCart(current => {
      if (data && weeklyCartError([...current.filter(line => line.key !== key), { productId: product.id, selectedOptions }], data.products)) return current;
      const existing = current.find(line => line.key === key);
      if (existing) {
        return current.map(line => line.key === key
          ? { ...line, quantity: Math.min(20, line.quantity + 1) }
          : line);
      }
      return [...current, { key, productId: product.id, quantity: 1, selectedOptions, ...(mealChoice ? { healthyLunchWeekMonday: mealChoice.date, selectedMealOptions } : {}) }];
    });
    setConfiguringProduct(null);
    setConfiguredOptions({});
    setPlacedOrder(null);
    setPaymentSession(null);
    setCheckoutError('');
    sessionStorage.removeItem(checkoutRecoveryKey);
  };

  const invalidateDeliveryQuoteRequest = () => {
    deliveryQuoteRequestRef.current += 1;
    setIsCalculatingDelivery(false);
    setIsRefreshingDeliveryQuote(false);
  };

  const closeCheckout = () => {
    const initialPickupDate = groupOrder?.pickupDate || (data ? getValidPickupDates(data.store).find(date => getPickupTimeSlots(data.store, date).length > 0) || '' : '');
    const store = data?.store;
    setLineSchedule({});
    setIsCheckoutOpen(false);
    setPaymentSession(null);
    setPlacedOrder(null);
    setPaymentReturnReconciliation(null);
    setFulfilmentMethod('pickup');
    setPickupDate(initialPickupDate);
    setPickupTime(groupOrder ? '' : (store ? getPickupTimeSlots(store, initialPickupDate)[0] || '' : ''));
    setPickupSession(groupOrder?.pickupSession || store?.pickupSessions[0] || '');
    setPickupLocationId(groupOrder?.pickupLocationId || store?.pickupLocations[0]?.id || '');
    setDeliveryMode('preorder');
    setDeliveryDate(store?.delivery?.fulfilment.preOrder.enabled ? getValidPickupDates({ ...store, orderDays: store.delivery.fulfilment.preOrder.orderDays, earliestPickupDays: store.delivery.fulfilment.preOrder.earliestDays, maximumAdvanceDays: store.delivery.fulfilment.preOrder.maximumAdvanceDays, unavailableDates: store.delivery.fulfilment.preOrder.unavailableDates })[0] || '' : '');
    updateDeliverySelection({type:'reset'});
    invalidateDeliveryQuoteRequest();
    setDeliveryAddressQuery('');
    deliveryDestinationSelectionRef.current += 1;
    setDeliveryDestination(null);
    setDeliveryUnit('');
    setDeliveryInstructions('');
    setDeliverySuggestions([]);
    setDeliveryAddressError('');
    setDeliveryQuote(null);
    setDeliveryPriceConfirmation(null);
    setNotes('');
    setPromotionCodeInput('');setPromotionCodePreview(null);setPromotionCodeMessage('');
    setPaymentMethodId(store?.paymentMethods.find(method => method.enabled && method.id !== 'cash_on_pickup')?.id || 'stripe');
    setCheckoutError('');
    checkoutAttemptIdRef.current = crypto.randomUUID();
    paymentStartRef.current = false;
    sessionStorage.removeItem(checkoutRecoveryKey);
  };

  const startAddingSet = (set: StoreSet) => {
    if(lunchGroupId){setCheckoutError('Sets are not eligible for this lunch group.');setIsCheckoutOpen(true);return;}
    if (!data || getStoreSetUnavailableReason(set, data.products)) return;
    const defaults = getDefaultStoreSetSelections(set, data.products);
    setConfiguredSetItems(Object.fromEntries(set.groups.map(group => [
      group.id,
      defaults.filter(item => item.groupId === group.id).map(item => item.productId)
    ])));
    setConfiguringSet(set);
  };

  const addConfiguredSet = (set: StoreSet) => {
    if (weeklyCartPlan) { setCheckoutError('A Weekly Meal Plan must be purchased alone.'); setIsCheckoutOpen(true); return; }
    const selectedSetItems = configuredSetSelections;
    const key = `set:${set.id}:${selectedSetItems.map(item => `${item.groupId}=${item.productId}`).sort().join('|')}`;
    setCart(current => {
      if (data && current.some(line => isWeeklyMealPlan(data.products.find(product => product.id === line.productId)))) return current;
      const existing = current.find(line => line.key === key);
      if (existing) return current.map(line => line.key === key ? { ...line, quantity: Math.min(20, line.quantity + 1) } : line);
      return [...current, { key, productId: set.id, setId: set.id, quantity: 1, selectedOptions: [], selectedSetItems }];
    });
    setConfiguringSet(null);
    setConfiguredSetItems({});
    setPlacedOrder(null);
    setPaymentSession(null);
    setCheckoutError('');
    sessionStorage.removeItem(checkoutRecoveryKey);
  };

  const startAddingProduct = (product: StoreProduct, selectedChoice?: HealthyLunchChoice) => {
    if(lunchGroupId && (!lunchGroup || !lunchGroup.eligibleProducts[product.id])) {setCheckoutError('Only eligible main lunches and their options may join this group.');setIsCheckoutOpen(true);return;}
    if(lunchGroup && selectedChoice && (selectedChoice.mode==='week' ? lunchGroup.duration!=='week'||selectedChoice.date!==lunchGroup.dates[0] : !lunchGroup.dates.includes(selectedChoice.date))) {setCheckoutError('Choose a service date in this lunch group.');setIsCheckoutOpen(true);return;}
    if (isWeeklyMealPlan(product) && data && hasDatedMenu(product)) {
      const choice = selectedChoice || healthyChoices[product.id] || { mode: 'week', date: '' };
      if (choice.mode === 'day') {
        const availableDates = availableHealthyDays(product);
        choice.date = availableDates.includes(choice.date) ? choice.date : availableDates[0] || '';
        const meal = resolveHealthyLunchDay(product, data.products, choice.date);
        const validDates = [...getValidPickupDates(data.store), ...(data.store.delivery?.fulfilment.preOrder.enabled ? getValidPickupDates(healthyDateStore('delivery')) : [])];
        if (!meal || !meal.available || !validDates.includes(choice.date) || !(hasEmbeddedMenu(product) || selectionAllowsDate({ productId: meal.id, quantity: 1, selectedOptions: [] }, data.products, choice.date))) { setCheckoutError('Choose an available lunch date.'); setIsCheckoutOpen(true); return; }
        if (weeklyCartPlan || groupOrder) { setCheckoutError('Order Healthy Lunch separately from a 5-Day Plan or Group Order.'); setIsCheckoutOpen(true); return; }
        try { resolveSelectionMealOptions({ productId: meal.id, healthyLunchPlanId: product.id, healthyLunchDate: choice.date, selectedMealOptions: choice.selectedMealOptions }, data.products); } catch (error) { setCheckoutError((error as Error).message); setIsCheckoutOpen(true); return; }
        setCart(current => addDatedHealthyLunchLine(current, product.id, meal.id, choice.date, choice.selectedMealOptions));
        setDeliveryMode('preorder');
        setPlacedOrder(null); setPaymentSession(null); setCheckoutError(''); sessionStorage.removeItem(checkoutRecoveryKey);
        return;
      }
      const available = [...availablePlanMondays(product, 'pickup'), ...availablePlanMondays(product, 'delivery')];
      const monday = available.includes(choice.date) ? choice.date : available[0];
      if (!monday) { setCheckoutError('No 5-Day Plans are currently available.'); setIsCheckoutOpen(true); return; }
      try { resolveSelectionMealOptions({ productId: product.id, selectedMealOptions: choice.selectedMealOptions }, data.products, monday); } catch (error) { setCheckoutError((error as Error).message); setIsCheckoutOpen(true); return; }
      setPickupDate(monday); setDeliveryDate(monday); setDeliveryMode('preorder');
      const hasMealOptions = getWeeklyDates(monday).some(date => resolveHealthyLunchDay(product, data.products, date)?.optionGroups?.length);
      addConfiguredProduct(product, [], hasMealOptions ? { ...choice, date: monday } : undefined);
      return;
    }
    if (isWeeklyMealPlan(product) && data) {
      const error = validateWeeklyMealPlan(product, data.products, data.store.id);
      if (error) { setCheckoutError(error); setIsCheckoutOpen(true); return; }
    }
    if (product.optionGroupIds.length === 0) {
      addConfiguredProduct(product, []);
      return;
    }
    const groups = product.optionGroupIds
      .map(groupId => optionGroupsById.get(groupId))
      .filter(group => group?.available);
    if (groups.length !== product.optionGroupIds.length) {
      const missingGroup = product.optionGroupIds.some(groupId => !optionGroupsById.has(groupId));
      if (missingGroup) {
        setCheckoutError(`Options for ${product.name} are currently unavailable.`);
        return;
      }
    }
    setConfiguredOptions(Object.fromEntries(groups.map(group => [
      group!.id,
      group!.selectionType === 'single' && getStoreOptionSelectionLimits(group!).minimum > 0
        ? [group!.options.find(option => option.available)!.id]
        : []
    ])));
    setConfiguringProduct(product);
  };

  const startPayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!data || isPlacingOrder || paymentStartRef.current) return;
    if (lunchGroupId) {
      if (!lunchGroup) {setCheckoutError('Load a valid lunch group before reserving.');return;}
      paymentStartRef.current=true;setIsPlacingOrder(true);setCheckoutError('');
      try {
        await lunchCall('reserve',{groupId:lunchGroupId,input:{requestId:lunchAttempt.current,name:customerName,phone,notes,
          address:lunchAddress,addresses:lunchAddresses,
          selections:cart.map(({key,...line})=>({...line,...(!line.healthyLunchDate&&!line.healthyLunchWeekMonday?{serviceDate:pickupDate||lunchGroup.dates[0]}:{})}))}});
        sessionStorage.removeItem(storeDraftKey);
        window.location.assign(lunchGroup.sharePath);
      } catch(error) {setCheckoutError((error as Error).message);}
      finally {paymentStartRef.current=false;setIsPlacingOrder(false);}
      return;
    }
    if(promotionCodeInput.trim() && !appliedPromotionCode) {setCheckoutError('Apply your promotion code to this cart, or remove it before payment.');return;}
    if (cartDetails.some(detail => detail.mealOptionError)) { setCheckoutError('Review your Healthy Lunch options before checkout.'); return; }
    if (weeklyCartPlan && cart[0]?.selectedMealOptions?.length && cart[0].healthyLunchWeekMonday !== (fulfilmentMethod === 'delivery' ? deliveryDate : pickupDate)) { setCheckoutError('The service week changed. Remove the plan and select its meal options again.'); return; }
    // This synchronous guard closes the interval before React can render the
    // disabled button, while the server-side checkout attempt remains the
    // authoritative idempotency boundary.
    paymentStartRef.current = true;
    setCheckoutError('');
    setIsPlacingOrder(true);
    let navigatingToProvider = false;
    try {
      if (fulfilmentMethod === 'delivery' && (scheduleError || !checkoutFulfilments?.every(entry => isDeliveryTimeWithinHours(entry.time, data.store.delivery?.fulfilment.preOrder.deliveryHours)))) throw new Error(scheduleError || 'Choose a valid delivery time for every selected date.');
      if (!cartDateAllowed) throw new Error(scheduleError || weeklyCheckoutError || 'Choose an available day for each meal.');
      let quoteForPayment = deliveryQuote;
      let refreshedForPayment = false;
      if (fulfilmentMethod === 'delivery') {
        if (!hasDisplayableDeliveryQuote) throw new Error('A delivery fee is required before payment.');
        if (!deliveryQuoteHasSufficientLifetime) {
          const refreshed = await refreshDeliveryQuoteForPayment();
          if (!refreshed) return;
          quoteForPayment = refreshed;
          refreshedForPayment = true;
        }
        if (deliveryPriceConfirmation) setDeliveryPriceConfirmation(null);
      }
      let session: StorePaymentSession;
      while (true) {
        try {
          session = await storePaymentService.createPayment(slug, {
        fulfilmentMethod,
        paymentMethodId,
        ...(usesCurlecPaymentLink ? { curlecPaymentLink: true } : {}),
        customerName,
        phone,
        checkoutAttemptId: checkoutAttemptIdRef.current,
        ...(appliedPromotionCode?{promotionCode:appliedPromotionCode.code,promotionCodeExpected:{configRevision:appliedPromotionCode.configRevision,eligibleSubtotalMinor:appliedPromotionCode.eligibleSubtotalMinor,discountMinor:appliedPromotionCode.discountMinor}}:{}),
        ...(customerEmail.trim() ? { customerEmail: customerEmail.trim() } : {}),
        pickupDate,
        pickupTime,
        pickupSession,
        pickupLocationId,
        ...(proposedFulfilments ? { pickupDate: proposedFulfilments[0].date, pickupTime: proposedFulfilments[0].time } : {}),
        ...(checkoutFulfilments ? { fulfilments: checkoutFulfilments } : {}),
        ...(fulfilmentMethod === 'delivery' && quoteForPayment ? { deliveryQuoteId: quoteForPayment.quote.quotationId, deliveryPricingSnapshotId: quoteForPayment.pricingSnapshotId, fulfilmentMode: deliveryMode, ...(deliveryMode === 'preorder' ? { deliveryDate: proposedFulfilments?.[0]?.date || deliveryDate, deliveryTime: proposedFulfilments?.[0]?.time || deliveryTime } : {}), destination: checkoutFulfilments && deliveryDestination ? { ...deliveryDestination, deliveryInstructions: deliveryRemarks } : { formattedAddress: quoteForPayment.destination.address, latitude: quoteForPayment.destination.latitude, longitude: quoteForPayment.destination.longitude, deliveryInstructions: deliveryRemarks } } : {}),
        notes,
        selections: cart.map(({ productId, setId, quantity, selectedOptions, selectedSetItems, healthyLunchPlanId, healthyLunchDate, selectedMealOptions }) => ({
          productId,
          ...(healthyLunchPlanId ? { healthyLunchPlanId, healthyLunchDate } : {}), ...(selectedMealOptions?.length ? { selectedMealOptions } : {}),
          ...(setId ? { setId } : {}),
          quantity,
          selectedOptions,
          ...(selectedSetItems ? { selectedSetItems } : {})
        })),
        ...(groupOrder ? { groupShareCode: groupOrder.shareCode } : {})
          }, paymentReturnUrl);
          break;
        } catch (error) {
          const message = error instanceof Error ? error.message : '';
          if (fulfilmentMethod !== 'delivery' || refreshedForPayment || !(message.includes('Refresh your delivery quote before checkout.') || message.includes('Promotion or delivery pricing changed.'))) throw error;
          const refreshed = await refreshDeliveryQuoteForPayment();
          if (!refreshed) return;
          quoteForPayment = refreshed;
          refreshedForPayment = true;
        }
      }
      if (currentUser) {
        await customerContactService.save(currentUser.uid, {
          name: customerName,
          phone,
          email: customerEmail || currentUser.email || ''
        }).catch(() => undefined);
      }
      sessionStorage.setItem(checkoutRecoveryKey, JSON.stringify({
        slug,
        provider: session.provider,
        paymentSessionId: session.paymentSessionId,
        checkoutAccessToken: session.checkoutAccessToken,
        session
      } satisfies CheckoutRecovery));
      if (session.checkout.type === 'manual_payment') {
        try {
          if (session.checkout.methodId === 'cash_on_pickup') {
            await storePaymentService.submitManual(slug, session);
            await verifyPayment(session.provider, session.paymentSessionId, session.checkoutAccessToken);
          } else {
            setPaymentSession(session);
          }
        } catch (manualPaymentError) {
          // Preserve the server-created session so a failed receipt upload or
          // submission can be retried without creating a duplicate order.
          setPaymentSession(session);
          throw manualPaymentError;
        }
      } else if (session.checkout.type === 'provider_redirect' || session.checkout.type === 'curlec_payment_link') {
        window.location.assign(session.checkout.redirectUrl);
        // location.assign schedules navigation asynchronously. Keep the CTA
        // locked until the browser leaves this page; only a thrown navigation
        // attempt should restore the retry state below.
        navigatingToProvider = true;
      } else {
        // The online provider's secure element must confirm the payment after the
        // server creates its session. This is the only required continuation step.
        setPaymentSession(session);
      }
    } catch (error) {
      setCheckoutError(error instanceof Error ? error.message : 'Unable to start secure payment. Please try again.');
    } finally {
      if (!navigatingToProvider) {
        paymentStartRef.current = false;
        setIsPlacingOrder(false);
      }
    }
  };

  const requestDeliveryQuote = async ({ refresh = false }: { refresh?: boolean } = {}): Promise<DeliveryQuote | null> => {
    const destination = deliveryDestination;
    if (!destination || (deliveryMode === 'preorder' && (!deliveryDate || (!deliveryTime && !proposedFulfilments?.every(entry => entry.time))))) return null;
    if (scheduleError) return null;
    const requestId = ++deliveryQuoteRequestRef.current;
    setIsCalculatingDelivery(true);
    setIsRefreshingDeliveryQuote(refresh);
    setCheckoutError('');
    try {
      const quote = await storeDeliveryService.quote(slug, cart.map(({ productId, setId, quantity, selectedOptions, selectedSetItems, healthyLunchPlanId, healthyLunchDate, selectedMealOptions }) => ({ productId, ...(healthyLunchPlanId ? { healthyLunchPlanId, healthyLunchDate } : {}), ...(selectedMealOptions?.length ? { selectedMealOptions } : {}), ...(setId ? { setId } : {}), quantity, selectedOptions, ...(selectedSetItems ? { selectedSetItems } : {}) })), { ...destination, deliveryInstructions: deliveryRemarks }, proposedFulfilments?.[0]?.date || deliveryDate, proposedFulfilments?.[0]?.time || deliveryTime, deliveryMode, checkoutFulfilments, appliedPromotionCode?.code);
      if (requestId === deliveryQuoteRequestRef.current) {
        setDeliveryQuote(quote);
        return quote;
      }
      return null;
    } catch (error) { if (requestId === deliveryQuoteRequestRef.current) { if (!refresh) setDeliveryQuote(null); setCheckoutError(error instanceof Error ? error.message : 'Unable to calculate delivery.'); } return null; } finally { if (requestId === deliveryQuoteRequestRef.current) { setIsCalculatingDelivery(false); setIsRefreshingDeliveryQuote(false); } }
  };

  const refreshDeliveryQuoteForPayment = async (): Promise<DeliveryQuote | null> => {
    const previousQuote = deliveryQuote;
    const refreshedQuote = await requestDeliveryQuote({ refresh: true });
    if (!refreshedQuote || !quoteHasSufficientLifetime({ expiresAt: refreshedQuote.quote.expiresAt, minimumValidityMs: Math.max(0, Number(refreshedQuote.quote.minimumValidityMs || 5_000)) })) {
      if (previousQuote) setDeliveryQuote(previousQuote);
      setCheckoutError('Delivery fee could not be refreshed. Please try again.');
      return null;
    }
    if (previousQuote && customerDeliveryFeeChanged(previousQuote.quote.customerDeliveryFee, refreshedQuote.quote.customerDeliveryFee)) {
      setDeliveryPriceConfirmation({ previousFee: previousQuote.quote.customerDeliveryFee, currentFee: refreshedQuote.quote.customerDeliveryFee });
      return null;
    }
    setDeliveryPriceConfirmation(null);
    return refreshedQuote;
  };

  useEffect(() => {
    invalidateDeliveryQuoteRequest();
    setDeliveryQuote(null);
    if (fulfilmentMethod !== 'delivery' || !deliveryDestination || (deliveryMode === 'preorder' && (!deliveryDate || (!deliveryTime && !proposedFulfilments?.every(entry => entry.time))))) return;
    setDeliveryQuote(null);
    setDeliveryPriceConfirmation(null);
    void requestDeliveryQuote();
  // Every date, time and destination is bound to its provider quotation.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fulfilmentMethod, deliveryMode, deliveryDestination, cart, scheduleKey, deliveryDate, deliveryTime, scheduleError, appliedPromotionCode?.code]);

  const selectDeliveryAddress = async (suggestion: PlaceSuggestion) => {
    invalidateDeliveryQuoteRequest();
    const selectionId = ++deliveryDestinationSelectionRef.current;
    setIsSelectingDeliveryAddress(true);
    setDeliveryAddressError('');
    try {
      const selected = await getSelectedPlace(suggestion.placeId, deliveryPlacesSessionRef.current);
      if (selectionId !== deliveryDestinationSelectionRef.current) return;
      setDeliveryDestination(selected);
      setDeliveryAddressQuery(selected.formattedAddress);
      setDeliverySuggestions([]);
      setDeliveryQuote(null);
      deliveryPlacesSessionRef.current = crypto.randomUUID();
    } catch (error) {
      setDeliveryAddressError(error instanceof Error ? error.message : 'Unable to select this address.');
    } finally {
      setIsSelectingDeliveryAddress(false);
    }
  };

  const invalidateDeliveryDestination = (query: string) => {
    invalidateDeliveryQuoteRequest();
    deliveryDestinationSelectionRef.current += 1;
    setDeliveryAddressQuery(query);
    setDeliveryDestination(null);
    setDeliveryQuote(null);
    setDeliveryPriceConfirmation(null);
  };

  const preserveGroupCheckoutDraft = () => {
    if (!groupOrder?.id) return;
    sessionStorage.setItem(`${GROUP_DRAFT_KEY_PREFIX}${groupOrder.id}`, JSON.stringify({
      groupId: groupOrder.id,
      cart,
      customerName,
      phone,
      customerEmail,
      notes,
      paymentMethodId
    }));
  };

  if (isLoading) {
    return <div className="h-[520px] animate-pulse rounded-3xl bg-surface-container-low" aria-label="Loading Store" />;
  }

  // A Firestore permission failure can leave catalogue arrays absent while a
  // request is retried. Keep the loading surface up until a complete payload
  // is available so no child renderer can map a null list.
  if (hasError || !data || !Array.isArray(data.products) || !Array.isArray(data.optionGroups) || !Array.isArray(data.sets)) {
    return <div className="h-[520px] animate-pulse rounded-3xl bg-surface-container-low" aria-label="Loading Store" />;
  }

  const { store, products, sets: normalSets } = data;
  const sets = lunchGroupId ? [] : normalSets;
  const region = getRegionConfiguration(store.country);
  const storeWhatsApp = store.storeContact.whatsapp;
  const bulkOrderWhatsAppUrl = getBusinessWhatsAppUrl(storeWhatsApp);
  const confirmationCopy = placedOrder
    ? getCustomerOrderConfirmationCopy(placedOrder.paymentStatus, placedOrder.status)
    : null;
  const groupLoginReturnTo = groupOrder
    ? `/login?returnTo=${encodeURIComponent(`/group/${encodeURIComponent(groupOrder.shareCode)}`)}`
    : lunchGroupId ? `/login?returnTo=${encodeURIComponent(window.location.pathname+window.location.search)}` : '/login';
  const productPriceLabel = (product: StoreProduct) => `${formatRegionCurrency(product.price, store.currency)}${hasDatedMenu(product) ? ' · 5-Day Plan' : ''}`;
  const renderWeeklyMeals = (product: StoreProduct, monday = '') => {
    if (!isWeeklyMealPlan(product)) return null;
    const weeks = [...new Set([...(store.pickupEnabled ? availablePlanMondays(product, 'pickup', pickupClock, true) : []), ...(store.delivery?.enabled ? availablePlanMondays(product, 'delivery', pickupClock, true) : [])])].sort().filter(date=>!lunchGroup || lunchGroup.duration==='week' && lunchGroup.dates[0]===date);
    const dayDates = availableHealthyDays(product, pickupClock, true).filter(date=>!lunchGroup || lunchGroup.dates.includes(date));
    const share = productSlug ? readWeeklyShare(product, window.location.search) : null;
    const choice = healthyChoices[product.id] || weeklyShareChoice(product, share, weeks, dayDates) || { mode: lunchGroup?.duration==='day' ? 'day' as const : 'week' as const, date: lunchGroup?.dates[0] || '' };
    const previewOnly = Boolean(share && !healthyChoices[product.id] && !choice.date);
    const displayChoice = previewOnly ? { ...choice, date: weeklySharePreviewDate(product, share) } : choice;
    // Closed menus remain viewable; the existing availability checks still govern adding.
    const displayProduct = previewOnly ? { ...product, healthyLunchBlockedDates: [] } : product;
    const displayWeeks = previewOnly && choice.mode === 'week' ? [displayChoice.date] : weeks;
    const displayDays = previewOnly && choice.mode === 'day' ? [displayChoice.date] : dayDates;
    return <HealthyLunchMenu sharedUnavailable={previewOnly} sharedSelection={Boolean(share) && !healthyChoices[product.id]} product={displayProduct} products={data.products} currency={store.currency} weeks={displayWeeks} dayDates={displayDays} choice={displayChoice} monday={monday} canOrder={!previewOnly && canOrderPickup && hasAvailableProductOptions(product)} onAdd={choice => startAddingProduct(product, choice)} onChange={choice => setHealthyChoices(current => ({ ...current, [product.id]: choice }))} />;
  };
  const canOrderPickup = store.pickupEnabled
    && store.pickupLocations.length > 0
    && (groupOrder ? validPickupDates.length > 0 : getValidPickupDates(store).some(date => getPickupTimeSlots(store, date).length > 0))
    && (!groupOrder || groupOrder.status === 'open');
  const hostPath = `/host/${encodeURIComponent(store.slug)}`;
  const hostEntryHref = currentUser ? hostPath : `/login?returnTo=${encodeURIComponent(hostPath)}`;
  const paymentReturnUrl = (() => {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('payment_return', '1');
    return url.toString();
  })();

  return (
    <div className="space-y-8">
      {groupOrder && (
        <section className="rounded-3xl border border-secondary/30 bg-secondary/10 p-6">
          <p className="font-sans text-xs font-extrabold uppercase tracking-[0.18em] text-secondary">MiseChef Group Order</p>
          <h1 className="mt-2 flex items-center gap-2 font-display text-3xl font-bold text-primary"><CheckCircle2 className="h-7 w-7 text-green-700" /> Joined {groupOrder.name} Group</h1>
          <p className="mt-2 font-sans text-sm font-extrabold text-primary">Hosted by {groupOrder.hostName}</p>
          <p className="mt-2 font-sans text-sm font-bold text-on-surface-variant">Your order will be included in this Group Order.</p>
          <p className="mt-1 font-sans text-xs font-bold text-outline">Joining the Group does not submit an order. Choose your items and complete checkout below.</p>
          <p className="mt-3 font-sans text-xs font-extrabold text-secondary">Order before {new Date(groupOrder.closesAt).toLocaleString()}</p>
          <div className="mt-4"><GroupPickupContext group={groupOrder} country={store.country} /></div>
          {groupOrder.status !== 'open' && <p className="mt-4 rounded-2xl bg-white/70 p-3 font-sans text-sm font-extrabold text-error">This Group Order is {groupOrder.status}. New orders are no longer accepted.</p>}
        </section>
      )}
      <section className="overflow-hidden rounded-3xl border border-surface-container-high bg-white shadow-sm">
        <div className="relative h-52 bg-primary sm:h-72">
          {store.coverImageUrl ? (
            <img src={store.coverImageUrl} alt={`${store.name} cover`} className="h-full w-full object-cover" referrerPolicy="no-referrer" />
          ) : (
            <div className="flex h-full items-center justify-center bg-gradient-to-br from-primary to-primary-container">
              <StoreIcon className="h-16 w-16 text-on-primary/70" />
            </div>
          )}
        </div>
        <div className="relative px-5 pb-7 pt-16 sm:px-8">
          <div className="absolute -top-12 left-5 flex h-24 w-24 items-center justify-center overflow-hidden rounded-3xl border-4 border-white bg-surface-container-low shadow-lg sm:left-8">
            {store.logoUrl ? (
              <img src={store.logoUrl} alt={`${store.name} logo`} className="h-full w-full object-cover" referrerPolicy="no-referrer" />
            ) : (
              <StoreIcon className="h-9 w-9 text-primary" />
            )}
          </div>
          <p className="font-sans text-[10px] font-extrabold uppercase tracking-[0.2em] text-secondary">MiseChef Store</p>
          <h1 className="mt-2 font-display text-4xl font-bold text-primary sm:text-5xl">{store.name}</h1>
          {store.description && <p className="mt-4 max-w-3xl font-sans text-sm font-bold leading-relaxed text-on-surface-variant">{store.description}</p>}
          <div className="mt-5 flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-2 rounded-full bg-surface-container-low px-4 py-2 font-sans text-xs font-extrabold text-primary">
              <MapPin className="h-4 w-4" /> {region.countryName}
            </span>
            <span className="inline-flex items-center gap-2 rounded-full bg-surface-container-low px-4 py-2 font-sans text-xs font-extrabold text-primary">
              <Clock3 className="h-4 w-4" /> {store.businessHours}
            </span>
            {canOrderPickup && <span className="rounded-full bg-green-100 px-4 py-2 font-sans text-xs font-extrabold text-green-800">Pickup pre-order available</span>}
            {store.deliveryEnabled && <span className="inline-flex items-center gap-2 rounded-full bg-green-100 px-4 py-2 font-sans text-xs font-extrabold text-green-800"><Truck className="h-4 w-4" /> Delivery available</span>}
          </div>
        </div>
      </section>

      {import.meta.env.VITE_FIREBASE_PROJECT_ID === 'misechef-beta-fa4bf' && !groupOrder && <GroupDeliveryStoreLink slug={slug} />}

      {promotionId && arePromotionsLoaded && (requestedPromotion ? (
        <section aria-label="Featured promotion" className="rounded-3xl border border-secondary/30 bg-secondary/5 p-5 shadow-sm sm:p-6">
          <p className="font-sans text-[10px] font-extrabold uppercase tracking-[0.2em] text-secondary">Featured offer</p>
          <h2 className="mt-2 font-display text-2xl font-bold text-primary">{requestedPromotion.name}</h2>
          <p className="mt-2 font-sans text-sm font-bold text-on-surface-variant">🔥 {getPromotionOfferLabel(requestedPromotion)} · Available on eligible products below.</p>
          <a href="#catalogue-hot-deals" className="mt-4 inline-flex rounded-full bg-primary px-5 py-3 font-sans text-xs font-extrabold text-on-primary">View offer</a>
        </section>
      ) : (
        <section aria-label="Promotion unavailable" className="rounded-3xl border border-outline-variant bg-surface-container-low p-5 text-sm font-bold text-on-surface-variant">
          This Promotion is not currently available. You can still browse this Store's current offers below.
        </section>
      ))}

      {!groupOrder && store.hostProgram.enabled && (
        <section aria-labelledby="host-opportunity-title" className="overflow-hidden rounded-3xl border border-surface-container-high bg-surface-container-low shadow-sm">
          <div className="grid gap-5 p-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-7">
            <div>
              <p className="font-sans text-[10px] font-extrabold uppercase tracking-[0.2em] text-secondary">Host a MiseChef Group Order</p>
              <h2 id="host-opportunity-title" className="mt-2 font-display text-2xl font-bold text-primary sm:text-3xl">Bring your group. Get rewarded.</h2>
              <p className="mt-2 max-w-2xl font-sans text-sm font-bold leading-relaxed text-on-surface-variant">Invite friends, family or colleagues to order together and earn Host Rewards.</p>
              <p className="mt-4 inline-flex rounded-full border border-secondary/25 bg-secondary/10 px-4 py-2 font-sans text-xs font-extrabold text-primary">
                Earn {store.hostProgram.rewardPercent.toLocaleString(undefined, { maximumFractionDigits: 2 })}% on qualifying group orders
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:min-w-44">
              <a href={hostEntryHref} className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-5 py-3 font-sans text-xs font-extrabold text-on-primary">Start a Group Order <ArrowRight className="h-4 w-4" /></a>
              <button type="button" aria-expanded={isHostInfoOpen} aria-controls="host-opportunity-details" onClick={() => setIsHostInfoOpen(current => !current)} className="rounded-full border border-surface-container-high bg-surface px-5 py-3 font-sans text-xs font-extrabold text-primary">
                {isHostInfoOpen ? 'Show less' : 'Learn more'}
              </button>
            </div>
          </div>
          {isHostInfoOpen && (
            <div id="host-opportunity-details" className="border-t border-surface-container-high bg-surface/70 px-6 py-5 sm:px-7">
              <ol className="grid gap-3 font-sans text-sm font-bold leading-relaxed text-on-surface-variant sm:grid-cols-2">
                <li><span className="font-extrabold text-primary">1. Create your Group.</span> Choose one coordinated pickup time.</li>
                <li><span className="font-extrabold text-primary">2. Share your Group link.</span> Invite friends, family or colleagues.</li>
                <li><span className="font-extrabold text-primary">3. Guests order and pay individually.</span> Guests do not need a MiseChef account, and the Host does not collect their money.</li>
                <li><span className="font-extrabold text-primary">4. Track qualifying rewards.</span> Estimated Host Reward applies once completed Group Sales reach {formatRegionCurrency(store.hostProgram.minimumQualifyingSales, store.currency)}.</li>
              </ol>
              <p className="mt-4 font-sans text-xs font-bold leading-relaxed text-outline">Phase 1 tracks estimated Host Rewards only. It is not a cash wallet or transferable balance.</p>
            </div>
          )}
        </section>
      )}

      <div>
        {setId && (() => {
          const set = data?.sets.find(candidate => candidate.id === setId);
          const reason = set ? getStoreSetUnavailableReason(set, products) : 'This set is not currently available from this Store.';
          return <section aria-labelledby="standalone-set-title" className="overflow-hidden rounded-3xl border border-surface-container-high bg-white p-6 shadow-sm">
            <a href={`/store/${encodeURIComponent(store.slug)}`} className="text-sm font-bold text-primary">Back to Store</a>
            {set?.photoUrl && <img src={set.photoUrl} alt={set.name} className="mt-4 max-h-96 w-full rounded-2xl object-cover" referrerPolicy="no-referrer" />}
            <h2 id="standalone-set-title" className="mt-4 font-display text-3xl font-bold text-primary">{set?.name || 'Set unavailable'}</h2>
            {set && <><p className="mt-3 text-xl font-extrabold text-secondary">{formatRegionCurrency(set.price, store.currency)}</p><p className="mt-3 text-sm">{set.description}</p></>}
            {reason && <p role="status" className="mt-3 text-sm font-bold text-error">{reason}</p>}
            {set && canOrderPickup && <button type="button" disabled={Boolean(reason)} onClick={() => startAddingSet(set)} className="mt-5 rounded-full bg-primary px-5 py-3 text-sm font-bold text-on-primary disabled:opacity-45">{reason ? 'Currently unavailable' : 'Choose Set'}</button>}
          </section>;
        })()}
        {productSlug && (requestedProduct ? (
          <section aria-labelledby="standalone-product-title" className="overflow-hidden rounded-3xl border border-surface-container-high bg-white shadow-sm">
            <div className="border-b border-surface-container-high px-5 py-4 sm:px-6">
              <a href={`/store/${encodeURIComponent(store.slug)}`} className="inline-flex items-center gap-2 font-sans text-xs font-extrabold text-primary"><ArrowRight className="h-4 w-4 rotate-180" /> Back to Store</a>
            </div>
            <div className={isWeeklyMealPlan(requestedProduct) ? 'grid min-w-0 items-start lg:grid-cols-[10rem_minmax(0,1fr)] xl:grid-cols-[12rem_minmax(0,1fr)]' : 'grid md:grid-cols-2'}>
              <div className={isWeeklyMealPlan(requestedProduct) ? 'm-4 mb-0 aspect-[4/3] max-h-48 overflow-hidden rounded-2xl bg-surface-container-low lg:mr-0 lg:aspect-square lg:max-h-none' : 'aspect-[4/3] bg-surface-container-low'}>
                {(weeklySharePhoto(requestedProduct, readWeeklyShare(requestedProduct, window.location.search)) || requestedProduct.photoUrl) && <img src={weeklySharePhoto(requestedProduct, readWeeklyShare(requestedProduct, window.location.search)) || requestedProduct.photoUrl} alt={requestedProduct.name} className="h-full w-full object-cover" referrerPolicy="no-referrer" />}
              </div>
              <div className={isWeeklyMealPlan(requestedProduct) ? 'min-w-0 p-4 sm:p-5' : 'p-5 sm:p-7'}>
                {promotionByProduct.has(requestedProduct.id) && <p className="font-sans text-xs font-extrabold text-secondary">🔥 {getPromotionOfferLabel(promotionByProduct.get(requestedProduct.id)!)}</p>}
                <h2 id="standalone-product-title" className="mt-2 font-display text-3xl font-bold text-primary">{requestedProduct.name}</h2>
                <p className="mt-3 font-sans text-xl font-extrabold text-secondary">{!isWeeklyMealPlan(requestedProduct) && productPriceLabel(requestedProduct)}</p>
                {requestedProduct.calories !== undefined && <p className="mt-1 font-sans text-sm font-bold text-on-surface-variant">{requestedProduct.calories} kcal</p>}
                {requestedProduct.description && <p className="mt-4 font-sans text-sm font-bold leading-relaxed text-on-surface-variant">{requestedProduct.description}</p>}
                {renderWeeklyMeals(requestedProduct)}
                {canOrderPickup && !isWeeklyMealPlan(requestedProduct) && <button type="button" disabled={!hasAvailableProductOptions(requestedProduct)} onClick={() => startAddingProduct(requestedProduct)} className="mt-6 w-full rounded-full bg-primary px-5 py-3.5 font-sans text-sm font-extrabold text-on-primary disabled:cursor-not-allowed disabled:opacity-45">
                  {!hasAvailableProductOptions(requestedProduct) ? 'Options unavailable' : requestedProduct.optionGroupIds.length > 0 ? 'Choose Options' : 'Add to Cart'}
                </button>}
              </div>
            </div>
          </section>
        ) : (
          <section aria-labelledby="product-unavailable-title" className="rounded-3xl border border-dashed border-outline-variant bg-surface-container-low px-6 py-14 text-center">
            <PackageOpen className="mx-auto h-8 w-8 text-primary" />
            <h2 id="product-unavailable-title" className="mt-4 font-display text-2xl font-bold text-primary">Product unavailable</h2>
            <p className="mt-2 font-sans text-sm font-bold text-on-surface-variant">This product is not currently available from this Store.</p>
            <a href={`/store/${encodeURIComponent(store.slug)}`} className="mt-6 inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 font-sans text-xs font-extrabold text-on-primary"><ArrowRight className="h-4 w-4 rotate-180" /> Back to Store</a>
          </section>
        ))}
        <section ref={catalogueTopRef} className={productSlug || setId ? 'hidden' : 'min-w-0'}>
          <p className="font-sans text-[10px] font-extrabold uppercase tracking-[0.2em] text-secondary">Products &amp; Sets</p>
          <h2 className="mt-2 font-display text-3xl font-bold text-primary">Available now</h2>
          {productSlug && data && !requestedProduct && (
            <div role="status" className="mt-4 rounded-2xl border border-outline-variant bg-surface-container-low p-4 font-sans text-sm font-bold text-on-surface-variant">
              This product is not available. You can still browse this Store's current products below.
            </div>
          )}
          {products.length > 0 || sets.length > 0 ? (
            <>
              <nav aria-label="Catalogue sections" className="sticky top-0 z-20 -mx-1 mt-5 overflow-x-auto border-y border-surface-container-high bg-surface/95 px-1 py-2 backdrop-blur lg:top-3">
                <div className="flex min-w-max gap-2">
                  {([
                    ['all', 'All', catalogueTopRef],
                    ['main', 'Main', mainSectionRef],
                    ['sets', 'Sets', setsSectionRef],
                    ['drinks', 'Drinks', drinksSectionRef],
                    ...(promotionProducts.length ? [['promotions', '🔥 Hot Deals', hotDealsSectionRef] as const] : [])
                  ] as const).map(([id, label, ref]) => {
                    const unavailable = (id === 'sets' && sets.length === 0) || (id === 'main' && mainProducts.length === 0) || (id === 'drinks' && drinkProducts.length === 0) || (id === 'promotions' && promotionProducts.length === 0);
                    return <button key={id} type="button" disabled={unavailable} onClick={() => { setActiveCatalogueSection(id); ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} className={`rounded-full px-4 py-2 font-sans text-xs font-extrabold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${activeCatalogueSection === id ? 'bg-primary text-on-primary' : 'bg-surface-container text-primary hover:bg-surface-container-high'}`}>{label}</button>;
                  })}
                </div>
              </nav>
              <div className="mt-6 space-y-10">
                {promotionProducts.length > 0 && <section ref={hotDealsSectionRef} id="catalogue-hot-deals" className="scroll-mt-20 rounded-3xl border border-secondary/20 bg-secondary/5 p-4 sm:p-6"><h3 className="font-display text-2xl font-bold text-primary">🔥 Hot Deals</h3><p className="mt-1 text-sm font-bold text-on-surface-variant">Special offers available now</p><div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{promotionProducts.map(product => { const promotion = promotionByProduct.get(product.id)!; const offer = promotion.type === 'percentage' ? `${promotion.terms.percentageOff}% OFF` : promotion.type === 'fixed_amount' ? `RM${promotion.terms.fixedAmountOff} OFF` : `BUY ${promotion.terms.buyQuantity} GET ${promotion.terms.getQuantity} FREE`; return <article key={`promo-${product.id}`} className="overflow-hidden rounded-3xl border border-secondary/30 bg-white shadow-sm">{!isWeeklyMealPlan(product) && product.photoUrl && <img src={product.photoUrl} alt={product.name} className="h-48 w-full object-cover" referrerPolicy="no-referrer" />}<div className="p-4"><span className="rounded-full bg-secondary/10 px-3 py-1 text-xs font-extrabold text-secondary">{offer}</span><h4 className="mt-3 font-display text-xl font-bold text-primary">{product.name}</h4><p className="mt-1 font-bold text-secondary">{!isWeeklyMealPlan(product) && productPriceLabel(product)}</p>{product.calories !== undefined && <p className="mt-1 text-sm font-bold text-on-surface-variant">{product.calories} kcal</p>}{product.description && <p className="mt-2 text-xs font-bold text-on-surface-variant">{product.description}</p>}{promotion.estimatedPrice !== null && <p className="mt-1 text-sm font-bold text-on-surface-variant">Est. {formatRegionCurrency(promotion.estimatedPrice, store.currency)}</p>}<p className="mt-2 text-xs font-bold text-on-surface-variant">Offer preview — final savings confirmed at checkout.</p>{renderWeeklyMeals(product)}{canOrderPickup && !isWeeklyMealPlan(product) && <button type="button" onClick={() => startAddingProduct(product)} className="mt-4 w-full rounded-full bg-primary px-5 py-3 text-xs font-extrabold text-on-primary">Add to Cart</button>}</div></article>; })}</div></section>}
                {mainProducts.length > 0 && <section ref={mainSectionRef} id="catalogue-main" className="scroll-mt-20">
                  <h3 className="font-display text-2xl font-bold text-primary">Main</h3>
                  <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {mainProducts.map(product => (
                      <article id={`store-product-${product.id}`} key={product.id} tabIndex={-1} className={`scroll-mt-24 overflow-hidden rounded-3xl border border-surface-container-high bg-white shadow-sm ${isWeeklyMealPlan(product) ? 'md:col-span-2 xl:col-span-3' : ''}`}>
                        {!isWeeklyMealPlan(product) && product.photoUrl && <img src={product.photoUrl} alt={product.name} className="h-48 w-full object-cover" referrerPolicy="no-referrer" />}
                        <div className="p-4">
                          <h4 className="font-display text-xl font-bold text-primary">{product.name}</h4>
                          <p className="mt-1 font-sans text-base font-extrabold text-secondary">{!isWeeklyMealPlan(product) && productPriceLabel(product)}</p>{promotionByProduct.has(product.id) && <p className="mt-1 text-xs font-extrabold text-secondary">🔥 {promotionByProduct.get(product.id)!.type === 'percentage' ? `${promotionByProduct.get(product.id)!.terms.percentageOff}% OFF` : promotionByProduct.get(product.id)!.type === 'fixed_amount' ? `RM${promotionByProduct.get(product.id)!.terms.fixedAmountOff} OFF` : `BUY ${promotionByProduct.get(product.id)!.terms.buyQuantity} GET ${promotionByProduct.get(product.id)!.terms.getQuantity} FREE`}</p>}
                          {product.calories !== undefined && <p className="mt-1 font-sans text-sm font-bold text-on-surface-variant">{product.calories} kcal</p>}
                          {product.description && <p className="mt-2 font-sans text-sm font-bold leading-relaxed text-on-surface-variant">{product.description}</p>}
                          {renderWeeklyMeals(product)}{canOrderPickup && !isWeeklyMealPlan(product) && <button type="button" disabled={!hasAvailableProductOptions(product)} onClick={() => startAddingProduct(product)} className="mt-4 w-full rounded-full bg-primary px-5 py-3 font-sans text-xs font-extrabold text-on-primary disabled:cursor-not-allowed disabled:opacity-45">
                            {!hasAvailableProductOptions(product) ? 'Options unavailable' : product.optionGroupIds.length > 0 ? 'Choose Options' : 'Add to Cart'}
                          </button>}
                        </div>
                      </article>
                    ))}
                  </div>
                </section>}
                {sets.length > 0 && <section ref={setsSectionRef} id="catalogue-sets" className="scroll-mt-20">
                  <h3 className="font-display text-2xl font-bold text-primary">Sets</h3>
                  <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {sets.map(set => {
                const unavailableReason = getStoreSetUnavailableReason(set, products);
                return <article key={`set-${set.id}`} className="overflow-hidden rounded-3xl border border-surface-container-high bg-white shadow-sm">
                  {set.photoUrl && <img src={set.photoUrl} alt={set.name} className="h-48 w-full object-cover" referrerPolicy="no-referrer" />}
                  <div className="p-4">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-secondary">{set.category || 'Set & Combo'}</p>
                    <h4 className="mt-1 font-display text-xl font-bold text-primary">{set.name}</h4>
                    <p className="mt-1 font-sans text-base font-extrabold text-secondary">{formatRegionCurrency(set.price, store.currency)}</p>
                    {set.description && <p className="mt-2 font-sans text-sm font-bold leading-relaxed text-on-surface-variant">{set.description}</p>}
                    {unavailableReason && <p className="mt-2 text-xs font-bold text-error">{unavailableReason}</p>}
                    {canOrderPickup && <button type="button" disabled={Boolean(unavailableReason)} onClick={() => startAddingSet(set)} className="mt-4 w-full rounded-full bg-primary px-5 py-3 text-xs font-extrabold text-on-primary disabled:cursor-not-allowed disabled:opacity-45">{unavailableReason ? 'Currently unavailable' : 'Choose Set'}</button>}
                  </div>
                </article>;
              })}
                  </div>
                </section>}
                {drinkProducts.length > 0 && <section ref={drinksSectionRef} id="catalogue-drinks" className="scroll-mt-20">
                  <h3 className="font-display text-2xl font-bold text-primary">Drinks</h3>
                  <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {drinkProducts.map(product => (
                <article id={`store-product-${product.id}`} key={product.id} tabIndex={-1} className={`scroll-mt-24 overflow-hidden rounded-3xl border border-surface-container-high bg-white shadow-sm ${isWeeklyMealPlan(product) ? 'md:col-span-2 xl:col-span-3' : ''}`}>
                  {!isWeeklyMealPlan(product) && product.photoUrl && <img src={product.photoUrl} alt={product.name} className="h-48 w-full object-cover" referrerPolicy="no-referrer" />}
                  <div className="p-4">
                    <h4 className="font-display text-xl font-bold text-primary">{product.name}</h4>
                    <p className="mt-1 font-sans text-base font-extrabold text-secondary">{!isWeeklyMealPlan(product) && productPriceLabel(product)}</p>
                    {product.calories !== undefined && <p className="mt-1 font-sans text-sm font-bold text-on-surface-variant">{product.calories} kcal</p>}
                    {product.description && <p className="mt-2 font-sans text-sm font-bold leading-relaxed text-on-surface-variant">{product.description}</p>}
                    {renderWeeklyMeals(product)}
                    {canOrderPickup && !isWeeklyMealPlan(product) && (
                      <button type="button" disabled={!hasAvailableProductOptions(product)} onClick={() => startAddingProduct(product)} className="mt-4 w-full rounded-full bg-primary px-5 py-3 font-sans text-xs font-extrabold text-on-primary disabled:cursor-not-allowed disabled:opacity-45">
                        {!hasAvailableProductOptions(product)
                          ? 'Options unavailable'
                          : product.optionGroupIds.length > 0 ? 'Choose Options' : 'Add to Cart'}
                      </button>
                    )}
                  </div>
                </article>
              ))}
                  </div>
                </section>}
              </div>
            </>
          ) : (
            <div className="mt-6 rounded-3xl border border-dashed border-outline-variant bg-surface-container-low px-6 py-14 text-center">
              <PackageOpen className="mx-auto h-8 w-8 text-primary" />
              <h3 className="mt-4 font-display text-2xl font-bold text-primary">No products or sets available</h3>
              <p className="mt-2 font-sans text-sm font-bold text-on-surface-variant">Please check back soon.</p>
            </div>
          )}
          <div ref={catalogueEndRef} aria-hidden="true" />
        </section>

        <aside ref={checkoutSectionRef} id="customer-order" className={`${isCheckoutOpen ? 'fixed inset-0 z-50 block overflow-y-auto bg-surface p-4 pb-8 lg:mx-auto lg:max-w-[60rem] lg:p-8' : 'hidden'} scroll-mt-24 rounded-3xl border border-surface-container-high bg-white shadow-2xl`}>
          <div className="mb-4 flex items-center justify-between">
            <p className="font-sans text-xs font-extrabold uppercase tracking-[0.16em] text-secondary">Checkout</p>
            <button type="button" onClick={closeCheckout} disabled={isPlacingOrder} className="rounded-full bg-surface-container p-2 text-primary" aria-label="Close checkout"><X className="h-5 w-5" /></button>
          </div>
          <div className="flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 font-display text-xl font-bold text-primary"><ShoppingCart className="h-5 w-5" /> Order Summary</h2>
            <span className="rounded-full bg-primary/10 px-3 py-1 font-sans text-xs font-extrabold text-primary">{cartCount}</span>
          </div>

          {groupOrder && !paymentSession && !placedOrder && (
            <div className="mt-5"><GroupPickupContext group={groupOrder} country={store.country} /></div>
          )}

          {!canOrderPickup && (
            <p className="mt-5 rounded-2xl bg-surface-container-low p-4 font-sans text-sm font-bold text-on-surface-variant">
              {store.pickupEnabled && store.pickupLocations.length > 0
                ? 'No pickup dates are currently available.'
                : 'This Store is currently browse-only. Pickup ordering is not available.'}
            </p>
          )}

          {paymentReturnReconciliation && !placedOrder && (
            <section aria-live="polite" aria-labelledby="payment-return-confirming-heading" className="mt-5 rounded-2xl bg-primary/5 p-4 text-primary">
              <Clock3 className="h-6 w-6" />
              <h3 id="payment-return-confirming-heading" className="mt-2 font-display text-xl font-bold">
                {paymentReturnReconciliation.abandoned ? 'Payment was not completed.'
                  : paymentReturnReconciliation.timedOut ? 'Payment confirmation is taking longer.' : 'Checking payment status…'}
              </h3>
              <p className="mt-1 font-sans text-sm font-bold text-on-surface-variant">
                {paymentReturnReconciliation.abandoned ? 'Reopen the payment link to try again.'
                  : paymentReturnReconciliation.timedOut
                  ? 'Please do not pay again. We are still waiting for secure payment confirmation.'
                  : 'Please do not pay again. We are securely checking the payment you just made.'}
              </p>
              {checkoutError && <p role="alert" className="mt-3 rounded-2xl bg-error/10 p-3 font-sans text-xs font-bold text-error">{checkoutError}</p>}
            </section>
          )}

          {placedOrder && (
            <section ref={confirmationRef} aria-labelledby="order-confirmation-heading" className="mt-5 scroll-mt-24 rounded-2xl bg-green-50 p-4 text-green-800">
              <CheckCircle2 className="h-6 w-6" />
              <h3 id="order-confirmation-heading" className="mt-2 font-display text-xl font-bold">
                {placedOrder.paymentStatus === 'paid' ? 'Payment Successful' : confirmationCopy?.heading}
              </h3>
              <p className="mt-1 font-sans text-sm font-bold">{placedOrder.testPayment ? 'Test Mode payment. No real funds moved.' : confirmationCopy?.message}</p>
              {placedOrder.paymentStatus === 'pending_verification' && (
                <p className="mt-3 rounded-xl bg-white px-3 py-2 font-sans text-sm font-extrabold text-green-900">You do not need to pay again.</p>
              )}
              {placedOrder.groupOrder && (
                <div className="mt-4 space-y-3 rounded-2xl border border-green-200 bg-white/70 p-4">
                  <div>
                    <p className="font-sans text-[10px] font-extrabold uppercase tracking-wider text-green-700">Order Successfully Submitted</p>
                    <p className="mt-1 font-sans text-sm font-extrabold text-green-900">Your order was added to {placedOrder.groupOrder.name} Group.</p>
                  </div>
                  <GroupPickupContext group={placedOrder.groupOrder} country={store.country} />
                </div>
              )}
              <dl className="mt-4 grid gap-3 rounded-2xl bg-white/70 p-4">
                <div><dt className="font-sans text-[10px] font-extrabold uppercase tracking-wider text-green-700">Order Number</dt><dd className="mt-0.5 font-sans text-sm font-extrabold">{placedOrder.orderNumber}</dd></div>
                {placedOrder.pickupCode && <div><dt className="font-sans text-[10px] font-extrabold uppercase tracking-wider text-green-700">Pickup Code</dt><dd className="mt-0.5 font-display text-2xl font-bold tracking-[0.18em]">{placedOrder.pickupCode}</dd></div>}
                {placedOrder.fulfilments && <div className="col-span-2"><dt className="font-bold">Scheduled meals</dt><dd><ul>{placedOrder.fulfilments.map(day => <li key={day.id}>{day.date} · {day.time} · {day.method} · {day.pickupLocationName}{day.meals.map((meal, index) => <div key={index}><p>{meal.quantity} × {meal.productName}</p><MealOptionSummary snapshot={meal} /></div>)}</li>)}</ul></dd></div>}
                {placedOrder.weeklyFulfilments && <div className="col-span-2"><dt className="font-bold">Weekly Meal Plan · Mon–Fri</dt><dd><ul>{placedOrder.weeklyFulfilments.map(day => <li key={day.day} className="mt-2 text-sm font-bold">{day.day.toUpperCase()} · {day.date} · {day.pickupTime} · {day.pickupLocationName} · {day.quantity} × {day.productName}</li>)}</ul></dd></div>}
                <div><dt className="font-sans text-[10px] font-extrabold uppercase tracking-wider text-green-700">Pickup Date</dt><dd className="mt-0.5 font-sans text-sm font-extrabold">{formatPickupDateLabel(placedOrder.pickupDate, store.country)}</dd></div>
                <div><dt className="font-sans text-[10px] font-extrabold uppercase tracking-wider text-green-700">Pickup Location</dt><dd className="mt-0.5 font-sans text-sm font-extrabold">{placedOrder.pickupLocationName}</dd></div>
                <div><dt className="font-sans text-[10px] font-extrabold uppercase tracking-wider text-green-700">Pickup Time</dt><dd className="mt-0.5 font-sans text-sm font-extrabold">{placedOrder.pickupTime ? formatPickupTimeLabel(placedOrder.pickupTime, store.country) : placedOrder.pickupSession}</dd></div>
                <div><dt className="font-sans text-[10px] font-extrabold uppercase tracking-wider text-green-700">Order Status</dt><dd className="mt-0.5 font-sans text-sm font-extrabold">{confirmationCopy?.statusLabel}</dd></div>
                {placedOrder.paymentStatus === 'paid' && <div><dt className="font-sans text-[10px] font-extrabold uppercase tracking-wider text-green-700">Amount Paid</dt><dd className="mt-0.5 font-sans text-sm font-extrabold">{formatRegionCurrency(placedOrder.total, placedOrder.currency)}</dd></div>}
                <div><dt className="font-sans text-[10px] font-extrabold uppercase tracking-wider text-green-700">Payment Method</dt><dd className="mt-0.5 font-sans text-sm font-extrabold">{placedOrder.paymentMethodName}</dd></div>
              </dl>
              {placedOrder.orderSummary && <div className="mt-4"><PaymentOrderSummary summary={placedOrder.orderSummary} /></div>}
              <div className="mt-4 flex flex-col gap-2">
                {currentUser ? (
                  <>
                    <a href="/orders" className="inline-flex items-center justify-center gap-2 rounded-full bg-green-800 px-4 py-2.5 font-sans text-xs font-extrabold text-white">View My Order <ArrowRight className="h-3.5 w-3.5" /></a>
                    <p className="text-center font-sans text-xs font-bold text-green-800">You can check your order anytime from Account → My Orders.</p>
                  </>
                ) : claimableGuestOrder ? (
                  <div className="rounded-2xl bg-white/70 p-4 text-center">
                    <p className="font-sans text-xs font-extrabold text-green-900">Save this order to your MiseChef account.</p>
                    <button type="button" onClick={() => void saveGuestOrder()} className="mt-3 inline-flex items-center justify-center rounded-full bg-green-800 px-4 py-2.5 font-sans text-xs font-extrabold text-white">
                      Save my order
                    </button>
                    <p className="mt-2 font-sans text-xs font-bold text-green-800">Continue with Google to save your order.</p>
                  </div>
                ) : placedOrder.groupOrder ? (
                  <div className="rounded-2xl bg-white/70 p-4 text-center">
                    <p className="font-sans text-xs font-extrabold text-green-900">Please keep your Order Number for reference.</p>
                    <p className="mt-1 font-sans text-xs font-bold text-green-800">After payment verification, the Store can confirm your order via WhatsApp.</p>
                    <p className="mt-3 font-sans text-xs font-bold text-green-800">Create a free MiseChef account to keep future orders in one place.</p>
                    <a href={groupLoginReturnTo} className="mt-3 inline-flex items-center justify-center rounded-full bg-green-800 px-4 py-2.5 font-sans text-xs font-extrabold text-white">Sign In / Create Account</a>
                  </div>
                ) : null}
                <a href={`/store/${encodeURIComponent(store.slug)}`} className="inline-flex items-center justify-center gap-2 rounded-full bg-white px-4 py-2.5 font-sans text-xs font-extrabold text-green-800">Back to Store <ArrowRight className="h-3.5 w-3.5" /></a>
              </div>
            </section>
          )}

          {paymentReturnReconciliation?.weeklyPos ? null : paymentSession ? (
            <section ref={paymentStageRef} aria-labelledby="payment-stage-heading" className="mt-5 scroll-mt-24">
              {paymentSession.groupOrder && (
                <div className="mb-4 rounded-2xl border border-secondary/25 bg-secondary/10 p-4">
                  <p className="font-sans text-[10px] font-extrabold uppercase tracking-wider text-secondary">Order Successfully Submitted</p>
                  <p className="mt-1 font-sans text-sm font-extrabold text-primary">Order {paymentSession.orderNumber} was added to {paymentSession.groupOrder.name} Group.</p>
                  <div className="mt-3"><GroupPickupContext group={paymentSession.groupOrder} country={store.country} /></div>
                </div>
              )}
              <h3 id="payment-stage-heading" className="mb-3 font-display text-xl font-bold text-primary">Payment</h3>
              {checkoutError && <p role="alert" className="mb-3 rounded-2xl bg-error/10 p-3 font-sans text-xs font-bold text-error">{checkoutError}</p>}
              {paymentSession.orderSummary?.fulfilments && <ul aria-label="Paid order schedule" className="mb-4 space-y-2">{paymentSession.orderSummary.fulfilments.map(day => <li key={day.id} className="rounded-xl bg-surface-container-low p-3 font-bold">{day.date} · {day.time} · {day.method}{day.meals.map((meal, index) => <div key={index}><p>{meal.quantity} × {meal.productName}</p><MealOptionSummary snapshot={meal} /></div>)}</li>)}</ul>}
              <StorePaymentCheckout
                session={paymentSession}
                customerName={customerName}
                phone={phone}
                customerEmail={customerEmail}
                currency={store.currency}
                total={checkoutTotal}
                storeSlug={store.slug}
                storeName={store.name}
                storeWhatsApp={storeWhatsApp}
                country={store.country}
                returnUrl={(() => {
                  const url = new URL(paymentReturnUrl);
                  url.searchParams.set('payment_provider', paymentSession.provider);
                  url.searchParams.set('payment_session_id', paymentSession.paymentSessionId);
                  url.searchParams.set('payment_access_token', paymentSession.checkoutAccessToken);
                  return url.toString();
                })()}
                onComplete={paymentSessionId => verifyPayment(
                  paymentSession.provider,
                  paymentSessionId,
                  paymentSession.checkoutAccessToken
                )}
                onBack={async () => {
                  if (paymentSession.provider !== 'curlec') {
                    await storePaymentService.cancel(
                      slug,
                      paymentSession.provider,
                      paymentSession.paymentSessionId,
                      paymentSession.checkoutAccessToken
                    );
                  }
                  sessionStorage.removeItem(checkoutRecoveryKey);
                  setPaymentSession(null);
                  setCheckoutError('');
                }}
              />
            </section>
          ) : cartDetails.length > 0 ? (
            <>
              <section aria-labelledby="checkout-order-summary-heading">
                <h3 id="checkout-order-summary-heading" className="mt-5 font-sans text-xs font-extrabold uppercase tracking-[0.16em] text-secondary">Order Summary</h3>
              <div className="mt-5 space-y-4">
                {cartDetails.map(({ line, product, set, options, setItems, mealOptionDays, mealOptionError, lineTotal }) => (product || set) && (
                  <div key={line.key} className="border-b border-surface-container-high pb-4">
                    <div className="flex justify-between gap-3">
                      <div>
                        <p className="font-sans text-sm font-extrabold text-primary">{line.quantity} × {set?.name || product?.name}</p>{line.healthyLunchDate && <p className="text-sm font-bold text-primary">{scheduleDateLabel(line.healthyLunchDate)}</p>}
                        {mealOptionDays.filter(day => day.selectedMealOptions?.length).map((day, index) => <div key={index}><p className="mt-1 text-xs font-bold">{day.serviceDate && scheduleDateLabel(day.serviceDate)}</p><MealOptionSummary snapshot={day} /></div>)}
                        {mealOptionError && <p role="alert">{mealOptionError} Remove this line and select again.</p>}
                        {setItems.map(({ group, product: selectedProduct, adjustment }, index) => group && selectedProduct && (
                          <p key={`${group.id}-${selectedProduct.id}-${index}`} className="mt-0.5 font-sans text-[11px] font-bold text-on-surface-variant">
                            {group.name}: {selectedProduct.name}
                            {adjustment > 0 && ` (+${formatRegionCurrency(adjustment, store.currency)})`}
                          </p>
                        ))}
                        {options.map(({ group, option, selection }) => group && option && (
                          <p key={`${group.id}-${option.id}`} className="mt-0.5 font-sans text-[11px] font-bold text-on-surface-variant">
                            {group.name}: {option.name}{(selection.quantity || 1) > 1 && ` x${selection.quantity}`}
                            {option.priceAdjustment !== 0 && ` (${option.priceAdjustment > 0 ? '+' : '−'}${formatRegionCurrency(Math.abs(option.priceAdjustment), store.currency)})`}
                          </p>
                        ))}
                      </div>
                      <p className="font-sans text-sm font-extrabold text-secondary">{formatRegionCurrency(lineTotal, store.currency)}</p>
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <button type="button" aria-label={`Remove one ${set?.name || product?.name}`} onClick={() => setCart(current => current.flatMap(item => item.key !== line.key ? [item] : item.quantity > 1 ? [{ ...item, quantity: item.quantity - 1 }] : []))} className="rounded-full bg-surface-container p-2 text-primary"><Minus className="h-3.5 w-3.5" /></button>
                      <span className="min-w-6 text-center font-sans text-xs font-extrabold text-primary">{line.quantity}</span>
                      <button type="button" aria-label={`Add one ${set?.name || product?.name}`} onClick={() => setCart(current => current.map(item => item.key === line.key ? { ...item, quantity: Math.min(20, item.quantity + 1) } : item))} className="rounded-full bg-surface-container p-2 text-primary"><Plus className="h-3.5 w-3.5" /></button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-4 border-t border-surface-container-high pt-4">
                {!lunchGroupId && <div className="mb-3 min-w-0 space-y-1.5 font-sans text-xs">
                  <label htmlFor="checkout-promo-code" className="block font-bold text-on-surface-variant">Have a promo code?</label>
                  <div className="flex min-w-0 items-center gap-2">
                    <input id="checkout-promo-code" aria-label="Member promotion code" aria-describedby="checkout-promo-help" value={promotionCodeInput} maxLength={32} onChange={event=>{setPromotionCodeInput(event.target.value.toUpperCase());setPromotionCodePreview(null);setPromotionCodeMessage('');checkoutAttemptIdRef.current=crypto.randomUUID();}} className="min-h-10 min-w-0 flex-1 rounded-lg border border-surface-container-high bg-surface px-3 py-2 text-sm" placeholder="Enter code" autoComplete="off" />
                    <button type="button" disabled={isApplyingCode||!promotionCodeInput.trim()} onClick={()=>void applyPromotionCode()} className="min-h-10 shrink-0 rounded-lg border border-surface-container-high px-3 py-2 text-sm font-bold disabled:opacity-50">{isApplyingCode?'Checking…':'Apply'}</button>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <details id="checkout-promo-help" className="min-w-0 text-on-surface-variant">
                      <summary className="cursor-pointer">Promotion terms</summary>
                      <p className="mt-1 leading-snug">Member-only codes require a registered account. Daily limits reset at 12:00 AM Malaysia time. Codes do not replace or stack with Weekly Discounts.</p>
                    </details>
                    {(!currentUser||currentUser.isAnonymous)&&<a className="underline" href={`/login?returnTo=${encodeURIComponent(window.location.pathname)}`}>Sign in or register</a>}
                    {promotionCodeInput && <button type="button" className="underline" onClick={()=>{setPromotionCodeInput('');setPromotionCodePreview(null);setPromotionCodeMessage('');checkoutAttemptIdRef.current=crypto.randomUUID();}}>Remove code</button>}
                  </div>
                  {promotionCodeMessage&&<p role="alert" className="break-words leading-snug text-error">{promotionCodeMessage}</p>}
                  {promotionCodeInput&&!appliedPromotionCode&&!promotionCodeMessage&&<p className="leading-snug text-on-surface-variant">Apply the code again after changing your cart or fulfilment date.</p>}
                  {appliedPromotionCode&&<PromotionCodeSummary snapshot={appliedPromotionCode}/>}
                </div>}
                <dl className="space-y-2 font-sans text-sm font-bold text-on-surface-variant">
                {cartDetails.filter(item => item.weeklyPriceSnapshot).map(item => <div key={item.line.productId} className="text-sm"><p>Original Price: {formatRegionCurrency(item.weeklyPriceSnapshot!.originalPrice * item.line.quantity, store.currency)}</p><p>Discount: {formatRegionCurrency(item.weeklyPriceSnapshot!.discountAmount * item.line.quantity, store.currency)}</p><p>Final Weekly Price: {formatRegionCurrency(item.weeklyPriceSnapshot!.finalWeeklyPrice * item.line.quantity, store.currency)} (meal options added separately)</p></div>)}
                <div className="flex justify-between gap-3"><dt>Items subtotal</dt><dd className="text-primary">{formatRegionCurrency(cartTotal, store.currency)}</dd></div>
                {!appliedPromotionCode && cartPromotionEstimates.map(estimate => <div key={estimate.label} className="flex justify-between gap-3"><dt>🔥 {estimate.label}</dt><dd className="text-primary">−{formatRegionCurrency(estimate.savings, store.currency)}</dd></div>)}
                {!appliedPromotionCode && cartPromotionEstimate > 0 && <p className="text-[11px] font-bold text-outline">Promotion savings are confirmed securely at checkout.</p>}
                {fulfilmentMethod === 'delivery' && <div className="flex justify-between gap-3"><dt>{multiScheduleEnabled ? deliveryFeeLabel(proposedFulfilments?.length || 1) : 'Delivery Fee'}</dt><dd className="text-primary">{hasDisplayableDeliveryQuote ? formatRegionCurrency(customerDeliveryFee, store.currency) : isCalculatingDelivery ? 'Calculating…' : checkoutError ? 'Unavailable' : 'Pending'}</dd></div>}
                <div className="flex justify-between gap-3 border-t border-surface-container-high pt-2 text-base font-extrabold text-primary"><dt>Total</dt><dd>{fulfilmentMethod === 'delivery' && !deliveryQuoteReady ? 'Pending delivery fee' : formatRegionCurrency(checkoutTotal, store.currency)}</dd></div>
                </dl>

                {!lunchGroupId && fulfilmentMethod === 'pickup' && !multiScheduleEnabled && selectedPickupLocation && <dl aria-label="Pickup Details" className="mt-4 space-y-1 rounded-xl bg-surface-container-low p-3 font-sans text-sm font-bold text-primary">
                  <dt className="text-xs font-extrabold uppercase tracking-[0.16em] text-secondary">Pickup Details</dt>
                  <div><dt className="inline text-on-surface-variant">Location: </dt><dd className="inline">{selectedPickupLocation.name}</dd></div>
                  <div><dt className="inline text-on-surface-variant">Date: </dt><dd className="inline">{formatPickupDateLabel(pickupDate, store.country)}</dd></div>
                  <div><dt className="inline text-on-surface-variant">Time: </dt><dd className="inline">{formatPickupTimeLabel(pickupTime, store.country)}</dd></div>
                </dl>}
              </div>
              </section>

              <form id="store-checkout-form" onSubmit={startPayment} className="mt-5 flex flex-col gap-5 pb-4">
                <fieldset disabled={isPlacingOrder} className="contents">
                {lunchGroup && <div className="order-first space-y-3"><LunchCartSummary group={lunchGroup} subtotal={cartTotal} dates={weeklyCartPlan ? lunchGroup.dates : healthyDayCart ? [...new Set(cart.flatMap(line=>line.healthyLunchDate ? [line.healthyLunchDate] : []))] : [pickupDate || lunchGroup.dates[0]]}/>{lunchGroup.duration==='week'&&!weeklyCartPlan&&!healthyDayCart&&<label className="block text-sm font-bold">Lunch service date<select aria-label="Lunch service date" className="mt-1 w-full rounded-xl border p-3" value={pickupDate} onChange={e=>setPickupDate(e.target.value)}>{lunchGroup.dates.map(d=><option key={d} value={d}>{d}</option>)}</select></label>}{lunchGroup.mode==='nearby' && <><LunchAddress onChange={setLunchAddress}/>{lunchGroup.duration==='week' && <details><summary>Different delivery address by day</summary>{lunchGroup.dates.map(date=><div key={date} className="mt-3"><LunchAddress label={date} onChange={address=>setLunchAddresses(old=>({...old,[date]:address}))}/></div>)}</details>}</>}<button type="button" className="text-sm underline" onClick={()=>{setLunchGroupId('');setLunchGroup(undefined);const url=new URL(window.location.href);url.searchParams.delete('lunchGroup');window.history.replaceState(null,'',url);}}>Leave group ordering</button></div>}
                {import.meta.env.VITE_FIREBASE_PROJECT_ID === 'misechef-beta-fa4bf' && !groupOrder && <GroupDeliveryStoreLink slug={slug} />}
                {!lunchGroupId && (paymentMethods.length === 1 ? (
                  <section aria-label="Payment method" className="order-4 flex items-center justify-between rounded-xl border border-surface-container-high px-3 py-3">
                    <span className="font-sans text-xs font-extrabold uppercase tracking-[0.16em] text-secondary">Payment</span>
                    <span className="inline-flex items-center gap-2 font-sans text-sm font-extrabold text-primary">{getStorePaymentMethodLabel(paymentMethods[0].id)} <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" /></span>
                  </section>
                ) : <fieldset className="order-4">
                  <legend className="font-sans text-xs font-extrabold uppercase tracking-[0.16em] text-secondary">Payment</legend>
                  <div className="mt-2 space-y-2">
                    {paymentMethods.map(method => {
                      const isSelected = paymentMethodId === method.id;
                      return (
                        <label key={method.id} className={`relative flex cursor-pointer items-center justify-between rounded-xl border px-3 py-3 transition-colors ${isSelected ? 'border-primary bg-primary/5 ring-1 ring-primary/20' : 'border-surface-container-high bg-white hover:border-outline-variant'}`}>
                          <input type="radio" name="paymentMethod" value={method.id} checked={isSelected} onChange={() => setPaymentMethodId(method.id)} className="sr-only" />
                          <span className="flex items-center gap-2 font-sans text-sm font-extrabold text-primary"><PaymentMethodIcon methodId={method.id} /> {getStorePaymentMethodLabel(method.id)}</span>
                          {isSelected && <CheckCircle2 className="h-5 w-5 text-primary" aria-hidden="true" />}
                        </label>
                      );
                    })}
                  </div>
                </fieldset>)}

                <section aria-labelledby="customer-details-heading" className="order-3">
                  <h3 id="customer-details-heading" className="font-sans text-xs font-extrabold uppercase tracking-[0.16em] text-secondary">Customer</h3>
                  <div className="mt-2 space-y-2">
                    <label className="block">
                      <span className="font-sans text-xs font-extrabold text-primary">Name</span>
                      <input aria-label="Name" required autoComplete="name" placeholder="Your name" value={customerName} onChange={event => setCustomerName(event.target.value)} className="mt-1.5 min-h-12 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
                    </label>
                    <label className="block">
                      <span className="font-sans text-xs font-extrabold text-primary">Phone</span>
                      <input aria-label="Phone" required autoComplete="tel" inputMode="tel" placeholder="Your phone number" value={phone} onChange={event => setPhone(event.target.value)} className="mt-1.5 min-h-12 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
                    </label>
                    {(currentUser || usesCurlecPaymentLink) && (
                      <label className="block">
                        <span className="font-sans text-xs font-extrabold text-primary">Email {usesCurlecPaymentLink ? <span className="text-error">(required for secure payment)</span> : <span className="text-outline">(optional)</span>}</span>
                        <input aria-label="Email" type="email" required={usesCurlecPaymentLink} autoComplete="email" placeholder="Your email" value={customerEmail} onChange={event => setCustomerEmail(event.target.value)} className="mt-1.5 min-h-12 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
                      </label>
                    )}
                    <label className="block">
                      <span className="font-sans text-xs font-extrabold text-primary">Notes <span className="text-outline">(optional)</span></span>
                      <textarea aria-label="Notes" rows={2} placeholder="Anything the Store should know?" value={notes} onChange={event => setNotes(event.target.value)} className="mt-1.5 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
                    </label>
                  </div>
                </section>

                {!lunchGroupId && <section aria-labelledby="fulfilment-heading" className="order-1">
                  <h3 id="fulfilment-heading" className="font-sans text-xs font-extrabold uppercase tracking-[0.16em] text-secondary">Pickup or delivery</h3>
                {store.orderCutoffTime && !weeklyCartPlan && !(healthyDayCart && cartDateAllowed) && <p className="mt-2 text-xs text-on-surface-variant">Orders placed after {formatPickupTimeLabel(store.orderCutoffTime)} will start from the next available day for pickup or delivery.</p>}
                  {(healthyDayCart || weeklyCartPlan) && cartDateAllowed && <HealthyLunchCheckoutDates dates={dayGroups.map(group => group.date)} method={fulfilmentMethod} />}
                  {!cartDateAllowed && <p role="alert" className="mt-2 font-sans text-sm font-bold text-error">{scheduleError || weeklyCheckoutError || 'Choose an available day for each meal.'}</p>}
                  <div className="mt-2 flex gap-2">
                    <button type="button" onClick={() => { setFulfilmentMethod('pickup'); setDeliveryQuote(null); setDeliveryPriceConfirmation(null); }} className={`rounded-xl px-4 py-2.5 text-sm font-bold ${fulfilmentMethod === 'pickup' ? 'bg-primary text-on-primary' : 'bg-surface-container text-primary'}`}>Pickup</button>
                    {store.delivery?.enabled && store.delivery.fulfilment.preOrder.enabled && !groupOrder && <button type="button" disabled={afterOrderCutoff && !store.delivery.fulfilment.preOrder.enabled} onClick={() => { setFulfilmentMethod('delivery'); setDeliveryMode('preorder'); setDeliveryPriceConfirmation(null); }} className={`rounded-xl px-4 py-2.5 text-sm font-bold ${fulfilmentMethod === 'delivery' ? 'bg-primary text-on-primary' : 'bg-surface-container text-primary'}`}>Delivery</button>}
                  </div>
                </section>}

                {fulfilmentMethod === 'delivery' && <section aria-labelledby="delivery-details-heading" className="order-2">
                  <h3 id="delivery-details-heading" className="font-sans text-xs font-extrabold uppercase tracking-[0.16em] text-secondary">Delivery Details</h3>
                  <div className="mt-2 space-y-2">
                    <p className="text-sm font-bold">Order delivery at least one day in advance.</p>
                    {deliveryMode === 'preorder' && (!multiScheduleEnabled || weeklyCartPlan) && <><label className="block"><span className="font-sans text-xs font-extrabold text-primary">{weeklyCartPlan ? '5-Day Plan dates' : 'Delivery date'}</span><select aria-label="Delivery date" value={deliveryDate} onChange={event => setDeliveryDate(event.target.value)} className="mt-1.5 min-h-12 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary">{!validDeliveryDates.length && <option value="">No matching dates available</option>}{validDeliveryDates.map(date => <option key={date} value={date}>{weeklyCartPlan ? weekRangeLabel(date) : formatPickupDateLabel(date, store.country)}</option>)}</select></label>{!multiScheduleEnabled && <DeliveryTimeSelect label="Delivery time" hours={store.delivery.fulfilment.preOrder.deliveryHours} value={deliveryTime} onChange={setDeliveryTime} />}</>}
                    {!multiScheduleEnabled && store.delivery.subsidy.enabled && <p className="text-xs font-bold text-on-surface-variant">Spend {formatRegionCurrency(store.delivery.subsidy.minimumMerchandiseSpend, store.currency)} to enjoy delivery capped at {formatRegionCurrency(store.delivery.subsidy.maximumCustomerDeliveryCharge, store.currency)}.</p>}
                    <div className="relative">
                      <label className="block">
                        <span className="font-sans text-xs font-extrabold text-primary">Search delivery address</span>
                        <input aria-label="Search delivery address" required autoComplete="off" placeholder="Search Malaysia addresses and places" value={deliveryAddressQuery} onChange={event => invalidateDeliveryDestination(event.target.value)} className="mt-1.5 min-h-12 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary" />
                      </label>
                      {(isSearchingDeliveryAddress || isSelectingDeliveryAddress) && <p className="mt-2 text-xs font-bold text-on-surface-variant">Searching addresses…</p>}
                      {deliverySuggestions.length > 0 && <div role="listbox" aria-label="Delivery address results" className="absolute z-10 mt-1 w-full overflow-hidden rounded-2xl border border-surface-container-high bg-white shadow-lg">
                        {deliverySuggestions.map(suggestion => <button key={suggestion.placeId} type="button" role="option" onClick={() => selectDeliveryAddress(suggestion)} className="block w-full border-b border-surface-container-low px-4 py-3 text-left last:border-0 hover:bg-surface-container-low">
                          <span className="block font-sans text-sm font-extrabold text-primary">{suggestion.primaryText}</span>
                          {suggestion.secondaryText && <span className="mt-0.5 block text-xs font-bold text-on-surface-variant">{suggestion.secondaryText}</span>}
                        </button>)}
                        <p className="px-4 py-2 text-[10px] font-bold text-on-surface-variant">Powered by Google</p>
                      </div>}
                      {deliveryDestination && <label className="block text-sm font-bold">Full delivery address
                        <textarea aria-label="Full delivery address" maxLength={500} rows={3} value={deliveryDestination.formattedAddress} onChange={event => {
                          invalidateDeliveryQuoteRequest();
                          const formattedAddress = event.target.value;
                          setDeliveryDestination(current => current ? {...current, formattedAddress} : null);
                          setDeliveryAddressQuery(formattedAddress);
                          setDeliveryQuote(null);
                          setDeliveryPriceConfirmation(null);
                        }} className="mt-2 w-full rounded-2xl border border-surface-container-high p-3" />
                        <span className="block text-xs font-normal">Check the street, building and postcode. The selected map location stays unchanged; choose another search result to change the location.</span>
                      </label>}
                      {deliveryAddressError && <p role="alert" className="mt-2 text-xs font-bold text-error">{deliveryAddressError}</p>}
                    </div>
                    <input aria-label="Unit or floor" placeholder="Unit / Floor (optional)" value={deliveryUnit} onChange={event => setDeliveryUnit(event.target.value)} className="min-h-12 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary" />
                    <textarea aria-label="Delivery instructions" rows={2} placeholder="Delivery instructions (optional)" value={deliveryInstructions} onChange={event => setDeliveryInstructions(event.target.value)} className="w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary" />
                    {isCalculatingDelivery && <p className="text-sm font-bold text-on-surface-variant">{isRefreshingDeliveryQuote ? 'Checking delivery fee…' : 'Calculating delivery fee…'}</p>}
                    {!isCalculatingDelivery && checkoutError && !hasDisplayableDeliveryQuote && deliveryDestination && <div role="alert" className="rounded-xl bg-error/10 p-3 text-sm font-bold text-error"><p>{checkoutError}</p><button type="button" onClick={() => { void requestDeliveryQuote(); }} className="mt-2 rounded-full border border-error px-3 py-1.5 text-xs font-extrabold">Retry delivery quote</button></div>}
                    {deliveryPriceConfirmation && <p className="rounded-xl bg-amber-50 p-3 text-sm font-bold text-amber-900">Delivery fee updated from {formatRegionCurrency(deliveryPriceConfirmation.previousFee, store.currency)} to {formatRegionCurrency(deliveryPriceConfirmation.currentFee, store.currency)}. Review the new total, then confirm payment.</p>}
                    {hasDisplayableDeliveryQuote && deliveryQuote?.quote.days?.map((day, index) => <p key={`${day.date}_${index}`} className="text-sm font-bold text-primary">{day.date ? `${formatPickupDateLabel(day.date, store.country)}: ` : ''}{day.freeDeliveryApplied ? 'Free delivery' : formatRegionCurrency(day.customerDeliveryFee, store.currency)}</p>)}
                    {hasDisplayableDeliveryQuote && <p className="rounded-xl bg-emerald-50 p-3 text-sm font-bold text-emerald-900">{deliveryFeeLabel(proposedFulfilments?.length || 1)}: {store.currency === 'MYR' ? `RM${customerDeliveryFee.toFixed(2)}` : formatRegionCurrency(customerDeliveryFee, store.currency)}</p>}
                  </div>
                </section>}

                {!lunchGroupId && fulfilmentMethod === 'pickup' && <section aria-labelledby="pickup-details-heading" className="order-2">
                  <h3 id="pickup-details-heading" className="font-sans text-xs font-extrabold uppercase tracking-[0.16em] text-secondary">Pickup Details</h3>
                  <div className="mt-2 space-y-2">
                    {(!multiScheduleEnabled || weeklyCartPlan) && <label className="block">
                      <span className="font-sans text-xs font-extrabold text-primary">{weeklyCartPlan ? '5-Day Plan dates' : 'Date'}</span>
                      <select aria-label="Pickup date" required disabled={Boolean(groupOrder)} value={pickupDate} onChange={event => { const date = event.target.value; setPickupDate(date); setPickupTime(getCheckoutPickupTimes(date)[0] || ''); }} className="mt-1.5 min-h-12 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary disabled:opacity-70">
                        {!(groupOrder ? validPickupDates : pickupDatesWithTimes).length && <option value="">No matching dates available</option>}
                        {(groupOrder ? validPickupDates : pickupDatesWithTimes).map(date => <option key={date} value={date}>{weeklyCartPlan ? weekRangeLabel(date) : formatPickupDateLabel(date, store.country)}</option>)}
                      </select>
                    </label>}
                    {!groupOrder && !multiScheduleEnabled && <label className="block">
                      <span className="font-sans text-xs font-extrabold text-primary">Time</span>
                      <select aria-label="Pickup time" required value={pickupTime} onChange={event => setPickupTime(event.target.value)} className="mt-1.5 min-h-12 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary">
                        <option value="">Choose a pickup time</option>
                        {getCheckoutPickupTimes(pickupDate).map(time => <option key={time} value={time}>{formatPickupTimeLabel(time, store.country)}</option>)}
                      </select>
                    </label>}
                    <label className="block">
                      <span className="font-sans text-xs font-extrabold text-primary">Location</span>
                      <select aria-label="Pickup location" required disabled={Boolean(groupOrder)} value={pickupLocationId} onChange={event => setPickupLocationId(event.target.value)} className="mt-1.5 min-h-12 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary disabled:opacity-70">
                        {store.pickupLocations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}
                      </select>
                    </label>
                    {selectedPickupLocation && (
                      <div className="flex gap-2 rounded-2xl bg-surface-container-low p-3 font-sans text-xs font-bold leading-relaxed text-on-surface-variant">
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-secondary" aria-hidden="true" />
                        <div><p>{selectedPickupLocation.address}</p>{selectedPickupLocation.notes && <p className="mt-1">{selectedPickupLocation.notes}</p>}</div>
                      </div>
                    )}
                    {groupOrder && <label className="block">
                      <span className="font-sans text-xs font-extrabold text-primary">Session</span>
                      <select aria-label="Pickup session" required disabled={Boolean(groupOrder)} value={pickupSession} onChange={event => setPickupSession(event.target.value)} className="mt-1.5 min-h-12 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary disabled:opacity-70">
                        {store.pickupSessions.map(session => <option key={session} value={session}>{session}</option>)}
                      </select>
                    </label>}
                  </div>
                </section>}

                {!lunchGroupId && <>{multiScheduleEnabled && <section aria-label={weeklyCartPlan ? 'Weekly schedule' : 'Selected days'} className="order-0 space-y-3">
                  <h3 className="font-bold text-primary">{weeklyCartPlan ? 'Weekly schedule' : 'Selected days'}</h3>
                  {fulfilmentMethod === 'delivery' ? <>
                    <DeliveryTimeSelect label="General delivery time — applies to all dates" hours={store.delivery.fulfilment.preOrder.deliveryHours} value={deliveryTime} onChange={setDeliveryTime} />
                    <CompactDeliverySchedule resetKey={`${isCheckoutOpen}:${selectedWeekMonday}`} days={dayGroups.map(group => {
                      const customAddress = deliveryDays[group.date]?.destination;
                      const address = customAddress || deliveryDestination;
                      return { date: group.date, mealName: group.rows.map(row => row.label).join(', '), time: finalDeliveryTime(deliverySelection, group.date),
                        timeOverride: Boolean(deliveryDays[group.date]?.time && deliveryDays[group.date].time !== deliveryTime), addressOverride: Boolean(customAddress),
                        address: address?.formattedAddress, addressReady: Boolean(address?.formattedAddress.trim() && address.latitude && address.longitude) };
                    })} renderEditor={date => <>
                      {!weeklyCartPlan && dayGroups.find(group => group.date === date)!.dates.length > 1 && <label className="block text-sm font-bold">Day<select aria-label={`Delivery day for ${date}`} value={date} onChange={event => {
                        const group = dayGroups.find(group => group.date === date)!;
                        setLineSchedule(current => ({ ...current, ...Object.fromEntries(group.rows.map(row => [row.key, { date: event.target.value, time: '' }])) }));
                      }} className="mt-1 block min-h-12 w-full rounded-xl border p-2">{dayGroups.find(group => group.date === date)!.dates.map(option => <option key={option} value={option}>{scheduleDateLabel(option)}</option>)}</select></label>}
                      <DeliveryTimeSelect label={`Delivery time for ${date}`} hours={store.delivery.fulfilment.preOrder.deliveryHours} value={finalDeliveryTime(deliverySelection,date)} onChange={time => updateDeliverySelection({type:'day',date,time})} />
                      {deliveryDays[date]?.time && deliveryDays[date].time !== deliveryTime && <button type="button" className="min-h-11 text-xs font-bold underline" onClick={() => updateDeliverySelection({type:'day',date,time:''})}>Reset to general time{deliveryTime ? ` · ${formatPickupTimeLabel(deliveryTime,store.country)}` : ''}</button>}
                      <DeliveryDayAddress date={date} value={deliveryDays[date]?.destination} onChange={destination => updateDeliverySelection({type:'destination',date,destination})} />
                    </>} />
                  </> : <>                  {dayGroups.map(group => <div key={group.date} className="rounded-xl bg-surface-container-low p-3">
                    <p className="font-bold">{scheduleDateLabel(group.date)} — {group.rows.map(row => row.label).join(', ')}</p>
                    {!weeklyCartPlan && group.dates.length > 1 && <label className="block mt-2">Day
                      <select aria-label={`Day for ${group.rows.map(row => row.label).join(', ')}`} value={group.date} onChange={event => {
                        const date = event.target.value;
                        setLineSchedule(current => ({ ...current, ...Object.fromEntries(group.rows.map(row => [row.key, { date, time: '' }])) }));
                      }} className="m-2 rounded-lg p-2">{group.dates.map(date => <option key={date} value={date}>{scheduleDateLabel(date)}</option>)}</select>
                    </label>}
                  </div>)}</>}
                  {fulfilmentMethod === 'pickup' && <label className="block">Pickup time
                    <select aria-label="Pickup time" required value={pickupTime} onChange={event => setPickupTime(event.target.value)} className="m-2 rounded-lg p-2">
                      <option value="">Choose a pickup time</option>
                      {sharedPickupTimes.map(time => <option key={time} value={time}>{formatPickupTimeLabel(time, store.country)}</option>)}
                    </select>
                  </label>}
                </section>}</>}


                {fulfilmentMethod === 'delivery' && <section aria-label="Final delivery times" className="order-1 space-y-3 rounded-xl border border-surface-container-high p-3">
                  <h3 className="font-bold text-primary">Review delivery times · Malaysia time</h3>
                  <p className="text-xs">Delivery hours: {formatPickupTimeLabel(store.delivery.fulfilment.preOrder.deliveryHours.from, store.country)}–{formatPickupTimeLabel(store.delivery.fulfilment.preOrder.deliveryHours.to, store.country)}. Changing the general time applies it to all dates.</p>
                  {Object.keys(deliverySelection.pendingOverrides).length > 0 && <div className="space-y-2 rounded-lg bg-amber-50 p-3 text-xs">
                    <p>The general time now applies to all dates. Previous per-date overrides were removed: {Object.entries<DeliveryDaySelection>(deliverySelection.pendingOverrides).map(([date, day]) => `${date} ${day.time}`).join(', ')}.</p>
                    <button type="button" className="min-h-11 font-bold underline" onClick={() => updateDeliverySelection({type:'preserve'})}>Confirm keeping these previous per-date overrides</button>
                  </div>}
                  {(!multiScheduleEnabled ? [deliveryDate] : []).map(date => <p key={date} className="text-sm font-bold">{date || 'Choose a delivery date'} · {finalDeliveryTime(deliverySelection,date) ? formatPickupTimeLabel(finalDeliveryTime(deliverySelection,date),store.country) : 'Choose a delivery time'}{deliveryDays[date]?.time && deliveryDays[date].time !== deliveryTime ? ' · Per-date override' : ''}</p>)}
                  {deliveryOverrides && <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={deliverySelection.overridesConfirmed} onChange={event => updateDeliverySelection({type:'confirm',confirmed:event.target.checked})} />I confirm the per-date time overrides shown above.</label>}
                </section>}

                {!lunchGroupId && <section aria-labelledby="payment-instructions-heading" className="order-5 rounded-xl bg-surface-container-low p-3">
                  <h3 id="payment-instructions-heading" className="font-sans text-xs font-extrabold uppercase tracking-[0.16em] text-secondary">Payment Instructions</h3>
                  {paymentMethodId === 'stripe' || paymentMethodId === 'curlec' ? (
                    <p className="mt-2 font-sans text-sm font-bold leading-relaxed text-on-surface-variant">Your order details are saved first, then secure payment continues on the next step.</p>
                  ) : (
                    <>
                      <p className="mt-2 whitespace-pre-line font-sans text-sm font-bold leading-relaxed text-on-surface-variant">
                        {paymentMethodId === 'cash_on_pickup'
                          ? selectedPaymentMethod?.instructions || 'Payment will be collected when you pick up your order.'
                          : storePaymentMethodRequiresReceipt(paymentMethodId)
                            ? 'Continue to view the Store payment details and exact server-confirmed amount. Payment proof is required before submission.'
                            : selectedPaymentMethod?.instructions || 'Continue to the payment step.'}
                      </p>
                    </>
                  )}
                </section>}

                {groupOrder && !currentUser && !isAccountSuggestionDismissed && (
                  <section aria-labelledby="group-account-suggestion-heading" className="order-6 rounded-2xl border border-secondary/25 bg-secondary/10 p-4">
                    <h3 id="group-account-suggestion-heading" className="font-display text-lg font-bold text-primary">Want to track this order later?</h3>
                    <p className="mt-1 font-sans text-xs font-bold leading-relaxed text-on-surface-variant">Sign in or create a free MiseChef account before checkout to keep this order in My Orders.</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <a href={groupLoginReturnTo} onClick={preserveGroupCheckoutDraft} className="rounded-full bg-primary px-4 py-2.5 font-sans text-xs font-extrabold text-on-primary">Sign In / Create Account</a>
                      <button type="button" onClick={() => setIsAccountSuggestionDismissed(true)} className="rounded-full border border-primary px-4 py-2.5 font-sans text-xs font-extrabold text-primary">Continue as Guest</button>
                    </div>
                    <p className="mt-2 font-sans text-[10px] font-bold text-outline">Guest checkout remains available. Creating an account later will not claim this order.</p>
                  </section>
                )}

                {checkoutError && <p role="alert" className="order-7 rounded-2xl bg-error/10 p-3 font-sans text-xs font-bold text-error">{checkoutError}</p>}
                </fieldset>
              </form>
              <div className="mt-4 rounded-2xl border-t border-surface-container-high bg-white p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
                {lunchGroupId ? <button form="store-checkout-form" type="submit" disabled={isPlacingOrder || !lunchGroup} className="min-h-12 w-full rounded-full bg-primary px-5 py-3 font-bold text-on-primary disabled:opacity-50">{isPlacingOrder ? 'Submitting reservation…' : 'Confirm Group Order · No payment now'}</button> : <button form="store-checkout-form" type="submit" disabled={isPlacingOrder || !deliveryQuoteReady || !cartDateAllowed} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 py-3.5 font-sans text-sm font-extrabold text-on-primary shadow-lg shadow-primary/20 disabled:opacity-50">
                  {isPlacingOrder ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Processing payment…</> : fulfilmentMethod === 'delivery' && isRefreshingDeliveryQuote ? 'Checking delivery fee…' : fulfilmentMethod === 'delivery' && !deliveryQuoteReady ? isCalculatingDelivery ? 'Calculating delivery fee…' : checkoutError ? 'Delivery fee unavailable' : 'Delivery fee pending' : fulfilmentMethod === 'delivery' && deliveryPriceConfirmation ? `Confirm updated total · ${formatRegionCurrency(checkoutTotal, store.currency)}` : `${getPaymentActionLabel(paymentMethodId)} · ${formatRegionCurrency(checkoutTotal, store.currency)}`}
                </button>}
              </div>
            </>
          ) : !placedOrder && canOrderPickup ? (
            <p className="mt-5 font-sans text-sm font-bold text-on-surface-variant">Add a product or set to start your pickup pre-order.</p>
          ) : null}
        </aside>
      </div>

      {cartCount > 0 && (Boolean(productSlug || setId) || isCatalogueCartVisible) && !isCheckoutOpen && (
        <button type="button" onClick={() => setIsCheckoutOpen(true)} className="fixed bottom-6 right-6 z-40 hidden min-h-12 items-center rounded-full bg-primary px-5 py-3 font-sans text-sm font-extrabold text-on-primary shadow-xl shadow-primary/25 transition-transform hover:-translate-y-0.5 lg:inline-flex">View Cart · {cartCount} {cartCount === 1 ? 'item' : 'items'} · {fulfilmentMethod === 'delivery' && !deliveryQuoteReady ? 'Delivery pending' : formatRegionCurrency(checkoutTotal, store.currency)}</button>
      )}

      <section className="rounded-3xl border border-surface-container-high bg-white px-6 py-8 text-center shadow-sm">
        <MessageCircle className="mx-auto h-7 w-7 text-primary" />
        <h2 className="mt-3 font-display text-3xl font-bold text-primary">Need a Bulk Order?</h2>
        <p className="mx-auto mt-2 max-w-xl font-sans text-sm font-bold leading-relaxed text-on-surface-variant">Planning breakfast, meetings, catering or events?</p>
        {bulkOrderWhatsAppUrl ? (
          <a href={bulkOrderWhatsAppUrl} target="_blank" rel="noreferrer" className="mt-5 inline-flex items-center gap-2 rounded-full bg-green-700 px-6 py-3.5 font-sans text-sm font-extrabold text-white"><MessageCircle className="h-4 w-4" /> WhatsApp Us</a>
        ) : (
          <p className="mt-4 font-sans text-xs font-bold text-outline">Bulk order contact is not available yet.</p>
        )}
      </section>

      <section className="rounded-3xl bg-primary px-6 py-8 text-on-primary sm:flex sm:items-center sm:justify-between sm:gap-8">
        <div>
          <p className="font-sans text-[10px] font-extrabold uppercase tracking-[0.2em] text-on-primary/70">Finished here?</p>
          <h2 className="mt-2 font-display text-2xl font-bold">Explore MiseChef</h2>
          <p className="mt-2 max-w-2xl font-sans text-sm font-bold leading-relaxed text-on-primary/80">Browse public recipes and discover chef profiles. No account is required.</p>
        </div>
        <a href="/" className="mt-5 inline-flex shrink-0 items-center gap-2 rounded-full bg-white px-5 py-3 font-sans text-xs font-extrabold text-primary sm:mt-0"><Compass className="h-4 w-4" /> Explore MiseChef</a>
      </section>

      {cartCount > 0 && !isCheckoutOpen && (
        <button type="button" onClick={() => setIsCheckoutOpen(true)} className="fixed inset-x-3 bottom-3 z-40 flex min-h-14 items-center justify-between gap-3 rounded-2xl bg-primary px-5 py-3.5 text-on-primary shadow-2xl shadow-primary/30 lg:hidden">
          <span className="text-left font-sans text-sm font-extrabold">{cartCount} {cartCount === 1 ? 'item' : 'items'} · {fulfilmentMethod === 'delivery' && !deliveryQuoteReady ? 'Delivery pending' : formatRegionCurrency(checkoutTotal, store.currency)}</span>
          <span className="rounded-full bg-white px-5 py-2.5 font-sans text-sm font-extrabold text-primary">Checkout</span>
        </button>
      )}

      {configuringSet && configuredSetAnalysis && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-primary/50 p-0 sm:items-center sm:p-6">
          <section role="dialog" aria-modal="true" aria-labelledby="set-options-title" className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl">
            <div className="flex items-start justify-between gap-3">
              <div><p className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-secondary">Build your set</p><h2 id="set-options-title" className="mt-1 font-display text-3xl font-bold text-primary">{configuringSet.name}</h2><p className="mt-2 text-sm font-extrabold text-secondary">{formatRegionCurrency(configuredSetAnalysis.sellingPrice, store.currency)}</p></div>
              <button type="button" aria-label="Close set options" onClick={() => setConfiguringSet(null)} className="rounded-full bg-surface-container p-2 text-primary"><X className="h-5 w-5" /></button>
            </div>
            <div className="mt-6 space-y-5">{configuringSet.groups.map(group => {
              const availableOptions = group.options.flatMap(option => {
                const product = products.find(candidate => candidate.id === option.productId && candidate.available);
                return product ? [{ option, product }] : [];
              });
              const selectedIds = configuredSetItems[group.id] || [];
              return <fieldset key={group.id}>
                <legend className="text-sm font-extrabold text-primary">Choose your {group.name}{group.required && <span className="ml-1 text-error">*</span>}</legend>
                <p className="mt-1 text-[11px] font-bold text-on-surface-variant">{group.required ? `Choose ${group.selectionCount}` : `Optional · choose up to ${group.selectionCount}`}</p>
                <div className="mt-2 space-y-2">
                  {!group.required && <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3"><input type={group.selectionCount === 1 ? 'radio' : 'checkbox'} name={`set-${group.id}`} checked={selectedIds.length === 0} onChange={() => setConfiguredSetItems(current => ({ ...current, [group.id]: [] }))} /><span className="text-sm font-extrabold text-primary">No selection</span></label>}
                  {availableOptions.map(({ option, product }) => <label key={product.id} className="flex cursor-pointer items-center justify-between gap-4 rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3"><span className="flex min-w-0 items-center gap-3"><input type={group.selectionCount === 1 ? 'radio' : 'checkbox'} name={`set-${group.id}`} checked={selectedIds.includes(product.id)} disabled={group.selectionCount > 1 && !selectedIds.includes(product.id) && selectedIds.length >= group.selectionCount} onChange={() => setConfiguredSetItems(current => ({ ...current, [group.id]: group.selectionCount === 1 ? [product.id] : selectedIds.includes(product.id) ? selectedIds.filter(id => id !== product.id) : [...selectedIds, product.id] }))} /><span className="truncate text-sm font-extrabold text-primary">{product.name}</span></span><span className="shrink-0 text-xs font-bold text-on-surface-variant">{option.priceAdjustment > 0 ? `+${formatRegionCurrency(option.priceAdjustment, store.currency)}` : 'Included'}</span></label>)}
                </div>
              </fieldset>;
            })}</div>
            {configuredSetError && <p className="mt-5 rounded-2xl bg-error/10 p-3 text-xs font-bold text-error">{configuredSetError}</p>}
            <dl className="mt-6 rounded-2xl bg-surface-container-low p-4 text-xs"><div className="flex justify-between gap-3 text-on-surface-variant"><dt>Regular Value</dt><dd className="font-bold">{formatRegionCurrency(configuredSetAnalysis.regularValue, store.currency)}</dd></div><div className="mt-2 flex justify-between gap-3 text-primary"><dt className="font-extrabold">Set</dt><dd className="font-extrabold">{formatRegionCurrency(configuredSetAnalysis.sellingPrice, store.currency)}</dd></div><div className="mt-2 flex justify-between gap-3 text-green-700"><dt className="font-extrabold">Save</dt><dd className="font-extrabold">{formatRegionCurrency(configuredSetAnalysis.customerSaving, store.currency)}</dd></div></dl>
            <button type="button" disabled={Boolean(configuredSetError)} onClick={() => addConfiguredSet(configuringSet)} className="mt-4 w-full rounded-full bg-primary px-5 py-3.5 text-sm font-extrabold text-on-primary disabled:opacity-45">Add to Cart · {formatRegionCurrency(configuredSetAnalysis.sellingPrice, store.currency)}</button>
          </section>
        </div>
      )}

      {configuringProduct && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-primary/50 p-0 sm:items-center sm:p-6">
          <section role="dialog" aria-modal="true" aria-labelledby="product-options-title" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-sans text-[10px] font-extrabold uppercase tracking-[0.2em] text-secondary">Choose options</p>
                <h2 id="product-options-title" className="mt-1 font-display text-3xl font-bold text-primary">{configuringProduct.name}</h2>
                <p className="mt-2 font-sans text-sm font-extrabold text-secondary">
                  {formatRegionCurrency(configuredProductPrice, store.currency)}
                </p>
              </div>
              <button type="button" aria-label="Close options" onClick={() => setConfiguringProduct(null)} className="rounded-full bg-surface-container p-2 text-primary"><X className="h-5 w-5" /></button>
            </div>

            <div className="mt-6 space-y-5">
              {configuringProduct.optionGroupIds.map(groupId => {
                const group = optionGroupsById.get(groupId);
                if (!group?.available) return null;
                const availableOptions = group.options.filter(option => option.available);
                const selectedOptionIds = configuredOptions[group.id] || [];
                const { minimum, maximum } = getStoreOptionSelectionLimits(group);
                return (
                  <fieldset key={group.id}>
                    <legend className="font-sans text-sm font-extrabold text-primary">
                      {group.name}
                      {minimum > 0 && <span className="ml-1 text-error">*</span>}
                    </legend>
                    <p className="mt-1 font-sans text-[11px] font-bold text-on-surface-variant">
                      {formatStoreOptionSelectionRequirement(group)}
                    </p>
                    <div className="mt-2 space-y-2">
                      {group.selectionType === 'single' && minimum === 0 && (
                        <label className="flex cursor-pointer items-center justify-between gap-4 rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3">
                          <span className="flex items-center gap-3">
                            <input type="radio" name={group.id} checked={selectedOptionIds.length === 0} onChange={() => setConfiguredOptions(current => ({ ...current, [group.id]: [] }))} className="h-4 w-4 text-primary" />
                            <span className="font-sans text-sm font-extrabold text-primary">No selection</span>
                          </span>
                        </label>
                      )}
                      {availableOptions.map(option => (
                        <div key={option.id} className="flex items-center justify-between gap-4 rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3">
                          <span className="flex items-center gap-3">
                            {group.selectionType === 'single' ? (
                              <input type="radio" name={group.id} checked={selectedOptionIds.includes(option.id)} onChange={() => setConfiguredOptions(current => ({ ...current, [group.id]: [option.id] }))} className="h-4 w-4 text-primary" />
                            ) : (
                              <span className="inline-flex items-center gap-2" aria-label={`${option.name} quantity`}>
                                <button type="button" aria-label={`Decrease ${option.name}`} disabled={!selectedOptionIds.includes(option.id)} onClick={() => setConfiguredOptions(current => ({ ...current, [group.id]: (current[group.id] || []).filter((id, index, values) => id !== option.id || index !== values.lastIndexOf(option.id)) }))} className="rounded-full bg-white px-2 py-1 font-bold disabled:opacity-30">−</button>
                                <span className="min-w-4 text-center font-sans text-sm font-extrabold">{selectedOptionIds.filter(id => id === option.id).length}</span>
                                <button type="button" aria-label={`Increase ${option.name}`} disabled={selectedOptionIds.length >= maximum} onClick={() => setConfiguredOptions(current => ({ ...current, [group.id]: [...(current[group.id] || []), option.id] }))} className="rounded-full bg-white px-2 py-1 font-bold disabled:opacity-30">+</button>
                              </span>
                            )}
                            <span className="font-sans text-sm font-extrabold text-primary">{option.name}</span>
                          </span>
                          {option.priceAdjustment !== 0 && <span className="font-sans text-xs font-bold text-on-surface-variant">{option.priceAdjustment > 0 ? '+' : '−'}{formatRegionCurrency(Math.abs(option.priceAdjustment), store.currency)}</span>}
                        </div>
                      ))}
                      {group.selectionType === 'multiple' && <p className="font-sans text-xs font-bold text-on-surface-variant">Selected {selectedOptionIds.length} / {maximum}</p>}
                    </div>
                  </fieldset>
                );
              })}
            </div>

            {configuredSelectionError && (
              <p className="mt-5 rounded-2xl bg-error/10 p-3 font-sans text-xs font-bold text-error">
                {configuredSelectionError}
              </p>
            )}

            <div className="mt-6 rounded-2xl bg-surface-container-low p-4">
              <div className="flex justify-between gap-3 font-sans text-xs font-bold text-on-surface-variant">
                <span>Base price</span>
                <span>{formatRegionCurrency(configuringProduct.price, store.currency)}</span>
              </div>
              <div className="mt-2 flex justify-between gap-3 font-sans text-sm font-extrabold text-primary">
                <span>Final price</span>
                <span>{formatRegionCurrency(configuredProductPrice, store.currency)}</span>
              </div>
            </div>

            <button type="button" disabled={Boolean(configuredSelectionError)} onClick={() => addConfiguredProduct(configuringProduct, configuredSelections)} className="mt-4 w-full rounded-full bg-primary px-5 py-3.5 font-sans text-sm font-extrabold text-on-primary disabled:cursor-not-allowed disabled:opacity-45">
              Add to Cart · {formatRegionCurrency(configuredProductPrice, store.currency)}
            </button>
          </section>
        </div>
      )}
    </div>
  );
}

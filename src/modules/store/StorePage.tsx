import { weeklyShareUrl } from '../../../functions/weeklyMenuSharing.js';
import WeekCoverUpload from './WeekCoverUpload';
import WeeklyMenuShareButton from './WeeklyMenuShareButton';
import HealthyLunchOptionsEditor from './HealthyLunchOptionsEditor';
import type { HealthyLunchMeal, EmbeddedWeeklyMeals } from './types';
import { isWeeklyMealPlan, WEEKLY_DAYS, WEEK_SLOTS, validateWeeklyMealPlan } from '../../../functions/storeWeeklyMealPlan.js';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ClipboardList,
  Copy,
  Download,
  ExternalLink,
  ImagePlus,
  Layers3,
  MapPin,
  MonitorUp,
  Package,
  Pencil,
  Plus,
  QrCode,
  Search,
  Share2,
  Settings,
  Tag,
  Store as StoreIcon,
  Trash2,
  X
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { Recipe, Workspace, WorkspaceMemberRole } from '../../types';
import { getStorePermissions } from '../team/permissions';
import { formatRegionCurrency, useWorkspaceRegion } from '../../regions';
import {
  deleteStoreProductPhoto,
  uploadStoreBrandImage,
  uploadStorePaymentQr,
  uploadStoreProductPhoto,
  uploadHealthyLunchMealPhoto,
  uploadStoreProductSocialImage
} from '../../services/storage';
import { storeService } from './services';
import { deleteProductWithCleanup } from './productDeletion';
import { storeDeliveryService } from './services/deliveryService';
import StoreOrdersPanel from './StoreOrdersPanel';
import StoreSetsPanel from './StoreSetsPanel';
import StorePromotionCodesPanel from './StorePromotionCodesPanel';
import StorePromotionsPanel from './StorePromotionsPanel';
import {
  createStoreQrBlob,
  createStoreQrDataUrl,
  getPublicOrderingPath,
  getPublicOrderingUrl,
  getStoreProductShareData,
  getStoreShareData,
  getStoreQrFileName
} from './customerEntry';
import {
  createDefaultStoreDelivery,
  formatPickupDateLabel,
  formatPickupTimeLabel,
  formatStoreOptionSelectionRequirement,
  STORE_PAYMENT_METHODS,
  STORE_ORDER_DAYS,
  validateStoreOptionGroup,
  validateStoreProduct,
  resolveStoreDeliveryEnvironment,
  validateStoreSettings
} from './storeModel';
import type {
  StoreOptionGroup,
  StoreNotification,
  StoreProduct,
  StoreProductDraft,
  StoreSet,
  StoreSettingsDraft,
  WorkspaceStore
} from './types';
import {
  getProductSaveDiagnostic,
  getProductSaveErrorMessage,
  type ProductSaveStage
} from './productSaveFeedback';
import {
  filterAdminStoreProducts,
  getStoreProductEditorDraft,
  getEmbeddedHealthyLunchDraft,
  getRotatingHealthyLunchDraft,
  prepareHealthyLunchDraft,
  updateHealthyLunchMeal,
  syncHealthyLunchRecipe,
  getStoreProductEditorPresentation,
  getReadyToSellProductDraft,
  applyReadyToSellNutrition,
  getStoreProductValidationTarget
} from './storeProductVisibility';
import { calculateStoreProductCostAnalysis, resolveStoreProductEstimatedCost } from './storeCostModel';
import { loadRecipePhotoForStoreProduct } from './recipeProductPhoto';
import { recipeCostService } from '../costing/services';
import { loadIngredientNutritionProfiles } from '../nutrition/services/ingredientNutritionProfileService';
import { calculateRecipeNutrition } from '../nutrition/services/recipeNutritionCalculator';

interface StorePageProps {
  currentUser: User;
  workspace: Workspace;
  recipes: Recipe[];
  workspaceRole: WorkspaceMemberRole;
  readyToSellRecipe?: Recipe | null;
  onReadyToSellHandled?: () => void;
  focusOrderId?: string;
  notifications?: StoreNotification[];
  onNotificationClick?: (notification: StoreNotification) => void;
  onOpenPos?: () => void;
}

type StoreView = 'products' | 'sets' | 'promotions' | 'orders' | 'pickup' | 'settings';
type StoreSettingsTab = 'general' | 'payments' | 'pickup-delivery' | 'contact' | 'host-program';

interface ProductOptionEditor {
  id: string;
  name: string;
  selectionType: StoreOptionGroup['selectionType'];
  required: boolean;
  minimumSelections: number;
  maximumSelections: number;
  sortOrder: number;
  available: boolean;
  options: StoreOptionGroup['options'];
}

const emptyProductDraft = (): StoreProductDraft => ({
  photoUrl: '',
  name: '',
  description: '',
  price: 0,
  available: true,
  availableDay: 'all',
  optionGroupIds: []
});

const toSettingsDraft = (store: WorkspaceStore): StoreSettingsDraft => ({
  name: store.name,
  logoUrl: store.logoUrl,
  coverImageUrl: store.coverImageUrl,
  description: store.description,
  contactInformation: store.contactInformation,
  businessWhatsApp: store.businessWhatsApp,
  storeContact: { ...store.storeContact },
  businessHours: store.businessHours,
  pickupEnabled: store.pickupEnabled,
  deliveryEnabled: store.deliveryEnabled,
  ...(store.delivery ? { delivery: { ...store.delivery, pickup: { ...store.delivery.pickup } } } : {}),
  pickupOperatingHours: { ...(store.pickupOperatingHours || { start: '09:00', end: '21:00' }) },
  pickupSessions: [...store.pickupSessions],
  pickupLocations: store.pickupLocations.map(location => ({ ...location })),
  orderDays: [...store.orderDays],
  orderCutoffTime: store.orderCutoffTime || null,
  earliestPickupDays: store.earliestPickupDays,
  maximumAdvanceDays: store.maximumAdvanceDays,
  unavailableDates: [...store.unavailableDates],
  paymentMethods: store.paymentMethods.map(method => ({ ...method })),
  hostProgram: { ...store.hostProgram }
});

const toProductOptionEditor = (
  group: StoreOptionGroup,
  sortOrder: number
): ProductOptionEditor => ({
  id: group.id,
  name: group.name,
  selectionType: group.selectionType,
  required: group.required,
  minimumSelections: group.minimumSelections,
  maximumSelections: group.maximumSelections,
  sortOrder,
  available: group.available,
  options: group.options
    .map(option => ({ ...option }))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((option, index) => ({ ...option, sortOrder: index }))
});

const moveItem = <T,>(items: T[], fromIndex: number, toIndex: number) => {
  if (toIndex < 0 || toIndex >= items.length) return items;
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
};

const viewItems: Array<{ id: StoreView; label: string; question: string; icon: typeof Package }> = [
  { id: 'products', label: 'Products', question: 'What am I selling?', icon: Package },
  { id: 'sets', label: 'Sets & Combos', question: 'Which products can customers enjoy together?', icon: Layers3 },
  { id: 'promotions', label: 'Promotions', question: 'Which offers are active?', icon: Tag },
  { id: 'orders', label: 'Orders', question: 'What have customers ordered?', icon: ClipboardList },
  { id: 'pickup', label: 'Pickup', question: 'Where and when do customers collect?', icon: MapPin },
  { id: 'settings', label: 'Store Settings', question: 'How does my store look?', icon: Settings }
];

const storeSettingsTabs: Array<{ id: StoreSettingsTab; label: string }> = [
  { id: 'general', label: 'General' },
  { id: 'payments', label: 'Payments' },
  { id: 'pickup-delivery', label: 'Pickup & Delivery' },
  { id: 'contact', label: 'Contact' },
  { id: 'host-program', label: 'Host Program' }
];

export default function StorePage({
  currentUser,
  workspace,
  recipes,
  workspaceRole,
  readyToSellRecipe = null,
  onReadyToSellHandled = () => undefined,
  focusOrderId = '',
  notifications = [],
  onNotificationClick = () => undefined,
  onOpenPos = () => undefined
}: StorePageProps) {
  const region = useWorkspaceRegion();
  const permissions = getStorePermissions(workspaceRole);
  const visibleViewItems = viewItems.filter(item => (
    item.id === 'products'
    || (item.id === 'sets' && permissions.manageProducts)
    || (item.id === 'promotions' && permissions.manageStoreSettings)
    || (item.id === 'orders' && permissions.viewOrders)
    || ((item.id === 'pickup' || item.id === 'settings') && permissions.manageStoreSettings)
  ));
  const [activeView, setActiveView] = useState<StoreView>('products');
  const [settingsTab, setSettingsTab] = useState<StoreSettingsTab>('general');
  const [store, setStore] = useState<WorkspaceStore | null>(null);
  const [settingsDraft, setSettingsDraft] = useState<StoreSettingsDraft | null>(null);
  const [deliveryServiceKeys, setDeliveryServiceKeys] = useState<string[]>([]);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [currentRecipeCosting, setCurrentRecipeCosting] = useState<Recipe[]>([]);
  const [sets, setSets] = useState<StoreSet[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [optionGroups, setOptionGroups] = useState<StoreOptionGroup[]>([]);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [paymentQrFiles, setPaymentQrFiles] = useState<Partial<Record<'touch_n_go_qr' | 'duitnow_qr', File>>>({});
  const [productDraft, setProductDraft] = useState<StoreProductDraft>(emptyProductDraft);
  const [productOptions, setProductOptions] = useState<ProductOptionEditor[]>([]);
  const [savedOptionGroupId, setSavedOptionGroupId] = useState('');
  const [mealPhotoFiles, setMealPhotoFiles] = useState<Record<string, File>>({});
  const mealPreviewUrls = useRef<Record<string, string>>({});
  const [weekCoverFiles, setWeekCoverFiles] = useState<Record<string, File>>({});
  const [weekCoverErrors, setWeekCoverErrors] = useState<Record<string, string>>({});
  const clearMealPhotos = () => { setWeekCoverErrors({}); setWeekCoverFiles({}); Object.values(mealPreviewUrls.current).forEach(URL.revokeObjectURL); mealPreviewUrls.current = {}; setMealPhotoFiles({}); };
  useEffect(() => () => { Object.values(mealPreviewUrls.current).forEach(URL.revokeObjectURL); }, []);
  const [productPhotoFile, setProductPhotoFile] = useState<File | null>(null);
  const [productPhotoPreviewUrl, setProductPhotoPreviewUrl] = useState('');
  const [isRecipePhotoLoading, setIsRecipePhotoLoading] = useState(false);
  const [isRecipeNutritionLoading, setIsRecipeNutritionLoading] = useState(false);
  const [recipePhotoError, setRecipePhotoError] = useState('');
  const [editingProduct, setEditingProduct] = useState<StoreProduct | null>(null);
  const [isProductFormOpen, setIsProductFormOpen] = useState(false);
  const [recentlySavedProductId, setRecentlySavedProductId] = useState('');
  const productFormRef = useRef<HTMLFormElement | null>(null);
  const productFormHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const productNameInputRef = useRef<HTMLInputElement | null>(null);
  const productPriceInputRef = useRef<HTMLInputElement | null>(null);
  const productCaloriesInputRef = useRef<HTMLInputElement | null>(null);
  const productDescriptionInputRef = useRef<HTMLTextAreaElement | null>(null);
  const productPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const productOptionsRef = useRef<HTMLDivElement | null>(null);
  const productCardRefs = useRef(new Map<string, HTMLElement>());
  const productPhotoTransferIdRef = useRef(0);
  const productDraftRequestIdRef = useRef(0);
  useEffect(() => () => {
    productDraftRequestIdRef.current += 1;
    productPhotoTransferIdRef.current += 1;
  }, [workspace.id]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isStoreLoadError, setIsStoreLoadError] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrDownloadUrl, setQrDownloadUrl] = useState('');
  const [shareMessage, setShareMessage] = useState('');
  const [productShareMessage, setProductShareMessage] = useState('');
  const [sharedProductId, setSharedProductId] = useState('');
  const [isGeneratingQr, setIsGeneratingQr] = useState(false);
  const [unavailableDateDraft, setUnavailableDateDraft] = useState('');
  const [healthyBlockedDateDraft, setHealthyBlockedDateDraft] = useState('');
  const [storeName, setStoreName] = useState(() => {
    const firstName = currentUser.displayName?.trim().split(/\s+/)[0] || 'My';
    return firstName === 'My' ? 'My Store' : `${firstName}'s Store`;
  });

  useEffect(() => {
    if (visibleViewItems.some(item => item.id === activeView)) return;
    setActiveView('products');
    setIsProductFormOpen(false);
  }, [activeView, permissions.manageStoreSettings, permissions.viewOrders]);

  useEffect(() => {
    let isCancelled = false;

    const loadStore = async () => {
      setIsLoading(true);
      setErrorMessage('');
      setIsStoreLoadError(false);
      try {
        const loadedStore = await storeService.getWorkspaceStore(workspace.id);
        if (isCancelled) return;
        setStore(loadedStore);
        setSettingsDraft(loadedStore ? toSettingsDraft(loadedStore) : null);
        if (loadedStore) {
          const [productsResult, optionGroupsResult, setsResult] = await Promise.allSettled([
            storeService.listAdminProducts(workspace.id),
            storeService.listOptionGroups(workspace.id),
            storeService.listSets(workspace.id)
          ]);
          if (isCancelled) return;
          setProducts(productsResult.status === 'fulfilled' ? productsResult.value : []);
          setOptionGroups(optionGroupsResult.status === 'fulfilled' ? optionGroupsResult.value : []);
          setSets(setsResult.status === 'fulfilled' ? setsResult.value : []);
          for (const [label, result] of [
            ['products', productsResult],
            ['option groups', optionGroupsResult],
            ['sets', setsResult]
          ] as const) {
            if (result.status === 'rejected') {
              console.error(`Store ${label} load failed without blocking Store Settings.`, result.reason);
            }
          }
        } else {
          setProducts([]);
          setOptionGroups([]);
          setSets([]);
        }
        setActiveView(focusOrderId ? 'orders' : 'products');
      } catch (error) {
        if (!isCancelled) {
          setIsStoreLoadError(true);
          setErrorMessage(error instanceof Error ? error.message : 'Unable to load this Store.');
        }
      } finally {
        if (!isCancelled) setIsLoading(false);
      }
    };

    loadStore();
    return () => {
      isCancelled = true;
    };
  }, [currentUser.uid, workspace]);

  useEffect(() => {
    let isCancelled = false;
    setCurrentRecipeCosting([]);
    recipeCostService.resolveCurrentWorkspaceRecipeCosting(workspace.id)
      .then(costedRecipes => {
        if (!isCancelled) setCurrentRecipeCosting(costedRecipes);
      })
      .catch(() => {
        if (!isCancelled) setCurrentRecipeCosting([]);
      });
    return () => {
      isCancelled = true;
    };
  }, [recipes, workspace.id]);

  const visibleProducts = useMemo(
    () => filterAdminStoreProducts(products, workspace.id, productSearch),
    [productSearch, products, workspace.id]
  );
  const productEditorPresentation = getStoreProductEditorPresentation(editingProduct);

  useEffect(() => {
    if (!isProductFormOpen || activeView !== 'products') return;

    let focusFrame = 0;
    const layoutFrame = window.requestAnimationFrame(() => {
      focusFrame = window.requestAnimationFrame(() => {
        productFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        productNameInputRef.current?.focus({ preventScroll: true });
      });
    });
    return () => {
      window.cancelAnimationFrame(layoutFrame);
      window.cancelAnimationFrame(focusFrame);
    };
  }, [activeView, editingProduct?.id, isProductFormOpen]);

  useEffect(() => {
    if (!recentlySavedProductId || isProductFormOpen) return;

    let focusFrame = 0;
    const layoutFrame = window.requestAnimationFrame(() => {
      focusFrame = window.requestAnimationFrame(() => {
        const card = productCardRefs.current.get(recentlySavedProductId);
        card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        card?.focus({ preventScroll: true });
      });
    });
    const timeout = window.setTimeout(() => setRecentlySavedProductId(''), 1800);
    return () => {
      window.cancelAnimationFrame(layoutFrame);
      window.cancelAnimationFrame(focusFrame);
      window.clearTimeout(timeout);
    };
  }, [isProductFormOpen, recentlySavedProductId]);

  useEffect(() => {
    if (!focusOrderId) return;
    setActiveView('orders');
    setIsProductFormOpen(false);
  }, [focusOrderId]);

  useEffect(() => {
    if (!productPhotoFile) {
      setProductPhotoPreviewUrl('');
      return;
    }
    const previewUrl = URL.createObjectURL(productPhotoFile);
    setProductPhotoPreviewUrl(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [productPhotoFile]);

  useEffect(() => {
    if (!isShareOpen || !store) return;

    let isCancelled = false;
    const orderingUrl = getPublicOrderingUrl(window.location.origin, store.slug);
    setIsGeneratingQr(true);
    setQrDataUrl('');
    setShareMessage('');
    createStoreQrDataUrl(orderingUrl)
      .then(dataUrl => {
        if (!isCancelled) setQrDataUrl(dataUrl);
      })
      .catch(error => {
        console.error('Store QR generation failed.', error);
        if (!isCancelled) setShareMessage('Unable to create the QR code. Please try again.');
      })
      .finally(() => {
        if (!isCancelled) setIsGeneratingQr(false);
      });

    return () => {
      isCancelled = true;
    };
  }, [isShareOpen, store]);

  useEffect(() => {
    if (!qrDataUrl) {
      setQrDownloadUrl('');
      return;
    }
    try {
      const downloadUrl = URL.createObjectURL(createStoreQrBlob(qrDataUrl));
      setQrDownloadUrl(downloadUrl);
      return () => URL.revokeObjectURL(downloadUrl);
    } catch (error) {
      console.error('Store QR download preparation failed.', error);
      setQrDownloadUrl('');
      setShareMessage('Unable to prepare the QR code download. Please try again.');
    }
  }, [qrDataUrl]);

  const updateSettings = <K extends keyof StoreSettingsDraft>(
    field: K,
    value: StoreSettingsDraft[K]
  ) => {
    setSettingsDraft(current => current ? { ...current, [field]: value } : current);
  };

  const updateStoreContact = (
    field: keyof StoreSettingsDraft['storeContact'],
    value: string
  ) => {
    setSettingsDraft(current => current ? {
      ...current,
      ...(field === 'whatsapp' ? { businessWhatsApp: value } : {}),
      storeContact: { ...current.storeContact, [field]: value }
    } : current);
  };

  const toggleOrderDay = (dayId: StoreSettingsDraft['orderDays'][number]) => {
    if (!settingsDraft) return;
    const selected = settingsDraft.orderDays.includes(dayId);
    const nextDays = selected
      ? settingsDraft.orderDays.filter(day => day !== dayId)
      : STORE_ORDER_DAYS
        .map(day => day.id)
        .filter(day => [...settingsDraft.orderDays, dayId].includes(day));
    updateSettings('orderDays', nextDays);
  };

  const addUnavailableDate = () => {
    if (!settingsDraft || !unavailableDateDraft || settingsDraft.unavailableDates.includes(unavailableDateDraft)) return;
    updateSettings('unavailableDates', [...settingsDraft.unavailableDates, unavailableDateDraft].sort());
    setUnavailableDateDraft('');
  };

  const updateProduct = <K extends keyof StoreProductDraft>(
    field: K,
    value: StoreProductDraft[K]
  ) => {
    setProductDraft(current => ({ ...current, [field]: value }));
  };

  const clearMessages = () => {
    setMessage('');
    setErrorMessage('');
  };

  const copyOrderingLink = async () => {
    if (!store) return;
    try {
      await navigator.clipboard.writeText(getPublicOrderingUrl(window.location.origin, store.slug));
      setShareMessage('Ordering link copied.');
    } catch {
      setShareMessage('Copy failed. Select the link and copy it manually.');
    }
  };

  const shareOrderingLink = async () => {
    if (!store || typeof navigator.share !== 'function') return;
    try {
      await navigator.share(getStoreShareData(window.location.origin, store));
      setShareMessage('Store shared.');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setShareMessage('Unable to open sharing. Copy the ordering link instead.');
    }
  };

  const shareWeeklyMenu = async (slot: string, day?: string) => {
    if (!store || !editingProduct?.productSlug) throw new Error('Saved menu unavailable.');
    const base = getStoreProductShareData(window.location.origin, store, editingProduct).url;
    await navigator.clipboard.writeText(weeklyShareUrl(base, slot, day));
  };

  const shareProductLink = async (product: StoreProduct) => {
    const productSlug = product.productSlug;
    if (!store || !productSlug) return;

    const shareData = getStoreProductShareData(window.location.origin, store, { ...product, productSlug });
    setSharedProductId(product.id);
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share(shareData);
        setProductShareMessage('Product shared.');
        return;
      }
      await navigator.clipboard.writeText(shareData.url);
      setProductShareMessage('Product link copied.');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setProductShareMessage(typeof navigator.share === 'function'
        ? 'Unable to open sharing. Please try again.'
        : 'Copy failed. Please try again.');
    }
  };

  const downloadQrCode = () => {
    if (!store || !qrDownloadUrl) return;
    const link = document.createElement('a');
    link.href = qrDownloadUrl;
    link.download = getStoreQrFileName(store.slug);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setShareMessage('QR code downloaded.');
  };

  const saveStoreDraft = async (draft: StoreSettingsDraft, successMessage: string) => {
    if (!store || isSaving) return;
    const normalizedDraft = draft.delivery ? { ...draft, delivery: { ...draft.delivery, environment: resolveStoreDeliveryEnvironment() } } : draft;
    const validationError = validateStoreSettings(normalizedDraft, store.country);
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    setIsSaving(true);
    clearMessages();
    try {
      const updatedStore = await storeService.updateStore(store, normalizedDraft);
      setStore(updatedStore);
      setSettingsDraft(toSettingsDraft(updatedStore));
      setMessage(successMessage);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Unable to save this Store.');
    } finally {
      setIsSaving(false);
    }
  };

  const handlePickupSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!settingsDraft) return;
    await saveStoreDraft(settingsDraft, 'Pickup details saved.');
  };

  const handleSettingsSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!store || !settingsDraft || isSaving) return;

    setIsSaving(true);
    clearMessages();
    try {
      const [logoUrl, coverImageUrl] = await Promise.all([
        logoFile
          ? uploadStoreBrandImage({ workspaceId: workspace.id, kind: 'logo', file: logoFile })
          : Promise.resolve(settingsDraft.logoUrl),
        coverFile
          ? uploadStoreBrandImage({ workspaceId: workspace.id, kind: 'cover', file: coverFile })
          : Promise.resolve(settingsDraft.coverImageUrl)
      ]);
      const paymentMethods = await Promise.all(settingsDraft.paymentMethods.map(async method => {
        if (method.id !== 'touch_n_go_qr' && method.id !== 'duitnow_qr') return method;
        const file = paymentQrFiles[method.id];
        if (!file) return method;
        return {
          ...method,
          qrCodeUrl: await uploadStorePaymentQr({ workspaceId: workspace.id, methodId: method.id, file })
        };
      }));
      const nextDraft = { ...settingsDraft, logoUrl, coverImageUrl, paymentMethods, ...(settingsDraft.delivery ? { delivery: { ...settingsDraft.delivery, environment: resolveStoreDeliveryEnvironment() } } : {}) };
      const validationError = validateStoreSettings(nextDraft, store.country);
      if (validationError) throw new Error(validationError);
      const updatedStore = await storeService.updateStore(store, nextDraft);
      setStore(updatedStore);
      setSettingsDraft(toSettingsDraft(updatedStore));
      setLogoFile(null);
      setCoverFile(null);
      setPaymentQrFiles({});
      setMessage('Store settings saved.');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Unable to save Store settings.');
    } finally {
      setIsSaving(false);
    }
  };

  const [isMealRecipeLoading, setIsMealRecipeLoading] = useState(false);
  const syncMealRecipe = async (slot: typeof WEEK_SLOTS[number], day: typeof WEEKLY_DAYS[number], recipeId: string) => {
    const recipe = recipes.find(entry => entry.id === recipeId);
    if (!recipe || isMealRecipeLoading) return;
    const transferId = productPhotoTransferIdRef.current;
    setIsMealRecipeLoading(true);
    try {
      let nutrition;
      try {
        const profiles = await loadIngredientNutritionProfiles(recipe.ingredients.map(ingredient => ingredient.ingredientId || ''), workspace.id);
        nutrition = calculateRecipeNutrition(recipe, profiles, recipes);
      } catch { nutrition = undefined; }
      const sourcePhoto = recipe.imageUrl || recipe.coverImage;
      const file = sourcePhoto ? await loadRecipePhotoForStoreProduct({ recipeId, photoUrl: sourcePhoto }) : undefined;
      if (transferId !== productPhotoTransferIdRef.current) return;
      const key = `${slot}_${day}`;
      let photoUrl: string | undefined;
      if (file) {
        if (mealPreviewUrls.current[key]) URL.revokeObjectURL(mealPreviewUrls.current[key]);
        photoUrl = URL.createObjectURL(file);
        mealPreviewUrls.current[key] = photoUrl;
        setMealPhotoFiles(current => ({ ...current, [key]: file }));
      }
      setProductDraft(current => {
        const rotation = current.weeklyMenuVersion === 3;
        const week = rotation ? current.rotationWeeks?.[slot] : current.weeklyWeeks?.[slot];
        if (!week) return current;
        const meals = week.meals as EmbeddedWeeklyMeals;
        const meal = syncHealthyLunchRecipe(meals[day], recipe, nutrition);
        const updated = { ...week, meals: { ...meals, [day]: { ...meal, ...(photoUrl ? { photoUrl } : {}) } } };
        return rotation ? { ...current, rotationWeeks: { ...current.rotationWeeks, [slot]: updated } } : { ...current, weeklyWeeks: { ...current.weeklyWeeks, [slot]: updated } };
      });
    } catch (error) { setErrorMessage(error instanceof Error ? error.message : 'Unable to sync Recipe.'); }
    finally { setIsMealRecipeLoading(false); }
  };

  const openNewProduct = () => {
    productDraftRequestIdRef.current += 1;
    setIsRecipeNutritionLoading(false);
    productPhotoTransferIdRef.current += 1;
    setEditingProduct(null);
    setProductDraft(emptyProductDraft());
    setProductOptions([]);
    setSavedOptionGroupId('');
    setProductPhotoFile(null);
    setIsRecipePhotoLoading(false);
    setRecipePhotoError('');
    setIsProductFormOpen(true);
    clearMessages();
  };

  const openReadyToSellProduct = async (recipe: Recipe) => {
    const photoUrl = recipe.imageUrl || recipe.coverImage;
    const transferId = ++productPhotoTransferIdRef.current;
    const requestId = ++productDraftRequestIdRef.current;
    setActiveView('products');
    setEditingProduct(null);
    setProductDraft(getReadyToSellProductDraft(recipe));
    setProductOptions([]);
    setSavedOptionGroupId('');
    setProductPhotoFile(null);
    setRecipePhotoError('');
    setIsRecipePhotoLoading(Boolean(photoUrl));
    setIsRecipeNutritionLoading(true);
    setIsProductFormOpen(true);
    clearMessages();

    if (photoUrl) void loadRecipePhotoForStoreProduct({ recipeId: recipe.id, photoUrl })
      .then(photo => {
        if (productPhotoTransferIdRef.current === transferId) setProductPhotoFile(photo);
      })
      .catch(error => {
        if (productPhotoTransferIdRef.current === transferId) {
          setRecipePhotoError(error instanceof Error ? error.message : 'Unable to load the Recipe photo. Please choose a Product photo.');
        }
      })
      .finally(() => {
        if (productPhotoTransferIdRef.current === transferId) setIsRecipePhotoLoading(false);
      });

    let nutrition;
    try {
      const profiles = await loadIngredientNutritionProfiles(recipe.ingredients.map(ingredient => ingredient.ingredientId || ''), workspace.id);
      nutrition = calculateRecipeNutrition(recipe, profiles, recipes);
    } catch (error) {
      console.warn('Recipe nutrition was unavailable for Ready to Sell.', error);
      nutrition = { status: 'INCOMPLETE' as const, incompleteReasons: ['Nutrition profiles are unavailable.'] };
    } finally {
      if (productDraftRequestIdRef.current === requestId) setIsRecipeNutritionLoading(false);
    }
    if (productDraftRequestIdRef.current !== requestId) return;
    setProductDraft(current => applyReadyToSellNutrition(current, recipe, nutrition));
  };

  useEffect(() => {
    if (!readyToSellRecipe) return;
    void openReadyToSellProduct(readyToSellRecipe);
    onReadyToSellHandled();
  }, [readyToSellRecipe, onReadyToSellHandled]);

  const closeProductForm = () => {
    productDraftRequestIdRef.current += 1;
    setIsRecipeNutritionLoading(false);
    clearMealPhotos();
    productPhotoTransferIdRef.current += 1;
    setEditingProduct(null);
    setProductDraft(emptyProductDraft());
    setProductOptions([]);
    setSavedOptionGroupId('');
    setProductPhotoFile(null);
    setIsRecipePhotoLoading(false);
    setRecipePhotoError('');
    setIsProductFormOpen(false);
    clearMessages();
  };

  const openProductEditor = (product: StoreProduct) => {
    productDraftRequestIdRef.current += 1;
    setIsRecipeNutritionLoading(false);
    productPhotoTransferIdRef.current += 1;
    setEditingProduct(product);
    clearMealPhotos();
    if (product.weeklyWeeks) setProductDraft(getEmbeddedHealthyLunchDraft(product, products));
    else setProductDraft(getStoreProductEditorDraft(product));
    setProductOptions(product.optionGroupIds.flatMap(groupId => {
      const group = optionGroups.find(candidate => candidate.id === groupId);
      return group ? [toProductOptionEditor(group, product.optionGroupIds.indexOf(groupId))] : [];
    }));
    setSavedOptionGroupId('');
    setProductPhotoFile(null);
    setIsRecipePhotoLoading(false);
    setRecipePhotoError('');
    setIsProductFormOpen(true);
    clearMessages();
  };

  const addNewProductOptionGroup = () => {
    setProductOptions(current => [
      ...current,
      {
        id: storeService.createOptionGroupId(),
        name: '',
        selectionType: 'single',
        required: true,
        minimumSelections: 1,
        maximumSelections: 1,
        sortOrder: current.length,
        available: true,
        options: [],
      }
    ]);
  };

  const attachSavedOptionGroup = () => {
    if (!savedOptionGroupId || productOptions.some(group => group.id === savedOptionGroupId)) return;
    const group = optionGroups.find(candidate => candidate.id === savedOptionGroupId);
    if (!group) return;
    setProductOptions(current => [
      ...current,
      toProductOptionEditor(group, current.length)
    ]);
    setSavedOptionGroupId('');
  };

  const focusProductValidationError = (validationMessage: string) => {
    const target = getStoreProductValidationTarget(validationMessage);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        productFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        const targetElement = target === 'photo'
          ? productPhotoInputRef.current
          : target === 'name'
            ? productNameInputRef.current
            : target === 'description'
              ? productDescriptionInputRef.current
              : target === 'price'
                ? productPriceInputRef.current
                : target === 'calories'
                  ? productCaloriesInputRef.current
                : productOptionsRef.current?.querySelector<HTMLElement>('input, select, button');
        (targetElement || productFormHeadingRef.current)?.focus({ preventScroll: true });
      });
    });
  };

  const handleProductSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isMealRecipeLoading || isRecipeNutritionLoading || isRecipePhotoLoading) return;
    if (!store || isSaving) return;
    const configuredDraft = prepareHealthyLunchDraft(productDraft);

    const preflightError = validateStoreProduct({
      ...configuredDraft,
      photoUrl: productPhotoFile ? 'pending-upload' : configuredDraft.photoUrl,
      optionGroupIds: productOptions.map(group => group.id)
    }) || validateWeeklyMealPlan({ ...configuredDraft, id: editingProduct?.id || '' }, products, workspace.id);
    const optionError = productOptions
      .map((group, groupIndex) => validateStoreOptionGroup({
        ...group,
        sortOrder: groupIndex,
        options: group.options.map((option, optionIndex) => ({
          ...option,
          sortOrder: optionIndex
        }))
      }))
      .find(Boolean);
    if (preflightError || optionError) {
      const validationMessage = preflightError || optionError || 'Check the product details and try again.';
      setErrorMessage(validationMessage);
      focusProductValidationError(validationMessage);
      console.warn('[Store product save blocked]', getProductSaveDiagnostic({
        error: new Error(validationMessage),
        stage: 'validation',
        workspaceId: workspace.id,
        storeId: store.id,
        operation: editingProduct ? 'update' : 'create'
      }));
      return;
    }

    setIsSaving(true);
    clearMessages();
    setWeekCoverErrors({});
    let saveStage: ProductSaveStage = 'authorization';
    let coverImageUpdated = false;
    try {
      await storeService.assertCanManageProducts({
        workspace,
        userId: currentUser.uid,
        product: editingProduct
      });
      saveStage = 'option-groups';
      const savedGroups = await Promise.all(productOptions.map((group, groupIndex) => {
        const draft = {
          ...group,
          sortOrder: groupIndex,
          options: group.options.map((option, optionIndex) => ({
            ...option,
            sortOrder: optionIndex
          }))
        };
        const existing = optionGroups.find(candidate => candidate.id === group.id);
        return existing
          ? storeService.updateOptionGroup(existing, draft)
          : storeService.createOptionGroup({
            id: group.id,
            workspaceId: workspace.id,
            draft,
            createdBy: currentUser.uid
          });
      }));
      const productId = editingProduct?.id || storeService.createProductId();
      saveStage = 'photo-upload';
      const uploadedImages = productPhotoFile
        ? await Promise.all([
          uploadStoreProductPhoto({ workspaceId: workspace.id, productId, file: productPhotoFile }),
          uploadStoreProductSocialImage({ workspaceId: workspace.id, productId, file: productPhotoFile })
        ])
        : null;
      const weeklyWeeks = configuredDraft.weeklyWeeks ? structuredClone(configuredDraft.weeklyWeeks) : undefined;
      const rotationWeeks = configuredDraft.rotationWeeks ? structuredClone(configuredDraft.rotationWeeks) : undefined;
      if (configuredDraft.weeklyMenuVersion === 2 || configuredDraft.weeklyMenuVersion === 3) await Promise.all((Object.entries(mealPhotoFiles) as Array<[string, File]>).map(async ([key, file]) => {
        const [slot, day] = key.split('_'); const week = configuredDraft.weeklyMenuVersion === 3 ? rotationWeeks?.[slot] : weeklyWeeks?.[slot];
        if (week) (week.meals as EmbeddedWeeklyMeals)[day].photoUrl = await uploadHealthyLunchMealPhoto({ workspaceId: workspace.id, productId, file });
      }));
      await Promise.all((Object.entries(weekCoverFiles) as Array<[string, File]>).map(async ([slot, file]) => {
        const week = configuredDraft.weeklyMenuVersion === 3 ? rotationWeeks?.[slot] : weeklyWeeks?.[slot];
        if (week) {
          try {
            week.coverPhotoUrl = await uploadHealthyLunchMealPhoto({ workspaceId: workspace.id, productId, file });
            coverImageUpdated = true;
          }
          catch (error) {
            setWeekCoverErrors(current => ({ ...current, [slot]: 'Cover image upload failed. Please try again.' }));
            throw error;
          }
        }
      }));
      const embeddedCover = configuredDraft.weeklyMenuVersion === 3 ? rotationWeeks?.[WEEK_SLOTS.find(slot => rotationWeeks?.[slot])!]?.meals.mon : configuredDraft.weeklyMenuVersion === 2 ? (Object.values(weeklyWeeks || {}) as Array<{ startMonday: string; meals: EmbeddedWeeklyMeals }>).sort((a, b) => a.startMonday.localeCompare(b.startMonday))[0]?.meals.mon as HealthyLunchMeal | undefined : undefined;
      const photoUrl = uploadedImages?.[0] || configuredDraft.photoUrl || embeddedCover?.photoUrl;
      const nextDraft: StoreProductDraft = {
        ...configuredDraft,
        weeklyWeeks,
        rotationWeeks,
        photoUrl,
        ...(uploadedImages ? { socialImageUrl: uploadedImages[1] } : {}),
        optionGroupIds: savedGroups.map(group => group.id)
      };
      saveStage = 'product-write';
      const savedProduct = editingProduct
        ? await storeService.updateProduct(editingProduct, nextDraft)
        : await storeService.createProduct({
          id: productId,
          workspaceId: workspace.id,
          draft: nextDraft,
            createdBy: currentUser.uid
          });
      const orphanedGroupIds = editingProduct
        ? editingProduct.optionGroupIds.filter(groupId => (
          !nextDraft.optionGroupIds.includes(groupId)
          && !products.some(product => (
            product.id !== editingProduct.id && product.optionGroupIds.includes(groupId)
          ))
        ))
        : [];
      saveStage = 'cleanup';
      const deletionResults = await Promise.allSettled(
        orphanedGroupIds.map(groupId => storeService.deleteOptionGroup(groupId))
      );
      const deletedGroupIds = new Set(orphanedGroupIds.filter((_, index) => (
        deletionResults[index].status === 'fulfilled'
      )));
      const groupDeletionFailed = deletionResults.some(result => result.status === 'rejected');

      setOptionGroups(current => {
        const savedIds = new Set(savedGroups.map(group => group.id));
        return [...current.filter(group => !savedIds.has(group.id) && !deletedGroupIds.has(group.id)), ...savedGroups]
          .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
      });
      setProducts(current => [
        savedProduct,
        ...current.filter(product => product.id !== savedProduct.id)
      ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
      setEditingProduct(null);
      setProductDraft(emptyProductDraft());
      setProductOptions([]);
      setProductPhotoFile(null);
      setIsProductFormOpen(false);
      clearMealPhotos();
      setRecentlySavedProductId(savedProduct.id);
      setMessage(`${coverImageUpdated ? '✓ Image Updated. ' : ''}${groupDeletionFailed
        ? 'Product saved. One unused option group could not be deleted; please try again.'
        : editingProduct ? 'Product updated.' : 'Product added.'}`);
    } catch (error) {
      console.error('[Store product save failed]', getProductSaveDiagnostic({
        error,
        stage: saveStage,
        workspaceId: workspace.id,
        storeId: store.id,
        operation: editingProduct ? 'update' : 'create'
      }));
      setErrorMessage(getProductSaveErrorMessage(error, saveStage));
    } finally {
      setIsSaving(false);
    }
  };

  const handleProductDelete = async () => {
    if (!editingProduct || isSaving) return;
    if (!window.confirm(`Delete ${editingProduct.name}? This cannot be undone.`)) return;

    setIsSaving(true);
    clearMessages();
    const productToDelete = editingProduct;
    try {
      const sharedGroupIds = new Set(
        products
          .filter(product => product.id !== productToDelete.id)
          .flatMap(product => product.optionGroupIds)
      );
      const orphanedGroupIds = productToDelete.optionGroupIds.filter(groupId => !sharedGroupIds.has(groupId));
      const cleanupFailed = await deleteProductWithCleanup(
        () => storeService.deleteProduct(productToDelete.id),
        [
          () => deleteStoreProductPhoto({
            workspaceId: workspace.id,
            productId: productToDelete.id,
            photoUrl: productToDelete.photoUrl
          }),
          ...orphanedGroupIds.map(groupId => () => storeService.deleteOptionGroup(groupId))
        ]
      );
      setProducts(current => current.filter(product => product.id !== productToDelete.id));
      setOptionGroups(current => current.filter(group => !orphanedGroupIds.includes(group.id)));
      setEditingProduct(null);
      setProductDraft(emptyProductDraft());
      setProductOptions([]);
      setProductPhotoFile(null);
      setIsProductFormOpen(false);
      setMessage(cleanupFailed
        ? 'Product deleted. Some unused photos or options could not be removed.'
        : 'Product deleted.');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Unable to delete this product.');
    } finally {
      setIsSaving(false);
    }
  };

  const readImageFile = (
    event: ChangeEvent<HTMLInputElement>,
    setter: (file: File | null) => void
  ) => setter(event.target.files?.[0] || null);

  const handleProductPhotoChange = (event: ChangeEvent<HTMLInputElement>) => {
    productPhotoTransferIdRef.current += 1;
    setIsRecipePhotoLoading(false);
    setRecipePhotoError('');
    readImageFile(event, setProductPhotoFile);
  };

  const handleSetUpStore = async (event: FormEvent) => {
    event.preventDefault();
    const name = storeName.trim();
    if (!name) {
      setErrorMessage('Store name is required.');
      return;
    }

    setIsSaving(true);
    setErrorMessage('');
    try {
      const createdStore = await storeService.ensureWorkspaceStore({ ...workspace, name }, currentUser.uid);
      setStore(createdStore);
      setSettingsDraft(toSettingsDraft(createdStore));
      setMessage('Your Store is ready. Add your first product when you are ready.');
      setActiveView('products');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Unable to set up your Store.');
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return <div className="h-80 animate-pulse rounded-3xl bg-surface-container-low" aria-label="Loading Store" />;
  }

  if (!store || !settingsDraft) {
    if (!isStoreLoadError) {
      return (
        <section className="mx-auto max-w-3xl rounded-3xl border border-surface-container-high bg-white p-8 text-center shadow-sm sm:p-12">
          <span className="mx-auto inline-flex rounded-full bg-primary/10 p-4 text-primary"><StoreIcon className="h-7 w-7" /></span>
          <h1 className="mt-5 font-display text-4xl font-bold text-primary">Start selling with MiseChef</h1>
          <p className="mx-auto mt-3 max-w-xl font-sans text-sm font-bold leading-relaxed text-on-surface-variant sm:text-base">Create a Store when you're ready to sell food and accept orders.</p>
          <form onSubmit={handleSetUpStore} className="mx-auto mt-7 max-w-md space-y-3 text-left">
            <label htmlFor="store-name" className="block font-sans text-xs font-extrabold uppercase tracking-[0.14em] text-primary">Store name</label>
            <input id="store-name" value={storeName} onChange={event => setStoreName(event.target.value)} className="w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
            {errorMessage && <p role="alert" className="font-sans text-sm font-bold text-error">{errorMessage}</p>}
          {permissions.manageStoreSettings && <button type="submit" disabled={isSaving} className="w-full rounded-full bg-primary px-6 py-3 font-sans text-sm font-extrabold text-on-primary shadow-sm disabled:opacity-50">{isSaving ? 'Setting up...' : 'Set Up Store'}</button>}
          </form>
        </section>
      );
    }
    return (
      <section className="rounded-3xl border border-error/30 bg-error/10 p-8 text-center">
        <h1 className="font-display text-3xl font-bold text-error">Store unavailable</h1>
        <p className="mt-3 font-sans text-sm font-bold text-error">{errorMessage || 'This Store could not be loaded.'}</p>
      </section>
    );
  }

  const currentView = viewItems.find(item => item.id === activeView) || viewItems[0];
  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-sans text-[10px] font-extrabold uppercase tracking-[0.2em] text-secondary">Chef Store</p>
          <h1 className="mt-1 font-display text-4xl font-bold text-primary">{currentView.label}</h1>
          <p className="mt-2 font-sans text-sm font-bold text-on-surface-variant">{currentView.question}</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          {permissions.processOrders && <button type="button" onClick={onOpenPos} className="inline-flex items-center justify-center gap-2 rounded-full bg-secondary px-5 py-3 font-sans text-xs font-extrabold text-on-secondary shadow-sm">
            <MonitorUp className="h-4 w-4" /> Open POS
          </button>}
          <button type="button" onClick={() => setIsShareOpen(true)} className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-5 py-3 font-sans text-xs font-extrabold text-on-primary shadow-sm">
            <Share2 className="h-4 w-4" /> Share & QR
          </button>
          <a href={getPublicOrderingPath(store.slug)} target="_blank" rel="noreferrer" className="inline-flex items-center justify-center gap-2 rounded-full border border-surface-container-high bg-white px-5 py-3 font-sans text-xs font-extrabold text-primary shadow-sm">
            <ExternalLink className="h-4 w-4" /> View Store
          </a>
        </div>
      </header>

      <nav aria-label="Store management" className="flex gap-2 overflow-x-auto pb-1">
        {visibleViewItems.map(item => {
          const Icon = item.icon;
          return (
            <button key={item.id} type="button" onClick={() => {
              if (item.id === 'pickup') {
                setActiveView('settings');
                setSettingsTab('pickup-delivery');
              } else {
                setActiveView(item.id);
                if (item.id === 'settings') setSettingsTab('general');
              }
              setIsProductFormOpen(false);
              clearMessages();
            }} className={`inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 font-sans text-xs font-extrabold transition ${
              ((item.id === 'pickup' && activeView === 'settings' && settingsTab === 'pickup-delivery')
                || (item.id === 'settings' && activeView === 'settings' && settingsTab !== 'pickup-delivery')
                || (item.id !== 'pickup' && item.id !== 'settings' && activeView === item.id))
                ? 'bg-primary text-on-primary'
                : 'bg-white text-primary shadow-sm'
            }`}>
              <Icon className="h-4 w-4" /> {item.label}
            </button>
          );
        })}
      </nav>

      {(message || (errorMessage && !isProductFormOpen)) && (
        <p role={errorMessage ? 'alert' : 'status'} className={`rounded-2xl px-4 py-3 font-sans text-sm font-bold ${
          errorMessage ? 'bg-error/10 text-error' : 'bg-primary/10 text-primary'
        }`}>
          {errorMessage || message}
        </p>
      )}

      {activeView === 'products' && (
        <section>
          <div className="flex items-center justify-between gap-4">
            <p className="font-sans text-sm font-bold text-on-surface-variant">{products.length} {products.length === 1 ? 'product' : 'products'}</p>
            {permissions.manageProducts && <button type="button" onClick={openNewProduct} className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 font-sans text-xs font-extrabold text-on-primary">
              <Plus className="h-4 w-4" /> Add Product
            </button>}
          </div>

          <label className="relative mt-5 block">
            <span className="sr-only">Search Store products</span>
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-outline" />
            <input
              type="search"
              value={productSearch}
              onChange={event => setProductSearch(event.target.value)}
              placeholder="Search all products"
              aria-label="Search Store products"
              className="w-full rounded-2xl border border-surface-container-high bg-white py-3 pl-11 pr-4 font-sans text-sm font-bold text-primary outline-none focus:border-primary"
            />
          </label>

          {isProductFormOpen && (
            <form
              ref={productFormRef}
              onSubmit={handleProductSave}
              aria-labelledby="store-product-form-heading"
              data-product-form-mode={editingProduct ? 'edit' : 'add'}
              className={`mt-6 scroll-mt-24 rounded-3xl border bg-white p-5 shadow-sm transition sm:p-7 ${
                editingProduct
                  ? 'border-secondary/40 ring-4 ring-secondary/10'
                  : 'border-transparent'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2
                    ref={productFormHeadingRef}
                    id="store-product-form-heading"
                    tabIndex={-1}
                    className="font-display text-2xl font-bold text-primary outline-none"
                  >
                    {productEditorPresentation.title}
                  </h2>
                  <p aria-live="polite" className={`mt-1 font-sans text-sm font-bold ${editingProduct ? 'text-secondary' : 'text-on-surface-variant'}`}>
                    {productEditorPresentation.context}
                  </p>
                </div>
                <button type="button" aria-label="Close product editor" onClick={closeProductForm} className="rounded-full bg-surface-container p-2 text-primary"><X className="h-4 w-4" /></button>
              </div>

              <div className="mt-6 grid gap-5 md:grid-cols-2">
                <label className="block">
                  <span className="font-sans text-xs font-extrabold text-primary">Product Name</span>
                  <input ref={productNameInputRef} value={productDraft.name} onChange={event => updateProduct('name', event.target.value)} className="mt-2 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
                </label>
                <label className="block">
                  <span className="font-sans text-xs font-extrabold text-primary">Product Type</span>
                  <select aria-label="Product Type" value={productDraft.productType ?? 'single'} onChange={event => {
                    const productType = event.target.value as StoreProductDraft['productType'];
                    setProductDraft(current => ({ ...current, productType, weeklyMenuVersion: productType === 'weekly_meal_plan' ? 3 : undefined, weeklyWeeks: undefined, rotationWeeks: productType === 'weekly_meal_plan' ? current.rotationWeeks || {} : undefined, rotationStartMonday: productType === 'weekly_meal_plan' ? current.rotationStartMonday || '' : undefined, healthyLunchBlockedDates: productType === 'weekly_meal_plan' ? current.healthyLunchBlockedDates || [] : undefined, weeklyMeals: undefined, ...(productType === 'weekly_meal_plan' ? { availableDay: 'all', optionGroupIds: [] } : {}) }));
                    clearMealPhotos();
                    if (productType === 'weekly_meal_plan') setProductOptions([]);
                  }} className="mt-2 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 text-sm font-bold text-primary">
                    <option value="single">Single Product</option><option value="weekly_meal_plan">Weekly Meal Plan</option>
                  </select>
                </label>
                {isWeeklyMealPlan(productDraft) && <fieldset disabled={isMealRecipeLoading} className="space-y-3 md:col-span-2"><legend className="font-bold text-primary">Healthy Lunch · Mon–Fri</legend>
                  {![2, 3].includes(productDraft.weeklyMenuVersion || 0) ? <div className="rounded-xl border p-3"><p className="text-sm">This existing plan keeps its saved weekly menu.</p><button type="button" onClick={() => setProductDraft(getEmbeddedHealthyLunchDraft(editingProduct!, products))} className="mt-2 rounded-full border px-4 py-2 font-bold">Edit meals in Healthy Lunch setup</button></div> : <>
                  {productDraft.weeklyMenuVersion === 2 ? <div className="rounded-xl border p-3 text-sm"><p>This plan uses fixed dated weeks.</p><button type="button" onClick={() => { clearMealPhotos(); setProductDraft(getRotatingHealthyLunchDraft(editingProduct!, products)); }} className="mt-2 rounded-full border px-4 py-2 font-bold">Convert to repeating rotation</button></div> : <>
                    <label className="block text-sm font-bold">Rotation start Monday<input aria-label="Rotation start Monday" type="date" value={productDraft.rotationStartMonday || ''} onChange={event => updateProduct('rotationStartMonday', event.target.value)} className="mt-1 block w-full rounded-xl border p-3" /></label>
                    <p className="text-sm text-on-surface-variant">Configure any 1–4 weeks. Configured weeks repeat in slot order from the start Monday.</p>
                    <label className="block text-sm font-bold">Block Healthy Lunch date<input aria-label="Block Healthy Lunch date" type="date" value={healthyBlockedDateDraft} onChange={event => setHealthyBlockedDateDraft(event.target.value)} className="mt-1 block w-full rounded-xl border p-3" /></label>
                    <button type="button" disabled={!healthyBlockedDateDraft} onClick={() => { setProductDraft(current => ({ ...current, healthyLunchBlockedDates: [...new Set([...(current.healthyLunchBlockedDates || []), healthyBlockedDateDraft])].sort() })); setHealthyBlockedDateDraft(''); }} className="rounded-full border px-4 py-2 font-bold disabled:opacity-40">Block date</button>
                    {(productDraft.healthyLunchBlockedDates || []).map(date => <div key={date} className="flex items-center gap-2 text-sm"><span>{date}</span><button type="button" aria-label={`Unblock Healthy Lunch ${date}`} onClick={() => setProductDraft(current => ({ ...current, healthyLunchBlockedDates: (current.healthyLunchBlockedDates || []).filter(item => item !== date) }))} className="rounded-full border px-3 py-1">Remove</button></div>)}
                  </>}
                  <p className="text-sm text-on-surface-variant">{productDraft.weeklyMenuVersion === 3 ? 'Add only the rotation weeks you need.' : 'Enter a Monday to add a week; clear it to leave that week out.'}</p>
                  {WEEK_SLOTS.map((slot, index) => {
                    const week = productDraft.weeklyMenuVersion === 3 ? productDraft.rotationWeeks?.[slot] : productDraft.weeklyWeeks?.[slot];
                    const emptyMeals = () => Object.fromEntries(WEEKLY_DAYS.map(day => [day, { photoUrl: '', name: '', price: 0 }])) as EmbeddedWeeklyMeals;
                    const meals = (week?.meals || emptyMeals()) as EmbeddedWeeklyMeals;
                    const updateMeal = (day: string, patch: Partial<HealthyLunchMeal>) => setProductDraft(current => {
                      const nextMeal = updateHealthyLunchMeal(meals[day], patch);
                      return current.weeklyMenuVersion === 3 ? { ...current, rotationWeeks: { ...current.rotationWeeks, [slot]: { ...week, meals: { ...meals, [day]: nextMeal } } } } : { ...current, weeklyWeeks: { ...current.weeklyWeeks, [slot]: { ...week, startMonday: current.weeklyWeeks![slot]!.startMonday, meals: { ...meals, [day]: nextMeal } } } };
                    });
                    return <details key={slot} open={Boolean(week)} className="rounded-xl border p-3"><summary className="cursor-pointer font-bold">Week {index + 1}</summary>
                      {productDraft.weeklyMenuVersion === 3 ? <button type="button" onClick={() => { if (week) { setProductDraft(current => { const rotationWeeks = { ...current.rotationWeeks }; delete rotationWeeks[slot]; return { ...current, rotationWeeks }; }); } else setProductDraft(current => ({ ...current, rotationWeeks: { ...current.rotationWeeks, [slot]: { meals: emptyMeals(), discount: { type: 'none', value: 0 } } } })); }} className="mt-3 rounded-full border px-4 py-2 text-sm font-bold">{week ? 'Remove week' : 'Configure week'}</button> : <label className="mt-3 block text-sm font-bold">Start Monday<input aria-label={`Week ${index + 1} start Monday`} type="date" value={week?.startMonday || ''} onChange={event => {
                        const startMonday = event.target.value;
                        if (!startMonday) { for (const day of WEEKLY_DAYS) { const key = `${slot}_${day}`; if (mealPreviewUrls.current[key]) URL.revokeObjectURL(mealPreviewUrls.current[key]); delete mealPreviewUrls.current[key]; } setMealPhotoFiles(files => Object.fromEntries(Object.entries(files).filter(([key]) => !key.startsWith(`${slot}_`)))); }
                        setProductDraft(current => {
                          const weeklyWeeks = { ...current.weeklyWeeks };
                          if (startMonday) weeklyWeeks[slot] = { ...week, startMonday, meals: structuredClone(meals), ...(week ? {} : { discount: { type: 'none', value: 0 } }) }; else delete weeklyWeeks[slot];
                          return { ...current, weeklyWeeks, weeklyMeals: undefined };
                        });
                      }} className="mt-1 block w-full rounded-xl border p-3" /></label>}
                      {week && <div className="mt-3 space-y-2">
                        <WeeklyMenuShareButton label="Share Full Set" disabled={!editingProduct?.productSlug || !(editingProduct.rotationWeeks || editingProduct.weeklyWeeks)?.[slot]} onCopy={() => shareWeeklyMenu(slot)} />
                        <WeekCoverUpload weekNumber={index + 1} imageUrl={week.coverPhotoUrl || editingProduct?.photoUrl} file={weekCoverFiles[slot]} disabled={isSaving} error={weekCoverErrors[slot]} onFileChange={file => {
                          setWeekCoverFiles(current => ({ ...current, [slot]: file }));
                          setWeekCoverErrors(current => ({ ...current, [slot]: '' }));
                        }} />
                      </div>}
                      {week && <div className="mt-3 space-y-2"><label className="block text-sm font-bold">Weekly discount<select aria-label={`Week ${index + 1} discount`} value={week.discount?.type || 'legacy'} onChange={event => {
                        const discount = { type: event.target.value as import('./types').WeeklyDiscount['type'], value: 0 };
                        setProductDraft(current => current.weeklyMenuVersion === 3 ? { ...current, rotationWeeks: { ...current.rotationWeeks, [slot]: { ...week, meals: meals, discount } } } : { ...current, weeklyWeeks: { ...current.weeklyWeeks, [slot]: { ...week, startMonday: week.startMonday!, meals, discount } } });
                      }} className="block rounded-xl border p-2">{!week.discount && <option value="legacy">Existing weekly price (preserved)</option>}<option value="none">No Discount</option><option value="percentage">Percentage Discount</option><option value="fixed_amount">Fixed Amount Discount</option><option value="fixed_weekly_price">Fixed Weekly Price</option></select></label>
                      {week.discount && week.discount.type !== 'none' && <label className="block text-sm">{week.discount.type === 'percentage' ? 'Discount (%)' : 'Amount'}<input aria-label={`Week ${index + 1} discount value`} type="number" min="0" step="0.01" value={week.discount.value} onChange={event => {
                        const discount = { ...week.discount!, value: Number(event.target.value) };
                        setProductDraft(current => current.weeklyMenuVersion === 3 ? { ...current, rotationWeeks: { ...current.rotationWeeks, [slot]: { ...week, meals, discount } } } : { ...current, weeklyWeeks: { ...current.weeklyWeeks, [slot]: { ...week, startMonday: week.startMonday!, meals, discount } } });
                      }} className="block rounded-xl border p-2" /></label>}<p className="text-sm">Original Price: {WEEKLY_DAYS.reduce((sum, day) => sum + Math.round(meals[day].price * 100), 0) / 100}. Applies to the complete Monday–Friday Full Set. Meal options are charged separately.</p></div>}
                      {week && WEEKLY_DAYS.map(day => <fieldset key={day} className="mt-4 space-y-2 rounded-xl bg-surface-container-low p-3"><legend className="font-bold">{({ mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday' })[day]}</legend>
                        <WeeklyMenuShareButton label="Share" disabled={!editingProduct?.productSlug || !(editingProduct.rotationWeeks || editingProduct.weeklyWeeks)?.[slot]} onCopy={() => shareWeeklyMenu(slot, day)} />
                        <label className="block text-sm font-bold">Link Recipe (optional)
                          <select aria-label={`Week ${index + 1} ${day} Recipe`} disabled={isMealRecipeLoading} value={meals[day].recipeId || ''} onChange={event => {
                            const recipeId = event.target.value;
                            if (recipeId) void syncMealRecipe(slot, day, recipeId); else updateMeal(day, { recipeId: undefined });
                          }} className="mt-1 block w-full rounded-xl border p-2">
                            <option value="">No linked Recipe</option>
                            {meals[day].recipeId && !recipes.some(recipe => recipe.id === meals[day].recipeId) && <option value={meals[day].recipeId}>Linked Recipe unavailable</option>}
                            {recipes.map(recipe => <option key={recipe.id} value={recipe.id}>{recipe.title}</option>)}
                          </select>
                        </label>
                        {meals[day].recipeId && <>
                          <button type="button" disabled={isMealRecipeLoading} onClick={() => void syncMealRecipe(slot, day, meals[day].recipeId!)} className="rounded-full border px-3 py-2 text-sm font-bold">Sync from Recipe</button>
                          <p className="text-xs">Recipe cost per portion: {(() => { const cost = calculateStoreProductCostAnalysis(meals[day], currentRecipeCosting).estimatedCost; return cost === null ? 'Cost unavailable' : formatRegionCurrency(cost, region.currency); })()} · Selling price stays editable.</p>
                        </>}
                        <label className="block text-sm font-bold">Photo<input aria-label={`Week ${index + 1} ${day} photo`} type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
                          const file = event.target.files?.[0]; if (!file) return;
                          if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) { setErrorMessage('Choose a JPEG, PNG or WebP meal photo up to 10 MB.'); return; }
                          const key = `${slot}_${day}`;
                          if (mealPreviewUrls.current[key]) URL.revokeObjectURL(mealPreviewUrls.current[key]);
                          const photoUrl = URL.createObjectURL(file); mealPreviewUrls.current[key] = photoUrl;
                          setMealPhotoFiles(current => ({ ...current, [key]: file })); updateMeal(day, { photoUrl });
                        }} className="mt-1 block w-full" /></label>
                        {meals[day].photoUrl && <img src={meals[day].photoUrl} alt={`${day} meal preview`} className="h-24 w-24 rounded-xl object-cover" />}
                        <label className="block text-sm font-bold">Meal name<input aria-label={`Week ${index + 1} ${day} name`} required value={meals[day].name} maxLength={160} onChange={event => updateMeal(day, { name: event.target.value })} className="mt-1 block w-full rounded-xl border p-2" /></label>
                        <label className="block text-sm font-bold">Single-day price<input aria-label={`Week ${index + 1} ${day} price`} required type="number" min="0" step="0.01" value={meals[day].price} onChange={event => updateMeal(day, { price: event.target.value === '' ? NaN : Number(event.target.value) })} className="mt-1 block w-full rounded-xl border p-2" /></label>
                        <label className="block text-sm font-bold">Kcal (optional)<input aria-label={`Week ${index + 1} ${day} kcal`} type="number" min="0" step="1" value={meals[day].calories ?? ''} onChange={event => updateMeal(day, { calories: event.target.value === '' ? undefined : Number(event.target.value) })} className="mt-1 block w-full rounded-xl border p-2" /></label>
                        <label className="block text-sm font-bold">Description (optional)<textarea aria-label={`Week ${index + 1} ${day} description`} maxLength={1200} value={meals[day].description || ''} onChange={event => updateMeal(day, { description: event.target.value || undefined })} className="mt-1 block w-full rounded-xl border p-2" /></label>
                        <HealthyLunchOptionsEditor groups={meals[day].optionGroups} onChange={optionGroups => updateMeal(day, { optionGroups })} />
                      </fieldset>)}
                    </details>;
                  })}</>}
                </fieldset>}
                <label className="block">
                  <span className="font-sans text-xs font-extrabold text-primary">Available day</span>
                  <select aria-label="Available day" disabled={isWeeklyMealPlan(productDraft)} value={productDraft.availableDay ?? 'all'} onChange={event => updateProduct('availableDay', event.target.value as StoreProductDraft['availableDay'])} className="mt-2 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary">
                    <option value="all">All days</option>
                    {(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const).map(day => <option key={day} value={day}>{day.charAt(0).toUpperCase() + day.slice(1)}</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className="font-sans text-xs font-extrabold text-primary">{isWeeklyMealPlan(productDraft) ? '5-Day Plan Price' : 'Price'} ({region.currency})</span>
                  <input ref={productPriceInputRef} type="number" min="0" step="0.01" value={productDraft.price} onChange={event => updateProduct('price', Number(event.target.value))} className="mt-2 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
                </label>
                <label hidden={productDraft.weeklyMenuVersion === 2 || productDraft.weeklyMenuVersion === 3} className={productDraft.weeklyMenuVersion === 2 || productDraft.weeklyMenuVersion === 3 ? 'hidden' : 'block'}>
                  <span className="font-sans text-xs font-extrabold text-primary">Calories per serving (kcal)</span>
                  {isRecipeNutritionLoading && <span role="status" className="block text-xs">Calculating Recipe nutrition…</span>}
                  <input ref={productCaloriesInputRef} type="number" min="0" step="1" value={productDraft.calories ?? ''} onChange={event => updateProduct('calories', event.target.value === '' ? undefined : Number(event.target.value))} className="mt-2 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
                </label>
                <label className="block md:col-span-2">
                  <span className="font-sans text-xs font-extrabold text-primary">Description</span>
                  <textarea ref={productDescriptionInputRef} rows={3} value={productDraft.description} onChange={event => updateProduct('description', event.target.value)} className="mt-2 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
                </label>
                <label className="block md:col-span-2">
                  <span className="font-sans text-xs font-extrabold text-primary">Linked Recipe (cost source)</span>
                  <select
                    value={productDraft.recipeId || ''}
                    onChange={event => {
                      const linkedRecipe = recipes.find(recipe => recipe.id === event.target.value);
                      setProductDraft(current => ({
                        ...current,
                        recipeId: linkedRecipe?.id || undefined
                      }));
                    }}
                    className="mt-2 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary"
                  >
                    <option value="">No linked recipe</option>
                    {recipes.map(recipe => <option key={recipe.id} value={recipe.id}>{recipe.title}</option>)}
                  </select>
                  <span className="mt-1 block font-sans text-[11px] font-bold text-outline">When linked, Estimated Cost follows the recipe's current per-portion cost.</span>
                </label>
                {productDraft.recipeId && (() => {
                  const analysis = calculateStoreProductCostAnalysis({
                    price: productDraft.price,
                    recipeId: productDraft.recipeId
                  }, currentRecipeCosting);
                  return <div className="md:col-span-2 rounded-2xl border border-primary/15 bg-primary/5 p-4"><h3 className="font-display text-lg font-bold text-primary">Cost Analysis</h3><dl className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4"><div><dt className="font-bold text-outline">Estimated Cost</dt><dd className="mt-1 font-extrabold text-primary">{analysis.estimatedCost === null ? 'Cost unavailable' : formatRegionCurrency(analysis.estimatedCost, region.currency)}</dd></div><div><dt className="font-bold text-outline">{isWeeklyMealPlan(productDraft) ? '5-Day Plan Price' : 'Selling Price'}</dt><dd className="mt-1 font-extrabold text-primary">{formatRegionCurrency(analysis.sellingPrice, region.currency)}</dd></div><div><dt className="font-bold text-outline">Gross Profit</dt><dd className="mt-1 font-extrabold text-primary">{analysis.grossProfit === null ? 'Missing recipe cost' : formatRegionCurrency(analysis.grossProfit, region.currency)}</dd></div><div><dt className="font-bold text-outline">Gross Margin</dt><dd className="mt-1 font-extrabold text-primary">{analysis.grossMargin === null ? 'Missing recipe cost' : `${analysis.grossMargin.toFixed(2)}%`}</dd></div></dl></div>;
                })()}
                <label hidden={productDraft.weeklyMenuVersion === 2 || productDraft.weeklyMenuVersion === 3} className={productDraft.weeklyMenuVersion === 2 || productDraft.weeklyMenuVersion === 3 ? 'hidden' : 'block'}>
                  <span className="font-sans text-xs font-extrabold text-primary">Product Photo <span aria-hidden="true">*</span></span>
                  <input ref={productPhotoInputRef} type="file" accept="image/jpeg,image/png,image/webp" aria-required={!editingProduct && !productDraft.photoUrl} onChange={handleProductPhotoChange} className="mt-2 block w-full font-sans text-xs font-bold text-on-surface-variant" />
                  {(productPhotoPreviewUrl || productDraft.photoUrl) && <img src={productPhotoPreviewUrl || productDraft.photoUrl} alt="Product photo preview" className="mt-3 h-32 w-32 rounded-xl border border-surface-container-high object-cover" />}
                  <span className="mt-1 block font-sans text-[11px] font-bold text-outline">
                    {isRecipePhotoLoading ? 'Loading Recipe photo…' : productPhotoFile?.name || (productDraft.photoUrl ? 'Existing photo retained' : 'Photo required')}
                  </span>
                  {recipePhotoError && <span role="alert" className="mt-1 block font-sans text-[11px] font-bold text-error">{recipePhotoError}</span>}
                </label>
                <label className="flex items-center justify-between gap-4 rounded-2xl bg-surface-container-low px-4 py-3">
                  <span className="font-sans text-sm font-extrabold text-primary">Available</span>
                  <input type="checkbox" checked={productDraft.available} onChange={event => updateProduct('available', event.target.checked)} className="h-5 w-5 rounded border-surface-container-high text-primary" />
                </label>
              </div>

              <div hidden={isWeeklyMealPlan(productDraft)} ref={productOptionsRef} className="mt-8 border-t border-surface-container-high pt-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <h3 className="font-display text-xl font-bold text-primary">Options</h3>
                    <p className="mt-1 font-sans text-xs font-bold text-on-surface-variant">Only add these when customers need to choose.</p>
                  </div>
                  <button type="button" onClick={addNewProductOptionGroup} className="inline-flex items-center justify-center gap-2 rounded-full bg-surface-container px-4 py-2.5 font-sans text-xs font-extrabold text-primary">
                    <Plus className="h-3.5 w-3.5" /> Add Options
                  </button>
                </div>

                {productOptions.length > 0 && (
                  <div className="mt-5 space-y-4">
                    {productOptions.map((group, groupIndex) => (
                      <div key={group.id} className="rounded-2xl bg-surface-container-low p-4">
                        <div className="flex flex-wrap gap-2">
                          <input aria-label={`Option group ${groupIndex + 1} name`} placeholder="Option name, e.g. Drink" value={group.name} onChange={event => setProductOptions(current => current.map(item => item.id === group.id ? { ...item, name: event.target.value } : item))} className="min-w-0 flex-1 rounded-xl border border-surface-container-high bg-white px-3 py-2.5 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
                          <button type="button" disabled={groupIndex === 0} aria-label={`Move option group ${groupIndex + 1} up`} onClick={() => setProductOptions(current => moveItem(current, groupIndex, groupIndex - 1))} className="rounded-xl bg-white p-2.5 text-primary disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                          <button type="button" disabled={groupIndex === productOptions.length - 1} aria-label={`Move option group ${groupIndex + 1} down`} onClick={() => setProductOptions(current => moveItem(current, groupIndex, groupIndex + 1))} className="rounded-xl bg-white p-2.5 text-primary disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                          <button type="button" aria-label={`Delete option group ${groupIndex + 1}`} onClick={() => setProductOptions(current => current.filter(item => item.id !== group.id))} className="rounded-xl bg-white p-2.5 text-error"><X className="h-4 w-4" /></button>
                        </div>
                        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          <label className="block">
                            <span className="font-sans text-[11px] font-extrabold text-primary">Selection Type</span>
                            <select aria-label={`${group.name || 'Option'} selection type`} value={group.selectionType} onChange={event => setProductOptions(current => current.map(item => item.id !== group.id ? item : {
                              ...item,
                              selectionType: event.target.value === 'multiple' ? 'multiple' : 'single',
                              minimumSelections: Math.min(item.minimumSelections, 1),
                              maximumSelections: event.target.value === 'multiple'
                                ? Math.max(1, item.maximumSelections)
                                : 1
                            }))} className="mt-1 w-full rounded-xl border border-surface-container-high bg-white px-3 py-2.5 font-sans text-xs font-bold text-primary">
                              <option value="single">Single Select</option>
                              <option value="multiple">Multiple Select</option>
                            </select>
                          </label>
                          <label className="block">
                            <span className="font-sans text-[11px] font-extrabold text-primary">Selection requirement</span>
                            <select aria-label={`${group.name || 'Option'} selection requirement`} value={group.required ? 'required' : 'optional'} onChange={event => setProductOptions(current => current.map(item => item.id !== group.id ? item : {
                              ...item,
                              required: event.target.value === 'required',
                              minimumSelections: event.target.value === 'required' ? 1 : 0
                            }))} className="mt-1 w-full rounded-xl border border-surface-container-high bg-white px-3 py-2.5 font-sans text-xs font-bold text-primary">
                              <option value="optional">Optional</option>
                              <option value="required">Required</option>
                            </select>
                          </label>
                          <label className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2.5 sm:self-end">
                            <span className="font-sans text-[11px] font-extrabold text-primary">Available</span>
                            <input aria-label={`${group.name || 'Option'} group available`} type="checkbox" checked={group.available} onChange={event => setProductOptions(current => current.map(item => item.id === group.id ? { ...item, available: event.target.checked } : item))} className="h-4 w-4 rounded border-surface-container-high text-primary" />
                          </label>
                          {group.required && group.selectionType === 'multiple' && (
                            <label className="block">
                              <span className="font-sans text-[11px] font-extrabold text-primary">Customer must choose at least</span>
                              <input aria-label={`${group.name || 'Option'} minimum selection`} type="number" min={1} max={group.maximumSelections} value={group.minimumSelections} onChange={event => setProductOptions(current => current.map(item => item.id === group.id ? { ...item, minimumSelections: Number(event.target.value) } : item))} className="mt-1 w-full rounded-xl border border-surface-container-high bg-white px-3 py-2.5 font-sans text-xs font-bold text-primary" />
                            </label>
                          )}
                          {group.selectionType === 'multiple' && (
                            <label className="block">
                              <span className="font-sans text-[11px] font-extrabold text-primary">Customer can choose up to</span>
                              <input aria-label={`${group.name || 'Option'} maximum selection`} type="number" min={1} value={group.maximumSelections} onChange={event => setProductOptions(current => current.map(item => item.id === group.id ? { ...item, maximumSelections: Number(event.target.value) } : item))} className="mt-1 w-full rounded-xl border border-surface-container-high bg-white px-3 py-2.5 font-sans text-xs font-bold text-primary" />
                            </label>
                          )}
                          <div className="flex items-end">
                            <p className="pb-2.5 font-sans text-[11px] font-bold text-outline">{formatStoreOptionSelectionRequirement(group)} · Sort order {groupIndex + 1}</p>
                          </div>
                        </div>
                        <div className="mt-3 space-y-2">
                          {group.options.map((option, optionIndex) => (
                            <div key={option.id} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_8rem_7rem_auto_auto_auto]">
                              <input aria-label={`${group.name || 'Option'} choice ${optionIndex + 1}`} placeholder="Choice" value={option.name} onChange={event => setProductOptions(current => current.map(item => item.id !== group.id ? item : {
                                ...item,
                                options: item.options.map(choice => choice.id === option.id ? { ...choice, name: event.target.value } : choice)
                              }))} className="rounded-xl border border-surface-container-high bg-white px-3 py-2.5 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
                              <label className="block">
                                <span className="sr-only">Price adjustment</span>
                                <input aria-label={`${group.name || 'Option'} choice ${optionIndex + 1} price adjustment`} title={`Price adjustment (${region.currency})`} type="number" step="0.01" value={option.priceAdjustment} onChange={event => setProductOptions(current => current.map(item => item.id !== group.id ? item : {
                                  ...item,
                                  options: item.options.map(choice => choice.id === option.id ? { ...choice, priceAdjustment: Number(event.target.value) } : choice)
                                }))} className="w-full rounded-xl border border-surface-container-high bg-white px-3 py-2.5 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
                              </label>
                              <label className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2.5">
                                <span className="font-sans text-[11px] font-extrabold text-primary">Available</span>
                                <input aria-label={`${group.name || 'Option'} choice ${optionIndex + 1} available`} type="checkbox" checked={option.available} onChange={event => setProductOptions(current => current.map(item => item.id !== group.id ? item : {
                                  ...item,
                                  options: item.options.map(choice => choice.id === option.id ? { ...choice, available: event.target.checked } : choice)
                                }))} className="h-4 w-4 rounded border-surface-container-high text-primary" />
                              </label>
                              <button type="button" disabled={optionIndex === 0} aria-label={`Move ${group.name || 'option'} choice ${optionIndex + 1} up`} onClick={() => setProductOptions(current => current.map(item => item.id !== group.id ? item : { ...item, options: moveItem(item.options, optionIndex, optionIndex - 1) }))} className="rounded-xl bg-white p-2.5 text-primary disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                              <button type="button" disabled={optionIndex === group.options.length - 1} aria-label={`Move ${group.name || 'option'} choice ${optionIndex + 1} down`} onClick={() => setProductOptions(current => current.map(item => item.id !== group.id ? item : { ...item, options: moveItem(item.options, optionIndex, optionIndex + 1) }))} className="rounded-xl bg-white p-2.5 text-primary disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                              <button type="button" aria-label={`Delete ${group.name || 'option'} choice ${optionIndex + 1}`} onClick={() => setProductOptions(current => current.map(item => item.id !== group.id ? item : {
                                ...item,
                                options: item.options.filter(choice => choice.id !== option.id),
                                maximumSelections: Math.max(1, Math.min(item.maximumSelections, item.options.length - 1)),
                                minimumSelections: Math.min(item.minimumSelections, Math.max(0, item.options.length - 1))
                              }))} className="rounded-xl bg-white p-2.5 text-error"><X className="h-4 w-4" /></button>
                            </div>
                          ))}
                        </div>
                        <button type="button" onClick={() => setProductOptions(current => current.map(item => item.id !== group.id ? item : {
                          ...item,
                          options: [...item.options, {
                            id: storeService.createOptionId(),
                            name: '',
                            priceAdjustment: 0,
                            available: true,
                            sortOrder: item.options.length
                          }]
                        }))} className="mt-3 font-sans text-xs font-extrabold text-primary">+ Add choice</button>
                      </div>
                    ))}
                  </div>
                )}

                {optionGroups.some(group => !productOptions.some(attached => attached.id === group.id)) && (
                  <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                    <select aria-label="Saved product options" value={savedOptionGroupId} onChange={event => setSavedOptionGroupId(event.target.value)} className="min-w-0 flex-1 rounded-xl border border-surface-container-high bg-white px-3 py-2.5 font-sans text-xs font-bold text-primary">
                      <option value="">Use saved options</option>
                      {optionGroups.filter(group => !productOptions.some(attached => attached.id === group.id)).map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
                    </select>
                    <button type="button" disabled={!savedOptionGroupId} onClick={attachSavedOptionGroup} className="rounded-full bg-surface-container px-4 py-2.5 font-sans text-xs font-extrabold text-primary disabled:opacity-40">Add</button>
                  </div>
                )}
              </div>

              {errorMessage && (
                <p role="alert" aria-live="assertive" className="mt-7 rounded-2xl bg-error/10 px-4 py-3 font-sans text-sm font-bold text-error">
                  {errorMessage}
                </p>
              )}

              <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                {editingProduct && (
                  <button type="button" disabled={isSaving} onClick={handleProductDelete} className="inline-flex items-center justify-center gap-2 rounded-full bg-error/10 px-5 py-3 font-sans text-xs font-extrabold text-error disabled:opacity-50 sm:mr-auto">
                    <Trash2 className="h-4 w-4" /> Delete Product
                  </button>
                )}
                <button type="button" onClick={closeProductForm} className="rounded-full bg-surface-container px-5 py-3 font-sans text-xs font-extrabold text-primary">{productEditorPresentation.cancelAction}</button>
                <button type="submit" disabled={isSaving || isMealRecipeLoading || isRecipeNutritionLoading || isRecipePhotoLoading} className="rounded-full bg-primary px-6 py-3 font-sans text-xs font-extrabold text-on-primary disabled:opacity-50">{isSaving ? 'Saving…' : productEditorPresentation.primaryAction}</button>
              </div>
            </form>
          )}

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visibleProducts.map(product => (
              <article
                key={product.id}
                ref={element => {
                  if (element) productCardRefs.current.set(product.id, element);
                  else productCardRefs.current.delete(product.id);
                }}
                tabIndex={-1}
                data-product-id={product.id}
                className={`overflow-hidden rounded-3xl bg-white shadow-sm outline-none transition ${
                  product.available ? '' : 'opacity-80'
                } ${recentlySavedProductId === product.id ? 'ring-4 ring-secondary/25' : ''}`}
              >
                {product.photoUrl && <img src={product.photoUrl} alt={product.name} className="h-44 w-full object-cover" referrerPolicy="no-referrer" />}
                <div className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="font-display text-xl font-bold text-primary">{product.name}</h2>
                      <p className="mt-1 font-sans text-sm font-extrabold text-secondary">{formatRegionCurrency(product.price, region.currency)}</p>
                    </div>
                    <span className={`rounded-full px-3 py-1 font-sans text-[10px] font-extrabold uppercase tracking-wide ${product.available ? 'bg-green-100 text-green-800' : 'bg-surface-container-high text-on-surface-variant'}`}>
                      {product.available ? 'Available' : 'Unavailable'}
                    </span>
                  </div>
                  {product.calories !== undefined && <p className="mt-2 font-sans text-xs font-bold text-on-surface-variant">{product.calories} kcal per serving</p>}
                  {product.description && <p className="mt-3 line-clamp-2 font-sans text-xs font-bold leading-relaxed text-on-surface-variant">{product.description}</p>}
                  {product.recipeId && (() => {
                    const recipe = recipes.find(candidate => candidate.id === product.recipeId);
                    const cost = resolveStoreProductEstimatedCost(product, currentRecipeCosting);
                    return <p className="mt-3 font-sans text-[11px] font-bold text-outline">Recipe cost: {cost === null ? 'Cost unavailable' : formatRegionCurrency(cost, region.currency)} · {recipe?.title || 'Missing recipe'}</p>;
                  })()}
                  {product.optionGroupIds.length > 0 && <p className="mt-3 font-sans text-[11px] font-bold text-outline">{product.optionGroupIds.length} option {product.optionGroupIds.length === 1 ? 'group' : 'groups'}</p>}
                  {permissions.manageProducts && <div className="mt-4 flex flex-wrap items-center gap-4">
                    <button type="button" onClick={() => openProductEditor(product)} className="inline-flex items-center gap-2 font-sans text-xs font-extrabold text-primary">
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </button>
                    {product.productSlug && <button type="button" onClick={() => void shareProductLink(product)} className="inline-flex items-center gap-2 font-sans text-xs font-extrabold text-primary">
                      <Share2 className="h-3.5 w-3.5" /> Share
                    </button>}
                    {sharedProductId === product.id && productShareMessage && <p role="status" className="font-sans text-xs font-bold text-on-surface-variant">{productShareMessage}</p>}
                  </div>}
                </div>
              </article>
            ))}
            {products.length === 0 && (
              <div className="rounded-3xl border border-dashed border-outline-variant bg-white/50 px-6 py-14 text-center sm:col-span-2 lg:col-span-3">
                <Package className="mx-auto h-8 w-8 text-primary" />
                <h2 className="mt-4 font-display text-2xl font-bold text-primary">What are you selling?</h2>
                <p className="mt-2 font-sans text-sm font-bold text-on-surface-variant">Add your first product to get started.</p>
              </div>
            )}
            {products.length > 0 && visibleProducts.length === 0 && (
              <div className="rounded-3xl border border-dashed border-outline-variant bg-white/50 px-6 py-14 text-center sm:col-span-2 lg:col-span-3">
                <Search className="mx-auto h-8 w-8 text-primary" />
                <h2 className="mt-4 font-display text-2xl font-bold text-primary">No products found</h2>
                <p className="mt-2 font-sans text-sm font-bold text-on-surface-variant">Try a different product name or description.</p>
              </div>
            )}
          </div>
        </section>
      )}

      {activeView === 'promotions' && <StorePromotionCodesPanel workspaceId={workspace.id} canManage={permissions.manageStoreSettings} canDelete={workspaceRole === 'Owner'} products={products} />}
      {activeView === 'promotions' && <StorePromotionsPanel workspaceId={workspace.id} userId={currentUser.uid} storeSlug={store?.slug || ''} storeName={store?.name || ''} products={products} canManage={permissions.manageStoreSettings} />}

      {activeView === 'sets' && (
        <StoreSetsPanel
          storeSlug={store?.slug || ''}
          storeName={store?.name || ''}
          currentUser={currentUser}
          workspaceId={workspace.id}
          currency={region.currency}
          products={products}
          recipes={currentRecipeCosting}
          sets={sets}
          onSetsChange={setSets}
          onMessage={(nextMessage, isError = false) => {
            if (isError) {
              setMessage('');
              setErrorMessage(nextMessage);
            } else {
              setErrorMessage('');
              setMessage(nextMessage);
            }
          }}
        />
      )}

      {activeView === 'orders' && (
        <StoreOrdersPanel
          storeId={store.id}
          workspaceId={workspace.id}
          country={region.country}
          currency={region.currency}
          storeName={store.name}
          focusOrderId={focusOrderId}
          notifications={notifications.filter(notification => !notification.readAt)}
          onNotificationClick={onNotificationClick}
          canProcessOrders={permissions.processOrders}
          canBookDelivery={permissions.manageStoreSettings}
          canPreviewWhatsApp={permissions.manageStoreSettings}
          canReviewPayments={permissions.refundFinancialActions}
        />
      )}

      {activeView === 'settings' && (
        <nav aria-label="Store Settings sections" role="tablist" className="flex gap-2 overflow-x-auto rounded-3xl bg-surface-container-low p-2">
          {storeSettingsTabs.map(tab => (
            <button
              key={tab.id}
              id={`store-settings-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={settingsTab === tab.id}
              aria-controls={`store-settings-panel-${tab.id}`}
              onClick={() => setSettingsTab(tab.id)}
              className={`shrink-0 rounded-2xl px-4 py-2.5 font-sans text-xs font-extrabold transition ${settingsTab === tab.id ? 'bg-white text-primary shadow-sm' : 'text-on-surface-variant'}`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      )}

      {activeView === 'settings' && (
        <form onSubmit={handlePickupSave} role="tabpanel" id="store-settings-panel-pickup-delivery" aria-labelledby="store-settings-tab-pickup-delivery" hidden={settingsTab !== 'pickup-delivery'} className="space-y-8">
          <section aria-labelledby="order-timing-heading" className="rounded-3xl bg-white p-5 shadow-sm sm:p-6">
            <h2 id="order-timing-heading" className="font-display text-2xl font-bold text-primary">Order timing</h2>
              <label className="block">
                <span className="font-sans text-xs font-extrabold text-primary">Order cut-off time</span>
                <input type="time" aria-label="Order cut-off time" value={settingsDraft.orderCutoffTime || ''} onChange={event => updateSettings('orderCutoffTime', event.target.value || null)} className="mt-2 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary" />
                <button type="button" onClick={() => updateSettings('orderCutoffTime', null)} className="mt-2 text-xs font-bold text-primary">Clear cut-off time</button>
              </label>
            {settingsDraft.orderCutoffTime && <p className="mt-2 text-xs text-on-surface-variant">Orders placed after {formatPickupTimeLabel(settingsDraft.orderCutoffTime)} will start from the next available day for pickup or delivery.</p>}
          </section>

          <section>
            <div>
              <h2 className="font-display text-2xl font-bold text-primary">Pickup operating hours</h2>
              <p className="mt-1 font-sans text-xs font-bold text-on-surface-variant">Customers choose a pickup time in 30-minute intervals.</p>
            </div>
            <div className="mt-5 grid gap-3 rounded-3xl bg-white p-5 shadow-sm sm:grid-cols-2 sm:p-6">
              <label><span className="font-sans text-xs font-extrabold text-primary">Pickup Start Time</span><input aria-label="Pickup Start Time" type="time" step="1800" value={settingsDraft.pickupOperatingHours?.start || '09:00'} onChange={event => updateSettings('pickupOperatingHours', { ...(settingsDraft.pickupOperatingHours || { start: '09:00', end: '21:00' }), start: event.target.value })} className="mt-2 min-h-12 w-full rounded-2xl bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none" /></label>
              <label><span className="font-sans text-xs font-extrabold text-primary">Pickup End Time</span><input aria-label="Pickup End Time" type="time" step="1800" value={settingsDraft.pickupOperatingHours?.end || '21:00'} onChange={event => updateSettings('pickupOperatingHours', { ...(settingsDraft.pickupOperatingHours || { start: '09:00', end: '21:00' }), end: event.target.value })} className="mt-2 min-h-12 w-full rounded-2xl bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none" /></label>
            </div>
          </section>

          <section>
            <div className="flex items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-2xl font-bold text-primary">Pickup Locations</h2>
                <p className="mt-1 font-sans text-xs font-bold text-on-surface-variant">Where should customers collect their order?</p>
              </div>
              <button type="button" onClick={() => updateSettings('pickupLocations', [
                ...settingsDraft.pickupLocations,
                { id: storeService.createPickupLocationId(), name: '', address: '', notes: '' }
              ])} className="inline-flex shrink-0 items-center gap-2 rounded-full bg-white px-4 py-2.5 font-sans text-xs font-extrabold text-primary shadow-sm">
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </div>
            <div className="mt-5 space-y-3">
              {settingsDraft.pickupLocations.map((location, index) => (
                <div key={location.id} className="rounded-3xl bg-white p-5 shadow-sm">
                  <div className="grid gap-3 md:grid-cols-2">
                    <input aria-label={`Pickup location ${index + 1} name`} placeholder="Location name" value={location.name} onChange={event => updateSettings('pickupLocations', settingsDraft.pickupLocations.map(item => item.id === location.id ? { ...item, name: event.target.value } : item))} className="rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
                    <input aria-label={`Pickup location ${index + 1} address`} placeholder="Address" value={location.address} onChange={event => updateSettings('pickupLocations', settingsDraft.pickupLocations.map(item => item.id === location.id ? { ...item, address: event.target.value } : item))} className="rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
                    <input aria-label={`Pickup location ${index + 1} notes`} placeholder="Notes (optional)" value={location.notes} onChange={event => updateSettings('pickupLocations', settingsDraft.pickupLocations.map(item => item.id === location.id ? { ...item, notes: event.target.value } : item))} className="rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary md:col-span-2" />
                  </div>
                  <button type="button" onClick={() => updateSettings('pickupLocations', settingsDraft.pickupLocations.filter(item => item.id !== location.id))} className="mt-3 font-sans text-xs font-extrabold text-error">Remove location</button>
                </div>
              ))}
              {settingsDraft.pickupLocations.length === 0 && <p className="rounded-3xl border border-dashed border-outline-variant px-5 py-10 text-center font-sans text-sm font-bold text-on-surface-variant">No pickup locations yet.</p>}
            </div>
          </section>

          <section>
            <div className="flex items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-2xl font-bold text-primary">Pickup Sessions</h2>
                <p className="mt-1 font-sans text-xs font-bold text-on-surface-variant">Optional labels for group order pickup times.</p>
              </div>
              <button type="button" onClick={() => updateSettings('pickupSessions', [...settingsDraft.pickupSessions, ''])} className="inline-flex shrink-0 items-center gap-2 rounded-full bg-white px-4 py-2.5 font-sans text-xs font-extrabold text-primary shadow-sm">
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {settingsDraft.pickupSessions.map((session, index) => (
                <div key={index} className="flex gap-2 rounded-2xl bg-white p-2 shadow-sm">
                  <input aria-label={`Pickup session ${index + 1}`} placeholder="Session name" value={session} onChange={event => updateSettings('pickupSessions', settingsDraft.pickupSessions.map((item, itemIndex) => itemIndex === index ? event.target.value : item))} className="min-w-0 flex-1 rounded-xl bg-surface-container-low px-3 py-2.5 font-sans text-sm font-bold text-primary outline-none" />
                  <button type="button" aria-label={`Remove pickup session ${index + 1}`} onClick={() => updateSettings('pickupSessions', settingsDraft.pickupSessions.filter((_, itemIndex) => itemIndex !== index))} className="rounded-xl p-2.5 text-error"><X className="h-4 w-4" /></button>
                </div>
              ))}
              {settingsDraft.pickupSessions.length === 0 && <p className="rounded-3xl border border-dashed border-outline-variant px-5 py-10 text-center font-sans text-sm font-bold text-on-surface-variant sm:col-span-2">No pickup sessions yet.</p>}
            </div>
          </section>

          <section>
            <div>
              <h2 className="font-display text-2xl font-bold text-primary">Pre-order Settings</h2>
              <p className="mt-1 font-sans text-xs font-bold text-on-surface-variant">Which pickup dates can customers choose?</p>
            </div>
            <div className="mt-5 space-y-6 rounded-3xl bg-white p-5 shadow-sm sm:p-6">
              <fieldset>
                <legend className="font-sans text-xs font-extrabold text-primary">Pickup days</legend>
                <div className="mt-3 flex flex-wrap gap-2">
                  {STORE_ORDER_DAYS.map(day => {
                    const isSelected = settingsDraft.orderDays.includes(day.id);
                    return (
                      <button
                        key={day.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => toggleOrderDay(day.id)}
                        className={`rounded-full px-4 py-2.5 font-sans text-xs font-extrabold transition-colors ${isSelected ? 'bg-primary text-on-primary' : 'bg-surface-container-low text-on-surface-variant'}`}
                      >
                        {day.label.slice(0, 3)}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="font-sans text-xs font-extrabold text-primary">Earliest pickup date</span>
                  <select aria-label="Earliest pickup date" value={settingsDraft.earliestPickupDays} onChange={event => updateSettings('earliestPickupDays', Number(event.target.value) as 0 | 1)} className="mt-2 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary">
                    <option value={0}>Same Day</option>
                    <option value={1}>Next Day</option>
                  </select>
                </label>
                <label className="block">
                  <span className="font-sans text-xs font-extrabold text-primary">Customers can book pickup up to</span>
                  <select aria-label="Customers can book pickup up to" value={settingsDraft.maximumAdvanceDays} onChange={event => updateSettings('maximumAdvanceDays', Number(event.target.value) as 7 | 14 | 30)} className="mt-2 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary">
                    <option value={7}>7 Days</option>
                    <option value={14}>14 Days</option>
                    <option value={30}>30 Days</option>
                  </select>
                </label>
              </div>



              <div>
                <span className="font-sans text-xs font-extrabold text-primary">Unavailable Dates</span>
                <p className="mt-1 font-sans text-[11px] font-bold text-on-surface-variant">Block holidays, closed days, or fully booked dates.</p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input aria-label="Unavailable date" type="date" value={unavailableDateDraft} onInput={event => setUnavailableDateDraft(event.currentTarget.value)} className="min-w-0 flex-1 rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
                  <button type="button" disabled={!unavailableDateDraft || settingsDraft.unavailableDates.includes(unavailableDateDraft)} onClick={addUnavailableDate} className="rounded-full bg-surface-container px-5 py-3 font-sans text-xs font-extrabold text-primary disabled:opacity-40">Block Date</button>
                </div>
                {settingsDraft.unavailableDates.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {settingsDraft.unavailableDates.map(date => (
                      <span key={date} className="inline-flex items-center gap-2 rounded-full bg-surface-container-low px-3 py-2 font-sans text-xs font-bold text-primary">
                        {formatPickupDateLabel(date, store?.country)}
                        <button type="button" aria-label={`Remove unavailable date ${date}`} onClick={() => updateSettings('unavailableDates', settingsDraft.unavailableDates.filter(item => item !== date))} className="text-error"><X className="h-3.5 w-3.5" /></button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          <div className="flex flex-col gap-3 rounded-3xl bg-primary/5 p-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="font-sans text-xs font-bold leading-relaxed text-on-surface-variant">
              Pickup becomes available when you save at least one location and one session.
            </p>
            <button type="submit" disabled={isSaving} className="shrink-0 rounded-full bg-primary px-6 py-3 font-sans text-xs font-extrabold text-on-primary disabled:opacity-50">{isSaving ? 'Saving…' : 'Save Pickup'}</button>
          </div>
        </form>
      )}

      {activeView === 'settings' && (
        <form onSubmit={handleSettingsSave} className="rounded-3xl bg-white p-5 shadow-sm sm:p-7">
          <div role="tabpanel" id="store-settings-panel-general" aria-labelledby="store-settings-tab-general" hidden={settingsTab !== 'general'} className="grid gap-5 md:grid-cols-2">
            <label className="block">
              <span className="font-sans text-xs font-extrabold text-primary">Store Name</span>
              <input value={settingsDraft.name} onChange={event => updateSettings('name', event.target.value)} className="mt-2 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
            </label>
            <label className="block">
              <span className="font-sans text-xs font-extrabold text-primary">Business Hours</span>
              <input value={settingsDraft.businessHours} onChange={event => updateSettings('businessHours', event.target.value)} className="mt-2 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
            </label>
            <label className="block">
              <span className="font-sans text-xs font-extrabold text-primary">Logo</span>
              <span className="mt-2 flex min-h-24 items-center gap-4 rounded-2xl border border-dashed border-outline-variant bg-surface-container-low p-4">
                {settingsDraft.logoUrl && <img src={settingsDraft.logoUrl} alt="" className="h-16 w-16 rounded-2xl object-cover" />}
                <span className="min-w-0 flex-1 font-sans text-xs font-bold text-on-surface-variant">{logoFile?.name || 'JPG, PNG, or WebP'}</span>
                <ImagePlus className="h-5 w-5 text-primary" />
              </span>
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={event => readImageFile(event, setLogoFile)} className="mt-2 block w-full font-sans text-xs font-bold text-on-surface-variant" />
            </label>
            <label className="block">
              <span className="font-sans text-xs font-extrabold text-primary">Cover Image</span>
              <span className="mt-2 flex min-h-24 items-center gap-4 rounded-2xl border border-dashed border-outline-variant bg-surface-container-low p-4">
                {settingsDraft.coverImageUrl && <img src={settingsDraft.coverImageUrl} alt="" className="h-16 w-24 rounded-2xl object-cover" />}
                <span className="min-w-0 flex-1 font-sans text-xs font-bold text-on-surface-variant">{coverFile?.name || 'JPG, PNG, or WebP'}</span>
                <ImagePlus className="h-5 w-5 text-primary" />
              </span>
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={event => readImageFile(event, setCoverFile)} className="mt-2 block w-full font-sans text-xs font-bold text-on-surface-variant" />
            </label>
            <label className="block md:col-span-2">
              <span className="font-sans text-xs font-extrabold text-primary">Description</span>
              <textarea rows={4} value={settingsDraft.description} onChange={event => updateSettings('description', event.target.value)} className="mt-2 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
            </label>
          </div>
          <fieldset role="tabpanel" id="store-settings-panel-host-program" aria-labelledby="store-settings-tab-host-program" hidden={settingsTab !== 'host-program'} className="rounded-3xl border border-surface-container-high p-5">
              <legend className="font-display text-2xl font-bold text-primary">Host Program</legend>
              <p className="mt-2 font-sans text-sm font-bold text-on-surface-variant">Let account holders host Group Orders. Rewards are tracked estimates only in Phase 1.</p>
              <label className="mt-5 flex items-center justify-between gap-4 rounded-2xl bg-surface-container-low p-4">
                <span>
                  <span className="block font-sans text-sm font-extrabold text-primary">Host Program Enabled</span>
                  <span className="mt-1 block font-sans text-xs font-bold text-on-surface-variant">Shows the Host CTA on your public Store.</span>
                </span>
                <input type="checkbox" checked={settingsDraft.hostProgram.enabled} onChange={event => updateSettings('hostProgram', { ...settingsDraft.hostProgram, enabled: event.target.checked })} className="h-5 w-5 rounded text-primary" />
              </label>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="font-sans text-xs font-extrabold text-primary">Host Reward %</span>
                  <input type="number" min="0" max="100" step="0.1" value={settingsDraft.hostProgram.rewardPercent} onChange={event => updateSettings('hostProgram', { ...settingsDraft.hostProgram, rewardPercent: Number(event.target.value) })} className="mt-2 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
                </label>
                <label className="block">
                  <span className="font-sans text-xs font-extrabold text-primary">Minimum qualifying Group Sales ({region.currency})</span>
                  <input type="number" min="0" step="0.01" value={settingsDraft.hostProgram.minimumQualifyingSales} onChange={event => updateSettings('hostProgram', { ...settingsDraft.hostProgram, minimumQualifyingSales: Number(event.target.value) })} className="mt-2 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
                </label>
              </div>
            </fieldset>
          <fieldset role="tabpanel" id="store-settings-panel-contact" aria-labelledby="store-settings-tab-contact" hidden={settingsTab !== 'contact'}>
              <legend className="font-display text-2xl font-bold text-primary">Store Contact</legend>
              <p className="mt-1 font-sans text-xs font-bold text-on-surface-variant">Customers can contact the Store using the details you choose to provide.</p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="font-sans text-xs font-extrabold text-primary">Phone</span>
                  <input type="tel" inputMode="tel" autoComplete="tel" placeholder="+60 12-3456789" value={settingsDraft.storeContact.phone} onChange={event => updateStoreContact('phone', event.target.value)} className="mt-2 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
                </label>
                <label className="block">
                  <span className="font-sans text-xs font-extrabold text-primary">Email</span>
                  <input type="email" inputMode="email" autoComplete="email" placeholder="hello@store.com" value={settingsDraft.storeContact.email} onChange={event => updateStoreContact('email', event.target.value)} className="mt-2 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
                </label>
                <label className="block sm:col-span-2">
                  <span className="font-sans text-xs font-extrabold text-primary">WhatsApp</span>
                  <input type="tel" inputMode="tel" autoComplete="tel" placeholder="+60 12-3456789" value={settingsDraft.storeContact.whatsapp} onChange={event => updateStoreContact('whatsapp', event.target.value)} className="mt-2 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
                  <span className="mt-1.5 block font-sans text-[11px] font-bold text-on-surface-variant">Enables the public “Chat with Store” button.</span>
                </label>
                {(['facebook', 'instagram', 'tiktok', 'website'] as const).map(field => (
                  <label key={field} className="block">
                    <span className="font-sans text-xs font-extrabold capitalize text-primary">{field}</span>
                    <input type="url" inputMode="url" placeholder="https://" value={settingsDraft.storeContact[field]} onChange={event => updateStoreContact(field, event.target.value)} className="mt-2 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary" />
                  </label>
                ))}
              </div>
            </fieldset>
          <fieldset role="tabpanel" id="store-settings-panel-payments" aria-labelledby="store-settings-tab-payments" hidden={settingsTab !== 'payments'}>
              <legend className="font-display text-2xl font-bold text-primary">Payment Methods</legend>
              <p className="mt-1 font-sans text-xs font-bold text-on-surface-variant">Customers see only the methods you enable.</p>
              <div className="mt-4 space-y-3">
                {STORE_PAYMENT_METHODS.filter(methodDefinition => (
                  store.country === 'MY' || methodDefinition.id !== 'touch_n_go_qr'
                )).map(methodDefinition => {
                  const method = settingsDraft.paymentMethods.find(candidate => candidate.id === methodDefinition.id)!;
                  const isQr = method.id === 'touch_n_go_qr' || method.id === 'duitnow_qr';
                  return (
                    <div key={method.id} className="rounded-2xl border border-surface-container-high p-4">
                      <label className="flex items-center justify-between gap-4">
                        <span className="font-sans text-sm font-extrabold text-primary">{methodDefinition.label}</span>
                        <input
                          type="checkbox"
                          checked={method.enabled}
                          onChange={event => updateSettings('paymentMethods', settingsDraft.paymentMethods.map(candidate => (
                            candidate.id === method.id ? { ...candidate, enabled: event.target.checked } : candidate
                          )))}
                          className="h-5 w-5 rounded text-primary"
                        />
                      </label>
                      {isQr && (
                        <div className="mt-3 grid gap-3 sm:grid-cols-[6rem_1fr]">
                          {method.qrCodeUrl ? <img src={method.qrCodeUrl} alt={`${methodDefinition.label} merchant QR`} className="h-24 w-24 rounded-xl border border-surface-container-high object-contain" /> : <div className="flex h-24 w-24 items-center justify-center rounded-xl bg-surface-container-low"><QrCode className="h-7 w-7 text-outline" /></div>}
                          <label className="block">
                            <span className="font-sans text-xs font-extrabold text-primary">Merchant QR Code</span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              onChange={event => {
                                const file = event.currentTarget.files?.[0];
                                if (file) setPaymentQrFiles(current => ({ ...current, [method.id]: file }));
                              }}
                              className="mt-2 block w-full font-sans text-xs font-bold text-on-surface-variant"
                            />
                            {paymentQrFiles[method.id] && <span className="mt-1 block font-sans text-[11px] font-bold text-on-surface-variant">{paymentQrFiles[method.id]!.name}</span>}
                          </label>
                        </div>
                      )}
                      {method.id !== 'stripe' && (
                        <label className="mt-3 block">
                          <span className="font-sans text-xs font-extrabold text-primary">Customer Instructions {method.id === 'bank_transfer' ? '' : '(optional)'}</span>
                          <textarea
                            rows={2}
                            placeholder={method.id === 'bank_transfer' ? 'Bank name, account name, and account number' : 'Short payment or pickup instructions'}
                            value={method.instructions}
                            onChange={event => updateSettings('paymentMethods', settingsDraft.paymentMethods.map(candidate => (
                              candidate.id === method.id ? { ...candidate, instructions: event.target.value } : candidate
                            )))}
                            className="mt-2 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-sm font-bold text-primary outline-none focus:border-primary"
                          />
                        </label>
                      )}
                    </div>
                  );
                })}
              </div>
          </fieldset>
          <section aria-label="Delivery settings" hidden={settingsTab !== 'pickup-delivery'} className="mt-8 rounded-3xl bg-surface-container-low p-5">
            <h2 className="font-display text-2xl font-bold text-primary">Delivery</h2>
            <p className="mt-1 text-sm font-bold text-on-surface-variant">Choose how customers receive their orders.</p>
            {(() => { const environment = resolveStoreDeliveryEnvironment(); const delivery = { ...(settingsDraft.delivery || createDefaultStoreDelivery(environment)), environment }; const buffer = delivery.fixedDeliveryBuffer || { enabled: false, amountMinor: 0, maximumExtraCostMinor: 500 }; const environmentLabel = environment === 'production' ? 'Production only' : 'Sandbox only'; const update = (next: typeof delivery) => updateSettings('delivery', { ...next, environment }); return <div className="mt-4 grid gap-3 md:grid-cols-2">
              <label className="flex items-center gap-2 md:col-span-2"><input type="checkbox" checked={delivery.enabled} onChange={event => update({ ...delivery, enabled: event.target.checked })} /><span className="font-bold">Enable delivery</span></label>
              <fieldset className="grid gap-3 md:col-span-2 md:grid-cols-2"><legend className="mb-3 text-sm font-bold">Delivery setup</legend>
              <label><span className="text-xs font-bold">Pickup location</span><select value={delivery.pickupLocationId} onChange={event => { const location = settingsDraft.pickupLocations.find(item => item.id === event.target.value); update({ ...delivery, pickupLocationId: event.target.value, pickup: { ...delivery.pickup, name: location?.name || delivery.pickup.name, address: location?.address || delivery.pickup.address } }); }} className="mt-1 w-full rounded-xl bg-white px-3 py-2 font-bold"><option value="">Choose existing location</option>{settingsDraft.pickupLocations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}</select></label>
              </fieldset>
              <fieldset className="grid gap-3 md:col-span-2 md:grid-cols-2"><legend className="mb-3 text-sm font-bold">Customer delivery fee</legend>
              {(() => { const free = delivery.freeDelivery || { enabled: false, distanceThresholdKm: 8, minimumSubtotalWithin: 60, minimumSubtotalBeyond: 120 }; const setFree = (next: typeof free) => update({ ...delivery, freeDelivery: next }); return <div className="space-y-3 rounded-xl bg-white p-4 md:col-span-2">
                <label className="flex items-center gap-2"><input type="checkbox" checked={free.enabled} onChange={event => setFree({ ...free, enabled: event.target.checked })} /><span className="font-bold">Enable free delivery</span></label>
                <div className="grid gap-3 sm:grid-cols-3">
                  <label><span className="text-xs font-bold">Distance threshold (km)</span><input aria-label="Free delivery distance threshold" type="number" min="0.01" max="500" step="0.01" value={free.distanceThresholdKm} onChange={event => setFree({ ...free, distanceThresholdKm: Number(event.target.value) })} className="mt-1 w-full rounded-xl bg-surface-container-low px-3 py-2" /></label>
                  <label><span className="text-xs font-bold">Minimum order within {free.distanceThresholdKm} km (MYR)</span><input aria-label="Free delivery minimum within threshold" type="number" min="0" max="100000" step="0.01" value={free.minimumSubtotalWithin} onChange={event => setFree({ ...free, minimumSubtotalWithin: Number(event.target.value) })} className="mt-1 w-full rounded-xl bg-surface-container-low px-3 py-2" /></label>
                  <label><span className="text-xs font-bold">Minimum order beyond {free.distanceThresholdKm} km (MYR)</span><input aria-label="Free delivery minimum beyond threshold" type="number" min="0" max="100000" step="0.01" value={free.minimumSubtotalBeyond} onChange={event => setFree({ ...free, minimumSubtotalBeyond: Number(event.target.value) })} className="mt-1 w-full rounded-xl bg-surface-container-low px-3 py-2" /></label>
                </div><p className="text-xs text-on-surface-variant">Each delivery day qualifies separately based on that day's merchandise subtotal.</p>
              </div>; })()}
              <label className="flex items-center gap-2 md:col-span-2"><input type="checkbox" checked={delivery.subsidy.enabled} onChange={event => update({ ...delivery, subsidy: { ...delivery.subsidy, enabled: event.target.checked } })} /><span className="font-bold">Help customers pay for delivery</span></label>
              <label><span className="text-xs font-bold">Minimum order total (MYR)</span><input type="number" min="0" step="0.01" value={delivery.subsidy.minimumMerchandiseSpend} onChange={event => update({ ...delivery, subsidy: { ...delivery.subsidy, minimumMerchandiseSpend: Number(event.target.value) } })} className="mt-1 w-full rounded-xl bg-white px-3 py-2 font-bold" /></label><label><span className="text-xs font-bold">Customer pays up to (MYR)</span><input type="number" min="0" step="0.01" value={delivery.subsidy.maximumCustomerDeliveryCharge} onChange={event => update({ ...delivery, subsidy: { ...delivery.subsidy, maximumCustomerDeliveryCharge: Number(event.target.value) } })} className="mt-1 w-full rounded-xl bg-white px-3 py-2 font-bold" /></label>
              </fieldset>
              <fieldset className="grid gap-3 md:col-span-2 md:grid-cols-2"><legend className="mb-3 text-sm font-bold">Delivery schedule</legend><p className="text-xs text-on-surface-variant md:col-span-2">Delivery Hours use Malaysia time and are independent of Store Opening Hours and Pickup Hours. Public checkout offers delivery slots within this range. Owner/Manager can record special delivery arrangements, including school orders, in Add Order.</p>
              <div className="rounded-xl bg-white p-3 text-sm font-bold md:col-span-2"><p>Pre-order delivery</p><label className="mt-2 flex items-center gap-2"><input type="checkbox" checked={delivery.fulfilment.preOrder.enabled} onChange={event => update({ ...delivery, fulfilment: { ...delivery.fulfilment, preOrder: { ...delivery.fulfilment.preOrder, enabled: event.target.checked } } })} />Enabled</label><p className="mt-3">Delivery orders must be placed at least one day in advance. Existing instant bookings can still be managed in Orders.</p></div>
              <label><span className="text-xs font-bold">Delivery Hours — Earliest delivery</span><input type="time" value={delivery.fulfilment.preOrder.deliveryHours.from} onChange={event => update({ ...delivery, fulfilment: { ...delivery.fulfilment, preOrder: { ...delivery.fulfilment.preOrder, deliveryHours: { ...delivery.fulfilment.preOrder.deliveryHours, from: event.target.value } } } })} className="mt-1 w-full rounded-xl bg-white px-3 py-2 font-bold" /></label><label><span className="text-xs font-bold">Delivery Hours — Latest delivery</span><input type="time" value={delivery.fulfilment.preOrder.deliveryHours.to} onChange={event => update({ ...delivery, fulfilment: { ...delivery.fulfilment, preOrder: { ...delivery.fulfilment.preOrder, deliveryHours: { ...delivery.fulfilment.preOrder.deliveryHours, to: event.target.value } } } })} className="mt-1 w-full rounded-xl bg-white px-3 py-2 font-bold" /></label>
              <label><span className="text-xs font-bold">Maximum Delivery Distance (km)</span><input type="number" min="1" max="500" value={delivery.fulfilment.preOrder.maximumDistanceKm} onChange={event => update({ ...delivery, fulfilment: { ...delivery.fulfilment, preOrder: { ...delivery.fulfilment.preOrder, maximumDistanceKm: Number(event.target.value) } } })} className="mt-1 w-full rounded-xl bg-white px-3 py-2 font-bold" /></label>
              <div><span className="text-xs font-bold">Earliest delivery</span><p className="mt-1 font-bold">From tomorrow (required)</p></div><label><span className="text-xs font-bold">Maximum advance booking</span><select value={delivery.fulfilment.preOrder.maximumAdvanceDays} onChange={event => update({ ...delivery, fulfilment: { ...delivery.fulfilment, preOrder: { ...delivery.fulfilment.preOrder, maximumAdvanceDays: Number(event.target.value) as 7 | 14 | 30 } } })} className="mt-1 w-full rounded-xl bg-white px-3 py-2 font-bold"><option value={7}>7 days</option><option value={14}>14 days</option><option value={30}>30 days</option></select></label>
              <label className="md:col-span-2"><span className="text-xs font-bold">Unavailable delivery dates</span><input value={delivery.fulfilment.preOrder.unavailableDates.join(', ')} onChange={event => update({ ...delivery, fulfilment: { ...delivery.fulfilment, preOrder: { ...delivery.fulfilment.preOrder, unavailableDates: event.target.value.split(',').map(value => value.trim()).filter(Boolean) } } })} placeholder="YYYY-MM-DD, YYYY-MM-DD" className="mt-1 w-full rounded-xl bg-white px-3 py-2 font-bold" /></label>
              </fieldset>
              <details className="md:col-span-2 rounded-xl bg-white p-4"><summary className="cursor-pointer text-sm font-bold">Advanced settings</summary><div className="mt-3 grid gap-3 md:grid-cols-2">
              <label><span className="text-xs font-bold">Provider</span><input disabled value="Lalamove" className="mt-1 w-full rounded-xl bg-white px-3 py-2 font-bold" /></label>
              <label><span className="text-xs font-bold">Environment</span><input disabled value={environmentLabel} className="mt-1 w-full rounded-xl bg-white px-3 py-2 font-bold" /></label>
              <label><span className="text-xs font-bold">Lalamove service type</span><input value={delivery.serviceType} onChange={event => update({ ...delivery, serviceType: event.target.value })} placeholder="Select after City Info" className="mt-1 w-full rounded-xl bg-white px-3 py-2 font-bold" /></label>
              <fieldset className="grid gap-3 md:col-span-2 md:grid-cols-2">
                <label className="md:col-span-2"><input type="checkbox" checked={buffer.enabled} onChange={event => update({ ...delivery, fixedDeliveryBuffer: { ...buffer, enabled: event.target.checked } })} /> Fixed Delivery Buffer for Lalamove MOTORCYCLE</label>
                {([['amountMinor', 'Buffer amount (MYR)'], ['maximumExtraCostMinor', 'Maximum Extra Cost (MYR)']] as const).map(([key, label]) => (
                  <label key={key}><span className="text-xs font-bold">{label}</span>
                    <input type="number" min="0" max="100000" step="0.01" value={buffer[key] / 100}
                      onChange={event => update({ ...delivery, fixedDeliveryBuffer: { ...buffer, [key]: Math.round(Number(event.target.value) * 100) } })}
                      className="mt-1 w-full rounded-xl bg-white px-3 py-2 font-bold" />
                  </label>
                ))}
              </fieldset>
              <label className="md:col-span-2"><span className="text-xs font-bold">Pickup address</span><input value={delivery.pickup.address} onChange={event => update({ ...delivery, pickup: { ...delivery.pickup, address: event.target.value } })} className="mt-1 w-full rounded-xl bg-white px-3 py-2 font-bold" /></label>
              <label><span className="text-xs font-bold">Latitude</span><input inputMode="decimal" value={delivery.pickup.latitude} onChange={event => update({ ...delivery, pickup: { ...delivery.pickup, latitude: event.target.value } })} className="mt-1 w-full rounded-xl bg-white px-3 py-2 font-bold" /></label><label><span className="text-xs font-bold">Longitude</span><input inputMode="decimal" value={delivery.pickup.longitude} onChange={event => update({ ...delivery, pickup: { ...delivery.pickup, longitude: event.target.value } })} className="mt-1 w-full rounded-xl bg-white px-3 py-2 font-bold" /></label>
              <label><span className="text-xs font-bold">Sender name</span><input value={delivery.pickup.contactName} onChange={event => update({ ...delivery, pickup: { ...delivery.pickup, contactName: event.target.value } })} className="mt-1 w-full rounded-xl bg-white px-3 py-2 font-bold" /></label><label><span className="text-xs font-bold">Sender phone (E.164)</span><input value={delivery.pickup.contactPhoneE164} onChange={event => update({ ...delivery, pickup: { ...delivery.pickup, contactPhoneE164: event.target.value } })} className="mt-1 w-full rounded-xl bg-white px-3 py-2 font-bold" /></label>
              <button type="button" onClick={() => storeDeliveryService.cityInfo(workspace.id).then(data => setDeliveryServiceKeys(data)).catch(error => setErrorMessage(error instanceof Error ? error.message : 'Unable to load City Info.'))} className="rounded-full bg-white px-4 py-2 text-xs font-bold text-primary">Load {environment === 'production' ? 'Production' : 'Sandbox'} City Info</button>{deliveryServiceKeys.length > 0 && <p className="self-center text-xs font-bold">Available keys: {deliveryServiceKeys.join(', ')}</p>}
              </div></details>
            </div>; })()}
          </section>
          <div className="mt-7 flex justify-end">
            <button type="submit" disabled={isSaving} className="rounded-full bg-primary px-6 py-3 font-sans text-xs font-extrabold text-on-primary disabled:opacity-50">{isSaving ? 'Saving…' : 'Save Store Settings'}</button>
          </div>
        </form>
      )}

      {isShareOpen && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-primary/50 p-0 sm:items-center sm:p-6">
          <section role="dialog" aria-modal="true" aria-labelledby="share-store-title" className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-sans text-[10px] font-extrabold uppercase tracking-[0.2em] text-secondary">Customer Entry</p>
                <h2 id="share-store-title" className="mt-1 font-display text-3xl font-bold text-primary">Scan or share</h2>
                <p className="mt-2 font-sans text-sm font-bold leading-relaxed text-on-surface-variant">Customers open your public Store directly. No MiseChef account is required.</p>
              </div>
              <button type="button" aria-label="Close Store sharing" onClick={() => setIsShareOpen(false)} className="rounded-full bg-surface-container p-2 text-primary"><X className="h-5 w-5" /></button>
            </div>

            <div className="mt-6 rounded-3xl bg-surface-container-low p-5 text-center">
              {isGeneratingQr ? (
                <div className="mx-auto h-56 w-56 animate-pulse rounded-2xl bg-white" aria-label="Generating QR code" />
              ) : qrDataUrl ? (
                <img src={qrDataUrl} alt={`QR code for ${store.name} ordering page`} className="mx-auto h-56 w-56 rounded-2xl bg-white" />
              ) : (
                <div className="mx-auto flex h-56 w-56 items-center justify-center rounded-2xl bg-white text-outline"><QrCode className="h-12 w-12" /></div>
              )}
              <p className="mt-4 font-sans text-xs font-extrabold text-primary">Scan to order</p>
            </div>

            <label className="mt-5 block">
              <span className="font-sans text-xs font-extrabold text-primary">Ordering link</span>
              <input readOnly value={getPublicOrderingUrl(window.location.origin, store.slug)} onFocus={event => event.currentTarget.select()} className="mt-2 w-full rounded-2xl border border-surface-container-high bg-surface-container-low px-4 py-3 font-sans text-xs font-bold text-primary outline-none" />
            </label>

            <div className={`mt-4 grid gap-2 ${typeof navigator.share === 'function' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
              {typeof navigator.share === 'function' && (
                <button type="button" onClick={shareOrderingLink} className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-5 py-3 font-sans text-xs font-extrabold text-on-primary">
                  <Share2 className="h-4 w-4" /> Share Store
                </button>
              )}
              <button type="button" onClick={copyOrderingLink} className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-5 py-3 font-sans text-xs font-extrabold text-on-primary">
                <Copy className="h-4 w-4" /> Copy Order Link
              </button>
              <button type="button" onClick={downloadQrCode} disabled={!qrDataUrl || !qrDownloadUrl || isGeneratingQr} className="inline-flex items-center justify-center gap-2 rounded-full bg-surface-container px-5 py-3 font-sans text-xs font-extrabold text-primary disabled:opacity-50">
                <Download className="h-4 w-4" /> Download QR Code
              </button>
            </div>
            {shareMessage && <p className="mt-3 text-center font-sans text-xs font-bold text-on-surface-variant">{shareMessage}</p>}
          </section>
        </div>
      )}
    </div>
  );
}

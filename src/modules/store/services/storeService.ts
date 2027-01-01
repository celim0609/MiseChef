import { validateWeeklyMealPlan } from '../../../../functions/storeWeeklyMealPlan.js';
import {
  collection,
  deleteField,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  setDoc,
  where
} from 'firebase/firestore';
import { auth, db } from '../../../firebase';
import type { Workspace } from '../../../types';
import {
  createDefaultWorkspaceStore,
  normalizeStoreOptionGroup,
  normalizeStoreProduct,
  normalizeWorkspaceStore,
  createStoreProductSlug,
  toStoreSlug,
  validateStoreOptionGroup,
  validateStoreProduct,
  validateStoreSettings
} from '../storeModel';
import { normalizeStoreSet, validateStoreSet } from '../storeSetModel';
import type {
  PublicStoreData,
  StoreOptionGroup,
  StoreOptionGroupDraft,
  StoreProduct,
  StoreProductDraft,
  StoreSet,
  StoreSetDraft,
  StoreSettingsDraft,
  WorkspaceStore
} from '../types';
import {
  getStoreAuthorizationIssue,
  StoreAuthorizationError
} from '../storeAuthorization';
import {
  buildUpdatedStoreProduct,
  prepareHealthyLunchDraft,
  filterPublicAvailableProducts
} from '../storeProductVisibility';
import { buildStoreSettingsUpdate } from './storeSettingsUpdate';

// Inactive or missing public documents may be denied by Rules; that is an unavailable link,
// while network/server failures must still reach the normal Store load error state.
const readAvailablePublicStoreDocument = async (collectionName: 'storeSets' | 'storeProducts', id: string, storeId: string) => {
  if (!db || !id || id.includes('/')) return null;
  try {
    const snapshot = await getDoc(doc(db, collectionName, id));
    const data = snapshot.data();
    return snapshot.exists() && data?.storeId === storeId && data.available === true ? snapshot : null;
  } catch (error) {
    if ((error as { code?: string }).code === 'permission-denied') return null;
    throw error;
  }
};

const removeUndefinedFields = <T,>(value: T): T => {
  if (Array.isArray(value)) return value.map(item => removeUndefinedFields(item)) as T;

  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).reduce<Record<string, unknown>>((acc, [key, item]) => {
      if (item !== undefined) acc[key] = removeUndefinedFields(item);
      return acc;
    }, {}) as T;
  }

  return value;
};

const createStoreWithSlug = async (
  workspace: Pick<Workspace, 'id' | 'name' | 'country'>,
  createdBy: string,
  slug: string
) => {
  if (!db) throw new Error("We couldn't connect to your Store. Please refresh the page or try again.");

  const storeRef = doc(db, 'stores', workspace.id);
  const slugRef = doc(db, 'storeSlugs', slug);

  return runTransaction(db, async transaction => {
    const [storeSnapshot, slugSnapshot] = await Promise.all([
      transaction.get(storeRef),
      transaction.get(slugRef)
    ]);

    if (storeSnapshot.exists()) {
      return normalizeWorkspaceStore(storeSnapshot.id, storeSnapshot.data() as Record<string, unknown>);
    }

    if (slugSnapshot.exists() && slugSnapshot.data().workspaceId !== workspace.id) {
      throw new Error('STORE_SLUG_TAKEN');
    }

    const store = {
      ...createDefaultWorkspaceStore(workspace, createdBy),
      slug
    };

    transaction.set(storeRef, removeUndefinedFields(store));
    transaction.set(slugRef, {
      slug,
      workspaceId: workspace.id,
      createdAt: store.createdAt
    });
    return store;
  });
};

export const storeService = {
  async assertCanManageProducts({
    workspace,
    userId,
    product
  }: {
    workspace: Pick<Workspace, 'id' | 'ownerId' | 'subscriptionStatus'>;
    userId: string;
    product?: Pick<StoreProduct, 'storeId' | 'workspaceId'> | null;
  }): Promise<void> {
    if (!db) throw new Error("We couldn't connect to your Store. Please refresh the page or try again.");

    const [membershipSnapshot, storeSnapshot] = await Promise.all([
      getDoc(doc(db, 'workspaceMembers', `${workspace.id}_${userId}`)),
      getDoc(doc(db, 'stores', workspace.id))
    ]);
    const membership = membershipSnapshot.exists()
      ? membershipSnapshot.data() as { role?: Workspace['members'][number]['role']; status?: string }
      : null;
    const store = storeSnapshot.exists()
      ? normalizeWorkspaceStore(storeSnapshot.id, storeSnapshot.data() as Record<string, unknown>)
      : null;
    const issue = getStoreAuthorizationIssue({
      authenticatedUid: auth?.currentUser?.uid || '',
      requestedUserId: userId,
      workspaceId: workspace.id,
      workspaceOwnerId: workspace.ownerId,
      membership,
      store: store ? { id: store.id, workspaceId: store.workspaceId } : null,
      product,
      subscriptionStatus: workspace.subscriptionStatus
    });
    if (issue) throw new StoreAuthorizationError(issue);
  },

  async getWorkspaceStore(workspaceId: string): Promise<WorkspaceStore | null> {
    if (!db || !workspaceId) return null;
    const snapshot = await getDoc(doc(db, 'stores', workspaceId));
    if (!snapshot.exists()) return null;
    const data = snapshot.data();
    return {
      ...normalizeWorkspaceStore(snapshot.id, data),
      ...(typeof data.timeZone === 'string' && data.timeZone.trim() ? { timeZone: data.timeZone.trim() } : {}),
    };
  },

  async ensureWorkspaceStore(
    workspace: Pick<Workspace, 'id' | 'name' | 'country'>,
    createdBy: string
  ): Promise<WorkspaceStore> {
    if (!db) throw new Error("We couldn't connect to your Store. Please refresh the page or try again.");

    const existing = await getDoc(doc(db, 'stores', workspace.id));
    if (existing.exists()) {
      return normalizeWorkspaceStore(existing.id, existing.data() as Record<string, unknown>);
    }

    const baseSlug = toStoreSlug(workspace.name);
    try {
      return await createStoreWithSlug(workspace, createdBy, baseSlug);
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'STORE_SLUG_TAKEN') throw error;
      return createStoreWithSlug(
        workspace,
        createdBy,
        `${baseSlug}-${workspace.id.slice(0, 8).toLowerCase()}`
      );
    }
  },

  async updateStore(
    store: WorkspaceStore,
    draft: StoreSettingsDraft
  ): Promise<WorkspaceStore> {
    if (!db) throw new Error("We couldn't connect to your Store. Please refresh the page or try again.");
    const validationError = validateStoreSettings(draft, store.country);
    if (validationError) throw new Error(validationError);

    const updatedStore: WorkspaceStore = {
      ...store,
      ...draft,
      name: draft.name.trim(),
      description: draft.description.trim(),
      contactInformation: draft.contactInformation.trim(),
      // Keep the legacy field mirrored while older deployed clients still read it.
      businessWhatsApp: draft.storeContact.whatsapp.trim(),
      storeContact: {
        phone: draft.storeContact.phone.trim(),
        email: draft.storeContact.email.trim(),
        whatsapp: draft.storeContact.whatsapp.trim(),
        facebook: draft.storeContact.facebook.trim(),
        instagram: draft.storeContact.instagram.trim(),
        tiktok: draft.storeContact.tiktok.trim(),
        website: draft.storeContact.website.trim()
      },
      businessHours: draft.businessHours.trim(),
      pickupOperatingHours: { start: draft.pickupOperatingHours?.start || '09:00', end: draft.pickupOperatingHours?.end || '21:00' },
      pickupSessions: [...new Set(draft.pickupSessions.map(session => session.trim()).filter(Boolean))],
      pickupLocations: draft.pickupLocations.map(location => ({
        id: location.id,
        name: location.name.trim(),
        address: location.address.trim(),
        notes: location.notes.trim()
      })),
      orderDays: [...draft.orderDays],
      orderCutoffTime: draft.orderCutoffTime || null,
      earliestPickupDays: draft.earliestPickupDays,
      maximumAdvanceDays: draft.maximumAdvanceDays,
      unavailableDates: [...new Set(draft.unavailableDates)].sort(),
      pickupEnabled: draft.pickupLocations.length > 0,
      updatedAt: new Date().toISOString()
    };

    const storeRef = doc(db, 'stores', store.id);
    const persistedSnapshot = await getDoc(storeRef);
    if (!persistedSnapshot.exists()) throw new Error("We couldn't find this Store. Please refresh and try again.");

    const changedFields = buildStoreSettingsUpdate(
      persistedSnapshot.data() as Record<string, unknown>,
      store,
      updatedStore
    );
    if (Object.prototype.hasOwnProperty.call(persistedSnapshot.data(), 'pickupOrderCutoffTime')) {
      changedFields.pickupOrderCutoffTime = deleteField();
    }
    if (Object.keys(changedFields).length > 0) {
      await setDoc(storeRef, removeUndefinedFields(changedFields), { merge: true });
    }
    return updatedStore;
  },

  createProductId() {
    if (!db) throw new Error("We couldn't connect to your Store. Please refresh the page or try again.");
    return doc(collection(db, 'storeProducts')).id;
  },

  createOptionGroupId() {
    if (!db) throw new Error("We couldn't connect to your Store. Please refresh the page or try again.");
    return doc(collection(db, 'storeOptionGroups')).id;
  },

  createOptionId() {
    if (!db) throw new Error("We couldn't connect to your Store. Please refresh the page or try again.");
    return doc(collection(db, 'storeOptionIds')).id;
  },

  createPickupLocationId() {
    if (!db) throw new Error("We couldn't connect to your Store. Please refresh the page or try again.");
    return doc(collection(db, 'storePickupLocationIds')).id;
  },

  createSetId() {
    if (!db) throw new Error("We couldn't connect to your Store. Please refresh the page or try again.");
    return doc(collection(db, 'storeSets')).id;
  },

  createSetGroupId() {
    if (!db) throw new Error("We couldn't connect to your Store. Please refresh the page or try again.");
    return doc(collection(db, 'storeSetGroupIds')).id;
  },

  async listOptionGroups(workspaceId: string): Promise<StoreOptionGroup[]> {
    if (!db || !workspaceId) return [];
    const groupsQuery = query(
      collection(db, 'storeOptionGroups'),
      where('workspaceId', '==', workspaceId),
      limit(50)
    );
    const snapshot = await getDocs(groupsQuery);
    return snapshot.docs
      .map(groupDoc => normalizeStoreOptionGroup(groupDoc.id, groupDoc.data() as Record<string, unknown>))
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  },

  async createOptionGroup({
    id,
    workspaceId,
    draft,
    createdBy
  }: {
    id: string;
    workspaceId: string;
    draft: StoreOptionGroupDraft;
    createdBy: string;
  }): Promise<StoreOptionGroup> {
    if (!db) throw new Error("We couldn't connect to your Store. Please refresh the page or try again.");
    const validationError = validateStoreOptionGroup(draft);
    if (validationError) throw new Error(validationError);

    const now = new Date().toISOString();
    const group: StoreOptionGroup = {
      id,
      storeId: workspaceId,
      workspaceId,
      name: draft.name.trim(),
      selectionType: draft.selectionType,
      required: draft.required,
      minimumSelections: draft.minimumSelections,
      maximumSelections: draft.maximumSelections,
      sortOrder: draft.sortOrder,
      available: draft.available,
      options: draft.options.map((option, index) => ({
        id: option.id || this.createOptionId(),
        name: option.name.trim(),
        priceAdjustment: option.priceAdjustment,
        available: option.available,
        sortOrder: index
      })),
      createdBy,
      createdAt: now,
      updatedAt: now
    };
    await setDoc(doc(db, 'storeOptionGroups', id), removeUndefinedFields(group));
    return group;
  },

  async updateOptionGroup(
    group: StoreOptionGroup,
    draft: StoreOptionGroupDraft
  ): Promise<StoreOptionGroup> {
    if (!db) throw new Error("We couldn't connect to your Store. Please refresh the page or try again.");
    const validationError = validateStoreOptionGroup(draft);
    if (validationError) throw new Error(validationError);

    const updatedGroup: StoreOptionGroup = {
      ...group,
      name: draft.name.trim(),
      selectionType: draft.selectionType,
      required: draft.required,
      minimumSelections: draft.minimumSelections,
      maximumSelections: draft.maximumSelections,
      sortOrder: draft.sortOrder,
      available: draft.available,
      options: draft.options.map((option, index) => ({
        id: option.id || this.createOptionId(),
        name: option.name.trim(),
        priceAdjustment: option.priceAdjustment,
        available: option.available,
        sortOrder: index
      })),
      updatedAt: new Date().toISOString()
    };
    await setDoc(doc(db, 'storeOptionGroups', group.id), removeUndefinedFields(updatedGroup), { merge: true });
    return updatedGroup;
  },

  async deleteOptionGroup(groupId: string): Promise<void> {
    if (!db) throw new Error("We couldn't connect to your Store. Please refresh the page or try again.");
    await deleteDoc(doc(db, 'storeOptionGroups', groupId));
  },

  // POS must see the complete available catalog, not the admin list's first 50 documents.
  async listManualPosProducts(workspaceId: string, storeId: string, includeUnavailable = false): Promise<StoreProduct[]> {
    if (!db || !workspaceId || !storeId) return [];
    const snapshot = await getDocs(query(collection(db, 'storeProducts'), where('workspaceId', '==', workspaceId), where('storeId', '==', storeId)));
    return snapshot.docs.map(doc => normalizeStoreProduct(doc.id, doc.data() as Record<string, unknown>))
      .filter(product => includeUnavailable || product.available).sort((a, b) => a.name.localeCompare(b.name));
  },

  async listAdminProducts(workspaceId: string): Promise<StoreProduct[]> {
    if (!db || !workspaceId) return [];
    const productsQuery = query(
      collection(db, 'storeProducts'),
      where('workspaceId', '==', workspaceId)
    );
    const snapshot = await getDocs(productsQuery);
    return snapshot.docs
      .map(productDoc => normalizeStoreProduct(productDoc.id, productDoc.data() as Record<string, unknown>))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },

  async createProduct({
    id,
    workspaceId,
    draft,
    createdBy
  }: {
    id: string;
    workspaceId: string;
    draft: StoreProductDraft;
    createdBy: string;
  }): Promise<StoreProduct> {
    if (!db) throw new Error("We couldn't connect to your Store. Please refresh the page or try again.");
    draft = prepareHealthyLunchDraft(draft);
    const validationError = validateStoreProduct(draft);
    if (validationError) throw new Error(validationError);

    const weeklyError = validateWeeklyMealPlan({ ...draft, id }, draft.productType === 'weekly_meal_plan' && ![2, 3].includes(draft.weeklyMenuVersion || 0) ? await this.listAdminProducts(workspaceId) : [], workspaceId);
    if (weeklyError) throw new Error(weeklyError);
    const now = new Date().toISOString();
    const product: StoreProduct = {
      id,
      productSlug: createStoreProductSlug(draft.name, id),
      storeId: workspaceId,
      workspaceId,
      photoUrl: draft.photoUrl.trim(),
      ...(draft.socialImageUrl ? { socialImageUrl: draft.socialImageUrl.trim() } : {}),
      name: draft.name.trim(),
      description: draft.description.trim(),
      price: draft.price,
      calories: draft.calories,
      recipeId: draft.recipeId?.trim() || undefined,
      available: draft.available,
      productType: draft.productType,
      weeklyMenuVersion: draft.weeklyMenuVersion,
      weeklyWeeks: draft.weeklyWeeks ? structuredClone(draft.weeklyWeeks) : undefined,
      rotationStartMonday: draft.rotationStartMonday,
      rotationCycleLength: draft.rotationCycleLength,
      rotationWeeks: draft.rotationWeeks ? structuredClone(draft.rotationWeeks) : undefined,
      healthyLunchBlockedDates: draft.healthyLunchBlockedDates ? [...draft.healthyLunchBlockedDates] : undefined,
      weeklyMeals: draft.weeklyMeals ? { ...draft.weeklyMeals } : undefined,
      availableDay: draft.availableDay ?? 'all',
      optionGroupIds: [...draft.optionGroupIds],
      createdBy,
      createdAt: now,
      updatedAt: now
    };

    await setDoc(doc(db, 'storeProducts', id), removeUndefinedFields(product));
    return product;
  },

  async updateProduct(product: StoreProduct, draft: StoreProductDraft): Promise<StoreProduct> {
    if (!db) throw new Error("We couldn't connect to your Store. Please refresh the page or try again.");
    draft = prepareHealthyLunchDraft(draft);
    const validationError = validateStoreProduct(draft);
    if (validationError) throw new Error(validationError);

    const weeklyError = validateWeeklyMealPlan({ ...draft, id: product.id }, draft.productType === 'weekly_meal_plan' && ![2, 3].includes(draft.weeklyMenuVersion || 0) ? await this.listAdminProducts(product.workspaceId) : [], product.workspaceId);
    if (weeklyError) throw new Error(weeklyError);
    const updatedProduct = buildUpdatedStoreProduct(product, draft, new Date().toISOString());

    const productPatch = {
      ...removeUndefinedFields(updatedProduct),
      ...(draft.weeklyMenuVersion === undefined ? { weeklyMenuVersion: deleteField() } : {}),
      ...(!draft.weeklyWeeks ? { weeklyWeeks: deleteField() } : {}),
      ...(!draft.rotationStartMonday ? { rotationStartMonday: deleteField() } : {}),
      ...(draft.rotationCycleLength === undefined ? { rotationCycleLength: deleteField() } : {}),
      ...(!draft.rotationWeeks ? { rotationWeeks: deleteField() } : {}),
      ...(!draft.healthyLunchBlockedDates ? { healthyLunchBlockedDates: deleteField() } : {}),
      ...(!draft.weeklyMeals ? { weeklyMeals: deleteField() } : {}),
      ...(
        draft.calories === undefined
          ? { calories: deleteField() }
          : {}
      ),
      ...(!draft.recipeId ? {
        recipeId: deleteField()
      } : {}),
      // Remove fields written by the short-lived copied-cost implementation.
      // Existing documents remain readable through normalization until edited.
      linkedRecipeId: deleteField(),
      linkedRecipeTitle: deleteField(),
      estimatedCost: deleteField()
    };
    // Replace the weeks map as one field so removed slots and cleared optional
    // meal fields cannot survive Firestore's recursive merge behavior.
    await setDoc(doc(db, 'storeProducts', product.id), productPatch, { mergeFields: Object.keys(productPatch) });
    return updatedProduct;
  },

  async deleteProduct(productId: string): Promise<void> {
    if (!db) throw new Error("We couldn't connect to your Store. Please refresh the page or try again.");
    await deleteDoc(doc(db, 'storeProducts', productId));
  },

  async listSets(workspaceId: string): Promise<StoreSet[]> {
    if (!db || !workspaceId) return [];
    const snapshot = await getDocs(query(
      collection(db, 'storeSets'),
      where('workspaceId', '==', workspaceId),
      limit(50)
    ));
    return snapshot.docs
      .map(setDocument => normalizeStoreSet(setDocument.id, setDocument.data() as Record<string, unknown>))
      .sort((a, b) => a.sortOrder - b.sortOrder || b.updatedAt.localeCompare(a.updatedAt));
  },

  async createSet({ id, workspaceId, draft, createdBy }: {
    id: string;
    workspaceId: string;
    draft: StoreSetDraft;
    createdBy: string;
  }): Promise<StoreSet> {
    if (!db) throw new Error("We couldn't connect to your Store. Please refresh the page or try again.");
    const validationError = validateStoreSet(draft);
    if (validationError) throw new Error(validationError);
    const now = new Date().toISOString();
    const set: StoreSet = {
      id,
      storeId: workspaceId,
      workspaceId,
      ...draft,
      name: draft.name.trim(),
      description: draft.description.trim(),
      photoUrl: draft.photoUrl.trim(),
      category: draft.category.trim(),
      groups: draft.groups.map((group, groupIndex) => ({
        ...group,
        name: group.name.trim(),
        sortOrder: groupIndex,
        options: group.options.map((option, optionIndex) => ({ ...option, sortOrder: optionIndex }))
      })),
      createdBy,
      createdAt: now,
      updatedAt: now
    };
    await setDoc(doc(db, 'storeSets', id), removeUndefinedFields(set));
    return set;
  },

  async updateSet(set: StoreSet, draft: StoreSetDraft): Promise<StoreSet> {
    if (!db) throw new Error("We couldn't connect to your Store. Please refresh the page or try again.");
    const validationError = validateStoreSet(draft);
    if (validationError) throw new Error(validationError);
    const updated: StoreSet = {
      ...set,
      ...draft,
      name: draft.name.trim(),
      description: draft.description.trim(),
      photoUrl: draft.photoUrl.trim(),
      category: draft.category.trim(),
      groups: draft.groups.map((group, groupIndex) => ({
        ...group,
        name: group.name.trim(),
        sortOrder: groupIndex,
        options: group.options.map((option, optionIndex) => ({ ...option, sortOrder: optionIndex }))
      })),
      updatedAt: new Date().toISOString()
    };
    await setDoc(doc(db, 'storeSets', set.id), removeUndefinedFields(updated), { merge: true });
    return updated;
  },

  async deleteSet(setId: string): Promise<void> {
    if (!db) throw new Error("We couldn't connect to your Store. Please refresh the page or try again.");
    await deleteDoc(doc(db, 'storeSets', setId));
  },

  async getPublicStore(slug: string, requestedSetId?: string): Promise<PublicStoreData | null> {
    if (import.meta.env.DEV && import.meta.env.VITE_LUNCH_GROUP_LOCAL === 'true') {
      const response=await fetch('/__lunch/store'); if(!response.ok) throw new Error('Local fixture unavailable.'); return response.json();
    }
    if (import.meta.env.DEV && import.meta.env.VITE_STORE_QA_FIXTURE === 'true') {
      const { createPublicStoreQaFixture } = await import('../testing/publicStoreQaFixture');
      return createPublicStoreQaFixture(slug);
    }
    if (!db || !slug.trim()) return null;

    const storeQuery = query(
      collection(db, 'stores'),
      where('slug', '==', toStoreSlug(slug)),
      limit(1)
    );
    const storeSnapshot = await getDocs(storeQuery);
    const storeDocument = storeSnapshot.docs[0];
    if (!storeDocument) return null;

    const store = normalizeWorkspaceStore(
      storeDocument.id,
      storeDocument.data() as Record<string, unknown>
    );
    const productsQuery = query(
      collection(db, 'storeProducts'),
      where('storeId', '==', store.id),
      where('available', '==', true),
      limit(50)
    );
    const optionGroupsQuery = query(
      collection(db, 'storeOptionGroups'),
      where('storeId', '==', store.id),
      limit(50)
    );
    const setsQuery = query(
      collection(db, 'storeSets'),
      where('storeId', '==', store.id),
      where('available', '==', true),
      limit(50)
    );
    const [productSnapshot, optionGroupSnapshot, setSnapshot] = await Promise.all([
      getDocs(productsQuery),
      getDocs(optionGroupsQuery),
      requestedSetId
        ? readAvailablePublicStoreDocument('storeSets', requestedSetId, store.id).then(snapshot => ({ docs: snapshot ? [snapshot] : [] }))
        : getDocs(setsQuery)
    ]);
    const products = filterPublicAvailableProducts(productSnapshot.docs
      .map(productDoc => normalizeStoreProduct(productDoc.id, productDoc.data() as Record<string, unknown>))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), store.id);
    const referencedGroupIds = new Set(products.flatMap(product => product.optionGroupIds));
    const optionGroups = optionGroupSnapshot.docs
      .map(groupDoc => normalizeStoreOptionGroup(groupDoc.id, groupDoc.data() as Record<string, unknown>))
      .filter(group => referencedGroupIds.has(group.id))
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    const sets = setSnapshot.docs
      .map(setDocument => normalizeStoreSet(setDocument.id, setDocument.data() as Record<string, unknown>))
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));

    if (requestedSetId && sets.length) {
      const missingIds = [...new Set(sets.flatMap(set => set.groups.flatMap(group => group.options.map(option => option.productId))))]
        .filter(id => !products.some(product => product.id === id));
      const snapshots = await Promise.all(missingIds.map(id => readAvailablePublicStoreDocument('storeProducts', id, store.id)));
      products.push(...filterPublicAvailableProducts(snapshots.flatMap(item => item ? [normalizeStoreProduct(item.id, item.data() as Record<string, unknown>)] : []), store.id));
    }
    return { store, products, optionGroups, sets };
  }
};

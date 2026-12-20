export type PublicRoute =
  | { page: 'home' }
  | { page: 'recipes' }
  | { page: 'recipe'; slug: string }
  | { page: 'stores' }
  | { page: 'store'; slug: string }
  | { page: 'group-delivery'; slug: string }
  | { page: 'store-set'; storeSlug: string; setId: string }
  | { page: 'store-product'; storeSlug: string; productSlug: string }
  | { page: 'store-promotion'; storeSlug: string; promotionId: string }
  | { page: 'host'; slug: string }
  | { page: 'group'; shareCode: string }
  | { page: 'orders' }
  | { page: 'chefs' }
  | { page: 'chef'; username: string };

export type PublicPolicyRoute = {
  page: 'policy';
  policy: 'terms' | 'privacy' | 'refund-cancellation' | 'payment-policy' | 'pickup-policy' | 'contact';
};

export type PublicAboutRoute = { page: 'about' };

const readSegment = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch (error) {
    return value;
  }
};

export const resolvePublicPolicyRoute = (pathname: string): PublicPolicyRoute | null => {
  if (pathname === '/terms' || pathname === '/terms/') return { page: 'policy', policy: 'terms' };
  if (pathname === '/privacy' || pathname === '/privacy/') return { page: 'policy', policy: 'privacy' };
  if (pathname === '/refund-cancellation' || pathname === '/refund-cancellation/') return { page: 'policy', policy: 'refund-cancellation' };
  if (pathname === '/payment-policy' || pathname === '/payment-policy/') return { page: 'policy', policy: 'payment-policy' };
  if (pathname === '/pickup-policy' || pathname === '/pickup-policy/') return { page: 'policy', policy: 'pickup-policy' };
  if (pathname === '/contact-us' || pathname === '/contact-us/') return { page: 'policy', policy: 'contact' };
  return null;
};

export const resolvePublicRoute = (pathname: string): PublicRoute | null => {
  if (pathname === '/') return { page: 'home' };
  if (pathname === '/recipes' || pathname === '/recipes/') return { page: 'recipes' };
  if (pathname === '/store' || pathname === '/store/') return { page: 'stores' };
  if (pathname === '/chefs' || pathname === '/chefs/') return { page: 'chefs' };
  if (pathname === '/orders' || pathname === '/orders/') return { page: 'orders' };

  const recipeMatch = pathname.match(/^\/recipes\/([^/]+)\/?$/);
  if (recipeMatch?.[1]) return { page: 'recipe', slug: readSegment(recipeMatch[1]) };

  const setMatch = pathname.match(/^\/store\/([^/]+)\/set\/([^/]+)\/?$/);
  if (setMatch) return { page: 'store-set', storeSlug: readSegment(setMatch[1]), setId: readSegment(setMatch[2]) };

  const storeProductMatch = pathname.match(/^\/store\/([^/]+)\/product\/([^/]+)\/?$/);
  if (storeProductMatch?.[1] && storeProductMatch[2]) {
    return { page: 'store-product', storeSlug: readSegment(storeProductMatch[1]), productSlug: readSegment(storeProductMatch[2]) };
  }

  const storePromotionMatch = pathname.match(/^\/store\/([^/]+)\/promotion\/([^/]+)\/?$/);
  if (storePromotionMatch?.[1] && storePromotionMatch[2]) {
    return { page: 'store-promotion', storeSlug: readSegment(storePromotionMatch[1]), promotionId: readSegment(storePromotionMatch[2]) };
  }

  const deliveryMatch = pathname.match(/^\/store\/([^/]+)\/group-delivery\/?$/);
  if (deliveryMatch?.[1]) return { page: 'group-delivery', slug: readSegment(deliveryMatch[1]) };

  const storeMatch = pathname.match(/^\/store\/([^/]+)\/?$/);
  if (storeMatch?.[1]) return { page: 'store', slug: readSegment(storeMatch[1]) };

  const hostMatch = pathname.match(/^\/host\/([^/]+)\/?$/);
  if (hostMatch?.[1]) return { page: 'host', slug: readSegment(hostMatch[1]) };

  const groupMatch = pathname.match(/^\/group\/([^/]+)\/?$/);
  if (groupMatch?.[1]) return { page: 'group', shareCode: readSegment(groupMatch[1]) };

  const chefMatch = pathname.match(/^\/chef\/([^/]+)\/?$/);
  if (chefMatch?.[1]) return { page: 'chef', username: readSegment(chefMatch[1]) };

  const usernameMatch = pathname.match(/^\/@([^/]+)\/?$/);
  if (usernameMatch?.[1]) return { page: 'chef', username: readSegment(usernameMatch[1]) };

  return null;
};

export const resolvePublicAboutRoute = (pathname: string): PublicAboutRoute | null => (
  pathname === '/about-us' || pathname === '/about-us/' ? { page: 'about' } : null
);

export const isPublicExperiencePath = (pathname: string) => resolvePublicPolicyRoute(pathname) !== null || resolvePublicAboutRoute(pathname) !== null || resolvePublicRoute(pathname) !== null;

export const toPublicSlug = (value: string) => value
  .trim()
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '');

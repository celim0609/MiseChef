import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  buildStoreSocialMetadata,
  buildProductSocialMetadata,
  buildPromotionSocialMetadata,
  createStoreSocialPreviewHandler,
  injectStoreSocialMetadata,
  resolveStoreRequestOrigin,
  STORE_SOCIAL_DEFAULTS
} from './storeSocialPreview.js';

const appShell = '<!doctype html><html><head><title>MiseChef</title><script type="module" src="/assets/app.js"></script></head><body><div id="root"></div></body></html>';
const betaOrigin = 'https://misechef-beta-fa4bf.web.app';

const createResponse = () => ({
  statusCode: 0,
  headers: {},
  body: '',
  ended: false,
  status(code) { this.statusCode = code; return this; },
  set(name, value) { this.headers[name] = value; return this; },
  send(value = '') { this.body = value; return this; },
  end() { this.ended = true; return this; }
});

test('Store cover image has first priority and all crawler metadata is in the initial HTML', () => {
  const metadata = buildStoreSocialMetadata({
    origin: betaOrigin,
    slug: 'breakfast-store',
    store: {
      slug: 'breakfast-store',
      name: 'Breakfast Store',
      description: 'Morning Grab & Go · Pre-order & Pickup',
      coverImageUrl: 'https://firebasestorage.googleapis.com/cover.png',
      logoUrl: 'https://firebasestorage.googleapis.com/logo.png'
    }
  });
  const html = injectStoreSocialMetadata(appShell, metadata);

  assert.equal(metadata.image, 'https://firebasestorage.googleapis.com/cover.png');
  assert.match(html, /<title>Breakfast Store \| MiseChef<\/title>/);
  assert.match(html, /property="og:title" content="Breakfast Store"/);
  assert.match(html, /property="og:description" content="Morning Grab &amp; Go · Pre-order &amp; Pickup"/);
  assert.match(html, /property="og:image" content="https:\/\/firebasestorage\.googleapis\.com\/cover\.png"/);
  assert.match(html, /property="og:url" content="https:\/\/misechef-beta-fa4bf\.web\.app\/store\/breakfast-store"/);
  assert.match(html, /property="og:type" content="website"/);
  assert.match(html, /property="og:site_name" content="MiseChef"/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.match(html, /name="twitter:title" content="Breakfast Store"/);
  assert.match(html, /name="twitter:description" content="Morning Grab &amp; Go · Pre-order &amp; Pickup"/);
  assert.match(html, /name="twitter:image" content="https:\/\/firebasestorage\.googleapis\.com\/cover\.png"/);
  assert.match(html, /rel="canonical" href="https:\/\/misechef-beta-fa4bf\.web\.app\/store\/breakfast-store"/);
  assert.ok(html.indexOf('og:title') < html.indexOf('</head>'));
  assert.match(html, /<div id="root"><\/div>/);
  assert.match(html, /src="\/assets\/app\.js"/);
});

test('logo is used when cover is missing or invalid', () => {
  const withMissingCover = buildStoreSocialMetadata({
    origin: betaOrigin,
    slug: 'logo-store',
    store: { slug: 'logo-store', name: 'Logo Store', description: '', coverImageUrl: '', logoUrl: 'https://cdn.example/logo.png' }
  });
  const withInvalidCover = buildStoreSocialMetadata({
    origin: betaOrigin,
    slug: 'logo-store',
    store: { slug: 'logo-store', name: 'Logo Store', description: '', coverImageUrl: 'javascript:alert(1)', logoUrl: 'https://cdn.example/logo.png' }
  });
  assert.equal(withMissingCover.image, 'https://cdn.example/logo.png');
  assert.equal(withInvalidCover.image, 'https://cdn.example/logo.png');
});

test('public absolute HTTPS default image is used when Store images are missing or invalid', () => {
  const metadata = buildStoreSocialMetadata({
    origin: betaOrigin,
    slug: 'plain-store',
    store: { slug: 'plain-store', name: 'Plain Store', description: '', coverImageUrl: 'http://example.com/cover.png', logoUrl: 'not-a-url' }
  });
  assert.equal(metadata.image, `${betaOrigin}${STORE_SOCIAL_DEFAULTS.imagePath}`);
  assert.match(metadata.image, /^https:\/\//);
  assert.equal(metadata.description, STORE_SOCIAL_DEFAULTS.description);
});

test('Product metadata prefers the Product social image, then the own HTTPS photo, and uses the direct canonical URL', () => {
  const metadata = buildProductSocialMetadata({
    origin: betaOrigin,
    slug: 'breakfast-store',
    productSlug: 'banana-muffin-AbC123',
    store: { slug: 'breakfast-store', name: 'Breakfast Store', currency: 'MYR', coverImageUrl: 'https://cdn.example/store.jpg' },
    product: { productSlug: 'banana-muffin-AbC123', name: 'Banana Muffin', description: '', price: 8.5, photoUrl: 'https://cdn.example/muffin.jpg', socialImageUrl: 'https://cdn.example/muffin-social.jpg' }
  });
  const html = injectStoreSocialMetadata(appShell, metadata);
  assert.equal(metadata.title, 'Banana Muffin | Breakfast Store');
  assert.equal(metadata.image, 'https://cdn.example/muffin-social.jpg');
  assert.match(metadata.image, /^https:\/\//);
  assert.match(metadata.description, /Banana Muffin.*MYR/);
  assert.match(html, /property="og:url" content="https:\/\/misechef-beta-fa4bf\.web\.app\/store\/breakfast-store\/product\/banana-muffin-AbC123"/);
  assert.match(html, /property="og:type" content="product"/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.match(html, /name="twitter:image" content="https:\/\/cdn\.example\/muffin-social\.jpg"/);
  assert.ok(html.indexOf('og:title') < html.indexOf('</head>'));
});

test('Product image falls back to Store cover and then the MiseChef social image', () => {
  const covered = buildProductSocialMetadata({ origin: betaOrigin, slug: 's', productSlug: 'p', store: { slug: 's', coverImageUrl: 'https://cdn.example/cover.jpg' }, product: { productSlug: 'p', name: 'Product', photoUrl: 'http://unsafe.test/photo.jpg' } });
  const defaulted = buildProductSocialMetadata({ origin: betaOrigin, slug: 's', productSlug: 'p', store: { slug: 's', coverImageUrl: '' }, product: { productSlug: 'p', name: 'Product', photoUrl: '' } });
  assert.equal(covered.image, 'https://cdn.example/cover.jpg');
  assert.equal(defaulted.image, `${betaOrigin}${STORE_SOCIAL_DEFAULTS.imagePath}`);
});

test('Promotion metadata uses its canonical public URL, offer information, and eligible Product image', () => {
  const metadata = buildPromotionSocialMetadata({
    origin: 'https://misechef.ai',
    slug: 'breakfast-store',
    promotionId: 'morning-offer',
    store: { slug: 'breakfast-store', name: 'Breakfast Store', coverImageUrl: 'https://cdn.example/store.jpg' },
    promotion: { id: 'morning-offer', name: 'Morning 20%', type: 'percentage', percentageOff: 20, imageUrl: 'https://cdn.example/muffin-social.jpg' }
  });
  const html = injectStoreSocialMetadata(appShell, metadata);
  assert.equal(metadata.canonicalUrl, 'https://misechef.ai/store/breakfast-store/promotion/morning-offer');
  assert.equal(metadata.title, 'Morning 20% | Breakfast Store');
  assert.match(metadata.description, /20% off/);
  assert.equal(metadata.image, 'https://cdn.example/muffin-social.jpg');
  assert.match(html, /property="og:url" content="https:\/\/misechef\.ai\/store\/breakfast-store\/promotion\/morning-offer"/);
});

test('different Products retain their own crawler image URLs without Product-specific handling', () => {
  const first = buildProductSocialMetadata({ origin: betaOrigin, slug: 's', productSlug: 'first', store: { slug: 's' }, product: { productSlug: 'first', name: 'First', socialImageUrl: 'https://cdn.example/first-social.jpg', photoUrl: 'https://cdn.example/first.jpg' } });
  const second = buildProductSocialMetadata({ origin: betaOrigin, slug: 's', productSlug: 'second', store: { slug: 's' }, product: { productSlug: 'second', name: 'Second', socialImageUrl: 'https://cdn.example/second-social.jpg', photoUrl: 'https://cdn.example/second.jpg' } });
  assert.equal(first.image, 'https://cdn.example/first-social.jpg');
  assert.equal(second.image, 'https://cdn.example/second-social.jpg');
  assert.notEqual(first.image, second.image);
});

test('long and hostile Store text stays escaped without breaking the application shell', () => {
  const longDescription = `${'Fresh breakfast & pickup. '.repeat(40)}\"><script>alert(1)</script>`;
  const metadata = buildStoreSocialMetadata({
    origin: betaOrigin,
    slug: 'long-store',
    store: { slug: 'long-store', name: 'A very long Store <name> "quoted"', description: longDescription }
  });
  const html = injectStoreSocialMetadata(appShell, metadata);
  assert.match(html, /A very long Store &lt;name&gt; &quot;quoted&quot;/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /<div id="root"><\/div>/);
});

test('metadata reflects the latest Store branding data on each render', () => {
  const before = buildStoreSocialMetadata({ origin: betaOrigin, slug: 'updated-store', store: { slug: 'updated-store', name: 'Old name', description: 'Old description' } });
  const after = buildStoreSocialMetadata({ origin: betaOrigin, slug: 'updated-store', store: { slug: 'updated-store', name: 'New name', description: 'New description', coverImageUrl: 'https://cdn.example/new-cover.jpg?alt=media', updatedAt: '2026-08-24T01:02:03.000Z' } });
  assert.equal(before.title, 'Old name');
  assert.equal(after.title, 'New name');
  assert.equal(after.description, 'New description');
  assert.equal(after.image, 'https://cdn.example/new-cover.jpg?alt=media&misechef_store_v=2026-08-24T01%3A02%3A03.000Z');
  assert.notEqual(before.image, after.image);
});

test('request origin accepts only the current Firebase project hosts or configured origin', () => {
  assert.equal(resolveStoreRequestOrigin({ host: 'misechef-beta-fa4bf.web.app', projectId: 'misechef-beta-fa4bf' }), betaOrigin);
  assert.equal(resolveStoreRequestOrigin({ host: 'misechef-beta-fa4bf.firebaseapp.com', projectId: 'misechef-beta-fa4bf' }), 'https://misechef-beta-fa4bf.firebaseapp.com');
  assert.equal(resolveStoreRequestOrigin({ host: 'attacker.web.app', projectId: 'misechef-beta-fa4bf' }), betaOrigin);
  assert.equal(resolveStoreRequestOrigin({ host: 'shop.misechef.ai', projectId: 'misechef-fa4bf', configuredOrigin: 'https://shop.misechef.ai' }), 'https://shop.misechef.ai');
});

test('HTTP handler returns raw Store-specific HTML for GET and headers-only for HEAD', async () => {
  const loadedSlugs = [];
  const handler = createStoreSocialPreviewHandler({
    projectId: 'misechef-beta-fa4bf',
    loadStore: async slug => {
      loadedSlugs.push(slug);
      return { slug, name: "MiseChef's Grab&Go Store", description: 'Pre-order & pickup' };
    },
    loadAppShell: async () => appShell
  });
  const request = { method: 'GET', path: '/store/misechef-s-grab-go-store', get: name => name === 'host' ? 'misechef-beta-fa4bf.web.app' : '' };
  const getResponse = createResponse();
  await handler(request, getResponse);
  assert.equal(getResponse.statusCode, 200);
  assert.equal(getResponse.headers['Content-Type'], 'text/html; charset=utf-8');
  assert.match(getResponse.headers['Cache-Control'], /s-maxage=60/);
  assert.match(getResponse.body, /MiseChef&#39;s Grab&amp;Go Store/);
  assert.deepEqual(loadedSlugs, ['misechef-s-grab-go-store']);

  const headResponse = createResponse();
  await handler({ ...request, method: 'HEAD' }, headResponse);
  assert.equal(headResponse.statusCode, 200);
  assert.equal(headResponse.body, '');
  assert.equal(headResponse.ended, true);
});

test('HTTP handler returns Product metadata only for an available Product and falls back safely for missing Products', async () => {
  const requested = [];
  const handler = createStoreSocialPreviewHandler({
    projectId: 'misechef-beta-fa4bf',
    loadStore: async slug => ({ id: 'store-id', slug, name: 'Breakfast Store', currency: 'MYR', coverImageUrl: 'https://cdn.example/cover.jpg' }),
    loadProduct: async (storeId, productSlug) => {
      requested.push([storeId, productSlug]);
      return productSlug === 'banana-muffin-AbC123'
        ? { productSlug, name: 'Banana Muffin', description: 'Fresh', price: 8.5, photoUrl: 'https://cdn.example/muffin.jpg' }
        : null;
    },
    loadAppShell: async () => appShell
  });
  const valid = createResponse();
  await handler({ method: 'GET', path: '/store/breakfast-store/product/banana-muffin-AbC123', get: name => name === 'host' ? 'misechef-beta-fa4bf.web.app' : '' }, valid);
  assert.equal(valid.statusCode, 200);
  assert.match(valid.body, /Banana Muffin \| Breakfast Store/);
  assert.match(valid.body, /property="og:type" content="product"/);
  const unavailable = createResponse();
  await handler({ method: 'GET', path: '/store/breakfast-store/product/hidden-product', get: name => name === 'host' ? 'misechef-beta-fa4bf.web.app' : '' }, unavailable);
  assert.equal(unavailable.statusCode, 200);
  assert.doesNotMatch(unavailable.body, /hidden-product/);
  assert.doesNotMatch(unavailable.body, /property="og:type" content="product"/);
  assert.deepEqual(requested, [['store-id', 'banana-muffin-AbC123'], ['store-id', 'hidden-product']]);
});

test('HTTP handler returns Promotion metadata only for a publicly available Promotion', async () => {
  const requested = [];
  const handler = createStoreSocialPreviewHandler({
    projectId: 'misechef-beta-fa4bf',
    loadStore: async slug => ({ id: 'store-id', slug, name: 'Breakfast Store', coverImageUrl: 'https://cdn.example/cover.jpg' }),
    loadPromotion: async (storeId, promotionId) => {
      requested.push([storeId, promotionId]);
      return promotionId === 'morning-offer'
        ? { id: promotionId, name: 'Morning deal', type: 'percentage', percentageOff: 20, imageUrl: 'https://cdn.example/muffin.jpg' }
        : null;
    },
    loadAppShell: async () => appShell
  });
  const valid = createResponse();
  await handler({ method: 'GET', path: '/store/breakfast-store/promotion/morning-offer', get: name => name === 'host' ? 'misechef-beta-fa4bf.web.app' : '' }, valid);
  assert.equal(valid.statusCode, 200);
  assert.match(valid.body, /Morning deal \| Breakfast Store/);
  assert.match(valid.body, /property="og:url" content="https:\/\/misechef-beta-fa4bf\.web\.app\/store\/breakfast-store\/promotion\/morning-offer"/);
  const unavailable = createResponse();
  await handler({ method: 'GET', path: '/store/breakfast-store/promotion/expired-offer', get: name => name === 'host' ? 'misechef-beta-fa4bf.web.app' : '' }, unavailable);
  assert.equal(unavailable.statusCode, 200);
  assert.doesNotMatch(unavailable.body, /expired-offer/);
  assert.deepEqual(requested, [['store-id', 'morning-offer'], ['store-id', 'expired-offer']]);
});

test('HTTP handler rejects unsafe methods and non-Store paths without a Firestore read', async () => {
  let reads = 0;
  const handler = createStoreSocialPreviewHandler({
    loadStore: async () => { reads += 1; return null; },
    loadAppShell: async () => appShell
  });
  const postResponse = createResponse();
  await handler({ method: 'POST', path: '/store/a', get: () => '' }, postResponse);
  assert.equal(postResponse.statusCode, 405);
  assert.equal(postResponse.headers.Allow, 'GET, HEAD');

  const nestedResponse = createResponse();
  await handler({ method: 'GET', path: '/store/a/private', get: () => '' }, nestedResponse);
  assert.equal(nestedResponse.statusCode, 404);
  assert.equal(reads, 0);
});

test('Hosting sends Store routes to the metadata Function before the SPA catch-all', () => {
  const firebaseConfig = JSON.parse(readFileSync(new URL('../firebase.json', import.meta.url), 'utf8'));
  assert.deepEqual(firebaseConfig.hosting.rewrites[0], {
    source: '/store/**',
    function: { functionId: 'renderPublicStore', region: 'us-central1' }
  });
  assert.deepEqual(firebaseConfig.hosting.rewrites.at(-1), { source: '**', destination: '/index.html' });
});

test('Weekly Menu metadata keeps selection and uses the week cover or original daily photo', () => {
  const product = { productType:'weekly_meal_plan', productSlug:'weekly-menu', name:'Weekly Menu', photoUrl:'https://cdn.example/legacy.jpg', socialImageUrl:'https://cdn.example/generic.jpg', rotationWeeks:{week2:{coverPhotoUrl:'https://cdn.example/week2.jpg',meals:{fri:{name:'Friday Meal',photoUrl:'https://cdn.example/friday-original.jpg'}}}} };
  const args={store:{slug:'chef',name:'Chef'},product,origin:betaOrigin,slug:'chef',productSlug:'weekly-menu'};
  const week=buildProductSocialMetadata({...args,search:'?week=week2'});
  assert.equal(week.image,'https://cdn.example/week2.jpg');
  assert.equal(week.canonicalUrl,`${betaOrigin}/store/chef/product/weekly-menu?week=week2`);
  const day=buildProductSocialMetadata({...args,search:'?week=week2&day=fri'});
  assert.equal(day.image,'https://cdn.example/friday-original.jpg');
  assert.equal(day.title,'Friday Meal | Chef');
  assert.match(day.canonicalUrl,/week=week2&day=fri$/);
});

test('Group Delivery deep links serve the app shell only in Beta', async () => {
  for (const [projectId, expected] of [['misechef-beta-fa4bf', 200], ['misechef-fa4bf', 404]]) {
    const response = createResponse();
    let storeReads = 0;
    const handler = createStoreSocialPreviewHandler({
      projectId,
      loadStore: async () => { storeReads++; return { id: 'qa', slug: 'qa-store', name: 'QA' }; },
      loadAppShell: async () => appShell
    });
    await handler({ method: 'GET', path: '/store/qa-store/group-delivery',
      originalUrl: '/store/qa-store/group-delivery?date=2026-11-10', get: () => '' }, response);
    assert.equal(response.statusCode, expected);
    assert.equal(storeReads, expected === 200 ? 1 : 0);
    if (expected === 200) assert.match(response.body, /assets\/app.js/);
  }
});

test('Set links serve their own cover, name, price and canonical URL for GET and HEAD', async () => {
  const reads = [];
  const handler = createStoreSocialPreviewHandler({
    projectId: 'misechef-beta-fa4bf',
    loadStore: async slug => ({ id: 'store-a', slug, name: 'Breakfast', currency: 'SGD' }),
    loadSet: async (storeId, setId) => {
      reads.push([storeId, setId]);
      return setId === 'morning' ? { id: setId, name: 'Morning & Lunch', description: 'Fresh choices', price: 12.5, photoUrl: 'https://cdn.example/set.jpg', updatedAt: 'v2' } : null;
    },
    loadAppShell: async () => appShell
  });
  const request = { method: 'GET', path: '/store/breakfast/set/morning', get: () => '' };
  const response = createResponse();
  await handler(request, response);
  assert.equal(response.statusCode, 200);
  assert.match(response.body, /Morning &amp; Lunch/);
  assert.match(response.body, /12\.50/);
  assert.match(response.body, /set\.jpg\?misechef_store_v=v2/);
  assert.match(response.body, /property="og:url" content="https:\/\/misechef-beta-fa4bf.web.app\/store\/breakfast\/set\/morning"/);
  const head = createResponse();
  await handler({ ...request, method: 'HEAD' }, head);
  assert.equal(head.ended, true);
  assert.equal(head.body, '');
  const missing = createResponse();
  await handler({ ...request, path: '/store/breakfast/set/missing' }, missing);
  assert.doesNotMatch(missing.body, /Morning|set\.jpg|12\.50/);
  assert.deepEqual(reads, [['store-a', 'morning'], ['store-a', 'morning'], ['store-a', 'missing']]);
});

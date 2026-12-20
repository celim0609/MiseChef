import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolvePublicRoute } from '../public/publicRoutes';
import { createStoreQrDataUrl, getStoreSetShareData } from './customerEntry';

test('individual set links round trip immutable IDs and keep the current environment origin', async () => {
  const store = { slug: 'breakfast-store', name: 'Breakfast' };
  const first = getStoreSetShareData('https://beta.example', store, { id: 'set A', name: 'Morning', description: 'Choose breakfast' });
  const second = getStoreSetShareData('https://beta.example', store, { id: 'set B', name: 'Morning', description: '' });
  assert.equal(first.url, 'https://beta.example/store/breakfast-store/set/set%20A');
  assert.notEqual(first.url, second.url);
  assert.deepEqual(resolvePublicRoute(new URL(first.url).pathname), { page: 'store-set', storeSlug: store.slug, setId: 'set A' });
  assert.equal(getStoreSetShareData('https://beta.example', store, { id: 'set A', name: 'Renamed', description: '' }).url, first.url);
  let encoded = '';
  await createStoreQrDataUrl(first.url, async (url, options) => { encoded = url; assert.equal(options.width, 1200); return 'qr'; });
  assert.equal(encoded, first.url);
});


test('desktop cart remains reachable from the individual set page', () => {
  const source = readFileSync(new URL('./PublicStorePage.tsx', import.meta.url), 'utf8');
  assert.match(source, /cartCount > 0 && \(Boolean\(productSlug \|\| setId\) \|\| isCatalogueCartVisible\)/);
});

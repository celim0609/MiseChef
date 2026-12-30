import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
// Set Sharing adds only this exact public loader; retain all accepted POS entry-point bytes.
const setSharingPublicLoader = "  loadSet: async (storeId, setId) => {\n    // Use a document lookup and verify ownership before projecting public fields.\n    const snapshot = await db.collection('storeSets').doc(setId).get();\n    if (!snapshot.exists) return null;\n    const data = snapshot.data();\n    if (data.storeId !== storeId || data.available !== true) return null;\n    return {\n      id: snapshot.id,\n      name: typeof data.name === 'string' ? data.name : '',\n      description: typeof data.description === 'string' ? data.description : '',\n      price: typeof data.price === 'number' ? data.price : null,\n      photoUrl: typeof data.photoUrl === 'string' ? data.photoUrl : '',\n      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : ''\n    };\n  },\n";
// Phase 1 is presentation only: pin accepted money, permissions, delivery, history and Rules contracts.
const pins={
  "functions/storePromotionPricing.js": "10fd12a93fb257fde306fadd7de90f21ce5fabc6f9c2eb9da97b4f46e62c0b82",
  "functions/manualPosOrders.js": "6673f6833d53b3cfbb2acc6a518c6a6e6f2dddd57bda53b1aac07ad0f1026dbd",
  "functions/externalPosOrders.js": "1626d0cf1070b699a6dde1cd07f4877a75f606d32fd90a39697c47ead7295809",
  "functions/posDeliveryQuotes.js": "12368a953f0e185753e990d2af8e611cc3f6d558190d576aef3ae49886d88498",
  "functions/storePayments.js": "3670b5d13d7ca7ad795ff88b7a56dcdb6806fb180db3cad1ba93b88d631ce5a8",
  "functions/storePaymentsCore.js": "e02bf7dc8360b752726de9e6901710932ec26d855229076e0e1241a7be769443",
  "functions/index.js": "16a304d8866b846d724e2ce3d7fee708817f3e119fd90b182e6d46a0359a0eec",
  "firestore.rules": "0cf99f057fcf8c2189e78201b74ef399707836722e4750be7a0c2ecce52e69ac",
  "firestore.indexes.json": "5517f04e5cd9d64d15ff69c033841bfa426e83820b448e1ee66184de526483f0",
  "src/modules/store/UpcomingDateSelector.tsx": "d97f1546b0455f5da1b05b8d1147963a9f6d92f7fe243eeaf9a62d41330dfc30",
  "src/modules/store/orderBrowserModel.ts": "d9b090ed7da88648c57bc58a793203b84116ed951d1ce31badcec2041bb0a614",
  "src/modules/store/posOrderModel.ts": "bdb35b8248b4a171af9fee57620a629531f36476ca847035e21bd3077d0b605f",
  "src/modules/store/services/posHistorySearchService.ts": "45f7586021bdfea78af6fcc800a7539b50ffa7656207f6c68741836b8375a7b3",
  "src/modules/store/WhatsAppCustomerActions.tsx": "304d4972c29082918996f7819402339b6bb7118d576bb3c4cda55daa9a468acb",
  "src/modules/store/PosWeeklyMenu.tsx": "d3f21ca82b97ef1318cdf9deed2918a3f287f4403336eb592f4365ff647cf4de",
  "src/modules/store/storeSetModel.ts": "89e3a2e7a1f64cd77103dd9fff5368c57998ceb73a61c5cb8c606923bc85f3e4",
  "src/modules/business/accounting.ts": "073f7ea8fac231c58db6658467571d2691205f4bebc216bc3d06bd59cef79813",
  "src/modules/business/dailySalesProjection.ts": "0ccfde89fa321863c5905cbb299d89d9141f03a092a71d4411460977b6d00bea"
};
// Exact reviewed trip-hotfix exceptions; retain the existing Beta baseline pins.
const approvedTripHotfixUpdates: Record<string,string> = {'functions/manualPosOrders.js': '74c192e45b432436ddf63f5328dc739de28f9c618464c97d5864e78159dc0140', 'functions/externalPosOrders.js': '42fb3bde3735b618fb8f206f9ba48cd5fc1dcf120c154e37382cdcf9af03638b', 'functions/posDeliveryQuotes.js': '746e5efc4731e8fb94c6eb3bab5d08f70329207f46bcb1412e87bcafbc223af8'};
// Project-specific Curlec secret discovery correction; all other protected pins remain unchanged.
const curlecSecretScopeUpdates: Record<string,string> = { 'functions/index.js': '1af46cd3a5b7e0599012c84d7f151bfebaeb4a8b23bdef5d7e26453470228bc3' };
// Payment stabilization only adds existing-provider reconciliation to manageStorePosOrder.
const paymentRecoveryUpdates: Record<string,string> = { 'functions/index.js': '0f041e95aee3dafd86f6790af785037902d927d3596b53a87e3d55461c51f296' };
// Pending edit hydration and saved-price retention are the only additional runtime scope.
const pendingEditUpdates: Record<string,string> = { 'functions/manualPosOrders.js': '37b0e818f3e7cc1cf1f675694616f8f2e818ee3557b4388433216463adcfd082' };
// Reviewed stabilization exception: saved trip/date/time matching in read-only financial projections.
const stabilizationProjectionUpdates: Record<string,string> = {'src/modules/business/dailySalesProjection.ts':'6b94f74e948959c5a86fa0784647cf5f02240e8d5e258568c725daf0620c7b9d'};
// Reviewed Promotion V2 integration; all other pins stay unchanged.
const promotionV2Updates: Record<string,string> = {"functions/manualPosOrders.js": "f95292235d1bb16a4129b423742a7cddd240bfb574d3377c8a43b4a88a65c98f", "functions/externalPosOrders.js": "00e8d7dab2e376a1f362d1e76cc6d3ca6b7ffc5b7c1e964e6bc0146f3a6a2b6e", "functions/storePayments.js": "3f708836ef83d6b8e68e1e3548b081a9f22d3de9f142795776e6c3918fc5c06d", "functions/storePaymentsCore.js": "14f2c063978e053a8148261a77f7ef986b7b9b39ae3c14627ccf891fe94c50fd", "functions/index.js": "741d36471c570d27ea7a727caef1b840fbc8ff272732abd65793690c6bab5b40"};
// Consolidated Invoice V2 integration: protected expense snapshot and single purchase projection.
const invoiceV2Updates: Record<string,string> = {"functions/index.js": "47165a3b412316ffc723a224fcd9231d0b228f16d77d65729ade32f3c6f514d8", "firestore.rules": "02546e817e28052712f349a5ca2f62ccfa7fe8b4f4579a67b7592470cc22616c", "src/modules/business/accounting.ts": "f31e9a5d2d89a5263fa7970b1a03cd8d549c5da9ca0846f3db064dd4eca624e7"};
// Expected promotion eligibility errors now cross the callable boundary; pricing math is unchanged.
const callableValidationUpdates: Record<string,string> = {"functions/manualPosOrders.js": "7e5d867a66982c2d265bb65e44f6c630af66f4977c33da6f9481f5ead094a84e", "functions/externalPosOrders.js": "c2c36584f64ab739f91ffde9294118321025bdfc65fafe62b3f3e033821a7fed", "functions/storePaymentsCore.js": "c7681c05a4302629c071a15f352920d2807e07d26ea278ab402c8a17c322149a"};
// Reviewed delivery-address preservation and chargeable-trip validation only.
const internalStabilizationUpdates: Record<string,string> = {"functions/manualPosOrders.js": "8e02b7d851b859b54f0acd49d5df7013407f6320e2b51e18a1e18c69ace7e9b2", "functions/posDeliveryQuotes.js": "e0d0c234dc2c2646400646d558d5f44abaeb57cd8d3795868e0f22d3743439e8"};
// Authorized late-entry workflow exceptions; retain every unrelated preservation pin.
const lateEntryUpdates: Record<string,string> = {"functions/manualPosOrders.js": "de27490b4107af50a42249dfbf379e4853d0ab123a84360ab8d67a84b5717ea6", "functions/externalPosOrders.js": "79dd79cd146320eec91a66b08e554c52f4e472bd57e378c556ccfb9f3d746116", "functions/posDeliveryQuotes.js": "fc86fd049528bd3432e2acd0ea67427c02290c96f7ff30161e134b1de48fe9db", "src/modules/store/PosWeeklyMenu.tsx": "44cb77d86710c49a6f156f58fae63dc8b6b484cf94452bca8b87b3cc769ad552"};
// Phase 1B approved transactional pricing and shared saved-total projection only.
const tripChargeUpdates: Record<string,string> = {"functions/manualPosOrders.js": "3d467962239b27bcbd635bbb8e487c4a9e591845166b79c5852dd6246ec86f44", "functions/storePayments.js": "68915992d3ed57911073f25ed66a5500c780197d0ce23d265f102cca1b3b7e70", "functions/posDeliveryQuotes.js": "9ef4872217be1598f3b07c2edcd4c309272a65f9c8651d495f474211d1065ec0", "src/modules/business/dailySalesProjection.ts": "9ab1b7f40d9c798d1a63e952f36748fb1cfbd10ad8d631084aefb6d1d61d1042"};
// Invoice V4 changes only reviewed Invoice declarations/rules; invoiceReleaseScope proves all other code matches Production.
const invoiceV4Updates: Record<string,string> = {"functions/index.js": "46aea5024fc5521c2c3dec8fcc440700ea720cdab8119997ecd1feaef95a562b", "firestore.rules": "c7d98c73cb46e1f2d9e18c6763a35dad6e144bb506f91aaa5e0d44677258212a"};
// Approved Invoice extraction stabilization; invoiceReleaseScope pins all non-Invoice declarations to 86e31df.
const invoiceExtractionUpdates: Record<string,string> = {"functions/index.js": "68cf2ac61421e7363182fe2e252fa0314e6bf81ba3146be213758c871c8145da"};
test('POS UI refinement preserves accepted financial, delivery, permissions, date and history code bytes',()=>{
 for(const [file,hash] of Object.entries(pins)){
 let bytes=readFileSync(new URL('../../../'+file,import.meta.url),'utf8');
 if(file==='src/modules/store/PosWeeklyMenu.tsx')bytes=bytes.replace("cartFeedback?:ReactNode|((selection:{serviceDate:string;menuDate:string})=>ReactNode);",'cartFeedback?:ReactNode;').replace("{typeof cartFeedback==='function'?cartFeedback({serviceDate:choice.mode==='day'?selectedDay:monday,menuDate:choice.mode==='day'?selectedMenuDate:monday}):cartFeedback}",'{cartFeedback}');
 // Approved no-number metadata adds only invoice client-write denials; retain the prior complete Rules hash.
 if(file==='firestore.rules'){
  const protection="'verificationActor','verificationTimestamp','verificationMethod','receiptNumberStatus','receiptNumberVerification','internalReference'";
  assert.equal(bytes.split(protection).length,2,'exactly one Invoice metadata protection extension');
  bytes=bytes.replace(protection,"'verificationActor','verificationTimestamp','verificationMethod'");
 }
 if(file==='functions/index.js'){
  assert.equal(bytes.split(setSharingPublicLoader).length,2,'exactly one public Set Sharing loader');
  bytes=bytes.replace(setSharingPublicLoader,'');
 }
 // Only the approved rollout admission wrapper differs; pin all financial/auth/booking bytes to the accepted implementation.
 if(file==='functions/manualPosOrders.js')bytes=bytes
  .replace("import {productionTripPricingWritesEnabled} from './posTripPricingRelease.js';\n",'')
  .replace("!((isolatedTripCharges && process.env.FIRESTORE_EMULATOR_HOST && String(db.projectId || '').startsWith('demo-')) || productionTripPricingWritesEnabled(db,input))","!(isolatedTripCharges && process.env.FIRESTORE_EMULATOR_HOST && String(db.projectId || '').startsWith('demo-'))")
  .replace('Trip pricing persistence is restricted to the approved Production Store or isolated synthetic development.','Trip pricing persistence is restricted to isolated synthetic development.');
 assert.equal(createHash('sha256').update(bytes).digest('hex'),invoiceExtractionUpdates[file] || invoiceV4Updates[file] || tripChargeUpdates[file] || lateEntryUpdates[file] || internalStabilizationUpdates[file] || callableValidationUpdates[file] || invoiceV2Updates[file] || promotionV2Updates[file] || stabilizationProjectionUpdates[file] || paymentRecoveryUpdates[file] || pendingEditUpdates[file] || curlecSecretScopeUpdates[file] || approvedTripHotfixUpdates[file] || hash,file);
 }
});

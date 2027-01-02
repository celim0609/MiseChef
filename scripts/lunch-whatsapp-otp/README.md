# Isolated WhatsApp OTP acceptance

This is a separate loopback-only test harness, not a replacement for the approved Group Order page. Default delivery is explicitly simulated. It sends no SMS or WhatsApp message. Do not use real phone numbers in simulated mode.

Start a dedicated demo emulator (no cloud credentials required):

```sh
firebase emulators:start --only auth,firestore --project demo-misechef-lunch-whatsapp-otp --config scripts/lunch-whatsapp-otp/emulators.json
```

In another shell:

```sh
FIRESTORE_EMULATOR_HOST=127.0.0.1:8188 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9098 node scripts/lunch-whatsapp-otp/server.mjs
```

Open <http://127.0.0.1:4312/>. The current acceptance session uses the already-running Firestore emulator at `8187` instead of `8188`; the accepted application preview at `4310` is unchanged. The dedicated Auth emulator is `9098`, separate from the original preview's `9097`. Do not run the integration suite against the acceptance Auth emulator while reviewing the page: the suite deletes only that dedicated demo project's synthetic Auth users between tests.

The HMAC key is generated under ignored `.lunch-preview-data/whatsapp/otp-hmac-key`, directory `0700`, file `0600`; never print or commit it. Request counters are Firestore transactions and survive application restart with the same emulator database and key. Emulator data is disposable; this is not a cloud-durable production budget ledger. For restart continuity, use the Firebase emulator's explicit local import/export support with ignored data directories. There is no cloud endpoint or Functions export.

## Actual Meta test mode remains blocked

Do not switch modes until the account, test sender, approved Copy Code authentication template, free-test eligibility and exact recipient are verified. No billing activation or paid message is supported. The provider rejects absent/unverified/stale proof before reading a credential or sending. A generic `hello_world` message is not an acceptable substitute.

The non-secret proof example is `meta-test-proof.example.json`. An approved operator may create ignored `meta-test-proof.local.json` only from verified account evidence (not by blindly setting flags). It contains sender/account/template identifiers, timestamp, explicit recipients and zero-charge attestation; no access token. Real test mode reads only `misechef-whatsapp-test-access-token` in Secret Manager project `misechef-lunch-qa-270101-7ab4`, server-side into memory. That secret does not yet exist/has not been provisioned in this implementation. API enablement, credential placement and least-privilege access need an approved concrete setup after Meta sign-in. No credential is stored in `VITE_` variables, a browser, URL, JSON proof, Git or chat.

Once access evidence is available, `WA_PREVIEW_MODE=meta-test` selects the adapter; unverified configuration fails closed. At most three submissions per UTC day are allowed globally, with a zero paid-spend ceiling. Unknown submissions count and never automatically retry. A successful submission is not a delivery result; actual handset delivery must be independently observed. No webhook, public tunnel, template creation, business number registration/migration, billing or booking API is exposed.

## Test commands

```sh
node --test functions/lunchWhatsAppOtpPolicy.test.js tests/lunchWhatsAppHttp.test.mjs
FIRESTORE_EMULATOR_HOST=127.0.0.1:8188 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9098 node --test tests/lunchWhatsAppOtp.integration.test.mjs
```

Integration tests use unique demo Firestore namespaces and only the fixed dedicated demo Auth project. No live Firebase identities are copied or read. Native Firebase phone authentication remains the existing route when no WhatsApp attestation claim is present.

For compatible isolated recovery, restart this same candidate with `WA_PREVIEW_MODE=disabled`. This blocks new sends while retaining Firebase refresh sessions, private phone attestations and the resolver needed by existing WhatsApp customers. Do not replace Meta mode with simulated delivery as a recovery procedure. The earlier pre-WhatsApp recovery candidate does not contain this resolver and is not a reviewed rollback for a future WhatsApp activation.

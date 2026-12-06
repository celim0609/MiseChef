# Notification bell and order sound — isolated Beta candidate

## Scope

Based on live Beta `6ccdfb02d5f19feaa26bfcbfe075ebb5af16e421`, branch `fix/order-notification-visibility-sound`. Only shared notification bell presentation, existing POS audio and existing POS subscription deduplication change. No Functions, order statuses, pricing, payment, promotion eligibility, invoice code, migration contracts or release authority changes. The earlier promotion fix is excluded.

## Behavior

- Shared global/POS bell stays red with a subtle red background while unread notification documents exist. The red badge displays the actual count, including values above 99. Opening the bell does not clear it; the existing mark-read flow controls readAt.
- Scoped styling avoids global dark-mode utility overrides and preserves the independent POS light/night theme.
- Existing generated two-frequency WAV tone now lasts 0.6 seconds instead of 0.24 seconds; sample gain is 24,000 instead of 11,000. Audio element playback volume is explicitly 1 (100%). Peak PCM amplitude is 23,059 and RMS approximately 9,304; samples do not clip.
- The existing mute button remains. If autoplay was blocked, tapping the same Sound button retries within the user gesture. Rejection surfaces the existing enable-alert warning and discards stale queued sounds, rather than repeatedly attempting autoplay.
- Multiple new orders queue one sequential sound each. Muting pauses playback and clears queued sounds.
- The existing Firestore POS subscription retains observed order IDs after they leave the current query. Initial server hydration is silent; cache snapshots cannot alert, and metadata updates establish authoritative hydration even when server data matches cache. Reconnect/replay/status changes cannot replay an observed order. A refreshed/remounted subscription silently establishes a new baseline. Order filtering and statuses are unchanged.

## Focused validation

- 46 focused tests passed: shared bell, POS page, existing header/browser regression pins, and order notification audio/subscription tests.
- Behavioral tests cover initial empty cache, cached and authoritative hydration, new orders, batches, duplicate snapshots, disappearance/reappearance, status changes, fresh subscriptions, later cache/server updates, 100% playback volume, sequential queueing, mute and autoplay rejection.
- TypeScript noEmit passed.
- Vite Beta-mode build passed; existing chunk-size advisory remains.
- Browser fixture visual checks at desktop 1280px and mobile 390px: global light/dark and independent POS light/dark, unread count 125 and all-read neutral state. Dark-mode computed styles verified red icons/backgrounds. This is local visual QA, not deployed Beta acceptance.
- git diff --check passed.

## Deployment coordination

Promotion release run 47649767782 was canceled before deployment when the user reprioritized these two issues. Live Beta fingerprint remained unchanged afterward.

The Invoice V4 migration remains frozen pending its separate read-only digest investigation and reviewed controller correction. Do not deploy this candidate in parallel or alter the approved digest. No notification Beta/Production release is dispatched as part of candidate preparation. Run protected candidate CI validation, then coordinate sequencing with the migration owner. Recheck live fingerprint and integrate any subsequently deployed Beta line before release. Production requires separate approval after the exact candidate SHA and validation results are reported.

Physical loudness still depends on the kitchen device's volume and speakers. Live-device listening and deployed Beta order-delivery acceptance remain release QA steps.

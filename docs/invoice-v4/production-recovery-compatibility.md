# Production Invoice V4 compatible UI recovery

This candidate descends from release `410bfae6d2558cb24f6b32700ca8545ffa58c063` and restores the prior live Production Invoice Detail/editor presentation from `dea74e12ca2fbcbd2c7300e0898884d90a01d73f`.

It intentionally retains the release extraction/accounting engine, explicit manual-recording boundary, currency/rounding/date evidence fixes, Ready to Record status support, bidirectional no-number duplicate checks, identity aliases and server-owned metadata Rules. It is a UI recovery, not a full rollback of the retained extraction/accounting engine. A literal old server/Rules rollback would lose protections for new draft and no-number records.

The prior UI's explicit clean Record to Accounting submit is adapted to send confirmation to the retained backend. Accepted no-number snapshots are adapted to send their stored no-number mode during reasoned, verified amendments, without inserting the internal reference into the original receipt number. The prior historical/correction checkbox UI returns; clean first recording still needs only its explicit record action.

Unaccepted no-number receipts are conservatively held by the older UI unless an actual printed identifier can be supplied. No identity or date is generated. Existing accepted no-number records remain readable and correctable by authorized actors with reasons, verification, reconciliation and duplicate guards. Audits, original snapshots and existing internal references remain intact. No migration, record rewrite or deployment is performed.

POS, Set Sharing, business accounting projections, Functions entrypoints, indexes and Storage Rules remain unchanged from the current live baseline. Recovery requires its own final approval and the existing protected Production Release workflow before use.

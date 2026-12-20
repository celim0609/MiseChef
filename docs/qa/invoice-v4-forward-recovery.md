# Invoice V4 compatible forward recovery

This recovery descends from the Invoice V4 release candidate and restores the pre-simplification Invoice Detail layout from `237f0c1`. It retains the accepted History processing fixes and current financial editor, server accounting transaction, compatibility API, immutable snapshots, verification metadata, audit access and Rules.

This is a presentation recovery, not a database or financial downgrade. It deliberately keeps the V4 server implementation so invoices recorded or amended after release remain readable, protected and idempotent. No financial records are reversed, rewritten, deleted or migrated. Recorded corrections still require a reason and verification. Original attachments, ingredients and audit history remain accessible.

POS and Set Sharing remain identical to the live Production base. This candidate must pass the same protected CI and accounting/Rules integration checks. Deployment requires explicit approval of this exact recovery SHA; preparing or validating it does not authorize deployment.

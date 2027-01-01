<div align="center">
  <img src="../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# Central Media Management

## Scope and current activation state

The admin panel contains a lazy-loaded `Medienverwaltung` section in `admin.html`, implemented in `src/admin/media-management.js` with feature-local CSS. It browses the media registry through the existing Cloudflare Worker and shared media deletion workflow. This is locally implemented and tested against isolated in-memory storage; it is **not production-enabled**. No Neon migration or Worker deployment was performed.

## Authorization and private chat media

The panel is hidden from non-admin navigation after the admin profile check, and `admin.js` only imports it while the authorized `media` panel is active. UI hiding is not the security boundary: every `/admin/media*` endpoint verifies the Firebase ID token and checks `users/{uid}.role === "admin"` in the Worker. Admin list/detail/preview queries use the Worker’s service credentials to inspect indexed references, including one-to-one and group chat messages without requiring conversation membership. Ordinary users cannot use these endpoints to enumerate or preview private-chat attachments.

The browser receives media IDs, metadata, canonical application identity and bounded reference context; it never receives Neon/B2 object keys, GitHub release asset IDs, GitHub tokens or storage credentials. Preview links are HMAC-signed for five minutes and bound to the exact preview path. Responses use `no-store`, `nosniff` and a restrictive CSP; only raster images, supported videos and PDFs are inline. PDF previews are sandboxed, and other content uses attachment disposition.

## Inventory, pagination and statistics

`GET /admin/media` returns cursor-paginated records (25 by default, hard maximum 50), with allowlisted sort keys (`uploaded`, `size`, `filename`) and bounded search/source/type/uploader/provider/date/deletion filters. Reference counts use the indexed `media_references.canonical_path` lookup. The server does not download file contents to build the list or calculate stats.

When an administrator opens the page, the Worker also reads one bounded page (up to 1,000 objects) from the configured Backblaze bucket using S3 `ListObjectsV2`. `POST /admin/media/sync-b2` validates the actual upload key format `category/{asset-id}-{upload-uuid}/{sha256}.{extension}` (and the controlled legacy-migration key form), derives only the known category and canonical Portal path, and inserts metadata with conflict-safe writes. The opaque continuation token supports loading subsequent pages; no client-supplied object key or storage path is accepted. The UI now reports scanned, recognized, registered and skipped counts separately; an empty scan calls out `B2_BUCKET_NAME` and bucket-list permission, while an inventory request error is shown as an error rather than a successful empty result. Unregistered objects do not contain their original filename or uploader in B2 metadata, so they receive a generated display name and have an unknown uploader. The B2 application key must permit bucket listing as well as object reads.

`GET /admin/media/stats` computes counts and total bytes in Neon and reports image/video/other counts, source category counts, pending/retried deletion jobs and files with no known application reference. Orphan count means “no reference in the registry,” not proof that the provider’s entire bucket contains no other unregistered object.

New application uploads are routed to Backblaze B2 for every supported feature category; the admin provider filter presents B2 as the current store and Neon only as a historical provider. The previous GitHub inventory action is no longer offered in the admin UI, and both `/upload` and `/media-upload` fail closed when B2 storage is disabled instead of creating GitHub files. Existing, already-indexed legacy records remain server-managed for compatibility and are clearly historical; their source coordinates stay private to the Worker.

## Reference and deletion semantics

- **Remove one reference:** `POST /admin/media/{id}/references/remove` accepts a document path, but the Worker first proves that the path currently references the selected canonical asset, then applies the existing revision-checked Portal write and records an audit event. It does not delete the file.
- **Global deletion:** the UI shows the filename, size, source and indexed reference context and requires explicit confirmation. `DELETE /admin/media/{id}` is admin-only and requires `confirmGlobal: true`. The Worker creates/reuses the existing deletion tombstone, blocks further references/access, removes all indexed Portal references in bounded batches, and physically deletes the object from its recorded provider. A referenced asset is not silently left partially hidden; the explicit admin action represents the authorized global cascade.
- **Providers:** Neon/B2 objects are deleted using trusted `media_files` metadata. Legacy GitHub release objects use their server-recorded release asset ID; private photo-repository files use the server-recorded relative path and a freshly checked GitHub SHA. No arbitrary client path or provider key is accepted.
- **Retries:** deletion jobs persist in `media_deletion_jobs`; the existing Worker Cron retries pending jobs every 15 minutes. Admins can retry a pending job from the deleted-status filter. The result is not shown as successful while a provider failure is returned.
- **Audit:** `media_admin_audit` records the admin UID, action, media ID where applicable, canonical path, filename, source, timestamp, result and optional reason. Signed URLs and tokens are not recorded. Audit insertion is done server-side; ordinary Portal writes do not expose this table.
- **Caches:** after confirmed deletion the admin browser calls the shared cache manager to clear matching Cache API / local cached references and dispatch the media-deleted event to active same-origin viewers. Other browsers/devices cannot be synchronously recalled; the Worker’s tombstone blocks future authorized reads, but bytes already downloaded outside the app cannot be recalled.

## Required migrations and deployment order

1. Review and test `image-worker/migrations/0008_media_lifecycle.sql` on a non-production Neon branch. This provides the canonical reference index, tombstone/job workflow and reference guard.
2. Review and test `image-worker/migrations/0009_admin_media_management.sql` on that branch. It adds `legacy_media_inventory`, audit storage and indexes for browsing/sorting. It does not rewrite existing application documents or existing file bytes.
3. Review and test `image-worker/migrations/0010_chat_reports.sql`; it adds user chat reports, admin audit records and bounded cursor pagination support for reported message histories.
4. Review and test `image-worker/migrations/0011_chat_report_deletion.sql`; it preserves report audit rows after a reviewed report is deleted and allows the `report_deleted` audit action.
5. Review and test `image-worker/migrations/0012_content_reports.sql`; it adds content-report snapshots, admin audit records and bounded list indexes.
6. Validate existing document references and provider metadata on the test branch; verify admin/non-admin access and physical deletion against isolated storage.
7. Review and test `image-worker/migrations/0013_worker_rate_limits.sql` after `0012`; verify its atomic upsert against the test schema, concurrent Workers, bounded expiry cleanup, and a forced missing-table failure (`503`). It adds the `worker_rate_limit_buckets` table and expiry index without rewriting media records.
8. Apply required migrations to the intended production database only through the project’s approved migration process, then deploy the compatible Worker and its Cron configuration.
9. After deployment, verify `B2_BUCKET_NAME`, B2 S3 endpoint/region/key configuration, bucket `ListBucket` permission and inventory pagination, new image/document uploads, rate-limit environment overrides, and already-registered legacy media records before using global deletion.

This repository change does not perform steps 1–6. The production database schema, Worker deployment, real GitHub/B2 objects and production audit records remain unverified. If a local build shows B2 objects in isolated tests but the deployed Admin page is empty, confirm that the compatible Worker and migrations `0005`, `0008` and `0009` are active on the same Neon branch/bucket before diagnosing object visibility. A zero-object Worker response is distinct from a list permission/configuration error and is now displayed distinctly.

## User content reports and email notifications

Chat reports remain in their existing workflow. Blog posts, Blog comments and Gallery entries add a `Melden` action that sends only a target type/ID and optional reason to `POST /content-reports`; the Worker resolves the target from trusted Portal data and stores a bounded snapshot without private media URLs. The same lazy Admin `Meldungen` panel lists and paginates these reports, restricts detail/review/delete to server-verified admins, and retains an audit record when a reviewed report is deleted. Deleting a report never deletes the reported content.

Admin email opt-in is the `contentReports` notification preference in the existing profile notification settings. The Worker filters current admins by that preference and their existing email opt-in, then archives a `Benachrichtigung` entry with `notification_type: contentReports` in `MasterX185/huette-dangstetten-email` through the existing GitHub Contents API (`issues/*.md`); its existing workflow/script handles delivery. A disabled global email setting, absent recipients, unavailable email repository, or disabled per-admin preference does not remove the durable in-portal report. No notification email repository code or production settings were changed here.

## Known limitations

- B2 objects using the controlled key format are indexed one page (up to 1,000 keys) at a time; admins can request subsequent pages. Malformed/unrecognized keys are skipped and counted. The orphan statistic still means “no reference in the indexed registry,” not a definitive whole-bucket orphan scan until all bucket pages have been inventoried. Non-B2 objects remain browseable only through registered metadata or indexed legacy entries.
- For B2 objects discovered without registry metadata, the original filename and uploader cannot be recovered from the object key; the UI uses a generated filename and leaves uploader unknown.
- Legacy GitHub metadata without an upload date uses registry discovery time; some historical records have no owner UID.
- Reference context returns at most 100 displayed references, while the Worker uses the full indexed reference set (bounded to 10,001 per lookup/batch flow) for deletion. If an asset exceeds that safety ceiling, cleanup fails closed and remains retryable instead of declaring deletion complete.
- No browser-based authenticated admin smoke test, visual theme matrix or production transfer measurement was run. Existing theme variables are used, and the media page does not introduce a separate theme system.
- Migration state and production permissions must be checked before activation; local test doubles do not prove live Cloudflare/Neon/B2 credentials or deployment configuration.
- Content reports use the same user-generated categories currently exposed as Blog posts, comments and Gallery entries; they do not yet add report buttons to every arbitrary profile field or administrative record. The email archiver queues only; final email delivery depends on the separately maintained repository workflow and its secrets.

## Troubleshooting and security update

- The page loads its registered Neon media rows and starts one bounded Backblaze inventory page on entry. If the list is empty, inspect the visible status and Network response for `/admin/media` and `/admin/media/sync-b2`: a non-2xx response is an authentication, Worker, schema or permission failure—not an empty bucket. A successful response with `scanned: 0` means the configured bucket returned no objects; `scanned > 0` with `discovered: 0` means object keys did not match the supported format. Check `B2_BUCKET_NAME`, matching S3 endpoint/region and the application's `ListBucket` permission without exposing credentials.
- Worker CORS now requires an exact `ALLOWED_ORIGIN` match, rejects `Origin: null`, wildcard configuration, unlisted methods and unlisted request headers. No wildcard or generic `*.github.io` origin is allowed. Keep development localhost origins out of production-specific configuration.
- Reviewed content reports can be deleted in the detail view. The Worker rechecks the Firebase admin role and reviewed state; open reports cannot be deleted. Deleting the report leaves its audit row and does not delete the reported content.
- The Worker applies shared fixed-window limits to media upload (`12/min`), previews (`120/min`), deletion (`8/min`) and B2/legacy inventory (`6/min`), in addition to the general and route-category limits. Authenticated requests use verified UID; signed preview requests use Cloudflare `CF-Connecting-IP`. Defaults and `RATE_LIMIT_*` overrides are in `image-worker/src/rate-limiter.js`; migration `0013`, Neon `DATABASE_URL` and the separate Worker Secret `RATE_LIMIT_HASH_SECRET` must be active or the Worker fails closed with `503`. No live rate-limit load test was run.
- Local unit tests do not verify deployed Worker behavior, live Neon migrations, B2 keys or bucket permissions. Current environment had no B2/Neon credentials and Wrangler was unavailable; live media visibility is still unverified.
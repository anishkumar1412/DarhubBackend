# Pilot document verification

Every document a pilot uploads (profile photo, Aadhar, PAN, DGCA certificate and licence, medical certificate,
insurance) is reviewed by an admin in the admin panel (**Documents** page). The admin approves it or rejects it with a
message; the pilot is told through a push notification and uploads the document again.

## Life of a document

```
upload (registration, profile edit, or re-upload) ──► PENDING ──► APPROVED
                                                         │
                                                         └──────► REJECTED ──(pilot uploads again)──► PENDING
```

* A new or replaced file always starts as `PENDING`. This also applies to the existing profile-edit endpoint
  (`PUT /api/user/pilot-edit`), which replaces the stored file of a type.
* An admin can change a decision later (approved → rejected, rejected → approved). Every decision is kept in
  `USER_DOCUMENT_REVIEW` (who, when, message), also after the file is replaced.
* A rejection **must** carry a message of 5 to 500 characters; it is shown to the pilot in the notification and on the
  document in the app.
* An `APPROVED` document cannot be replaced by the pilot (409). The admin has to reject it first.

## Database

`USER_DOCUMENTS` gets `status` (`PENDING` / `APPROVED` / `REJECTED`, default `PENDING`), `rejection_reason`,
`reviewed_by`, `reviewed_on`; the new table `USER_DOCUMENT_REVIEW` holds the history. Two new privileges are seeded:
`documents:view` (open the Documents page) and `documents:review` (approve / reject); `super_admin` has both, the
`manager` role gets both by default.

**Apply it before deploying the backend that contains this feature**: the code reads `USER_DOCUMENTS.status` and fails
on a database without the column.

* Normal path: `npm run db:migrate` (migration `20261124000001-add-document-verification.cjs`), then `npm run db:seed`
  for the privileges.
* Without shell access (pgAdmin): run [db/sql/manual/add-document-verification.sql](../db/sql/manual/add-document-verification.sql).
  It does the same as the migration plus the privileges, and is safe to run again; running either one after the other
  is a no-op.

Every document that exists when this is applied becomes `PENDING`, so it all appears in the admin queue.

## Admin API (`/admin/documents`, admin token)

| Method and path | Permission | What it does |
|---|---|---|
| `GET /admin/documents` | `documents:view` | List. Query: `status`, `document_type`, `search` (name, mobile, e-mail), `page`, `limit` (max 100). Answers `data`, `summary` (`pending`, `approved`, `rejected`, `total`; follows the filters except `status`), `document_types`, `pagination`. Pending is oldest-first (the queue); other tabs newest-reviewed first. |
| `GET /admin/documents/:id` | `documents:view` | One document, the pilot's other documents and the review history of this document type. |
| `POST /admin/documents/:id/approve` | `documents:review` | Approve. `409 ALREADY_REVIEWED` when it already is. |
| `POST /admin/documents/:id/reject` | `documents:review` | Body `{ "reason": "..." }` (required). Sends the pilot the message. |
| `POST /admin/documents/bulk-approve` | `documents:review` | Body `{ "ids": [..] }` (max 100). Approves the ones still `PENDING`; answers `approved`, `skipped`, `failed` per id. |

## Pilot API (`/api/pilot/documents`, pilot token)

| Method and path | What it does |
|---|---|
| `GET /api/pilot/documents` | The pilot's documents with `status`, `rejection_reason`, `can_reupload`, and a `summary` (`needs_action` is true while something is rejected). |
| `POST /api/pilot/documents/:document_type/reupload` | Multipart, file field `document` (JPG, JPEG or PDF, max 5 MB; the profile photo also accepts PNG). Replaces the pilot's file of that type with a new `PENDING` one. `409` when it is already approved. |

`GET /api/user/pilot/profile?tab=documents` also returns `status` and `rejection_reason` per document.

`document_type`: 5 profile photo, 10 Aadhar, 15 PAN, 20 DGCA certificate, 25 DGCA licence, 30 medical certificate,
35 insurance.

## Notifications

| Event | Type | Recipient | Notes |
|---|---|---|---|
| Admin approves | `DOCUMENT_APPROVED` | the pilot | normal priority |
| Admin rejects | `DOCUMENT_REJECTED` | the pilot | **critical** (ignores the mute setting), carries the admin's message; the push data has `screen: "DOCUMENTS"` and `document_type` so the app can open the re-upload screen |

Both are written in the same transaction as the decision, so a decision and its notification never get out of step.

## Not covered

* The pilot app needs a Documents screen: list from `GET /api/pilot/documents`, open it from the `DOCUMENTS` push, and
  re-upload with the endpoint above.
* Documents are only reviewed, not blocking: nothing stops an unverified pilot from being assigned work. If that rule is
  wanted, check `UserDocuments` statuses in `assignWork`.

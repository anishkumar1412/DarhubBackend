import { z, text, optional, optionalText, integer } from './common.js';
import { DOCUMENT_STATUSES, DOCUMENT_TYPE_NAMES, MIN_REJECTION_LENGTH, MAX_REJECTION_LENGTH } from '../utils/documents.js';

const documentTypeIds = Object.keys(DOCUMENT_TYPE_NAMES).map(Number);

// GET /admin/documents
export const listDocumentsQuery = z.object({
  status: optional(z.enum(DOCUMENT_STATUSES, { errorMap: () => ({ message: `status must be one of ${DOCUMENT_STATUSES.join(', ')}` }) })),
  document_type: optional(integer('document_type', { min: 1 }).refine((v) => documentTypeIds.includes(v), 'document_type is not a known document type')),
  search: optionalText('search', { max: 100 }),                     // pilot name, mobile or e-mail
  page: optional(integer('page', { min: 1, max: 100000 })),
  limit: optional(integer('limit', { min: 1, max: 100 })),
});

// POST /admin/documents/:id/reject
export const rejectDocumentSchema = z.object({
  reason: text('reason', { min: MIN_REJECTION_LENGTH, max: MAX_REJECTION_LENGTH }),
});

// POST /admin/documents/bulk-approve
export const bulkApproveSchema = z.object({
  ids: z.array(integer('ids', { min: 1 })).min(1, 'ids must have at least one document').max(100, 'at most 100 documents at a time'),
});

// POST /api/pilot/documents/:document_type/reupload (params)
export const reuploadParams = z.object({
  document_type: integer('document_type', { min: 1 }).refine((v) => documentTypeIds.includes(v), 'document_type is not a known document type'),
});

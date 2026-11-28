/**
 * Admin document verification. Base: /admin/documents
 *   documents:view    list and open documents
 *   documents:review  approve / reject
 */
import express from 'express';
import { authenticateAdmin, requirePermission } from '../middleware/adminAuth.middleware.js';
import { validate } from '../middleware/validate.js';
import { idParam } from '../validation/common.js';
import { listDocumentsQuery, rejectDocumentSchema, bulkApproveSchema } from '../validation/document.schemas.js';
import { listDocuments, getDocument, approveDocument, rejectDocument, bulkApprove } from '../controllers/documentVerification.controller.js';

const documentVerificationRouter = express.Router();

documentVerificationRouter.use(authenticateAdmin);

documentVerificationRouter.get('/', requirePermission('documents:view'), validate({ query: listDocumentsQuery }), listDocuments);
documentVerificationRouter.post('/bulk-approve', requirePermission('documents:review'), validate({ body: bulkApproveSchema }), bulkApprove);
documentVerificationRouter.get('/:id', requirePermission('documents:view'), validate({ params: idParam('id', 'id') }), getDocument);
documentVerificationRouter.post('/:id/approve', requirePermission('documents:review'), validate({ params: idParam('id', 'id') }), approveDocument);
documentVerificationRouter.post('/:id/reject', requirePermission('documents:review'), validate({ params: idParam('id', 'id'), body: rejectDocumentSchema }), rejectDocument);

export default documentVerificationRouter;

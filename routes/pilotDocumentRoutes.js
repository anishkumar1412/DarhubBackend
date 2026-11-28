/**
 * The pilot's own documents. Base: /api/pilot/documents (pilot token required)
 */
import express from 'express';
import upload from '../middleware/upload.js';
import { authenticatePilot } from '../middleware/pilotAuth.middleware.js';
import { validate } from '../middleware/validate.js';
import { reuploadParams } from '../validation/document.schemas.js';
import { listMyDocuments, reuploadDocument } from '../controllers/pilotDocuments.controller.js';

const pilotDocumentRouter = express.Router();

pilotDocumentRouter.use(authenticatePilot);

pilotDocumentRouter.get('/', listMyDocuments);
pilotDocumentRouter.post('/:document_type/reupload', upload.single('document'), validate({ params: reuploadParams }), reuploadDocument);

export default pilotDocumentRouter;

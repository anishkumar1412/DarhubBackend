/**
 * The pilot's side of document verification (docs/DOCUMENT_VERIFICATION.md). The pilot is always the token's user.
 *
 *   GET  /api/pilot/documents                          my documents with their review status and rejection message
 *   POST /api/pilot/documents/:document_type/reupload  multipart, file field "document"
 *
 * A document that was REJECTED (or has not been looked at yet) can be replaced; the new file starts PENDING again.
 * An APPROVED document is verified and cannot be silently replaced: the admin has to reject it first.
 */
import db from '../models/index.js';
import { ApiError } from '../utils/apiError.js';
import { respondWithError } from '../middleware/errorHandler.js';
import { uploadToCloudinary, destroyUpload } from '../middleware/upload.js';
import { PILOT_FILES, validateImage } from '../services/profileInput.service.js';
import { DocumentStatus, DOCUMENT_TYPE_NAMES, documentTypeName } from '../utils/documents.js';
import logger from '../utils/logger.js';

const { UserDocuments } = db;

const toDto = (doc) => ({
  id: doc.id,
  document_type: doc.document_type,
  document_type_name: documentTypeName(doc.document_type),
  original_name: doc.document_original_name,
  url: doc.document_url,
  status: doc.status,
  rejection_reason: doc.status === DocumentStatus.REJECTED ? doc.rejection_reason : null,
  reviewed_on: doc.reviewed_on,
  uploaded_on: doc.created_on || doc.createdAt,
  can_reupload: doc.status !== DocumentStatus.APPROVED,
});

// ── GET /api/pilot/documents ──────────────────────────────────────
export const listMyDocuments = async (req, res) => {
  try {
    const docs = await UserDocuments.findAll({
      where: { user_id: req.pilot.id, is_active: true },
      order: [['document_type', 'ASC'], ['id', 'ASC']],
    });
    const list = docs.map(toDto);
    const count = (status) => list.filter((d) => d.status === status).length;
    return res.status(200).json({
      success: true,
      data: list,
      summary: {
        pending: count(DocumentStatus.PENDING),
        approved: count(DocumentStatus.APPROVED),
        rejected: count(DocumentStatus.REJECTED),
        needs_action: count(DocumentStatus.REJECTED) > 0,
      },
      document_types: Object.entries(DOCUMENT_TYPE_NAMES).map(([id, name]) => ({ id: Number(id), name })),
    });
  } catch (error) {
    return respondWithError(req, res, error, 'listMyDocuments');
  }
};

// ── POST /api/pilot/documents/:document_type/reupload ─────────────
export const reuploadDocument = async (req, res) => {
  let uploaded = null;
  try {
    const type = req.valid.params.document_type;
    const field = PILOT_FILES.find((f) => !f.isBank && f.docType === type);
    if (!field) throw new ApiError(400, 'document_type is not a known document type');
    if (!req.file) throw new ApiError(400, 'Choose the file to upload (form field "document").');
    validateImage(req.file, field.label, field.allowed);

    const current = await UserDocuments.findAll({ where: { user_id: req.pilot.id, document_type: type, is_active: true } });
    if (current.some((d) => d.status === DocumentStatus.APPROVED)) {
      throw new ApiError(409, `Your ${field.label} is already verified. Contact support if it has to be changed.`);
    }

    const isPdf = req.file.originalname.split('.').pop().toLowerCase() === 'pdf';
    const result = await uploadToCloudinary(req.file.buffer, 'pilots', isPdf ? 'raw' : 'auto', req.file.originalname);
    uploaded = { new_name: result.public_id, url: result.secure_url, resource_type: isPdf ? 'raw' : 'image' };

    const created = await db.sequelize.transaction(async (transaction) => {
      // Re-check under the lock: an admin may have approved the old file while the new one was uploading
      const rows = await UserDocuments.findAll({
        where: { user_id: req.pilot.id, document_type: type, is_active: true }, transaction, lock: transaction.LOCK.UPDATE,
      });
      if (rows.some((d) => d.status === DocumentStatus.APPROVED)) {
        throw new ApiError(409, `Your ${field.label} was verified a moment ago and cannot be replaced.`);
      }
      await UserDocuments.destroy({ where: { id: rows.map((d) => d.id) }, transaction });
      return UserDocuments.create({
        user_id: req.pilot.id, document_type: type,
        document_original_name: req.file.originalname, document_new_name: uploaded.new_name, document_url: uploaded.url,
        status: DocumentStatus.PENDING, is_active: true, created_by: req.pilot.id, modified_by: req.pilot.id,
      }, { transaction });
    });

    // The replaced files are no longer referenced: remove them from storage (best effort, never fails the request)
    for (const old of current) {
      if (!old.document_new_name) continue;
      const wasPdf = /\.pdf(\?|$)/i.test(old.document_original_name || '');
      destroyUpload(old.document_new_name, wasPdf ? 'raw' : 'image').catch((err) =>
        logger.warn(`Could not remove replaced document ${old.document_new_name}: ${err.message}`));
    }

    return res.status(201).json({ success: true, message: `${field.label} uploaded. It will be reviewed soon.`, data: toDto(created) });
  } catch (error) {
    if (uploaded) destroyUpload(uploaded.new_name, uploaded.resource_type).catch(() => {});
    return respondWithError(req, res, error, 'reuploadDocument');
  }
};

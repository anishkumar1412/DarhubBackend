/**
 * Admin document verification (docs/DOCUMENT_VERIFICATION.md).
 *
 *   GET  /admin/documents                list uploaded documents (filters: status, type, search) + counts per status
 *   GET  /admin/documents/:id            one document with the pilot, their other documents and the review history
 *   POST /admin/documents/:id/approve
 *   POST /admin/documents/:id/reject     { reason }   the pilot is sent the reason and uploads the document again
 *   POST /admin/documents/bulk-approve   { ids: [] }  pending documents only
 *
 * Every decision is written to USER_DOCUMENT_REVIEW together with the change, and the pilot is notified in the same
 * transaction. A decision can be reversed later (approved -> rejected and back): the history keeps every step.
 */
import { Op, fn, col, literal } from 'sequelize';
import db from '../models/index.js';
import { ApiError } from '../utils/apiError.js';
import { respondWithError } from '../middleware/errorHandler.js';
import { DocumentStatus, DOCUMENT_STATUSES, DOCUMENT_TYPE_NAMES, documentTypeName } from '../utils/documents.js';
import { onDocumentReviewed } from '../services/notificationEvents.js';
import { clampPage, clampLimit } from '../utils/pagination.js';

const { UserDocuments, UserDocumentReview, User, UserProfile, AdminProfile } = db;

const fullName = (profile) => [profile?.first_name, profile?.last_name].filter(Boolean).join(' ').trim() || null;

const isPdf = (doc) =>
  /\.pdf(\?|$)/i.test(doc.document_original_name || '') || /\.pdf(\?|$)/i.test(doc.document_url || '') || /\/raw\/upload\//.test(doc.document_url || '');

/** user_id -> { id, name, mobile, email } for a set of users, in two queries. */
const loadPilots = async (userIds, transaction = null) => {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return new Map();
  const [users, profiles] = await Promise.all([
    User.findAll({ where: { id: ids }, attributes: ['id', 'email', 'mobile_number', 'is_active'], raw: true, transaction }),
    UserProfile.findAll({ where: { user_id: ids }, attributes: ['user_id', 'first_name', 'last_name'], raw: true, transaction }),
  ]);
  const profileByUser = new Map(profiles.map((p) => [p.user_id, p]));
  return new Map(users.map((u) => [u.id, {
    id: u.id, name: fullName(profileByUser.get(u.id)), mobile: u.mobile_number || null, email: u.email || null, is_active: u.is_active !== false,
  }]));
};

/** admin user_id -> display name */
const loadReviewers = async (ids, transaction = null) => {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map();
  const rows = await AdminProfile.findAll({ where: { user_id: unique }, attributes: ['user_id', 'full_name'], raw: true, transaction });
  return new Map(rows.map((r) => [r.user_id, r.full_name]));
};

const toDto = (doc, pilot, reviewerName) => ({
  id: doc.id,
  user_id: doc.user_id,
  pilot: pilot || { id: doc.user_id, name: null, mobile: null, email: null },
  document_type: doc.document_type,
  document_type_name: documentTypeName(doc.document_type),
  original_name: doc.document_original_name,
  url: doc.document_url,
  is_pdf: isPdf(doc),
  status: doc.status,
  rejection_reason: doc.status === DocumentStatus.REJECTED ? doc.rejection_reason : null,
  reviewed_by: doc.reviewed_by,
  reviewed_by_name: reviewerName || null,
  reviewed_on: doc.reviewed_on,
  uploaded_on: doc.created_on || doc.createdAt,
});

/** Ids of pilots matching a name / mobile / e-mail search. */
const searchUserIds = async (term) => {
  const like = `%${term.replace(/[%_\\]/g, '\\$&')}%`;
  const [users, profiles] = await Promise.all([
    User.findAll({ where: { [Op.or]: [{ email: { [Op.iLike]: like } }, { mobile_number: { [Op.iLike]: like } }] }, attributes: ['id'], raw: true }),
    UserProfile.findAll({
      where: {
        [Op.or]: [
          { first_name: { [Op.iLike]: like } }, { last_name: { [Op.iLike]: like } },
          literal(`("first_name" || ' ' || COALESCE("last_name", '')) ILIKE ${db.sequelize.escape(like)}`),
        ],
      },
      attributes: ['user_id'], raw: true,
    }),
  ]);
  return [...new Set([...users.map((u) => u.id), ...profiles.map((p) => p.user_id)])];
};

// ── GET /admin/documents ──────────────────────────────────────────
export const listDocuments = async (req, res) => {
  try {
    const q = req.valid?.query || {};
    const page = clampPage(q.page);
    const limit = clampLimit(q.limit, 20, 100);

    const where = { is_active: true };
    if (q.status) where.status = q.status;
    if (q.document_type) where.document_type = q.document_type;
    if (q.search) {
      const ids = await searchUserIds(q.search);
      where.user_id = ids.length ? ids : [-1];
    }

    // Counts ignore the status filter (they are the tab badges) but follow the other filters
    const countWhere = { ...where };
    delete countWhere.status;

    const [{ rows, count }, grouped] = await Promise.all([
      UserDocuments.findAndCountAll({
        where,
        order: q.status === DocumentStatus.PENDING || !q.status
          ? [['created_on', 'ASC'], ['id', 'ASC']]                       // the queue: oldest upload first
          : [[literal('COALESCE("reviewed_on", "created_on")'), 'DESC'], ['id', 'DESC']],
        limit, offset: (page - 1) * limit, raw: true,
      }),
      UserDocuments.findAll({ where: countWhere, attributes: ['status', [fn('COUNT', col('id')), 'n']], group: ['status'], raw: true }),
    ]);

    const [pilots, reviewers] = await Promise.all([
      loadPilots(rows.map((d) => d.user_id)),
      loadReviewers(rows.map((d) => d.reviewed_by)),
    ]);

    const summary = Object.fromEntries(DOCUMENT_STATUSES.map((s) => [s.toLowerCase(), 0]));
    for (const g of grouped) if (g.status) summary[String(g.status).toLowerCase()] = Number(g.n);
    summary.total = Object.values(summary).reduce((a, b) => a + b, 0);

    return res.status(200).json({
      success: true,
      data: rows.map((d) => toDto(d, pilots.get(d.user_id), reviewers.get(d.reviewed_by))),
      summary,
      document_types: Object.entries(DOCUMENT_TYPE_NAMES).map(([id, name]) => ({ id: Number(id), name })),
      pagination: { page, limit, total: count, total_pages: Math.max(1, Math.ceil(count / limit)) },
    });
  } catch (error) {
    return respondWithError(req, res, error, 'listDocuments');
  }
};

// ── GET /admin/documents/:id ──────────────────────────────────────
export const getDocument = async (req, res) => {
  try {
    const doc = await UserDocuments.findOne({ where: { id: req.valid.params.id, is_active: true }, raw: true });
    if (!doc) throw new ApiError(404, 'Document not found');

    const [siblings, history] = await Promise.all([
      UserDocuments.findAll({ where: { user_id: doc.user_id, is_active: true }, order: [['document_type', 'ASC'], ['id', 'ASC']], raw: true }),
      UserDocumentReview.findAll({ where: { user_id: doc.user_id, document_type: doc.document_type }, order: [['id', 'DESC']], limit: 50, raw: true }),
    ]);
    const [pilots, reviewers] = await Promise.all([
      loadPilots([doc.user_id]),
      loadReviewers([doc.reviewed_by, ...siblings.map((s) => s.reviewed_by), ...history.map((h) => h.reviewed_by)]),
    ]);
    const pilot = pilots.get(doc.user_id);

    return res.status(200).json({
      success: true,
      data: {
        ...toDto(doc, pilot, reviewers.get(doc.reviewed_by)),
        pilot_documents: siblings.map((s) => toDto(s, pilot, reviewers.get(s.reviewed_by))),
        history: history.map((h) => ({
          id: h.id, document_id: h.document_id, action: h.action, reason: h.reason,
          reviewed_by: h.reviewed_by, reviewed_by_name: reviewers.get(h.reviewed_by) || null, at: h.created_on,
        })),
      },
    });
  } catch (error) {
    return respondWithError(req, res, error, 'getDocument');
  }
};

/**
 * Applies one decision inside the caller's transaction: lock the row, change it, write the history, notify.
 * Returns the updated row, or null when it is already in that state (nothing was written).
 */
const applyDecision = async ({ id, approved, reason = null, adminId, transaction }) => {
  const doc = await UserDocuments.findOne({ where: { id, is_active: true }, transaction, lock: transaction.LOCK.UPDATE });
  if (!doc) throw new ApiError(404, 'Document not found');

  const status = approved ? DocumentStatus.APPROVED : DocumentStatus.REJECTED;
  // Same decision again (double click, two admins at once): nothing to do. A rejection may be re-sent with a new
  // message, so only an identical rejection counts as a repeat.
  if (doc.status === status && (approved || (doc.rejection_reason || '') === reason)) return null;

  const now = new Date();
  await doc.update({
    status, rejection_reason: approved ? null : reason,
    reviewed_by: adminId, reviewed_on: now, modified_by: adminId, modified_on: now,
  }, { transaction });

  const review = await UserDocumentReview.create({
    document_id: doc.id, user_id: doc.user_id, document_type: doc.document_type, document_url: doc.document_url,
    action: status, reason: approved ? null : reason, reviewed_by: adminId,
  }, { transaction });

  await onDocumentReviewed({ document: doc, approved, reason, reviewId: review.id, transaction });
  return doc;
};

const reviewOne = (approved) => async (req, res) => {
  try {
    const reason = approved ? null : req.valid.body.reason;
    const doc = await db.sequelize.transaction((transaction) =>
      applyDecision({ id: req.valid.params.id, approved, reason, adminId: req.admin.id, transaction }));

    if (!doc) {
      return res.status(409).json({
        success: false,
        code: 'ALREADY_REVIEWED',
        message: approved ? 'This document is already approved.' : 'This document is already rejected with the same message.',
      });
    }
    const [pilots, reviewers] = await Promise.all([loadPilots([doc.user_id]), loadReviewers([doc.reviewed_by])]);
    return res.status(200).json({
      success: true,
      message: approved ? 'Document approved.' : 'Document rejected. The pilot has been notified.',
      data: toDto(doc.get({ plain: true }), pilots.get(doc.user_id), reviewers.get(doc.reviewed_by)),
    });
  } catch (error) {
    return respondWithError(req, res, error, approved ? 'approveDocument' : 'rejectDocument');
  }
};

export const approveDocument = reviewOne(true);
export const rejectDocument = reviewOne(false);

// ── POST /admin/documents/bulk-approve ────────────────────────────
// Only documents that are still PENDING are approved, each in its own transaction: one missing or already-reviewed
// id never blocks the others. The answer lists what happened to every id.
export const bulkApprove = async (req, res) => {
  try {
    const ids = [...new Set(req.valid.body.ids)];
    const results = { approved: [], skipped: [], failed: [] };

    for (const id of ids) {
      try {
        const done = await db.sequelize.transaction(async (transaction) => {
          const doc = await UserDocuments.findOne({ where: { id, is_active: true }, attributes: ['status'], transaction });
          if (!doc || doc.status !== DocumentStatus.PENDING) return false;
          return Boolean(await applyDecision({ id, approved: true, adminId: req.admin.id, transaction }));
        });
        (done ? results.approved : results.skipped).push(id);
      } catch (err) {
        results.failed.push({ id, message: err.message });
      }
    }

    return res.status(200).json({
      success: true,
      message: `${results.approved.length} document(s) approved${results.skipped.length ? `, ${results.skipped.length} skipped (not pending)` : ''}.`,
      data: results,
    });
  } catch (error) {
    return respondWithError(req, res, error, 'bulkApproveDocuments');
  }
};

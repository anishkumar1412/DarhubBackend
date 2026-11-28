import { DataTypes } from 'sequelize';

/**
 * One row per review decision on a pilot document: who approved or rejected it, when, and the message sent.
 * Kept when the document itself is replaced (no foreign key on document_id), so the history of a pilot's KYC
 * survives re-uploads.
 */
const UserDocumentReview = (sequelize) => sequelize.define('UserDocumentReview', {
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  document_id: { type: DataTypes.INTEGER, allowNull: true },
  user_id: { type: DataTypes.INTEGER, allowNull: false },
  document_type: { type: DataTypes.INTEGER, allowNull: false },
  document_url: { type: DataTypes.STRING, allowNull: true },
  action: { type: DataTypes.STRING(20), allowNull: false },          // APPROVED | REJECTED
  reason: { type: DataTypes.TEXT, allowNull: true },
  reviewed_by: { type: DataTypes.INTEGER, allowNull: true },
  created_on: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
}, {
  tableName: 'USER_DOCUMENT_REVIEW',
  timestamps: false,
});

export default UserDocumentReview;

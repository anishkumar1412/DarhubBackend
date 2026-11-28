import { DataTypes } from 'sequelize';
import AuditFields from './auditFields.js';

const UserDocuments = (sequelize, DataTypes) => sequelize.define('UserDocuments', {
  user_id: DataTypes.INTEGER,
  document_type: DataTypes.INTEGER,
  document_original_name: DataTypes.STRING,
  document_new_name: DataTypes.STRING,
  document_url: DataTypes.STRING,
  // Admin review (docs/DOCUMENT_VERIFICATION.md). A new or re-uploaded file always starts PENDING.
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'PENDING' },
  rejection_reason: { type: DataTypes.TEXT, allowNull: true },
  reviewed_by: { type: DataTypes.INTEGER, allowNull: true },
  reviewed_on: { type: DataTypes.DATE, allowNull: true },
  ...AuditFields,
}, {
  tableName: 'USER_DOCUMENTS',
});

export default UserDocuments;

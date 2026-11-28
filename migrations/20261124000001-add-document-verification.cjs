'use strict';
/**
 * Pilot document verification (docs/DOCUMENT_VERIFICATION.md):
 *  - USER_DOCUMENTS gets the review state: status (PENDING | APPROVED | REJECTED), the rejection message, who
 *    reviewed it and when. Every document that exists today starts as PENDING, so the admin panel's queue holds
 *    everything not yet looked at.
 *  - USER_DOCUMENT_REVIEW keeps one row per approve / reject decision, also after the document is replaced.
 *
 * Re-runnable: columns, the table and the indexes are only added when missing.
 */
const Sequelize = require('sequelize');
const { ensureTables, dropTables } = require('./helpers/schema.cjs');

const REVIEW_COLUMNS = [
  ['USER_DOCUMENTS', {
    status: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'PENDING' },
    rejection_reason: { type: Sequelize.TEXT, allowNull: true },
    reviewed_by: { type: Sequelize.INTEGER, allowNull: true },
    reviewed_on: { type: Sequelize.DATE, allowNull: true },
  }, [
    [['status', 'is_active'], { name: 'user_documents_status_idx' }],
    [['user_id', 'document_type'], { name: 'user_documents_user_type_idx' }],
  ]],
];

const REVIEW_TABLE = [
  ['USER_DOCUMENT_REVIEW', {
    id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
    document_id: { type: Sequelize.INTEGER, allowNull: true },
    user_id: { type: Sequelize.INTEGER, allowNull: false },
    document_type: { type: Sequelize.INTEGER, allowNull: false },
    document_url: { type: Sequelize.STRING, allowNull: true },
    action: { type: Sequelize.STRING(20), allowNull: false },
    reason: { type: Sequelize.TEXT, allowNull: true },
    reviewed_by: { type: Sequelize.INTEGER, allowNull: true },
    created_on: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.NOW },
  }, [
    [['user_id', 'document_type'], { name: 'user_document_review_user_type_idx' }],
    [['document_id'], { name: 'user_document_review_document_idx' }],
  ]],
];

module.exports = {
  async up(queryInterface) {
    await ensureTables(queryInterface, REVIEW_COLUMNS);
    await ensureTables(queryInterface, REVIEW_TABLE);
    // Rows that predate the column must not be left NULL (ensureTables adds the column with its default; this
    // covers a database where it was added by hand as nullable)
    await queryInterface.sequelize.query(`UPDATE "USER_DOCUMENTS" SET status = 'PENDING' WHERE status IS NULL`);
  },

  async down(queryInterface) {
    await dropTables(queryInterface, REVIEW_TABLE);
    for (const index of ['user_documents_status_idx', 'user_documents_user_type_idx']) {
      await queryInterface.sequelize.query(`DROP INDEX IF EXISTS "${index}"`);
    }
    for (const column of ['status', 'rejection_reason', 'reviewed_by', 'reviewed_on']) {
      await queryInterface.removeColumn('USER_DOCUMENTS', column).catch(() => {});
    }
  },
};

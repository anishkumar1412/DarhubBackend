import test from 'node:test';
import assert from 'node:assert/strict';
import { listDocumentsQuery, rejectDocumentSchema, bulkApproveSchema, reuploadParams } from '../validation/document.schemas.js';
import { renderNotification } from '../services/notificationTemplates.js';
import { documentTypeName, DOCUMENT_TYPE_NAMES, MAX_REJECTION_LENGTH } from '../utils/documents.js';

test('a rejection needs a real message: 5 to 500 characters, trimmed', () => {
  assert.equal(rejectDocumentSchema.safeParse({}).success, false);
  assert.equal(rejectDocumentSchema.safeParse({ reason: '   ' }).success, false);
  assert.equal(rejectDocumentSchema.safeParse({ reason: 'bad' }).success, false);
  assert.equal(rejectDocumentSchema.safeParse({ reason: 'x'.repeat(MAX_REJECTION_LENGTH + 1) }).success, false);
  assert.equal(rejectDocumentSchema.parse({ reason: '  Photo is blurry  ' }).reason, 'Photo is blurry');
});

test('list filters: known status and type only, page size capped', () => {
  assert.equal(listDocumentsQuery.safeParse({ status: 'PENDING', document_type: '10', page: '2', limit: '50' }).success, true);
  assert.equal(listDocumentsQuery.safeParse({ status: 'DONE' }).success, false);
  assert.equal(listDocumentsQuery.safeParse({ document_type: '999' }).success, false);
  assert.equal(listDocumentsQuery.safeParse({ limit: '1000' }).success, false);
  assert.deepEqual(JSON.parse(JSON.stringify(listDocumentsQuery.parse({ status: '', search: '' }))), {});   // blank = not sent
});

test('bulk approve: 1 to 100 numeric ids', () => {
  assert.equal(bulkApproveSchema.safeParse({ ids: [] }).success, false);
  assert.equal(bulkApproveSchema.safeParse({ ids: ['a'] }).success, false);
  assert.equal(bulkApproveSchema.safeParse({ ids: Array.from({ length: 101 }, (_, i) => i + 1) }).success, false);
  assert.deepEqual(bulkApproveSchema.parse({ ids: ['1', 2] }).ids, [1, 2]);
});

test('re-upload only for known document types', () => {
  assert.equal(reuploadParams.parse({ document_type: '15' }).document_type, 15);
  assert.equal(reuploadParams.safeParse({ document_type: '99' }).success, false);
});

test('the pilot is told what happened to a document, in English and Hindi, rejections with the admin message', () => {
  const vars = { document_name: documentTypeName(10), document_type_id: 10, reason: 'The scan is cut off.' };
  for (const language of ['en', 'hi']) {
    const approved = renderNotification('DOCUMENT_APPROVED', vars, language);
    const rejected = renderNotification('DOCUMENT_REJECTED', vars, language);
    assert.equal(approved.critical, false);
    assert.equal(rejected.critical, true);                 // the pilot must act: a muted category must not hide it
    assert.ok(rejected.body.includes('The scan is cut off.'), language);
    assert.equal(rejected.data.screen, 'DOCUMENTS');
    assert.equal(rejected.data.document_type, 10);
  }
  assert.ok(renderNotification('DOCUMENT_REJECTED', vars, 'en').body.includes('Aadhar Card'));
});

test('every document type has a readable name', () => {
  for (const id of Object.keys(DOCUMENT_TYPE_NAMES)) assert.ok(documentTypeName(Number(id)).length > 2);
  assert.equal(documentTypeName(12345), 'Document');
});

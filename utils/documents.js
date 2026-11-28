/** Pilot document types (USER_DOCUMENTS.document_type) and the review states a document moves through. */
export const DOCUMENT_TYPE_NAMES = Object.freeze({
  5: 'Profile Photo',
  10: 'Aadhar Card',
  15: 'PAN Card',
  20: 'DGCA Pilot Certificate',
  25: 'DGCA License',
  30: 'Medical Certificate',
  35: 'Insurance Document',
});

export const DocumentStatus = Object.freeze({ PENDING: 'PENDING', APPROVED: 'APPROVED', REJECTED: 'REJECTED' });
export const DOCUMENT_STATUSES = Object.values(DocumentStatus);

export const documentTypeName = (type) => DOCUMENT_TYPE_NAMES[type] || 'Document';

/** Shortest rejection note an admin may send: a one-word "bad" tells the pilot nothing. */
export const MIN_REJECTION_LENGTH = 5;
export const MAX_REJECTION_LENGTH = 500;

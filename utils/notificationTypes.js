export const NotificationCategory = Object.freeze({ BOOKING: 'booking', WORK: 'work', SYSTEM: 'system' });

export const NotificationType = Object.freeze({
  // farmer
  BOOKING_CONFIRMED: 'BOOKING_CONFIRMED',
  PILOT_ASSIGNED: 'PILOT_ASSIGNED',
  BOOKING_ACCEPTED: 'BOOKING_ACCEPTED',
  JOB_STARTED: 'JOB_STARTED',
  DAY_COMPLETED: 'DAY_COMPLETED',
  JOB_COMPLETED: 'JOB_COMPLETED',
  BOOKING_CANCELLED: 'BOOKING_CANCELLED',
  // pilot
  WORK_ASSIGNED: 'WORK_ASSIGNED',
  WORK_TODAY: 'WORK_TODAY',
  WORK_CANCELLED: 'WORK_CANCELLED',
  WORK_SCHEDULE_CHANGED: 'WORK_SCHEDULE_CHANGED',
  WORK_UNASSIGNED: 'WORK_UNASSIGNED',
  // pilot: document verification (admin approves or rejects an uploaded document)
  DOCUMENT_APPROVED: 'DOCUMENT_APPROVED',
  DOCUMENT_REJECTED: 'DOCUMENT_REJECTED',
  // anyone (admin test / announcements)
  ADMIN_MESSAGE: 'ADMIN_MESSAGE',
});

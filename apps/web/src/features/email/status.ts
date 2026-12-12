export const EMAIL_STATUS = { queued: 'Waiting', sending: 'Sending', sent: 'Accepted by mail server', failed: 'Failed' } as const;
export type EmailStatus = keyof typeof EMAIL_STATUS;
export const emailTone = (status: EmailStatus) => (status === 'failed' ? 'bad' : status === 'sent' ? 'good' : 'wait');

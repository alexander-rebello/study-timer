import nodemailer from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send: (message: MailMessage) => Promise<void>;
}

export function createSmtpMailer(smtpUrl: string, from: string): Mailer {
  const transport = nodemailer.createTransport(smtpUrl);
  return {
    async send(message: MailMessage): Promise<void> {
      await transport.sendMail({ from, ...message });
    },
  };
}

/** Development mailer: prints messages instead of sending them. */
export const consoleMailer: Mailer = {
  send(message) {
    console.log(`[mail] to=${message.to} subject=${message.subject}\n${message.text}`);
    return Promise.resolve();
  },
};

// Sends an email with a code. Secrets it needs: MAIL_USER and MAIL_PASSWORD, for example a Gmail address and its app password. See README.md.
import nodemailer from 'npm:nodemailer@9';
import { Problem } from './server.ts';

const from = Deno.env.get('MAIL_USER');
const pass = Deno.env.get('MAIL_PASSWORD')?.replace(/\s/g, ''); // Google shows an app password with spaces

export function needMail() {
  if (!from || !pass) throw new Problem('Emails are not set up yet. Try again later');
}

/** `use` says what the code is for, like "to confirm your student email". */
export async function sendCode(to: string, code: string, use: string) {
  const port = Number(Deno.env.get('MAIL_PORT') ?? 465); // Supabase blocks 25 and 587
  const mail = nodemailer.createTransport({
    host: Deno.env.get('MAIL_HOST') ?? 'smtp.gmail.com', port, secure: port === 465, requireTLS: port !== 465,
    auth: { user: from, pass }, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000,
  });
  await mail.sendMail({
    from: { name: 'Laundry Express', address: Deno.env.get('MAIL_FROM') ?? from },
    to,
    subject: `${code} is your Laundry Express code`,
    text: `Your Laundry Express code is ${code}\n\nType it in the app ${use}. It works for 15 minutes.\n\nDid you not ask for this? Then ignore this email. Never give the code to anyone.`,
  });
}

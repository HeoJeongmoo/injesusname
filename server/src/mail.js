// 메일 보내기 (nodemailer + SMTP)
import nodemailer from 'nodemailer';
import { config } from './config.js';

export const smtpConfigured = () => !!config.smtp.host;

// 'smtp': 실제 발송 / 'log': localhost 에서 서버 로그에만 찍음 / 'off': 사용 불가
export const mailMode = () => (smtpConfigured() ? 'smtp' : config.isLocal ? 'log' : 'off');

let transport;

export async function sendMail({ to, subject, text, html }) {
  const mode = mailMode();
  if (mode === 'off') throw new Error('SMTP 가 설정되지 않았습니다.');
  if (mode === 'log') {
    console.log(`\n[mail] (개발용) SMTP 가 없어서 실제로 보내지 않고 여기에 적어요.\n받는 사람: ${to}\n제목: ${subject}\n${text}\n`);
    return;
  }
  transport ??= nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });
  await transport.sendMail({ from: config.smtp.from || config.smtp.user, to, subject, text, html });
}

export const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

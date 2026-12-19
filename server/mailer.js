'use strict';

// Envio de e-mail do sistema (hoje: recuperação de senha).
// Configuração por variáveis de ambiente no servidor (Render), nunca no código:
//   Opção 1 — Resend (API): RESEND_API_KEY + EMAIL_FROM (ex.: "Checklist <nao-responda@seudominio.com.br>")
//   Opção 2 — SMTP: SMTP_HOST, SMTP_PORT (587 ou 465), SMTP_USER, SMTP_PASS
//                   e, se quiser, EMAIL_FROM diferente do usuário.
// Sem nenhuma das duas, `configured` fica false e a tela de entrada avisa que a
// recuperação por e-mail ainda não está ativada (não finge que enviou).

function createMailer(env = process.env) {
  const from = String(env.EMAIL_FROM || env.SMTP_USER || '').trim();

  if (env.RESEND_API_KEY && from) {
    return {
      configured: true,
      kind: 'resend',
      async send({ to, subject, text, html }) {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.RESEND_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ from, to: [to], subject, text, html }),
        });
        if (!res.ok) {
          const detail = await res.text().catch(() => '');
          throw new Error(`Resend recusou o envio (${res.status}): ${detail.slice(0, 200)}`);
        }
      },
    };
  }

  if (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS) {
    // Carrega só quando o SMTP está configurado
    const nodemailer = require('nodemailer');
    const port = Number(env.SMTP_PORT) || 587;
    const transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port,
      secure: port === 465, // 465 = SSL direto; 587 = STARTTLS
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    });
    return {
      configured: true,
      kind: 'smtp',
      async send({ to, subject, text, html }) {
        await transport.sendMail({ from: from || env.SMTP_USER, to, subject, text, html });
      },
    };
  }

  return {
    configured: false,
    kind: 'none',
    async send() {
      throw new Error('Envio de e-mail não configurado no servidor');
    },
  };
}

module.exports = { createMailer };

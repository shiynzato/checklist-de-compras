'use strict';

// Envio de WhatsApp do sistema (hoje: código de recuperação de senha), pela
// API oficial da Meta (WhatsApp Cloud API).
// Configuração por variáveis de ambiente no servidor (Render), nunca no código:
//   WHATSAPP_TOKEN           token de acesso do app da Meta (obrigatório)
//   WHATSAPP_PHONE_NUMBER_ID ID do número remetente na Meta (obrigatório)
//   WHATSAPP_TEMPLATE_NAME   nome do modelo de autenticação aprovado (opcional)
// Com modelo (template de autenticação da Meta): o código vai como parâmetro
// do corpo e do botão de copiar código (OTP). Sem modelo: mensagem de texto
// comum com o código — só funciona dentro da janela de atendimento de 24h
// aberta pelo cliente ou com o número de teste da Meta.
// Sem token ou sem ID do número, `configured` fica false e a tela de entrada
// avisa que a recuperação por WhatsApp ainda não está ativada (não finge).

const GRAPH_VERSION = 'v21.0';

function createWhatsAppSender(env = process.env) {
  const token = String(env.WHATSAPP_TOKEN || '').trim();
  const phoneNumberId = String(env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const templateName = String(env.WHATSAPP_TEMPLATE_NAME || '').trim();

  if (token && phoneNumberId) {
    return {
      configured: true,
      kind: 'whatsapp-cloud',
      async sendCode({ to, code }) {
        const body = templateName
          ? {
              messaging_product: 'whatsapp',
              to,
              type: 'template',
              template: {
                name: templateName,
                language: { code: 'pt_BR' },
                components: [
                  { type: 'body', parameters: [{ type: 'text', text: String(code) }] },
                  {
                    type: 'button',
                    sub_type: 'url',
                    index: '0',
                    parameters: [{ type: 'text', text: String(code) }],
                  },
                ],
              },
            }
          : {
              messaging_product: 'whatsapp',
              to,
              type: 'text',
              text: {
                body:
                  `Seu código para redefinir a senha do Checklist de Compras é: ${code}\n` +
                  'Ele vale por 10 minutos e só pode ser usado uma vez. ' +
                  'Se não foi você que pediu, ignore esta mensagem: sua senha continua a mesma.',
              },
            };
        const authValue = ['Bearer', token].join(' ');
        const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/messages`, {
          method: 'POST',
          headers: {
            Authorization: authValue,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          const detail = await res.text().catch(() => '');
          throw new Error(`WhatsApp recusou o envio (${res.status}): ${detail.slice(0, 200)}`);
        }
      },
    };
  }

  return {
    configured: false,
    kind: 'none',
    async sendCode() {
      throw new Error('Envio por WhatsApp não configurado no servidor');
    },
  };
}

module.exports = { createWhatsAppSender };

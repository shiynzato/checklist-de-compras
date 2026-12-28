'use strict';

// Recuperação de senha ("Esqueci minha senha" na tela de entrada), dois canais:
// - E-mail: a pessoa informa a empresa e o usuário ou e-mail cadastrado; se a
//   conta existir, estiver ativa e tiver e-mail, enviamos um link com token
//   de uso único, válido por 30 minutos. O banco guarda só o hash do token.
// - WhatsApp: a pessoa informa a empresa e o usuário ou o celular cadastrado;
//   enviamos um código de 6 dígitos, válido por 10 minutos, com no máximo 5
//   tentativas. O banco guarda só o hash do código (coluna channel marca o canal).
// - A resposta é sempre a mesma, exista a conta ou não (não revela cadastro).
// - Ao redefinir, todas as sessões abertas da pessoa são encerradas.
// - Sem o canal configurado no servidor (ver mailer.js / whatsapp.js), nada é
//   enviado e a tela avisa que a recuperação ainda não está ativada.
const crypto = require('crypto');
const { hashPassword, verifyPassword, newToken, tokenHash } = require('./auth');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RESET_MINUTES = 30;
const GENERIC_MESSAGE =
  'Se houver uma conta com esses dados e e-mail cadastrado, enviamos um link para redefinir a senha. Confira sua caixa de entrada e também o spam.';
const CODE_MINUTES = 10;
const MAX_CODE_ATTEMPTS = 5;
const GENERIC_MESSAGE_WHATSAPP =
  'Se houver uma conta com esses dados e WhatsApp cadastrado, enviamos um código de 6 dígitos no WhatsApp para redefinir a senha. Confira suas conversas.';

// Normaliza telefone brasileiro para o formato da Cloud API (só dígitos, com
// código do país): 10–11 dígitos (DDD + número) ganham o 55 na frente; 12–13
// dígitos já vêm com o país e ficam como estão; qualquer outro tamanho não é
// telefone válido (retorna '').
function normalizePhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  if (digits.length === 12 || digits.length === 13) return digits;
  return '';
}

function httpErr(status, msg) { const e = new Error(msg); e.status = status; return e; }

// Normaliza e valida e-mail (vazio é permitido = sem e-mail de recuperação)
function cleanEmail(value) {
  const email = String(value || '').trim().toLowerCase().slice(0, 160);
  if (email && !EMAIL_RE.test(email)) throw httpErr(400, 'E-mail inválido. Confira e tente de novo.');
  return email;
}

// Proteção contra pedidos repetidos (por endereço + empresa + identificador)
const MAX_REQUESTS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const requests = new Map();
function tooMany(key) {
  const now = Date.now();
  const r = requests.get(key);
  if (!r || now > r.until) {
    requests.set(key, { count: 1, until: now + WINDOW_MS });
    return false;
  }
  r.count += 1;
  return r.count > MAX_REQUESTS;
}

// Endereço público do app para montar o link do e-mail.
// APP_URL manda; sem ela, usa o domínio oficial (não confia no cabeçalho Host,
// para ninguém forjar link de recuperação apontando para outro site).
function appBaseUrl(req) {
  if (process.env.APP_URL) return String(process.env.APP_URL).replace(/\/+$/, '');
  const host = String(req.get('host') || '');
  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return `${req.protocol}://${host}`;
  return 'https://checklist-compras.onrender.com';
}

function resetEmail({ name, link }) {
  const subject = 'Redefinir sua senha — Checklist de Compras';
  const text = [
    `Olá, ${name}.`,
    '',
    'Você pediu para redefinir a senha do Checklist de Compras.',
    'Toque no link abaixo para criar uma senha nova:',
    link,
    '',
    `O link vale por ${RESET_MINUTES} minutos e só pode ser usado uma vez.`,
    'Se não foi você que pediu, ignore este e-mail: sua senha continua a mesma.',
  ].join('\n');
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;color:#333;max-width:520px;margin:0 auto;padding:24px">
      <h2 style="color:#e65100;margin:0 0 12px">Checklist de Compras</h2>
      <p>Olá, ${name}.</p>
      <p>Você pediu para redefinir a sua senha. Toque no botão abaixo para criar uma senha nova:</p>
      <p style="text-align:center;margin:24px 0">
        <a href="${link}" style="background:#f57c00;color:#fff;text-decoration:none;font-weight:bold;padding:14px 28px;border-radius:10px;display:inline-block">Criar senha nova</a>
      </p>
      <p>O link vale por ${RESET_MINUTES} minutos e só pode ser usado uma vez.</p>
      <p style="color:#777;font-size:14px">Se não foi você que pediu, ignore este e-mail: sua senha continua a mesma.<br>
      Se o botão não funcionar, copie este endereço: ${link}</p>
    </div>`;
  return { subject, text, html };
}

function registerSenhaRoutes(app, { pool, auth, audit, mailer, whatsapp }) {
  const wa = whatsapp || { configured: false, kind: 'none' };
  // Pedir o link de recuperação (público; resposta sempre genérica)
  app.post('/api/forgot-password', async (req, res) => {
    const company = String(req.body.company || '').trim().toLowerCase();
    const identifier = String(req.body.identifier || '').trim().toLowerCase().slice(0, 160);
    if (!identifier) throw httpErr(400, 'Informe seu usuário ou o e-mail cadastrado');
    if (tooMany(`${req.ip}|${company}|${identifier}`)) {
      throw httpErr(429, 'Muitos pedidos seguidos. Aguarde 15 minutos e tente de novo.');
    }
    // Sem e-mail configurado no servidor não há o que enviar; a tela já avisa
    // isso antes (flag em /api/companies). Aqui, resposta genérica do mesmo jeito.
    if (mailer.configured) {
      const byEmail = identifier.includes('@');
      const { rows } = await pool.query(
        `SELECT u.id, u.company_id, u.username, u.name, u.email, u.active,
                c.active AS company_active, c.name AS company_name
           FROM users u
           LEFT JOIN companies c ON c.id = u.company_id
          WHERE ${byEmail ? 'lower(u.email) = $1' : 'u.username = $1'}${company ? ' AND c.slug = $2' : ''}`,
        company ? [identifier, company] : [identifier]
      );
      const candidates = rows.filter(
        (r) => r.active && r.email && (!r.company_id || r.company_active)
      );
      // Só envia se houver exatamente uma conta (sem empresa escolhida, usuário
      // repetido em duas empresas não recebe link de nenhuma das duas)
      if (candidates.length === 1) {
        const u = candidates[0];
        const token = newToken();
        await pool.query(
          'UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL',
          [u.id]
        );
        await pool.query(
          'INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1,$2,$3)',
          [tokenHash(token), u.id, new Date(Date.now() + RESET_MINUTES * 60 * 1000)]
        );
        const link = `${appBaseUrl(req)}/?redefinir=${encodeURIComponent(token)}`;
        try {
          await mailer.send({ to: u.email, ...resetEmail({ name: u.name, link }) });
          await audit(
            { id: u.id, companyId: u.company_id, username: u.username },
            'senha_recuperacao_solicitada',
            'Link de recuperação enviado por e-mail'
          );
        } catch (err) {
          // Falha de envio não pode revelar que a conta existe: registra no
          // servidor e mantém a resposta genérica
          console.error('[senha] falha ao enviar e-mail de recuperação:', err.message);
          await pool.query('DELETE FROM password_resets WHERE token_hash = $1', [tokenHash(token)]);
        }
      }
    }
    res.json({ ok: true, message: GENERIC_MESSAGE });
  });

  // Criar a senha nova com o token do link (público; token de uso único)
  app.post('/api/reset-password', async (req, res) => {
    const token = String(req.body.token || '').trim();
    const next = String(req.body.new || '');
    if (!token) throw httpErr(400, 'Link inválido. Peça um novo em "Esqueci minha senha".');
    if (next.length < 6) throw httpErr(400, 'A nova senha precisa ter pelo menos 6 caracteres');
    // Marca como usado na mesma operação que confere validade (uso único de verdade)
    const { rows } = await pool.query(
      `UPDATE password_resets SET used_at = now()
        WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
        RETURNING user_id`,
      [tokenHash(token)]
    );
    if (!rows[0]) {
      throw httpErr(400, 'Este link já foi usado ou venceu (vale 30 minutos). Peça um novo em "Esqueci minha senha".');
    }
    const userId = rows[0].user_id;
    const { rows: users } = await pool.query(
      'SELECT id, company_id, username, active FROM users WHERE id = $1',
      [userId]
    );
    const u = users[0];
    if (!u || !u.active) throw httpErr(400, 'Conta desativada. Procure o administrador.');
    await pool.query('UPDATE users SET password_hash = $1, must_change_password = FALSE WHERE id = $2', [hashPassword(next), userId]);
    // Encerra todas as sessões abertas: quem estava dentro precisa entrar de novo
    await pool.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
    await audit(
      { id: u.id, companyId: u.company_id, username: u.username },
      'senha_redefinida_email',
      'Senha redefinida pelo link enviado por e-mail'
    );
    res.json({ ok: true });
  });

  // Localiza a conta da recuperação por WhatsApp: pelo usuário ou pelo celular
  // cadastrado (comparado já normalizado). Só vale conta ativa, com celular
  // válido e empresa ativa; sem empresa escolhida, celular/usuário repetido em
  // duas empresas não resolve para nenhuma (a lista precisa ter exatamente 1).
  async function findWhatsCandidates(company, identifier) {
    const { rows } = await pool.query(
      `SELECT u.id, u.company_id, u.username, u.name, u.phone, u.active,
              c.active AS company_active, c.name AS company_name
         FROM users u
         LEFT JOIN companies c ON c.id = u.company_id
        WHERE (u.username = $1 OR u.phone <> '')${company ? ' AND c.slug = $2' : ''}`,
      company ? [identifier, company] : [identifier]
    );
    const phoneId = normalizePhone(identifier);
    return rows.filter(
      (r) =>
        r.active &&
        (!r.company_id || r.company_active) &&
        normalizePhone(r.phone) &&
        (r.username === identifier || (!!phoneId && normalizePhone(r.phone) === phoneId))
    );
  }

  // Pedir o código de recuperação no WhatsApp (público; resposta sempre genérica)
  app.post('/api/forgot-whatsapp', async (req, res) => {
    const company = String(req.body.company || '').trim().toLowerCase();
    const identifier = String(req.body.identifier || '').trim().toLowerCase().slice(0, 160);
    if (!identifier) throw httpErr(400, 'Informe seu usuário ou o celular cadastrado');
    if (tooMany(`whats|${req.ip}|${company}|${identifier}`)) {
      throw httpErr(429, 'Muitos pedidos seguidos. Aguarde 15 minutos e tente de novo.');
    }
    // Sem WhatsApp configurado no servidor não há o que enviar; a tela já avisa
    // isso antes (flag em /api/companies). Aqui, resposta genérica do mesmo jeito.
    if (wa.configured) {
      const candidates = await findWhatsCandidates(company, identifier);
      // Só envia se houver exatamente uma conta (mesma regra do e-mail)
      if (candidates.length === 1) {
        const u = candidates[0];
        const code = String(crypto.randomInt(100000, 1000000));
        await pool.query(
          'UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL',
          [u.id]
        );
        await pool.query(
          `INSERT INTO password_resets (token_hash, user_id, expires_at, channel)
           VALUES ($1,$2,$3,'whatsapp')`,
          [tokenHash(code), u.id, new Date(Date.now() + CODE_MINUTES * 60 * 1000)]
        );
        try {
          await wa.sendCode({ to: normalizePhone(u.phone), code });
          await audit(
            { id: u.id, companyId: u.company_id, username: u.username },
            'senha_recuperacao_solicitada_whatsapp',
            'Código de recuperação enviado por WhatsApp'
          );
        } catch (err) {
          // Falha de envio não pode revelar que a conta existe: registra no
          // servidor e mantém a resposta genérica
          console.error('[senha] falha ao enviar código por WhatsApp:', err.message);
          await pool.query('DELETE FROM password_resets WHERE token_hash = $1', [tokenHash(code)]);
        }
      }
    }
    res.json({ ok: true, message: GENERIC_MESSAGE_WHATSAPP });
  });

  // Criar a senha nova com o código do WhatsApp (público; código de uso único,
  // com limite de tentativas para ninguém ficar chutando o código)
  app.post('/api/reset-whatsapp', async (req, res) => {
    const company = String(req.body.company || '').trim().toLowerCase();
    const identifier = String(req.body.identifier || '').trim().toLowerCase().slice(0, 160);
    const code = String(req.body.code || '').replace(/\D/g, '');
    const next = String(req.body.newPassword || '');
    if (!identifier) throw httpErr(400, 'Informe seu usuário ou o celular cadastrado');
    if (!/^\d{6}$/.test(code)) throw httpErr(400, 'Informe o código de 6 dígitos que chegou no seu WhatsApp.');
    if (next.length < 6) throw httpErr(400, 'A nova senha precisa ter pelo menos 6 caracteres');
    if (tooMany(`resetw|${req.ip}|${company}|${identifier}`)) {
      throw httpErr(429, 'Muitos pedidos seguidos. Aguarde 15 minutos e tente de novo.');
    }
    const candidates = await findWhatsCandidates(company, identifier);
    if (candidates.length !== 1) {
      throw httpErr(400, 'Código inválido ou vencido. Peça um novo em "Esqueci minha senha".');
    }
    const u = candidates[0];
    const { rows } = await pool.query(
      `SELECT token_hash, expires_at, attempts FROM password_resets
        WHERE user_id = $1 AND channel = 'whatsapp' AND used_at IS NULL
        ORDER BY created_at DESC LIMIT 1`,
      [u.id]
    );
    const reset = rows[0];
    if (!reset) {
      throw httpErr(400, 'Código inválido ou vencido. Peça um novo em "Esqueci minha senha".');
    }
    if (new Date(reset.expires_at).getTime() <= Date.now()) {
      await pool.query('UPDATE password_resets SET used_at = now() WHERE token_hash = $1', [reset.token_hash]);
      throw httpErr(400, `Este código já venceu (vale ${CODE_MINUTES} minutos). Peça um novo em "Esqueci minha senha".`);
    }
    if (tokenHash(code) !== reset.token_hash) {
      const attempts = (reset.attempts || 0) + 1;
      if (attempts >= MAX_CODE_ATTEMPTS) {
        await pool.query('UPDATE password_resets SET used_at = now(), attempts = $2 WHERE token_hash = $1', [reset.token_hash, attempts]);
        throw httpErr(400, 'Muitas tentativas com código errado: este código foi cancelado. Peça um novo em "Esqueci minha senha".');
      }
      await pool.query('UPDATE password_resets SET attempts = $2 WHERE token_hash = $1', [reset.token_hash, attempts]);
      throw httpErr(400, 'Código incorreto. Confira o código que chegou no seu WhatsApp e tente de novo.');
    }
    // Marca como usado na mesma operação que confere validade (uso único de verdade)
    const { rows: used } = await pool.query(
      `UPDATE password_resets SET used_at = now()
        WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
        RETURNING user_id`,
      [reset.token_hash]
    );
    if (!used[0]) {
      throw httpErr(400, 'Código inválido ou vencido. Peça um novo em "Esqueci minha senha".');
    }
    await pool.query('UPDATE users SET password_hash = $1, must_change_password = FALSE WHERE id = $2', [hashPassword(next), u.id]);
    // Encerra todas as sessões abertas: quem estava dentro precisa entrar de novo
    await pool.query('DELETE FROM sessions WHERE user_id = $1', [u.id]);
    await audit(
      { id: u.id, companyId: u.company_id, username: u.username },
      'senha_redefinida_whatsapp',
      'Senha redefinida pelo código enviado por WhatsApp'
    );
    res.json({ ok: true });
  });

  // Cadastrar/trocar o próprio e-mail de recuperação.
  // Funcionário/supervisor confirmam com a senha atual; administrador já
  // logado pode salvar sem digitar a senha antiga (mesma regra da troca de senha).
  app.post('/api/me/email', auth, async (req, res) => {
    const email = cleanEmail(req.body.email);
    const current = String(req.body.current || '');
    const { rows } = await pool.query('SELECT password_hash, company_id FROM users WHERE id = $1', [req.user.id]);
    const adminSemAntiga = ['admin', 'superadmin'].includes(req.user.role) && !current;
    if (!adminSemAntiga && !verifyPassword(current, rows[0].password_hash)) throw httpErr(400, 'Senha atual incorreta');
    try {
      await pool.query('UPDATE users SET email = $1 WHERE id = $2', [email, req.user.id]);
    } catch (err) {
      if (err.code === '23505') throw httpErr(409, 'Este e-mail já está cadastrado para outra pessoa nesta empresa');
      throw err;
    }
    await audit(req.user, 'email_alterado', email ? 'E-mail de recuperação cadastrado' : 'E-mail de recuperação removido');
    res.json({ ok: true, email });
  });
}

module.exports = {
  registerSenhaRoutes,
  cleanEmail,
  EMAIL_RE,
  RESET_MINUTES,
  GENERIC_MESSAGE,
  normalizePhone,
  CODE_MINUTES,
  MAX_CODE_ATTEMPTS,
  GENERIC_MESSAGE_WHATSAPP,
};

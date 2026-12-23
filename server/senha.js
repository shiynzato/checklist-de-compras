'use strict';

// Recuperação de senha por e-mail ("Esqueci minha senha" na tela de entrada).
// - A pessoa informa a empresa e o usuário ou e-mail cadastrado.
// - Se a conta existir, estiver ativa e tiver e-mail, enviamos um link com token
//   de uso único, válido por 30 minutos. O banco guarda só o hash do token.
// - A resposta é sempre a mesma, exista a conta ou não (não revela cadastro).
// - Ao redefinir, todas as sessões abertas da pessoa são encerradas.
// - Sem envio de e-mail configurado no servidor (ver mailer.js), nada é enviado
//   e a tela avisa que a recuperação ainda não está ativada.
const { hashPassword, verifyPassword, newToken, tokenHash } = require('./auth');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RESET_MINUTES = 30;
const GENERIC_MESSAGE =
  'Se houver uma conta com esses dados e e-mail cadastrado, enviamos um link para redefinir a senha. Confira sua caixa de entrada e também o spam.';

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

function registerSenhaRoutes(app, { pool, auth, audit, mailer }) {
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

module.exports = { registerSenhaRoutes, cleanEmail, EMAIL_RE, RESET_MINUTES, GENERIC_MESSAGE };

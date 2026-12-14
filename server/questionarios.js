'use strict';

// Questionários: o administrador cria um formulário e envia o link. A pessoa responde numa página
// simples (sem login) e a resposta fica guardada para o administrador ver depois.
const crypto = require('crypto');

const TYPES = ['texto', 'longo', 'telefone', 'numero', 'data', 'dias', 'sim_nao'];
const WEEK = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const MAX_QUESTIONS = 40;

function httpErr(status, msg) {
  const e = new Error(msg);
  e.status = status;
  return e;
}

// Valida e limpa as perguntas enviadas pelo administrador
function cleanQuestions(list) {
  if (!Array.isArray(list) || !list.length) throw httpErr(400, 'Inclua pelo menos uma pergunta');
  if (list.length > MAX_QUESTIONS) throw httpErr(400, `Máximo de ${MAX_QUESTIONS} perguntas`);
  return list.map((q) => {
    const label = String(q.label || '').trim().slice(0, 200);
    const type = String(q.type || 'texto');
    if (!label) throw httpErr(400, 'Toda pergunta precisa de um texto');
    if (!TYPES.includes(type)) throw httpErr(400, 'Tipo de pergunta inválido');
    return { label, type, required: !!q.required };
  });
}

// Converte a resposta enviada na página em valor guardado. Lança erro se for inválida.
function cleanAnswer(q, raw) {
  if (q.type === 'dias') {
    const arr = Array.isArray(raw) ? raw.filter((d) => WEEK.includes(d)) : [];
    if (q.required && !arr.length) throw httpErr(400, `Responda: ${q.label}`);
    return arr.join(', ');
  }
  if (q.type === 'sim_nao') {
    if (raw !== 'Sim' && raw !== 'Não' && raw !== '') throw httpErr(400, `Resposta inválida: ${q.label}`);
    if (q.required && !raw) throw httpErr(400, `Responda: ${q.label}`);
    return raw || '';
  }
  const text = String(raw ?? '').trim();
  if (q.required && !text) throw httpErr(400, `Responda: ${q.label}`);
  if (q.type === 'numero' && text && !/^-?\d+([.,]\d+)?$/.test(text)) throw httpErr(400, `Digite só números: ${q.label}`);
  if (q.type === 'data' && text && !/^\d{4}-\d{2}-\d{2}$/.test(text)) throw httpErr(400, `Data inválida: ${q.label}`);
  return text.slice(0, q.type === 'longo' ? 2000 : 300);
}

function registerFormRoutes(app, { pool, auth, requireRole, requireCompany, audit }) {
  // ---------- administrador ----------
  app.get('/api/forms', auth, requireRole('admin'), async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      `SELECT f.id, f.token, f.title, f.intro, f.questions, f.active, f.created_at,
              (SELECT COUNT(*)::int FROM form_responses r WHERE r.form_id = f.id) AS responses
         FROM forms f WHERE f.company_id = $1 ORDER BY f.created_at DESC`,
      [req.user.companyId]
    );
    res.json({
      forms: rows.map((f) => ({
        id: f.id, token: f.token, title: f.title, intro: f.intro, questions: f.questions,
        active: f.active, createdAt: f.created_at, responses: f.responses,
      })),
      types: TYPES,
    });
  });

  app.post('/api/forms', auth, requireRole('admin'), async (req, res) => {
    requireCompany(req);
    const title = String(req.body.title || '').trim().slice(0, 120);
    if (!title) throw httpErr(400, 'Informe o título do questionário');
    const intro = String(req.body.intro || '').trim().slice(0, 1000);
    const questions = cleanQuestions(req.body.questions);
    const id = crypto.randomUUID();
    const token = crypto.randomBytes(16).toString('hex');
    await pool.query(
      `INSERT INTO forms (id, company_id, token, title, intro, questions) VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
      [id, req.user.companyId, token, title, intro, JSON.stringify(questions)]
    );
    await audit(req.user, 'formulario_criado', title);
    res.status(201).json({ id, token });
  });

  app.put('/api/forms/:id', auth, requireRole('admin'), async (req, res) => {
    requireCompany(req);
    const title = String(req.body.title || '').trim().slice(0, 120);
    if (!title) throw httpErr(400, 'Informe o título do questionário');
    const intro = String(req.body.intro || '').trim().slice(0, 1000);
    const questions = cleanQuestions(req.body.questions);
    const active = req.body.active !== false;
    const { rowCount } = await pool.query(
      `UPDATE forms SET title=$1, intro=$2, questions=$3::jsonb, active=$4 WHERE id=$5 AND company_id=$6`,
      [title, intro, JSON.stringify(questions), active, req.params.id, req.user.companyId]
    );
    if (!rowCount) throw httpErr(404, 'Questionário não encontrado');
    await audit(req.user, active ? 'formulario_editado' : 'formulario_desativado', title);
    res.json({ ok: true });
  });

  // Respostas: cada uma guarda o texto da pergunta no momento em que foi respondida
  app.get('/api/forms/:id/responses', auth, requireRole('admin'), async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      `SELECT r.id, r.answers, r.created_at FROM form_responses r
         JOIN forms f ON f.id = r.form_id
        WHERE r.form_id = $1 AND f.company_id = $2 ORDER BY r.created_at DESC`,
      [req.params.id, req.user.companyId]
    );
    res.json({
      responses: rows.map((r) => ({ id: r.id, createdAt: r.created_at, answers: r.answers })),
    });
  });

  app.delete('/api/forms/:id/responses/:rid', auth, requireRole('admin'), async (req, res) => {
    requireCompany(req);
    const { rowCount } = await pool.query(
      `DELETE FROM form_responses WHERE id = $1 AND form_id = $2 AND company_id = $3`,
      [req.params.rid, req.params.id, req.user.companyId]
    );
    if (!rowCount) throw httpErr(404, 'Resposta não encontrada');
    await audit(req.user, 'resposta_excluida', req.params.id);
    res.json({ ok: true });
  });

  // ---------- público (sem login): só funciona com o link do questionário ----------
  async function formByToken(token) {
    const { rows } = await pool.query(
      `SELECT f.id, f.company_id, f.title, f.intro, f.questions, f.active, c.name AS company_name
         FROM forms f JOIN companies c ON c.id = f.company_id
        WHERE f.token = $1`,
      [String(token || '')]
    );
    const f = rows[0];
    if (!f || !f.active) throw httpErr(404, 'Este questionário não está disponível.');
    return f;
  }

  app.get('/api/public/forms/:token', async (req, res) => {
    const f = await formByToken(req.params.token);
    res.json({
      title: f.title,
      intro: f.intro,
      company: f.company_name,
      questions: f.questions.map((q, i) => ({ id: i, label: q.label, type: q.type, required: q.required })),
    });
  });

  app.post('/api/public/forms/:token/responses', async (req, res) => {
    const f = await formByToken(req.params.token);
    const sent = req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : {};
    const answers = f.questions.map((q, i) => ({ label: q.label, value: cleanAnswer(q, sent[i]) }));
    const nome = answers[0]?.value || '';
    await pool.query(
      `INSERT INTO form_responses (id, form_id, company_id, answers, respondent_name) VALUES ($1,$2,$3,$4::jsonb,$5)`,
      [crypto.randomUUID(), f.id, f.company_id, JSON.stringify(answers), nome.slice(0, 150)]
    );
    res.status(201).json({ ok: true });
  });
}

module.exports = { registerFormRoutes, cleanQuestions, cleanAnswer, TYPES };

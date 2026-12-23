'use strict';

// Livro de Ocorrências (pedido de Elvis em 23/12/2026): reclamações e
// ocorrências ficam guardadas, com fotos, para futuras reuniões.
// Somente administradores leem o livro, veem fotos, editam e mudam status.
// Funcionário/supervisor apenas relata (inclusive com foto) e não lê nada
// depois do envio — a API nega, não é só botão escondido.

const crypto = require('crypto');

const CHANNELS = ['ifood', 'whatsapp', 'saipos', 'anotaai', 'balcao', 'outro'];
const CATEGORIES = ['qualidade', 'demora', 'item_faltante', 'embalagem', 'atendimento', 'outro'];
const SEVERITIES = ['baixa', 'media', 'alta', 'critica'];
const STATUSES = ['aberta', 'em_apuracao', 'resolvida', 'arquivada'];
const MAX_PHOTOS = 4;
const MAX_PHOTO_BYTES = 350 * 1024;

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

const text = (v, max) => String(v ?? '').trim().slice(0, max);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDate(s) {
  if (!DATE_RE.test(String(s || ''))) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

// Data/hora informada sem fuso é hora da loja (Campo Grande, -04:00).
function parseDateTime(value, label) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const normalized = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(raw)
    ? `${raw}${raw.length === 16 ? ':00' : ''}-04:00`
    : raw;
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) throw httpError(400, `${label} inválida`);
  return dt;
}

function parseMoney(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(String(value).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > 999999) throw httpError(400, 'Valor inválido');
  return Math.round(n * 100) / 100;
}

// Foto: data URL JPEG/PNG/WebP, com assinatura conferida e limite de tamanho.
// O banco guarda os bytes; a foto só sai pela rota de administrador.
function parsePhoto(raw) {
  const p = String(raw || '');
  const m = p.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw httpError(400, 'Foto inválida: envie imagem JPEG, PNG ou WebP');
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > MAX_PHOTO_BYTES) {
    throw httpError(400, 'Foto muito grande: reduza a imagem e tente de novo');
  }
  const kind = m[1];
  const ok =
    (kind === 'jpeg' && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) ||
    (kind === 'png' && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) ||
    (kind === 'webp' && buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP');
  if (!ok) throw httpError(400, 'Foto inválida: o arquivo não é a imagem informada');
  return { mime: `image/${kind}`, data: buf, size: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') };
}

function parsePhotos(body) {
  const list = body.photos ?? body.fotos ?? [];
  if (!Array.isArray(list)) throw httpError(400, 'Fotos inválidas');
  if (list.length > MAX_PHOTOS) throw httpError(400, `No máximo ${MAX_PHOTOS} fotos por ocorrência`);
  return list.map(parsePhoto);
}

function validateOccurrence(body, { admin }) {
  const description = text(body.description ?? body.descricao, 4000);
  if (!description) throw httpError(400, 'Descreva a ocorrência');
  const channel = text(body.channel ?? body.canal, 30) || 'outro';
  if (!CHANNELS.includes(channel)) throw httpError(400, 'Canal inválido');
  const category = text(body.category ?? body.categoria, 30) || 'outro';
  if (!CATEGORIES.includes(category)) throw httpError(400, 'Categoria inválida');
  const severity = text(body.severity ?? body.gravidade, 20) || 'media';
  if (!SEVERITIES.includes(severity)) throw httpError(400, 'Gravidade inválida');
  // Quem relata não decide status nem providência: nasce aberta, sem providência.
  const status = admin ? text(body.status, 20) || 'aberta' : 'aberta';
  if (!STATUSES.includes(status)) throw httpError(400, 'Status inválido');
  const dueDate = text(body.dueDate ?? body.prazo, 10);
  if (dueDate && !isValidDate(dueDate)) throw httpError(400, 'Prazo inválido');
  return {
    occurredAt: parseDateTime(body.occurredAt ?? body.ocorridoEm, 'Data/hora da ocorrência') || new Date(),
    channel,
    orderRef: text(body.orderRef ?? body.pedido, 80),
    customerName: text(body.customerName ?? body.cliente, 120),
    product: text(body.product ?? body.produto, 200),
    category,
    description,
    severity,
    status,
    actionTaken: admin ? text(body.actionTaken ?? body.providencia, 4000) : '',
    responsible: admin ? text(body.responsible ?? body.responsavel, 120) : '',
    dueDate: dueDate || null,
    amount: parseMoney(body.amount ?? body.valor),
    sourceRef: text(body.sourceRef ?? body.referencia, 160),
  };
}

function occurrenceRow(r) {
  return {
    id: r.id,
    occurredAt: r.occurred_at,
    reportedAt: r.reported_at,
    reportedBy: r.reported_by_name || r.reported_by_username || '',
    channel: r.channel,
    orderRef: r.order_ref,
    customerName: r.customer_name,
    product: r.product,
    category: r.category,
    description: r.description,
    severity: r.severity,
    status: r.status,
    actionTaken: r.action_taken,
    responsible: r.responsible,
    dueDate: r.due_date,
    concludedAt: r.concluded_at,
    amount: r.amount === null || r.amount === undefined ? null : Number(r.amount),
    sourceRef: r.source_ref || '',
    photoCount: Number(r.photo_count || 0),
    photos: r.photos || [],
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const OCC_SELECT = `
  SELECT o.*, u.name AS reported_by_name, u.username AS reported_by_username,
         (SELECT count(*) FROM occurrence_photos p WHERE p.occurrence_id = o.id) AS photo_count
    FROM occurrences o
    LEFT JOIN users u ON u.id = o.reported_by`;

async function loadOccurrence(pool, companyId, id, { withPhotos = false } = {}) {
  const { rows } = await pool.query(`${OCC_SELECT} WHERE o.id = $1 AND o.company_id = $2`, [id, companyId]);
  if (!rows[0]) return null;
  const occ = occurrenceRow(rows[0]);
  if (withPhotos) {
    const { rows: photos } = await pool.query(
      'SELECT id, mime, size_bytes, created_at FROM occurrence_photos WHERE occurrence_id = $1 ORDER BY created_at, id',
      [id]
    );
    occ.photos = photos.map((p) => ({ id: p.id, mime: p.mime, size: p.size_bytes, createdAt: p.created_at }));
  }
  return occ;
}

// Cria a ocorrência (relato de qualquer usuário ou registro do administrador/
// integração). Com referencia estável, relançar não duplica: devolve a existente.
async function createOccurrence(pool, actor, body, audit) {
  const admin = actor.role === 'admin';
  const v = validateOccurrence(body, { admin });
  const photos = parsePhotos(body);
  const client = await pool.connect();
  let released = false;
  const release = () => { if (!released) { released = true; client.release(); } };
  try {
    await client.query('BEGIN');
    if (v.sourceRef) {
      const { rows: existing } = await client.query(
        'SELECT id FROM occurrences WHERE company_id = $1 AND source_ref = $2',
        [actor.companyId, v.sourceRef]
      );
      if (existing[0]) {
        const existingId = existing[0].id;
        await client.query('COMMIT');
        release();
        return { occurrence: await loadOccurrence(pool, actor.companyId, existingId, { withPhotos: true }), jaExistia: true };
      }
    }
    const id = crypto.randomUUID();
    await client.query(
      `INSERT INTO occurrences
         (id, company_id, occurred_at, reported_by, channel, order_ref, customer_name, product,
          category, description, severity, status, action_taken, responsible, due_date, amount, source_ref)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [id, actor.companyId, v.occurredAt, actor.id || null, v.channel, v.orderRef, v.customerName,
       v.product, v.category, v.description, v.severity, v.status, v.actionTaken, v.responsible,
       v.dueDate, v.amount, v.sourceRef]
    );
    for (const photo of photos) {
      await client.query(
        `INSERT INTO occurrence_photos (id, occurrence_id, company_id, mime, data, size_bytes, sha256, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [crypto.randomUUID(), id, actor.companyId, photo.mime, photo.data, photo.size, photo.sha256, actor.id || null]
      );
    }
    await client.query('COMMIT');
    release();
    if (audit) {
      await audit(actor, 'ocorrencia_criada',
        `${v.category} · ${v.channel}${v.orderRef ? ` · pedido ${v.orderRef}` : ''}${photos.length ? ` · ${photos.length} foto(s)` : ''}`);
    }
    return { occurrence: await loadOccurrence(pool, actor.companyId, id, { withPhotos: true }), jaExistia: false };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    // Corrida com a mesma referência: devolve a que entrou primeiro
    if (err.code === '23505' && v.sourceRef) {
      const { rows } = await pool.query(
        'SELECT id FROM occurrences WHERE company_id = $1 AND source_ref = $2',
        [actor.companyId, v.sourceRef]
      );
      if (rows[0]) return { occurrence: await loadOccurrence(pool, actor.companyId, rows[0].id, { withPhotos: true }), jaExistia: true };
    }
    throw err;
  } finally {
    release();
  }
}

async function listOccurrences(pool, companyId, query = {}) {
  const params = [companyId];
  const where = ['o.company_id = $1'];
  const status = text(query.status, 20);
  if (status && STATUSES.includes(status)) { params.push(status); where.push(`o.status = $${params.length}`); }
  const category = text(query.categoria ?? query.category, 30);
  if (category && CATEGORIES.includes(category)) { params.push(category); where.push(`o.category = $${params.length}`); }
  const de = text(query.de, 10);
  if (isValidDate(de)) { params.push(de); where.push(`o.occurred_at >= ($${params.length}::date)::timestamp AT TIME ZONE 'America/Campo_Grande'`); }
  const ate = text(query.ate, 10);
  if (isValidDate(ate)) { params.push(ate); where.push(`o.occurred_at < (($${params.length}::date + 1))::timestamp AT TIME ZONE 'America/Campo_Grande'`); }
  const busca = text(query.busca, 120);
  if (busca) {
    params.push(`%${busca}%`);
    where.push(`(o.description ILIKE $${params.length} OR o.customer_name ILIKE $${params.length}
                 OR o.order_ref ILIKE $${params.length} OR o.product ILIKE $${params.length})`);
  }
  const { rows } = await pool.query(
    `${OCC_SELECT} WHERE ${where.join(' AND ')} ORDER BY o.occurred_at DESC, o.created_at DESC LIMIT 500`,
    params
  );
  const { rows: counts } = await pool.query(
    `SELECT status, count(*)::int AS n FROM occurrences WHERE company_id = $1 GROUP BY status`,
    [companyId]
  );
  const resumo = { aberta: 0, em_apuracao: 0, resolvida: 0, arquivada: 0, total: 0 };
  for (const c of counts) { resumo[c.status] = c.n; resumo.total += c.n; }
  return { ocorrencias: rows.map(occurrenceRow), resumo };
}

function registerOcorrenciaRoutes(app, { pool, auth, requireRole, requireCompany, audit }) {
  const adminOnly = requireRole('admin');

  // Relatar: qualquer usuário da empresa (funcionário, supervisor, admin).
  // A resposta confirma o envio sem devolver o livro nem as fotos.
  app.post('/api/ocorrencias', auth, async (req, res) => {
    requireCompany(req);
    const { occurrence, jaExistia } = await createOccurrence(pool, req.user, req.body || {}, audit);
    if (req.user.role === 'admin') {
      return res.status(jaExistia ? 200 : 201).json({ ok: true, jaExistia, ocorrencia: occurrence });
    }
    return res.status(201).json({ ok: true, mensagem: 'Ocorrência registrada e enviada para a administração.' });
  });

  // Ler o livro: somente administradores.
  app.get('/api/ocorrencias', auth, adminOnly, async (req, res) => {
    requireCompany(req);
    res.json(await listOccurrences(pool, req.user.companyId, req.query));
  });

  app.get('/api/ocorrencias/:id', auth, adminOnly, async (req, res) => {
    requireCompany(req);
    const occ = await loadOccurrence(pool, req.user.companyId, req.params.id, { withPhotos: true });
    if (!occ) throw httpError(404, 'Ocorrência não encontrada');
    res.json({ ocorrencia: occ });
  });

  // Foto: somente administrador da mesma empresa, sem URL pública.
  app.get('/api/ocorrencias/:id/fotos/:photoId', auth, adminOnly, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      `SELECT p.mime, p.data FROM occurrence_photos p
         JOIN occurrences o ON o.id = p.occurrence_id
        WHERE p.id = $1 AND o.id = $2 AND o.company_id = $3`,
      [req.params.photoId, req.params.id, req.user.companyId]
    );
    if (!rows[0]) throw httpError(404, 'Foto não encontrada');
    res.set('Cache-Control', 'no-store');
    res.json({ photo: `data:${rows[0].mime};base64,${Buffer.from(rows[0].data).toString('base64')}` });
  });

  // Editar / mudar status / registrar providência: somente administradores.
  app.put('/api/ocorrencias/:id', auth, adminOnly, async (req, res) => {
    requireCompany(req);
    const current = await loadOccurrence(pool, req.user.companyId, req.params.id, { withPhotos: true });
    if (!current) throw httpError(404, 'Ocorrência não encontrada');
    const v = validateOccurrence(req.body || {}, { admin: true });
    const newPhotos = parsePhotos(req.body || {});
    const removeIds = Array.isArray(req.body.removePhotoIds) ? req.body.removePhotoIds.map(String) : [];
    const remaining = current.photos.filter((p) => !removeIds.includes(p.id)).length;
    if (remaining + newPhotos.length > MAX_PHOTOS) {
      throw httpError(400, `No máximo ${MAX_PHOTOS} fotos por ocorrência`);
    }
    const concludedAt = ['resolvida', 'arquivada'].includes(v.status)
      ? (current.concludedAt || new Date())
      : null;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE occurrences SET occurred_at = $1, channel = $2, order_ref = $3, customer_name = $4,
                product = $5, category = $6, description = $7, severity = $8, status = $9,
                action_taken = $10, responsible = $11, due_date = $12, amount = $13,
                concluded_at = $14, updated_at = now()
          WHERE id = $15 AND company_id = $16`,
        [v.occurredAt, v.channel, v.orderRef, v.customerName, v.product, v.category, v.description,
         v.severity, v.status, v.actionTaken, v.responsible, v.dueDate, v.amount, concludedAt,
         req.params.id, req.user.companyId]
      );
      if (removeIds.length) {
        await client.query(
          'DELETE FROM occurrence_photos WHERE occurrence_id = $1 AND id = ANY($2::text[])',
          [req.params.id, removeIds]
        );
      }
      for (const photo of newPhotos) {
        await client.query(
          `INSERT INTO occurrence_photos (id, occurrence_id, company_id, mime, data, size_bytes, sha256, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [crypto.randomUUID(), req.params.id, req.user.companyId, photo.mime, photo.data,
           photo.size, photo.sha256, req.user.id]
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    const statusMudou = current.status !== v.status;
    await audit(req.user, statusMudou ? 'ocorrencia_status' : 'ocorrencia_editada',
      `${v.category}${v.orderRef ? ` · pedido ${v.orderRef}` : ''}${statusMudou ? ` · ${current.status} → ${v.status}` : ''}`);
    res.json({ ok: true, ocorrencia: await loadOccurrence(pool, req.user.companyId, req.params.id, { withPhotos: true }) });
  });

  app.delete('/api/ocorrencias/:id', auth, adminOnly, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      'DELETE FROM occurrences WHERE id = $1 AND company_id = $2 RETURNING category, order_ref',
      [req.params.id, req.user.companyId]
    );
    if (!rows[0]) throw httpError(404, 'Ocorrência não encontrada');
    await audit(req.user, 'ocorrencia_excluida',
      `${rows[0].category}${rows[0].order_ref ? ` · pedido ${rows[0].order_ref}` : ''}`);
    res.json({ ok: true });
  });
}

module.exports = {
  registerOcorrenciaRoutes,
  createOccurrence,
  listOccurrences,
  CHANNELS,
  CATEGORIES,
  SEVERITIES,
  STATUSES,
};

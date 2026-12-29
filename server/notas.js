'use strict';

// Notas fiscais e comprovantes de compra: a foto fica no Supabase Storage (bucket privado).
// No banco fica só o registro (caminho do arquivo, quem enviou, quando e observação).
// Configuração (Render → Environment): SUPABASE_URL, SUPABASE_SERVICE_KEY e, opcional, SUPABASE_BUCKET.
const crypto = require('crypto');

const BUCKET_PADRAO = 'notas-compra';
const MAX_BASE64 = 2_000_000; // ~1,5 MB de foto
const LINK_SEGUNDOS = 300; // o link para ver a nota vale 5 minutos

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// Armazenamento real: API do Supabase Storage (sem biblioteca extra)
function createSupabaseStorage(env = process.env) {
  const url = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = String(env.SUPABASE_SERVICE_KEY || '');
  const bucket = String(env.SUPABASE_BUCKET || BUCKET_PADRAO);
  const configured = !!(url && key);
  const headers = { Authorization: `Bearer ${key}`, apikey: key };
  const caminho = (p) => p.split('/').map(encodeURIComponent).join('/');

  async function falha(res, acao) {
    const texto = await res.text().catch(() => '');
    throw httpError(502, `Não foi possível ${acao} no armazenamento (${res.status}) ${texto.slice(0, 120)}`);
  }

  return {
    configured,
    async upload(path, buffer, mime) {
      const res = await fetch(`${url}/storage/v1/object/${bucket}/${caminho(path)}`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': mime, 'x-upsert': 'false' },
        body: buffer,
      });
      if (!res.ok) await falha(res, 'guardar a nota');
    },
    async signedUrl(path, seconds) {
      const res = await fetch(`${url}/storage/v1/object/sign/${bucket}/${caminho(path)}`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiresIn: seconds }),
      });
      if (!res.ok) await falha(res, 'abrir a nota');
      const j = await res.json();
      return `${url}/storage/v1${j.signedURL}`;
    },
    async remove(path) {
      const res = await fetch(`${url}/storage/v1/object/${bucket}/${caminho(path)}`, { method: 'DELETE', headers });
      if (!res.ok && res.status !== 404) await falha(res, 'apagar a nota');
    },
  };
}

function registerNotaRoutes(app, { pool, auth, requireRole, requireCompany, audit, storage }) {
  const podeEnviar = (req, res, next) => {
    if (req.user.role === 'admin' || req.user.canBuy) return next();
    throw httpError(403, 'Só quem dá baixa nas compras pode enviar notas');
  };
  const semArmazenamento = (req, res, next) => {
    if (!storage.configured) throw httpError(503, 'Armazenamento de notas não configurado (SUPABASE_URL e SUPABASE_SERVICE_KEY)');
    next();
  };

  // Envia uma nota: foto em JPEG (já reduzida no celular), com observação opcional
  app.post('/api/notas', auth, podeEnviar, semArmazenamento, async (req, res) => {
    requireCompany(req);
    const foto = String(req.body.photo || '');
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(foto);
    if (!m || foto.length > MAX_BASE64) throw httpError(400, 'Foto inválida ou muito grande (tire a foto de novo)');
    const buffer = Buffer.from(m[1], 'base64');
    const id = crypto.randomUUID();
    const mes = new Date().toISOString().slice(0, 7);
    const path = `${req.user.companyId}/${mes}/${id}.jpg`;
    const note = String(req.body.note || '').trim().slice(0, 200);
    await storage.upload(path, buffer, 'image/jpeg');
    await pool.query(
      `INSERT INTO notas_compra (id, company_id, storage_path, size_bytes, note, created_by) VALUES ($1,$2,$3,$4,$5,$6)`,
      [id, req.user.companyId, path, buffer.length, note, req.user.id]
    );
    await audit(req.user, 'nota_enviada', note || path);
    res.status(201).json({ id });
  });

  // Lista as notas (só administrador)
  app.get('/api/notas', auth, requireRole('admin'), async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      `SELECT n.id, n.note, n.size_bytes, n.created_at, u.name AS by_name
         FROM notas_compra n LEFT JOIN users u ON u.id = n.created_by
        WHERE n.company_id = $1 ORDER BY n.created_at DESC LIMIT 200`,
      [req.user.companyId]
    );
    res.json({
      configured: storage.configured,
      notas: rows.map((r) => ({ id: r.id, note: r.note, kb: Math.round(r.size_bytes / 1024), createdAt: r.created_at, byName: r.by_name || '—' })),
    });
  });

  // Link temporário para ver a foto (só administrador)
  app.get('/api/notas/:id/link', auth, requireRole('admin'), semArmazenamento, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query('SELECT storage_path FROM notas_compra WHERE id = $1 AND company_id = $2', [req.params.id, req.user.companyId]);
    if (!rows[0]) throw httpError(404, 'Nota não encontrada');
    const url = await storage.signedUrl(rows[0].storage_path, LINK_SEGUNDOS);
    await audit(req.user, 'nota_aberta', req.params.id);
    res.json({ url, segundos: LINK_SEGUNDOS });
  });

  // Exclui a nota (foto e registro)
  app.delete('/api/notas/:id', auth, requireRole('admin'), semArmazenamento, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query('SELECT storage_path FROM notas_compra WHERE id = $1 AND company_id = $2', [req.params.id, req.user.companyId]);
    if (!rows[0]) throw httpError(404, 'Nota não encontrada');
    await storage.remove(rows[0].storage_path);
    await pool.query('DELETE FROM notas_compra WHERE id = $1 AND company_id = $2', [req.params.id, req.user.companyId]);
    await audit(req.user, 'nota_excluida', req.params.id);
    res.json({ ok: true });
  });
}

module.exports = { registerNotaRoutes, createSupabaseStorage, MAX_BASE64 };

'use strict';

// Anexos do Financeiro (pedido de Elvis em 23/12/2026): comprovante de Pix/
// pagamento, notinha/nota, boleto e guia ficam guardados junto da conta.
// Somente administradores listam, abrem, anexam e excluem — a API nega para
// funcionário/supervisor, não é só botão escondido. Por empresa, sem URL pública.

const crypto = require('crypto');

const KINDS = ['comprovante', 'nota', 'boleto', 'guia', 'foto', 'outro'];
const KIND_LABEL = {
  comprovante: 'Comprovante de pagamento',
  nota: 'Nota / notinha',
  boleto: 'Boleto',
  guia: 'Guia',
  foto: 'Foto',
  outro: 'Outro documento',
};
const MAX_ANEXOS = 10;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_PDF_BYTES = 3 * 1024 * 1024;

function httpErr(status, msg) { const e = new Error(msg); e.status = status; return e; }
const text = (v, max) => String(v ?? '').trim().slice(0, max);

function parseKind(v) {
  const k = text(v, 30).toLowerCase() || 'comprovante';
  const aliases = {
    pix: 'comprovante', pagamento: 'comprovante', recibo: 'comprovante',
    notinha: 'nota', 'nota fiscal': 'nota', danfe: 'nota', nfce: 'nota',
    darf: 'guia', imposto: 'guia', imagem: 'foto',
  };
  const kind = aliases[k] || k;
  if (!KINDS.includes(kind)) throw httpErr(400, 'Tipo de anexo inválido (comprovante, nota, boleto, guia, foto ou outro)');
  return kind;
}

// Arquivo em data URL: imagem JPEG/PNG/WebP ou PDF, assinatura conferida.
function parseArquivo(raw) {
  const p = String(raw || '');
  const m = p.match(/^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw httpErr(400, 'Anexo inválido: envie imagem JPEG, PNG, WebP ou PDF');
  const mime = m[1];
  const buf = Buffer.from(m[2], 'base64');
  const max = mime === 'application/pdf' ? MAX_PDF_BYTES : MAX_IMAGE_BYTES;
  if (!buf.length || buf.length > max) {
    throw httpErr(400, mime === 'application/pdf'
      ? 'PDF muito grande (máximo 3 MB)'
      : 'Imagem muito grande (máximo 2 MB): reduza a foto e tente de novo');
  }
  const ok =
    (mime === 'image/jpeg' && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) ||
    (mime === 'image/png' && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) ||
    (mime === 'image/webp' && buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') ||
    (mime === 'application/pdf' && buf.subarray(0, 5).toString() === '%PDF-');
  if (!ok) throw httpErr(400, 'Anexo inválido: o arquivo não é do tipo informado');
  return { mime, data: buf, size: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') };
}

function anexoJson(r) {
  return {
    id: r.id,
    contaId: r.entry_id,
    tipo: r.kind,
    tipoRotulo: KIND_LABEL[r.kind] || r.kind,
    nome: r.filename || '',
    mime: r.mime,
    tamanho: Number(r.size_bytes),
    referencia: r.source_ref || '',
    criadoEm: r.created_at,
  };
}

// Conta pelo id ou pela referência estável (source_ref), sempre na empresa.
async function findEntry(db, companyId, ref) {
  const key = text(ref, 200);
  if (!key) throw httpErr(400, 'Informe a conta (id ou referência)');
  const { rows } = await db.query(
    `SELECT * FROM financial_entries
      WHERE company_id = $1 AND (id = $2 OR (source_ref <> '' AND source_ref = $2))
      LIMIT 1`,
    [companyId, key]
  );
  if (!rows[0]) throw httpErr(404, 'Conta não encontrada nesta empresa');
  return rows[0];
}

async function listAnexos(db, companyId, entryId) {
  const { rows } = await db.query(
    `SELECT id, entry_id, kind, filename, mime, size_bytes, source_ref, created_at
       FROM financial_attachments
      WHERE company_id = $1 AND entry_id = $2
      ORDER BY created_at, id`,
    [companyId, entryId]
  );
  return rows.map(anexoJson);
}

// Anexa sem duplicar: mesma imagem (hash) ou mesma referência na conta
// devolve o anexo existente com jaExistia=true.
async function addAnexo(db, { companyId, actorId, entryRef, body }) {
  const entry = await findEntry(db, companyId, entryRef);
  const kind = parseKind(body.tipo ?? body.kind);
  const arquivo = parseArquivo(body.arquivo ?? body.file ?? body.dataUrl ?? body.anexo);
  const filename = text(body.nome ?? body.filename, 160) ||
    `${kind}${arquivo.mime === 'application/pdf' ? '.pdf' : '.jpg'}`;
  const sourceRef = text(body.referencia ?? body.sourceRef ?? body.ref, 200);

  const { rows: existing } = await db.query(
    `SELECT id, entry_id, kind, filename, mime, size_bytes, source_ref, created_at
       FROM financial_attachments
      WHERE company_id = $1 AND entry_id = $2
        AND (sha256 = $3 OR ($4 <> '' AND source_ref = $4))
      LIMIT 1`,
    [companyId, entry.id, arquivo.sha256, sourceRef]
  );
  if (existing[0]) return { entry, anexo: anexoJson(existing[0]), jaExistia: true };

  const { rows: count } = await db.query(
    'SELECT count(*)::int AS n FROM financial_attachments WHERE company_id = $1 AND entry_id = $2',
    [companyId, entry.id]
  );
  if (count[0].n >= MAX_ANEXOS) throw httpErr(400, `No máximo ${MAX_ANEXOS} anexos por conta`);

  const { rows } = await db.query(
    `INSERT INTO financial_attachments
       (id, company_id, entry_id, kind, filename, mime, data, size_bytes, sha256, source_ref, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     ON CONFLICT DO NOTHING
     RETURNING id, entry_id, kind, filename, mime, size_bytes, source_ref, created_at`,
    [crypto.randomUUID(), companyId, entry.id, kind, filename, arquivo.mime, arquivo.data,
     arquivo.size, arquivo.sha256, sourceRef, actorId || null]
  );
  if (rows[0]) return { entry, anexo: anexoJson(rows[0]), jaExistia: false };
  // Corrida: outra gravação igual entrou primeiro
  const { rows: again } = await db.query(
    `SELECT id, entry_id, kind, filename, mime, size_bytes, source_ref, created_at
       FROM financial_attachments
      WHERE company_id = $1 AND entry_id = $2
        AND (sha256 = $3 OR ($4 <> '' AND source_ref = $4))
      LIMIT 1`,
    [companyId, entry.id, arquivo.sha256, sourceRef]
  );
  return { entry, anexo: anexoJson(again[0]), jaExistia: true };
}

async function getAnexoData(db, companyId, entryId, anexoId) {
  const { rows } = await db.query(
    `SELECT id, entry_id, kind, filename, mime, data, size_bytes, source_ref, created_at
       FROM financial_attachments
      WHERE company_id = $1 AND entry_id = $2 AND id = $3`,
    [companyId, entryId, anexoId]
  );
  if (!rows[0]) throw httpErr(404, 'Anexo não encontrado');
  const r = rows[0];
  return {
    ...anexoJson(r),
    arquivo: `data:${r.mime};base64,${Buffer.from(r.data).toString('base64')}`,
  };
}

async function deleteAnexo(db, companyId, entryId, anexoId) {
  const { rows } = await db.query(
    `DELETE FROM financial_attachments
      WHERE company_id = $1 AND entry_id = $2 AND id = $3
      RETURNING id, entry_id, kind, filename, mime, size_bytes, source_ref, created_at`,
    [companyId, entryId, anexoId]
  );
  if (!rows[0]) throw httpErr(404, 'Anexo não encontrado');
  return anexoJson(rows[0]);
}

const rotuloConta = (e) => `${e.counterpart || e.description} R$ ${Number(e.amount).toFixed(2)}`;

// Rotas da tela: SOMENTE administrador. Funcionário/supervisor: 403 em tudo.
function registerFinanceiroAnexoRoutes(app, { pool, auth, requireRole, requireCompany, audit, todayISO, entryJson }) {
  const adminOnly = [auth, requireRole('admin')];

  // Detalhes da conta: todos os dados + lista de anexos (sem os bytes).
  app.get('/api/admin/financeiro/:id/detalhes', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const entry = await findEntry(pool, req.user.companyId, req.params.id);
    const anexos = await listAnexos(pool, req.user.companyId, entry.id);
    res.json({ conta: { ...entryJson(entry, todayISO()), anexos: anexos.length }, anexos });
  });

  app.get('/api/admin/financeiro/:id/anexos', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const entry = await findEntry(pool, req.user.companyId, req.params.id);
    res.json({ contaId: entry.id, anexos: await listAnexos(pool, req.user.companyId, entry.id) });
  });

  app.post('/api/admin/financeiro/:id/anexos', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const { entry, anexo, jaExistia } = await addAnexo(pool, {
      companyId: req.user.companyId, actorId: req.user.id,
      entryRef: req.params.id, body: req.body || {},
    });
    if (!jaExistia) {
      await audit(req.user, 'conta_anexo', `${KIND_LABEL[anexo.tipo] || anexo.tipo} anexado: ${rotuloConta(entry)}`);
    }
    res.status(jaExistia ? 200 : 201).json({ ok: true, jaExistia, contaId: entry.id, anexo });
  });

  app.get('/api/admin/financeiro/:id/anexos/:anexoId', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const entry = await findEntry(pool, req.user.companyId, req.params.id);
    const anexo = await getAnexoData(pool, req.user.companyId, entry.id, req.params.anexoId);
    res.set('Cache-Control', 'no-store');
    res.json({ anexo });
  });

  app.delete('/api/admin/financeiro/:id/anexos/:anexoId', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const entry = await findEntry(pool, req.user.companyId, req.params.id);
    const anexo = await deleteAnexo(pool, req.user.companyId, entry.id, req.params.anexoId);
    await audit(req.user, 'conta_anexo_excluido', `${KIND_LABEL[anexo.tipo] || anexo.tipo} excluído: ${rotuloConta(entry)}`);
    res.json({ ok: true });
  });
}

module.exports = {
  registerFinanceiroAnexoRoutes, addAnexo, listAnexos, getAnexoData, deleteAnexo,
  findEntry, parseArquivo, parseKind, KINDS, KIND_LABEL, MAX_ANEXOS,
};

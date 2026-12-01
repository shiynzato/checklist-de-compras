'use strict';

// Avisos com confirmação de leitura: a pessoa precisa tocar em "Li e estou ciente".
const crypto = require('crypto');
const { SECTOR_KEYS } = require('./constants');

const newId = () => crypto.randomUUID();

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// Destino do aviso: uma pessoa (user_id), um setor (sector) ou todos (ambos vazios)
function visibleTo(user, n) {
  if (n.user_id) return n.user_id === user.id;
  return !n.sector || user.sectors.includes(n.sector);
}

function registerNoticeRoutes(app, { pool, auth, requireRole, requireCompany, audit }) {
  const manager = requireRole('admin', 'supervisor');

  // Avisos que a pessoa ainda não leu (aparecem ao entrar no sistema)
  app.get('/api/notices/pending', auth, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      `SELECT n.id, n.title, n.body, n.sector, n.user_id, n.created_at FROM notices n
        WHERE n.company_id = $1
          AND NOT EXISTS (SELECT 1 FROM notice_reads r WHERE r.notice_id = n.id AND r.user_id = $2)
        ORDER BY n.created_at`,
      [req.user.companyId, req.user.id]
    );
    res.json({
      notices: rows
        .filter((r) => visibleTo(req.user, r))
        .map((r) => ({ id: r.id, title: r.title, body: r.body, sector: r.sector, createdAt: r.created_at })),
    });
  });

  // "Li e estou ciente"
  app.post('/api/notices/:id/read', auth, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      'SELECT id, title, sector, user_id FROM notices WHERE id = $1 AND company_id = $2',
      [req.params.id, req.user.companyId]
    );
    const n = rows[0];
    if (!n || !visibleTo(req.user, n)) throw httpError(404, 'Aviso não encontrado');
    await pool.query(
      'INSERT INTO notice_reads (notice_id, user_id) VALUES ($1,$2) ON CONFLICT (notice_id, user_id) DO NOTHING',
      [n.id, req.user.id]
    );
    await audit(req.user, 'aviso_lido', n.title);
    res.json({ ok: true });
  });

  app.post('/api/admin/notices', auth, manager, async (req, res) => {
    requireCompany(req);
    const title = String(req.body.title || '').trim().slice(0, 150);
    const body = String(req.body.body || '').trim().slice(0, 2000);
    // Destino: uma pessoa, um setor ou todos (só um dos dois; se nada for escolhido, é para todos)
    const userId = req.body.userId ? String(req.body.userId) : null;
    const sector = !userId && req.body.sector ? String(req.body.sector) : null;
    if (!title) throw httpError(400, 'Informe o título do aviso');
    if (!body) throw httpError(400, 'Escreva o texto do aviso');
    if (sector && !SECTOR_KEYS.includes(sector)) throw httpError(400, 'Setor inválido');
    if (userId) {
      const { rows: people } = await pool.query(
        `SELECT 1 FROM users WHERE id = $1 AND company_id = $2 AND active AND role IN ('admin','supervisor','user')`,
        [userId, req.user.companyId]
      );
      if (!people[0]) throw httpError(400, 'Pessoa inválida');
    }
    const id = newId();
    await pool.query(
      'INSERT INTO notices (id, company_id, title, body, sector, user_id, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [id, req.user.companyId, title, body, sector, userId, req.user.id]
    );
    // Quem publicou já está ciente
    await pool.query(
      'INSERT INTO notice_reads (notice_id, user_id) VALUES ($1,$2) ON CONFLICT (notice_id, user_id) DO NOTHING',
      [id, req.user.id]
    );
    await audit(req.user, 'aviso_criado', title);
    res.status(201).json({ id });
  });

  // Quem leu e quem ainda falta ler, por aviso
  app.get('/api/admin/notices', auth, manager, async (req, res) => {
    requireCompany(req);
    const { rows: notices } = await pool.query(
      'SELECT * FROM notices WHERE company_id = $1 ORDER BY created_at DESC LIMIT 100',
      [req.user.companyId]
    );
    const { rows: people } = await pool.query(
      `SELECT id, name, sectors FROM users
        WHERE company_id = $1 AND active AND role IN ('admin','supervisor','user')`,
      [req.user.companyId]
    );
    const { rows: reads } = await pool.query(
      `SELECT r.notice_id, r.user_id, r.read_at, u.name FROM notice_reads r
         JOIN users u ON u.id = r.user_id
        WHERE r.notice_id = ANY($1::text[])`,
      [notices.map((n) => n.id)]
    );
    res.json({
      notices: notices.map((n) => {
        const target = people.filter((p) => {
          if (n.user_id) return p.id === n.user_id;
          return !n.sector || p.sectors.split(',').includes(n.sector);
        });
        const readers = reads.filter((r) => r.notice_id === n.id);
        const readIds = new Set(readers.map((r) => r.user_id));
        const personName = n.user_id ? (people.find((p) => p.id === n.user_id) || {}).name : null;
        return {
          id: n.id,
          title: n.title,
          body: n.body,
          sector: n.sector,
          target: n.user_id ? 'pessoa' : n.sector ? 'setor' : 'todos',
          targetName: personName || null,
          createdAt: n.created_at,
          read: readers
            .map((r) => ({ name: r.name, at: r.read_at }))
            .sort((a, b) => new Date(a.at) - new Date(b.at)),
          pending: target.filter((p) => !readIds.has(p.id)).map((p) => p.name),
        };
      }),
    });
  });

  app.delete('/api/admin/notices/:id', auth, manager, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query('SELECT title FROM notices WHERE id = $1 AND company_id = $2', [
      req.params.id,
      req.user.companyId,
    ]);
    if (!rows[0]) throw httpError(404, 'Aviso não encontrado');
    await pool.query('DELETE FROM notices WHERE id = $1 AND company_id = $2', [req.params.id, req.user.companyId]);
    await audit(req.user, 'aviso_excluido', rows[0].title);
    res.json({ ok: true });
  });
}

module.exports = { registerNoticeRoutes };

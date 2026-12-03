'use strict';

// Presença de uso interno: só o administrador vê e altera.
// Funcionários vêm do cadastro de usuários; freelancers têm cadastro próprio, sem login.
const crypto = require('crypto');
const { todayISO } = require('./tasks');

const newId = () => crypto.randomUUID();
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGE_DAYS = 366;

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function isValidDate(s) {
  if (!DATE_RE.test(String(s || ''))) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const money = (v) => Math.round((Number(v) || 0) * 100) / 100;

// Colunas de freelancer sem a foto (a foto só é lida quando o administrador pede)
const FREE_COLS = "id, name, phone, address, default_amount, notes, active, shift_in, shift_out, (photo <> '') AS has_photo";

// Horário no formato HH:MM (24 h). Vazio = sem horário.
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
function cleanTime(raw) {
  const t = String(raw || '').trim();
  if (!t) return '';
  if (!TIME_RE.test(t)) throw httpError(400, 'Horário inválido: use o formato 07:00');
  return t;
}

// Celular só com números (DDD + número). Vazio é permitido.
function cleanPhone(raw) {
  const phone = String(raw || '').replace(/\D/g, '');
  if (phone && (phone.length < 10 || phone.length > 13)) {
    throw httpError(400, 'Celular inválido: informe o DDD e o número (ex.: 11 91234-5678)');
  }
  return phone;
}

// Foto do cadastro: só JPEG comprimido, e só com autorização da pessoa.
// body.photo: undefined = não mexer; '' = remover; data:image/jpeg;base64,... = trocar.
const MAX_PHOTO_CHARS = 400000;
function readPhoto(body) {
  if (body.photo === undefined) return { set: false, photo: '' };
  if (body.photo === '' || body.photo === null) return { set: true, photo: '' };
  const p = String(body.photo);
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p) || p.length > MAX_PHOTO_CHARS) {
    throw httpError(400, 'Foto inválida ou muito grande');
  }
  if (body.photoConsent !== true) {
    throw httpError(400, 'Antes de guardar a foto, confirme que a pessoa autorizou o registro');
  }
  return { set: true, photo: p };
}

function validateFreelancer(body) {
  const name = String(body.name || '').trim().slice(0, 100);
  if (!name) throw httpError(400, 'Informe o nome do freelancer');
  const defaultAmount = money(body.defaultAmount);
  if (!(defaultAmount >= 0) || defaultAmount > 99999) throw httpError(400, 'Valor padrão inválido');
  return {
    name,
    phone: cleanPhone(body.phone),
    address: String(body.address || '').trim().slice(0, 200),
    defaultAmount,
    notes: String(body.notes || '').trim().slice(0, 300),
    shiftIn: cleanTime(body.shiftIn),
    shiftOut: cleanTime(body.shiftOut),
    photo: readPhoto(body),
  };
}

function registerPresencaRoutes(app, { pool, auth, requireRole, requirePerm, requireCompany, audit }) {
  // Administrador, ou supervisor com a permissão de presença
  const admin = requirePerm('presenca');

  const freelancerRow = (f) => ({
    id: f.id,
    name: f.name,
    phone: f.phone,
    address: f.address,
    defaultAmount: money(f.default_amount),
    notes: f.notes,
    active: f.active,
    shiftIn: f.shift_in || '',
    shiftOut: f.shift_out || '',
    hasPhoto: !!f.has_photo,
  });

  // ---------- presença de um dia ----------
  app.get('/api/admin/presenca', auth, admin, async (req, res) => {
    requireCompany(req);
    const date = isValidDate(req.query.date) ? req.query.date : todayISO();
    const companyId = req.user.companyId;
    const { rows: people } = await pool.query(
      `SELECT id, name, role, shift_in, shift_out FROM users WHERE company_id = $1 AND active AND role IN ('admin','supervisor','user') ORDER BY name`,
      [companyId]
    );
    const { rows: free } = await pool.query(
      `SELECT ${FREE_COLS} FROM freelancers WHERE company_id = $1 AND active ORDER BY name`,
      [companyId]
    );
    const { rows: marks } = await pool.query(
      'SELECT * FROM attendance WHERE company_id = $1 AND check_date = $2',
      [companyId, date]
    );
    const mark = new Map(marks.map((m) => [`${m.person_type}|${m.person_id}`, m]));
    res.json({
      date,
      employees: people.map((p) => {
        const m = mark.get(`funcionario|${p.id}`);
        return {
          id: p.id,
          name: p.name,
          role: p.role,
          shiftIn: p.shift_in || '',
          shiftOut: p.shift_out || '',
          status: m ? m.status : null,
          note: m ? m.note : '',
          timeIn: m ? m.time_in || '' : '',
          timeOut: m ? m.time_out || '' : '',
        };
      }),
      freelancers: free.map((f) => {
        const m = mark.get(`freelancer|${f.id}`);
        return {
          ...freelancerRow(f),
          status: m ? m.status : null,
          amount: m ? money(m.amount) : null,
          note: m ? m.note : '',
          timeIn: m ? m.time_in || '' : '',
          timeOut: m ? m.time_out || '' : '',
        };
      }),
    });
  });

  // Marca presente/ausente (status null = sem marcação). Valor e observação só para freelancer.
  app.put('/api/admin/presenca', auth, admin, async (req, res) => {
    requireCompany(req);
    const companyId = req.user.companyId;
    const date = String(req.body.date || '');
    const personType = String(req.body.personType || '');
    const personId = String(req.body.personId || '');
    const status = req.body.status ?? null;
    if (!isValidDate(date)) throw httpError(400, 'Data inválida');
    if (!['funcionario', 'freelancer'].includes(personType)) throw httpError(400, 'Tipo de pessoa inválido');
    if (status !== null && !['presente', 'ausente', 'falta'].includes(status)) throw httpError(400, 'Situação inválida');

    let name;
    let shift = { shift_in: '', shift_out: '' };
    if (personType === 'funcionario') {
      const { rows } = await pool.query(
        `SELECT name, shift_in, shift_out FROM users WHERE id = $1 AND company_id = $2 AND active AND role IN ('admin','supervisor','user')`,
        [personId, companyId]
      );
      if (!rows[0]) throw httpError(400, 'Funcionário inválido');
      name = rows[0].name;
      shift = rows[0];
    } else {
      const { rows } = await pool.query('SELECT name, shift_in, shift_out FROM freelancers WHERE id = $1 AND company_id = $2 AND active', [
        personId,
        companyId,
      ]);
      if (!rows[0]) throw httpError(400, 'Freelancer inválido');
      name = rows[0].name;
      shift = rows[0];
    }

    if (status === null) {
      await pool.query(
        'DELETE FROM attendance WHERE company_id = $1 AND check_date = $2 AND person_type = $3 AND person_id = $4',
        [companyId, date, personType, personId]
      );
      await audit(req.user, 'presenca_limpa', `${name} ${date}`);
      return res.json({ ok: true });
    }

    const amount = personType === 'freelancer' ? money(req.body.amount) : 0;
    if (!(amount >= 0) || amount > 99999) throw httpError(400, 'Valor do dia inválido');
    const note = String(req.body.note || '').trim().slice(0, 300);
    // Horário do dia: se não for informado, usa o horário do cadastro da pessoa
    const timeIn = req.body.timeIn === undefined ? shift.shift_in || '' : cleanTime(req.body.timeIn);
    const timeOut = req.body.timeOut === undefined ? shift.shift_out || '' : cleanTime(req.body.timeOut);
    await pool.query(
      `INSERT INTO attendance (id, company_id, check_date, person_type, person_id, status, amount, note, time_in, time_out, marked_by, marked_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now())
       ON CONFLICT (company_id, check_date, person_type, person_id) DO UPDATE SET
         status = EXCLUDED.status, amount = EXCLUDED.amount, note = EXCLUDED.note,
         time_in = EXCLUDED.time_in, time_out = EXCLUDED.time_out,
         marked_by = EXCLUDED.marked_by, marked_at = now()`,
      [newId(), companyId, date, personType, personId, status, amount, note, timeIn, timeOut, req.user.id]
    );
    const extra = personType === 'freelancer' && status === 'presente' ? ` · R$ ${amount.toFixed(2)}` : '';
    await audit(req.user, 'presenca_marcada', `${name} ${date}: ${status}${extra}${note ? ` (${note})` : ''}`);
    res.json({ ok: true });
  });

  // ---------- cadastro de freelancers ----------
  app.get('/api/admin/freelancers', auth, admin, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      `SELECT ${FREE_COLS} FROM freelancers WHERE company_id = $1 ORDER BY active DESC, name`,
      [req.user.companyId]
    );
    res.json({ freelancers: rows.map(freelancerRow) });
  });

  // Foto do cadastro (só o administrador; lida sob demanda)
  app.get('/api/admin/fotos/:type/:id', auth, admin, async (req, res) => {
    requireCompany(req);
    const table = req.params.type === 'freelancer' ? 'freelancers' : req.params.type === 'funcionario' ? 'users' : null;
    if (!table) throw httpError(400, 'Tipo inválido');
    const { rows } = await pool.query(`SELECT photo, photo_consent_at FROM ${table} WHERE id = $1 AND company_id = $2`, [
      req.params.id,
      req.user.companyId,
    ]);
    if (!rows[0]) throw httpError(404, 'Cadastro não encontrado');
    res.json({ photo: rows[0].photo || '', consentAt: rows[0].photo_consent_at });
  });

  app.post('/api/admin/freelancers', auth, admin, async (req, res) => {
    requireCompany(req);
    const v = validateFreelancer(req.body);
    await pool.query(
      `INSERT INTO freelancers (id, company_id, name, phone, address, default_amount, notes, shift_in, shift_out, photo, photo_consent_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, CASE WHEN $10 = '' THEN NULL ELSE now() END)`,
      [newId(), req.user.companyId, v.name, v.phone, v.address, v.defaultAmount, v.notes, v.shiftIn, v.shiftOut, v.photo.photo]
    );
    await audit(req.user, 'freelancer_criado', v.name);
    res.status(201).json({ ok: true });
  });

  app.put('/api/admin/freelancers/:id', auth, admin, async (req, res) => {
    requireCompany(req);
    const v = validateFreelancer(req.body);
    const active = req.body.active !== false;
    const { rowCount } = await pool.query(
      `UPDATE freelancers SET name=$1, phone=$2, address=$3, default_amount=$4, notes=$5, active=$6,
                              shift_in=$11, shift_out=$12,
                              photo = CASE WHEN $9 THEN $10 ELSE photo END,
                              photo_consent_at = CASE WHEN $9 THEN (CASE WHEN $10 = '' THEN NULL ELSE now() END) ELSE photo_consent_at END
        WHERE id=$7 AND company_id=$8`,
      [v.name, v.phone, v.address, v.defaultAmount, v.notes, active, req.params.id, req.user.companyId, v.photo.set, v.photo.photo, v.shiftIn, v.shiftOut]
    );
    if (!rowCount) throw httpError(404, 'Freelancer não encontrado');
    await audit(req.user, active ? 'freelancer_editado' : 'freelancer_desativado', v.name);
    res.json({ ok: true });
  });

  // ---------- relatório por período ----------
  app.get('/api/admin/presenca/relatorio', auth, admin, async (req, res) => {
    requireCompany(req);
    const today = todayISO();
    const from = isValidDate(req.query.from) ? req.query.from : `${today.slice(0, 8)}01`;
    const to = isValidDate(req.query.to) ? req.query.to : today;
    if (from > to) throw httpError(400, 'A data inicial é depois da final');
    const days = (new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 864e5;
    if (days > MAX_RANGE_DAYS) throw httpError(400, 'Período máximo de 1 ano');
    const companyId = req.user.companyId;

    const { rows: marks } = await pool.query(
      `SELECT check_date, person_type, person_id, amount, note FROM attendance
        WHERE company_id = $1 AND status = 'presente' AND check_date BETWEEN $2 AND $3
        ORDER BY check_date`,
      [companyId, from, to]
    );
    // Faltas: tinha combinado de vir e não veio
    const { rows: absent } = await pool.query(
      `SELECT check_date, person_type, person_id, note FROM attendance
        WHERE company_id = $1 AND status = 'falta' AND check_date BETWEEN $2 AND $3
        ORDER BY check_date`,
      [companyId, from, to]
    );
    const { rows: users } = await pool.query('SELECT id, name FROM users WHERE company_id = $1', [companyId]);
    const { rows: free } = await pool.query('SELECT id, name, phone FROM freelancers WHERE company_id = $1', [companyId]);
    const userName = new Map(users.map((u) => [u.id, u.name]));
    const freeById = new Map(free.map((f) => [f.id, f]));

    const employees = new Map();
    const freelancers = new Map();
    for (const m of marks) {
      if (m.person_type === 'funcionario') {
        const name = userName.get(m.person_id) || '—';
        if (!employees.has(m.person_id)) employees.set(m.person_id, { name, dates: [] });
        employees.get(m.person_id).dates.push(m.check_date);
      } else {
        const f = freeById.get(m.person_id);
        if (!freelancers.has(m.person_id)) {
          freelancers.set(m.person_id, { name: f ? f.name : '—', phone: f ? f.phone : '', total: 0, entries: [] });
        }
        const e = freelancers.get(m.person_id);
        e.total += money(m.amount);
        e.entries.push({ date: m.check_date, amount: money(m.amount), note: m.note });
      }
    }

    res.json({
      from,
      to,
      employees: [...employees.values()].sort((a, b) => a.name.localeCompare(b.name)).map((e) => ({
        name: e.name,
        days: e.dates.length,
        dates: e.dates,
      })),
      freelancers: [...freelancers.values()]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((f) => ({
          name: f.name,
          phone: f.phone,
          days: f.entries.length,
          total: money(f.total),
          entries: f.entries,
        })),
      absences: absent.map((m) => {
        const who = m.person_type === 'funcionario' ? userName.get(m.person_id) : freeById.get(m.person_id)?.name;
        return { date: m.check_date, type: m.person_type, name: who || '—', note: m.note };
      }),
    });
  });
}

module.exports = { registerPresencaRoutes, readPhoto, cleanTime };

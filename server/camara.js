'use strict';

// Câmara fria: temperatura (2x ao dia), lotes de produção (potes), contagem diária,
// manutenção periódica, alertas e relatório para a vigilância sanitária.
const crypto = require('crypto');
const { todayISO } = require('./tasks');

const newId = () => crypto.randomUUID();
const MANAGER_ROLES = ['admin', 'supervisor'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGE_DAYS = 366;

// Faixa aceita da câmara fria (°C) e horário limite de cada verificação (horário de Brasília)
const TEMP_MIN = -15;
const TEMP_MAX = -5;
const SLOTS = [
  { period: 'almoco', label: 'Almoço', deadline: '14:00' },
  { period: 'noite', label: 'Noite', deadline: '21:00' },
];
const EXPIRY_MONTHS = 7; // validade padrão dos potes de produção
const WARN_DAYS = 15; // avisa com esta antecedência (validade e manutenção)
const ALERT_WINDOW_DAYS = 7;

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

function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

// Soma meses mantendo o dia (se o mês não tiver, usa o último dia do mês)
function addMonths(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(d, last))).toISOString().slice(0, 10);
}

function daysBetween(fromIso, toIso) {
  return Math.round((new Date(`${toIso}T00:00:00Z`) - new Date(`${fromIso}T00:00:00Z`)) / 864e5);
}

// Hora atual de Brasília ("HH:MM")
function horaAgora() {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date());
}

const num = (v) => Number(v);
const money1 = (v) => Math.round(num(v) * 10) / 10;

function tempRow(t) {
  const temp = money1(t.temp);
  return {
    period: t.period,
    temp,
    note: t.note || '',
    by: t.by_name || null,
    at: t.recorded_at,
    outOfRange: temp < TEMP_MIN || temp > TEMP_MAX,
  };
}

function batchRow(b, today) {
  const days = daysBetween(today, b.expiry_date);
  let validity = 'ok';
  if (b.status === 'ativo' && b.qty_current > 0) {
    if (days < 0) validity = 'vencido';
    else if (days <= WARN_DAYS) validity = 'vence_breve';
  }
  return {
    id: b.id,
    product: b.product,
    category: b.category,
    container: b.container,
    lot: b.lot,
    producedDate: b.produced_date,
    expiryDate: b.expiry_date,
    qtyProduced: b.qty_produced,
    qtyCurrent: b.qty_current,
    status: b.status,
    daysToExpiry: days,
    validity,
  };
}

// Situação da temperatura de um dia (usado pela tela e pela integração do Muse)
async function tempStatus(pool, companyId, date) {
  const today = todayISO();
  const agora = horaAgora();
  const { rows } = await pool.query(
    `SELECT t.period, t.temp, t.note, t.recorded_at, u.name AS by_name FROM cold_temps t
       LEFT JOIN users u ON u.id = t.recorded_by
      WHERE t.company_id = $1 AND t.log_date = $2`,
    [companyId, date]
  );
  const byPeriod = new Map(rows.map((r) => [r.period, tempRow(r)]));
  return {
    date,
    today,
    now: agora,
    range: { min: TEMP_MIN, max: TEMP_MAX },
    slots: SLOTS.map((s) => {
      const record = byPeriod.get(s.period) || null;
      return {
        period: s.period,
        label: s.label,
        deadline: s.deadline,
        record,
        // Atrasada só vale para hoje: dia passado sem registro não gera alerta de atraso
        late: date === today && !record && agora >= s.deadline,
      };
    }),
  };
}

// Registra (ou corrige) a temperatura de uma verificação, com as mesmas validações da tela.
// actor: { id, companyId, role } — dia anterior só com role admin, igual à rota da tela.
async function recordTemp(pool, audit, actor, { date, period, temp, note, via } = {}) {
  const today = todayISO();
  const logDate = date ? String(date) : today;
  const per = String(period || '');
  const value = Number(temp);
  const obs = String(note || '').trim().slice(0, 300);
  if (!isValidDate(logDate)) throw httpError(400, 'Data inválida');
  if (logDate > today) throw httpError(400, 'Não é possível registrar temperatura de um dia que ainda não chegou');
  const retroativo = logDate !== today;
  if (retroativo && actor.role !== 'admin') {
    throw httpError(403, 'Só o administrador pode registrar ou corrigir a temperatura de dias anteriores');
  }
  if (!SLOTS.some((s) => s.period === per)) throw httpError(400, 'Escolha almoço ou noite');
  if (!Number.isFinite(value) || value < -60 || value > 20) throw httpError(400, 'Temperatura inválida');
  const rounded = money1(value);
  await pool.query(
    `INSERT INTO cold_temps (id, company_id, log_date, period, temp, note, recorded_by, recorded_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,now())
     ON CONFLICT (company_id, log_date, period) DO UPDATE SET
       temp = EXCLUDED.temp, note = EXCLUDED.note, recorded_by = EXCLUDED.recorded_by, recorded_at = now()`,
    [newId(), actor.companyId, logDate, per, rounded, obs, actor.id]
  );
  const fora = rounded < TEMP_MIN || rounded > TEMP_MAX;
  await audit(
    actor,
    retroativo ? 'temperatura_ajustada' : 'temperatura_registrada',
    `${logDate} ${per}: ${rounded}°C${fora ? ' (FORA DA FAIXA)' : ''}${retroativo ? ' (dia anterior, ajuste do administrador)' : ''}${via ? ` · via ${via}` : ''}`
  );
  return { date: logDate, period: per, temp: rounded, note: obs, outOfRange: fora, range: { min: TEMP_MIN, max: TEMP_MAX } };
}

function registerCamaraRoutes(app, { pool, auth, requireRole, requirePerm, requireCompany, audit }) {
  const manager = requirePerm('camara');

  // ---------- temperatura ----------
  // Situação de hoje: cada verificação, com o horário limite e se está atrasada
  app.get('/api/camara/hoje', auth, async (req, res) => {
    requireCompany(req);
    const date = isValidDate(req.query.date) ? req.query.date : todayISO();
    const status = await tempStatus(pool, req.user.companyId, date);
    res.json({ ...status, isAdmin: req.user.role === 'admin' });
  });

  app.post('/api/camara/temperatura', auth, async (req, res) => {
    requireCompany(req);
    const r = await recordTemp(pool, audit, req.user, {
      date: req.body.date, period: req.body.period, temp: req.body.temp, note: req.body.note,
    });
    res.json({ ok: true, outOfRange: r.outOfRange });
  });

  // ---------- lotes de produção (potes) ----------
  app.get('/api/camara/lotes', auth, async (req, res) => {
    requireCompany(req);
    const status = req.query.status === 'todos' ? null : 'ativo';
    const { rows } = await pool.query(
      `SELECT * FROM cold_batches WHERE company_id = $1 ${status ? "AND status = 'ativo'" : ''}
        ORDER BY product, expiry_date, produced_date`,
      [req.user.companyId]
    );
    const today = todayISO();
    res.json({ batches: rows.map((b) => batchRow(b, today)), expiryMonths: EXPIRY_MONTHS });
  });

  // Registro da produção do dia: fabricação, validade (7 meses por padrão), lote e quantidade de potes
  app.post('/api/camara/lotes', auth, async (req, res) => {
    requireCompany(req);
    const product = String(req.body.product || '').trim().slice(0, 120);
    const category = String(req.body.category || '').trim().slice(0, 60);
    const container = String(req.body.container || '').trim().slice(0, 60);
    const lot = String(req.body.lot || '').trim().slice(0, 60);
    const producedDate = String(req.body.producedDate || todayISO());
    const expiryDate = req.body.expiryDate ? String(req.body.expiryDate) : addMonths(producedDate, EXPIRY_MONTHS);
    const qty = Math.trunc(Number(req.body.qtyProduced));
    if (!product) throw httpError(400, 'Informe o produto');
    if (!isValidDate(producedDate)) throw httpError(400, 'Data de fabricação inválida');
    if (!isValidDate(expiryDate) || expiryDate < producedDate) throw httpError(400, 'Data de validade inválida');
    if (!(qty > 0) || qty > 100000) throw httpError(400, 'Informe a quantidade de potes produzidos');
    const id = newId();
    await pool.query(
      `INSERT INTO cold_batches (id, company_id, product, category, container, lot, produced_date, expiry_date,
                                 qty_produced, qty_current, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10)`,
      [id, req.user.companyId, product, category, container, lot, producedDate, expiryDate, qty, req.user.id]
    );
    await audit(req.user, 'lote_producao', `${product} · lote ${lot || '—'} · ${qty} un. · fab. ${producedDate}`);
    res.status(201).json({ id, expiryDate });
  });

  // Descarte (vencido, estragado): zera a quantidade e registra
  app.put('/api/camara/lotes/:id/descartar', auth, manager, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query('SELECT product, lot FROM cold_batches WHERE id = $1 AND company_id = $2', [
      req.params.id,
      req.user.companyId,
    ]);
    if (!rows[0]) throw httpError(404, 'Lote não encontrado');
    await pool.query(
      "UPDATE cold_batches SET status = 'descartado', qty_current = 0 WHERE id = $1 AND company_id = $2",
      [req.params.id, req.user.companyId]
    );
    await audit(req.user, 'lote_descartado', `${rows[0].product} · lote ${rows[0].lot || '—'}`);
    res.json({ ok: true });
  });

  // ---------- contagem diária ----------
  app.get('/api/camara/contagem', auth, async (req, res) => {
    requireCompany(req);
    const date = isValidDate(req.query.date) ? req.query.date : todayISO();
    const { rows } = await pool.query(
      `SELECT b.*, c.qty AS counted FROM cold_batches b
         LEFT JOIN cold_counts c ON c.batch_id = b.id AND c.count_date = $2
        WHERE b.company_id = $1 AND b.status = 'ativo'
        ORDER BY b.product, b.expiry_date, b.produced_date`,
      [req.user.companyId, date]
    );
    res.json({
      date,
      items: rows.map((b) => ({ ...batchRow(b, date), counted: b.counted == null ? null : Number(b.counted) })),
    });
  });

  // Grava a contagem do dia: a quantidade contada vira o estoque atual de cada lote
  app.post('/api/camara/contagem', auth, async (req, res) => {
    requireCompany(req);
    const date = req.body.date ? String(req.body.date) : todayISO();
    if (!isValidDate(date)) throw httpError(400, 'Data inválida');
    const counts = Array.isArray(req.body.counts) ? req.body.counts : [];
    let saved = 0;
    for (const c of counts) {
      const qty = Math.trunc(Number(c.qty));
      if (!c.batchId || !(qty >= 0) || qty > 100000) continue;
      const { rows } = await pool.query(
        "SELECT id, product, lot FROM cold_batches WHERE id = $1 AND company_id = $2 AND status = 'ativo'",
        [c.batchId, req.user.companyId]
      );
      if (!rows[0]) continue;
      await pool.query(
        `INSERT INTO cold_counts (id, company_id, batch_id, count_date, qty, counted_by, counted_at)
         VALUES ($1,$2,$3,$4,$5,$6,now())
         ON CONFLICT (batch_id, count_date) DO UPDATE SET qty = EXCLUDED.qty, counted_by = EXCLUDED.counted_by, counted_at = now()`,
        [newId(), req.user.companyId, c.batchId, date, qty, req.user.id]
      );
      await pool.query(
        "UPDATE cold_batches SET qty_current = $1, status = CASE WHEN $1 = 0 THEN 'esgotado' ELSE status END WHERE id = $2",
        [qty, c.batchId]
      );
      saved += 1;
    }
    await audit(req.user, 'contagem_camara', `${date}: ${saved} lote(s) contado(s)`);
    res.json({ ok: true, saved });
  });

  // ---------- manutenção periódica (a cada 3 meses) ----------
  const maintenanceRow = (m, lastLogs, today) => {
    const next = m.last_done ? addMonths(m.last_done, m.interval_months) : today;
    const days = daysBetween(today, next);
    return {
      id: m.id,
      equipment: m.equipment || 'Câmara fria',
      name: m.name,
      intervalMonths: m.interval_months,
      lastDone: m.last_done,
      nextDue: next,
      status: days < 0 || !m.last_done ? 'vencida' : days <= WARN_DAYS ? 'proxima' : 'ok',
      logs: lastLogs.slice(0, 5),
    };
  };

  // Manutenções de todos os equipamentos (câmara fria, freezer, coifa, fogão, ar condicionado etc.)
  app.get(['/api/manutencao', '/api/camara/manutencao'], auth, async (req, res) => {
    requireCompany(req);
    const today = todayISO();
    const { rows } = await pool.query(
      'SELECT * FROM cold_maintenance WHERE company_id = $1 AND active ORDER BY equipment, name',
      [req.user.companyId]
    );
    const { rows: logs } = await pool.query(
      `SELECT l.maintenance_id, l.done_date, l.note, u.name AS by_name FROM cold_maintenance_logs l
         JOIN cold_maintenance m ON m.id = l.maintenance_id
         LEFT JOIN users u ON u.id = l.done_by
        WHERE m.company_id = $1 ORDER BY l.done_date DESC`,
      [req.user.companyId]
    );
    res.json({
      plans: rows.map((m) =>
        maintenanceRow(
          m,
          logs.filter((l) => l.maintenance_id === m.id).map((l) => ({ date: l.done_date, note: l.note, by: l.by_name })),
          today
        )
      ),
    });
  });

  app.post(['/api/manutencao', '/api/camara/manutencao'], auth, manager, async (req, res) => {
    requireCompany(req);
    const equipment = String(req.body.equipment || '').trim().slice(0, 80);
    const name = String(req.body.name || '').trim().slice(0, 120);
    const interval = Math.trunc(Number(req.body.intervalMonths || 3));
    if (!equipment) throw httpError(400, 'Informe o equipamento (ex.: Freezer, Coifa, Câmara fria)');
    if (!name) throw httpError(400, 'Informe o que deve ser feito na manutenção');
    if (!(interval >= 1 && interval <= 24)) throw httpError(400, 'Intervalo inválido (de 1 a 24 meses)');
    await pool.query(
      'INSERT INTO cold_maintenance (id, company_id, name, equipment, interval_months) VALUES ($1,$2,$3,$4,$5)',
      [newId(), req.user.companyId, name, equipment, interval]
    );
    await audit(req.user, 'manutencao_criada', `${equipment}: ${name} (a cada ${interval} mês(es))`);
    res.status(201).json({ ok: true });
  });

  // Registra que a manutenção foi feita (zera o prazo a partir da data informada)
  app.post(['/api/manutencao/:id/feita', '/api/camara/manutencao/:id/feita'], auth, manager, async (req, res) => {
    requireCompany(req);
    const date = req.body.date ? String(req.body.date) : todayISO();
    const note = String(req.body.note || '').trim().slice(0, 300);
    if (!isValidDate(date)) throw httpError(400, 'Data inválida');
    const { rows } = await pool.query('SELECT name, equipment FROM cold_maintenance WHERE id = $1 AND company_id = $2', [
      req.params.id,
      req.user.companyId,
    ]);
    if (!rows[0]) throw httpError(404, 'Manutenção não encontrada');
    await pool.query('UPDATE cold_maintenance SET last_done = $1 WHERE id = $2', [date, req.params.id]);
    await pool.query(
      'INSERT INTO cold_maintenance_logs (id, maintenance_id, done_date, done_by, note) VALUES ($1,$2,$3,$4,$5)',
      [newId(), req.params.id, date, req.user.id, note]
    );
    await audit(req.user, 'manutencao_feita', `${rows[0].equipment}: ${rows[0].name} em ${date}`);
    res.json({ ok: true });
  });

  // ---------- alertas (administrador e supervisor) ----------
  app.get('/api/camara/alertas', auth, manager, async (req, res) => {
    requireCompany(req);
    const companyId = req.user.companyId;
    const today = todayISO();
    const agora = horaAgora();
    const alerts = [];

    // Temperatura: verificações atrasadas (hoje) e faltantes (dias anteriores) + fora da faixa
    const from = addDays(today, -ALERT_WINDOW_DAYS);
    const { rows: temps } = await pool.query(
      `SELECT t.log_date, t.period, t.temp FROM cold_temps t
        WHERE t.company_id = $1 AND t.log_date BETWEEN $2 AND $3`,
      [companyId, from, today]
    );
    const have = new Set(temps.map((t) => `${t.log_date}|${t.period}`));
    for (let d = from; d <= today; d = addDays(d, 1)) {
      for (const s of SLOTS) {
        const passed = d < today || agora >= s.deadline;
        if (passed && !have.has(`${d}|${s.period}`)) {
          alerts.push({
            kind: 'temp_falta',
            urgent: d === today || daysBetween(d, today) <= 1,
            title: `Temperatura não verificada: ${s.label.toLowerCase()}`,
            detail: `Câmara fria, ${d.split('-').reverse().join('/')} (limite ${s.deadline})`,
            date: d,
          });
        }
      }
    }
    for (const t of temps) {
      const v = money1(t.temp);
      if (v < TEMP_MIN || v > TEMP_MAX) {
        alerts.push({
          kind: 'temp_fora',
          urgent: true,
          title: `Temperatura fora da faixa: ${v}°C`,
          detail: `Faixa aceita de ${TEMP_MIN}°C a ${TEMP_MAX}°C · ${String(t.log_date).split('-').reverse().join('/')}`,
          date: t.log_date,
        });
      }
    }

    // Validade dos lotes com estoque
    const { rows: batches } = await pool.query(
      "SELECT * FROM cold_batches WHERE company_id = $1 AND status = 'ativo' AND qty_current > 0",
      [companyId]
    );
    for (const b of batches) {
      const row = batchRow(b, today);
      if (row.validity === 'vencido') {
        alerts.push({
          kind: 'vencido',
          urgent: true,
          title: `Vencido com estoque: ${b.product}`,
          detail: `Lote ${b.lot || '—'} · venceu em ${b.expiry_date.split('-').reverse().join('/')} · ${b.qty_current} un.`,
          date: b.expiry_date,
        });
      } else if (row.validity === 'vence_breve') {
        alerts.push({
          kind: 'vence_breve',
          urgent: false,
          title: `Vence em ${row.daysToExpiry} dia(s): ${b.product}`,
          detail: `Lote ${b.lot || '—'} · ${b.qty_current} un. · vence em ${b.expiry_date.split('-').reverse().join('/')}`,
          date: b.expiry_date,
        });
      }
    }

    // Manutenção periódica
    const { rows: plans } = await pool.query(
      'SELECT * FROM cold_maintenance WHERE company_id = $1 AND active',
      [companyId]
    );
    for (const m of plans) {
      const next = m.last_done ? addMonths(m.last_done, m.interval_months) : today;
      const days = daysBetween(today, next);
      if (days < 0 || !m.last_done) {
        alerts.push({
          kind: 'manut_vencida',
          urgent: true,
          title: `Manutenção vencida: ${m.equipment || 'Câmara fria'} · ${m.name}`,
          detail: m.last_done ? `Prevista para ${next.split('-').reverse().join('/')}` : 'Ainda não foi registrada',
          date: next,
        });
      } else if (days <= WARN_DAYS) {
        alerts.push({
          kind: 'manut_proxima',
          urgent: false,
          title: `Manutenção próxima: ${m.equipment || 'Câmara fria'} · ${m.name}`,
          detail: `Prevista para ${next.split('-').reverse().join('/')} (em ${days} dia(s))`,
          date: next,
        });
      }
    }

    res.json({ alerts, urgentCount: alerts.filter((a) => a.urgent).length });
  });

  // ---------- relatório para a vigilância sanitária ----------
  app.get('/api/camara/relatorio', auth, manager, async (req, res) => {
    requireCompany(req);
    const today = todayISO();
    const from = isValidDate(req.query.from) ? req.query.from : `${today.slice(0, 8)}01`;
    const to = isValidDate(req.query.to) ? req.query.to : today;
    if (from > to) throw httpError(400, 'A data inicial é depois da final');
    if (daysBetween(from, to) > MAX_RANGE_DAYS) throw httpError(400, 'Período máximo de 1 ano');
    const companyId = req.user.companyId;

    const { rows: batches } = await pool.query(
      `SELECT * FROM cold_batches WHERE company_id = $1 AND produced_date BETWEEN $2 AND $3
        ORDER BY product, produced_date, lot`,
      [companyId, from, to]
    );
    const { rows: temps } = await pool.query(
      `SELECT t.log_date, t.period, t.temp, t.note, t.recorded_at, u.name AS by_name FROM cold_temps t
         LEFT JOIN users u ON u.id = t.recorded_by
        WHERE t.company_id = $1 AND t.log_date BETWEEN $2 AND $3
        ORDER BY t.log_date, t.period`,
      [companyId, from, to]
    );
    // Só produção e temperatura: as manutenções têm relatório próprio (/api/manutencao/relatorio)
    res.json({
      from,
      to,
      range: { min: TEMP_MIN, max: TEMP_MAX },
      batches: batches.map((b) => batchRow(b, today)),
      temps: temps.map((t) => ({ date: t.log_date, ...tempRow(t) })),
    });
  });

  // ---------- relatório de manutenção dos equipamentos (separado da produção) ----------
  app.get('/api/manutencao/relatorio', auth, manager, async (req, res) => {
    requireCompany(req);
    const today = todayISO();
    const from = isValidDate(req.query.from) ? req.query.from : `${today.slice(0, 8)}01`;
    const to = isValidDate(req.query.to) ? req.query.to : today;
    if (from > to) throw httpError(400, 'A data inicial é depois da final');
    if (daysBetween(from, to) > MAX_RANGE_DAYS) throw httpError(400, 'Período máximo de 1 ano');
    const companyId = req.user.companyId;

    const { rows: logs } = await pool.query(
      `SELECT m.equipment, m.name, l.done_date, l.note, u.name AS by_name FROM cold_maintenance_logs l
         JOIN cold_maintenance m ON m.id = l.maintenance_id
         LEFT JOIN users u ON u.id = l.done_by
        WHERE m.company_id = $1 AND l.done_date BETWEEN $2 AND $3
        ORDER BY m.equipment, l.done_date`,
      [companyId, from, to]
    );
    // Situação atual de cada manutenção (vencida, próxima ou em dia)
    const { rows: plans } = await pool.query(
      'SELECT * FROM cold_maintenance WHERE company_id = $1 AND active ORDER BY equipment, name',
      [companyId]
    );
    const status = plans.map((m) => {
      const next = m.last_done ? addMonths(m.last_done, m.interval_months) : today;
      const days = daysBetween(today, next);
      return {
        equipment: m.equipment || 'Câmara fria',
        name: m.name,
        intervalMonths: m.interval_months,
        lastDone: m.last_done,
        nextDue: next,
        status: days < 0 || !m.last_done ? 'vencida' : days <= WARN_DAYS ? 'proxima' : 'ok',
      };
    });
    res.json({
      from,
      to,
      done: logs.map((l) => ({ equipment: l.equipment || 'Câmara fria', name: l.name, date: l.done_date, note: l.note, by: l.by_name })),
      status,
    });
  });
}

module.exports = { registerCamaraRoutes, addMonths, TEMP_MIN, TEMP_MAX, SLOTS, tempStatus, recordTemp, isValidDate };

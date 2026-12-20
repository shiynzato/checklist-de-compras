'use strict';

// Tarefas agendadas (ex.: conferir validade dos extintores, limpar banheiro),
// alertas para o supervisor e relatórios.
const crypto = require('crypto');
const { SECTOR_KEYS } = require('./constants');
const { hasPerm } = require('./permissions');

const STATUSES = ['pendente', 'em_andamento', 'feito', 'nao_realizado'];
const RECURRENCES = ['none', 'daily', 'weekly', 'monthly', 'period'];
const MANAGER_ROLES = ['admin', 'supervisor'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ALERT_WINDOW_DAYS = 7;
const MAX_RANGE_DAYS = 366;
const newId = () => crypto.randomUUID();

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// ---------- datas (texto YYYY-MM-DD, sem fuso) ----------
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
function weekdayOf(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
// "Hoje" no fuso da empresa (servidor na nuvem roda em UTC; a equipe está em Brasília)
const TZ = 'America/Sao_Paulo';
function todayISO() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
}

// A tarefa acontece nesta data? (uma vez, semanal ou mensal a partir da data de início)
function taskOccursOn(task, date) {
  const start = task.start_date;
  if (date < start) return false;
  if (task.recurrence === 'none') return date === start;
  if (task.recurrence === 'daily') return true;
  if (task.recurrence === 'weekly') return weekdayOf(date) === weekdayOf(start);
  if (task.recurrence === 'monthly') return date.slice(8) === start.slice(8);
  // Por período: aparece todos os dias entre a data inicial e a final
  if (task.recurrence === 'period') return date <= task.end_date;
  return false;
}

// Quem pode ver/atualizar a tarefa: a pessoa atribuída, ou quem é do setor (se não tiver pessoa)
// "Meu dia": só o que foi designado para a própria pessoa (ou, sem pessoa definida, ao seu setor).
// Vale para todos, inclusive administrador e supervisor, que veem o resto na Gestão.
function isMine(user, task) {
  if (task.assignedUserId) return task.assignedUserId === user.id;
  return !task.personal && !!task.sector && user.sectors.includes(task.sector);
}

function canSeeTask(user, task) {
  // Lembrete pessoal: só a própria pessoa vê (nem o administrador)
  if (task.personal) return task.assignedUserId === user.id;
  if (MANAGER_ROLES.includes(user.role)) return true;
  if (task.assignedUserId) return task.assignedUserId === user.id;
  return !!task.sector && user.sectors.includes(task.sector);
}

function toOccurrence(t, date, rec) {
  return {
    taskId: t.id,
    title: t.title,
    details: t.details,
    urgent: !!t.urgent,
    recurrence: t.recurrence,
    endDate: t.end_date || null,
    sector: t.sector,
    assignedUserId: t.assigned_user_id,
    assignedName: t.assigned_name || null,
    dueDate: date,
    personal: !!t.personal,
    status: rec ? rec.status : 'pendente',
    note: rec ? rec.note : '',
    doneBy: rec ? rec.done_name || null : null,
    doneAt: rec ? rec.done_at : null,
    rescheduleTo: rec ? rec.reschedule_to : null,
    rescheduledFrom: rec ? rec.origin_date : null,
  };
}

// Lista todas as ocorrências de todas as tarefas da empresa entre duas datas
async function loadOccurrences(pool, companyId, from, to) {
  const { rows: tasks } = await pool.query(
    `SELECT t.*, u.name AS assigned_name FROM tasks t
       LEFT JOIN users u ON u.id = t.assigned_user_id
      WHERE t.company_id = $1 AND t.active`,
    [companyId]
  );
  // Tarefas por período guardam o status num único registro (na data inicial), que vale para o período todo
  const { rows: recs } = await pool.query(
    `SELECT r.*, u.name AS done_name FROM task_records r
       LEFT JOIN users u ON u.id = r.done_by
      WHERE r.company_id = $1
        AND (r.due_date BETWEEN $2 AND $3
             OR r.task_id IN (SELECT id FROM tasks WHERE company_id = $1 AND recurrence = 'period'))`,
    [companyId, from, to]
  );
  const recMap = new Map(recs.map((r) => [`${r.task_id}|${r.due_date}`, r]));
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    for (const t of tasks) {
      const period = t.recurrence === 'period';
      const rec = recMap.get(`${t.id}|${period ? t.start_date : d}`);
      if (!taskOccursOn(t, d) && !(rec && !period)) continue;
      out.push(toOccurrence(t, d, rec));
    }
  }
  return out;
}

function validateTask(body) {
  const title = String(body.title || '').trim().slice(0, 150);
  const details = String(body.details || '').trim().slice(0, 500);
  const sector = body.sector ? String(body.sector) : null;
  const assignedUserId = body.assignedUserId || null;
  const startDate = String(body.startDate || '');
  const recurrence = String(body.recurrence || 'none');
  const urgent = !!body.urgent;
  const endDate = body.endDate ? String(body.endDate) : null;
  if (!title) throw httpError(400, 'Informe o título da tarefa');
  if (!isValidDate(startDate)) throw httpError(400, 'Data inicial inválida');
  if (!RECURRENCES.includes(recurrence)) throw httpError(400, 'Repetição inválida');
  if (recurrence === 'period' && (!isValidDate(endDate) || endDate < startDate)) {
    throw httpError(400, 'Para tarefa por período, informe a data final (igual ou depois da inicial)');
  }
  if (sector && !SECTOR_KEYS.includes(sector)) throw httpError(400, 'Setor inválido');
  if (!assignedUserId && !sector) throw httpError(400, 'Escolha um funcionário ou um setor');
  return {
    title,
    details,
    sector: assignedUserId ? null : sector,
    assignedUserId,
    startDate,
    recurrence,
    urgent,
    endDate: recurrence === 'period' ? endDate : null,
  };
}

// Guarda a tarefa no catálogo (sem repetir o nome, sem diferenciar maiúsculas)
async function upsertTaskType(pool, companyId, title, details) {
  await pool.query(
    `INSERT INTO task_types (id, company_id, title, details) VALUES ($1,$2,$3,$4)
     ON CONFLICT (company_id, lower(title)) DO NOTHING`,
    [newId(), companyId, title, details]
  );
}

async function assertAssignee(pool, companyId, userId) {
  if (!userId) return;
  const { rows } = await pool.query(
    `SELECT 1 FROM users WHERE id = $1 AND company_id = $2 AND active AND role IN ('admin','supervisor','user')`,
    [userId, companyId]
  );
  if (!rows[0]) throw httpError(400, 'Funcionário inválido');
}

function registerTaskRoutes(app, { pool, auth, requireRole, requirePerm, requireCompany, audit }) {
  const manager = requirePerm('tarefas');
  const relatorios = requirePerm('relatorios');

  // ---------- "Meu dia" (todas as pessoas) ----------
  app.get('/api/tasks/mine', auth, async (req, res) => {
    requireCompany(req);
    const date = isValidDate(req.query.date) ? req.query.date : todayISO();
    const today = todayISO();
    const occ = (await loadOccurrences(pool, req.user.companyId, date, date)).filter((o) => isMine(req.user, o));
    // Pendências de dias anteriores: da pessoa, nos últimos 7 dias; lembretes pessoais, até serem feitos
    const late = (o) => o.status !== 'feito' && o.status !== 'nao_realizado' && (!o.endDate || o.dueDate === o.endDate);
    const recent = (await loadOccurrences(pool, req.user.companyId, addDays(today, -ALERT_WINDOW_DAYS), addDays(today, -1)))
      .filter((o) => !o.personal && isMine(req.user, o) && late(o));
    const mineOld = (await loadOccurrences(pool, req.user.companyId, addDays(today, -365), addDays(today, -1)))
      .filter((o) => o.personal && isMine(req.user, o) && late(o));
    res.json({ date, tasks: occ, overdue: [...recent, ...mineOld] });
  });

  // Lembrete pessoal: qualquer pessoa cria para si (ex.: "comprar embalagem" na semana que vem)
  app.post('/api/tasks/personal', auth, async (req, res) => {
    requireCompany(req);
    const title = String(req.body.title || '').trim().slice(0, 150);
    const details = String(req.body.details || '').trim().slice(0, 500);
    const date = String(req.body.date || '');
    if (!title) throw httpError(400, 'Escreva o que precisa ser feito');
    if (!isValidDate(date)) throw httpError(400, 'Informe o dia em que quer ser lembrado');
    await pool.query(
      `INSERT INTO tasks (id, company_id, title, details, sector, assigned_user_id, start_date, recurrence, urgent, personal)
       VALUES ($1,$2,$3,$4,NULL,$5,$6,'none',FALSE,TRUE)`,
      [newId(), req.user.companyId, title, details, req.user.id, date]
    );
    res.status(201).json({ ok: true });
  });

  // Só a própria pessoa apaga o próprio lembrete
  app.delete('/api/tasks/personal/:id', auth, async (req, res) => {
    requireCompany(req);
    const { rowCount } = await pool.query(
      'DELETE FROM tasks WHERE id = $1 AND company_id = $2 AND personal AND assigned_user_id = $3',
      [req.params.id, req.user.companyId, req.user.id]
    );
    if (!rowCount) throw httpError(404, 'Lembrete não encontrado');
    res.json({ ok: true });
  });

  // Recados do dia que valem hoje (para todos)
  app.get('/api/messages/today', auth, async (req, res) => {
    requireCompany(req);
    const today = todayISO();
    const { rows } = await pool.query(
      `SELECT id, text, start_date, end_date FROM day_messages
        WHERE company_id = $1 AND start_date <= $2 AND end_date >= $2 ORDER BY created_at`,
      [req.user.companyId, today]
    );
    res.json({ messages: rows.map((r) => ({ id: r.id, text: r.text, startDate: r.start_date, endDate: r.end_date })) });
  });

  // Funcionário (ou gestor) atualiza o status de uma ocorrência
  app.put('/api/tasks/:id/occurrence', auth, async (req, res) => {
    requireCompany(req);
    const date = String(req.body.date || '');
    const status = String(req.body.status || '');
    const note = String(req.body.note || '').trim().slice(0, 300);
    const newDate = req.body.newDate ? String(req.body.newDate) : null;
    if (!isValidDate(date)) throw httpError(400, 'Data inválida');
    if (!STATUSES.includes(status)) throw httpError(400, 'Status inválido');

    const { rows } = await pool.query(
      `SELECT t.*, u.name AS assigned_name FROM tasks t LEFT JOIN users u ON u.id = t.assigned_user_id
        WHERE t.id = $1 AND t.company_id = $2 AND t.active`,
      [req.params.id, req.user.companyId]
    );
    const task = rows[0];
    if (!task) throw httpError(404, 'Tarefa não encontrada');
    const occ = toOccurrence(task, date, null);
    if (!canSeeTask(req.user, occ)) throw httpError(404, 'Tarefa não encontrada para você');

    // Tarefa por período tem um único status (guardado na data inicial)
    const key = task.recurrence === 'period' ? task.start_date : date;
    const { rows: existing } = await pool.query(
      'SELECT * FROM task_records WHERE task_id = $1 AND due_date = $2',
      [task.id, key]
    );
    if (!taskOccursOn(task, date) && !existing[0]) throw httpError(404, 'Esta tarefa não existe nesta data');

    if (status === 'nao_realizado' && task.recurrence === 'period') {
      throw httpError(400, 'Tarefa por período não é remarcada: marque como em andamento ou feito');
    }
    if (status === 'nao_realizado') {
      if (!isValidDate(newDate)) throw httpError(400, 'Informe a nova data em que a tarefa será feita');
      if (newDate <= date) throw httpError(400, 'A nova data precisa ser depois da data atual');
    }
    const reschedule = status === 'nao_realizado' ? newDate : null;
    const doneAt = status === 'pendente' ? null : new Date();
    const doneBy = status === 'pendente' ? null : req.user.id;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Remove a cópia pendente criada por uma remarcação anterior, se ainda não foi mexida
      await client.query(
        `DELETE FROM task_records WHERE task_id = $1 AND origin_date = $2 AND status = 'pendente' AND due_date <> $2`,
        [task.id, key]
      );
      await client.query(
        `INSERT INTO task_records (id, company_id, task_id, due_date, status, note, reschedule_to, done_by, done_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (task_id, due_date) DO UPDATE SET
           status = EXCLUDED.status, note = EXCLUDED.note, reschedule_to = EXCLUDED.reschedule_to,
           done_by = EXCLUDED.done_by, done_at = EXCLUDED.done_at`,
        [newId(), req.user.companyId, task.id, key, status, note, reschedule, doneBy, doneAt]
      );
      if (reschedule) {
        await client.query(
          `INSERT INTO task_records (id, company_id, task_id, due_date, status, origin_date)
           VALUES ($1,$2,$3,$4,'pendente',$5)
           ON CONFLICT (task_id, due_date) DO NOTHING`,
          [newId(), req.user.companyId, task.id, reschedule, date]
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    const labels = { pendente: 'pendente', em_andamento: 'em andamento', feito: 'feito', nao_realizado: 'não realizado' };
    const extra = reschedule ? ` → remarcada para ${reschedule}` : '';
    await audit(req.user, 'tarefa_atualizada', `${task.title} (${date}) → ${labels[status]}${extra}`);
    res.json({ ok: true });
  });

  // ---------- gestão (admin e supervisor) ----------
  // Catálogo: tarefas já cadastradas, para escolher em vez de criar outra com o mesmo nome
  app.get('/api/admin/task-types', auth, manager, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      'SELECT id, title, details FROM task_types WHERE company_id = $1 ORDER BY lower(title)',
      [req.user.companyId]
    );
    res.json({ types: rows.map((r) => ({ id: r.id, title: r.title, details: r.details })) });
  });

  app.get('/api/admin/tasks', auth, manager, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      `SELECT t.*, u.name AS assigned_name FROM tasks t LEFT JOIN users u ON u.id = t.assigned_user_id
        WHERE t.company_id = $1 ORDER BY t.active DESC, t.title`,
      [req.user.companyId]
    );
    res.json({
      tasks: rows.map((t) => ({
        id: t.id,
        title: t.title,
        details: t.details,
        sector: t.sector,
        assignedUserId: t.assigned_user_id,
        assignedName: t.assigned_name,
        startDate: t.start_date,
        endDate: t.end_date,
        recurrence: t.recurrence,
        urgent: t.urgent,
        active: t.active,
      })),
    });
  });

  app.post('/api/admin/tasks', auth, manager, async (req, res) => {
    requireCompany(req);
    const v = validateTask(req.body);
    await assertAssignee(pool, req.user.companyId, v.assignedUserId);
    await upsertTaskType(pool, req.user.companyId, v.title, v.details);
    const { rows } = await pool.query(
      `INSERT INTO tasks (id, company_id, title, details, sector, assigned_user_id, start_date, recurrence, urgent, end_date)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [newId(), req.user.companyId, v.title, v.details, v.sector, v.assignedUserId, v.startDate, v.recurrence, v.urgent, v.endDate]
    );
    await audit(req.user, 'tarefa_criada', v.title);
    res.status(201).json({ id: rows[0].id });
  });

  app.put('/api/admin/tasks/:id', auth, manager, async (req, res) => {
    requireCompany(req);
    const v = validateTask(req.body);
    await assertAssignee(pool, req.user.companyId, v.assignedUserId);
    const active = req.body.active !== false;
    await upsertTaskType(pool, req.user.companyId, v.title, v.details);
    const { rowCount } = await pool.query(
      `UPDATE tasks SET title=$1, details=$2, sector=$3, assigned_user_id=$4, start_date=$5,
                        recurrence=$6, urgent=$7, active=$8, end_date=$9
        WHERE id=$10 AND company_id=$11`,
      [v.title, v.details, v.sector, v.assignedUserId, v.startDate, v.recurrence, v.urgent, active, v.endDate, req.params.id, req.user.companyId]
    );
    if (!rowCount) throw httpError(404, 'Tarefa não encontrada');
    await audit(req.user, active ? 'tarefa_editada' : 'tarefa_desativada', v.title);
    res.json({ ok: true });
  });

  // Exclui a tarefa e todo o histórico dela (os registros são apagados junto)
  app.delete('/api/admin/tasks/:id', auth, manager, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query('SELECT title FROM tasks WHERE id = $1 AND company_id = $2', [
      req.params.id,
      req.user.companyId,
    ]);
    if (!rows[0]) throw httpError(404, 'Tarefa não encontrada');
    await pool.query('DELETE FROM tasks WHERE id = $1 AND company_id = $2', [req.params.id, req.user.companyId]);
    await audit(req.user, 'tarefa_excluida', rows[0].title);
    res.json({ ok: true });
  });

  // Recados do dia (só o administrador escreve): aparecem para todos entre as datas escolhidas
  app.get('/api/admin/messages', auth, requireRole('admin'), async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      'SELECT id, text, start_date, end_date FROM day_messages WHERE company_id = $1 ORDER BY end_date DESC, created_at DESC',
      [req.user.companyId]
    );
    res.json({ messages: rows.map((r) => ({ id: r.id, text: r.text, startDate: r.start_date, endDate: r.end_date })) });
  });

  app.post('/api/admin/messages', auth, requireRole('admin'), async (req, res) => {
    requireCompany(req);
    const text = String(req.body.text || '').trim().slice(0, 500);
    const startDate = String(req.body.startDate || '');
    const endDate = String(req.body.endDate || startDate);
    if (!text) throw httpError(400, 'Escreva o recado');
    if (!isValidDate(startDate) || !isValidDate(endDate)) throw httpError(400, 'Informe as datas do recado');
    if (endDate < startDate) throw httpError(400, 'A data final é antes da inicial');
    if ((new Date(`${endDate}T00:00:00Z`) - new Date(`${startDate}T00:00:00Z`)) / 864e5 > MAX_RANGE_DAYS) {
      throw httpError(400, 'Um recado pode valer no máximo 1 ano');
    }
    await pool.query(
      'INSERT INTO day_messages (id, company_id, text, start_date, end_date, created_by) VALUES ($1,$2,$3,$4,$5,$6)',
      [newId(), req.user.companyId, text, startDate, endDate, req.user.id]
    );
    await audit(req.user, 'recado_criado', `${startDate} a ${endDate}: ${text.slice(0, 80)}`);
    res.status(201).json({ ok: true });
  });

  app.delete('/api/admin/messages/:id', auth, requireRole('admin'), async (req, res) => {
    requireCompany(req);
    const { rowCount } = await pool.query('DELETE FROM day_messages WHERE id = $1 AND company_id = $2', [
      req.params.id,
      req.user.companyId,
    ]);
    if (!rowCount) throw httpError(404, 'Recado não encontrado');
    await audit(req.user, 'recado_excluido', req.params.id);
    res.json({ ok: true });
  });

  // Painel do dia: todas as tarefas da equipe com status de cada pessoa (lembretes pessoais ficam de fora)
  app.get('/api/tasks/board', auth, manager, async (req, res) => {
    requireCompany(req);
    const date = isValidDate(req.query.date) ? req.query.date : todayISO();
    const occ = await loadOccurrences(pool, req.user.companyId, date, date);
    res.json({ date, tasks: occ.filter((o) => !o.personal) });
  });

  // Alertas: o que deveria ter sido feito e não foi (últimos dias), com destaque para urgentes
  app.get('/api/tasks/alerts', auth, manager, async (req, res) => {
    requireCompany(req);
    const today = todayISO();
    const occ = await loadOccurrences(pool, req.user.companyId, addDays(today, -ALERT_WINDOW_DAYS), today);
    // Regra: "não realizado" aparece no dia; "não verificado" aparece quando a data já passou sem feito.
    // Tarefa de hoje ainda pendente não é alerta, porque o dia ainda não acabou.
    const alerts = occ
      .filter((o) => !o.personal)
      .filter((o) => o.status !== 'feito' && (o.status === 'nao_realizado' || o.dueDate < today))
      .filter((o) => !o.endDate || o.dueDate === o.endDate) // tarefa por período: alerta só no último dia
      .map((o) => ({
        ...o,
        kind: o.status === 'nao_realizado' ? 'nao_realizado' : 'nao_verificado',
      }))
      .sort((a, b) => (b.urgent - a.urgent) || b.dueDate.localeCompare(a.dueDate));
    res.json({ alerts, urgentCount: alerts.filter((a) => a.urgent).length });
  });

  // ---------- relatórios ----------
  app.get('/api/reports', auth, relatorios, async (req, res) => {
    requireCompany(req);
    const today = todayISO();
    const from = isValidDate(req.query.from) ? req.query.from : `${today.slice(0, 8)}01`;
    const to = isValidDate(req.query.to) ? req.query.to : today;
    if (from > to) throw httpError(400, 'A data inicial é depois da final');
    const days = (new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 864e5;
    if (days > MAX_RANGE_DAYS) throw httpError(400, 'Período máximo de 1 ano');
    const companyId = req.user.companyId;

    const requested = await pool.query(
      `SELECT i.name, i.sector, c.check_date, c.qty, c.note, c.bought, c.sent_at, u.name AS requested_by
         FROM checks c JOIN items i ON i.id = c.item_id LEFT JOIN users u ON u.id = c.checked_by
        WHERE c.company_id = $1 AND c.status = 'comprar' AND c.confirmed_at IS NOT NULL
          AND c.check_date BETWEEN $2 AND $3
        ORDER BY c.check_date DESC, i.name`,
      [companyId, from, to]
    );
    const bought = await pool.query(
      `SELECT i.name, i.sector, c.check_date, c.qty, c.bought_at, u.name AS bought_by
         FROM checks c JOIN items i ON i.id = c.item_id LEFT JOIN users u ON u.id = c.bought_by
        WHERE c.company_id = $1 AND c.bought
          AND (c.bought_at AT TIME ZONE '${TZ}')::date BETWEEN $2::date AND $3::date
        ORDER BY c.bought_at DESC`,
      [companyId, from, to]
    );
    const top = await pool.query(
      `SELECT i.name, i.sector, COUNT(*)::int AS vezes
         FROM checks c JOIN items i ON i.id = c.item_id
        WHERE c.company_id = $1 AND c.status = 'comprar' AND c.confirmed_at IS NOT NULL
          AND c.check_date BETWEEN $2 AND $3
        GROUP BY i.name, i.sector ORDER BY vezes DESC, i.name LIMIT 15`,
      [companyId, from, to]
    );
    const occ = (await loadOccurrences(pool, companyId, from, to)).filter((o) => !o.personal);

    res.json({
      empresa: {
        nome: req.user.companyName || '',
        codigo: req.user.companySlug || '',
        cnpj: req.user.companyCnpj || '',
      },
      from,
      to,
      requested: requested.rows.map((r) => ({
        name: r.name, sector: r.sector, date: r.check_date, qty: r.qty, note: r.note,
        bought: r.bought, sentAt: r.sent_at, requestedBy: r.requested_by,
      })),
      bought: bought.rows.map((r) => ({
        name: r.name, sector: r.sector, date: r.check_date, qty: r.qty, boughtAt: r.bought_at, boughtBy: r.bought_by,
      })),
      topItems: top.rows.map((r) => ({ name: r.name, sector: r.sector, times: r.vezes })),
      tasks: {
        done: occ.filter((o) => o.status === 'feito'),
        // Não realizadas: só o administrador vê este relatório
        notDone: hasPerm(req.user, 'nao_realizadas') ? occ.filter((o) => o.status !== 'feito' && o.dueDate < today) : null,
      },
    });
  });

  // Tarefas do relatório com período próprio: feitas, pendentes (não feitas até hoje) ou todas
  app.get('/api/reports/tarefas', auth, relatorios, async (req, res) => {
    requireCompany(req);
    const today = todayISO();
    const from = isValidDate(req.query.from) ? req.query.from : `${today.slice(0, 8)}01`;
    const to = isValidDate(req.query.to) ? req.query.to : today;
    if (from > to) throw httpError(400, 'A data inicial é depois da final');
    const days = (new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 864e5;
    if (days > MAX_RANGE_DAYS) throw httpError(400, 'Período máximo de 1 ano');
    const filter = ['feitas', 'pendentes', 'todas'].includes(req.query.filter) ? req.query.filter : 'todas';

    const occ = (await loadOccurrences(pool, req.user.companyId, from, to)).filter((o) => !o.personal);
    let tasks = occ;
    if (filter === 'feitas') tasks = occ.filter((o) => o.status === 'feito');
    // Pendente: não foi feita e o dia já chegou (inclui hoje)
    if (filter === 'pendentes') tasks = occ.filter((o) => o.status !== 'feito' && o.dueDate <= today);
    tasks.sort((a, b) => (a.dueDate < b.dueDate ? 1 : a.dueDate > b.dueDate ? -1 : a.title.localeCompare(b.title)));

    res.json({
      empresa: {
        nome: req.user.companyName || '',
        codigo: req.user.companySlug || '',
        cnpj: req.user.companyCnpj || '',
      },
      from,
      to,
      filter,
      tasks: tasks.map((o) => ({
        title: o.title,
        date: o.dueDate,
        status: o.status,
        sector: o.sector,
        assignedName: o.assignedName,
        doneBy: o.doneBy,
        doneAt: o.doneAt,
        rescheduleTo: o.rescheduleTo,
        note: o.note,
      })),
    });
  });
}

module.exports = { registerTaskRoutes, taskOccursOn, isValidDate, addDays, todayISO, STATUSES, validateTask, assertAssignee, upsertTaskType };

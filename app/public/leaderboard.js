import { LEADERBOARD } from './leaderboard-config.js';

const BOARD_SIZE = 10;
const RUN_SECONDS = 90;
const PLAYER_KEY = 'gattlen-flow:leaderboard-player';

const words = {
  saving: 'Wird gespeichert …',
  submit: 'Eintragen ↗',
  loading: 'Rangliste wird geladen …',
  error: 'Die Rangliste ist gerade nicht erreichbar. Versuch es später nochmal.',
  notConfigured: 'Die Rangliste ist noch nicht verbunden.',
  tooMany: 'Zu viele Einträge in kurzer Zeit. Versuch es später nochmal.',
  empty: 'Noch keine Einträge. Sei die erste Person auf der Rangliste!',
  yourRank: 'Dein Platz: {rank} von {total}',
  you: 'DU'
};

const configured = () => Boolean(LEADERBOARD.url && LEADERBOARD.key);
const levelsText = n => n + (Number(n) === 1 ? ' Level' : ' Levels');
const movesText = n => n + (Number(n) === 1 ? ' Zug' : ' Züge');

async function rpc(name, body) {
  const response = await fetch(LEADERBOARD.url.replace(/\/+$/, '') + '/rest/v1/rpc/' + name, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: LEADERBOARD.key,
      // Alte "anon"-Schlüssel (JWT) brauchen zusätzlich Authorization. Neue "sb_publishable_"-Schlüssel nicht.
      ...(LEADERBOARD.key.startsWith('sb_') ? {} : { Authorization: 'Bearer ' + LEADERBOARD.key })
    },
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(text.includes('too_many_entries') ? 'tooMany' : 'error');
  }
  return response.json();
}

function readPlayer() {
  try { const v = JSON.parse(localStorage.getItem(PLAYER_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
function writePlayer(value) {
  try { localStorage.setItem(PLAYER_KEY, JSON.stringify({ ...readPlayer(), ...value })); } catch {}
}

// Rangliste: Wer in 1:30 Minuten die meisten Levels schafft, steht zuoberst.
// getRun() liefert die zuletzt beendete Runde: { id, levels, moves, hints } oder null.
export function setupLeaderboard({ getRun, onContinue }) {
  const $ = id => document.getElementById(id);
  const dialog = $('board-dialog');
  const form = $('board-form');
  const list = $('board-list');
  const message = $('board-message');
  const submit = $('board-submit');
  let lastResult = null, busy = false;

  function show(view) {
    $('board-entry').hidden = view !== 'form';
    $('board-view').hidden = view !== 'list';
  }
  function setMessage(key) {
    message.textContent = key ? words[key] : '';
    message.hidden = !key;
  }
  function row(rank, name, levels, moves, mine) {
    const li = document.createElement('li');
    if (mine) li.className = 'mine';
    const r = document.createElement('span'); r.className = 'board-rank'; r.textContent = rank;
    const n = document.createElement('span'); n.className = 'board-name'; n.textContent = name;
    if (mine) { const you = document.createElement('small'); you.textContent = words.you; n.append(' ', you); }
    const m = document.createElement('span'); m.className = 'board-moves'; m.textContent = movesText(moves);
    const l = document.createElement('strong'); l.textContent = levelsText(levels);
    li.append(r, n, m, l);
    return li;
  }

  async function loadBoard() {
    show('list');
    list.replaceChildren();
    $('board-rank').hidden = true;
    if (!configured()) { setMessage('notConfigured'); return; }
    setMessage('loading');
    try {
      const rows = await rpc('gattlen_flow_board', { p_limit: BOARD_SIZE });
      let marked = false;
      for (const entry of rows) {
        const mine = Boolean(lastResult) && !marked && Number(entry.rank) === lastResult.rank && entry.name === lastResult.name;
        if (mine) marked = true;
        list.append(row(entry.rank, entry.name, entry.levels, entry.moves, mine));
      }
      if (lastResult && !marked) {
        const gap = document.createElement('li'); gap.className = 'board-gap'; gap.textContent = '…';
        list.append(gap, row(lastResult.rank, lastResult.name, lastResult.levels, lastResult.moves, true));
      }
      if (lastResult) {
        $('board-rank').textContent = words.yourRank.replace('{rank}', lastResult.rank).replace('{total}', lastResult.total);
        $('board-rank').hidden = false;
      }
      setMessage(rows.length ? '' : 'empty');
    } catch {
      setMessage('error');
    }
  }

  function open() {
    const run = getRun();
    const saved = readPlayer();
    const fresh = run && saved.submitted !== run.id;
    setMessage('');
    $('board-score-box').hidden = !fresh;
    if (fresh) {
      $('board-score').textContent = levelsText(run.levels);
      $('board-score-moves').textContent = movesText(run.moves) + (run.hints ? ' · ' + run.hints + (run.hints === 1 ? ' Tipp' : ' Tipps') : '');
    }
    if (!$('board-name').value) $('board-name').value = saved.name || '';
    if (!$('board-email').value) $('board-email').value = saved.email || '';
    if (fresh) { lastResult = null; show('form'); }
    else loadBoard();
    if (!dialog.open) dialog.showModal();
    if (fresh) (!$('board-name').value ? $('board-name') : submit).focus();
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    const run = getRun();
    if (!run) return;
    const name = $('board-name').value.trim().replace(/\s+/g, ' ');
    const email = $('board-email').value.trim();
    if (!configured()) { setMessage('notConfigured'); return; }
    busy = true; submit.disabled = true; submit.textContent = words.saving; setMessage('');
    try {
      const [result] = await rpc('gattlen_flow_submit', {
        p_name: name, p_email: email, p_levels: run.levels, p_moves: run.moves, p_hints: run.hints, p_seconds: RUN_SECONDS
      });
      writePlayer({ name, email, submitted: run.id });
      lastResult = { name, rank: Number(result.rank), levels: result.best_levels, moves: result.best_moves, total: Number(result.total) };
      $('board-score-box').hidden = true;
      await loadBoard();
    } catch (error) {
      setMessage(error.message === 'tooMany' ? 'tooMany' : 'error');
    } finally {
      busy = false; submit.disabled = false; submit.textContent = words.submit;
    }
  });

  document.querySelectorAll('[data-board]').forEach(button => button.addEventListener('click', () => {
    const win = $('win-dialog');
    if (win?.open) win.close();
    open();
  }));
  $('board-view-only').addEventListener('click', () => loadBoard());
  $('board-again').addEventListener('click', () => { dialog.close(); onContinue?.(); });

  return { open };
}

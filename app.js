(function() {
  'use strict';

  // API base — works locally and after deploy
  const API = 'port/8000'.startsWith('__') ? 'http://localhost:8000' : 'port/8000';

  // State
  let player = null;
  let selectedChar = null;
  let myScore = 0;
  let enemyScore = 0;

  // DOM
  const screenReg = document.getElementById('screen-register');
  const screenHours = document.getElementById('screen-hours');
  const screenMain = document.getElementById('screen-main');
  const inputNickname = document.getElementById('input-nickname');
  const nicknameHint = document.getElementById('nickname-hint');
  const btnRegister = document.getElementById('btn-register');
  const inputHours = document.getElementById('input-hours');
  const btnSetHours = document.getElementById('btn-set-hours');
  const playerNameEl = document.getElementById('player-name');
  const playerHoursEl = document.getElementById('player-hours');
  const eloValueEl = document.getElementById('elo-value');
  const eloBarFill = document.getElementById('elo-bar-fill');
  const statMatches = document.getElementById('stat-matches');
  const statWins = document.getElementById('stat-wins');
  const statLosses = document.getElementById('stat-losses');
  const myScoreEl = document.getElementById('my-score');
  const enemyScoreEl = document.getElementById('enemy-score');
  const eloPreview = document.getElementById('elo-preview');
  const eloPreviewText = document.getElementById('elo-preview-text');
  const btnRecord = document.getElementById('btn-record');
  const historyList = document.getElementById('history-list');
  const leaderboardEl = document.getElementById('leaderboard');
  const toast = document.getElementById('toast');
  const toastText = document.getElementById('toast-text');

  // ---- API Calls ----
  async function apiCall(path, method = 'GET', body = null) {
    const opts = { method, headers: { 'Content-Type': 'application/json' } };
    if (body) opts.body = JSON.stringify(body);
    const res = await fetch(`${API}${path}`, opts);
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || 'Ошибка сервера');
    return data;
  }

  // ---- Screens ----
  function showScreen(screen) {
    screenReg.classList.add('hidden');
    screenHours.classList.add('hidden');
    screenMain.classList.add('hidden');
    screen.classList.remove('hidden');
  }

  // ---- Init ----
  async function init() {
    try {
      const me = await apiCall('/api/me');
      if (me.logged_in) {
        player = me;
        if (me.hours === 0) {
          showScreen(screenHours);
        } else {
          showScreen(screenMain);
          updateDashboard();
          loadHistory();
          loadLeaderboard();
        }
      } else {
        showScreen(screenReg);
      }
    } catch (e) {
      showScreen(screenReg);
    }
  }

  // ---- Registration ----
  btnRegister.addEventListener('click', async () => {
    const nickname = inputNickname.value.trim();
    if (!nickname || nickname.length < 2) {
      nicknameHint.textContent = 'Минимум 2 символа';
      return;
    }
    nicknameHint.textContent = '';
    btnRegister.disabled = true;

    try {
      const result = await apiCall('/api/register', 'POST', { nickname });
      player = { ...result, elo: 0, hours: 0, matches_played: 0, wins: 0, losses: 0 };
      if (result.already_registered) {
        const me = await apiCall('/api/me');
        player = me;
        if (me.hours === 0) {
          showScreen(screenHours);
        } else {
          showScreen(screenMain);
          updateDashboard();
          loadHistory();
          loadLeaderboard();
        }
      } else {
        showScreen(screenHours);
      }
    } catch (e) {
      nicknameHint.textContent = e.message;
    } finally {
      btnRegister.disabled = false;
    }
  });

  inputNickname.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') btnRegister.click();
  });

  // ---- Set Hours ----
  btnSetHours.addEventListener('click', async () => {
    const hours = parseInt(inputHours.value) || 0;
    if (hours < 0) return;
    btnSetHours.disabled = true;

    try {
      await apiCall('/api/me/hours', 'POST', { hours });
      player.hours = hours;
      showScreen(screenMain);
      updateDashboard();
      loadHistory();
      loadLeaderboard();
    } catch (e) {
      alert(e.message);
    } finally {
      btnSetHours.disabled = false;
    }
  });

  inputHours.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') btnSetHours.click();
  });

  // ---- Dashboard ----
  function updateDashboard() {
    if (!player) return;
    playerNameEl.textContent = player.nickname;
    playerHoursEl.textContent = `${player.hours} ч. в игре`;
    eloValueEl.textContent = formatNumber(player.elo);
    statMatches.textContent = player.matches_played;
    statWins.textContent = player.wins;
    statLosses.textContent = player.losses;

    // ELO bar (max 100,000,000)
    const pct = Math.min(100, (player.elo / 100000000) * 100);
    eloBarFill.style.width = pct + '%';
  }

  function formatNumber(n) {
    return n.toLocaleString('ru-RU');
  }

  // ---- Tabs ----
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      document.querySelectorAll('.tab-content').forEach(tc => tc.classList.add('hidden'));
      document.getElementById('tab-' + tab.dataset.tab).classList.remove('hidden');

      if (tab.dataset.tab === 'leaderboard') loadLeaderboard();
      if (tab.dataset.tab === 'history') loadHistory();
    });
  });

  // ---- Character Selection ----
  document.querySelectorAll('.char-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.char-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      selectedChar = btn.dataset.char;
    });
  });

  // ---- Score Pickers ----
  function updateScores() {
    myScoreEl.textContent = myScore;
    enemyScoreEl.textContent = enemyScore;
    updateEloPreview();
  }

  function updateEloPreview() {
    const isValidScore =
      (myScore === 5 && enemyScore >= 0 && enemyScore <= 4) ||
      (enemyScore === 5 && myScore >= 0 && myScore <= 4);

    if (!isValidScore) {
      eloPreview.hidden = true;
      return;
    }

    let change = 0;
    if (myScore === 5) {
      change = { 0: 50, 1: 40, 2: 30, 3: 20, 4: 10 }[enemyScore] || 0;
    } else {
      change = { 0: -50, 1: -40, 2: -30, 3: -20, 4: -10 }[myScore] || 0;
    }

    eloPreview.hidden = false;
    eloPreview.className = 'elo-preview ' + (change > 0 ? 'win' : 'lose');
    eloPreviewText.textContent = change > 0 ? `+${change} ELO` : `${change} ELO`;
  }

  document.querySelectorAll('.score-plus').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.target;
      if (target === 'my-score' && myScore < 5) myScore++;
      if (target === 'enemy-score' && enemyScore < 5) enemyScore++;
      updateScores();
    });
  });

  document.querySelectorAll('.score-minus').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.target;
      if (target === 'my-score' && myScore > 0) myScore--;
      if (target === 'enemy-score' && enemyScore > 0) enemyScore--;
      updateScores();
    });
  });

  // ---- Record Match ----
  btnRecord.addEventListener('click', async () => {
    if (!selectedChar) {
      showToast('Выбери персонажа!', 'lose');
      return;
    }

    const isValid =
      (myScore === 5 && enemyScore >= 0 && enemyScore <= 4) ||
      (enemyScore === 5 && myScore >= 0 && myScore <= 4);

    if (!isValid) {
      showToast('Один из счетов должен быть 5', 'lose');
      return;
    }

    btnRecord.disabled = true;

    try {
      const result = await apiCall('/api/match', 'POST', {
        my_score: myScore,
        enemy_score: enemyScore,
        character: selectedChar
      });

      player.elo = result.new_elo;
      player.matches_played++;
      if (result.is_win) player.wins++;
      else player.losses++;

      updateDashboard();

      const changeStr = result.elo_change > 0 ? `+${result.elo_change}` : result.elo_change;
      showToast(
        result.is_win ? `Победа! ${changeStr} ELO` : `Поражение ${changeStr} ELO`,
        result.is_win ? 'win' : 'lose'
      );

      // Animate ELO badge
      eloValueEl.classList.add('pop');
      setTimeout(() => eloValueEl.classList.remove('pop'), 300);

      // Reset score
      myScore = 0;
      enemyScore = 0;
      updateScores();

      loadHistory();
    } catch (e) {
      showToast(e.message, 'lose');
    } finally {
      btnRecord.disabled = false;
    }
  });

  // ---- History ----
  async function loadHistory() {
    try {
      const matches = await apiCall('/api/matches');
      if (matches.length === 0) {
        historyList.innerHTML = '<p class="empty-state">Матчей пока нет</p>';
        return;
      }

      const charColors = {
        'Боня': '#f472b6',
        'Карамелька': '#fb923c',
        'Коржик': '#60a5fa',
        'Компот': '#a78bfa'
      };

      historyList.innerHTML = matches.map(m => {
        const isPositive = m.elo_change > 0;
        const changeStr = isPositive ? `+${m.elo_change}` : m.elo_change;
        const color = charColors[m.character] || '#888';
        return `
          <div class="history-item">
            <div class="history-char" style="background:${color}">${m.character[0]}</div>
            <div class="history-info">
              <span class="history-score">${m.my_score} : ${m.enemy_score}</span>
              <span class="history-char-name">${m.character}</span>
            </div>
            <span class="history-elo ${isPositive ? 'positive' : 'negative'}">${changeStr}</span>
          </div>
        `;
      }).join('');
    } catch (e) {
      historyList.innerHTML = '<p class="empty-state">Ошибка загрузки</p>';
    }
  }

  // ---- Leaderboard ----
  async function loadLeaderboard() {
    try {
      const players = await apiCall('/api/leaderboard');
      if (players.length === 0) {
        leaderboardEl.innerHTML = '<p class="empty-state">Пока нет игроков</p>';
        return;
      }

      leaderboardEl.innerHTML = players.map((p, i) => {
        const medals = ['🥇', '🥈', '🥉'];
        const rankDisplay = i < 3 ? medals[i] : (i + 1);
        return `
          <div class="lb-item">
            <div class="lb-rank">${rankDisplay}</div>
            <div class="lb-info">
              <span class="lb-name">${escapeHtml(p.nickname)}</span>
              <span class="lb-stats">${p.wins}W / ${p.losses}L · ${p.hours}ч</span>
            </div>
            <span class="lb-elo">${formatNumber(p.elo)}</span>
          </div>
        `;
      }).join('');
    } catch (e) {
      leaderboardEl.innerHTML = '<p class="empty-state">Ошибка загрузки</p>';
    }
  }

  // ---- Toast ----
  function showToast(text, type) {
    toastText.textContent = text;
    toast.className = 'toast ' + type;
    toast.hidden = false;
    clearTimeout(toast._timeout);
    toast._timeout = setTimeout(() => { toast.hidden = true; }, 2500);
  }

  // ---- Utility ----
  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  // ---- Theme Toggle ----
  (function(){
    const t = document.querySelector('[data-theme-toggle]');
    const r = document.documentElement;
    let d = r.getAttribute('data-theme') || 'light';

    function updateIcon(theme) {
      if (!t) return;
      t.innerHTML = theme === 'dark'
        ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>'
        : '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
    }

    updateIcon(d);

    t && t.addEventListener('click', () => {
      d = d === 'dark' ? 'light' : 'dark';
      r.setAttribute('data-theme', d);
      updateIcon(d);
    });
  })();

  // Start
  init();

})();

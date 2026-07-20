// frontend/script.js
const API_URL = 'http://127.0.0.1:3000/api';
let currentRoomId = null;
let currentPlayerName = null;
let pollingInterval = null;

const roomSection = document.getElementById('room-section');
const gameSection = document.getElementById('game-section');
const resultSection = document.getElementById('result-section');

const createRoomBtn = document.getElementById('create-room');
const joinRoomBtn = document.getElementById('join-room');
const roomIdInput = document.getElementById('room-id-input');
const playerNameInput = document.getElementById('player-name');
const roomStatus = document.getElementById('room-status');
const roomIdDisplay = document.getElementById('room-id-display');

const playButtons = document.querySelectorAll('.play-btn');
const player1NameEl = document.getElementById('player1-name');
const player2NameEl = document.getElementById('player2-name');
const player1ScoreEl = document.getElementById('player1-score');
const player2ScoreEl = document.getElementById('player2-score');
const roundEl = document.getElementById('round');
const gameResultEl = document.getElementById('game-result');
const resultMessageEl = document.getElementById('result-message');
const playAgainBtn = document.getElementById('play-again');
const leaveGameBtn = document.getElementById('leave-game');

createRoomBtn.addEventListener('click', async () => {
  const playerName = playerNameInput.value.trim();
  if (!playerName) {
    alert('Ingresa tu nombre');
    return;
  }

  try {
    const response = await fetch(`${API_URL}/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerName })
    });

    const data = await response.json();
    if (data.success) {
      currentRoomId = data.room.id;
      currentPlayerName = playerName;
      showGameScreen();
      updateRoomInfo(data.room);
      startPolling();
    } else {
      alert(data.message || 'No se pudo crear la sala');
    }
  } catch (error) {
    alert('Error de conexión: ' + error.message);
  }
});

joinRoomBtn.addEventListener('click', async () => {
  const playerName = playerNameInput.value.trim();
  const roomId = roomIdInput.value.trim();

  if (!playerName) {
    alert('Ingresa tu nombre');
    return;
  }

  if (!roomId) {
    alert('Ingresa el código de la sala');
    return;
  }

  try {
    const response = await fetch(`${API_URL}/rooms/${roomId}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerName })
    });

    const data = await response.json();
    if (data.success) {
      currentRoomId = roomId;
      currentPlayerName = playerName;
      showGameScreen();
      updateRoomInfo(data.room);
      startPolling();
    } else {
      alert(data.message || 'No se pudo unir a la sala');
    }
  } catch (error) {
    alert('Error de conexión: ' + error.message);
  }
});

playButtons.forEach((btn) => {
  btn.addEventListener('click', async () => {
    await makePlay(btn.dataset.choice);
  });
});

playAgainBtn.addEventListener('click', () => {
  resultSection.classList.add('hidden');
  gameSection.classList.remove('hidden');
});

leaveGameBtn.addEventListener('click', () => {
  stopPolling();
  currentRoomId = null;
  currentPlayerName = null;
  roomSection.classList.remove('hidden');
  gameSection.classList.add('hidden');
  resultSection.classList.add('hidden');
});

async function makePlay(choice) {
  if (!currentRoomId || !currentPlayerName) {
    return;
  }

  try {
    const response = await fetch(`${API_URL}/rooms/${currentRoomId}/play`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerName: currentPlayerName, choice })
    });

    const data = await response.json();
    if (data.success) {
      updateRoomInfo(data.room);
      if (data.result) {
        showResult(data.result);
      }
    } else {
      alert(data.message || 'No se pudo registrar la jugada');
    }
  } catch (error) {
    alert('Error de conexión: ' + error.message);
  }
}

function updateRoomInfo(room) {
  const players = Object.keys(room.players || {});
  const player1 = players[0];
  const player2 = players[1];

  player1NameEl.textContent = player1 || '-';
  player2NameEl.textContent = player2 || '-';
  player1ScoreEl.textContent = player1 ? room.players[player1].score : 0;
  player2ScoreEl.textContent = player2 ? room.players[player2].score : 0;
  roundEl.textContent = `Ronda ${room.game.round || 0}`;
  roomIdDisplay.textContent = room.id;

  const statusMap = {
    waiting: '🟡 Esperando jugadores',
    playing: '🟢 Jugando',
    finished: '🔴 Partida finalizada'
  };

  roomStatus.textContent = statusMap[room.game.status] || room.game.status;

  if (room.game.status === 'finished') {
    gameResultEl.textContent = `🏆 ${room.game.winner} ganó la partida`;
    gameResultEl.classList.remove('hidden');
    playButtons.forEach((btn) => (btn.disabled = true));
  } else {
    gameResultEl.classList.add('hidden');
    const enabled = room.game.status === 'playing' && players.length === 2;
    playButtons.forEach((btn) => (btn.disabled = !enabled));
  }
}

function showResult(result) {
  gameSection.classList.add('hidden');
  resultSection.classList.remove('hidden');

  if (!result.winner) {
    resultMessageEl.textContent = '🤝 ¡Empate!';
  } else if (result.winner === currentPlayerName) {
    resultMessageEl.textContent = `🎉 ¡Ganaste! ${result.message}`;
  } else {
    resultMessageEl.textContent = `😅 ¡Perdiste! ${result.message}`;
  }
}

function showGameScreen() {
  roomSection.classList.add('hidden');
  gameSection.classList.remove('hidden');
  resultSection.classList.add('hidden');
}

function startPolling() {
  stopPolling();
  pollingInterval = setInterval(async () => {
    if (!currentRoomId) return;
    try {
      const response = await fetch(`${API_URL}/rooms/${currentRoomId}`);
      const data = await response.json();
      if (data.success) {
        updateRoomInfo(data.room);
      }
    } catch (error) {
      console.error('Polling error', error);
    }
  }, 2000);
}

function stopPolling() {
  if (pollingInterval) {
    clearInterval(pollingInterval);
    pollingInterval = null;
  }
}

window.addEventListener('beforeunload', stopPolling);
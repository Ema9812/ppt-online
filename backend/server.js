const express = require('express');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

const rooms = {};

app.use(cors());
app.use(express.json());

function getRoom(roomId) {
  return rooms[roomId] || null;
}

function saveRoom(roomId, room) {
  rooms[roomId] = room;
}

function getWinner(player1, player2, choice1, choice2) {
  const rules = {
    piedra: { pierde: 'papel', gana: 'tijera' },
    papel: { pierde: 'tijera', gana: 'piedra' },
    tijera: { pierde: 'piedra', gana: 'papel' }
  };

  if (choice1 === choice2) {
    return { winner: null, message: 'Empate' };
  }

  if (rules[choice1].pierde === choice2) {
    return { winner: player1, message: `${player1} gana con ${choice1}` };
  }

  return { winner: player2, message: `${player2} gana con ${choice2}` };
}

app.get('/', (req, res) => {
  res.json({
    message: '🎮 API de PPT Online funcionando',
    endpoints: {
      'GET /api/rooms': 'Listar salas',
      'POST /api/rooms': 'Crear sala',
      'GET /api/rooms/:id': 'Ver sala',
      'POST /api/rooms/:id/join': 'Unirse a sala',
      'POST /api/rooms/:id/play': 'Jugar ronda',
      'GET /api/rooms/:id/status': 'Ver estado de sala'
    }
  });
});

app.get('/api/rooms', (req, res) => {
  const roomsList = Object.keys(rooms).map((id) => ({
    id,
    ...rooms[id]
  }));

  res.json({ success: true, count: roomsList.length, rooms: roomsList });
});

app.post('/api/rooms', (req, res) => {
  const { playerName } = req.body;

  if (!playerName || playerName.trim() === '') {
    return res.status(400).json({ success: false, message: 'El nombre del jugador es requerido' });
  }

  const roomId = uuidv4().slice(0, 8);
  const newRoom = {
    id: roomId,
    players: {
      [playerName]: {
        name: playerName,
        score: 0,
        choice: null,
        ready: false
      }
    },
    game: {
      status: 'waiting',
      round: 0,
      winner: null,
      history: []
    },
    createdAt: new Date().toISOString(),
    maxPlayers: 2
  };

  saveRoom(roomId, newRoom);

  res.status(201).json({ success: true, message: 'Sala creada exitosamente', room: newRoom });
});

app.get('/api/rooms/:id', (req, res) => {
  const room = getRoom(req.params.id);

  if (!room) {
    return res.status(404).json({ success: false, message: 'Sala no encontrada' });
  }

  res.json({ success: true, room });
});

app.post('/api/rooms/:id/join', (req, res) => {
  const room = getRoom(req.params.id);
  const { playerName } = req.body;

  if (!room) {
    return res.status(404).json({ success: false, message: 'Sala no encontrada' });
  }

  if (!playerName || playerName.trim() === '') {
    return res.status(400).json({ success: false, message: 'El nombre del jugador es requerido' });
  }

  const playerCount = Object.keys(room.players || {}).length;
  if (playerCount >= room.maxPlayers) {
    return res.status(400).json({ success: false, message: 'La sala está llena' });
  }

  if (room.players[playerName]) {
    return res.status(400).json({ success: false, message: 'El jugador ya está en la sala' });
  }

  room.players[playerName] = {
    name: playerName,
    score: 0,
    choice: null,
    ready: false
  };

  if (playerCount === 1) {
    room.game.status = 'playing';
  }

  saveRoom(req.params.id, room);

  res.json({ success: true, message: 'Jugador unido exitosamente', room });
});

app.post('/api/rooms/:id/play', (req, res) => {
  const room = getRoom(req.params.id);
  const { playerName, choice } = req.body;

  if (!room) {
    return res.status(404).json({ success: false, message: 'Sala no encontrada' });
  }

  if (!playerName || playerName.trim() === '') {
    return res.status(400).json({ success: false, message: 'El nombre del jugador es requerido' });
  }

  if (!choice || !['piedra', 'papel', 'tijera'].includes(choice)) {
    return res.status(400).json({ success: false, message: 'Elección inválida' });
  }

  const player = room.players[playerName];
  if (!player) {
    return res.status(400).json({ success: false, message: 'Jugador no encontrado en la sala' });
  }

  player.choice = choice;
  player.ready = true;

  const playerNames = Object.keys(room.players);
  const allReady = playerNames.every((name) => room.players[name].ready);

  let result = null;

  if (allReady && playerNames.length === 2) {
    const [player1, player2] = playerNames;
    const choice1 = room.players[player1].choice;
    const choice2 = room.players[player2].choice;

    result = getWinner(player1, player2, choice1, choice2);

    if (result.winner) {
      room.players[result.winner].score += 1;
    }

    room.game.round += 1;
    room.game.history.push({
      round: room.game.round,
      player1: { name: player1, choice: choice1 },
      player2: { name: player2, choice: choice2 },
      winner: result.winner
    });

    if (room.players[player1].score >= 3 || room.players[player2].score >= 3) {
      room.game.status = 'finished';
      room.game.winner = room.players[player1].score >= 3 ? player1 : player2;
    } else {
      room.game.status = 'playing';
    }

    playerNames.forEach((name) => {
      room.players[name].choice = null;
      room.players[name].ready = false;
    });
  }

  saveRoom(req.params.id, room);

  res.json({ success: true, message: 'Jugada registrada', result, room });
});

app.get('/api/rooms/:id/status', (req, res) => {
  const room = getRoom(req.params.id);

  if (!room) {
    return res.status(404).json({ success: false, message: 'Sala no encontrada' });
  }

  res.json({
    success: true,
    status: room.game.status,
    players: Object.keys(room.players || {}).length,
    maxPlayers: room.maxPlayers || 2,
    round: room.game.round || 0,
    winner: room.game.winner || null
  });
});

app.listen(PORT, () => {
  console.log(`🚀 Servidor corriendo en http://localhost:${PORT}`);
});
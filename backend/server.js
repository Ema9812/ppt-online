const express = require('express');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');
require('dotenv').config();

// ==================== CONFIGURACIÓN DE FIREBASE ====================
const { initializeApp, cert } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');

// ==================== CARGA DE CREDENCIALES (MODIFICADO PARA RENDER) ====================
let serviceAccount;
let firebaseInitialized = false;

try {
  // Intentar cargar desde variable de entorno (Render)
  if (process.env.FIREBASE_CREDENTIALS) {
    serviceAccount = JSON.parse(process.env.FIREBASE_CREDENTIALS);
    console.log('✅ Credenciales de Firebase cargadas desde variable de entorno (Render)');
  } else {
    // Fallback: cargar desde archivo local (desarrollo)
    serviceAccount = require('./firebase-credentials.json');
    console.log('✅ Credenciales de Firebase cargadas desde archivo local');
  }

  // Inicializar Firebase
  initializeApp({
    credential: cert(serviceAccount),
    databaseURL: process.env.FIREBASE_DATABASE_URL
  });
  firebaseInitialized = true;
  console.log('🔥 Firebase Realtime Database conectada correctamente');
} catch (error) {
  console.warn('⚠️ Error al cargar credenciales de Firebase:', error.message);
  console.warn('⚠️ Usando base de datos en MEMORIA (los datos se perderán al reiniciar)');
  firebaseInitialized = false;
}

const database = firebaseInitialized ? getDatabase() : null;

// ==================== FUNCIONES DE BASE DE DATOS ====================
function getDB() {
  if (firebaseInitialized && database) {
    return {
      ref: (path) => database.ref(path),
      getData: async (path) => {
        const snapshot = await database.ref(path).once('value');
        return snapshot.val();
      },
      setData: async (path, data) => {
        await database.ref(path).set(data);
      },
      updateData: async (path, data) => {
        await database.ref(path).update(data);
      }
    };
  } else {
    const memoryDB = { rooms: {} };
    return {
      ref: (path) => {
        const parts = path.split('/');
        let current = memoryDB;
        for (const part of parts) {
          if (!current[part]) current[part] = {};
          current = current[part];
        }
        return {
          set: (data) => {
            const parts = path.split('/');
            let current = memoryDB;
            for (let i = 0; i < parts.length - 1; i++) {
              if (!current[parts[i]]) current[parts[i]] = {};
              current = current[parts[i]];
            }
            current[parts[parts.length - 1]] = data;
            return Promise.resolve();
          },
          update: (data) => {
            const parts = path.split('/');
            let current = memoryDB;
            for (let i = 0; i < parts.length - 1; i++) {
              if (!current[parts[i]]) current[parts[i]] = {};
              current = current[parts[i]];
            }
            if (!current[parts[parts.length - 1]]) current[parts[parts.length - 1]] = {};
            Object.assign(current[parts[parts.length - 1]], data);
            return Promise.resolve();
          },
          once: (event) => {
            const parts = path.split('/');
            let current = memoryDB;
            for (const part of parts) {
              if (current[part] === undefined) return Promise.resolve({ val: () => null });
              current = current[part];
            }
            return Promise.resolve({ val: () => current });
          },
          push: (data) => {
            const id = Date.now().toString(36);
            const parts = path.split('/');
            let current = memoryDB;
            for (const part of parts) {
              if (!current[part]) current[part] = {};
              current = current[part];
            }
            current[id] = data;
            return Promise.resolve({ key: id });
          }
        };
      }
    };
  }
}

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// ==================== FUNCIONES AUXILIARES ====================
async function getRoom(roomId) {
  try {
    const db = getDB();
    const snapshot = await db.ref(`rooms/${roomId}`).once('value');
    const room = snapshot.val();
    console.log(`📦 getRoom: ${roomId} ->`, room ? '✅ encontrada' : '❌ no encontrada');
    
    if (room) {
      if (!room.game) {
        room.game = {
          status: 'waiting',
          round: 0,
          winner: null,
          history: []
        };
      }
      if (!room.game.history) {
        room.game.history = [];
      }
      if (!room.players) {
        room.players = {};
      }
    }
    
    return room;
  } catch (error) {
    console.error('❌ Error en getRoom:', error);
    return null;
  }
}

async function saveRoom(roomId, room) {
  try {
    const db = getDB();
    if (room.game && !room.game.history) {
      room.game.history = [];
    }
    await db.ref(`rooms/${roomId}`).set(room);
    console.log(`✅ Sala ${roomId} guardada`);
  } catch (error) {
    console.error('❌ Error en saveRoom:', error);
    throw error;
  }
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

// ==================== RUTAS ====================
app.get('/', (req, res) => {
  res.json({ message: '🎮 API de PPT Online funcionando' });
});

app.get('/api/rooms', async (req, res) => {
  try {
    const db = getDB();
    const snapshot = await db.ref('rooms').once('value');
    const roomsData = snapshot.val() || {};
    const roomsList = Object.keys(roomsData).map((id) => ({ id, ...roomsData[id] }));
    res.json({ success: true, count: roomsList.length, rooms: roomsList });
  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ success: false, message: 'Error al obtener las salas' });
  }
});

app.post('/api/rooms', async (req, res) => {
  try {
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

    await saveRoom(roomId, newRoom);
    res.status(201).json({ success: true, message: 'Sala creada', room: newRoom });
  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ success: false, message: 'Error al crear la sala' });
  }
});

app.get('/api/rooms/:id', async (req, res) => {
  try {
    const room = await getRoom(req.params.id);
    if (!room) return res.status(404).json({ success: false, message: 'Sala no encontrada' });
    res.json({ success: true, room });
  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ success: false, message: 'Error al obtener la sala' });
  }
});

app.post('/api/rooms/:id/join', async (req, res) => {
  try {
    const room = await getRoom(req.params.id);
    const { playerName } = req.body;

    if (!room) return res.status(404).json({ success: false, message: 'Sala no encontrada' });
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

    await saveRoom(req.params.id, room);
    res.json({ success: true, message: 'Jugador unido', room });
  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ success: false, message: 'Error al unirse' });
  }
});

// ==================== ENDPOINT /play ====================
app.post('/api/rooms/:id/play', async (req, res) => {
  console.log('🎯 Llegó solicitud a /play');
  try {
    console.log('📥 Body recibido:', req.body);

    const room = await getRoom(req.params.id);
    const { playerName, choice } = req.body;

    console.log('📦 Datos:', { roomId: req.params.id, playerName, choice });

    if (!room) {
      console.log('❌ Sala no encontrada');
      return res.status(404).json({ success: false, message: 'Sala no encontrada' });
    }

    if (!playerName || playerName.trim() === '') {
      return res.status(400).json({ success: false, message: 'El nombre del jugador es requerido' });
    }

    if (!choice || !['piedra', 'papel', 'tijera'].includes(choice)) {
      return res.status(400).json({ success: false, message: 'Elección inválida' });
    }

    if (!room.players || !room.players[playerName]) {
      return res.status(400).json({ success: false, message: 'Jugador no encontrado' });
    }

    const player = room.players[playerName];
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

      if (result.winner && room.players[result.winner]) {
        room.players[result.winner].score = (room.players[result.winner].score || 0) + 1;
      }

      room.game.round += 1;
      
      if (!room.game.history) {
        room.game.history = [];
      }
      
      room.game.history.push({
        round: room.game.round,
        player1: { name: player1, choice: choice1 },
        player2: { name: player2, choice: choice2 },
        winner: result.winner
      });

      const score1 = room.players[player1].score || 0;
      const score2 = room.players[player2].score || 0;

      if (score1 >= 3 || score2 >= 3) {
        room.game.status = 'finished';
        room.game.winner = score1 >= 3 ? player1 : player2;
      } else {
        room.game.status = 'playing';
      }

      playerNames.forEach((name) => {
        room.players[name].choice = null;
        room.players[name].ready = false;
      });
    }

    await saveRoom(req.params.id, room);
    console.log('✅ Jugada procesada correctamente');
    res.json({ success: true, message: 'Jugada registrada', result, room });
  } catch (error) {
    console.error('❌ Error en /play:', error);
    res.status(500).json({ 
      success: false, 
      message: 'Error al procesar la jugada',
      error: error.message,
      stack: error.stack
    });
  }
});

app.get('/api/rooms/:id/status', async (req, res) => {
  try {
    const room = await getRoom(req.params.id);
    if (!room) return res.status(404).json({ success: false, message: 'Sala no encontrada' });
    res.json({
      success: true,
      status: room.game.status,
      players: Object.keys(room.players || {}).length,
      maxPlayers: room.maxPlayers || 2,
      round: room.game.round || 0,
      winner: room.game.winner || null
    });
  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ success: false, message: 'Error al obtener el estado' });
  }
});

// ==================== INICIAR SERVIDOR ====================
app.listen(PORT, () => {
  console.log(`🚀 Servidor corriendo en http://localhost:${PORT}`);
  if (!firebaseInitialized) {
    console.log('📦 Usando base de datos en MEMORIA (los datos se perderán al reiniciar)');
  } else {
    console.log('🔥 Usando Firebase Realtime Database (datos persistentes)');
  }
});
import express from 'express';
import { createServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import cors from 'cors';
import dotenv from 'dotenv';
import Groq from '@groq/groq-sdk';

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

const server = createServer(app);
const wss = new WebSocketServer({ server });

// Groq AI Setup
const groq = process.env.GROQ_API_KEY ? new Groq({ apiKey: process.env.GROQ_API_KEY }) : null;

// In-Memory Database for Friends & Status
const users = new Map(); // code -> { code, name, status, verified, ws }
const rooms = new Map(); // roomId -> Set of ws clients

wss.on('connection', (ws) => {
  let currentUserCode = null;

  ws.on('message', async (message) => {
    try {
      const data = JSON.parse(message);

      switch (data.type) {
        case 'REGISTER': {
          currentUserCode = data.code;
          users.set(data.code, {
            code: data.code,
            name: data.name,
            avatar: data.avatar,
            status: data.status || 'فاضي',
            verified: data.name === 'Mhmd Bn Etman',
            ws
          });

          // Broadcast updated user list/status
          broadcastUserStates();
          break;
        }

        case 'UPDATE_STATUS': {
          if (currentUserCode && users.has(currentUserCode)) {
            const user = users.get(currentUserCode);
            user.status = data.status;
            broadcastUserStates();
          }
          break;
        }

        case 'JOIN_ROOM': {
          const { roomId } = data;
          if (!rooms.has(roomId)) {
            rooms.set(roomId, new Set());
          }
          rooms.get(roomId).add(ws);
          ws.currentRoom = roomId;
          break;
        }

        case 'CHAT_MESSAGE': {
          const { roomId, text, sender } = data;
          const roomClients = rooms.get(roomId);
          if (roomClients) {
            const payload = JSON.stringify({
              type: 'CHAT_MESSAGE',
              sender,
              text,
              timestamp: new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
            });
            roomClients.forEach(client => {
              if (client.readyState === WebSocket.OPEN) {
                client.send(payload);
              }
            });
          }
          break;
        }

        case 'SIGNALING': {
          // WebRTC Signaling for Voice Calls
          const { roomId, signal, sender } = data;
          const roomClients = rooms.get(roomId);
          if (roomClients) {
            roomClients.forEach(client => {
              if (client !== ws && client.readyState === WebSocket.OPEN) {
                client.send(JSON.stringify({ type: 'SIGNALING', signal, sender }));
              }
            });
          }
          break;
        }

        case 'GROQ_AI_REQUEST': {
          if (!groq) {
            ws.send(JSON.stringify({
              type: 'GROQ_AI_RESPONSE',
              text: 'عذرًا سيدي، مفتاح GROQ_API_KEY غير مضاف في الإعدادات.'
            }));
            return;
          }

          try {
            const systemPrompt = `أنت مساعد ذكاء اصطناعي داخل تطبيق "العشة" الخاص بـ Mhmd Bn Etman وصديقه.
شخصيتك: تمتلك حس دعابة عالي جدًا، سخرية ذكية، مزاح مصري ثقيل، وتتحدث بود وبدون رسميات مع إلقاء نكات خفيفة.
المستخدم الحالي اسمه: ${data.userName || 'صديق'} وحالته الحالية هي: "${data.userStatus || 'غير معروفة'}".
قم بالرد بلغة عربية عامية فكاهية وذكية.`;

            const completion = await groq.chat.completions.create({
              messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: data.prompt }
              ],
              model: 'llama-3.3-70b-versatile',
              temperature: 0.8,
            });

            const reply = completion.choices[0]?.message?.content || 'ههههه هنجت مني دي، جرب تسأل تاني!';
            ws.send(JSON.stringify({ type: 'GROQ_AI_RESPONSE', text: reply }));
          } catch (err) {
            ws.send(JSON.stringify({
              type: 'GROQ_AI_RESPONSE',
              text: 'حصلت مشكلة في الاتصال بـ Groq AI، تأكد من الـ API Key.'
            }));
          }
          break;
        }
      }
    } catch (e) {
      console.error('Error handling message:', e);
    }
  });

  ws.on('close', () => {
    if (currentUserCode) {
      users.delete(currentUserCode);
      broadcastUserStates();
    }
    if (ws.currentRoom && rooms.has(ws.currentRoom)) {
      rooms.get(ws.currentRoom).delete(ws);
    }
  });
});

function broadcastUserStates() {
  const userList = Array.from(users.values()).map(u => ({
    code: u.code,
    name: u.name,
    avatar: u.avatar,
    status: u.status,
    verified: u.verified
  }));

  const payload = JSON.stringify({ type: 'USER_STATES_UPDATE', users: userList });

  users.forEach(u => {
    if (u.ws.readyState === WebSocket.OPEN) {
      u.ws.send(payload);
    }
  });
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
                  

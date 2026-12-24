import WebSocket from "ws";

const base = process.env.HEARTHBEE_URL || "ws://127.0.0.1:3000/ws";
const rooms = Number(process.env.LOAD_ROOMS || 25);
const playersPerRoom = Number(process.env.LOAD_PLAYERS || 4);

function open() {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(base);
    socket.once("open", () => resolve(socket));
    socket.once("error", reject);
  });
}

function once(socket, type) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for ${type}`)), 8000);
    const onMessage = (raw) => {
      const message = JSON.parse(String(raw));
      if (message.type === type || message.type === "error") {
        clearTimeout(timer);
        socket.off("message", onMessage);
        if (message.type === "error") reject(new Error(message.message));
        else resolve(message);
      }
    };
    socket.on("message", onMessage);
  });
}

const started = Date.now();
let failures = 0;

await Promise.all(Array.from({ length: rooms }, async (_, roomIndex) => {
  try {
    const host = await open();
    host.send(JSON.stringify({ type: "create", nickname: `H${roomIndex}`, difficulty: "easy", category: "animals", rounds: 3 }));
    const joined = await once(host, "joined");
    const guests = [];
    for (let i = 1; i < playersPerRoom; i++) {
      const guest = await open();
      guest.send(JSON.stringify({ type: "join", code: joined.code, nickname: `P${roomIndex}_${i}` }));
      await once(guest, "joined");
      guests.push(guest);
    }
    host.send(JSON.stringify({ type: "ready", ready: true }));
    for (const guest of guests) guest.send(JSON.stringify({ type: "ready", ready: true }));
    host.close();
    for (const guest of guests) guest.close();
  } catch (error) {
    failures++;
    console.error(error);
  }
}));

console.log(JSON.stringify({ rooms, playersPerRoom, failures, ms: Date.now() - started }));
if (failures) process.exit(1);

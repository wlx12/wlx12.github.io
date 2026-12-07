'use strict';
/**
 * 兄控 × 妹控 聚集地 · 匹配服务器
 * Node.js + ws 的一对一随机匹配聊天服务。
 *
 * 协议（JSON 文本帧）：
 *   C -> S  { type:'match', role:'brocon'|'siscon', want:'brocon'|'siscon'|'any', nick?:string }
 *   C -> S  { type:'msg',   text:string }
 *   C -> S  { type:'leave' }
 *   S -> C  { type:'online', n:number }
 *   S -> C  { type:'wait',   online:number }
 *   S -> C  { type:'matched', peer:{ role, want, nick } }
 *   S -> C  { type:'msg',   from:'peer', text:string }
 *   S -> C  { type:'peer_left' }
 *   S -> C  { type:'error', message:string }
 */

const http = require('http');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = process.env.PORT || 8080;
const MAX_TEXT = 2000;        // 单条消息最大长度
const RATE_PER_SEC = 8;       // 每秒最多消息数（简单限流）
const HEARTBEAT_MS = 30000;   // 心跳周期

/* ---------- 状态 ---------- */
const waiting = [];           // 排队中的 client state
const stateOf = new Map();    // WebSocket -> state

const state = (ws) => ({
  ws,
  role: null,       // 'brocon' | 'siscon'
  want: null,       // 'brocon' | 'siscon' | 'any'
  nick: '',
  stage: 'idle',    // 'idle' | 'waiting' | 'chatting'
  partner: null,    // 对方的 state
  rate: [],
});

function send(ws, obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function onlineCount() {
  return stateOf.size;
}

function broadcastOnline() {
  const n = onlineCount();
  for (const s of stateOf.values()) send(s.ws, { type: 'online', n });
}

function removeFromWaiting(s) {
  const i = waiting.indexOf(s);
  if (i !== -1) waiting.splice(i, 1);
}

/** 双向偏好兼容才可配对 */
function compatible(a, b) {
  const aOk = a.want === 'any' || a.want === b.role;
  const bOk = b.want === 'any' || b.want === a.role;
  return aOk && bOk;
}

function endRoom(s, notifyPeer) {
  const p = s.partner;
  s.partner = null;
  s.stage = 'idle';
  if (p) {
    p.partner = null;
    p.stage = 'idle';
    if (notifyPeer) send(p.ws, { type: 'peer_left' });
  }
}

function startRoom(a, b) {
  a.partner = b;
  b.partner = a;
  a.stage = b.stage = 'chatting';
  const peerOf = (s) => ({ role: s.role, want: s.want, nick: s.nick });
  send(a.ws, { type: 'matched', peer: peerOf(b) });
  send(b.ws, { type: 'matched', peer: peerOf(a) });
}

function startMatch(s) {
  if (s.stage === 'chatting') endRoom(s, true); // 重新匹配 = 先结束当前聊天
  removeFromWaiting(s);
  for (let i = 0; i < waiting.length; i++) {
    const other = waiting[i];
    if (compatible(s, other)) {
      waiting.splice(i, 1);
      startRoom(s, other);
      return;
    }
  }
  waiting.push(s);
  s.stage = 'waiting';
  send(s.ws, { type: 'wait', online: onlineCount() });
}

function rateOk(s) {
  const now = Date.now();
  s.rate.push(now);
  while (s.rate.length && now - s.rate[0] > 1000) s.rate.shift();
  return s.rate.length <= RATE_PER_SEC;
}

/* ---------- HTTP 健康检查（部署平台探活用） ---------- */
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ ok: true, online: onlineCount() }));
});

/* ---------- WebSocket 服务 ---------- */
const wss = new WebSocketServer({ server, maxPayload: 16 * 1024 });

wss.on('connection', (ws) => {
  const s = state(ws);
  stateOf.set(ws, s);
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    let m;
    try { m = JSON.parse(data.toString('utf8')); } catch { return; }
    if (!m || typeof m.type !== 'string') return;

    switch (m.type) {
      case 'match': {
        const role = m.role === 'brocon' || m.role === 'siscon' ? m.role : null;
        const want = m.want === 'brocon' || m.want === 'siscon' || m.want === 'any' ? m.want : null;
        if (!role || !want) { send(ws, { type: 'error', message: 'bad role/want' }); return; }
        s.role = role;
        s.want = want;
        s.nick = typeof m.nick === 'string' && m.nick.trim()
          ? String(m.nick).slice(0, 16)
          : role === 'brocon' ? '兄控' : '妹控';
        startMatch(s);
        break;
      }
      case 'msg': {
        if (s.stage !== 'chatting' || !s.partner) return;
        const text = typeof m.text === 'string' ? m.text.slice(0, MAX_TEXT).trim() : '';
        if (!text) return;
        if (!rateOk(s)) { send(ws, { type: 'error', message: '说得太快啦，休息一下' }); return; }
        send(s.partner.ws, { type: 'msg', from: 'peer', text });
        break;
      }
      case 'leave': {
        if (s.stage === 'chatting') endRoom(s, true);
        removeFromWaiting(s);
        s.stage = 'idle';
        break;
      }
    }
  });

  ws.on('close', () => {
    if (s.stage === 'chatting') endRoom(s, true);
    removeFromWaiting(s);
    stateOf.delete(ws);
    broadcastOnline();
  });

  ws.on('error', () => { /* close 会跟着触发 */ });
  broadcastOnline();
});

/* ---------- 心跳：清掉死连接 ---------- */
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, HEARTBEAT_MS);

server.listen(PORT, () => {
  console.log(`[兄控妹控聚集地] 匹配服务器已启动: http://localhost:${PORT}  (WebSocket 同端口)`);
});

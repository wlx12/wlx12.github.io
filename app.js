// ===== 兄控 × 妹控 聚集地 · 前端逻辑 =====
'use strict';

const NICK_POOL = {
  brocon: ['兄控酱', '恋兄少年', '恋兄少女', '哥哥控', '兄控本控', '小小兄控'],
  siscon: ['妹控酱', '恋妹少年', '恋妹少女', '妹妹控', '妹控本控', '小小妹控'],
};

const ROLE_NAME = { brocon: '兄控', siscon: '妹控' };

const me = { role: null, want: null, nick: null };
let ws = null;
let chatOpen = false;          // 当前是否在聊天房里

const $ = (sel) => document.querySelector(sel);
const screens = document.querySelectorAll('.screen');

function showScreen(id) {
  screens.forEach((s) => s.classList.remove('active'));
  $(id).classList.add('active');
}

function setStatus(sel, text, isError) {
  const el = $(sel);
  el.textContent = text;
  el.classList.toggle('error', !!isError);
}

function randomNick(role) {
  const pool = NICK_POOL[role];
  return pool[Math.floor(Math.random() * pool.length)] + (100 + Math.floor(Math.random() * 900));
}

function nowHM() {
  const d = new Date();
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

/* ---------- WebSocket ---------- */
function serverUrl() {
  const q = new URLSearchParams(location.search).get('server');
  return q || window.DSH_SERVER_URL || 'ws://localhost:8080';
}

function connect() {
  return new Promise((resolve, reject) => {
    try {
      ws = new WebSocket(serverUrl());
    } catch (e) {
      reject(e);
      return;
    }
    const timer = setTimeout(() => reject(new Error('连接超时')), 8000);
    ws.onopen = () => { clearTimeout(timer); resolve(); };
    ws.onerror = () => { clearTimeout(timer); reject(new Error('无法连接服务器')); };
    ws.onclose = () => onServerClosed();
    ws.onmessage = (ev) => handleMessage(ev.data);
  });
}

function sendRaw(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function onServerClosed() {
  // 异常断开：回到身份选择页并提示
  chatOpen = false;
  if (!$('#screen-role').classList.contains('active')) {
    showScreen('#screen-role');
    setStatus('#status-line', '与服务器断开连接了，请刷新重试', true);
  } else {
    setStatus('#status-line', '与服务器断开连接了，请刷新重试', true);
  }
}

/* ---------- 消息处理 ---------- */
function handleMessage(raw) {
  let m;
  try { m = JSON.parse(raw); } catch { return; }
  switch (m.type) {
    case 'online':
      if (typeof m.n === 'number') {
        $('#status-line').textContent = `服务器连接成功 · 当前 ${m.n} 人在线`;
      }
      break;
    case 'wait':
      showScreen('#screen-waiting');
      setStatus('#wait-status', `排队中…（当前 ${m.online} 人在线）`);
      break;
    case 'matched': {
      chatOpen = true;
      $('#sys-banner').classList.add('hidden');
      $('#chat-log').innerHTML = '';
      $('#peer-badge').textContent = ROLE_NAME[m.peer.role] || '?';
      $('#peer-badge').className = 'badge ' + m.peer.role;
      $('#peer-nick').textContent = m.peer.nick || '神秘人';
      addSys(`已匹配！对方是「${ROLE_NAME[m.peer.role]}」，打个招呼吧～`);
      showScreen('#screen-chat');
      $('#msg-input').focus();
      break;
    }
    case 'msg':
      addBubble('peer', m.text);
      break;
    case 'peer_left':
      chatOpen = false;
      addSys('对方离开了聊天室');
      $('#sys-banner').classList.remove('hidden');
      break;
    case 'error':
      console.warn('server error:', m.message);
      break;
  }
}

/* ---------- 聊天渲染 ---------- */
function addBubble(kind, text) {
  const row = document.createElement('div');
  row.className = 'bubble-row ' + kind;
  const b = document.createElement('div');
  b.className = 'bubble ' + kind;
  b.textContent = text;
  const t = document.createElement('span');
  t.className = 'bubble-time';
  t.textContent = nowHM();
  b.appendChild(t);
  row.appendChild(b);
  const log = $('#chat-log');
  log.appendChild(row);
  log.scrollTop = log.scrollHeight;
}

function addSys(text) {
  const row = document.createElement('div');
  row.className = 'bubble-row sys';
  const b = document.createElement('div');
  b.className = 'bubble sys';
  b.textContent = text;
  row.appendChild(b);
  const log = $('#chat-log');
  log.appendChild(row);
  log.scrollTop = log.scrollHeight;
}

function sendMsg() {
  const input = $('#msg-input');
  const text = input.value.trim();
  if (!text) return;
  if (!chatOpen) return;
  sendRaw({ type: 'msg', text });
  addBubble('me', text);
  input.value = '';
  input.focus();
}

/* ---------- 流程 ---------- */
async function beginMatch(role, want, nick) {
  try {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      await connect();
    }
    sendRaw({ type: 'match', role, want, nick });
  } catch (e) {
    showScreen('#screen-pref');
    setStatus('#status-line', '连接服务器失败：' + e.message + '（本地测试请先启动 server 目录里的 Node 服务器）', true);
  }
}

function leaveChat() {
  chatOpen = false;
  sendRaw({ type: 'leave' });
}

/* ---------- 事件绑定 ---------- */
document.querySelectorAll('.card').forEach((card) => {
  card.addEventListener('click', () => {
    me.role = card.dataset.role;
    me.nick = randomNick(me.role);
    const badge = $('#pref-role-badge');
    badge.textContent = ROLE_NAME[me.role];
    badge.className = 'badge ' + me.role;
    showScreen('#screen-pref');
  });
});

document.querySelectorAll('.pref').forEach((btn) => {
  btn.addEventListener('click', () => {
    me.want = btn.dataset.want;
    showScreen('#screen-waiting');
    setStatus('#wait-status', '连接并排队中…');
    beginMatch(me.role, me.want, me.nick);
  });
});

$('#btn-back-role').addEventListener('click', () => showScreen('#screen-role'));

$('#btn-cancel-wait').addEventListener('click', () => {
  sendRaw({ type: 'leave' });
  showScreen('#screen-pref');
});

$('#btn-send').addEventListener('click', sendMsg);
$('#msg-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMsg(); }
});

$('#btn-next').addEventListener('click', () => {
  leaveChat();
  showScreen('#screen-waiting');
  setStatus('#wait-status', '正在寻找下一位…');
  beginMatch(me.role, me.want, me.nick);
});

$('#btn-exit').addEventListener('click', () => {
  leaveChat();
  showScreen('#screen-role');
  const online = ws && ws.readyState === WebSocket.OPEN;
  setStatus('#status-line', online ? '已退出聊天，选择身份再来吧' : '已退出聊天（服务器连接已断开，请刷新页面）', !online);
});

/* ---------- 启动：预连接服务器以显示在线人数 ---------- */
connect()
  .then(() => setStatus('#status-line', '服务器连接成功，选择你的身份吧'))
  .catch(() => setStatus('#status-line', '⚠ 连不上服务器：本地测试请先运行 server 里的 Node 服务器（node server.js）', true));

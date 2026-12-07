'use strict';
/**
 * 匹配逻辑自动化测试：模拟多个客户端连接服务器，验证匹配矩阵。
 * 运行前先启动服务器：node server.js
 * 再运行：node test_clients.js   （URL 可用环境变量覆盖，默认 ws://localhost:8080）
 */
const WebSocket = require('ws');

const URL = process.env.URL || 'ws://localhost:8080';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;

function assert(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.log(`  ❌ ${label}`); }
}

function makeClient({ role, want, nick }) {
  const c = {
    ws: null,
    matched: null,    // peer 信息
    waited: false,
    peerLeft: false,
    msgs: [],
    errors: [],
    closed: false,
  };
  return new Promise((resolve) => {
    const ws = new WebSocket(URL);
    c.ws = ws;
    ws.on('open', () => {
      ws.send(JSON.stringify({ type: 'match', role, want, nick: nick || '测试' }));
      resolve(c);
    });
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString());
      if (m.type === 'matched') c.matched = m.peer;
      else if (m.type === 'wait') c.waited = true;
      else if (m.type === 'msg') c.msgs.push(m.text);
      else if (m.type === 'peer_left') c.peerLeft = true;
      else if (m.type === 'error') c.errors.push(m.message);
    });
    ws.on('close', () => { c.closed = true; });
  });
}

const sendChat = (c, text) => c.ws.send(JSON.stringify({ type: 'msg', text }));
const doLeave = (c) => c.ws.send(JSON.stringify({ type: 'leave' }));
const closeClient = (c) => c.ws.close();

async function main() {
  console.log(`测试服务器: ${URL}\n`);

  /* T1 互补匹配：兄控(想找妹控) + 妹控(想找兄控) */
  console.log('[T1] 互补匹配 brocon(siscon) + siscon(brocon)');
  const A = await makeClient({ role: 'brocon', want: 'siscon', nick: 'A' });
  await sleep(300);
  assert(A.waited && !A.matched, 'A 先进入排队（wait）');
  const B = await makeClient({ role: 'siscon', want: 'brocon', nick: 'B' });
  await sleep(400);
  assert(A.matched && A.matched.role === 'siscon' && A.matched.nick === 'B', 'A 匹配到 B(妹控)');
  assert(B.matched && B.matched.role === 'brocon' && B.matched.nick === 'A', 'B 匹配到 A(兄控)');

  /* T2 同身份同偏好不匹配 */
  console.log('[T2] 不匹配 brocon(siscon) + brocon(siscon)');
  const C = await makeClient({ role: 'brocon', want: 'siscon', nick: 'C' });
  const D = await makeClient({ role: 'brocon', want: 'siscon', nick: 'D' });
  await sleep(600);
  assert(C.waited && !C.matched, 'C 排队中，未匹配');
  assert(D.waited && !D.matched, 'D 排队中，未匹配（互相都不满足偏好）');

  /* T3 兄控(any) 进来，但队列里 C/D 只想找妹控 → 不配，E 排队 */
  console.log('[T3] 偏好拒绝：brocon(any) 遇到只找妹控的 brocon → 不配');
  const E = await makeClient({ role: 'brocon', want: 'any', nick: 'E' });
  await sleep(500);
  assert(E.waited && !E.matched, 'E 被拒绝（C/D 想要妹控），E 排队');
  assert(!C.matched && !D.matched, 'C/D 保持排队');

  /* T4 妹控(any) 进来，与队首 C 配对 */
  console.log('[T4] 队列复用：siscon(any) 与队首 C 配对');
  const F = await makeClient({ role: 'siscon', want: 'any', nick: 'F' });
  await sleep(500);
  assert(F.matched && F.matched.nick === 'C', 'F 与队首 C 匹配');
  assert(C.matched && C.matched.nick === 'F', 'C 被匹配出队列');
  assert(!D.matched && !E.matched, 'D、E 仍在排队');

  /* T5 消息互通 */
  console.log('[T5] 消息转发');
  await sendChat(C, '你好呀，妹控同志！');
  await sleep(200);
  await sendChat(F, '你好你好，兄控前辈！');
  await sleep(300);
  assert(F.msgs.includes('你好呀，妹控同志！'), 'F 收到 C 的消息');
  assert(C.msgs.includes('你好你好，兄控前辈！'), 'C 收到 F 的消息');
  assert(F.msgs.length === 1 && C.msgs.length === 1, '不回显自己的消息');

  /* T6 leave → 对方收到 peer_left → 重新排队匹配下一位 */
  console.log('[T6] 结束聊天 + 重新排队');
  await doLeave(F);
  await sleep(300);
  assert(C.peerLeft, 'C 收到 peer_left');
  const F2 = await makeClient({ role: 'siscon', want: 'any', nick: 'F' });
  await sleep(500);
  assert(F2.matched && F2.matched.nick === 'D', 'F2(any) 与排队中的 D 匹配');
  assert(!E.matched, 'E 仍在排队');

  /* T7 want=brocon 的妹控 与 want=any 的兄控配对（any 被动接受指定偏好） */
  console.log('[T7] siscon(brocon) + brocon(any) 配对');
  const G = await makeClient({ role: 'siscon', want: 'brocon', nick: 'G' });
  await sleep(500);
  assert(G.matched && G.matched.nick === 'E', 'G(想要兄控) 与 E(brocon,any) 配对');

  /* T8 多人排队矩阵：I(兄控,想找妹控) 进来与 H(妹控,any) 配对 */
  console.log('[T8] 多人排队矩阵');
  const H = await makeClient({ role: 'siscon', want: 'any', nick: 'H' });
  await sleep(300);
  assert(H.waited && !H.matched, 'H 排队中');
  const I = await makeClient({ role: 'brocon', want: 'siscon', nick: 'I' });
  await sleep(500);
  assert(I.matched && I.matched.nick === 'H', 'I(兄控,想找妹控) 与 H 配对');

  /* T9 猝死断线 → 对方收到 peer_left */
  console.log('[T9] 猝死断线 → 对方收到 peer_left');
  await closeClient(I);
  await sleep(400);
  assert(I.closed, 'I 连接已关闭');
  assert(H.peerLeft, 'H 收到 peer_left（I 直接断线）');

  /* 清场 */
  [A, B, C, D, E, F, F2, G, H].forEach((c) => { try { c.ws.close(); } catch {} });
  await sleep(300);

  console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });

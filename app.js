/* ============================================================
   피클 합동 비서실 · 협업 데스크 — app.js
   - 실시간 동기화: MQTT over WSS (무료 공개 브로커) + BroadcastChannel/localStorage fallback
   - 선택: Firebase Realtime Database (REST + SSE)
   - AI 도우미: Gemini / Claude (키는 이 브라우저 localStorage에만 보관)
   ============================================================ */
(function () {
  'use strict';

  /* ================= 상수 ================= */
  var CONSONANTS = ['ㄱ', 'ㄴ', 'ㄷ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅅ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  var EXTRA_CONSONANTS = ['✦', '🤖', '★'];
  var COLORS = {
    pink:     { name: '핑크',   bg: '#FFD9E6', border: '#F59AB8', ink: '#C2185B', dot: '#F26D9A' },
    peach:    { name: '피치',   bg: '#FFE0C7', border: '#F3B183', ink: '#B8550C', dot: '#F58A1F' },
    yellow:   { name: '노랑',   bg: '#FFF0B3', border: '#EBC963', ink: '#8F6C00', dot: '#E8B923' },
    mint:     { name: '민트',   bg: '#D5F4E1', border: '#8ED4AE', ink: '#1B7A4B', dot: '#3DBB7C' },
    sky:      { name: '하늘',   bg: '#D6EBFF', border: '#8FC4F5', ink: '#1E5FA8', dot: '#4A9BE8' },
    lavender: { name: '라벤더', bg: '#E6DCFF', border: '#B7A0F0', ink: '#5B3BB5', dot: '#8E6BE8' },
    lime:     { name: '연두',   bg: '#E4F4C2', border: '#B5D97B', ink: '#4D7A12', dot: '#84B93A' },
    coral:    { name: '코랄',   bg: '#FFD8CC', border: '#F5A28E', ink: '#B33A20', dot: '#EE7A5E' }
  };
  var STATUSES = {
    '작업 중': { dot: '#34C759' },
    '회의 중': { dot: '#F06292' },
    '휴식':    { dot: '#FFB300' },
    '대기':    { dot: '#9AA0A6' }
  };
  var STATUS_LIST = Object.keys(STATUSES);
  var COLS = [
    { key: 'todo',  label: '대기',   cls: 'col-todo',  dot: '#E0B527' },
    { key: 'doing', label: '진행 중', cls: 'col-doing', dot: '#E85D8F' },
    { key: 'done',  label: '완료',   cls: 'col-done',  dot: '#3FAE6C' }
  ];
  var COL_LABEL = { todo: '대기', doing: '진행 중', done: '완료' };
  var NOTE_COLORS = {
    yellow: { bg: '#FFF5C4', border: '#EFD978' },
    pink:   { bg: '#FFE1EC', border: '#F5AEC8' },
    sky:    { bg: '#DAEEFF', border: '#93C8F2' },
    mint:   { bg: '#DCF6E4', border: '#93D3AB' },
    peach:  { bg: '#FFE7D1', border: '#F3BC8E' }
  };
  var NOTE_COLOR_KEYS = Object.keys(NOTE_COLORS);
  var BROKERS = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://test.mosquitto.org:8081/mqtt'
  ];
  var PRESENCE_TTL = 45000;
  var HEARTBEAT_MS = 10000;
  var FONT = "'Jua','Noto Sans KR',sans-serif";
  var AI_LS = 'pickle-desk:ai';
  var AI_DEFAULTS = {
    geminiKey: '', claudeKey: '', provider: 'gemini',
    geminiModel: 'gemini-2.0-flash', claudeModel: 'claude-sonnet-4-5'
  };
  var AI_SYSTEM = '당신은 "피클 합동 비서실 · 협업 데스크"의 AI 도우미입니다. 아래에 공유된 작업 보드(칸반), 공용 메모, 최근 채팅을 참고해서 사용자의 질문에 한국어로 친절하고 간결하게 답하세요. 목록은 짧게 정리하고, 필요하면 실행 가능한 다음 행동을 제안하세요. 이모지를 적절히 써도 좋습니다.';

  /* ================= 유틸 ================= */
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function timeStr(ts) {
    try { return new Date(ts).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }); }
    catch (e) { return ''; }
  }
  function relTime(ts) {
    var d = Date.now() - (ts || 0);
    if (d < 60000) return '방금 전';
    if (d < 3600000) return Math.floor(d / 60000) + '분 전';
    if (d < 86400000) return Math.floor(d / 3600000) + '시간 전';
    var dt = new Date(ts);
    return (dt.getMonth() + 1) + '.' + dt.getDate() + '.';
  }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }

  function safeColor(k) { return COLORS[k] ? k : 'pink'; }
  function safeStatus(s) { return STATUSES[s] ? s : '작업 중'; }
  function safeConsonant(c) {
    if (CONSONANTS.indexOf(c) >= 0 || EXTRA_CONSONANTS.indexOf(c) >= 0) return c;
    return 'ㅇ';
  }
  function cleanName(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 14); }
  function cleanText(s, max) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max || 80); }

  /* ================= 방 · 저장 키 ================= */
  function sanitizeRoomInput(v) {
    return String(v || '').trim().toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24);
  }
  var roomParam = '';
  try { roomParam = new URLSearchParams(location.search).get('room') || 'main'; } catch (e) { roomParam = 'main'; }
  var room = sanitizeRoomInput(roomParam) || 'main';
  var base = 'pickle-desk/' + room;
  var LS_STATE = 'pickle-desk:state:' + room;
  var LS_PROFILE = 'pickle-desk:profile';
  var LS_FB = 'pickle-desk:firebase-url';

  /* ================= 내 아이디 · 프로필 ================= */
  var myId = '';
  try {
    myId = sessionStorage.getItem('pickle-desk:cid') || '';
    if (!myId) {
      myId = 'c' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
      sessionStorage.setItem('pickle-desk:cid', myId);
    }
  } catch (e) {
    myId = 'c' + Math.random().toString(36).slice(2, 12);
  }

  function loadProfile() {
    try {
      var raw = lsGet(LS_PROFILE);
      if (!raw) return null;
      var p = JSON.parse(raw);
      if (!p || !p.name) return null;
      return { name: cleanName(p.name), consonant: safeConsonant(p.consonant), color: safeColor(p.color), status: safeStatus(p.status) };
    } catch (e) { return null; }
  }

  var profile = loadProfile();
  var me = null;
  var state = null;
  var liveMembers = new Map();
  var bc = null;
  var connMode = 'connecting';
  var gotRetained = false;
  var lastPresenceAt = 0;
  var fbUrl = String(lsGet(LS_FB) || '').trim();

  if (profile) {
    me = { id: myId, name: profile.name, consonant: profile.consonant, color: profile.color, status: profile.status, lastSeen: Date.now() };
    liveMembers.set(myId, Object.assign({}, me));
  }

  /* ================= 상태 정규화 ================= */
  function normalizeTask(t) {
    var col = ['todo', 'doing', 'done'].indexOf(t.col) >= 0 ? t.col : 'todo';
    var progress = clamp(Math.round(Number(t.progress) || 0), 0, 100);
    if (col === 'done') progress = 100;
    return {
      id: String(t.id),
      title: cleanText(t.title, 70) || '제목 없는 작업',
      tag: cleanText(t.tag, 14),
      assigneeId: String(t.assigneeId || ''),
      assigneeName: cleanName(t.assigneeName || ''),
      progress: progress,
      col: col,
      createdAt: Number(t.createdAt) || Date.now(),
      updatedAt: Number(t.updatedAt) || Date.now(),
      createdBy: typeof t.createdBy === 'string' ? t.createdBy.slice(0, 14) : ''
    };
  }
  function normalizeNote(n) {
    return {
      id: String(n.id),
      text: String(n.text == null ? '' : n.text).slice(0, 600),
      color: NOTE_COLORS[n.color] ? n.color : 'yellow',
      createdBy: cleanName(n.createdBy || '피클') || '피클',
      createdAt: Number(n.createdAt) || Date.now()
    };
  }
  function normalizeChat(c) {
    var type = c.type === 'system' ? 'system' : 'chat';
    return {
      id: String(c.id || uid()),
      type: type,
      text: String(c.text == null ? '' : c.text).slice(0, 2000),
      ts: Number(c.ts) || Date.now(),
      memberId: String(c.memberId || ''),
      name: cleanName(c.name || ''),
      consonant: safeConsonant(c.consonant),
      color: safeColor(c.color),
      ai: !!c.ai
    };
  }
  function mergeChats(a, b) {
    var map = new Map();
    (a || []).concat(b || []).forEach(function (c) {
      if (c && c.id) map.set(String(c.id), normalizeChat(c));
    });
    var arr = Array.from(map.values()).sort(function (x, y) { return (x.ts || 0) - (y.ts || 0); });
    return arr.slice(-80);
  }
  function normalizeState(s) {
    s = s && typeof s === 'object' ? s : {};
    var seeds = Array.isArray(s.seedMembers) ? s.seedMembers.filter(function (m) { return m && m.name; }).map(function (m) {
      return {
        id: String(m.id || ('seed-' + uid())),
        name: cleanName(m.name) || '피클',
        consonant: safeConsonant(m.consonant),
        color: safeColor(m.color),
        status: safeStatus(m.status),
        seed: true
      };
    }) : [];
    var tasks = Array.isArray(s.tasks) ? s.tasks.filter(function (t) { return t && t.id; }).map(normalizeTask) : [];
    var notes = Array.isArray(s.notes) ? s.notes.filter(function (n) { return n && n.id; }).map(normalizeNote) : [];
    var chat = Array.isArray(s.chat) ? mergeChats(s.chat, []) : [];
    return {
      v: 1,
      room: room,
      rev: Number(s.rev) || 0,
      updatedAt: Number(s.updatedAt) || 0,
      updatedBy: typeof s.updatedBy === 'string' ? s.updatedBy : '',
      seedMembers: seeds,
      tasks: tasks,
      notes: notes,
      chat: chat
    };
  }
  function persistLocal() { try { lsSet(LS_STATE, JSON.stringify(state)); } catch (e) {} }
  function loadLocalState() {
    try {
      var raw = lsGet(LS_STATE);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (s && Array.isArray(s.tasks)) return normalizeState(s);
    } catch (e) {}
    return null;
  }
  function seedState() {
    var now = Date.now();
    return normalizeState({
      v: 1, room: room, rev: 1, updatedAt: now, updatedBy: 'sample',
      seedMembers: [
        { id: 'seed-jemma', name: '젬마', consonant: 'ㅈ', color: 'pink', status: '작업 중', seed: true }
      ],
      tasks: [
        { id: 'seed-t3', title: '이번 주에 할 일 메모해 보기', tag: '할 일', assigneeId: '', assigneeName: '', progress: 0, col: 'todo', createdAt: now - 600000, updatedAt: now - 600000, createdBy: '젬마' },
        { id: 'seed-t2', title: '오늘의 브리핑 공유', tag: '공유', assigneeId: 'seed-jemma', assigneeName: '젬마', progress: 60, col: 'doing', createdAt: now - 1500000, updatedAt: now - 1500000, createdBy: '젬마' },
        { id: 'seed-t1', title: '합동 비서실 오픈', tag: '오픈', assigneeId: 'seed-jemma', assigneeName: '젬마', progress: 100, col: 'done', createdAt: now - 3600000, updatedAt: now - 3600000, createdBy: '젬마' }
      ],
      notes: [
        { id: 'seed-n1', text: '여러 피클이 함께 쓰는 협업 데스크예요.\n작업을 옮기고, 메모를 붙이고, 채팅으로 이야기해 보세요! 🥒', color: 'yellow', createdBy: '젬마', createdAt: now - 1800000 },
        { id: 'seed-n2', text: '이 페이지 주소를 그대로 공유하면 같은 방으로 연결돼요.\nhttps://github.com/jinhwankwon08-dotcom/pickle-desk', color: 'sky', createdBy: '젬마', createdAt: now - 1200000 }
      ],
      chat: [
        { id: 'seed-c1', type: 'system', text: '협업 데스크가 문을 열었어요. 같은 링크로 들어온 피클들과 실시간으로 이어져요.', ts: now - 1900000 },
        { id: 'seed-c2', type: 'chat', memberId: 'seed-jemma', name: '젬마', consonant: 'ㅈ', color: 'pink', text: '안녕하세요! 할 일은 보드에 올리고, 메모는 패드에 붙이고, 급한 말은 여기 채팅으로 건네 주세요. 🙂', ts: now - 1800000 }
      ]
    });
  }

  /* ================= 아바타 ================= */
  function avatarHTML(m, size) {
    size = size || 40;
    var c = COLORS[safeColor(m && m.color)];
    var con = esc(safeConsonant(m && m.consonant));
    return '<span class="pickle-avatar" aria-hidden="true" style="width:' + size + 'px;height:' + size + 'px">' +
      '<svg viewBox="0 0 64 64" width="' + size + '" height="' + size + '" role="presentation" xmlns="http://www.w3.org/2000/svg">' +
        '<rect x="3" y="3" width="58" height="58" rx="21" fill="' + c.bg + '" stroke="' + c.border + '" stroke-width="3"/>' +
        '<circle cx="23" cy="25.5" r="4.6" fill="#ffffff"/><circle cx="41" cy="25.5" r="4.6" fill="#ffffff"/>' +
        '<circle cx="23.6" cy="26.6" r="2.5" fill="#3b2a24"/><circle cx="41.6" cy="26.6" r="2.5" fill="#3b2a24"/>' +
        '<path d="M27.5 32.2 q4.5 4.2 9 0" fill="none" stroke="' + c.ink + '" stroke-width="2.4" stroke-linecap="round"/>' +
        '<circle cx="12.5" cy="33" r="3.1" fill="' + c.dot + '" opacity=".36"/><circle cx="51.5" cy="33" r="3.1" fill="' + c.dot + '" opacity=".36"/>' +
        '<text x="32" y="56" text-anchor="middle" font-family="' + FONT + '" font-size="24" font-weight="400" fill="' + c.ink + '">' + con + '</text>' +
      '</svg></span>';
  }

  /* ================= 참여자 (presence) ================= */
  function memberView(m, isMe) {
    return {
      id: String(m.id || ''),
      name: cleanName(m.name) || '피클',
      consonant: safeConsonant(m.consonant),
      color: safeColor(m.color),
      status: safeStatus(m.status),
      isMe: !!isMe,
      seed: !!m.seed
    };
  }
  function activeMembers() {
    var out = [];
    var mine = liveMembers.get(myId);
    if (mine) out.push(memberView(mine, true));
    liveMembers.forEach(function (m, id) { if (id !== myId) out.push(memberView(m, false)); });
    var names = {};
    out.forEach(function (m) { names[m.name] = true; });
    var seeds = (state && state.seedMembers) || [];
    seeds.forEach(function (s) { if (!names[s.name]) out.push(memberView(s, false)); });
    return out;
  }
  function pruneMembers() {
    var changed = false;
    var now = Date.now();
    liveMembers.forEach(function (m, id) {
      if (id !== myId && now - (m.lastSeen || 0) > PRESENCE_TTL) { liveMembers.delete(id); changed = true; }
    });
    return changed;
  }
  function upsertLive(p) {
    if (!p || !p.id || p.id === myId) return false;
    if (p.offline) { return liveMembers.delete(p.id); }
    var prev = liveMembers.get(p.id);
    var next = {
      id: p.id, name: cleanName(p.name) || '피클', consonant: safeConsonant(p.consonant),
      color: safeColor(p.color), status: safeStatus(p.status), lastSeen: Date.now()
    };
    liveMembers.set(p.id, next);
    return !prev || prev.name !== next.name || prev.consonant !== next.consonant || prev.color !== next.color || prev.status !== next.status;
  }
  function onPresenceMessage(p) {
    if (!p || !p.id || p.id === myId) return;
    var existed = liveMembers.has(p.id);
    var changed = upsertLive(p);
    if (changed || existed) { renderPresence(); renderScene(); }
    if (!existed && !p.offline) announceBack();
  }
  function announceBack() {
    var now = Date.now();
    if (now - lastPresenceAt > 3000) publishPresence();
  }
  function publishPresence(offline) {
    if (!me) return;
    lastPresenceAt = Date.now();
    if (!offline) {
      var self = liveMembers.get(myId) || { id: myId };
      self.id = myId; self.name = me.name; self.consonant = me.consonant; self.color = me.color; self.status = me.status; self.lastSeen = Date.now();
      delete self.offline;
      liveMembers.set(myId, self);
    }
    var p = { id: myId, name: me.name, consonant: me.consonant, color: me.color, status: me.status, ts: Date.now(), lastSeen: Date.now(), offline: !!offline };
    if (connMode === 'online' && mqttClient && mqttClient.connected) {
      try { mqttClient.publish(base + '/presence', JSON.stringify(p), { qos: 0 }); } catch (e) {}
    } else if (connMode === 'firebase') {
      fbPut('presence/' + myId, offline ? null : p);
    }
    if (bc) { try { bc.postMessage({ type: 'presence', member: p }); } catch (e) {} }
  }

  /* ================= 상태 변경 · 전파 ================= */
  function who() { return me ? me.name + ' 님이 ' : ''; }

  function publishState() {
    persistLocal();
    var payload = JSON.stringify(state);
    if (connMode === 'online' && mqttClient && mqttClient.connected) {
      try { mqttClient.publish(base + '/state', payload, { qos: 1, retain: true }); } catch (e) {}
    } else if (connMode === 'firebase') {
      fbPut('state', state);
    }
    if (bc) { try { bc.postMessage({ type: 'state', state: state }); } catch (e) {} }
  }
  function publishChat(msg) {
    if (connMode === 'online' && mqttClient && mqttClient.connected) {
      try { mqttClient.publish(base + '/chat', JSON.stringify(msg), { qos: 1 }); } catch (e) {}
    }
  }
  function commitState(mutator, opts) {
    opts = opts || {};
    if (typeof mutator === 'function') mutator(state);
    var chatMsg = null;
    if (opts.chat) chatMsg = normalizeChat(opts.chat);
    else if (opts.system) chatMsg = { id: uid(), type: 'system', text: String(opts.system).slice(0, 300), ts: Date.now(), memberId: '', name: '', consonant: 'ㅇ', color: 'yellow', ai: false };
    if (chatMsg && !state.chat.some(function (c) { return c.id === chatMsg.id; })) {
      state.chat.push(chatMsg);
      state.chat = mergeChats(state.chat, []);
    }
    state.rev = (Number(state.rev) || 0) + 1;
    state.updatedAt = Date.now();
    state.updatedBy = me ? me.name : '';
    persistLocal();
    renderAll();
    publishState();
    if (chatMsg) publishChat(chatMsg);
  }

  function onRemoteState(remote) {
    if (!remote || typeof remote !== 'object' || !Array.isArray(remote.tasks)) return;
    if (remote.room && remote.room !== room) return;
    gotRetained = true;
    var inc = normalizeState(remote);
    if (!state) { state = inc; persistLocal(); renderAll(); return; }
    var mergedChat = mergeChats(state.chat, inc.chat);
    var rRev = inc.rev, lRev = state.rev || 0;
    if (rRev > lRev || (rRev === lRev && inc.updatedAt > (state.updatedAt || 0))) {
      state = inc;
      state.chat = mergedChat;
      persistLocal();
      renderAll();
    } else if (rRev === lRev && inc.updatedAt < (state.updatedAt || 0)) {
      publishState();
    } else if (mergedChat.length !== (state.chat || []).length) {
      state.chat = mergedChat;
      persistLocal();
      renderChat();
    }
  }
  function onRemoteChat(msg) {
    if (!msg || !msg.id || !msg.text) return;
    if (msg.memberId && msg.memberId === myId) return;
    if (state.chat.some(function (c) { return c.id === msg.id; })) return;
    state.chat = mergeChats(state.chat, [msg]);
    persistLocal();
    renderChat();
  }
  function onBcMessage(ev) {
    var d = ev && ev.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'state') onRemoteState(d.state);
    else if (d.type === 'presence') onPresenceMessage(d.member);
  }
  function onStorageEvent(e) {
    if (e.key === LS_STATE && e.newValue) {
      try { onRemoteState(JSON.parse(e.newValue)); } catch (x) {}
    }
  }

  /* ================= MQTT (무료 실시간 브로커) ================= */
  var mqttClient = null;
  var mqttConnecting = false;
  var mqttRoundFails = 0;
  var mqttBrokerIdx = 0;
  var mqttReconnectTimer = null;
  var mqttRetryTimer = null;
  var seedTimer = null;

  function startMqtt() {
    if (mqttReconnectTimer) { clearTimeout(mqttReconnectTimer); mqttReconnectTimer = null; }
    if (mqttRetryTimer) { clearTimeout(mqttRetryTimer); mqttRetryTimer = null; }
    if (fbUrl) return;
    if (mqttConnecting) return;
    if (mqttClient && mqttClient.connected) return;
    if (typeof mqtt === 'undefined' || !mqtt || typeof mqtt.connect !== 'function') { goLocal(); return; }

    mqttConnecting = true;
    var url = BROKERS[mqttBrokerIdx % BROKERS.length];
    mqttBrokerIdx++;
    var settled = false;
    var wasUp = false;
    var client;

    try {
      client = mqtt.connect(url, {
        clientId: 'pdesk_' + myId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 18),
        clean: true,
        connectTimeout: 6000,
        reconnectPeriod: 0,
        keepalive: 30,
        protocolVersion: 4
      });
    } catch (e) {
      mqttConnecting = false;
      brokerFailed();
      return;
    }

    var failTimer = setTimeout(function () {
      if (settled) return;
      settled = true;
      try { client.end(true); } catch (e) {}
      if (mqttClient === client) mqttClient = null;
      mqttConnecting = false;
      brokerFailed();
    }, 7000);

    client.on('connect', function () {
      if (settled) { try { client.end(true); } catch (e) {} return; }
      settled = true;
      wasUp = true;
      clearTimeout(failTimer);
      mqttConnecting = false;
      mqttRoundFails = 0;
      mqttClient = client;
      onRealtimeUp('online');
    });
    client.on('message', function (topic, payload) {
      if (mqttClient !== client) return;
      handleTopic(topic, payload);
    });
    client.on('error', function () { /* close 또는 타임아웃에서 처리 */ });
    client.on('close', function () {
      if (!settled) {
        settled = true;
        clearTimeout(failTimer);
        mqttConnecting = false;
        brokerFailed();
        return;
      }
      if (wasUp && mqttClient === client) {
        mqttClient = null;
        if (connMode === 'online') setConnState('connecting');
        if (mqttReconnectTimer) clearTimeout(mqttReconnectTimer);
        mqttReconnectTimer = setTimeout(function () { mqttReconnectTimer = null; startMqtt(); }, 1500);
      }
    });
  }
  function brokerFailed() {
    if (fbUrl) return;
    mqttRoundFails++;
    if (mqttRoundFails < BROKERS.length) {
      startMqtt();
    } else {
      mqttRoundFails = 0;
      goLocal();
      if (mqttRetryTimer) clearTimeout(mqttRetryTimer);
      mqttRetryTimer = setTimeout(function () { mqttRetryTimer = null; mqttBrokerIdx = 0; startMqtt(); }, 20000);
    }
  }
  function goLocal() {
    setConnState('local');
    persistLocal();
    if (bc) { try { bc.postMessage({ type: 'state', state: state }); } catch (e) {} }
    if (me) publishPresence();
  }
  function onRealtimeUp(mode) {
    setConnState(mode);
    if (mode === 'online' && mqttClient) {
      gotRetained = false;
      var topics = [base + '/state', base + '/chat', base + '/presence'];
      try {
        mqttClient.subscribe(topics, { qos: 1 }, function (err) {
          if (err) return;
          if (me) publishPresence();
          if (seedTimer) clearTimeout(seedTimer);
          seedTimer = setTimeout(function () {
            if (!gotRetained) { gotRetained = true; publishState(); }
          }, 2600);
        });
      } catch (e) {}
    }
  }
  function handleTopic(topic, payload) {
    var msg;
    try { msg = JSON.parse(payload.toString()); } catch (e) { return; }
    if (topic === base + '/state') onRemoteState(msg);
    else if (topic === base + '/chat') onRemoteChat(msg);
    else if (topic === base + '/presence') onPresenceMessage(msg);
  }

  /* ================= Firebase Realtime Database (선택) ================= */
  var fbES = null;
  var fbPresES = null;
  var fbStateDeb = null;
  var fbPresDeb = null;

  function fbRoot() { return fbUrl.replace(/\/+$/, '') + '/pickle-desk/' + room; }
  function fbPut(path, value) {
    if (!fbUrl) return;
    var body = value === null ? 'null' : JSON.stringify(value);
    try {
      fetch(fbRoot() + '/' + path + '.json', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: body
      }).catch(function () {});
    } catch (e) {}
  }
  function fbFetchState() {
    if (!fbUrl || connMode !== 'firebase') return;
    fetch(fbRoot() + '/state.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (d && Array.isArray(d.tasks)) { gotRetained = true; onRemoteState(d); }
    }).catch(function () {});
  }
  function fbFetchPresence() {
    if (!fbUrl || connMode !== 'firebase') return;
    fetch(fbRoot() + '/presence.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (map) {
      if (!map || typeof map !== 'object') return;
      var now = Date.now();
      var changed = false;
      var seen = {};
      Object.keys(map).forEach(function (id) {
        var p = map[id];
        if (!p || typeof p !== 'object' || id === myId) return;
        var last = Number(p.lastSeen || p.ts || 0);
        if (last && now - last > PRESENCE_TTL) return;
        seen[id] = true;
        var prev = liveMembers.get(id);
        var next = { id: id, name: cleanName(p.name) || '피클', consonant: safeConsonant(p.consonant), color: safeColor(p.color), status: safeStatus(p.status), lastSeen: now };
        if (!prev || prev.name !== next.name || prev.status !== next.status || prev.color !== next.color || prev.consonant !== next.consonant) changed = true;
        liveMembers.set(id, next);
      });
      liveMembers.forEach(function (m, id) { if (id !== myId && !seen[id] && connMode === 'firebase') { liveMembers.delete(id); changed = true; } });
      if (changed) { renderPresence(); renderScene(); }
    }).catch(function () {});
  }
  function scheduleFbStateFetch() { if (fbStateDeb) clearTimeout(fbStateDeb); fbStateDeb = setTimeout(function () { fbStateDeb = null; fbFetchState(); }, 250); }
  function scheduleFbPresenceFetch() { if (fbPresDeb) clearTimeout(fbPresDeb); fbPresDeb = setTimeout(function () { fbPresDeb = null; fbFetchPresence(); }, 300); }

  function startFirebase() {
    if (!fbUrl || typeof EventSource === 'undefined') { fbUrl = ''; startMqtt(); return; }
    setConnState('connecting');
    var ok = false;
    var fail = function () {
      if (ok) return;
      try { if (fbES) fbES.close(); } catch (e) {}
      try { if (fbPresES) fbPresES.close(); } catch (e) {}
      fbES = null; fbPresES = null;
      fbUrl = '';
      toast('Firebase에 연결하지 못해 무료 실시간 모드로 전환했어요.');
      startMqtt();
    };
    var timer = setTimeout(fail, 7000);
    try {
      fbES = new EventSource(fbRoot() + '/state.json');
      fbPresES = new EventSource(fbRoot() + '/presence.json');
    } catch (e) { clearTimeout(timer); fail(); return; }

    var onUp = function () {
      if (ok) return;
      ok = true;
      clearTimeout(timer);
      setConnState('firebase');
      if (me) fbPut('presence/' + myId, { id: myId, name: me.name, consonant: me.consonant, color: me.color, status: me.status, ts: Date.now(), lastSeen: Date.now() });
      fbFetchState();
      fbFetchPresence();
      if (seedTimer) clearTimeout(seedTimer);
      seedTimer = setTimeout(function () { if (!gotRetained) { gotRetained = true; fbPut('state', state); } }, 2200);
    };
    fbES.onopen = onUp;
    fbPresES.onopen = onUp;
    fbES.onerror = function () { if (!ok) { clearTimeout(timer); fail(); } };
    fbES.addEventListener('put', function (ev) {
      if (!ok) onUp();
      try {
        var d = JSON.parse(ev.data);
        if (d && (d.path === '/' || d.path === '') && d.data) { gotRetained = true; onRemoteState(d.data); }
        else scheduleFbStateFetch();
      } catch (e) {}
    });
    fbES.addEventListener('patch', function () { scheduleFbStateFetch(); });
    fbPresES.addEventListener('put', function () { if (!ok) onUp(); scheduleFbPresenceFetch(); });
    fbPresES.addEventListener('patch', function () { scheduleFbPresenceFetch(); });
  }

  /* ================= AI 도우미 (Gemini / Claude) ================= */
  function loadAiCfg() {
    try {
      var raw = lsGet(AI_LS);
      if (raw) {
        var o = JSON.parse(raw) || {};
        return {
          geminiKey: String(o.geminiKey || '').trim(),
          claudeKey: String(o.claudeKey || '').trim(),
          provider: o.provider === 'claude' ? 'claude' : 'gemini',
          geminiModel: String(o.geminiModel || '').trim() || AI_DEFAULTS.geminiModel,
          claudeModel: String(o.claudeModel || '').trim() || AI_DEFAULTS.claudeModel
        };
      }
    } catch (e) {}
    return Object.assign({}, AI_DEFAULTS);
  }
  var aiCfg = loadAiCfg();
  var aiBusy = false;
  var aiLast = null;
  var aiPosted = false;

  function saveAiCfg() { try { lsSet(AI_LS, JSON.stringify(aiCfg)); } catch (e) {} }
  function hasKey(provider) { return provider === 'claude' ? !!aiCfg.claudeKey : !!aiCfg.geminiKey; }
  function activeProvider() {
    if (aiCfg.provider === 'claude' && hasKey('claude')) return 'claude';
    if (hasKey('gemini')) return 'gemini';
    if (hasKey('claude')) return 'claude';
    return aiCfg.provider === 'claude' ? 'claude' : 'gemini';
  }
  function providerLabel(p) { return p === 'claude' ? 'Claude' : 'Gemini'; }

  function buildDeskContext() {
    var lines = [];
    lines.push('[협업 데스크 · 방: ' + room + ']');
    lines.push('지금 시각: ' + new Date().toLocaleString('ko-KR'));
    lines.push('');
    lines.push('## 작업 보드 (Kanban)');
    var tasks = (state && state.tasks) || [];
    if (!tasks.length) lines.push('- (작업 없음)');
    tasks.forEach(function (t) {
      var a = resolveAssignee(t);
      var prog = t.col === 'done' ? 100 : (t.progress || 0);
      lines.push('- [' + (COL_LABEL[t.col] || '대기') + '] ' + t.title + ' | 담당: ' + (a ? a.name : '없음') + ' | 태그: ' + (t.tag || '일반') + ' | 진행률: ' + prog + '%');
    });
    lines.push('');
    lines.push('## 공용 메모 & 링크 패드');
    var notes = (state && state.notes) || [];
    if (!notes.length) lines.push('- (메모 없음)');
    notes.slice(0, 20).forEach(function (n) {
      var one = String(n.text || '').replace(/\n+/g, ' / ').slice(0, 220);
      lines.push('- ' + one + '  (' + (n.createdBy || '피클') + ')');
    });
    lines.push('');
    lines.push('## 최근 채팅');
    var chats = ((state && state.chat) || []).filter(function (c) { return c.type === 'chat'; }).slice(-10);
    if (!chats.length) lines.push('- (대화 없음)');
    chats.forEach(function (c) {
      lines.push('- ' + (c.name || '피클') + ': ' + String(c.text || '').replace(/\n+/g, ' ').slice(0, 160));
    });
    return lines.join('\n');
  }

  function makeAiError(status, detail, provider) {
    var msg;
    if (status === 400 && detail && /api key not valid|api_key_invalid|invalid api key|api key expired/i.test(detail)) {
      msg = 'API 키가 올바르지 않아요. 🤖 AI 설정에서 키를 다시 확인해 주세요.';
    } else if (status === 401 || status === 403) {
      msg = providerLabel(provider) + ' 키가 올바르지 않거나 권한이 없어요. 🤖 AI 설정에서 키를 확인해 주세요.';
    } else if (status === 404) {
      msg = '모델 이름을 찾지 못했어요. 🤖 AI 설정의 모델 이름을 확인해 주세요. (' + String(detail || '').slice(0, 120) + ')';
    } else if (status === 429) {
      msg = '사용 한도에 잠시 닿았어요 (429). 1~2분 뒤에 다시 시도해 주세요.';
    } else if (status >= 500) {
      msg = 'AI 서버가 잠시 바쁜가 봐요 (' + status + '). 잠시 후 다시 시도해 주세요.';
    } else {
      msg = 'AI 요청에 실패했어요' + (status ? ' (' + status + ')' : '') + (detail ? ': ' + String(detail).slice(0, 160) : '') + '.';
    }
    var e = new Error(msg);
    e.aiErr = true;
    e.status = status;
    return e;
  }

  function callGemini(prompt) {
    var key = aiCfg.geminiKey;
    var model = aiCfg.geminiModel || AI_DEFAULTS.geminiModel;
    var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);
    var body = {
      systemInstruction: { parts: [{ text: AI_SYSTEM }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.6, maxOutputTokens: 1200 }
    };
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) throw makeAiError(res.status, data && data.error && data.error.message, 'gemini');
          var cand = data.candidates && data.candidates[0];
          var parts = (cand && cand.content && cand.content.parts) || [];
          var text = parts.map(function (p) { return p.text || ''; }).join('').trim();
          if (!text) {
            var reason = (cand && cand.finishReason) || (data.promptFeedback && data.promptFeedback.blockReason) || '빈 응답';
            throw makeAiError(0, '답변을 받지 못했어요 (' + reason + ')', 'gemini');
          }
          return text;
        });
      });
  }

  function callClaude(prompt) {
    var key = aiCfg.claudeKey;
    var model = aiCfg.claudeModel || AI_DEFAULTS.claudeModel;
    return fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({ model: model, max_tokens: 1200, system: AI_SYSTEM, messages: [{ role: 'user', content: prompt }] })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) throw makeAiError(res.status, data && data.error && data.error.message, 'claude');
        var text = (data.content || []).filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text || ''; }).join('').trim();
        if (!text) throw makeAiError(0, '답변을 받지 못했어요.', 'claude');
        return text;
      });
    });
  }

  function updateAiKeyChips() {
    var g = $('chipGemini'), c = $('chipClaude');
    if (g) { g.textContent = 'Gemini · ' + (aiCfg.geminiKey ? '키 저장됨 ✓' : '키 없음'); g.className = 'ai-key-chip' + (aiCfg.geminiKey ? ' ok' : ''); }
    if (c) { c.textContent = 'Claude · ' + (aiCfg.claudeKey ? '키 저장됨 ✓' : '키 없음'); c.className = 'ai-key-chip' + (aiCfg.claudeKey ? ' ok' : ''); }
  }
  function openAiSettings() {
    $('geminiKeyInput').value = aiCfg.geminiKey;
    $('claudeKeyInput').value = aiCfg.claudeKey;
    $('geminiModelInput').value = aiCfg.geminiModel;
    $('claudeModelInput').value = aiCfg.claudeModel;
    $('geminiKeyInput').type = 'password';
    $('claudeKeyInput').type = 'password';
    updateAiKeyChips();
    openModal('aiSettingsModal');
  }
  function saveAiSettings(closeAfter) {
    aiCfg.geminiKey = $('geminiKeyInput').value.trim();
    aiCfg.claudeKey = $('claudeKeyInput').value.trim();
    aiCfg.geminiModel = $('geminiModelInput').value.trim() || AI_DEFAULTS.geminiModel;
    aiCfg.claudeModel = $('claudeModelInput').value.trim() || AI_DEFAULTS.claudeModel;
    if (!hasKey(aiCfg.provider)) {
      if (aiCfg.geminiKey) aiCfg.provider = 'gemini';
      else if (aiCfg.claudeKey) aiCfg.provider = 'claude';
    }
    saveAiCfg();
    updateAiKeyChips();
    if (closeAfter) {
      closeModal('aiSettingsModal');
      toast(hasKey('gemini') || hasKey('claude') ? 'AI 설정을 저장했어요. 키는 이 브라우저에만 보관돼요.' : '아직 AI 키가 비어 있어요. Gemini 무료 키를 넣어 보세요!');
    }
  }
  function clearAiKeys() {
    aiCfg.geminiKey = ''; aiCfg.claudeKey = '';
    saveAiCfg();
    if ($('geminiKeyInput')) $('geminiKeyInput').value = '';
    if ($('claudeKeyInput')) $('claudeKeyInput').value = '';
    updateAiKeyChips();
    toast('이 브라우저에 저장된 AI 키를 지웠어요.');
  }

  function renderAiProviderToggle(p) {
    var btns = $('aiProviderToggle').querySelectorAll('[data-provider]');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      var prov = b.getAttribute('data-provider');
      var ok = hasKey(prov);
      b.disabled = !ok;
      if (ok && prov === p) b.classList.add('on'); else b.classList.remove('on');
      b.innerHTML = providerLabel(prov) + ' <small>' + (ok ? '준비됨 ✓' : '키 없음') + '</small>';
    }
  }
  function refreshAiAskAvailability() {
    var anyKey = hasKey('gemini') || hasKey('claude');
    $('aiAskNoKey').hidden = anyKey;
    $('aiAskForm').hidden = !anyKey;
    if (!anyKey) return;
    var p = activeProvider();
    aiCfg.provider = p;
    saveAiCfg();
    renderAiProviderToggle(p);
  }
  var AI_PRESETS = {
    'board-summary': '지금 작업 보드를 한눈에 요약해 줘. 완료·진행 중·대기 현황과 눈에 띄는 점을 짧게 정리해 줘.',
    'next-actions': '지금 상황에서 다음에 할 일 3가지를 우선순위와 함께 제안해 줘.',
    'notes-organize': '공용 메모들을 주제별로 짧게 정리하고, 실행할 일이 있으면 뽑아 줘.'
  };
  function openAiAsk(mode) {
    if (!requireProfile()) return;
    aiLast = null;
    aiPosted = false;
    $('aiResultWrap').hidden = true;
    $('aiAskStatus').innerHTML = '';
    $('aiAutoPost').checked = true;
    $('aiPrompt').value = (mode && AI_PRESETS[mode]) ? AI_PRESETS[mode] : '';
    refreshAiAskAvailability();
    openModal('aiAskModal');
  }
  function aiTaskTitle(text) {
    var lines = String(text || '').split('\n').map(function (s) {
      return s.replace(/^[\s\-\*•\d\.\)\]]+/, '').replace(/[*_`#>]/g, '').trim();
    }).filter(function (s) { return s.length > 0; });
    var t = lines[0] || 'AI 제안 작업';
    return t.slice(0, 60);
  }
  function postAiReplyToChat(ai, quiet) {
    if (!ai || aiPosted || !me) return;
    var p = ai.provider;
    var msg = {
      id: uid(), type: 'chat', memberId: 'ai-' + p, name: '✨ ' + providerLabel(p),
      consonant: '✦', color: p === 'claude' ? 'lavender' : 'sky',
      text: ai.text.slice(0, 1800), ts: Date.now(), ai: true
    };
    commitState(function () {}, { chat: msg });
    aiPosted = true;
    if (!quiet) toast('AI 답변을 협업 채팅에 올렸어요.');
  }
  function showAiResult() {
    if (!aiLast) return;
    $('aiResultWrap').hidden = false;
    $('aiReplyMeta').textContent = '✨ ' + providerLabel(aiLast.provider) + '의 답변' + (aiPosted ? ' · 채팅에 올렸어요' : '');
    $('aiReply').textContent = aiLast.text;
    $('aiPostAgainBtn').hidden = aiPosted;
  }
  function sendAiQuestion() {
    if (aiBusy) return;
    if (!requireProfile()) return;
    var provider = activeProvider();
    if (!hasKey(provider)) { refreshAiAskAvailability(); return; }
    var q = $('aiPrompt').value.trim();
    if (!q) { toast('무엇을 물어볼지 먼저 적어 주세요.'); $('aiPrompt').focus(); return; }
    aiBusy = true;
    var btn = $('aiSendBtn');
    btn.disabled = true;
    btn.textContent = '생각 중…';
    $('aiResultWrap').hidden = true;
    $('aiAskStatus').innerHTML = '<div class="ai-loading"><span class="spinner"></span>' + providerLabel(provider) + '가 답을 쓰고 있어요…</div>';
    var prompt = buildDeskContext() + '\n\n## 요청\n' + q;
    var call = provider === 'claude' ? callClaude(prompt) : callGemini(prompt);
    call.then(function (text) {
      aiBusy = false;
      btn.disabled = false;
      btn.textContent = '✨ 물어보기';
      $('aiAskStatus').innerHTML = '';
      aiLast = { provider: provider, text: text, prompt: q };
      aiPosted = false;
      showAiResult();
      if ($('aiAutoPost').checked) postAiReplyToChat(aiLast, true);
      showAiResult();
    }).catch(function (err) {
      aiBusy = false;
      btn.disabled = false;
      btn.textContent = '✨ 물어보기';
      var msg = (err && err.aiErr) ? err.message : 'AI에 연결하지 못했어요. 인터넷 연결과 🤖 AI 설정의 키·모델 이름을 확인해 주세요. (브라우저에서 바로 호출하는 방식이라 네트워크가 막혀 있으면 실패할 수 있어요.)';
      $('aiAskStatus').innerHTML = '<div class="ai-error">' + esc(msg) + '</div>';
    });
  }

  /* ================= 연결 상태 표시 ================= */
  function setConnState(mode) {
    connMode = mode;
    var pill = $('connPill'), txt = $('connText'), detail = $('connDetail');
    var label = '연결 중…', cls = 'connecting', title = '실시간 서버에 연결하고 있어요…';
    var det = '실시간 서버에 연결 중이에요…';
    if (mode === 'online') {
      label = '실시간 연결됨'; cls = 'online';
      title = '실시간 동기화 중 · 방 ' + room;
      det = '실시간 연결됨 — 무료 공개 MQTT 브로커를 통해 ‘' + room + '’ 방이 동기화되고 있어요. 방 링크를 아는 사람은 누구나 들어올 수 있어요.';
    } else if (mode === 'local') {
      label = '로컬 모드'; cls = 'local';
      title = '이 브라우저에만 저장 중 (자동 재연결 시도)';
      det = '지금은 실시간 서버에 닿지 않아 이 브라우저에만 저장되고 있어요. 20초마다 자동으로 다시 연결을 시도하고, 같은 브라우저의 다른 탭과는 바로 공유돼요.';
    } else if (mode === 'firebase') {
      label = 'Firebase 연결됨'; cls = 'firebase';
      title = 'Firebase Realtime Database와 동기화 중';
      det = 'Firebase Realtime Database에 연결되어 ‘' + room + '’ 방을 동기화하고 있어요.';
    }
    pill.className = 'conn-pill ' + cls;
    txt.textContent = label;
    pill.title = title;
    if (detail) detail.textContent = det;
  }

  /* ================= 렌더 ================= */
  function renderPresence() {
    var list = activeMembers();
    var bar = $('avatarBar');
    var shown = list.slice(0, 6);
    var html = shown.map(function (m) {
      return '<span class="av-mini' + (m.isMe ? ' me' : '') + '" title="' + esc(m.name + ' · ' + m.status) + '">' + avatarHTML(m, 34) + '</span>';
    }).join('');
    if (list.length > 6) html += '<span class="av-more" title="더 많은 피클">+' + (list.length - 6) + '</span>';
    bar.innerHTML = html;
    var oc = $('onlineCount');
    if (oc) oc.textContent = String(list.length);
    var cob = $('chatOnlineBadge');
    if (cob) cob.textContent = '● 온라인 ' + list.length;
  }
  function renderScene() {
    var list = activeMembers();
    $('sceneMembers').innerHTML = list.map(function (m) {
      var st = STATUSES[safeStatus(m.status)];
      return '<div class="scene-member' + (m.isMe ? ' me' : '') + (m.seed ? ' seed' : '') + '">' +
        '<div class="speech"><i class="st-dot" style="background:' + st.dot + '"></i>' + esc(m.status) + '</div>' +
        avatarHTML(m, m.isMe ? 60 : 54) +
        '<div class="name-tag">' + esc(m.name) + (m.isMe ? ' <span class="me-mark">나</span>' : '') + '</div>' +
      '</div>';
    }).join('');
    $('onlinePill').innerHTML = '온라인 <b id="onlineCount">' + list.length + '</b>명';
  }
  function resolveAssignee(t) {
    var all = activeMembers();
    var m = null;
    if (t.assigneeId) m = all.filter(function (x) { return x.id === t.assigneeId; })[0] || null;
    if (!m && t.assigneeName) m = all.filter(function (x) { return x.name === t.assigneeName; })[0] || null;
    if (m) return m;
    if (t.assigneeName) return { id: '', name: t.assigneeName, consonant: 'ㅇ', color: 'peach', status: '대기', isMe: false, seed: false };
    return null;
  }
  function taskCardHTML(t, col) {
    var a = resolveAssignee(t);
    var prog = col.key === 'done' ? 100 : clamp(t.progress || 0, 0, 100);
    var moves = '';
    if (col.key === 'todo') {
      moves = '<button type="button" class="move-btn next" data-move="' + esc(t.id) + '" data-to="doing">진행 시작 →</button>';
    } else if (col.key === 'doing') {
      moves = '<button type="button" class="move-btn" data-move="' + esc(t.id) + '" data-to="todo">← 대기</button>' +
              '<button type="button" class="move-btn next" data-move="' + esc(t.id) + '" data-to="done">완료 ✓</button>';
    } else {
      moves = '<button type="button" class="move-btn" data-move="' + esc(t.id) + '" data-to="doing">← 진행 중으로</button>';
    }
    return '<article class="task' + (col.key === 'done' ? ' is-done' : '') + '" data-task="' + esc(t.id) + '">' +
      '<div class="task-top"><span class="tag">' + esc(t.tag || '일반') + '</span>' +
        '<span class="task-tools">' +
          '<button type="button" class="icon-btn" data-edit="' + esc(t.id) + '" title="수정" aria-label="' + esc(t.title) + ' 수정">✏️</button>' +
          '<button type="button" class="icon-btn" data-del="' + esc(t.id) + '" title="삭제" aria-label="' + esc(t.title) + ' 삭제">🗑️</button>' +
        '</span></div>' +
      '<div class="task-title">' + (col.key === 'done' ? '<span class="done-check">✓</span>' : '') + esc(t.title) + '</div>' +
      '<div class="task-meta">' + (a ? avatarHTML(a, 22) + '<span class="assignee">' + esc(a.name) + '</span>' : '<span class="assignee none">담당 없음</span>') + '</div>' +
      '<div class="progress-row"><div class="progress-track"><div class="progress-fill" style="width:' + prog + '%"></div></div><span class="progress-num">' + prog + '%</span></div>' +
      '<div class="task-actions">' + moves + '</div>' +
    '</article>';
  }
  function renderBoard() {
    var kanban = $('kanban');
    kanban.innerHTML = COLS.map(function (col) {
      var tasks = (state.tasks || []).filter(function (t) { return t.col === col.key; })
        .sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
      var cards = tasks.length ? tasks.map(function (t) { return taskCardHTML(t, col); }).join('')
        : '<div class="col-empty">아직 작업이 없어요<br><span>＋ 로 새 작업을 추가해 보세요</span></div>';
      return '<div class="col ' + col.cls + '" data-col="' + col.key + '">' +
        '<div class="col-head"><span class="col-name"><i class="col-dot" style="background:' + col.dot + '"></i>' + col.label + '</span>' +
          '<span class="col-head-right"><span class="col-count">' + tasks.length + '</span>' +
          '<button type="button" class="col-add" data-add-col="' + col.key + '" title="' + col.label + '에 작업 추가" aria-label="' + col.label + '에 작업 추가">＋</button></span></div>' +
        '<div class="col-body">' + cards + '</div></div>';
    }).join('');
  }
  function linkify(text) {
    var re = /(https?:\/\/[^\s<>"']+)/g;
    var out = '', last = 0, m;
    while ((m = re.exec(text))) {
      out += esc(text.slice(last, m.index));
      var u = m[1], trail = '';
      while (/[.,)\u300D\u300F\]]$/.test(u)) { trail = u.slice(-1) + trail; u = u.slice(0, -1); }
      out += '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(u) + '</a>' + esc(trail);
      last = m.index + m[1].length;
    }
    out += esc(text.slice(last));
    return out;
  }
  function renderNotes() {
    var grid = $('notesGrid');
    var notes = (state.notes || []).slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    $('notesCount').textContent = String(notes.length);
    if (!notes.length) {
      grid.innerHTML = '<div class="notes-empty">아직 붙은 메모가 없어요.<br>첫 메모를 남겨 보세요!</div>';
      return;
    }
    grid.innerHTML = notes.map(function (n, i) {
      var c = NOTE_COLORS[n.color] || NOTE_COLORS.yellow;
      var tilt = (i % 2 ? 1 : -1) * (0.5 + (i % 3) * 0.45);
      return '<div class="note" style="--tilt:' + tilt + 'deg; background:' + c.bg + '; border-color:' + c.border + '">' +
        '<div class="note-text">' + linkify(n.text) + '</div>' +
        '<div class="note-foot"><span>' + esc(n.createdBy || '피클') + ' · ' + relTime(n.createdAt) + '</span>' +
        '<button type="button" class="note-del" data-note-del="' + esc(n.id) + '" title="메모 삭제" aria-label="메모 삭제">✕</button></div></div>';
    }).join('');
  }
  var lastChatLen = 0;
  function renderChat() {
    var list = $('chatList');
    var msgs = state.chat || [];
    var nearBottom = (list.scrollHeight - list.scrollTop - list.clientHeight) < 100;
    if (!msgs.length) {
      list.innerHTML = '<div class="chat-empty">아직 대화가 없어요. 첫 마디를 건네 보세요!</div>';
      lastChatLen = 0;
      return;
    }
    list.innerHTML = msgs.map(function (m) {
      if (m.type === 'system') return '<div class="sys">' + esc(m.text) + '</div>';
      var isMine = m.memberId === myId;
      var mem = { name: m.name, consonant: m.consonant, color: m.color };
      return '<div class="msg' + (isMine ? ' me' : '') + (m.ai ? ' ai' : '') + '">' + avatarHTML(mem, 28) +
        '<div class="msg-main"><div class="msg-head"><b>' + esc(m.name || '피클') + (isMine ? ' <span class="me-mark">나</span>' : '') + '</b><span class="msg-time">' + timeStr(m.ts) + '</span></div>' +
        '<div class="msg-bubble">' + esc(m.text) + '</div></div></div>';
    }).join('');
    if (nearBottom || msgs.length > lastChatLen) list.scrollTop = list.scrollHeight;
    lastChatLen = msgs.length;
  }

  function pickerHTML(kind, sel) {
    if (kind === 'consonants') {
      return CONSONANTS.map(function (c) {
        return '<button type="button" class="con-btn' + (c === sel ? ' on' : '') + '" data-con="' + c + '" aria-pressed="' + (c === sel) + '">' + c + '</button>';
      }).join('');
    }
    if (kind === 'colors') {
      return Object.keys(COLORS).map(function (k) {
        var c = COLORS[k];
        return '<button type="button" class="swatch' + (k === sel ? ' on' : '') + '" data-color="' + k + '" title="' + c.name + '" aria-label="' + c.name + '" aria-pressed="' + (k === sel) + '" style="background:' + c.bg + '; --ring:' + c.border + '"></button>';
      }).join('');
    }
    return STATUS_LIST.map(function (s) {
      return '<button type="button" class="status-btn' + (s === sel ? ' on' : '') + '" data-status="' + esc(s) + '" aria-pressed="' + (s === sel) + '"><i class="st-dot" style="background:' + STATUSES[s].dot + '"></i>' + esc(s) + '</button>';
    }).join('');
  }
  function updateProfileUI() {
    var src = profile || obDraft;
    $('meAvatarPreview').innerHTML = avatarHTML(src, 46);
    $('meNamePreview').textContent = profile ? profile.name : '아직 입장 전';
    if (document.activeElement !== $('meName')) $('meName').value = profile ? profile.name : '';
    $('meConsonants').innerHTML = pickerHTML('consonants', src.consonant);
    $('meColors').innerHTML = pickerHTML('colors', src.color);
    $('meStatuses').innerHTML = pickerHTML('statuses', src.status);
  }
  function updateRoomUI() {
    $('roomLabel').textContent = room;
    var inv = inviteURL();
    if ($('inviteLinkInput')) $('inviteLinkInput').value = inv;
    document.title = '피클 합동 비서실 · 협업 데스크' + (room !== 'main' ? ' — ' + room : '');
  }
  function renderAll() {
    renderPresence();
    renderScene();
    renderBoard();
    renderNotes();
    renderChat();
    updateProfileUI();
    updateRoomUI();
  }

  /* ================= 토스트 · 모달 ================= */
  function toast(msg) {
    var wrap = $('toastWrap');
    var el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(function () {
      el.style.transition = 'opacity .3s ease, transform .3s ease';
      el.style.opacity = '0';
      el.style.transform = 'translateY(6px)';
      setTimeout(function () { try { el.remove(); } catch (e) {} }, 330);
    }, 2400);
  }
  function openModal(id) {
    var el = $(id);
    if (!el) return;
    el.hidden = false;
    document.body.classList.add('modal-open');
  }
  function closeModal(id) {
    var el = $(id);
    if (!el) return;
    el.hidden = true;
    var anyOpen = document.querySelector('.modal-backdrop:not([hidden])');
    if (!anyOpen) document.body.classList.remove('modal-open');
  }

  /* ================= 내 프로필 · 온보딩 ================= */
  var obDraft = { name: '젬마', consonant: 'ㅈ', color: 'pink', status: '작업 중' };

  function requireProfile() {
    if (me && profile) return true;
    openOnboard();
    return false;
  }
  function saveProfile(p) {
    profile = {
      name: cleanName(p.name) || '피클',
      consonant: safeConsonant(p.consonant),
      color: safeColor(p.color),
      status: safeStatus(p.status)
    };
    lsSet(LS_PROFILE, JSON.stringify(profile));
    me = { id: myId, name: profile.name, consonant: profile.consonant, color: profile.color, status: profile.status, lastSeen: Date.now() };
    liveMembers.set(myId, { id: myId, name: me.name, consonant: me.consonant, color: me.color, status: me.status, lastSeen: Date.now() });
    publishPresence();
    renderAll();
  }
  function renderOnboardPreview() {
    var name = cleanName(obDraft.name) || '피클';
    var st = STATUSES[safeStatus(obDraft.status)];
    $('onboardPreview').innerHTML = '<div class="ob-char">' + avatarHTML(obDraft, 88) + '</div>' +
      '<div class="ob-label"><b>' + esc(name) + '</b><i class="st-dot" style="background:' + st.dot + '"></i>' + esc(obDraft.status) + '</div>';
  }
  function renderOnboardPickers() {
    $('obConsonants').innerHTML = pickerHTML('consonants', obDraft.consonant);
    $('obColors').innerHTML = pickerHTML('colors', obDraft.color);
    $('obStatuses').innerHTML = pickerHTML('statuses', obDraft.status);
    renderOnboardPreview();
  }
  function openOnboard() {
    if (profile) obDraft = { name: profile.name, consonant: profile.consonant, color: profile.color, status: profile.status };
    $('obName').value = obDraft.name;
    renderOnboardPickers();
    openModal('onboardModal');
  }

  /* ================= 작업 (Kanban) 동작 ================= */
  var editingTaskId = null;
  var taskPresetCol = 'todo';

  function fillAssigneeSelect(selId, selName) {
    var sel = $('tAssignee');
    var list = activeMembers();
    var html = '<option value="">담당 없음</option>';
    var found = false;
    list.forEach(function (m) {
      var val = m.id || ('name:' + m.name);
      if (val === selId) found = true;
      html += '<option value="' + esc(val) + '" data-name="' + esc(m.name) + '">' + esc(m.name) + ' (' + esc(m.consonant) + ')' + (m.isMe ? ' · 나' : '') + '</option>';
    });
    if (selId && !found) {
      html += '<option value="' + esc(selId) + '" data-name="' + esc(selName || '') + '">' + esc(selName || '알 수 없는 피클') + '</option>';
    }
    sel.innerHTML = html;
    sel.value = selId || '';
    if (sel.value !== (selId || '')) sel.value = '';
  }
  function openTaskModal(taskId, presetCol) {
    if (!requireProfile()) return;
    editingTaskId = taskId || null;
    var t = taskId ? state.tasks.filter(function (x) { return x.id === taskId; })[0] : null;
    if (taskId && !t) return;
    $('taskModalTitle').textContent = t ? '작업 수정' : '새 작업 추가';
    $('tTitle').value = t ? t.title : '';
    $('tTag').value = t ? (t.tag || '') : '';
    fillAssigneeSelect(t ? t.assigneeId : myId, t ? t.assigneeName : (me ? me.name : ''));
    var colKey = t ? t.col : (presetCol || 'todo');
    taskPresetCol = presetCol || 'todo';
    $('tCol').value = colKey;
    var prog = t ? (t.col === 'done' ? 100 : (t.progress || 0)) : (colKey === 'done' ? 100 : 0);
    $('tProgress').value = prog;
    $('tProgressLabel').textContent = prog + '%';
    $('taskDeleteBtn').hidden = !t;
    openModal('taskModal');
    setTimeout(function () { try { $('tTitle').focus(); } catch (e) {} }, 40);
  }
  function saveTaskFromModal() {
    var title = cleanText($('tTitle').value, 70);
    if (!title) { toast('작업 제목을 입력해 주세요.'); $('tTitle').focus(); return; }
    var tag = cleanText($('tTag').value, 14) || '일반';
    var colKey = ['todo', 'doing', 'done'].indexOf($('tCol').value) >= 0 ? $('tCol').value : 'todo';
    var progress = clamp(parseInt($('tProgress').value, 10) || 0, 0, 100);
    if (colKey === 'done') progress = 100;
    var sel = $('tAssignee');
    var aId = sel.value || '';
    var opt = sel.options[sel.selectedIndex];
    var aName = aId && opt ? (opt.getAttribute('data-name') || '') : '';

    if (editingTaskId) {
      var target = state.tasks.filter(function (x) { return x.id === editingTaskId; })[0];
      if (!target) { closeModal('taskModal'); return; }
      commitState(function (s) {
        var tt = s.tasks.filter(function (x) { return x.id === editingTaskId; })[0];
        if (!tt) return;
        tt.title = title; tt.tag = tag; tt.col = colKey; tt.progress = progress;
        tt.assigneeId = aId; tt.assigneeName = aName; tt.updatedAt = Date.now();
      }, { system: who() + '‘' + title + '’ 작업을 수정했어요.' });
    } else {
      var t = {
        id: uid(), title: title, tag: tag, assigneeId: aId, assigneeName: aName,
        progress: progress, col: colKey, createdAt: Date.now(), updatedAt: Date.now(), createdBy: me ? me.name : ''
      };
      commitState(function (s) { s.tasks.push(normalizeTask(t)); }, { system: who() + '작업 추가 — ‘' + title + '’ (' + (COL_LABEL[colKey] || '대기') + ')' });
    }
    closeModal('taskModal');
    toast(editingTaskId ? '작업을 수정했어요.' : '새 작업을 추가했어요.');
    editingTaskId = null;
  }
  function moveTask(id, to) {
    if (['todo', 'doing', 'done'].indexOf(to) < 0) return;
    var t = state.tasks.filter(function (x) { return x.id === id; })[0];
    if (!t || t.col === to) return;
    var progress = t.progress || 0;
    if (to === 'done') progress = 100;
    else if (t.col === 'done') progress = Math.min(progress, 80);
    var verb = to === 'done' ? '완료했어요 ✓' : (to === 'doing' ? '진행 중으로 옮겼어요' : '대기로 되돌렸어요');
    commitState(function (s) {
      var tt = s.tasks.filter(function (x) { return x.id === id; })[0];
      if (!tt) return;
      tt.col = to; tt.progress = progress; tt.updatedAt = Date.now();
    }, { system: who() + '‘' + t.title + '’ 작업을 ' + verb });
  }
  function deleteTask(id) {
    var t = state.tasks.filter(function (x) { return x.id === id; })[0];
    if (!t) return;
    var ok = true;
    try { ok = window.confirm('‘' + t.title + '’ 작업을 삭제할까요?'); } catch (e) { ok = true; }
    if (!ok) return;
    commitState(function (s) { s.tasks = s.tasks.filter(function (x) { return x.id !== id; }); },
      { system: who() + '‘' + t.title + '’ 작업을 삭제했어요.' });
    toast('작업을 삭제했어요.');
  }

  /* ================= 메모 · 채팅 ================= */
  var noteColor = 'yellow';
  function addNote() {
    if (!requireProfile()) return;
    var text = $('noteInput').value.trim().slice(0, 300);
    if (!text) { toast('메모 내용을 입력해 주세요.'); $('noteInput').focus(); return; }
    var note = { id: uid(), text: text, color: noteColor, createdBy: me.name, createdAt: Date.now() };
    var snippet = text.replace(/\s+/g, ' ').slice(0, 24) + (text.length > 24 ? '…' : '');
    commitState(function (s) { s.notes.push(normalizeNote(note)); },
      { system: who() + '메모를 붙였어요 — “' + snippet + '”' });
    $('noteInput').value = '';
    toast('메모를 붙였어요.');
  }
  function deleteNote(id) {
    var n = state.notes.filter(function (x) { return x.id === id; })[0];
    if (!n) return;
    var ok = true;
    try { ok = window.confirm('이 메모를 삭제할까요?'); } catch (e) { ok = true; }
    if (!ok) return;
    commitState(function (s) { s.notes = s.notes.filter(function (x) { return x.id !== id; }); }, null);
  }
  function sendChat() {
    if (!requireProfile()) return;
    var text = $('chatInput').value.trim();
    if (!text) return;
    var msg = { id: uid(), type: 'chat', memberId: myId, name: me.name, consonant: me.consonant, color: me.color, text: text.slice(0, 500), ts: Date.now() };
    $('chatInput').value = '';
    commitState(function () {}, { chat: msg });
  }

  /* ================= 초대 링크 · 방 설정 ================= */
  function inviteURL() {
    return location.origin + location.pathname + '?room=' + encodeURIComponent(room);
  }
  function copyInvite() {
    var url = inviteURL();
    var done = function () { toast('초대 링크를 복사했어요! 같은 링크로 들어오면 이 방이에요.'); };
    var selectInSettings = function () {
      $('inviteLinkInput').value = url;
      openModal('settingsModal');
      setTimeout(function () { try { $('inviteLinkInput').focus(); $('inviteLinkInput').select(); } catch (e) {} }, 60);
      toast('복사가 막혀 있어요. 링크를 선택해 두었으니 Ctrl+C로 복사해 주세요.');
    };
    var fallback = function () {
      try {
        var ta = document.createElement('textarea');
        ta.value = url; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.focus(); ta.select();
        var ok = document.execCommand('copy');
        ta.remove();
        if (ok) done(); else selectInSettings();
      } catch (e) { selectInSettings(); }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done).catch(fallback);
    } else fallback();
  }
  function openSettings() {
    $('inviteLinkInput').value = inviteURL();
    $('roomInput').value = room;
    $('fbUrlInput').value = fbUrl;
    openModal('settingsModal');
  }
  function applyRoom() {
    var next = sanitizeRoomInput($('roomInput').value);
    if (!next) { toast('방 이름은 영문 소문자·숫자·- _로 입력해 주세요. (예: main, family)'); $('roomInput').focus(); return; }
    if (next === room) { toast('이미 이 방에 있어요.'); return; }
    location.href = location.pathname + '?room=' + encodeURIComponent(next);
  }

  /* ================= 이벤트 바인딩 ================= */
  function bindUI() {
    $('brandMascot').innerHTML = avatarHTML({ consonant: 'ㅍ', color: 'lime' }, 46);
    $('noteColors').innerHTML = NOTE_COLOR_KEYS.map(function (k) {
      var c = NOTE_COLORS[k];
      return '<button type="button" class="swatch' + (k === noteColor ? ' on' : '') + '" data-note-color="' + k + '" title="' + k + '" aria-label="메모 색 ' + k + '" style="background:' + c.bg + '; --ring:' + c.border + '"></button>';
    }).join('');

    /* 헤더 */
    $('copyInviteBtn').addEventListener('click', copyInvite);
    $('copyInviteBtn2').addEventListener('click', copyInvite);
    $('settingsBtn').addEventListener('click', openSettings);
    $('roomChip').addEventListener('click', openSettings);
    $('aiSettingsBtn').addEventListener('click', openAiSettings);
    $('boardSummaryBtn').addEventListener('click', function () { openAiAsk('board-summary'); });
    $('aiSummaryBtn').addEventListener('click', function () { openAiAsk('board-summary'); });
    $('aiAskBtn').addEventListener('click', function () { openAiAsk(''); });

    /* 모달 공통 */
    var backdrops = document.querySelectorAll('.modal-backdrop');
    for (var i = 0; i < backdrops.length; i++) {
      (function (bd) {
        bd.addEventListener('click', function (ev) {
          if (ev.target === bd) { if (bd.id !== 'onboardModal') closeModal(bd.id); }
        });
      })(backdrops[i]);
    }
    document.addEventListener('click', function (ev) {
      var el = ev.target && ev.target.closest ? ev.target.closest('[data-close]') : null;
      if (el) closeModal(el.getAttribute('data-close'));
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      var opens = document.querySelectorAll('.modal-backdrop:not([hidden])');
      for (var k = opens.length - 1; k >= 0; k--) {
        if (opens[k].id !== 'onboardModal') { closeModal(opens[k].id); break; }
      }
    });

    /* 온보딩 */
    $('obName').addEventListener('input', function () { obDraft.name = this.value; renderOnboardPreview(); });
    $('onboardModal').addEventListener('click', function (ev) {
      var t = ev.target;
      var con = t.closest ? t.closest('[data-con]') : null;
      if (con) { obDraft.consonant = con.getAttribute('data-con'); renderOnboardPickers(); return; }
      var col = t.closest ? t.closest('[data-color]') : null;
      if (col) { obDraft.color = col.getAttribute('data-color'); renderOnboardPickers(); return; }
      var st = t.closest ? t.closest('[data-status]') : null;
      if (st) { obDraft.status = st.getAttribute('data-status'); renderOnboardPickers(); return; }
    });
    $('obEnter').addEventListener('click', function () {
      var name = cleanName($('obName').value);
      if (!name) { toast('이름을 먼저 입력해 주세요.'); $('obName').focus(); return; }
      obDraft.name = name;
      var first = !profile;
      saveProfile(Object.assign({}, obDraft, { name: name }));
      closeModal('onboardModal');
      if (first) commitState(function () {}, { system: name + ' 님이 합동 비서실에 들어왔어요.' });
      toast(name + ' 피클로 입장했어요!');
    });

    /* 내 프로필 카드 */
    $('meName').addEventListener('change', function () {
      var n = cleanName(this.value);
      if (!profile) { openOnboard(); return; }
      if (!n) { this.value = profile.name; toast('이름을 입력해 주세요.'); return; }
      if (n !== profile.name) saveProfile(Object.assign({}, profile, { name: n }));
    });
    $('meConsonants').addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-con]') : null;
      if (!b) return;
      if (!requireProfile()) return;
      saveProfile(Object.assign({}, profile, { consonant: b.getAttribute('data-con') }));
    });
    $('meColors').addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-color]') : null;
      if (!b) return;
      if (!requireProfile()) return;
      saveProfile(Object.assign({}, profile, { color: b.getAttribute('data-color') }));
    });
    $('meStatuses').addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-status]') : null;
      if (!b) return;
      if (!requireProfile()) return;
      saveProfile(Object.assign({}, profile, { status: b.getAttribute('data-status') }));
    });

    /* 보드 */
    $('addTaskBtn').addEventListener('click', function () { openTaskModal(null, 'todo'); });
    $('kanban').addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      var mv = t.closest('[data-move]');
      if (mv) { if (!requireProfile()) return; moveTask(mv.getAttribute('data-move'), mv.getAttribute('data-to')); return; }
      var ed = t.closest('[data-edit]');
      if (ed) { openTaskModal(ed.getAttribute('data-edit')); return; }
      var dl = t.closest('[data-del]');
      if (dl) { if (!requireProfile()) return; deleteTask(dl.getAttribute('data-del')); return; }
      var ad = t.closest('[data-add-col]');
      if (ad) { openTaskModal(null, ad.getAttribute('data-add-col')); return; }
    });

    /* 작업 모달 */
    $('tCol').addEventListener('change', function () {
      if (this.value === 'done') { $('tProgress').value = 100; $('tProgressLabel').textContent = '100%'; }
    });
    $('tProgress').addEventListener('input', function () { $('tProgressLabel').textContent = this.value + '%'; });
    $('taskSaveBtn').addEventListener('click', saveTaskFromModal);
    $('taskCancelBtn').addEventListener('click', function () { editingTaskId = null; closeModal('taskModal'); });
    $('taskDeleteBtn').addEventListener('click', function () {
      var id = editingTaskId;
      closeModal('taskModal');
      if (id) deleteTask(id);
    });
    $('tTitle').addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); saveTaskFromModal(); } });

    /* 메모 */
    $('noteColors').addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-note-color]') : null;
      if (!b) return;
      noteColor = b.getAttribute('data-note-color');
      var sw = $('noteColors').querySelectorAll('.swatch');
      for (var s = 0; s < sw.length; s++) sw[s].classList.toggle('on', sw[s].getAttribute('data-note-color') === noteColor);
    });
    $('noteForm').addEventListener('submit', function (ev) { ev.preventDefault(); addNote(); });
    $('notesGrid').addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-note-del]') : null;
      if (!b) return;
      if (!requireProfile()) return;
      deleteNote(b.getAttribute('data-note-del'));
    });

    /* 채팅 */
    $('chatForm').addEventListener('submit', function (ev) { ev.preventDefault(); sendChat(); });

    /* 방 설정 */
    $('roomApplyBtn').addEventListener('click', applyRoom);
    $('roomInput').addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); applyRoom(); } });
    $('fbSaveBtn').addEventListener('click', function () {
      var u = $('fbUrlInput').value.trim().replace(/\/+$/, '');
      if (u && !/^https?:\/\//i.test(u)) { toast('https://로 시작하는 Realtime Database 주소를 넣어 주세요.'); $('fbUrlInput').focus(); return; }
      if (u) lsSet(LS_FB, u); else lsDel(LS_FB);
      toast(u ? 'Firebase 주소를 저장했어요. 다시 연결할게요…' : 'Firebase 주소를 지웠어요. 무료 브로커로 연결할게요…');
      setTimeout(function () { location.reload(); }, 600);
    });
    $('fbClearBtn').addEventListener('click', function () {
      lsDel(LS_FB);
      toast('Firebase 주소를 지웠어요. 무료 브로커로 연결할게요…');
      setTimeout(function () { location.reload(); }, 600);
    });

    /* AI 설정 모달 */
    $('geminiKeyInput').addEventListener('input', function () { aiCfg.geminiKey = this.value.trim(); saveAiCfg(); updateAiKeyChips(); });
    $('claudeKeyInput').addEventListener('input', function () { aiCfg.claudeKey = this.value.trim(); saveAiCfg(); updateAiKeyChips(); });
    $('geminiModelInput').addEventListener('change', function () { aiCfg.geminiModel = this.value.trim() || AI_DEFAULTS.geminiModel; saveAiCfg(); });
    $('claudeModelInput').addEventListener('change', function () { aiCfg.claudeModel = this.value.trim() || AI_DEFAULTS.claudeModel; saveAiCfg(); });
    $('aiSaveBtn').addEventListener('click', function () { saveAiSettings(true); });
    $('aiClearBtn').addEventListener('click', clearAiKeys);
    var eyes = document.querySelectorAll('[data-toggle-key]');
    for (var e = 0; e < eyes.length; e++) {
      eyes[e].addEventListener('click', function () {
        var inp = $(this.getAttribute('data-toggle-key'));
        if (!inp) return;
        inp.type = inp.type === 'password' ? 'text' : 'password';
      });
    }

    /* AI 질문 모달 */
    $('aiAskOpenSettings').addEventListener('click', function () { closeModal('aiAskModal'); openAiSettings(); });
    $('aiProviderToggle').addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-provider]') : null;
      if (!b || b.disabled) return;
      aiCfg.provider = b.getAttribute('data-provider');
      saveAiCfg();
      renderAiProviderToggle(aiCfg.provider);
    });
    $('aiQuickChips').addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-prompt]') : null;
      if (!b) return;
      var key = b.getAttribute('data-prompt');
      if (AI_PRESETS[key]) { $('aiPrompt').value = AI_PRESETS[key]; $('aiPrompt').focus(); }
    });
    $('aiSendBtn').addEventListener('click', sendAiQuestion);
    $('aiAddTaskBtn').addEventListener('click', function () {
      if (!aiLast) return;
      closeModal('aiAskModal');
      openTaskModal(null, 'todo');
      $('tTitle').value = aiTaskTitle(aiLast.text);
      $('tTag').value = 'AI';
      $('tProgress').value = 0;
      $('tProgressLabel').textContent = '0%';
    });
    $('aiAddNoteBtn').addEventListener('click', function () {
      if (!aiLast || !requireProfile()) return;
      var label = providerLabel(aiLast.provider);
      var noteText = ('✨ ' + label + ': ' + aiLast.text).slice(0, 600);
      var note = { id: uid(), text: noteText, color: aiLast.provider === 'claude' ? 'sky' : 'yellow', createdBy: me.name, createdAt: Date.now() };
      commitState(function (s) { s.notes.push(normalizeNote(note)); },
        { system: who() + 'AI(' + label + ') 답변을 메모로 붙였어요.' });
      toast('AI 답변을 공용 메모에 붙였어요.');
      closeModal('aiAskModal');
    });
    $('aiPostAgainBtn').addEventListener('click', function () {
      if (aiLast) { postAiReplyToChat(aiLast, false); showAiResult(); }
    });
  }

  /* ================= 타이머 · 페이지 이벤트 ================= */
  function heartbeat() {
    if (!me) return;
    publishPresence();
  }

  /* ================= 시작 ================= */
  function boot() {
    bindUI();

    state = loadLocalState() || seedState();

    if ('BroadcastChannel' in window) {
      try { bc = new BroadcastChannel('pickle-desk:' + room); bc.onmessage = onBcMessage; } catch (e) { bc = null; }
    }
    window.addEventListener('storage', onStorageEvent);

    setConnState('connecting');
    renderAll();

    if (!profile) openOnboard();

    if (fbUrl) startFirebase();
    else startMqtt();

    setInterval(heartbeat, HEARTBEAT_MS);
    setInterval(function () {
      if (pruneMembers()) { renderPresence(); renderScene(); }
    }, 4000);

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && me) publishPresence();
    });
    window.addEventListener('pagehide', function () { if (me) publishPresence(true); });
    window.addEventListener('beforeunload', function () { if (me) publishPresence(true); });
    window.addEventListener('pageshow', function () { if (me) publishPresence(); });
  }

  boot();
})();

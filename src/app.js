import { getPacks, savePack, removePack, makeId, customPack, audioErrorMessage, packSoundUrl } from './storage.js';
import { scoreTake } from './scoring.js';

const $ = id => document.getElementById(id);
const ui = Object.fromEntries([
  'homeScreen','playScreen','settingsScreen','customizeScreen','lobbyScreen','gameScreen','playerName','createRoom','roomCodeInput','joinRoom','homeStatus','roomCodeDisplay','copyRoomCode','playerCount','hostReady','guestReady','micStatusText','prepareMic','hostSettings','guestWaiting','packSelect','roundSelect','roundDown','roundUp','startMatch','syncProgress','syncLabel','syncPercent','syncBar','leaveRoom','connectionLabel','roundNumber','roundTotal','currentSoundName','stageHint','countdownOverlay','countdownText','countdownCaption','stagePlayerTags','scoreboard','recordIndicator','recordLabel','recordHelp','recordNow','playSample','resultOverlay','resultReveal','revealProgress','revealPosition','revealAvatar','revealPlayerName','revealScore','revealSoundName','revealAudioLabel','replayTake','revealRhythm','revealTiming','revealNextNote','resultSummary','resultKicker','resultTitle','resultScores','resultWheel','wheelOutcome','nextRound','resultWait','scoreBreakdown','smallRoomCode','copySmallCode','libraryDialog','soundLibraryOpen','soundLibraryOpenAlt','closeLibrary','libraryList','newPackName','createPack','soundUpload','recordSound','libraryMessage','toast','sampleAudio','backToLobby','appearanceName','colorSwatches','accessorySelect','soundVolume','volumeValue','reduceMotion','toggleFullscreen','customBackButton'
].map(id => [id,$(id)]));

const state = {
  role: null, peer: null, conn: null, connections: new Map(), players: [], playerIndex: 0, code: '', name: '', hostName: '', guestName: '',
  appearance: { color:'mint', accessory:'antenna' },
  packs: [], builtinPacks: [], micStream: null, micReady: false, guestReady: false, hostReady: false,
  clockOffset: 0, syncWaiters: new Map(), connectionBusy: false, reconnectTimer: 0,
  packRx: null, packWaiter: null, packWaiters: new Map(), game: null, matchOver: false, roundNo: 0,
  currentPack: null, currentSound: null, currentRecordAt: 0, recordTimer: 0, recordStopTimer: 0,
  countdownTimer: 0, pendingTakes: {}, totals: [0,0,0,0], lastResult: null, revealToken: 0, revealTake: null, revealEffect: '', revealManualPromise: null,
  audioContext: null, audioBuffers: new Map(), objectUrls: new Map(), stages: [], activeLibraryPack: '',
  matchEnding: false, packWriteBusy: false
};

const WHEEL_OUTCOMES = [
  { kind: 'bonus', points: 10, label: '+10 puan' },
  { kind: 'bonus', points: 20, label: '+20 puan' },
  { kind: 'effect', effect: 'radio', label: 'Telsiz sesi' },
  { kind: 'effect', effect: 'chipmunk', label: 'Sincap modu' },
  { kind: 'effect', effect: 'slow', label: 'Ağır çekim' },
  { kind: 'effect', effect: 'robot', label: 'Robot sesi' }
];

const LOOKS = {
  mint:'#74e8c1', coral:'#ff796e', violet:'#a994ff', sun:'#f4d264', sky:'#65c9e8', berry:'#e782bd'
};

function defaultAppearance(slot = 0) {
  const colors = ['mint','coral','violet','sun','sky','berry'];
  const accessories = ['antenna','headphones','glasses','none'];
  return { color:colors[slot % colors.length], accessory:accessories[slot % accessories.length] };
}

function sanitizeAppearance(value) {
  const fallback = defaultAppearance(0);
  return {
    color:Object.hasOwn(LOOKS, value?.color) ? value.color : fallback.color,
    accessory:['antenna','headphones','glasses','none'].includes(value?.accessory) ? value.accessory : fallback.accessory
  };
}

function loadAppearance() {
  try { return sanitizeAppearance(JSON.parse(localStorage.getItem('yanki-gorunum') || '{}')); }
  catch { return defaultAppearance(0); }
}

function makePlayer(slot, name, appearance = defaultAppearance(slot), active = true) {
  return { slot, name:cleanName(name, `Oyuncu ${slot + 1}`), appearance:sanitizeAppearance(appearance), active:Boolean(active), ready:false };
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[char]);
}

function setHomeStatus(message, kind = '') {
  ui.homeStatus.className = `inline-status ${kind}`;
  ui.homeStatus.lastElementChild.textContent = message;
}

function toast(message, kind = '') {
  ui.toast.textContent = message;
  ui.toast.classList.toggle('error', kind === 'error');
  ui.toast.classList.add('visible');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => ui.toast.classList.remove('visible'), 3400);
}

function setScreen(name) {
  const screens = { home:ui.homeScreen, play:ui.playScreen, settings:ui.settingsScreen, customize:ui.customizeScreen, lobby:ui.lobbyScreen, game:ui.gameScreen };
  for (const [screen, element] of Object.entries(screens)) element?.classList.toggle('hidden', name !== screen);
  document.body.classList.toggle('in-session', name === 'lobby' || name === 'game');
  state.stages.forEach((stage, index) => {
    const activeStage = name === 'lobby' ? 1 : name === 'game' ? 2 : name === 'customize' ? 3 : 0;
    if (index === activeStage) stage?.render();
    else stage?.pause?.();
  });
}

function updateFullscreenButton() {
  const isFullscreen = Boolean(document.fullscreenElement);
  ui.toggleFullscreen.setAttribute('aria-label', isFullscreen ? 'Tam ekrandan çık' : 'Tam ekranı aç');
  ui.toggleFullscreen.title = isFullscreen ? 'Tam ekrandan çık' : 'Tam ekran';
  ui.toggleFullscreen.textContent = isFullscreen ? '⤢' : '⛶';
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  else document.documentElement.requestFullscreen?.({ navigationUI:'hide' }).catch(() => toast('Bu tarayıcı tam ekranı desteklemiyor.', 'error'));
}

function makeCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  return [...bytes].map(byte => alphabet[byte % alphabet.length]).join('');
}

function activePlayers() { return state.players.filter(player => player?.active); }
function connectedGuestCount() { return [...state.connections.values()].filter(entry => entry.conn?.open && entry.slot != null).length; }

function ensurePlayerSlots() {
  while (state.players.length < 4) state.players.push({ slot:state.players.length, active:false, ready:false, name:`Oyuncu ${state.players.length + 1}`, appearance:{ color:'mint', accessory:'antenna' } });
}

function playerAt(slot) { return state.players[slot] || null; }

function broadcastRoomState() {
  if (state.role === 'host') sendMessage({ t:'room-state', players:state.players.map(player => ({ ...player })) });
}

function applyLocalAppearance() {
  ui.appearanceName.value = state.name || '';
  ui.accessorySelect.value = state.appearance.accessory || 'antenna';
  ui.colorSwatches.querySelectorAll('[data-look-color]').forEach(button => button.classList.toggle('selected', button.dataset.lookColor === state.appearance.color));
  state.stages.forEach(stage => stage?.setAppearance(state.playerIndex, state.appearance));
}

function updateRoomUI() {
  ensurePlayerSlots();
  ui.roomCodeDisplay.textContent = state.code || '-----';
  ui.smallRoomCode.textContent = state.code || '-----';
  const host = playerAt(0) || { name:state.hostName || 'Kurucu', ready:false };
  $('hostName').textContent = host.name || 'Kurucu';
  $('hostAvatar').textContent = (host.name || 'K').slice(0,1).toLocaleUpperCase('tr-TR');
  $('hostAvatar').style.backgroundColor = LOOKS[host.appearance?.color] || LOOKS.mint;
  ui.hostReady.textContent = host.ready ? 'HAZIR' : 'MİKROFON GEREKLİ';
  ui.hostReady.className = `ready-tag ${host.ready ? 'ready' : 'waiting'}`;
  for (let slot = 1; slot < 4; slot++) {
    const player = playerAt(slot);
    const row = $(`guestSlot${slot}`);
    const joined = Boolean(player?.active);
    row.classList.toggle('player-slot-empty', !joined);
    $(`guestName${slot}`).textContent = joined ? player.name : `Oyuncu ${slot + 1} bekleniyor`;
    $(`guestSub${slot}`).textContent = joined ? 'SAHNEDE' : (slot === 1 ? 'DAVET KODUNU PAYLAŞ' : 'ODA BOŞ');
    $(`guestReady${slot}`).textContent = joined ? (player.ready ? 'HAZIR' : 'MİKROFON GEREKLİ') : 'BEKLENİYOR';
    $(`guestReady${slot}`).className = `ready-tag ${joined && player.ready ? 'ready' : 'waiting'}`;
    $(`guestAvatar${slot}`).textContent = joined ? (player.name || 'Y')[0].toLocaleUpperCase('tr-TR') : '+';
    $(`guestAvatar${slot}`).className = `avatar ${joined ? 'avatar-guest' : 'avatar-empty'}`;
    $(`guestAvatar${slot}`).style.backgroundColor = joined ? (LOOKS[player.appearance?.color] || LOOKS.mint) : '';
    if (joined) state.stages.forEach(stage => stage?.setAppearance(slot, player.appearance));
  }
  const count = activePlayers().length;
  ui.playerCount.innerHTML = `${count} <i>/ 4</i>`;
  ui.connectionLabel.textContent = count >= 2 ? `${count} OYUNCU BAĞLI` : 'OYUNCU BEKLENİYOR';
  ui.connectionLabel.style.color = count >= 2 ? 'var(--green)' : 'var(--yellow)';
  ui.prepareMic.textContent = state.micReady ? 'Mikrofon hazır ✓' : 'Mikrofonu hazırla';
  ui.prepareMic.classList.toggle('ok', state.micReady);
  ui.micStatusText.textContent = state.micReady
    ? 'Mikrofonun açık. Kayıt yalnızca tur sırasında alınır.'
    : 'Hazır olduğunda tarayıcı mikrofon izni isteyecek.';
  ui.hostSettings.classList.toggle('hidden', state.role !== 'host');
  ui.guestWaiting.classList.toggle('hidden', state.role !== 'guest');
  const ready = count >= 2 && activePlayers().every(player => player.ready);
  ui.startMatch.disabled = !(state.role === 'host' && ready && state.micReady && !state.startingMatch);
  ui.startMatch.firstElementChild.textContent = state.startingMatch ? 'Ses paketi hazırlanıyor…' : (ready && state.micReady ? 'Oyuna başla' : 'Oyuncular ve mikrofonlar hazır olunca başla');
  applyLocalAppearance();
}

function showConnectionProblem(message, returnHome = false) {
  setHomeStatus(message, 'error');
  ui.micStatusText.textContent = message;
  ui.connectionLabel.textContent = 'SORUN VAR';
  ui.connectionLabel.style.color = 'var(--coral)';
  if (returnHome) {
    setScreen('play');
    setTimeout(() => { if (!state.peer) setHomeStatus(message, 'error'); }, 0);
  }
}

function getPeerConstructor() {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const check = () => {
      if (window.Peer) return resolve(window.Peer);
      if (Date.now() - started > 7000) return reject(new Error('PeerJS bağlantı aracı yüklenemedi. İnternet bağlantını kontrol edip sayfayı yenile.'));
      setTimeout(check, 80);
    };
    check();
  });
}

function peerOptions() {
  return { debug: 1, config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] } };
}

function createPeer(id) {
  return getPeerConstructor().then(PeerClass => new PeerClass(id, peerOptions()));
}

function waitPeerOpen(peer, timeout = 10000) {
  return new Promise((resolve, reject) => {
    if (peer.open) return resolve(peer.id);
    const timer = setTimeout(() => reject(new Error('Bağlantı sunucusu yanıt vermedi. Biraz sonra yeniden dene.')), timeout);
    peer.once('open', id => { clearTimeout(timer); resolve(id); });
    peer.once('error', error => { clearTimeout(timer); reject(error); });
  });
}

function peerErrorText(error) {
  const type = error?.type || '';
  if (type === 'peer-unavailable') return 'Bu kodla açık bir oda bulunamadı. Kodu kontrol edip yeniden dene.';
  if (type === 'unavailable-id') return 'Bu davet kodu dolu. Yeni bir oda kodu oluşturuluyor.';
  if (type === 'network' || type === 'socket-error' || type === 'server-error') return 'Oda sunucusuna ulaşılamadı. İnternet bağlantını kontrol et.';
  return error?.message || 'Bağlantı kurulamadı. Yeniden deneyebilirsin.';
}

async function createRoom() {
  document.documentElement.requestFullscreen?.({ navigationUI:'hide' }).catch(() => {});
  if (state.peer) await leaveRoom(false);
  state.name = ui.playerName.value.trim() || 'Misket';
  ui.playerName.value = state.name;
  try { localStorage.setItem('yanki-oyuncu-adi', state.name); } catch {}
  state.appearance = loadAppearance();
  state.role = 'host'; state.hostName = state.name; state.guestName = ''; state.guestReady = false;
  state.connections = new Map(); state.players = [makePlayer(0, state.name, state.appearance, true), ...Array.from({length:3}, (_, index) => makePlayer(index + 1, `Oyuncu ${index + 2}`, defaultAppearance(index + 1), false))];
  state.playerIndex = 0;
  setHomeStatus('Oda açılıyor…');
  ui.createRoom.disabled = true;
  try {
    let peer;
    for (let attempt = 0; attempt < 3; attempt++) {
      state.code = makeCode();
      peer = await createPeer(`yp-${state.code.toLowerCase()}`);
      try { await waitPeerOpen(peer); break; }
      catch (error) {
        peer.destroy();
        if (error?.type !== 'unavailable-id' || attempt === 2) throw error;
      }
    }
    state.peer = peer;
    peer.on('connection', incoming => acceptConnection(incoming));
    peer.on('disconnected', () => {
      ui.connectionLabel.textContent = 'YENİDEN BAĞLANIYOR';
      try { peer.reconnect(); } catch {}
    });
    peer.on('error', error => {
      if (error?.type !== 'peer-unavailable') toast(peerErrorText(error), 'error');
    });
    state.hostReady = false; state.guestReady = false; state.micReady = false;
    updateRoomUI(); setScreen('lobby');
    toast('Odan hazır. Davet kodunu ekibinle paylaş.');
  } catch (error) {
    state.peer = null; state.role = null;
    setHomeStatus(peerErrorText(error), 'error');
  } finally { ui.createRoom.disabled = false; }
}

async function joinRoom() {
  document.documentElement.requestFullscreen?.({ navigationUI:'hide' }).catch(() => {});
  if (state.peer) await leaveRoom(false);
  const code = ui.roomCodeInput.value.trim().toUpperCase();
  if (!/^[A-HJ-NP-Z2-9]{5}$/.test(code)) {
    setHomeStatus('Davet kodu 5 harf veya rakam olmalı.', 'error'); return;
  }
  state.name = ui.playerName.value.trim() || 'Yankı';
  ui.playerName.value = state.name;
  try { localStorage.setItem('yanki-oyuncu-adi', state.name); } catch {}
  state.appearance = loadAppearance();
  state.role = 'guest'; state.code = code; state.guestName = state.name; state.hostReady = false; state.guestReady = false;
  state.players = [makePlayer(0, 'Kurucu', defaultAppearance(0), true), makePlayer(1, state.name, state.appearance, false), makePlayer(2, 'Oyuncu 3', defaultAppearance(2), false), makePlayer(3, 'Oyuncu 4', defaultAppearance(3), false)];
  state.playerIndex = 1;
  updateRoomUI();
  setScreen('lobby');
  ui.micStatusText.textContent = 'Oda bulunuyor…';
  ui.connectionLabel.textContent = 'BAĞLANIYOR';
  try {
    const peer = await createPeer();
    state.peer = peer;
    await waitPeerOpen(peer);
    peer.on('disconnected', () => {
      try { peer.reconnect(); } catch {}
      scheduleReconnect();
    });
    peer.on('error', error => {
      if (error?.type === 'peer-unavailable') {
        showConnectionProblem('Bu kodla açık bir oda bulunamadı. Kodu kontrol edip yeniden dene.', true);
        destroyPeerOnly();
      } else if (error?.type !== 'disconnected') showConnectionProblem(peerErrorText(error));
    });
    connectToHost();
  } catch (error) {
    showConnectionProblem(peerErrorText(error), true);
    destroyPeerOnly();
  }
}

function connectToHost() {
  if (!state.peer || state.role !== 'guest' || state.connectionBusy || state.conn?.open) return;
  state.connectionBusy = true;
  ui.micStatusText.textContent = 'Oda kurucusuna bağlanıyor…';
  let connection;
  try { connection = state.peer.connect(`yp-${state.code.toLowerCase()}`, { reliable: true, serialization: 'binary' }); }
  catch (error) { state.connectionBusy = false; showConnectionProblem(peerErrorText(error)); return; }
  state.conn = connection;
  attachConnection(connection, 'guest');
}

function acceptConnection(connection) {
  if (state.connections.size >= 3) {
    connection.on('open', () => {
      try { connection.send({ t: 'room-error', code: 'full', text: 'Bu oda dolu. En fazla dört oyuncu katılabilir.' }); } catch {}
      setTimeout(() => connection.close(), 200);
    });
    return;
  }
  state.connections.set(connection.peer, { conn:connection, slot:null });
  attachConnection(connection, 'host', connection.peer);
}

function attachConnection(connection, side, peerId = '') {
  connection.on('open', () => {
    if (side === 'guest' && state.conn !== connection) return;
    if (side === 'guest') state.connectionBusy = false;
    if (side === 'guest') {
      connection.send({ t: 'hello', code: state.code, name: state.name, appearance:state.appearance });
      if (state.micReady) connection.send({ t: 'ready', name: state.name, appearance:state.appearance, ready:true });
    }
    updateRoomUI();
  });
  connection.on('data', data => {
    if (side === 'guest' ? state.conn === connection : state.connections.get(peerId)?.conn === connection) handleMessage(data, side, peerId);
  });
  connection.on('close', () => {
    if (side === 'host') {
      const entry = state.connections.get(peerId);
      if (entry?.conn !== connection) return;
      const slot = entry.slot;
      state.connections.delete(peerId);
      if (slot != null && state.players[slot]) { state.players[slot].active = false; state.players[slot].ready = false; }
      ui.micStatusText.textContent = 'Bir oyuncunun bağlantısı koptu. Oda açık; aynı kodla yeniden bağlanabilir.';
      toast('Bir oyuncunun bağlantısı kesildi. Oda kodun hâlâ geçerli.');
      broadcastRoomState();
      updateRoomUI();
      maybeFinishRound();
    } else {
      if (state.conn !== connection) return;
      state.conn = null; state.connectionBusy = false;
      ui.micStatusText.textContent = 'Bağlantı kesildi. Yeniden bağlanılıyor…';
      ui.connectionLabel.textContent = 'YENİDEN BAĞLANIYOR';
      scheduleReconnect();
    }
  });
  connection.on('error', error => {
    state.connectionBusy = false;
    if (error?.type === 'peer-unavailable') {
      showConnectionProblem('Bu kodla açık bir oda bulunamadı. Kodu kontrol edip yeniden dene.', side === 'guest');
      if (side === 'guest') destroyPeerOnly();
    } else showConnectionProblem(peerErrorText(error));
  });
}

function scheduleReconnect() {
  if (state.role !== 'guest' || state.reconnectTimer || !state.peer) return;
  let tries = 0;
  const attempt = () => {
    state.reconnectTimer = 0;
    if (state.role !== 'guest' || state.conn?.open) return;
    if (tries > 8) {
      ui.micStatusText.textContent = 'Yeniden bağlanamadı. Kodu girerek tekrar katılabilirsin.';
      ui.connectionLabel.textContent = 'BAĞLANTI YOK';
      return;
    }
    tries++;
    connectToHost();
    state.reconnectTimer = setTimeout(attempt, Math.min(9000, 800 * (2 ** Math.min(tries, 3))));
  };
  state.reconnectTimer = setTimeout(attempt, 700);
}

function destroyPeerOnly() {
  clearTimeout(state.reconnectTimer); state.reconnectTimer = 0;
  try { state.conn?.close(); } catch {}
  state.conn = null;
  for (const entry of state.connections.values()) { try { entry.conn.close(); } catch {} }
  state.connections.clear();
  try { state.peer?.destroy(); } catch {}
  state.peer = null; state.connectionBusy = false;
}

async function leaveRoom(showHome = true) {
  clearTimeout(state.recordTimer); clearTimeout(state.recordStopTimer); clearInterval(state.countdownTimer);
  state.recordTimer = state.recordStopTimer = state.countdownTimer = 0;
  destroyPeerOnly();
  if (state.micStream) for (const track of state.micStream.getTracks()) track.stop();
  state.micStream = null; state.micReady = false; state.hostReady = false; state.guestReady = false;
  state.role = null; state.code = ''; state.game = null; state.currentPack = null; state.currentSound = null;
  state.matchOver = false; state.pendingTakes = {}; state.guestName = ''; state.startingMatch = false; state.players = []; state.playerIndex = 0; state.totals = [0,0,0,0];
  if (showHome) setScreen('home');
}

function sendToPeer(peerId, message) {
  const connection = state.connections.get(peerId)?.conn;
  if (!connection?.open) return false;
  try { connection.send(message); return true; }
  catch { return false; }
}

function sendMessage(message, peerId = '') {
  if (state.role === 'host') {
    if (peerId) return sendToPeer(peerId, message);
    let sent = false;
    for (const [id, entry] of state.connections) if (entry.conn?.open) sent = sendToPeer(id, message) || sent;
    return sent;
  }
  if (!state.conn?.open) return false;
  try { state.conn.send(message); return true; }
  catch { showConnectionProblem('Bağlantı meşgul. Biraz sonra yeniden dene.'); return false; }
}

function handleMessage(message, side, peerId = '') {
  if (!message || typeof message !== 'object') return;
  if (message.t === 'room-error') {
    const full = message.code === 'full';
    showConnectionProblem(full ? 'Bu oda dolu. En fazla dört oyuncu katılabilir.' : (message.text || 'Oda bağlantısı reddedildi.'), side === 'guest');
    if (side === 'guest') destroyPeerOnly();
    return;
  }
  if (message.t === 'hello' && side === 'host') {
    if (message.code !== state.code) { sendMessage({ t:'room-error', code:'wrong', text:'Oda kodu eşleşmiyor.' }, peerId); return; }
    const entry = state.connections.get(peerId);
    if (!entry) return;
    let slot = entry.slot;
    if (slot == null) slot = state.players.findIndex((player, index) => index > 0 && !player.active);
    if (slot < 1) { sendMessage({ t:'room-error', code:'full', text:'Bu oda dolu. En fazla dört oyuncu katılabilir.' }, peerId); return; }
    entry.slot = slot;
    state.players[slot] = makePlayer(slot, cleanName(message.name, `Oyuncu ${slot + 1}`), sanitizeAppearance(message.appearance), true);
    state.connections.set(peerId, entry);
    state.guestName = state.players[slot].name;
    sendMessage({ t:'welcome', playerIndex:slot, players:state.players.map(player => ({ ...player })) }, peerId);
    broadcastRoomState();
    updateRoomUI();
    if (state.game && !state.matchOver) {
      void syncReconnectToGame();
    } else if (state.matchOver && state.lastResult) {
      sendMessage({ t:'round-result', ...state.lastResult, reconnect:true }, peerId);
    }
    return;
  }
  if (message.t === 'welcome' && side === 'guest') {
    state.playerIndex = Number(message.playerIndex) || 1;
    state.players = Array.isArray(message.players) ? message.players : state.players;
    state.hostName = state.players[0]?.name || 'Oda kurucusu';
    state.guestName = state.name;
    state.connectionBusy = false;
    ui.micStatusText.textContent = state.micReady ? 'Mikrofonun hazır.' : 'Oda açık. Mikrofonunu hazırlamak için düğmeye bas.';
    updateRoomUI();
    if (state.micReady) sendMessage({ t:'ready', name:state.name, appearance:state.appearance, ready:true });
    startClockSync();
    return;
  }
  if (message.t === 'sync-request' && side === 'host') {
    sendMessage({ t:'sync-reply', clientSent:message.clientSent, hostReceived:Date.now(), hostSent:Date.now() }, peerId); return;
  }
  if (message.t === 'sync-reply' && side === 'guest') {
    const guestReceived = Date.now();
    state.clockOffset = ((message.hostReceived - message.clientSent) + (message.hostSent - guestReceived)) / 2;
    const waiter = state.syncWaiters.get(message.clientSent);
    if (waiter) { state.syncWaiters.delete(message.clientSent); waiter(state.clockOffset); }
    return;
  }
  if (message.t === 'ready' && side === 'host') {
    const slot = state.connections.get(peerId)?.slot;
    if (slot == null) return;
    state.players[slot] = { ...state.players[slot], name:cleanName(message.name, state.players[slot].name), appearance:sanitizeAppearance(message.appearance), ready:Boolean(message.ready), active:true };
    state.guestReady = state.players.filter(player => player.active && player.slot > 0).every(player => player.ready);
    state.guestName = state.players[slot].name;
    broadcastRoomState(); updateRoomUI(); return;
  }
  if (message.t === 'profile' && side === 'host') {
    const slot = state.connections.get(peerId)?.slot;
    if (slot == null) return;
    state.players[slot] = { ...state.players[slot], name:cleanName(message.name, state.players[slot].name), appearance:sanitizeAppearance(message.appearance), active:true };
    state.guestName = state.players[slot].name; broadcastRoomState(); updateRoomUI(); return;
  }
  if (message.t === 'room-state' && side === 'guest') {
    if (Array.isArray(message.players)) state.players = message.players;
    state.hostName = state.players[0]?.name || state.hostName;
    updateRoomUI(); return;
  }
  if (message.t === 'pack-begin' && side === 'guest') { beginPackReceive(message); return; }
  if (message.t === 'pack-chunk' && side === 'guest') { receivePackChunk(message); return; }
  if (message.t === 'pack-ack' && side === 'host') {
    const waiter = state.packWaiters?.get(`${peerId}:${message.id}`);
    if (waiter) { waiter.resolve(); state.packWaiters.delete(`${peerId}:${message.id}`); }
    return;
  }
  if (message.t === 'pack-error' && side === 'host') {
    const waiter = state.packWaiters?.get(`${peerId}:${message.id}`);
    if (waiter) { waiter.reject(new Error(message.text || 'Ses paketi aktarılamadı.')); state.packWaiters.delete(`${peerId}:${message.id}`); }
    return;
  }
  if (message.t === 'match-config' && side === 'guest') { setGuestMatchConfig(message); return; }
  if (message.t === 'match-start' && side === 'guest') { startGuestMatch(message); return; }
  if (message.t === 'round-start') { startRoundLocally(message); return; }
  if (message.t === 'take' && side === 'host') {
    if (!state.currentSound || message.round !== state.roundNo) return;
    const slot = state.connections.get(peerId)?.slot;
    if (slot == null) return;
    state.pendingTakes[String(slot)] = { ...message.take, name:state.players[slot]?.name, lateMs:message.take.lateMs || 0 };
    maybeFinishRound(); return;
  }
  if (message.t === 'round-result' && side === 'guest') { receiveRoundResult(message); return; }
  if (message.t === 'rematch-ready' && side === 'guest') {
    state.game = null; state.matchOver = false; state.roundNo = 0; state.currentSound = null;
    state.pendingTakes = {}; state.totals = [0,0,0,0]; state.lastResult = null;
    setScreen('lobby'); updateRoomUI(); toast('Yeni kapışma hazır. Kurucu ayarları seçiyor.'); return;
  }
  if (message.t === 'rematch-request' && state.role === 'host') { rematch(); return; }
}

function cleanName(value, fallback) {
  const clean = String(value || '').replace(/[<>]/g, '').trim().slice(0, 18);
  return clean || fallback;
}

function startClockSync() {
  const ping = () => {
    if (state.role !== 'guest' || !state.conn?.open) return;
    const clientSent = Date.now();
    sendMessage({ t:'sync-request', clientSent });
  };
  ping();
  clearInterval(state.syncInterval);
  state.syncInterval = setInterval(ping, 8000);
}

async function prepareMicrophone() {
  primeAudioPlayback();
  if (state.micReady && state.micStream?.getAudioTracks().some(track => track.readyState === 'live')) {
    toast('Mikrofonun zaten hazır.'); return true;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    const msg = 'Mikrofon için HTTPS ya da localhost ve güncel bir tarayıcı gerekir.';
    ui.micStatusText.textContent = msg; toast(msg, 'error'); return false;
  }
  ui.prepareMic.disabled = true;
  ui.micStatusText.textContent = window.YankiAndroid ? 'Android mikrofon izni isteyecek…' : 'Tarayıcı mikrofon izni isteyecek…';
  try {
    if (window.YankiAndroid?.requestMicrophonePermission) {
      const allowed = await new Promise(resolve => {
        window.__yankiMicPermissionResult = granted => {
          window.__yankiMicPermissionResult = null;
          resolve(Boolean(granted));
        };
        window.YankiAndroid.requestMicrophonePermission();
      });
      if (!allowed) {
        throw new Error('Mikrofon izni verilmedi. Telefon Ayarları > Uygulamalar > Yankı Partisi > İzinler > Mikrofon bölümünden izin verip yeniden dene.');
      }
    }
    state.micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation:true, noiseSuppression:false, autoGainControl:true }, video:false });
    state.micReady = true;
    if (state.role === 'host') {
      state.hostReady = true;
      if (state.players[0]) state.players[0].ready = true;
      broadcastRoomState();
    }
    if (state.role === 'guest') sendMessage({ t:'ready', name:state.name, appearance:state.appearance, ready:true });
    updateRoomUI(); toast('Mikrofon hazır. Taklidin için kayıt yalnızca turlar sırasında alınır.');
    return true;
  } catch (error) {
    const message = audioErrorMessage(error);
    state.micReady = false;
    ui.micStatusText.textContent = message;
    toast(message, 'error');
    return false;
  } finally { ui.prepareMic.disabled = false; }
}

async function loadManifest() {
  try {
    const response = await fetch(new URL('../sounds/manifest.json', import.meta.url));
    if (!response.ok) throw new Error('manifest');
    const manifest = await response.json();
    state.builtinPacks = manifest.packs.map(pack => ({
      ...pack,
      sounds: pack.sounds.map(sound => ({ ...sound, url:`sounds/${encodeURIComponent(sound.file)}` }))
    }));
  } catch {
    state.builtinPacks = [{ id:'builtin-yanki-karisik', name:'Yankı Karışık', kind:'builtin', sounds:[] }];
    toast('Hazır ses listesi açılamadı. Ses dosyalarını /sounds klasöründe kontrol et.', 'error');
  }
  await refreshPacks({ silent:true });
}

async function refreshPacks({ silent = false } = {}) {
  try { state.packs = [...state.builtinPacks, ...(await getPacks())]; }
  catch (error) {
    state.packs = [...state.builtinPacks];
    populatePackSelect(); renderLibrary();
    if (!silent) throw error;
    toast(audioErrorMessage(error), 'error');
    return;
  }
  populatePackSelect(); renderLibrary();
}

function populatePackSelect() {
  const previous = ui.packSelect.value;
  ui.packSelect.innerHTML = state.packs.map(pack => `<option value="${escapeHTML(pack.id)}">${escapeHTML(pack.name)}${pack.kind === 'custom' ? ' · özel' : ''}</option>`).join('');
  if (state.packs.some(pack => pack.id === previous)) ui.packSelect.value = previous;
}

function openLibrary() {
  renderLibrary();
  ui.libraryDialog.showModal();
}

function libraryMessage(text, error = false) {
  ui.libraryMessage.textContent = text;
  ui.libraryMessage.classList.toggle('error', error);
}

function renderLibrary() {
  ui.libraryList.innerHTML = state.packs.map(pack => {
    const custom = pack.kind === 'custom';
    const sounds = pack.sounds || [];
    return `<article class="library-pack"><div class="library-pack-top"><span class="pack-symbol">♫</span><div class="pack-text"><strong>${escapeHTML(pack.name)}</strong><small>${custom ? 'KİŞİSEL PAKET' : 'HAZIR PAKET'} · ${sounds.length} ses</small></div><div class="pack-controls">${custom ? `<button type="button" data-action="select-pack" data-id="${escapeHTML(pack.id)}">Seç</button><button type="button" data-action="rename-pack" data-id="${escapeHTML(pack.id)}">Adını değiştir</button><button class="delete-pack" type="button" data-action="delete-pack" data-id="${escapeHTML(pack.id)}">Sil</button>` : `<button type="button" data-action="select-pack" data-id="${escapeHTML(pack.id)}">Paketi seç</button>`}</div></div><div class="pack-sounds">${sounds.map(sound => `<span class="sound-chip-mini">${escapeHTML(sound.name)}${custom ? ` <button type="button" aria-label="${escapeHTML(sound.name)} sesini sil" data-action="delete-sound" data-pack="${escapeHTML(pack.id)}" data-id="${escapeHTML(sound.id)}">×</button>` : ''}</span>`).join('') || '<span class="sound-chip-mini">Henüz ses eklenmedi</span>'}</div></article>`;
  }).join('');
}

async function createPackFromInput() {
  const name = ui.newPackName.value.trim();
  if (!name) { libraryMessage('Önce pakete bir isim ver.', true); return; }
  if (name.length > 32) { libraryMessage('Paket adı en fazla 32 karakter olabilir.', true); return; }
  if (state.packWriteBusy) { libraryMessage('Diğer ses işlemi bitince tekrar dene.', true); return; }
  state.packWriteBusy = true; ui.createPack.disabled = true;
  try {
    const pack = customPack(name);
    await savePack(pack);
    ui.newPackName.value = ''; state.activeLibraryPack = pack.id;
    await refreshPacks(); ui.packSelect.value = pack.id; renderLibrary();
    libraryMessage(`“${pack.name}” paketi oluşturuldu. Şimdi içine ses ekleyebilirsin.`);
  } catch (error) { libraryMessage(audioErrorMessage(error), true); }
  finally { state.packWriteBusy = false; ui.createPack.disabled = false; }
}

async function handleLibraryAction(event) {
  if (state.packWriteBusy) { libraryMessage('Diğer ses işlemi bitince tekrar dene.', true); return; }
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const action = button.dataset.action;
  const pack = state.packs.find(item => item.id === button.dataset.id);
  if (action === 'select-pack') {
    if (pack) {
      state.activeLibraryPack = pack.kind === 'custom' ? pack.id : '';
      ui.packSelect.value = pack.id;
      libraryMessage(pack.kind === 'custom' ? `“${pack.name}” paketi seçildi. Bu pakete yeni ses ekleyebilirsin.` : `“${pack.name}” paketi hazır.`);
    }
    return;
  }
  if (action === 'rename-pack' && pack) {
    const name = prompt('Pakete yeni bir ad ver:', pack.name);
    if (!name?.trim()) return;
    const updated = { ...pack, name:name.trim().slice(0, 32), updatedAt:Date.now() };
    try { await savePack(updated); await refreshPacks(); libraryMessage('Paketin adı değiştirildi.'); }
    catch (error) { libraryMessage(audioErrorMessage(error), true); }
    return;
  }
  if (action === 'delete-pack' && pack) {
    if (!confirm(`“${pack.name}” paketini bu cihazdan silmek istiyor musun?`)) return;
    try { await removePack(pack.id); if (state.activeLibraryPack === pack.id) state.activeLibraryPack = ''; await refreshPacks(); libraryMessage('Paket silindi.'); }
    catch (error) { libraryMessage(audioErrorMessage(error), true); }
    return;
  }
  if (action === 'delete-sound') {
    const owner = state.packs.find(item => item.id === button.dataset.pack);
    if (!owner) return;
    const updated = { ...owner, sounds:owner.sounds.filter(sound => sound.id !== button.dataset.id), updatedAt:Date.now() };
    try { await savePack(updated); await refreshPacks(); libraryMessage('Ses paketten çıkarıldı.'); }
    catch (error) { libraryMessage(audioErrorMessage(error), true); }
  }
}

async function addFiles(files) {
  const incoming = Array.from(files || []);
  if (!incoming.length) return;
  if (state.packWriteBusy) { ui.soundUpload.value = ''; libraryMessage('Diğer ses işlemi bitince tekrar dene.', true); return; }
  state.packWriteBusy = true; ui.soundUpload.disabled = true;
  const selected = choosePack(ui.packSelect.value);
  const chosenPack = selected?.kind === 'custom'
    ? selected
    : selected ? null : state.packs.find(item => item.id === state.activeLibraryPack && item.kind === 'custom');
  const base = chosenPack || customPack('Kendi Seslerim');
  const audioExtensions = new Set(['mp3','wav','ogg','m4a','aac','flac','webm','opus','aiff','caf']);
  try {
    const additions = [];
    for (let index = 0; index < incoming.length; index++) {
      const file = incoming[index];
      const extension = String(file.name || '').split('.').pop().toLowerCase();
      if (!(file.type || '').startsWith('audio/') && !audioExtensions.has(extension)) throw new Error(`“${file.name || 'Dosya'}” bir ses dosyası değil.`);
      if (!file.size) throw new Error(`“${file.name || 'Ses'}” dosyası boş.`);
      libraryMessage(`${index + 1}/${incoming.length} ses okunuyor: ${file.name}`);
      const bytes = await file.arrayBuffer();
      if (!bytes.byteLength) throw new Error(`“${file.name}” dosyası okunamadı.`);
      const cleanName = String(file.name || '').replace(/\.[^.]+$/, '').trim().slice(0, 48) || `Yeni ses ${index + 1}`;
      additions.push({ id:makeId('snd'), name:cleanName, mime:file.type || `audio/${extension === 'mp3' ? 'mpeg' : extension}`, bytes, size:bytes.byteLength });
    }
    const latest = state.packs.find(item => item.id === base.id);
    if (chosenPack && !latest) throw new Error('Seçtiğin ses paketi artık yok. Paketi yeniden seçip dene.');
    const latestBase = latest || base;
    const updated = { ...latestBase, sounds:[...(latestBase.sounds || []), ...additions], updatedAt:Date.now() };
    libraryMessage(`Sesler “${base.name}” paketine kaydediliyor…`);
    await savePack(updated);
    state.activeLibraryPack = updated.id;
    await refreshPacks();
    ui.packSelect.value = updated.id;
    renderLibrary();
    libraryMessage(`${additions.length} ses “${updated.name}” paketine eklendi ve cihazda saklandı.`);
  } catch (error) {
    libraryMessage(audioErrorMessage(error), true);
  } finally {
    ui.soundUpload.value = '';
    ui.soundUpload.disabled = false;
    state.packWriteBusy = false;
  }
}

async function getMicrophoneForLibrary() {
  if (state.micStream?.getAudioTracks().some(track => track.readyState === 'live')) return state.micStream;
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Mikrofon için HTTPS ya da localhost gerekir.');
  state.micStream = await navigator.mediaDevices.getUserMedia({ audio:true, video:false });
  return state.micStream;
}

async function recordLibrarySound() {
  if (state.packWriteBusy) { libraryMessage('Diğer ses işlemi bitince tekrar dene.', true); return; }
  const pack = state.packs.find(item => item.id === state.activeLibraryPack && item.kind === 'custom');
  if (!pack) { libraryMessage('Kayıt için önce kişisel bir paket oluşturup “Seç” düğmesine bas.', true); return; }
  state.packWriteBusy = true; ui.recordSound.disabled = true;
  try {
    const stream = await getMicrophoneForLibrary();
    const mime = chooseRecorderMime();
    const recorder = new MediaRecorder(stream, mime ? { mimeType:mime } : undefined);
    const chunks = [];
    recorder.ondataavailable = event => { if (event.data?.size) chunks.push(event.data); };
    recorder.onstop = async () => {
      try {
        const blob = new Blob(chunks, { type:recorder.mimeType || 'audio/webm' });
        if (!blob.size) throw new Error('Kayıt boş geldi. Mikrofonunu kontrol edip yeniden dene.');
        const bytes = await blob.arrayBuffer();
        const updated = { ...pack, sounds:[...(pack.sounds || []), { id:makeId('snd'), name:`Kendi sesim ${(pack.sounds || []).length + 1}`, mime:blob.type || 'audio/webm', bytes, size:bytes.byteLength }], updatedAt:Date.now() };
        await savePack(updated); await refreshPacks(); renderLibrary();
        libraryMessage('Kaydın pakete eklendi.');
      } catch (error) { libraryMessage(audioErrorMessage(error), true); }
      finally { state.packWriteBusy = false; ui.recordSound.disabled = false; }
    };
    recorder.onerror = event => { state.packWriteBusy = false; ui.recordSound.disabled = false; libraryMessage(audioErrorMessage(event.error), true); };
    recorder.start();
    libraryMessage('Kaydediliyor… sesi söyle veya taklit et.');
    setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, 3000);
  } catch (error) {
    state.packWriteBusy = false; libraryMessage(audioErrorMessage(error), true); ui.recordSound.disabled = false;
  }
}

function chooseRecorderMime() {
  if (!window.MediaRecorder) return '';
  return ['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg;codecs=opus'].find(type => MediaRecorder.isTypeSupported(type)) || '';
}

function audioUrl(sound) {
  if (!sound) return '';
  if (sound.bytes) {
    if (!state.objectUrls.has(sound.id)) state.objectUrls.set(sound.id, URL.createObjectURL(new Blob([sound.bytes], { type:sound.mime || 'audio/webm' })));
    return state.objectUrls.get(sound.id);
  }
  return sound.url || packSoundUrl(sound);
}

function getAudioContext() {
  try {
    if (!state.audioContext) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) state.audioContext = new AudioContextClass();
    }
  } catch { return null; }
  return state.audioContext;
}

function primeAudioPlayback() {
  const context = getAudioContext();
  if (context?.state === 'suspended') context.resume().catch(() => {});
}

async function decodeSound(sound) {
  const cacheKey = sound.id || sound.url;
  if (state.audioBuffers.has(cacheKey)) return state.audioBuffers.get(cacheKey);
  const context = getAudioContext();
  if (!context) throw new Error('Ses analizi için güncel tarayıcı gerekir.');
  let bytes;
  if (sound.bytes) bytes = sound.bytes instanceof ArrayBuffer ? sound.bytes.slice(0) : sound.bytes.buffer.slice(sound.bytes.byteOffset, sound.bytes.byteOffset + sound.bytes.byteLength);
  else {
    const response = await fetch(audioUrl(sound));
    if (!response.ok) throw new Error('Ses dosyası yüklenemedi.');
    bytes = await response.arrayBuffer();
  }
  const buffer = await context.decodeAudioData(bytes);
  state.audioBuffers.set(cacheKey, buffer);
  return buffer;
}

async function playSample(sound = state.currentSound) {
  if (!sound) return;
  const audio = ui.sampleAudio;
  audio.volume = Number(ui.soundVolume.value) / 100;
  audio.pause(); audio.currentTime = 0; audio.src = audioUrl(sound); audio.load();
  try {
    await audio.play();
    if (state.game) {
      ui.stageHint.textContent = 'DİKKATLE DİNLE';
      document.querySelector('.game-stage')?.classList.add('is-listening');
      setTimeout(() => document.querySelector('.game-stage')?.classList.remove('is-listening'), 1500);
    }
  } catch {
    toast('Sesi duymak için “Sesi yeniden dinle” düğmesine dokun.', 'error');
  }
}

async function transferCustomPack(pack) {
  const recipients = [...state.connections.entries()].filter(([,entry]) => entry.conn?.open);
  if (!recipients.length) throw new Error('Oyuncuların bağlantısı kesildi.');
  const defs = pack.sounds.map(sound => ({ id:sound.id, name:sound.name, mime:sound.mime || 'audio/webm', size:sound.bytes?.byteLength || 0 }));
  if (defs.some(def => !def.size)) throw new Error('Paket içinde okunamayan bir ses var.');
  const total = defs.reduce((sum, item) => sum + item.size, 0);
  const transferId = makeId('send');
  const chunkSize = 24 * 1024;
  ui.syncProgress.classList.remove('hidden'); setSyncProgress(0, `“${pack.name}” paketi aktarılıyor…`);
  const ackKeys = [];
  const ackPromises = recipients.map(([peerId]) => new Promise((resolve, reject) => {
    const key = `${peerId}:${transferId}`;
    const timer = setTimeout(() => { state.packWaiters.delete(key); reject(new Error('Ses paketi aktarımı zaman aşımına uğradı.')); }, 90000);
    ackKeys.push(key);
    state.packWaiters.set(key, {
      resolve:() => { clearTimeout(timer); resolve(); },
      reject:error => { clearTimeout(timer); reject(error); },
      cancel:error => { clearTimeout(timer); reject(error); }
    });
  }));
  try {
    for (const [peerId] of recipients) {
      if (!sendMessage({ t:'pack-begin', id:transferId, pack:{ id:pack.id, name:pack.name, kind:'custom' }, defs, total }, peerId)) throw new Error('Ses paketi aktarımı başlatılamadı. Oyuncunun bağlantısını kontrol et.');
    }
    let sent = 0;
    for (const sound of pack.sounds) {
      const bytes = sound.bytes instanceof ArrayBuffer ? new Uint8Array(sound.bytes) : new Uint8Array(sound.bytes.buffer, sound.bytes.byteOffset, sound.bytes.byteLength);
      const chunks = Math.ceil(bytes.length / chunkSize);
      for (let index = 0; index < chunks; index++) {
        const part = bytes.slice(index * chunkSize, Math.min(bytes.length, (index + 1) * chunkSize));
        for (const [peerId] of recipients) if (!sendMessage({ t:'pack-chunk', id:transferId, soundId:sound.id, index, chunks, data:part }, peerId)) throw new Error('Paket aktarımı sırasında bağlantı koptu.');
        sent += part.byteLength * recipients.length;
        setSyncProgress(total * recipients.length ? sent / (total * recipients.length) * 100 : 100, `“${pack.name}” paketi aktarılıyor…`);
        if (index % 4 === 3) await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
    await Promise.all(ackPromises);
    setSyncProgress(100, 'Ses paketi oyunculara ulaştı.');
    await new Promise(resolve => setTimeout(resolve, 350));
  } catch (error) {
    for (const key of ackKeys) {
      const waiter = state.packWaiters.get(key);
      if (waiter) { state.packWaiters.delete(key); waiter.cancel(error); }
    }
    await Promise.allSettled(ackPromises);
    throw error;
  } finally { ui.syncProgress.classList.add('hidden'); }
}

async function syncReconnectToGame() {
  try {
    const pack = choosePack(state.game.packId) || state.currentPack;
    if (pack?.kind === 'custom') await transferCustomPack(pack);
    state.currentPack = pack;
    sendMessage({ t:'match-start', packId:state.game.packId, packName:pack?.name, rounds:state.game.rounds, players:state.players.map(player => ({ ...player })), totals:[...state.totals], roundNo:state.roundNo });
    setTimeout(() => startRound(true), 600);
  } catch (error) { toast(`Yeniden bağlanma tamamlanamadı: ${audioErrorMessage(error)}`, 'error'); }
}

function setSyncProgress(percent, label) {
  const safe = Math.max(0, Math.min(100, percent));
  ui.syncLabel.textContent = label; ui.syncPercent.textContent = `${Math.round(safe)}%`; ui.syncBar.style.width = `${safe}%`;
}

function beginPackReceive(message) {
  const sum = Array.isArray(message.defs) ? message.defs.reduce((total, def) => total + (Number.isSafeInteger(def.size) ? def.size : 0), 0) : 0;
  if (!message.id || !message.pack?.id || !Array.isArray(message.defs) || !message.defs.length || message.defs.some(def => !def.id || !Number.isSafeInteger(def.size) || def.size <= 0) || !Number.isSafeInteger(message.total) || message.total !== sum) {
    sendMessage({ t:'pack-error', id:message.id, text:'Ses paketi bilgileri eksik veya bozuk.' });
    return;
  }
  state.packRx = { id:message.id, pack:message.pack, defs:message.defs, total:message.total, received:0, sounds:new Map(), finishing:false };
  ui.syncProgress.classList.remove('hidden'); setSyncProgress(0, `“${message.pack.name}” paketi alınıyor…`);
}

async function receivePackChunk(message) {
  const transfer = state.packRx;
  if (!transfer || transfer.id !== message.id || transfer.finishing) return;
  let sound = transfer.sounds.get(message.soundId);
  if (!sound) {
    const def = transfer.defs.find(item => item.id === message.soundId);
    if (!def) { sendMessage({ t:'pack-error', id:transfer.id, text:'Ses paketinde tanınmayan bir ses bulundu.' }); state.packRx = null; return; }
    if (!Number.isInteger(message.chunks) || message.chunks < 1 || !Number.isInteger(message.index) || message.index < 0 || message.index >= message.chunks) {
      sendMessage({ t:'pack-error', id:transfer.id, text:'Ses paketi parça bilgileri bozuk.' }); state.packRx = null; return;
    }
    sound = { def, chunks:new Array(message.chunks), count:0 };
    transfer.sounds.set(message.soundId, sound);
  } else if (!Number.isInteger(message.index) || message.index < 0 || message.index >= sound.chunks.length || message.chunks !== sound.chunks.length) {
    sendMessage({ t:'pack-error', id:transfer.id, text:'Ses paketi parça sırası uyuşmuyor.' }); state.packRx = null; return;
  }
  let bytes;
  if (message.data instanceof Blob) bytes = new Uint8Array(await message.data.arrayBuffer());
  else if (ArrayBuffer.isView(message.data)) bytes = new Uint8Array(message.data.buffer.slice(message.data.byteOffset, message.data.byteOffset + message.data.byteLength));
  else if (message.data instanceof ArrayBuffer) bytes = new Uint8Array(message.data);
  else { sendMessage({ t:'pack-error', id:transfer.id, text:'Ses parçası okunamadı.' }); state.packRx = null; return; }
  if (!bytes.byteLength || transfer.received + bytes.byteLength > transfer.total) {
    sendMessage({ t:'pack-error', id:transfer.id, text:'Ses paketi boyutu beklenen değerle uyuşmuyor.' }); state.packRx = null; return;
  }
  if (!sound.chunks[message.index]) { sound.chunks[message.index] = bytes; sound.count++; transfer.received += bytes.byteLength; }
  const pct = transfer.total ? transfer.received / transfer.total * 100 : 0;
  setSyncProgress(pct, `“${transfer.pack.name}” paketi alınıyor…`);
  if (transfer.sounds.size !== transfer.defs.length || [...transfer.sounds.values()].some(item => item.count !== item.chunks.length)) return;
  transfer.finishing = true;
  try {
    const sounds = transfer.defs.map(def => {
      const item = transfer.sounds.get(def.id);
      const bytes = new Uint8Array(def.size);
      let offset = 0;
      for (const chunk of item.chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      if (offset !== def.size) throw new Error(`“${def.name}” sesinin boyutu uyuşmuyor.`);
      return { id:def.id, name:def.name, mime:def.mime, bytes:bytes.buffer, size:bytes.byteLength };
    });
    const pack = { ...transfer.pack, sounds, updatedAt:Date.now() };
    await savePack(pack); await refreshPacks();
    sendMessage({ t:'pack-ack', id:transfer.id });
    setSyncProgress(100, 'Ses paketi hazır.');
    setTimeout(() => ui.syncProgress.classList.add('hidden'), 700);
  } catch (error) {
    sendMessage({ t:'pack-error', id:transfer.id, text:audioErrorMessage(error) });
    libraryMessage(audioErrorMessage(error), true);
  } finally {
    if (state.packRx === transfer) state.packRx = null;
  }
}

function choosePack(packId) { return state.packs.find(pack => pack.id === packId) || null; }

function readRoundCount() {
  const raw = ui.roundSelect.value.trim();
  if (!/^\d+$/.test(raw)) return null;
  const rounds = Number(raw);
  return Number.isSafeInteger(rounds) && rounds >= 1 && rounds <= 9999 ? rounds : null;
}

function adjustRoundCount(delta) {
  const current = readRoundCount() ?? 5;
  ui.roundSelect.value = String(Math.max(1, Math.min(9999, current + delta)));
}

async function startMatch() {
  primeAudioPlayback();
  const readyPlayers = activePlayers();
  if (state.role !== 'host' || readyPlayers.length < 2 || readyPlayers.some(player => !player.ready) || !state.micReady) return;
  const rounds = readRoundCount();
  if (rounds == null) { toast('Tur sayısını 1 ile 9999 arasında tam sayı olarak seç.', 'error'); ui.roundSelect.focus(); return; }
  const pack = choosePack(ui.packSelect.value);
  if (!pack?.sounds?.length) { toast('Bu pakette henüz ses yok. Başka paket seç veya ses ekle.', 'error'); return; }
  state.startingMatch = true; updateRoomUI();
  try {
    if (pack.kind === 'custom') await transferCustomPack(pack);
    state.game = { packId:pack.id, rounds };
    state.currentPack = pack; state.roundNo = 0; state.matchOver = false;
    state.totals = [0,0,0,0]; state.lastResult = null;
    sendMessage({ t:'match-start', packId:pack.id, packName:pack.name, rounds, players:state.players.map(player => ({ ...player })), totals:[...state.totals], roundNo:0 });
    enterGame(pack, rounds);
    setTimeout(() => startRound(false), 650);
  } catch (error) {
    toast(audioErrorMessage(error), 'error');
  } finally { state.startingMatch = false; updateRoomUI(); }
}

function setGuestMatchConfig(message) {
  state.game = { packId:message.packId, rounds:message.rounds };
  state.currentPack = choosePack(message.packId) || { id:message.packId, name:message.packName || 'Ses paketi', sounds:[] };
  ui.roundTotal.textContent = String(message.rounds);
  ui.currentSoundName.textContent = 'Oyun hazırlanıyor…';
}

function startGuestMatch(message) {
  state.game = { packId:message.packId, rounds:message.rounds };
  if (Array.isArray(message.players)) state.players = message.players;
  state.currentPack = choosePack(message.packId);
  if (!state.currentPack?.sounds?.length) {
    toast('Bu cihazda ses paketi bulunamadı. Oda kurucusundan yeniden başlatmasını iste.', 'error'); return;
  }
  state.roundNo = Number(message.roundNo) || 0; state.matchOver = false; state.totals = Array.isArray(message.totals) ? [...message.totals] : [0,0,0,0];
  enterGame(state.currentPack, message.rounds);
}

function enterGame(pack, rounds) {
  state.currentPack = pack;
  ui.roundTotal.textContent = String(rounds);
  ui.currentSoundName.textContent = 'İlk ses hazırlanıyor…';
  renderScoreboard();
  for (const player of activePlayers()) state.stages.forEach(stage => stage?.setAppearance(player.slot, player.appearance));
  setScreen('game');
}

function shuffled(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

async function startRound(restart = false) {
  if (state.role !== 'host' || !state.game || connectedGuestCount() < 1 || state.matchOver) return;
  if (!restart) {
    if (state.roundNo >= state.game.rounds) { finishGame(); return; }
    state.roundNo++;
  } else if (!state.roundNo) state.roundNo = 1;
  const pack = choosePack(state.game.packId) || state.currentPack;
  state.currentPack = pack;
  if (!pack?.sounds?.length) { toast('Bu pakette oynanacak ses yok.', 'error'); return; }
  let sound = pack.sounds[Math.floor(Math.random() * pack.sounds.length)];
  if (pack.sounds.length > 1 && sound.id === state.previousSoundId) sound = pack.sounds.find(item => item.id !== sound.id) || sound;
  state.previousSoundId = sound.id;
  state.currentSound = sound;
  state.pendingTakes = {};
  state.matchEnding = false;
  ui.resultOverlay.classList.add('hidden'); ui.countdownOverlay.classList.add('hidden');
  try {
    const buffer = await decodeSound(sound);
    const recordAt = Date.now() + buffer.duration * 1000 + 3600;
    state.currentRecordAt = recordAt;
    sendMessage({ t:'round-start', round:state.roundNo, total:state.game.rounds, soundId:sound.id, recordAt, name:sound.name, players:state.players.map(player => ({ ...player })) });
    await playSample(sound);
    configureRound(sound, recordAt);
  } catch (error) {
    toast(`Ses açılamadı: ${audioErrorMessage(error)}`, 'error');
  }
}

function startRoundLocally(message) {
  if (Array.isArray(message.players)) state.players = message.players;
  const self = state.players[state.playerIndex];
  if (self && !self.active) return;
  const pack = state.currentPack || choosePack(state.game?.packId);
  const sound = pack?.sounds?.find(item => item.id === message.soundId);
  if (!sound) { toast('Oda kurucusunun seçtiği ses bu cihazda yok.', 'error'); return; }
  state.currentPack = pack; state.currentSound = sound; state.roundNo = message.round;
  state.game = { ...(state.game || {}), rounds:message.total, packId:pack.id };
  state.currentRecordAt = message.recordAt - state.clockOffset;
  ui.roundTotal.textContent = String(message.total);
  playSample(sound);
  configureRound(sound, state.currentRecordAt);
}

function configureRound(sound, recordAt) {
  clearTimeout(state.recordTimer); clearInterval(state.countdownTimer);
  ui.roundNumber.textContent = String(state.roundNo);
  ui.currentSoundName.textContent = sound.name;
  ui.stageHint.textContent = 'DİKKATLE DİNLE';
  ui.recordIndicator.classList.remove('active');
  ui.recordLabel.textContent = 'Sesi dinle';
  ui.recordHelp.textContent = 'Taklidin otomatik başlayacak.';
  ui.recordNow.disabled = true;
  ui.recordNow.innerHTML = '<span>●</span> Bekle';
  ui.countdownOverlay.classList.add('hidden');
  const update = () => {
    const remaining = recordAt - Date.now();
    if (remaining <= 0) {
      clearInterval(state.countdownTimer); ui.countdownOverlay.classList.add('hidden'); startRecording(); return;
    }
    if (remaining <= 3200) {
      const seconds = Math.max(1, Math.ceil(remaining / 1000));
      ui.countdownOverlay.classList.remove('hidden');
      ui.countdownText.textContent = String(seconds);
      ui.countdownCaption.textContent = 'AYNI ANDA KAYIT';
      ui.stageHint.textContent = `KAYIT ${seconds}`;
    } else {
      ui.countdownOverlay.classList.add('hidden');
      ui.stageHint.textContent = 'SESE KULAK VER';
    }
  };
  update(); state.countdownTimer = setInterval(update, 120);
}

function startRecording() {
  if (!state.micReady || !state.micStream || !state.currentSound) {
    ui.recordLabel.textContent = 'Mikrofon hazır değil';
    ui.recordHelp.textContent = 'Mikrofon iznini açıp turu yeniden başlat.';
    toast('Kayıt için mikrofon izni gerekiyor. Odaya dönüp mikrofonunu hazırla.', 'error');
    return;
  }
  const Recorder = window.MediaRecorder;
  if (!Recorder) { toast('Bu tarayıcı ses kaydını desteklemiyor. Güncel Chrome, Firefox, Edge veya Safari dene.', 'error'); return; }
  const mime = chooseRecorderMime();
  const options = mime ? { mimeType:mime } : undefined;
  let recorder;
  try { recorder = new Recorder(state.micStream, options); }
  catch { toast('Kayıt başlatılamadı. Mikrofon iznini yenileyip tekrar dene.', 'error'); return; }
  const chunks = [];
  const expectedHostTime = state.role === 'host' ? state.currentRecordAt : state.currentRecordAt + state.clockOffset;
  const actualHostTime = state.role === 'host' ? Date.now() : Date.now() + state.clockOffset;
  const lateMs = actualHostTime - expectedHostTime;
  recorder.ondataavailable = event => { if (event.data?.size) chunks.push(event.data); };
  recorder.onerror = event => toast(audioErrorMessage(event.error), 'error');
  recorder.onstop = async () => {
    const blob = new Blob(chunks, { type:recorder.mimeType || 'audio/webm' });
    const data = await blob.arrayBuffer();
    const take = { data, mime:blob.type || 'audio/webm', lateMs };
    ui.recordLabel.textContent = 'Taklidin kaydedildi';
    ui.recordHelp.textContent = 'Herkesin yankısı puanlanıyor…';
    ui.recordNow.innerHTML = '<span>✓</span> Kaydedildi';
    if (state.role === 'host') {
      state.pendingTakes[String(state.playerIndex)] = { ...take, name:state.name };
      maybeFinishRound();
    } else {
      sendMessage({ t:'take', round:state.roundNo, take });
    }
  };
  recorder.start(120);
  ui.recordIndicator.classList.add('active');
  ui.recordLabel.textContent = 'Kayıt devam ediyor…';
  ui.recordHelp.textContent = 'Taklidini yap. Diğer oyuncular da kaydediliyor.';
  ui.stageHint.textContent = 'KAYITTA';
  ui.recordNow.innerHTML = '<span>●</span> Kaydediliyor';
  document.querySelector('.game-stage')?.classList.add('is-recording');
  state.stages.forEach(stage => activePlayers().forEach(player => stage?.setMood(player.slot, 'talk')));
  state.recordStopTimer = setTimeout(() => {
    if (recorder.state === 'recording') recorder.stop();
    ui.recordIndicator.classList.remove('active');
    document.querySelector('.game-stage')?.classList.remove('is-recording');
  }, 4200);
}

async function maybeFinishRound() {
  const participants = activePlayers();
  if (state.role !== 'host' || state.matchEnding || participants.length < 2 || participants.some(player => !state.pendingTakes[String(player.slot)])) return;
  state.matchEnding = true;
  ui.recordHelp.textContent = 'Ses ritmi ve başlangıç zamanlaması ölçülüyor…';
  try {
    const reference = await decodeSound(state.currentSound);
    const resultScores = {};
    for (const player of participants) {
      const key = String(player.slot);
      const take = state.pendingTakes[key];
      const attempt = await decodeTake(take);
      const score = await scoreTake(reference, attempt);
      const driftPenalty = Math.min(55, Math.abs(take.lateMs || 0) * .055);
      score.timing = Math.max(0, Math.round(score.timing - driftPenalty));
      score.total = Math.max(0, Math.round(score.total - driftPenalty * .20));
      resultScores[key] = score;
    }
    const outcome = WHEEL_OUTCOMES[Math.floor(Math.random() * WHEEL_OUTCOMES.length)];
    state.stages.forEach(stage => stage?.spinWheel());
    const roundTop = Math.max(...Object.values(resultScores).map(score => score.total));
    const roundWinners = Object.entries(resultScores).filter(([,score]) => score.total === roundTop).map(([key]) => key);
    const winner = roundWinners.length === 1 ? roundWinners[0] : 'tie';
    if (outcome.kind === 'bonus') {
      const recipients = winner === 'tie' ? roundWinners : [winner];
      for (const key of recipients) state.totals[Number(key)] += outcome.points;
    }
    for (const [key, score] of Object.entries(resultScores)) state.totals[Number(key)] += score.total;
    const final = state.roundNo >= state.game.rounds;
    const totalTop = Math.max(...participants.map(player => state.totals[player.slot]));
    const totalWinners = participants.filter(player => state.totals[player.slot] === totalTop).map(player => String(player.slot));
    const matchWinner = totalWinners.length === 1 ? totalWinners[0] : 'tie';
    const takes = participants.map(player => {
      const key = String(player.slot), take = state.pendingTakes[key];
      return { key, slot:player.slot, name:player.name, data:take.data, mime:take.mime, score:resultScores[key] };
    });
    const packet = { round:state.roundNo, soundName:state.currentSound?.name || 'Bu turun sesi', scores:resultScores, totals:[...state.totals], outcome, winner, matchWinner, final, takes, players:state.players.map(player => ({ ...player })) };
    state.lastResult = packet;
    showRoundResult(packet);
    sendMessage({ t:'round-result', ...packet });
    playBothTakes(takes, outcome.effect || '');
  } catch (error) {
    toast(`Puanlama tamamlanamadı: ${audioErrorMessage(error)}`, 'error');
    state.matchEnding = false;
  }
}

async function decodeTake(take) {
  const context = getAudioContext();
  if (!context) throw new Error('Ses çözümleme kullanılamıyor.');
  const input = take?.data;
  let bytes;
  if (input instanceof Blob) bytes = await input.arrayBuffer();
  else if (input instanceof ArrayBuffer) bytes = input.slice(0);
  else if (ArrayBuffer.isView(input)) bytes = input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength);
  else if (Array.isArray(input)) bytes = Uint8Array.from(input).buffer;
  else if (Array.isArray(input?.data)) bytes = Uint8Array.from(input.data).buffer;
  else throw new Error('Kayıt verisi alınamadı.');
  return context.decodeAudioData(bytes);
}

function keyForLocal() { return String(state.playerIndex); }
function labelForKey(key) { return state.players[Number(key)]?.name || `Oyuncu ${Number(key) + 1}`; }

function showRoundResult(packet) {
  if (Array.isArray(packet.players)) state.players = packet.players;
  state.totals = Array.isArray(packet.totals) ? [...packet.totals] : [0,0,0,0];
  state.lastResult = packet;
  state.matchOver = Boolean(packet.final);
  renderScoreboard();
  const localKey = keyForLocal();
  const own = packet.scores[localKey];
  if (own) ui.scoreBreakdown.innerHTML = `<span class="section-kicker">SES RİTMİNE GÖRE PUAN</span><div class="metric-row"><span>Ses ritmi · %80</span><b>${own.rhythm}/100</b></div><div class="metric-row"><span>Zamanlama · %20</span><b>${own.timing}/100</b></div><div class="metric-row"><span>Bu tur</span><b>${own.total}/100</b></div>`;
  const values = Object.values(packet.scores).map(score => score.total);
  const topScore = Math.max(...values);
  const winners = Object.entries(packet.scores).filter(([,score]) => score.total === topScore).map(([key]) => key);
  const top = winners.length === 1 ? winners[0] : 'tie';
  if (packet.final) {
    ui.resultKicker.textContent = 'BU GECEKİ YANKI ŞAMPİYONU';
    ui.resultTitle.textContent = packet.matchWinner === 'tie' ? 'Tam denk geldiniz!' : `${labelForKey(packet.matchWinner)} kazandı!`;
  } else {
    ui.resultKicker.textContent = `TUR ${packet.round} SONUCU`;
    ui.resultTitle.textContent = top === 'tie' ? 'Tam denk geldiniz!' : `${labelForKey(top)} bu turu aldı!`;
  }
  const pointLabel = packet.outcome?.kind === 'bonus' ? ` · çark +${packet.outcome.points}` : '';
  ui.resultScores.innerHTML = Object.entries(packet.scores).map(([key,score]) => `<div class="result-person ${top === key ? 'winner' : ''}"><span>${escapeHTML(labelForKey(key))}</span><strong>${score.total}</strong><small>RİTİM ${score.rhythm} · ZAMAN ${score.timing}${key === top ? pointLabel : ''}</small></div>`).join('');
  ui.wheelOutcome.textContent = packet.outcome?.label || 'Şans sana güldü';
  ui.nextRound.classList.toggle('hidden', state.role !== 'host' && !packet.final);
  ui.resultWait.classList.toggle('hidden', state.role === 'host' || packet.final);
  if (packet.final) {
    ui.nextRound.classList.remove('hidden');
    ui.nextRound.firstElementChild.textContent = state.role === 'host' ? 'Rövanş başlat' : 'Rövanş iste';
  } else if (state.role === 'host') ui.nextRound.firstElementChild.textContent = 'Sonraki tur';
  const hasTakes = Array.isArray(packet.takes) && packet.takes.length > 0;
  ui.resultReveal.classList.toggle('hidden', !hasTakes);
  ui.resultSummary.classList.toggle('hidden', hasTakes);
  ui.resultOverlay.classList.remove('hidden');
}

function receiveRoundResult(message) {
  showRoundResult(message);
  playBothTakes(message.takes || [], message.outcome?.effect || '');
}

function renderScoreboard() {
  const entries = activePlayers();
  ui.scoreboard.innerHTML = entries.map(player => `<div class="score-entry"><span class="score-avatar" style="--avatar-color:${LOOKS[player.appearance?.color] || LOOKS.mint}">${escapeHTML((player.name || 'Y')[0].toLocaleUpperCase('tr-TR'))}</span><div><strong>${escapeHTML(player.name)}</strong><small>${state.roundNo ? `TUR ${state.roundNo} / ${state.game?.rounds || 0}` : 'KAPIŞMA BAŞLIYOR'}</small></div><b>${state.totals[player.slot] || 0}</b></div>`).join('');
  ui.stagePlayerTags.innerHTML = entries.map(player => `<div class="stage-player-tag" style="--tag-color:${LOOKS[player.appearance?.color] || LOOKS.mint}"><span class="tag-dot"></span><strong>${escapeHTML(player.name)}</strong><b>${state.totals[player.slot] || 0}</b></div>`).join('');
}

async function playBothTakes(takes, effect) {
  const ordered = [...takes].sort((a,b) => Number(a.slot ?? a.key) - Number(b.slot ?? b.key));
  if (!ordered.length) { finishReveal(); return; }
  const token = ++state.revealToken;
  const current = () => token === state.revealToken;
  try {
    for (let index = 0; index < ordered.length; index++) {
      if (!current()) return;
      const take = ordered[index];
      const slot = Number(take.slot ?? take.key);
      const player = state.players[slot] || { name:take.name || `Oyuncu ${slot + 1}`, appearance:{ color:'mint' } };
      const score = take.score || state.lastResult?.scores?.[String(slot)] || { total:0, rhythm:0, timing:0 };
      const color = LOOKS[player.appearance?.color] || LOOKS.mint;
      ui.revealPosition.textContent = `${index + 1} / ${ordered.length}`;
      ui.revealProgress.innerHTML = ordered.map((_, step) => `<i class="${step < index ? 'done' : ''} ${step === index ? 'active' : ''}"></i>`).join('');
      ui.revealAvatar.textContent = (player.name || 'Y')[0].toLocaleUpperCase('tr-TR');
      ui.revealAvatar.style.setProperty('--reveal-color', color);
      ui.revealPlayerName.textContent = player.name || take.name || `Oyuncu ${slot + 1}`;
      ui.revealScore.textContent = String(score.total ?? 0);
      ui.revealSoundName.textContent = state.lastResult?.soundName || state.currentSound?.name || 'Bu turun sesi';
      ui.revealRhythm.textContent = `${score.rhythm ?? 0}`;
      ui.revealTiming.textContent = `${score.timing ?? 0}`;
      ui.revealNextNote.textContent = index + 1 < ordered.length ? 'Taklidin ardından 2 saniye sonra sıradaki oyuncu' : 'Son yankı dinleniyor';
      state.revealTake = take; state.revealEffect = effect;
      ui.replayTake.disabled = true;
      state.stages.forEach(stage => {
        stage?.focusPlayer?.(slot);
        activePlayers().forEach(active => stage?.setMood(active.slot, active.slot === slot ? 'talk' : 'idle'));
      });
      ui.revealAudioLabel.textContent = `${player.name || 'Oyuncu'} taklidini dinle`;
      let played = false;
      try {
        await playRecordedTake(take, effect);
        if (!current()) return;
        played = true;
        ui.revealAudioLabel.textContent = `${player.name || 'Oyuncu'} taklidi çalındı`;
      } catch (error) {
        ui.revealAudioLabel.textContent = 'Ses engellendi; “Tekrar dinle”ye dokun';
        toast(`${player.name || 'Oyuncu'} kaydı otomatik çalmadı. Tekrar dinle düğmesine dokun.`, 'error');
      }
      if (!current()) return;
      ui.replayTake.disabled = false;
      if (played) state.stages.forEach(stage => stage?.setMood(slot, 'happy'));
      ui.revealAudioLabel.textContent = played
        ? (index + 1 < ordered.length ? 'Sıradaki yankı 2 saniye sonra…' : 'Son yankının puanı sahnede')
        : 'Otomatik ses durdu · Tekrar dinle’ye dokun';
      await new Promise(resolve => setTimeout(resolve, 2000));
      if (state.revealManualPromise) await state.revealManualPromise.catch(() => {});
    }
    if (current()) finishReveal();
  } catch (error) {
    toast(`Kayıtlar oynatılamadı: ${audioErrorMessage(error)}`, 'error');
    if (current()) finishReveal();
  }
}

async function playRecordedTake(take, effect = '') {
  const context = getAudioContext();
  if (!context) throw new Error('Ses oynatıcısı açılamadı.');
  if (context.state === 'suspended') await context.resume();
  if (context.state !== 'running') throw new Error('Tarayıcı sesi duraklattı. Tekrar dinle düğmesine dokun.');
  const buffer = await decodeTake(take);
  const source = context.createBufferSource();
  source.buffer = buffer;
  let node = source;
  if (effect === 'chipmunk') source.playbackRate.value = 1.22;
  if (effect === 'slow') source.playbackRate.value = .78;
  if (effect === 'robot' || effect === 'radio') {
    const filter = context.createBiquadFilter();
    filter.type = effect === 'radio' ? 'bandpass' : 'lowpass';
    filter.frequency.value = effect === 'radio' ? 1050 : 2200;
    filter.Q.value = effect === 'radio' ? .75 : .6;
    source.connect(filter); node = filter;
  }
  let peak = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel);
    for (let i = 0; i < samples.length; i += 4) peak = Math.max(peak, Math.abs(samples[i]));
  }
  const gain = context.createGain();
  gain.gain.value = peak > .001 ? Math.min(5, .58 / peak) : 1;
  node.connect(gain); gain.connect(context.destination);
  await new Promise(resolve => { source.onended = resolve; source.start(context.currentTime + .12); });
}

async function replayCurrentTake() {
  if (!state.revealTake) return;
  ui.replayTake.disabled = true;
  ui.revealAudioLabel.textContent = 'Kayıt tekrar çalınıyor…';
  const replay = playRecordedTake(state.revealTake, state.revealEffect);
  state.revealManualPromise = replay;
  try { await replay; ui.revealAudioLabel.textContent = 'Kayıt çalındı'; }
  catch (error) { ui.revealAudioLabel.textContent = 'Ses açılamadı. Tekrar dinle’ye yeniden dokun.'; toast(audioErrorMessage(error), 'error'); }
  finally { if (state.revealManualPromise === replay) state.revealManualPromise = null; ui.replayTake.disabled = false; }
}

function finishReveal() {
  ui.resultReveal.classList.add('hidden');
  ui.resultSummary.classList.remove('hidden');
  const score = state.lastResult?.scores;
  const topScore = score ? Math.max(...Object.values(score).map(item => item.total)) : 0;
  const winners = score ? Object.entries(score).filter(([,item]) => item.total === topScore).map(([key]) => key) : [];
  state.stages.forEach(stage => {
    stage?.clearFocus?.();
    activePlayers().forEach(player => stage?.setMood(player.slot, winners.length !== 1 ? 'idle' : winners[0] === String(player.slot) ? 'happy' : 'sad'));
  });
}

function finishGame() {
  if (state.matchOver) return;
  state.matchOver = true;
  if (state.lastResult) {
    state.lastResult.final = true;
    const participants = activePlayers();
    const top = Math.max(...participants.map(player => state.totals[player.slot] || 0));
    const winners = participants.filter(player => state.totals[player.slot] === top);
    state.lastResult.matchWinner = winners.length === 1 ? String(winners[0].slot) : 'tie';
    showRoundResult(state.lastResult);
    sendMessage({ t:'round-result', ...state.lastResult, final:true });
  }
}

function rematch() {
  if (state.role === 'guest') { sendMessage({ t:'rematch-request' }); toast('Rövanş isteğin oda kurucusuna gitti.'); return; }
  state.game = null; state.currentSound = null; state.matchOver = false; state.roundNo = 0;
  state.pendingTakes = {}; state.totals = [0,0,0,0]; state.lastResult = null;
  sendMessage({ t:'rematch-ready' });
  setScreen('lobby'); updateRoomUI();
}

async function copyCode() {
  if (!state.code) return;
  try { await navigator.clipboard.writeText(state.code); toast(`Davet kodu kopyalandı: ${state.code}`); }
  catch {
    const field = document.createElement('textarea'); field.value = state.code; document.body.appendChild(field); field.select();
    try { document.execCommand('copy'); toast(`Davet kodu kopyalandı: ${state.code}`); } catch { toast(`Davet kodun: ${state.code}`); }
    field.remove();
  }
}

function onNextRound() {
  primeAudioPlayback();
  if (state.matchOver) { rematch(); return; }
  if (state.role === 'host') startRound(false);
}

function updateLocalProfile() {
  state.name = cleanName(ui.appearanceName.value, state.name || 'Yankı');
  state.appearance = sanitizeAppearance(state.appearance);
  ui.playerName.value = state.name;
  try { localStorage.setItem('yanki-gorunum', JSON.stringify(state.appearance)); localStorage.setItem('yanki-oyuncu-adi', state.name); } catch {}
  if (state.players[state.playerIndex]) {
    state.players[state.playerIndex] = { ...state.players[state.playerIndex], name:state.name, appearance:state.appearance, active:state.role === 'host' || state.players[state.playerIndex].active };
  }
  if (state.role === 'host') broadcastRoomState();
  else if (state.role === 'guest') sendMessage({ t:'profile', name:state.name, appearance:state.appearance });
  applyLocalAppearance(); updateRoomUI(); renderScoreboard();
}

function wireUI() {
  window.yankiAppReady = true;
  document.querySelectorAll('[data-screen]').forEach(button => button.addEventListener('click', () => {
    const destination = button.dataset.screen;
    if (button === ui.customBackButton) setScreen(state.role ? 'lobby' : 'home');
    else setScreen(destination);
  }));
  ui.createRoom.addEventListener('click', createRoom);
  ui.joinRoom.addEventListener('click', joinRoom);
  ui.roomCodeInput.addEventListener('input', () => { ui.roomCodeInput.value = ui.roomCodeInput.value.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, '').slice(0, 5); });
  ui.roomCodeInput.addEventListener('keydown', event => { if (event.key === 'Enter') joinRoom(); });
  ui.copyRoomCode.addEventListener('click', copyCode); ui.copySmallCode.addEventListener('click', copyCode);
  ui.prepareMic.addEventListener('click', prepareMicrophone);
  ui.startMatch.addEventListener('click', () => { primeAudioPlayback(); startMatch(); });
  ui.leaveRoom.addEventListener('click', () => leaveRoom(true));
  ui.backToLobby.addEventListener('click', () => { state.revealToken++; state.revealTake = null; state.stages.forEach(stage => stage?.clearFocus?.()); setScreen('lobby'); });
  ui.nextRound.addEventListener('click', onNextRound);
  ui.playSample.addEventListener('click', () => { primeAudioPlayback(); playSample(); });
  ui.replayTake.addEventListener('click', replayCurrentTake);
  ui.soundLibraryOpen.addEventListener('click', openLibrary); ui.soundLibraryOpenAlt.addEventListener('click', openLibrary);
  ui.closeLibrary.addEventListener('click', () => ui.libraryDialog.close());
  ui.createPack.addEventListener('click', createPackFromInput);
  ui.roundDown.addEventListener('click', () => adjustRoundCount(-1));
  ui.roundUp.addEventListener('click', () => adjustRoundCount(1));
  ui.roundSelect.addEventListener('change', () => {
    const rounds = readRoundCount();
    if (rounds != null) ui.roundSelect.value = String(rounds);
  });
  ui.newPackName.addEventListener('keydown', event => { if (event.key === 'Enter') createPackFromInput(); });
  ui.libraryList.addEventListener('click', handleLibraryAction);
  ui.soundUpload.addEventListener('change', event => addFiles(event.target.files));
  ui.packSelect.addEventListener('change', () => {
    const selected = choosePack(ui.packSelect.value);
    state.activeLibraryPack = selected?.kind === 'custom' ? selected.id : '';
  });
  ui.recordSound.addEventListener('click', recordLibrarySound);
  ui.libraryDialog.addEventListener('click', event => { if (event.target === ui.libraryDialog) ui.libraryDialog.close(); });
  ui.playerName.addEventListener('input', () => {
    state.name = ui.playerName.value.slice(0, 18);
    ui.appearanceName.value = state.name;
    try { localStorage.setItem('yanki-oyuncu-adi', state.name); } catch {}
  });
  ui.appearanceName.addEventListener('input', updateLocalProfile);
  ui.accessorySelect.addEventListener('change', () => { state.appearance.accessory = ui.accessorySelect.value; updateLocalProfile(); });
  ui.colorSwatches.addEventListener('click', event => {
    const button = event.target.closest('[data-look-color]');
    if (!button) return;
    state.appearance.color = button.dataset.lookColor; updateLocalProfile();
  });
  ui.soundVolume.addEventListener('input', () => {
    ui.volumeValue.textContent = `${ui.soundVolume.value}%`;
    ui.sampleAudio.volume = Number(ui.soundVolume.value) / 100;
    try { localStorage.setItem('yanki-ses-seviyesi', ui.soundVolume.value); } catch {}
  });
  ui.reduceMotion.addEventListener('change', () => {
    document.body.classList.toggle('reduce-motion', ui.reduceMotion.checked);
    try { localStorage.setItem('yanki-az-hareket', String(ui.reduceMotion.checked)); } catch {}
  });
  ui.toggleFullscreen.addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', updateFullscreenButton);
  window.addEventListener('online', () => { if (state.role) toast('İnternet bağlantısı geri geldi.'); });
  window.addEventListener('offline', () => { if (state.role) toast('İnternet bağlantın kesildi. Yeniden bağlanmaya çalışılıyor.', 'error'); });
}

async function initializeScene() {
  try {
    const scene = await import('./scene.js');
    state.stages = [scene.createStage($('homeCanvas')), scene.createStage($('lobbyCanvas')), scene.createStage($('gameCanvas')), scene.createStage($('customCanvas'))];
    state.stages[1]?.pause?.(); state.stages[2]?.pause?.();
    state.stages.forEach(stage => [0,1,2,3].forEach(slot => stage?.setAppearance(slot, slot === state.playerIndex ? state.appearance : defaultAppearance(slot))));
  } catch {
    for (const id of ['homeCanvas','lobbyCanvas','gameCanvas']) {
      const mount = $(id);
      if (mount) mount.innerHTML = '<div class="three-fallback"><span>✦</span><b>Yankı Sahnesi</b><small>3D sahne yüklenemedi. İnternet bağlantını kontrol et.</small></div>';
    }
  }
}

async function init() {
  state.appearance = loadAppearance();
  try {
    const savedName = localStorage.getItem('yanki-oyuncu-adi') || '';
    ui.playerName.value = savedName; ui.appearanceName.value = savedName;
    const volume = localStorage.getItem('yanki-ses-seviyesi') || '80';
    ui.soundVolume.value = volume; ui.volumeValue.textContent = `${volume}%`; ui.sampleAudio.volume = Number(volume) / 100;
    ui.reduceMotion.checked = localStorage.getItem('yanki-az-hareket') === 'true';
    document.body.classList.toggle('reduce-motion', ui.reduceMotion.checked);
  } catch {}
  wireUI();
  await Promise.all([loadManifest(), initializeScene()]);
  updateRoomUI();
  setScreen('home');
}

init();

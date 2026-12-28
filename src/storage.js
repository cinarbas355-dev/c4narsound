const DB_NAME = 'yanki-partisi-sesler';
const DB_VERSION = 1;
const STORE = 'packs';

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('Bu tarayıcı yerel ses paketlerini saklayamıyor.'));
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Ses arşivi açılamadı.'));
  });
}

async function transact(mode, operation) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    let result;
    try { result = operation(store); } catch (error) { db.close(); reject(error); return; }
    tx.oncomplete = () => { db.close(); resolve(result?.result); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error('Ses arşivi güncellenemedi.')); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('İşlem tamamlanamadı.')); };
  });
}

export async function getPacks() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error || new Error('Ses paketleri okunamadı.'));
    tx.oncomplete = () => db.close();
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export async function savePack(pack) { return transact('readwrite', store => store.put(pack)); }
export async function removePack(id) { return transact('readwrite', store => store.delete(id)); }

export function makeId(prefix = 'sound') {
  const value = globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}`;
  return `${prefix}-${value}`;
}

export function customPack(name) {
  return { id: makeId('pack'), name: name.trim(), kind: 'custom', sounds: [], updatedAt: Date.now() };
}

export function audioErrorMessage(error) {
  const name = error?.name || '';
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') return 'Cihazın ses depolama alanı doldu. Yer açıp tekrar dene.';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    if (globalThis.YankiAndroid) return 'Mikrofon izni verilmedi. Telefon Ayarları > Uygulamalar > Yankı Partisi > İzinler > Mikrofon bölümünden izin verip yeniden dene.';
    const agent = globalThis.navigator?.userAgent || '';
    if (/Android/i.test(agent)) return 'Mikrofon izni verilmedi. Chrome’da adres çubuğundaki site simgesine dokunup İzinler > Mikrofon > İzin ver seç; sonra sayfayı yenile.';
    if (/iPhone|iPad|iPod/i.test(agent)) return 'Mikrofon izni verilmedi. iPhone Ayarları > Safari > Mikrofon bölümünden izin ver; sonra sayfayı yenile.';
    return 'Mikrofon izni verilmedi. Tarayıcı site ayarlarından mikrofonu açıp yeniden dene.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'Mikrofon bulunamadı. Bir mikrofon bağlayıp yeniden dene.';
  return error?.message || 'İşlem tamamlanamadı. Biraz sonra tekrar dene.';
}

export function packSoundUrl(sound) {
  if (sound.bytes) return URL.createObjectURL(new Blob([sound.bytes], { type: sound.mime || 'audio/webm' }));
  return sound.url || `sounds/${encodeURIComponent(sound.file)}`;
}


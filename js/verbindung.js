// Verschlüsselte Verbindung über zwei Vermittlungsserver gleichzeitig (EMQX und HiveMQ).
// Jede Nachricht geht über beide, die schnellere Kopie zählt. Fällt einer aus, läuft es über den anderen weiter.
// Aus dem Spielcode entstehen der Kanalname und der Schlüssel (PBKDF2, AES-GCM).
// Der Code selbst wird nie gesendet.

// Öffentliche Vermittlungsserver, sie sehen nur Verschlüsseltes
const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';  // 32 Zeichen, ohne I, O, 0 und 1 (Verwechslung)
export const CODE = /^[A-HJ-NP-Z2-9]{10}$/;                 // 10 Zeichen = 50 Bit
export const DEAD = 12000;                          // ms ohne Lebenszeichen = getrennt
export const PATIENCE = 20000;                      // ms, die ein Verbindungsversuch höchstens dauern darf
export const now = () => performance.now();
export const rnd = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => LETTERS[b & 31]).join('');

const enc = new TextEncoder(), dec = new TextDecoder(), keyCache = {};
export const secrets = code => keyCache[code] = keyCache[code] || (async () => {
  const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits(
    {name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('buzzer-runde-v2'), iterations: 300000}, base, 512));
  return {
    topic: 'bz2/' + Array.from(bits.slice(0, 16), b => b.toString(16).padStart(2, '0')).join('') + '/',
    key: await crypto.subtle.importKey('raw', bits.slice(32), 'AES-GCM', false, ['encrypt', 'decrypt'])
  };
})();
// Fortlaufende Nummer, auch über Neuladen hinweg: alte Nachrichten lassen sich nicht erneut einspielen
let lastStamp = 0;
const stamp = () => lastStamp = Math.max(lastStamp + 1, Date.now());

// Schon empfangene Nachrichten, erkannt am einmaligen Zufallswert vorn: die zweite Kopie wird verworfen
const seen = new Set();
function isCopy(data) {
  const id = String.fromCharCode(...data.slice(0, 12));
  if (seen.has(id)) return true;
  seen.add(id);
  if (seen.size > 5000) seen.delete(seen.values().next().value);
  return false;
}

export function openLink({topic, key}, subs, on) {
  let out = Promise.resolve(), inn = Promise.resolve(), closed = false;
  const ready = new Set(); // Server, die gerade stehen
  const clients = BROKERS.map(url => mqtt.connect(url, {clientId: 'bz' + rnd(18), clean: true, keepalive: 15, reconnectPeriod: 1000,
    connectTimeout: PATIENCE, resubscribe: false, queueQoSZero: false}));
  const link = {
    up: false, since: 0, // since: seit wann mindestens ein Server steht
    send(sub, msg) {
      if (!link.up || closed) return;
      const plain = enc.encode(JSON.stringify({...msg, n: stamp()})), to = topic + sub;
      out = out.then(async () => {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const box = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv, additionalData: enc.encode(to)}, key, plain));
        const data = new Uint8Array(12 + box.length);
        data.set(iv); data.set(box, 12);
        for (const client of ready) client.publish(to, data);
      }).catch(() => {});
    },
    close() { closed = true; link.up = false; out.then(() => setTimeout(() => clients.forEach(c => c.end(true)), 1000)); }
  };
  for (const client of clients) {
    client.on('connect', () => client.subscribe(subs.map(x => topic + x), err => {
      if (closed || err || !client.connected) return;
      ready.add(client);
      if (!link.up) { link.up = true; link.since = now(); }
      on.up();
    }));
    client.on('close', () => {
      ready.delete(client);
      if (!closed && link.up && !ready.size) { link.up = false; on.down(); }
    });
    client.on('error', () => {});
    client.on('message', (to, data) => {
      const at = now(); // Ankunft vor dem Entschlüsseln festhalten
      if (closed || isCopy(data)) return;
      inn = inn.then(async () => {
        let m;
        try {
          m = JSON.parse(dec.decode(await crypto.subtle.decrypt(
            {name: 'AES-GCM', iv: data.slice(0, 12), additionalData: enc.encode(to)}, key, data.slice(12))));
        } catch { return; } // fremd oder verfälscht
        if (!closed && m && typeof m === 'object' && Number.isFinite(m.n)) on.msg(m, at);
      }).catch(e => console.error(e));
    });
  }
  return link;
}
// Beitritt aussichtslos? Entweder steht die Leitung und kein Host antwortet, oder sie kommt gar nicht zustande.
export const noGame = link => !!link && link.up && now() - link.since > PATIENCE;
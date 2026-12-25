// Un Chromecast de mentira: se anuncia por mDNS, habla el protocolo de verdad y pone lo que le mandan en un Chromium, que es lo que llevan dentro
import { execFileSync } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:tls';
import { _electron } from 'playwright-core';
import { Desempaqueta, empaquetar } from '../dist/logica/tele.mjs';

const R = 'urn:x-cast:com.google.cast.receiver', M = 'urn:x-cast:com.google.cast.media', C = 'urn:x-cast:com.google.cast.tp.connection', L = 'urn:x-cast:com.google.cast.tp.heartbeat';
/** «cambia» toca la dirección del vídeo antes de abrirla: el emulador de Android no se ve desde fuera */
export async function chromecast({ nombre = 'Salón', cambia = u => u, anuncia = false, puerto = 0 } = {}) {
  const D = mkdtempSync(join(tmpdir(), 'tele-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(D, 'k.pem'), '-out', join(D, 'c.pem'), '-days', '2', '-subj', '/CN=tele'], { stdio: 'ignore' });
  writeFileSync(join(D, 'package.json'), '{"main":"m.js"}');
  writeFileSync(join(D, 'm.js'), `const {app,BrowserWindow}=require('electron');app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');app.setPath('userData',${JSON.stringify(join(D, 'd'))});
    require('http').createServer((q,r)=>{r.setHeader('content-type','text/html');r.end('<body style="margin:0;background:#000"><video crossorigin=anonymous style="width:100vw;height:100vh"></video>')}).listen(0,'127.0.0.1',function(){app.whenReady().then(()=>new BrowserWindow({width:800,height:450,webPreferences:{backgroundThrottling:false}}).loadURL('http://127.0.0.1:'+this.address().port))})`);
  const app = await _electron.launch({ args: [D, '--no-sandbox'] }), p = await app.firstWindow();
  await p.waitForSelector('video');
  const yo = { nombre, cargas: [], ordenes: [], volumen: .5, abierta: false, p, errores: [] };
  let clientes = [], media = 0, sesion = 0, ultimo = '', suscritos = new Set();
  const manda = (c, ns, d, de = 'receiver-0', para = '*') => c.write(empaquetar({ ns, de, para, texto: JSON.stringify(d) }));
  const receptor = (n = 0) => ({ type: 'RECEIVER_STATUS', requestId: n, status: { ...(yo.abierta && { applications: [{ appId: 'CC1AD845', sessionId: 's' + sesion, transportId: 't' + sesion, namespaces: [{ name: M }] }] }), volume: { level: yo.volumen, muted: false } } });
  const mira = () => p.evaluate(() => { const v = document.querySelector('video'); return { t: v.currentTime, parado: v.paused, listo: v.readyState, fin: v.ended, mal: v.error?.message ?? '', ancho: v.videoWidth, vel: v.playbackRate, dur: v.duration, sonido: v.webkitAudioDecodedByteCount, letra: [...(v.textTracks[0]?.activeCues ?? [])].map(c => c.text) }; });
  /** El color de en medio de la imagen */
  const color = () => p.evaluate(() => { const c = document.createElement('canvas').getContext('2d'); c.drawImage(document.querySelector('video'), 0, 0, 9, 9); return [...c.getImageData(4, 4, 1, 1).data].slice(0, 3); });
  const estado = async (n = 0) => { const v = await mira(), playerState = v.mal || v.fin ? 'IDLE' : v.listo < 3 ? 'BUFFERING' : v.parado ? 'PAUSED' : 'PLAYING'; return { type: 'MEDIA_STATUS', requestId: n, status: media ? [{ mediaSessionId: media, playerState, ...(playerState === 'IDLE' && { idleReason: v.mal ? 'ERROR' : 'FINISHED' }), currentTime: v.t, playbackRate: v.vel, supportedMediaCommands: 274447 }] : [] }; };
  const aTodos = (ns, d, de) => { for (const c of clientes) manda(c, ns, d, de); };
  const latido = setInterval(async () => {
    if (!media) return;
    const m = await estado(), s = m.status[0]?.playerState;
    if (s === ultimo) return;
    ultimo = s;
    if (s === 'IDLE') { yo.errores.push(m.status[0].idleReason); media = 0; }
    aTodos(M, m, 't' + sesion);
  }, 200);
  const cerrarApp = async () => { yo.abierta = false; media = 0; await p.evaluate(() => { const v = document.querySelector('video'); v.removeAttribute('src'); v.load(); }); aTodos(R, receptor()); };
  const server = createServer({ key: readFileSync(join(D, 'k.pem')), cert: readFileSync(join(D, 'c.pem')) }, c => {
    clientes.push(c);
    const lee = new Desempaqueta(), late = setInterval(() => manda(c, L, { type: 'PING' }), 2000);
    yo.pongs = 0;
    c.on('error', () => {});
    c.on('close', () => { clearInterval(late); clientes = clientes.filter(x => x !== c); });
    let cola = Promise.resolve();
    c.on('data', b => { for (const m of lee.meter(b)) cola = cola.then(() => trata(m)).catch(e => console.log('tele:', e)); });
    const trata = async m => {
      const d = JSON.parse(m.texto), n = d.requestId;
      if (m.ns === L) { if (d.type === 'PING') manda(c, L, { type: 'PONG' }); else yo.pongs++; return; }
      if (m.ns === C) { if (d.type === 'CONNECT') suscritos.add(m.para); return; }
      if (!suscritos.has(m.para)) return;   // como las de verdad: sin saludar antes, ni caso
      yo.ordenes.push(d.type);
      if (m.ns === R) {
        if (d.type === 'LAUNCH') { sesion++; yo.abierta = true; aTodos(R, receptor(n)); }
        else if (d.type === 'STOP') await cerrarApp();
        else { if (d.type === 'SET_VOLUME') yo.volumen = d.volume.level; aTodos(R, receptor(n)); }
        return;
      }
      if (m.para !== 't' + sesion || !yo.abierta) return;
      if (d.type === 'LOAD') {
        media = 0;
        yo.cargas.push(d);
        const x = d.media, u = cambia(x.contentId), sub = d.activeTrackIds?.length ? cambia(x.tracks[0].trackContentId) : '';
        const va = await p.evaluate(async ([u, tipo, t, sub, sigue]) => {
          const v = document.querySelector('video');
          v.replaceChildren(); v.src = u;
          if (sub) { const k = document.createElement('track'); k.src = sub; k.kind = 'subtitles'; k.default = true; v.append(k); k.track.mode = 'showing'; }
          const r = await new Promise(ok => { v.onloadeddata = () => ok(''); v.onerror = () => ok(v.error.message || 'no va'); setTimeout(() => ok('tarda'), 25000); });
          if (r) return r;
          if (t) v.currentTime = t;
          if (sigue) await v.play().catch(() => {});
          // una tele con un códec de imagen que no tiene no saca nada
          return tipo.startsWith('video') && !v.videoWidth ? 'sin imagen' : '';
        }, [u, x.contentType, d.currentTime, sub, d.autoplay]);
        if (va) { yo.errores.push(va); return manda(c, M, { type: 'LOAD_FAILED', requestId: n }, m.para); }
        media = ++yo.van || (yo.van = 1); ultimo = '';
        return aTodos(M, await estado(n), m.para);
      }
      if (d.type !== 'GET_STATUS' && d.mediaSessionId !== media) return manda(c, M, { type: 'INVALID_REQUEST', requestId: n, reason: 'INVALID_MEDIA_SESSION_ID' }, m.para);
      if (d.type === 'STOP') { media = 0; await p.evaluate(() => document.querySelector('video').pause()); return aTodos(M, { type: 'MEDIA_STATUS', requestId: n, status: [{ mediaSessionId: d.mediaSessionId, playerState: 'IDLE', idleReason: 'CANCELLED' }] }, m.para); }
      await p.evaluate(async d => { const v = document.querySelector('video'); if (d.type === 'PLAY') await v.play(); if (d.type === 'PAUSE') v.pause(); if (d.type === 'SEEK') v.currentTime = d.currentTime; if (d.type === 'SET_PLAYBACK_RATE') v.playbackRate = d.playbackRate; }, d);
      aTodos(M, await estado(n), m.para);
    };
  });
  await new Promise(ok => server.listen(puerto, ok));
  yo.puerto = server.address().port;
  let voz;
  if (anuncia) {
    voz = createSocket({ type: 'udp4', reuseAddr: true });
    const nom = s => Buffer.concat([...s.split('.').map(x => Buffer.concat([Buffer.from([Buffer.byteLength(x)]), Buffer.from(x)])), Buffer.from([0])]);
    const reg = (n, tipo, d) => { const h = Buffer.alloc(10); h.writeUInt16BE(tipo, 0); h.writeUInt16BE(1, 2); h.writeUInt32BE(120, 4); h.writeUInt16BE(d.length, 8); return Buffer.concat([n, h, d]); };
    const quien = 'Chromecast-' + String(process.pid).padStart(7, '0'), serv = '_googlecast._tcp.local', suyo = quien + '.' + serv, txt = [`id=${process.pid}`, 'md=Chromecast', `fn=${nombre}`, 'ca=4101'].map(x => Buffer.concat([Buffer.from([Buffer.byteLength(x)]), Buffer.from(x)]));
    const srv = Buffer.alloc(6); srv.writeUInt16BE(yo.puerto, 4);
    const cabeza = Buffer.from([0, 0, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 2]), punta = Buffer.from([0xc0, 12]);   // el resto apunta al principio, como hacen los de verdad
    voz.on('message', (m, de) => { if (m[2] & 128 || !m.includes('_googlecast')) return; voz.send(Buffer.concat([cabeza, reg(nom(serv), 12, Buffer.concat([Buffer.from([18]), Buffer.from(quien), punta])), reg(Buffer.concat([Buffer.from([18]), Buffer.from(quien), punta]), 33, Buffer.concat([srv, nom('abc.local')])), reg(nom(suyo), 16, Buffer.concat(txt))]), de.port, de.address); });
    await new Promise(ok => voz.bind(5353, () => { voz.addMembership('224.0.0.251', '127.0.0.1'); ok(); }));
  }
  return Object.assign(yo, { mira, color, cerrarApp, cortar: () => clientes.forEach(c => c.destroy()), cerrar: async () => { clearInterval(latido); voz?.close(); clientes.forEach(c => c.destroy()); server.close(); await app.close(); } });
}

import { powerSaveBlocker } from 'electron';
import { randomBytes } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { connect, type TLSSocket } from 'node:tls';
import { CONEXION, Desempaqueta, empaquetar, LATIDO, pregunta, respuesta, type Aparato } from '../logica/tele';
import { Aviso } from './aviso';

type Vista = Aparato & { ip: string; puerto: number };
const vistas = new Map<string, Vista>();
/** Pregunta por toda la red, una vez por cada tarjeta que tenga el ordenador */
export async function buscarTeles(): Promise<Aparato[]> {
  // para las pruebas: «nombre@ip:puerto»
  const fija = /^(.+)@([\d.]+):(\d+)$/.exec(process.env.ATOMIC_PLAYER_TELE ?? '');
  if (fija) vistas.set('fija', { id: 'fija', nombre: fija[1], modelo: '', ip: fija[2], puerto: Number(fija[3]) });
  const casas = Object.values(networkInterfaces()).flatMap(l => (l ?? []).filter(i => i.family === 'IPv4' && (!i.internal || process.env.ATOMIC_PLAYER_CASA)).map(i => i.address)), hay = new Map<string, Vista>();
  await Promise.all(casas.map(casa => new Promise<void>(ok => {
    const s = createSocket('udp4'), acaba = () => { try { s.close(); } catch { /* ya estaba */ } ok(); };
    s.on('error', acaba);
    s.on('message', (m, de) => { for (const v of respuesta(m, de.address)) hay.set(v.id, v); });
    s.bind(0, casa, () => {
      try { s.setMulticastInterface(casa); s.setMulticastTTL(4); } catch { return acaba(); }
      const pide = () => s.send(pregunta(), 5353, '224.0.0.251', () => {});
      pide();
      setTimeout(() => { try { pide(); } catch { /* cerrado */ } }, 700);
      setTimeout(acaba, 2000);
    });
  })));
  for (const v of hay.values()) vistas.set(v.id, v);
  return [...(fija ? [vistas.get('fija')!] : []), ...hay.values()].map(({ id, nombre, modelo }) => ({ id, nombre, modelo }));
}

type Cuenta = (m: { ns: string; de: string; texto: string } | null) => void;
type Sirve = (que: string, u: URL, pet: IncomingMessage, r: ServerResponse) => Promise<void>;
/** La conexión con la tele y el servidor del que ella coge el vídeo. Solo existe mientras se usa */
export class Tele {
  private s: TLSSocket | null = null;
  private web: Server | null = null;
  private late?: NodeJS.Timeout;
  private adios: Buffer | null = null;
  private despierto = -1;
  private base = '';
  constructor(private cuenta: Cuenta, private sirve: Sirve) {}
  get abierta() { return !!this.s; }

  async conectar(id: string) {
    this.soltar();
    const v = vistas.get(id);
    if (!v) throw new Aviso('Esa tele ya no está. Búscala otra vez.');
    // su certificado se lo firma ella misma: no hay con qué comprobarlo, y así lo hacen todos
    const s = connect({ host: v.ip, port: v.puerto, rejectUnauthorized: false }), lee = new Desempaqueta();
    await new Promise<void>((ok, mal) => {
      const no = () => { s.destroy(); mal(new Aviso('No puedo hablar con la tele. Mira que esté encendida y en la misma wifi.')); };
      s.setTimeout(6000, no);
      s.once('error', no);
      s.once('secureConnect', () => { s.off('error', no); s.setTimeout(0); ok(); });
    });
    this.s = s;
    s.setNoDelay(true);
    let oida = Date.now();
    const cae = () => { if (this.s !== s) return; this.adios = null; this.soltar(); this.cuenta(null); };
    s.on('error', cae);
    s.on('close', cae);
    s.on('data', (d: Buffer) => {
      oida = Date.now();
      try {
        for (const m of lee.meter(d)) if (m.ns === LATIDO) { if (m.texto.includes('PING')) this.mandar(LATIDO, m.de, '{"type":"PONG"}'); } else this.cuenta({ ns: m.ns, de: m.de, texto: m.texto });
      } catch { cae(); }
    });
    this.late = setInterval(() => { if (Date.now() - oida > 20_000) cae(); else this.mandar(LATIDO, 'receiver-0', '{"type":"PING"}'); }, 5000);
    this.despierto = powerSaveBlocker.start('prevent-app-suspension');
    const llave = '/' + randomBytes(16).toString('hex') + '/';   // sin ella, nadie más de la wifi puede coger nada
    const web = this.web = createServer((pet, r) => {
      r.setHeader('Access-Control-Allow-Origin', '*');   // si no, la tele no lee los subtítulos
      r.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept-Encoding, Range');
      r.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
      const u = new URL(pet.url ?? '/', 'http://x');
      if (!u.pathname.startsWith(llave)) { r.writeHead(404).end(); return; }
      if (pet.method === 'OPTIONS') { r.writeHead(204).end(); return; }
      this.cuenta({ ns: 'visto', de: '', texto: '' });
      this.sirve(u.pathname.slice(llave.length), u, pet, r).catch(() => { if (!r.headersSent) r.writeHead(404); r.end(); });
    });
    await new Promise<void>((ok, mal) => { web.once('error', mal); web.listen(0, s.localAddress, ok); });
    this.base = `http://${s.localAddress}:${(web.address() as { port: number }).port}${llave}`;
  }
  url(que: string) { if (!this.s) throw new Aviso('Ya no estoy conectado a la tele.'); return this.base + que; }
  mandar(ns: string, para: string, texto: string) { this.s?.write(empaquetar({ ns, de: 'sender-0', para, texto })); }
  alCerrar(ns: string, para: string, texto: string) { this.adios = Buffer.from(empaquetar({ ns, de: 'sender-0', para, texto })); }
  soltar() {
    const s = this.s;
    this.s = null;
    clearInterval(this.late);
    if (powerSaveBlocker.isStarted(this.despierto)) powerSaveBlocker.stop(this.despierto);
    this.web?.close();
    this.web?.closeAllConnections();
    this.web = null;
    if (s) { if (this.adios) s.write(this.adios); s.end(empaquetar({ ns: CONEXION, de: 'sender-0', para: 'receiver-0', texto: '{"type":"CLOSE"}' })); setTimeout(() => s.destroy(), 1000).unref(); }
    this.adios = null;
  }
}

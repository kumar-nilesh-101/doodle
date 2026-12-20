import { connect, type Socket } from 'node:net';

export interface DapMessage {
  seq: number;
  type: 'request' | 'response' | 'event';
  command?: string;
  event?: string;
  request_seq?: number;
  success?: boolean;
  message?: string;
  arguments?: Record<string, unknown>;
  body?: Record<string, unknown>;
  [k: string]: unknown;
}

/** A DAP connection over TCP: Content-Length framed JSON messages. */
export class DapConnection {
  readonly socket: Socket;
  onMessage: (m: DapMessage) => void = () => {};
  onClose: () => void = () => {};
  private buf = Buffer.alloc(0);
  private seq = 1;
  private waiting = new Map<number, (m: DapMessage) => void>();

  constructor(socket: Socket) {
    this.socket = socket;
    socket.on('data', (chunk: Buffer) => {
      this.buf = Buffer.concat([this.buf, chunk]);
      this.drain();
    });
    socket.on('close', () => this.onClose());
    socket.on('error', () => socket.destroy());
  }

  static open(port: number, host = '127.0.0.1', timeoutMs = 10_000): Promise<DapConnection> {
    return new Promise((resolve, reject) => {
      const s = connect(port, host);
      const t = setTimeout(() => {
        s.destroy();
        reject(new Error('The debug adapter did not accept a connection'));
      }, timeoutMs);
      s.once('connect', () => {
        clearTimeout(t);
        resolve(new DapConnection(s));
      });
      s.once('error', (e) => {
        clearTimeout(t);
        reject(e);
      });
    });
  }

  private drain() {
    for (;;) {
      const sep = this.buf.indexOf('\r\n\r\n');
      if (sep < 0) return;
      const header = this.buf.subarray(0, sep).toString('ascii');
      const len = Number(header.match(/Content-Length:\s*(\d+)/i)?.[1] ?? NaN);
      if (!Number.isFinite(len)) {
        this.socket.destroy();
        return;
      }
      if (this.buf.length < sep + 4 + len) return;
      const body = this.buf.subarray(sep + 4, sep + 4 + len).toString('utf8');
      this.buf = this.buf.subarray(sep + 4 + len);
      let m: DapMessage;
      try {
        m = JSON.parse(body);
      } catch {
        continue;
      }
      if (m.type === 'response' && m.request_seq != null && this.waiting.has(m.request_seq)) {
        const w = this.waiting.get(m.request_seq)!;
        this.waiting.delete(m.request_seq);
        w(m);
      } else this.onMessage(m);
    }
  }

  /** Sends a message as is (its seq is the sender's). */
  send(m: object) {
    if (this.socket.destroyed) return;
    const body = Buffer.from(JSON.stringify(m), 'utf8');
    this.socket.write(`Content-Length: ${body.length}\r\n\r\n`);
    this.socket.write(body);
  }

  /** Sends a request of the runner's own and waits for its response. */
  request(command: string, args: object = {}, timeoutMs = 15_000): Promise<DapMessage> {
    const seq = 1_000_000 + this.seq++;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        this.waiting.delete(seq);
        reject(new Error(`${command} timed out`));
      }, timeoutMs);
      this.waiting.set(seq, (m) => {
        clearTimeout(t);
        if (m.success) resolve(m);
        else reject(new Error(m.message ?? `${command} failed`));
      });
      this.send({ seq, type: 'request', command, arguments: args });
    });
  }

  respond(req: DapMessage, success: boolean, body: object = {}, message?: string) {
    this.send({ seq: 0, type: 'response', request_seq: req.seq, command: req.command, success, body, ...(message ? { message } : {}) });
  }

  close() {
    this.socket.destroy();
  }
}

// Real-time SSE Event Bus for instant Quarry <-> Extension synchronization

class QuarryEventBus {
  constructor() {
    this.clients = new Set();
    this.seq = 0;

    // Periodic heartbeat keeps EventSource connections alive through proxies/browsers
    this.heartbeat = setInterval(() => {
      for (const res of this.clients) {
        try {
          res.write(': ping\n\n');
        } catch (_) {
          this.clients.delete(res);
        }
      }
    }, 25000);
    if (typeof this.heartbeat.unref === 'function') {
      this.heartbeat.unref();
    }
  }

  subscribe(req, res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, ts: Date.now(), clients: this.clients.size + 1 })}\n\n`);

    this.clients.add(res);

    req.on('close', () => {
      this.clients.delete(res);
    });
  }

  broadcast(type, payload = {}) {
    if (this.clients.size === 0) return;
    this.seq += 1;
    const msg = JSON.stringify({
      id: this.seq,
      type,
      ts: Date.now(),
      ...payload
    });
    const frame = `id: ${this.seq}\nevent: ${type}\ndata: ${msg}\n\n`;
    for (const res of this.clients) {
      try {
        res.write(frame);
      } catch (_) {
        this.clients.delete(res);
      }
    }
  }

  getClientCount() {
    return this.clients.size;
  }
}

module.exports = new QuarryEventBus();

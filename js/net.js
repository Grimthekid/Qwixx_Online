/* Online play through public MQTT brokers over secure WebSocket (no direct peer link, so no NAT problem). */
const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const OPTS = { reconnectPeriod: 2000, connectTimeout: 8000 };
const topic = code => `qwixx-gh/v2/${code}`;
const parse = b => { try { return JSON.parse(b.toString()); } catch { return null; } };

/* The host listens on every broker and answers each guest on the one that guest used. */
function hostNet(code, onReady, onMessage) {
  const via = new Map();
  let ready = false;
  const clients = BROKERS.map(url => {
    const c = mqtt.connect(url, OPTS);
    c.on('connect', () => c.subscribe(`${topic(code)}/up`, { qos: 1 }, err => {
      if (!err && !ready) { ready = true; onReady(); }
    }));
    c.on('message', (_, buf) => {
      const d = parse(buf);
      if (d?.from && d.m) { via.set(d.from, c); onMessage(d.from, d.m); }
    });
    return c;
  });
  return {
    to: (id, m) => via.get(id)?.publish(`${topic(code)}/down/${id}`, JSON.stringify(m), { qos: 1 }),
    close: () => clients.forEach(c => c.end())
  };
}

/* A guest tries the brokers in turn until the host answers. */
function guestNet(code, id, onConnect, onMessage) {
  let c, n = 0, heard = false, timer;
  const open = () => {
    c = mqtt.connect(BROKERS[n % BROKERS.length], OPTS);
    c.on('connect', () => c.subscribe(`${topic(code)}/down/${id}`, { qos: 1 }, err => !err && onConnect()));
    c.on('message', (_, buf) => {
      const m = parse(buf);
      if (m) { heard = true; clearTimeout(timer); onMessage(m); }
    });
    timer = setTimeout(() => { if (!heard) { c.end(true); n++; open(); } }, 6000);
  };
  open();
  return {
    send: m => c.publish(`${topic(code)}/up`, JSON.stringify({ from: id, m }), { qos: 1 }),
    close: () => { clearTimeout(timer); c.end(); }
  };
}

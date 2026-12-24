/* Network settings.
   STUN alone fails on many mobile, school and office networks. For those, add a TURN server:
   create a free account with a TURN provider (e.g. Metered Open Relay) and paste its entries here, like:
   { urls: 'turn:HOST:443', username: 'USER', credential: 'PASSWORD' }
   These values are public once the site is online. */
window.TURN_SERVERS = [];

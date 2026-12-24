# Qwixx Online

A static, peer-to-peer Qwixx game for 2 to 5 players: online rooms, AI bots, or pass & play.

## Project structure
```
qwixx/
├── index.html
├── css/style.css
├── js/app.js
├── js/net.js       (online play)
├── .nojekyll
└── README.md
```

## Deploy on GitHub Pages
1. Unzip, then create a public GitHub repository.
2. **Add file > Upload files**: drag the *contents* of the `qwixx` folder (including `css` and `js`) and commit. `index.html` must be at the root.
3. **Settings > Pages > Deploy from a branch**, choose `main` and `/ (root)`, then Save.

## Notes
- Online play relays messages through free public MQTT brokers (EMQX and HiveMQ). No account needed, but no uptime guarantee. Messages are not private: do not use personal nicknames.
- A very strict network may block WebSocket ports 8084 and 8884: try mobile data.
- The host must keep the page open. A silent guest is replaced by a bot after 60 seconds and gets the seat back on return.
- House rule: the game ends on the 5th Missed Throw (official rules: 4th) or 2 locked rows.
- Qwixx is a game by Steffen Benndorf. This is an unofficial fan project.

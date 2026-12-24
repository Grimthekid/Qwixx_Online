# Qwixx Online

A static, peer-to-peer Qwixx game for 2 to 5 players: online rooms, AI bots, or pass & play.

## Project structure
```
qwixx/
├── index.html
├── css/style.css
├── js/app.js
├── js/config.js    (network settings)
├── .nojekyll
└── README.md
```

## Deploy on GitHub Pages
1. Unzip, then create a public GitHub repository.
2. **Add file > Upload files**: drag the *contents* of the `qwixx` folder (including `css` and `js`) and commit. `index.html` must be at the root.
3. **Settings > Pages > Deploy from a branch**, choose `main` and `/ (root)`, then Save.

## Cannot join a room?
- Keep the host tab open and visible.
- Try both devices on the same Wi-Fi. If that works but mobile data does not, you need a TURN server.
- Add TURN credentials in `js/config.js`. PeerJS no longer provides a free relay.

## Notes
- Online play uses PeerJS (loaded from unpkg) and its free public signaling server.
- Some strict corporate or mobile networks block WebRTC because no TURN relay is configured.
- The host must keep the tab open. If a guest disconnects, a bot takes over their sheet.
- Qwixx is a game by Steffen Benndorf. This is an unofficial fan project.

# Qwixx Online

A static, peer-to-peer Qwixx game for 2 to 5 players: online rooms, AI bots, or pass & play.

## Deploy on GitHub Pages
1. Create a new public repository on GitHub.
2. Choose **Add file > Upload files** and drop `index.html`, `style.css`, `app.js` and `README.md` at the root. Commit.
3. Open **Settings > Pages**. Under **Build and deployment**, pick **Deploy from a branch**, then `main` and `/ (root)`. Save.
4. After a minute or two, your game is live at `https://<username>.github.io/<repository>/`.

## Notes
- Online play uses PeerJS (loaded from unpkg) and its free public signaling server.
- Some strict corporate or mobile networks block WebRTC because no TURN relay is configured.
- The host must keep the tab open. If a guest disconnects, a bot takes over their sheet.
- Qwixx is a game by Steffen Benndorf. This is an unofficial fan project.

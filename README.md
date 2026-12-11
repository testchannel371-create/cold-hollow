# Cold Hollow

A co-op multiplayer horror game for 1 to 6 players. It's built with three.js in the browser and a Node.js server.

Your group is holed up in a log cabin in a dark, snowed-in forest. Overnight, something stripped your car and dragged the **car keys, gas can, battery and spark plugs** off into the trees. Follow the trails out to the landmarks, carry the parts back to the car on the logging road, start the engine and get out before the cabin's fire dies.

The tall pale thing in the woods **only moves when nobody is looking at it.**

## Running it

You need [Node.js](https://nodejs.org) 18 or newer.

```
npm install
npm start
```

Then open http://localhost:3000. The server prints the addresses it's listening on.

When the page first opens it shows "Carving the dark..." for a few seconds while it builds the character models; that happens once per page load.

### Put it on a website (play online with friends)

The game needs a small Node.js server for multiplayer, so a static host such as GitHub Pages or Netlify will **not** work. A free Node host like [Render](https://render.com) works well:

1. Make a free account on [GitHub](https://github.com), create a new repository, and upload everything in this folder (unzip first, then drag the files into GitHub's "Add file > Upload files" page). Don't upload `node_modules`.
2. Make a free account on [Render](https://render.com) and choose **New > Blueprint**. Pick your repository: Render reads `render.yaml` and sets everything up. (Or choose **New > Web Service**, pick the repository, and set Build command `npm install`, Start command `npm start`, Instance type Free.)
3. When it says "Live", open the `https://...onrender.com` address it gives you. Send that link to your friend, create a lobby, and tell them the 4-digit code.

On the free plan the server falls asleep after about 15 minutes with nobody playing; the next visit wakes it up in about a minute. [Railway](https://railway.app) also works the same way: deploy from your GitHub repository, then create a public domain under Settings > Networking.

### Lobbies

Enter a name and press **Create lobby**. You get a 4-digit code; friends type it in and press **Join**. Each lobby holds up to 6 players, and the night starts when everyone in it is ready. After a round, everyone goes back to the same lobby. A lobby disappears once everyone has left. Lots of lobbies can run on one server at the same time.

### Playing with friends

- **Same Wi-Fi or LAN:** friends open the "On your network" address the server prints, for example `http://192.168.1.81:3000`. If they can't connect, allow Node.js through Windows Firewall on private networks.
- **Over the internet:** either forward port 3000 on your router, or run a tunnel such as `cloudflared tunnel --url http://localhost:3000` or `ngrok http 3000` and share the URL it gives you. WebSockets work through both.

To use a different port, set the `PORT` environment variable (`$env:PORT=8080; npm start` in PowerShell).

## Controls

| Key | Action |
| --- | --- |
| WASD / arrows | Move |
| Shift | Run (uses breath) |
| Mouse | Look (click the game to capture the mouse) |
| F | Flashlight on/off (the battery drains) |
| E | Pick up / install parts / start the engine |
| M | Map: landmarks, cabin, car, teammates; a yellow arrow marks every place a car part is still lying |
| T or Enter | Chat (dead players can only talk to other dead players) |
| Click (when dead) | Spectate the next survivor |
| Esc | Menu: Resume, Settings, Leave |

If your browser won't capture the mouse, hold the left button and drag to look.

**Settings** (from the title screen, the lobby or the Esc menu): mouse sensitivity, brightness, volume, graphics quality, and an optional retro pixel look. Graphics quality sets resolution, anti-aliasing (none / 2x / 4x), glow, and moonlight tree shadows (High only). If the game stutters on a slower computer, try Medium or Low.

## How the night works

- **It only moves when nobody is looking.** The server checks every living player's view 20 times a second. If even one of you has it on screen with a clear line of sight, it is completely frozen: no steps, no twitches, no breathing. The team list shows who has eyes on it. The moment nobody is looking, it creeps in and circles round behind you. Its footsteps crunching in the snow are your warning.
- **Watch each other's backs.** It prefers to hunt whoever has wandered furthest from the group.
- **Listen.** When it's close you can hear it breathing. It sometimes leans out from behind a dead tree to watch you, its eyes catching your flashlight, and late in the night it knocks on the cabin walls.
- **The cabin is your safe house** while its fireplace burns: the creature won't come near, though it may stand outside a window watching you. The wood runs out after about 9 minutes. After that it can walk in through the door.
- **Finding your way:** the compass bar at the top shows the landmarks, the cabin, the car and your teammates; face a marker to see its name and distance. Trampled trails with orange reflector posts lead from the cabin to every landmark and to the car.
- **Read the snow.** Everyone leaves boot prints, and the creature leaves long clawed prints wherever it has walked. A fresh line of them leading toward the cabin is a bad sign.
- **It gets bolder** as the night goes on and as you install parts.
- **The engine takes 7 seconds to turn over**, and the noise draws it in. Everyone within a few meters of the car when it starts escapes. Anyone else is left behind.
- Spare **flashlight batteries** are scattered around camp, the landmarks and the woods.
- **Every round is a different map.** The cabin is always in the middle, but the forest around it is newly generated each night and is one of six kinds (never the same kind twice in a row): *Pine Hollow*, *Birchwood*, *Blackpine Thicket* (dense and foggy), *Frozen Marsh* (flat, with ponds and two creeks), *Wolf Ridge* (steep hills and boulders) and *The Burn* (charred dead trees). The eight landmarks (an abandoned camp, a graveyard, a ranger shed, a hunting stand, a frozen lake, a wrecked truck, a radio tower and a stone circle) move every round, and the parts end up at different ones.

## Project layout

```
server.js            HTTP static server + WebSocket hookup
server/rooms.js      Lobbies with 4-digit codes: create, join, leave
server/game.js       One lobby's game: items, creature AI, win/lose
public/shared/       Code shared by server and browser
  constants.js       Tuning values (speeds, ranges, fire duration, grace period...)
  world.js           Seeded forest generation (cabin, trails, creek, props), terrain, collisions, line of sight
public/js/
  main.js            Client: menus, networking, player controller, spectating, jumpscare, game loop
  characters.js      The campers, the creature and your gloved hand: sculpted, skinned and animated
  sdf.js             The sculpting tool behind them: soft shapes melted into one seamless mesh,
                     shaded with baked occlusion and bound to a skeleton
  footprints.js      Boot prints and clawed prints left in the snow
  models.js          Procedural models (forest, ground, cabin, car, landmarks, items)
  textures.js        Procedurally painted textures (snow, bark, wood, stone, skin, fabric, knit, prints)
  render.js          Lighting, shadows, bloom, colour grade, optional retro mode
  audio.js           All sound effects, synthesised with WebAudio (no audio files)
  ui.js              HUD, compass, chat, lobby list, intro and end screens
```

Most balance knobs are in `public/shared/constants.js` and in `updateMonster()` in `server/game.js`.

# VOLTLINE: Moto Brawl

An original 3D motorcycle combat racer for the browser. Ride a sport bike through a city, along a coast with beaches, over a mountain pass and through forest. Fight rival riders with a club and kicks, dodge traffic, and grab nitro canisters for boost. Three laps against seven rivals.

Plain HTML and JavaScript with [three.js](https://threejs.org) for 3D, loaded from the jsDelivr CDN, so the page needs an internet connection. No build step. Bikes, riders, cars and scenery are all built in code. Music and sound are generated live with Web Audio.

The earlier 2D version is kept in `classic/`.

## Controls

| Key | Action |
|---|---|
| ↑ / W | Throttle |
| ↓ / S | Brake |
| ← → / A D | Steer and lean |
| J / Z | Club left |
| K / X | Club right |
| Q | Kick left |
| E | Kick right |
| Shift or Space (with throttle) | Nitro boost |
| M | Music on/off |
| Enter | Start / ride again |

## Run it locally

```bash
cd Voltline && python3 -m http.server 8092
```

Then open http://localhost:8092

## Host it on GitHub Pages

1. Create a new public repository on GitHub, for example `voltline`.
2. Push these files (`index.html`, `main.js`, `audio.js`, and `classic/` if you want it) to the `main` branch.
3. In the repository go to Settings → Pages, set Source to "Deploy from a branch", branch `main`, folder `/ (root)`, and save.
4. After a minute the game is live at `https://<your-username>.github.io/voltline/`.

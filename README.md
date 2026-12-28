# SpaceShooter

A browser-playable arcade space shooter built with **HTML5 Canvas + JavaScript** (ported from the original Python/Pygame version in [main.py](main.py)).

## Features
- **10-Level Cosmic Journey:** Travel from *Earth Orbit* through *Lunar Frontier*, *Asteroid Belt*, *Crimson Expanse*, *Gas Giant Rings*, *Cobalt Nebula*, *Solar Corona*, *Violet Rift*, *Binary System*, and the *Galactic Core* with parallax stars, drifting planets, and hyperspace warp jumps.
- **High-Res Backgrounds:** Choose between *Nebula Blue*, *Cosmic Violet*, *Starfield*, and *Classic* on the launch screen.

## Controls
- **Move:** Arrow Keys or `WASD` (or drag anywhere on screen on touch devices)
- **Shoot:** `Space` (auto-fires while dragging on touch)
- **Mute / Unmute:** `M` (or the top-right Sound button)
- **Game Over:** `Space` to play again, `Escape` for the Top 10 Leaderboard

## Run Locally in a Browser
```bash
python3 -m http.server 8000
```
Then open `http://localhost:8000` in your browser.

## Free Public Hosting (GitHub Pages — $0/month)
This repository includes [.github/workflows/deploy.yml](.github/workflows/deploy.yml) which automatically publishes the game to GitHub Pages on every push to `main`.

To enable it once on GitHub:
1. Open **Settings** → **Pages** in this repository.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Push to `main` (or trigger the workflow manually from the **Actions** tab).

Your public URL will be:
`https://sameer-mann.github.io/SpaceShooter/`

## High Scores
The Top 10 leaderboard starts seeded with the historical scores from [scores.json](scores.json) (exported from the original `scores` file) and saves new high scores locally in your browser (`localStorage`).

## Credits
Sprites and audio assets are from UnLuckY Studio (`assets/Read Me.txt`).

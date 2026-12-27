# SpaceShooter

A browser-playable arcade space shooter built with **HTML5 Canvas + JavaScript** (ported from the original Python/Pygame version in [main.py](main.py)).

## Controls
- **Move:** Arrow Keys or `WASD` (touch D-pad on mobile)
- **Shoot:** `Space` (or `FIRE` button on mobile)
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

# Twistie

Twistie is a daily sliding-tile puzzle that you play right inside a Reddit post. Think of it as a flat Rubik's cube: you slide rows and columns of coloured tiles around to make the patterns you're asked for, in as few swipes as you can.

Everyone gets the same puzzle each day, so you can compare scores with the rest of the community.

## How to play

1. **Swipe rows and columns.** Drag a row left or right, or a column up or down. A tile pushed off one edge wraps around to the other side.
2. **Match the 3 targets.** Three target patterns are shown below the grid. Make each one on the board, in any order. Once all three are matched, the puzzle is solved.
3. **Use as few swipes as you can.** Your score is the number of swipes it took, and lower is better. You can **Undo** a swipe or **Restart** the puzzle at any time, and the **?** button shows the rules again.

### Modes

- **Standard**: a 4×4 grid with one fewer colour. A good daily warm-up.
- **Challenge**: a 5×5 grid using every colour. Harder, for players who want more.

### Daily puzzle and leaderboard

A new puzzle for each mode arrives every day at midnight UTC. After you solve it, your score goes on that day's leaderboard for the mode. The leaderboard shows how many players finished with each swipe count, the top players, and your own rank. Only your best score of the day counts.

## Development

Built with [Devvit Web](https://developers.reddit.com/), Vite, TypeScript and Hono, with Redis for the leaderboard.

- `npm run dev:local`: run the game in a local browser with Vite, no Reddit needed.
- `npm run dev`: playtest the app live on a test subreddit (`devvit playtest`).
- `npm run deploy`: type-check, lint and upload a new version.
- `npm run login`: log the CLI in to your Reddit account.

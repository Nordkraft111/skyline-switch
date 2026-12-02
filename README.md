# Skyline Switch

Two people share one keyboard and run a switchyard for 45 seconds. One directs the line, the other selects the gate. Follow the destination on each incoming packet before it crosses your switch.

## Play

Open `Skyline Switch.html` in a modern browser. It is a self-contained file and works offline. Choose a course and select **Start run**. Player 1 presses **A** to switch North or South. Player 2 presses **L** to switch Upper or Lower. Both controls also work with touch. Either player can handle both switches for a solo run.

Letters show the required destination. The highlighted switch indicates the next change. Each packet locks the line at switch 1 and the gate at switch 2. Deliveries score 100 points, with an increasing streak bonus capped at another 100 points for each delivery. A missed delivery resets the streak. Course records are stored on this browser and device when storage is available. Sound is optional. To stop a round, select **Pause** or press **Escape** within the game. Pausing also provides **End and reset**.

## Build and test

JavaScript, HTML and CSS. The game itself requires no dependencies or accounts.

```sh
node bundle.mjs
node --test engine.test.mjs
```

The browser test and demo capture scripts additionally require Playwright and Chrome. The capture script also requires FFmpeg. Set `CHROME_BIN` or `FFMPEG` as needed on a different system. For development, serve this directory over local HTTP and open `index.html`. Use the generated standalone HTML for a file-based test.

```sh
node --test browser.test.cjs
node capture-demo.cjs
```

In the video, the browser receives scripted controls. It demonstrates the game loop, including a shortened view of the later part of the round. The perfect score in the video is a scripted run, not a result from a playtest with people.

## Development note

This is the initial prototype. It was developed with Codex, reviewed with Perplexity and inspected in WebStorm.

# usage-pace

A Claude Code mod that shows how fast you are approaching your Claude usage limits, for both the 5-hour session window and the weekly window, in a band above the prompt.

Each bar compares the share of the limit you have used with how much of the window has gone by, and forecasts where you will be at the reset if you keep your current pace:

- **Red**, stretching forward from your usage: you are using it up faster than it refills, and will hit the limit before the reset ("Limit in 1h 20m").
- **Orange only**: you will land at 85–100% right as it resets ("Just in time").
- **Green**, running back from the bar's end: usage is too low, and that share of the window will go unused.

In the desktop app, VS Code and on mobile the bars are thin rounded bars that move smoothly: between readings they follow your average pace (or your recent pace while Claude is working), and they glide to each new reading. In the terminal they are drawn with characters.

When the weekly bar has no green part (you are at or ahead of the weekly refill pace), the mod tells the agent once to pause its work and report where it stopped. Tell it to continue and it will.

The figures come from Claude Code itself and only appear on a Claude subscription, after the first reply in a session.

## Install

At the prompt of a terminal Claude Code session:

```
/plugin install usage-pace --marketplace Exon833/claude-usage-pace
```

Answer `y` to add the marketplace, then pick a scope (user installs it for every session).

From a shell:

```bash
claude plugin install usage-pace --marketplace Exon833/claude-usage-pace
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `Exon833/claude-usage-pace`, then Add plugin.

## Tuning

- `TIGHT` in `hooks/pace.ts` sets where "just in time" starts (85% forecast at reset).
- `GLIDE_MS` sets how long a bar takes to glide to a new reading.

Run the tests with `claude plugin test .`.

## License

MIT, see [LICENSE](LICENSE).

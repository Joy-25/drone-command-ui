# drone-command-ui (web project)

- Stack: Vite + plain HTML/CSS/JavaScript, npm. Add a framework (React, Svelte...) only when asked.
- Run: `npm run dev` (http://localhost:5174). In the Claude desktop app, the preview pane uses `.claude/launch.json` ("dev").
- Check changes in the browser preview (or Playwright via the webapp-testing skill) before calling them done; `npm run build` must pass.
- Git is local only for now (no remote). Commit small steps; add a GitHub remote later with `gh repo create`.

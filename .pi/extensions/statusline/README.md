# Status Line Extension

Displays a real-time status footer in the Pi TUI showing:

- Model name and full working directory, with `~` standing for your home directory
- Skills and extensions count
- Remaining context as Zelda-style hearts, alongside the percentage used and token count

## Display Format

```
Penny here, running on 🦉 <model> in 🗺️ ~/demo, wielding: 🏹 3 Skills, 🪃 3 Extensions, and 🎶 2 Prompts
🏹 Skills: skill1, skill2, skill3
🧚 Agents: agent1, agent2
🪃 Extensions: extension1, extension2, extension3
🎶 Prompts: prompt1, prompt2
· · · · · · · · · · · · · · · · · · · · · · · · · ·
Context: ❤️ ❤️ ❤️ ❤️ ❤️ ❤️ ❤️ ·  ·  ·  ·  ·  ·  ·  ·  ·  ·  ·  ·  ·  67% (134K/200K)    ✨ Effort: off
```

## Features

### Context Hearts

- Twenty red hearts sit inline after `Context:`, with a space between them and no added background. The footer uses larger emoji hearts when they fit and bold text hearts otherwise.
- Every 5% of context used replaces one whole heart with a dot, starting from the right. Hearts refill when reported usage drops.
- If the meter and token counts don't fit together, the footer shows only the numeric readout instead of wrapping.

### Skills & Extensions Discovery

- Scans `.pi/skills` for skills
- Scans `.pi/extensions` for extensions
- Caches results on session start

## Events

| Event           | Action                                    |
| --------------- | ----------------------------------------- |
| `session_start` | Discover skills/extensions, render footer |

## Configuration

Set the DA_NAME environment variable to customize the assistant name:

```bash
# In .env
DA_NAME=Penny
```

## Testing

```bash
cd .pi/extensions/statusline
bun install
bun test
```

## Architecture

```
session_start
     │
     ▼
┌──────────────────┐
│ Discover Skills  │
│ Discover Exts    │
└────────┬─────────┘
         │
         ▼
┌──────────────────┐
│ Set Footer       │
│ Render Function  │
└────────┬─────────┘
         │
         ▼
┌──────────────────┐
│ Subscribe to     │
│ context changes   │
└────────┬─────────┘
         │
         ▼
    Re-render on
    message updates
```

## Color Scheme (Atom One Dark)

| Element           | Color                     |
| ----------------- | ------------------------- |
| DA Name           | Purple (198, 120, 221)    |
| Model             | Orange (209, 154, 102)    |
| Directory path    | Active theme accent color |
| Directory icon    | Cyan (86, 182, 194)       |
| Skills/Extensions | Dark Blue (85, 155, 210)  |
| Context hearts    | Red hearts, no outline    |
| Context readout   | Active theme text color   |

## Footer Rendering

The footer is rendered via `ctx.ui.setFooter()` which provides:

- TUI component library
- Theme colors
- Context usage data from `ctx.getContextUsage()`

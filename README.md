# Council

Put your other coding agents beside Claude. Council is a mod for [Claude Code](https://code.claude.com): it finds the agent CLIs you already have, gives each one a chat next to Claude, and lets them answer you, Claude and each other.

![Picking GPT, Gemini and OpenCode, asking all three one question, then having two of them debate](assets/demo.gif)

*Drawn from the mod's own screens with a made-up chat.*

## Install

In Claude Code:

```
/plugin install council --marketplace marshadr35/council
```

Then type `/council` and tick who's in. There are no keys to paste: each agent runs through its own CLI, on the account you signed in to there.

## Who can join

| Agent | CLI | Tested with the real program |
| --- | --- | --- |
| GPT | [Codex](https://github.com/openai/codex) | yes |
| Gemini | agy (Antigravity) | yes |
| CommandCode | `command-code` | yes |
| OpenCode | [opencode](https://opencode.ai) 2 | yes (version 1 from its docs only) |
| Kilo | `@kilocode/cli` | yes, with a stand-in model |
| Qwen Code | `@qwen-code/qwen-code` | yes, with a stand-in model |
| Muse Code | [muse](https://dev.meta.ai/docs/muse-code) | yes, with its built-in test model |
| Copilot | `@github/copilot` | yes, with a stand-in model |

A stand-in model means the real CLI ran, but not on a signed-in account.

Any three at a time, plus Claude.

## What you can do

- **Ask everyone at once**, or one at a time. Each agent keeps its own conversation, model and history.
- **`/debate`**: two agents answer each other.
- **`→ Claude`** hands a reply to Claude. **check Claude's answer** has the others look over what Claude just said.
- **`/auto`**: Claude works with an agent by itself, round after round, until the goal is met or you stop it.
- **`/roundtable`**: everyone answers, reads the rest, and revises. Claude writes it up.
- **`/helper`**: GPT or Gemini does a job on a separate copy of your project (a git worktree), for you to look over before it's merged.
- Claude can ask them too, when you tell it to get a second opinion.

`/council triminal` opens two agents, `/council quadriminal` three. `/council gpt opencode` picks by name.

## Before you use it

- **It uses your own accounts.** Every question counts toward that agent's plan or bill.
- **What you send leaves your computer**, to that agent's provider, as when you use its CLI yourself. What you type, and any file the agent opens, goes as it is. Only in what the mod adds itself (Claude's answers, recent chat, code changes to review) does it try to hide things that look like keys, so keep secrets out.
- **Chats are read-only.** Each agent is started in its CLI's read-only mode. Council asks for that mode; the CLI enforces it. An agent may still keep notes in its own settings folder, as Qwen does.
- **CommandCode in `/auto` is the exception.** It can edit files and run commands, after you approve a folder. That folder is where it works, not a fence: a command it runs can reach anything you can.
- **Helpers can write too.** They work in a git worktree of their own; how strictly they're kept inside it is up to their CLI.

## Windows, macOS, Linux

Built and used on Windows. On macOS and Linux it's checked on GitHub's machines: every agent is found and started, chats are asked and continued, and the pane is driven in a real terminal, Stop included, all with stand-in models. Gemini and CommandCode go only as far as asking you to sign in there. Automatic rounds, helpers and the desktop app haven't been tried on either. If something breaks, please [open an issue](https://github.com/marshadr35/council/issues).

Codex's model list and plan limits need `node` on macOS and Linux.

## Working on it

```
claude --plugin-dir .
claude plugin test .
```

`ci/` runs the real CLIs against stand-in models, as GitHub does on every push.

MIT licence.

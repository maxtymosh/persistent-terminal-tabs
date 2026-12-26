# Persistent Terminal Tabs

Keep your Claude and Codex terminal chats organized, then reopen VS Code and pick up where you left off.

When you run several AI chats in terminals, you end up with a row of tabs that all look alike. You arrange them by project, close VS Code, and have to work out which chat belongs where when you come back.

Persistent Terminal Tabs (PTT) gives those chats a saved home inside VS Code. Name them, group them by project, and keep their order. On macOS and Linux, tmux keeps the sessions running when you close a terminal, reload the window, or quit VS Code. Open VS Code again and PTT reconnects to those sessions in their saved groups.

Free and open source, under the MIT license. Works with Claude Code, OpenAI Codex, Grok, and Antigravity terminal sessions.

## What it does

- **Keeps your arrangement.** Groups, chat names, order, and project folders are saved per workspace.
- **Keeps chats available across reloads.** With tmux, reopening a chat reconnects to its running terminal session.
- **Starts chats in the right folder.** Choose a project folder once for a group; new chats inherit it.
- **Lets you close a tab without removing it.** Click it in the sidebar when you want to return. Use Drop when you want to remove it.
- **Helps you find an old conversation.** Generate an optional AI title and recap, then search recaps across current and dropped chats.
- **Frees memory from idle chats.** Let chats fall asleep after the idle time you choose, or suspend one yourself. The tab stays, and a click continues the same conversation.

## Install

1. [Download the latest release](https://github.com/maxtymosh/persistent-terminal-tabs/releases/latest).
2. Download its `persistent-terminal-tabs-1.8.1.vsix` asset.
3. In VS Code, open the Command Palette → **Extensions: Install from VSIX** and select that file.
4. Run **Developer: Reload Window** after saving your work.

Or use the VS Code CLI:

```sh
code --install-extension persistent-terminal-tabs-1.8.1.vsix
```

The release also includes a ZIP with the extension and an [AI installation prompt](install-prompt.md) that you can give to a coding assistant with access to your computer. No source build is required.

Marketplace publication is pending. For now, install the VSIX from GitHub. VSIX updates are installed manually.

### Requirements

- Desktop VS Code 1.85 or newer.
- The agent CLI you use, installed and signed in on your computer: `claude`, `codex`, `grok`, or `agy`.
- **macOS/Linux:** tmux for keeping live sessions running outside VS Code. On macOS with Homebrew, install it with `brew install tmux`.
- **Windows:** saved groups and tabs with plain terminals; live tmux reattachment is unavailable in native Windows. WSL and remote extension hosts are not verified here.

PTT works with terminal-based agents. ChatGPT conversations in a browser and chats in VS Code's built-in chat panel are outside its scope.

## Start using it

1. On a new install, **Persistent Terminal Tabs: Sessions** opens beside the terminals inside the **Terminal** panel. Press **Cmd+Alt+T** on macOS / **Ctrl+Alt+T** on Windows/Linux to focus it wherever you dock it. Existing users keep their saved layout; **Persistent Terminal Tabs: Dock Beside Terminal** in the Command Palette places it beside the terminals on request.
2. Click **Add Group**, then choose your project folder.
3. Click the group's **+** to create a chat. A new tmux chat opens a shell; type `claude`, `codex`, `grok`, or `agy` to start your agent.
4. Rename chats and drag them into the order or group you want. Click a group to open its chats. Use **Combine Group into Split View** to share one terminal tab, or **Uncombine Group into Separate Tabs** beside it to return to individual tabs. Both actions are also in the group's right-click menu. Uncombine keeps running terminals alive and leaves closed chats closed; new and reopened chats keep the separate layout until you Combine again.
5. Close and reopen VS Code. Your saved chats are still in the sidebar. Click one to return to it.

## Restore previous tabs

After a restart, a **purple warning triangle** marks a tab that was open when its tmux session stopped. Click it to reopen one chat. Use **Restore Previous Tabs** in the Sessions toolbar or run **Persistent Terminal Tabs: Restore Previous Tabs** from the Command Palette to reopen the set together. PTT reconnects to surviving sessions and starts missing ones from available history. It leaves open terminals alone and asks before opening more than 12 chats.

Older Codex chats can be stored as compressed history. PTT verifies the original conversation ID directly in the archive on VS Code builds with Node Zstandard support. The archive stays in place. If two profiles contain the same ID, PTT needs its saved profile to choose between them.

To resume work after a crash, choose **Restore and Continue Previous Chats** (play button) instead. Each Claude or Codex chat with verified history that stopped before its work was done gets a message asking it to check the last request, continue, and stop if it needs your approval or has already finished. This can start new model turns and tool calls. Check the conversations for the actual outcome. Chats that had finished sleep instead, and a click wakes them. A chat with a command, a helper agent or a reminder still active when it stopped counts as unfinished.

At most six chats work at the same time, because every working agent needs memory. The others keep the purple triangle and follow by themselves as these finish. A chat that pauses at its usage limit keeps its place, because it goes on by itself. When chats work for long, PTT adds one more every 20 minutes. Click a waiting chat to open it right away, without a message. Change the number in `terminalTabs.continueAtOnce`. If you close or reload the window before every chat had its turn, choose the action again.

Use this action **before** opening the tabs. Live sessions only reconnect, even when idle. Ordinary restore, single clicks and automatic startup send no messages. Codex accepts the standard `resume {id}` template and `resume {id} --no-daemon`. Other templates and providers reopen without a prompt.

PTT remembers open tabs separately for each workspace. Closing a terminal yourself, choosing Suspend or dropping a tab removes it from that set. **Open All** still opens every saved tab. PTT starts tracking when you open a tab or it recognizes a running terminal after upgrade. It cannot reconstruct a session lost before tracking began.

With automatic startup enabled and at most eight saved chats by default, PTT can reopen the previous set automatically when it can verify terminal clients. Older workspaces without a recorded set keep their original startup behavior. Larger workspaces wait for you to choose what to open.

### Recover automatically after a restart

Set `terminalTabs.recoveryCommand` to your own shell command, and PTT runs it once after startup when tabs that were open have lost their sessions. Use it to bring chats back your own way, for example unfinished work first. PTT connects each chat as soon as it is running again, also long after the command has ended. To show a tab as sleeping, print its full ID, alone on its line. The gray moon appears right away. Tab IDs are in the workspace files under `~/.terminal-tabs/workspaces/`. Other missing tabs keep the purple triangle. The command continues if you close the window.

In a split group, a chat that comes back later opens in its own terminal tab. **Combine Group into Split View** puts all chats of the group side by side and also wakes the sleeping ones. A project cannot set it: VS Code reads this setting only from your user settings.

## Let idle chats sleep

Every running agent uses memory, even with nothing to do. Set `terminalTabs.autoSleepMinutes` to `60`, for example, and PTT puts a Claude or Codex chat to sleep after an idle hour. The tab stays, marked with a gray moon. Click it to continue the same conversation. Programs that ran inside the chat do not come back.

A chat stays awake while it or one of its helper agents works, waits for your answer, holds text you have not sent, runs a command in the background or has a reminder set. A turn that stopped on an error, such as a usage limit, counts as unfinished work. The selected chat stays awake too, and so does its split group while you use the window. When PTT cannot tell, it leaves the chat awake. Choose **Keep Awake On/Off** in a chat's menu to exclude it. **Put Idle Chats to Sleep Now** in the Sessions menu skips the wait.

Automatic sleep is off until you set the minutes. It needs tmux and has been tested on macOS. Elsewhere, a chat stays awake if PTT cannot read its state.

## What survives closing VS Code?

| What happens | What PTT restores |
| --- | --- |
| Close a terminal, reload, or quit VS Code with tmux enabled | Saved groups and tabs, with reattachment to sessions that are still running |
| Restart the computer, or a session's process stops | Saved groups and tabs; a recognized agent conversation resumes through its CLI when its saved history is available |
| Use plain terminals without tmux | Saved groups and tabs; the live process does not survive closing VS Code |

A reboot ends running processes. Resuming a conversation depends on the agent's saved history and resume support; arbitrary shell programs cannot be restored from a chat transcript.

By default, a closed tmux chat stays running. PTT may suspend a closed, idle, resumable session after 12 hours to free memory. Set `terminalTabs.autoSuspendHours` to `0` to disable that behavior. PTT leaves a chat alone that works, waits for you, still runs a command or a helper agent, has a reminder set or is marked **Keep Awake**. Manual Suspend also ends the process; Drop removes the saved tab and ends its tmux session.

## Useful settings

| Setting | Purpose |
| --- | --- |
| `terminalTabs.useTmux` | Enable live session persistence where tmux is available |
| `terminalTabs.defaultAgent` | Choose the agent for New Chat |
| `terminalTabs.openOnStartup` / `autoOpenLimit` | Control automatic reopening |
| `terminalTabs.closeToDrop` | Default `false`: closing keeps a tab; Drop removes it |
| `terminalTabs.suspendOnClose` | Default `false`: closing detaches instead of ending the tmux session |
| `terminalTabs.autoSuspendHours` | Idle suspension threshold for closed chats; `0` disables it |
| `terminalTabs.autoSleepMinutes` | Default `0`, off: put open or closed chats to sleep after this many idle minutes |
| `terminalTabs.recoveryCommand` | Your own command to bring chats back after a restart |
| `terminalTabs.continueAtOnce` | Default `6`: how many chats may work at once while Restore and Continue brings them back; `0` starts all of them |
| `terminalTabs.projectSearchRoots` | Additional folders for the project picker |
| `terminalTabs.autoRecapOnOpen` | Refresh AI recaps when conversations grow |

| Icon | Session state |
| --- | --- |
| Gray moon | Sleeping. PTT suspended the session. Click to wake it from available history without sending a prompt. |
| Purple warning triangle | Interrupted. The tab was open and tmux is gone. Click to reopen or use the restore commands above. |
| Empty circle | Closed or unused. PTT has no record of an interruption or suspension. |
| Yellow dot | Detached. tmux is still running in the background. Click to reconnect. |
| Green dot | Attached to a terminal. |
| Blue dot | The agent reports active work. |
| Bell | Waiting for your input. Green means attached and yellow means detached. |
| Filled gray circle | Work status is unknown. Hover to check attachment. |

Sleeping tabs stay asleep during both restore commands. Chats you suspended before version 1.7.0 keep the empty circle. Status refreshes every eight seconds by default.

One status engine supports Claude and Codex natively, Gemini CLI through its dynamic title plus registration, while Grok currently stays unknown because its native cancellation signals failed verification. Any other terminal application—including a client using local models—can report the same states through the shared bridge. Unsupported apps remain unknown; CPU usage and screen changes are never treated as proof of work. See [agent status setup and integration](docs/agent-status.md).

Layout and project history are stored locally under `~/.terminal-tabs/`. AI recaps use your existing agent CLI login and may consume usage or credits on your account. Set `terminalTabs.autoRecapOnOpen` to `false` to disable automatic recaps. The sparkle action generates a recap on request.

## Develop and contribute

Use Node.js 20 or newer:

```sh
npm ci
npm test
npm run package
```

Press F5 in VS Code to open an Extension Development Host. [Report a bug](https://github.com/maxtymosh/persistent-terminal-tabs/issues) with your OS, VS Code version, agent, and steps to reproduce. Pull requests are welcome.

## License

MIT © Max Tymoshyn. See [LICENSE](LICENSE).

## Development and QA

See [contributing.md](contributing.md) for local checks, exact-source review evidence, required CI and package verification. The [pipeline contract](.claude/ci-cd/ci-cd.md) keeps native VS Code acceptance separate from fixture tests and public publication.

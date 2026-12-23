# Persistent Terminal Tabs 1.6.3

A purple dot marks tabs that were open when tmux stopped. After a reboot, click one to reopen its saved conversation, or choose one of these commands in the Sessions toolbar.

- **Restore Previous Tabs** reopens the set quietly.
- **Restore and Continue Previous Chats** (play button) also asks each stopped Claude or Codex chat with verified history to check what already happened and continue unfinished work. Use this before opening those tabs. It can start model turns and tool calls. PTT waits five seconds between restarts.

Both commands reconnect to surviving sessions without sending them a prompt. Tabs you deliberately closed or suspended stay closed. PTT needs to have seen a tab open before the interruption. It cannot recover a process that died or reconstruct missing conversation history.

This release keeps keyboard focus in the chat where you are typing during recaps and recovery. It also reopens compressed Codex conversations on VS Code builds with Node Zstandard support and preserves the saved profile when histories overlap.

## Install the free extension

Download `persistent-terminal-tabs-1.6.3.vsix`, run **Extensions: Install from VSIX** in desktop VS Code and select the file. To activate an update, run **Developer: Restart Extension Host** when convenient. The ZIP includes the same extension, an installation prompt and SHA-256 checksums.

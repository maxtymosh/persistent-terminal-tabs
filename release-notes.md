# Persistent Terminal Tabs 1.5.9

Fixes ✨ name + recap failing with "No transcript found for this chat" for Claude chats started with an account launcher such as `claude-<name>`, or with `command claude`. Those chats get their own conversation ID, which PTT could not see: ✨ failed, "chat N" tabs never named themselves and a reload could not reopen the chat. PTT now reads the exact conversation from Claude's own record of the running chat and uses it for naming, recaps and reopening.

A tab that held a Codex chat and now runs Claude, or the reverse, shows, recaps and reopens the chat it ran most recently. Manual names and the earlier conversation are kept.

PTT has to see a chat running with this version once before it can match it. Chats that ended earlier are not guessed from their folder or date. Reopened chats start through your default `claude` command, as before.

Validation: 86 automated tests, strict type checking, lint, dependency audit and package verification. In actual VS Code with an isolated profile, home and tmux server, 1.5.8 showed the same error and failed the naming, recap and reopening checks; 1.5.9 passed all seven checks. Claude status dots are unchanged.

Download `persistent-terminal-tabs-1.5.9.vsix`, use **Extensions: Install from VSIX**, then run **Developer: Restart Extension Host**. The `ptt-install-bundle-1.5.9.zip` includes the extension, installation prompt, README, status guide and checksums. Existing saved chats, conversation identities and account sign-ins are preserved.

GitHub VSIX updates are installed manually. Marketplace publication remains pending publisher authentication.

# Persistent Terminal Tabs 1.5.8

Fixes grey indicators for idle Codex chats whose terminal title contains only the project name. PTT checks that title against the live pane's directory while preserving the working spinner, waiting bell and verified foreground-process checks.

Chat naming now tries the same conversation's full read-only history when paginated history has no messages, then checks its exact legacy transcript when needed. Requests beginning with an image attachment keep their accompanying text. Injected project instructions are excluded from the naming prompt.

Validation: 80 automated tests, strict type checking, lint, dependency audit and package verification. Native VS Code checks passed idle, working, waiting, completion and name/recap generation. A live comparison corrected 21 false unknown indicators. The original screenshot's transient empty-history error was not reproduced; recovery paths are covered by controlled tests. Existing broad workload/freezing acceptance remains separate.

Download `persistent-terminal-tabs-1.5.8.vsix`, use **Extensions: Install from VSIX**, then **Developer: Restart Extensions**. The `ptt-install-bundle-1.5.8.zip` includes the extension, installation prompt, README, status guide and checksums. Existing saved chats, conversation identities and account authentication are preserved.

GitHub VSIX updates are installed manually. Marketplace publication remains pending publisher authentication.

# TASK-035 Sleep and interruption icons

Show a gray crescent when PTT puts a chat to sleep, a purple warning triangle when an open tab loses tmux, and an empty circle for a closed or unused row. Keep live session status and yellow detached behavior. Persist sleep across restarts, exclude it from recovery and wake one tab on click without a continuation prompt.

Test the state changes over a saved workspace and in a disposable VS Code profile with isolated tmux. Preserve the user's running workspace, provider settings and chats. Prepare a local build for visual review.

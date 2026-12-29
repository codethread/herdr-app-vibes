# GPT-Live for Herdr

Press **⌘⇧G** in the personal **mac-stats** layout or choose **Toggle GPT-Live drawer** in the command palette. Opening the drawer checks the local voice service. **Talk** starts a paid call and may prompt for microphone access for **Chatter Voice**. **Mute** keeps the session running. **End** stops the call and leaves its transcript visible until the next call or drawer close.

On macOS 14 or later, use the play/pause control on compatible AirPods during a live call. Press once by default to mute your microphone and again to unmute. The drawer shows the change on its next refresh. See [AirPods setup and limitations](https://github.com/codethread/herdr-voice#airpods-mute-control).

## Minimize the drawer

Click **−** or press **⌘⇧G** to hide the drawer. Chatter keeps a live call running, including the microphone, agent access and billing, even if you quit Herdr. Click the GPT-Live indicator above the CPU and memory meters to reconnect, or open the drawer with the shortcut. Reopening a live call does not start a second session.

During a call, the Chatter waveform or microphone icon in the Mac menu bar lets you mute, pause or end it without Herdr. New agent launches still require approval in the drawer. While disconnected from Herdr, Chatter clears the last focused terminal after six seconds.

## Take a break

Click **Pause** and wait for **Paused**. Chatter stops the microphone and playback, cancels pending approvals and waits for OpenAI to confirm the voice connection has closed. The timer and voice charges stop during the break. Work already sent to other agents may continue. You can hide and reopen the paused drawer.

**Resume** starts a new paid session with the same voice and mute setting. Speak to continue. The timer and estimated cost add the connected segments together. Chatter sends the most recent transcript as [text history](https://developers.openai.com/api/docs/guides/live-conversations) with the original speaker roles, up to 24 turns and 6,000 UTF-8 bytes. It keeps one paused conversation in memory. Earlier details, untranscribed speech, audio and pending tool requests do not carry over. Recording storage stays off.

**End** discards the option to resume. You can restart Herdr and reconnect while Chatter is running. Quitting Chatter or restarting the Mac loses the conversation.

## Installation

[Set up Chatter](https://github.com/codethread/herdr-voice#set-up) at `~/dev/chatter`. The drawer uses the local checkout even when you're working in a remote space. It expects the Herdr CLI at `~/.local/bin/hc` and, for launching new agents, `~/.local/bin/codex`.

Vibes contains the [panel and icons](../app/mods/gpt-live), the [drawer block](../examples/drawer.json)
and the [shortcut](../examples/keys.json). The service is separate. Open the drawer
and look for **Ready to talk** without pressing **Talk** for a free check.

## Choose a voice

When idle or after **End**, click the current name above **Talk** to see 13 English voices grouped by accent. **Halo** is the default. Click a name to save it locally. A checkmark marks the selection. Click **▶** to preview any voice without changing the selection or opening the mic. Click **■** to stop. **Done** returns to the transcript.

Previews use the bundled samples through `preview.py`. The drawer waits for playback to stop before switching samples or starting a call. Hiding the drawer cancels playback. **Talk** and **Resume** send the selected lowercase name to Chatter on `/start`.

## Agents and call cost

**Talk** and **Resume** give Terra access to local agents on every call. Voice instructions can message or interrupt existing agents immediately. Chatter can share local agent status and requested terminal text with OpenAI.

Only starting a new Codex agent needs separate approval. Review the exact instructions in the scrollable panel and click **Approve** or **Deny**. Each new agent requires a fresh decision. A changed or expired request cannot use an earlier click.

The header shows the focused local agent, if any. Scroll up to pause transcript following and return to the bottom to resume. New agent instructions scroll separately.

Click the activity line below the call timer to expand recent tool calls and background delegations. The line highlights running or waiting work. The history lists up to 24 items, newest update first, with each outcome, duration and any tool name or target. It scrolls independently of the transcript and stays available after **End**. A new connection to OpenAI clears it. The history excludes prompts, arguments, tool output and reasoning.

After an approved launch succeeds, Herdr focuses the new agent's existing pane or opens its local terminal in a new tab. The drawer stays open. This happens once per launch, so switching away is safe. If the terminal is unavailable after three seconds, Herdr shows a warning.

When Chatter reports a cost, the drawer shows the running USD total beside the duration and retains it after **End**. **Est.** marks an estimate. The optional fields are `cost_usd` and `cost_estimated`.

## Local connection

The drawer uses the local Chatter checkout at `~/dev/chatter`, even in a remote space. It runs `/usr/bin/python3 ~/dev/chatter/drawer.py ensure` and invokes `/usr/bin/curl` on the private Unix socket at `~/dev/chatter/.runtime/drawer.sock`. Alongside the session ID, `/start` sends `voice` and `focused`. After `/pause`, a new `/start` references the paused ID with `resume_from`. Transcript text stays out of command arguments. While connecting or live, the drawer sends `focused` on every 500 ms `/state` heartbeat. It sends an empty string when no local agent has focus. The drawer sends the session ID, request ID and decision to `/approve` only for a pending `spawn_agent` in a live call. Chatter handles all agent tools and credentials. On open, the drawer uses `GET /attach` to recover the live or paused conversation. The sidebar uses `GET /indicator` to read only a status label. Neither request starts a call.

## Tests

From the Vibes root, run `mise x -- node --test tests/gpt-live.test.mjs` with Node 22.7+ for drawer state, the bridge and example configuration. No npm packages are needed.

On macOS with `hc` and `herdr-app` on your path, run `python3 tests/gpt-live-scroll.py` for the native integration check. It opens a temporary Herdr window with an isolated core, mock voice bridge and two disposable sleep processes. It exercises pause and resume, previews, scrolling, activity history, approval handling and terminal focus without a microphone, paid call or real agent. Leave the window size unchanged while the test measures scrolling.

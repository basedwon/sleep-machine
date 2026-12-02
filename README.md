# Sleep Machine

A simple, free, offline bedside clock, alarm and seamless sleep-sound machine.

**[Open Sleep Machine](https://basedwon.github.io/sleep-machine/)** — use the download icon to save the same self-contained HTML file and open it directly in your browser, even without internet access.

## Features

- Green digital 12-hour clock and date on a pure black background.
- Piano, chime and beep alarms, customizable volume, repeat, snooze and remembered preferences.
- A continuous two-minute stereo sleep loop with a five-second compensated crossfade.
- Independent sleep volume up to 200%, with peak soft limiting and automatic alarm ducking.
- Fullscreen, adjustable clock size, and blackout mode for a completely dark display.
- Controls fade away when idle in fullscreen or blackout mode. No accounts, ads, tracking, dependencies or server.

Click the speaker to start the sleep sound. Click the alarm icon to set or edit an alarm. Use the eye icon or **B** to hide/show the clock, **F** for fullscreen, and **+ / −** to resize. Move the pointer to reveal controls; Escape restores the display from blackout. The alarm remains operational in blackout mode.

Keep the computer awake and the browser tab open. Browser audio policies can require a click after reopening, and a local HTML file may have its own storage namespace. Browser suspension, computer sleep, a closed tab or loss of power can prevent alarms. This is not a safety-critical alarm. Volume boost can change sound dynamics; keep listening levels comfortable.

## Build from source

Requires Node.js 16 or later, with no dependencies or installation.

```sh
node scripts/build.js
node scripts/check.js
```

Open `dist/index.html`. It contains all code, styles and audio. The download icon saves that same document without a second embedded copy or a separate download asset. GitHub Pages is deployed manually from this build.

## License and audio

Software and original synthesized alarm sounds: MIT (see LICENSE). The bundled sleep-sound excerpt was provided by the project owner for this release; the provenance of the underlying recording has not been independently verified. The software license does not assert rights in third-party recordings. No original hour-long WAV or personal file paths are included.

# homebridge-telnet-matrix

Homebridge platform plugin for controlling a telnet/TCP HDMI matrix switcher. It exposes a single **Television** accessory with eight explicit input sources. This was built to drive an IOGEAR/AVIOR GHSQ8181 using an RS-232-to-IP converter, but it should work with any device that speaks the same simple telnet command set.

## Features

- One HomeKit Television accessory with 8 inputs.
- Selecting an input sends `sw i01` through `sw i08`.
- Optional polling keeps the active input in sync by sending `read`.
- Remote left/right arrows map to `sw -` and `sw +` (no separate HomeKit buttons).

## Requirements

- Node.js 18+
- Homebridge 1.6+

## Installation

```bash
npm install -g homebridge-telnet-matrix
```

Then add the platform to your Homebridge config.

## Configuration

Add the platform and one or more devices under `devices`:

```json
{
  "platform": "TelnetMatrixPlatform",
  "devices": [
    {
      "name": "Media Matrix",
      "host": "192.168.1.50",
      "port": 4999,
      "timeoutMs": 2000,
      "pollIntervalSeconds": 15,
      "manufacturer": "Custom",
      "model": "8-Port Matrix",
      "inputs": [
        { "id": 1, "name": "Apple TV" },
        { "id": 2, "name": "PlayStation" },
        { "id": 3, "name": "Xbox" },
        { "id": 4, "name": "Nintendo Switch" },
        { "id": 5, "name": "Blu-ray" },
        { "id": 6, "name": "PC" },
        { "id": 7, "name": "Chromecast" },
        { "id": 8, "name": "Spare" }
      ]
    }
  ]
}
```

### Device fields

- `name` (required): Display name for the HomeKit TV accessory.
- `host` (required): IP or hostname of the telnet/RS-232 bridge.
- `port` (optional, default `4999`): Telnet port.
- `timeoutMs` (optional, default `2000`): Socket timeout in milliseconds.
- `pollIntervalSeconds` (optional, default `30`): How often to call `read`. Use `0` to disable polling.
- `manufacturer` (optional, default `Custom`)
- `model` (optional, default `Telnet Matrix Switch`)
- `serialNumber` (optional, default `${host}:${port}`)
- `inputs` (optional): Array of `{ id, name }` objects. If omitted, defaults to 8 inputs named "Input 1".."Input 8".

## How it works

- HomeKit input selection triggers `sw i0N` (e.g., `sw i03`).
- Polling runs `read` and parses the current input from the response.
- The active input in HomeKit updates to match the device state.

## Notes

- This plugin assumes input IDs are 1 through 8.
- The input source type is set to HDMI for all inputs.

## License

MIT

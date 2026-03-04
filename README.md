# QR Code Decoder

A lightweight Chrome extension that decodes QR codes from any web page. Select an area on screen, and the decoded result is instantly copied to your clipboard.

## How It Works

There are three ways to trigger the decoder:

- **Toolbar icon** — Click the extension icon in your browser toolbar
- **Right-click menu** — Right-click anywhere on a page and select "Decode QR Code"
- **Keyboard shortcut** — Press `Alt+Q`

A crosshair overlay appears. Drag to select the area containing the QR code. The extension captures that region, decodes it locally, and copies the result to your clipboard. A toast notification confirms success or reports errors.

## Features

- Works on any web page, including pages that block right-click
- Handles colored, low-contrast, and small QR codes through a multi-strategy decoding pipeline (per-channel binarization, adaptive thresholding, auto-cropping, and upscaling)
- All processing happens locally in your browser — no data is ever sent to any server
- Minimal permissions: only accesses the active tab when you explicitly trigger it

## Installation

### From Chrome Web Store

https://chromewebstore.google.com/detail/qr-code-decoder/nbegdebncjbeognpehhjaaafnhcmppmh?authuser=0&hl=zh-CN

### Manual Install (Developer Mode)

1. Download or clone this repository
2. Open `chrome://extensions/` in Chrome
3. Enable **Developer mode** (top right)
4. Click **Load unpacked** and select the project folder

## Permissions

| Permission | Why |
|---|---|
| `activeTab` | Capture a screenshot of the current tab when you trigger decoding |
| `scripting` | Inject the decoder script into the active tab on demand |
| `contextMenus` | Add "Decode QR Code" to the right-click menu |

## Privacy

This extension collects no data. No analytics, no tracking, no network requests. Everything runs locally in your browser.

Full privacy policy: [Privacy Policy](https://githubcatheaven.github.io/ce_QRCodeDecoder/)

## Tech Stack

- Manifest V3
- [jsQR](https://github.com/cozmo/jsQR) for QR code decoding
- Vanilla JavaScript, no frameworks

## License

MIT

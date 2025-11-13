# Selective Remote Control

A mobile remote desktop solution that streams individual Windows window content to your phone with real-time touch and keyboard input.

## Features

- 🖼️ **Selective Window Streaming** - Stream any individual window, not your entire desktop
- 🎯 **Touch Input** - Tap on your phone to click on the remote window
- ⌨️ **Live Keyboard Input** - Type directly from your phone, keys sent as you type
- 📱 **Fullscreen Mobile UI** - Clean, distraction-free interface
- 🚀 **Efficient Tile-Based Streaming** - Only transmits changed parts of the window
- 🔐 **JWT Authentication** - Secure connection between mobile and desktop

## Architecture

### Desktop Service (Python)
- FastAPI WebSocket server
- Window capture using mss and pygetwindow
- Tile-based diffing (128x128 tiles, ~12 FPS)
- Mouse and keyboard input handling via pyautogui
- JPEG compression for efficient transmission

### Mobile App (React Native + Expo)
- Expo SDK 54
- Real-time WebSocket connection
- Canvas rendering with touch interaction
- Direct keyboard input with special keys (Enter, Tab, Esc)
- Scrollable for large windows

## Setup

### Desktop (Windows)

1. Install Python 3.10+
2. Install dependencies:
```bash
cd desktop
pip install -r requirements.txt
```

3. Configure environment:
```bash
cp .env.example .env
# Edit .env with your JWT secret
```

4. Generate JWT token:
```bash
python generate_token.py
```

5. Start server:
```bash
python server.py
```

### Mobile (iOS/Android)

1. Install Node.js and npm
2. Install dependencies:
```bash
cd mobile
npm install
```

3. Start Expo:
```bash
npx expo start
```

4. Scan QR code with Expo Go app
5. Enter your desktop server URL and JWT token
6. Select a window to control!

## Usage

1. Start the desktop server on your Windows PC
2. Open the mobile app and connect to your server's IP address
3. Enter the JWT token from `generate_token.py`
4. Select any window from the list
5. Control it with touch and keyboard!

### Controls

- **Tap** - Click on the remote window
- **⌨️** - Toggle keyboard input
- **🔄** - Refresh stream (force full frame)
- **🏠** - Return to window list

## Configuration

Edit `desktop/.env` to customize:
- `TILE_SIZE` - Size of tiles for diffing (default: 128)
- `FPS` - Target frames per second (default: 12)
- `JPEG_QUALITY` - Compression quality 1-100 (default: 60)
- `JWT_SECRET` - Secret key for token generation

## Network

### Local Network
Default setup works on local Wi-Fi with server IP address.

### Remote Access
For access outside your network, use:
- **Tailscale** - Easy VPN mesh network (recommended)
- **ngrok** - Quick tunneling for testing
- **Port forwarding** - Traditional but requires router configuration

## Tech Stack

**Desktop:**
- Python 3.10+
- FastAPI - Web framework
- Uvicorn - ASGI server
- mss - Screen capture
- pygetwindow - Window management
- pyautogui - Input automation
- Pillow - Image processing

**Mobile:**
- React Native
- Expo SDK 54
- TypeScript
- WebSocket client

## License

MIT

## Contributing

Contributions welcome! This is a personal project for remote window control.

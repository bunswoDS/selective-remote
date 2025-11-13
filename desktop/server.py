"""
Selective Remote Control Desktop Service
FastAPI server that streams individual window content via WebSocket with tile-based diffing
"""
import asyncio
import base64
import hashlib
import io
import json
import logging
import os
import time
import zlib
from typing import Dict, List, Optional, Tuple

import jwt
import mss
import numpy as np
import pygetwindow as gw
from dotenv import load_dotenv
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException, Header, Query
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image

# Load environment variables
load_dotenv()

# Configuration
JWT_SECRET = os.getenv("JWT_SECRET", "your-super-secret-jwt-key-change-me")
TILE_SIZE = int(os.getenv("TILE_SIZE", "128"))
FPS = int(os.getenv("FPS", "12"))
JPEG_QUALITY = int(os.getenv("JPEG_QUALITY", "60"))
HOST = os.getenv("HOST", "0.0.0.0")
PORT = int(os.getenv("PORT", "8000"))
CORS_ORIGINS = os.getenv("CORS_ORIGINS", "*").split(",")

# Setup logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# FastAPI app
app = FastAPI(title="Selective Remote Control")

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def verify_jwt(token: str) -> bool:
    """Verify JWT token"""
    try:
        jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
        return True
    except:
        return False


def get_window_by_title(title: str):
    """Find window by partial title match"""
    windows = gw.getAllWindows()
    for window in windows:
        if title.lower() in window.title.lower() and window.visible:
            return window
    return None


class StreamManager:
    def __init__(self, window, fps: int):
        self.window = window
        self.fps = fps
        self.frame_delay = 1.0 / fps
        self.previous_crcs: Dict[Tuple[int, int], int] = {}
        self.last_size = (0, 0)
        
    async def stream_loop(self, websocket: WebSocket):
        """Main streaming loop that sends tile updates"""
        try:
            while True:
                frame_start = time.time()
                
                # Get current window dimensions
                try:
                    current_size = (self.window.width, self.window.height)
                    window_rect = {
                        "left": self.window.left,
                        "top": self.window.top,
                        "width": self.window.width,
                        "height": self.window.height
                    }
                except:
                    # Window might have been closed
                    await websocket.send_json({"type": "error", "message": "Window closed"})
                    break
                
                # Check if window was resized
                if current_size != self.last_size and self.last_size != (0, 0):
                    logger.info(f"Window resized to {current_size}")
                    await websocket.send_json({
                        "type": "resize",
                        "width": current_size[0],
                        "height": current_size[1]
                    })
                    self.previous_crcs.clear()
                    self.last_size = current_size
                    continue
                
                self.last_size = current_size
                
                # Capture window
                try:
                    with mss.mss() as sct:
                        monitor = {
                            "left": window_rect["left"],
                            "top": window_rect["top"],
                            "width": window_rect["width"],
                            "height": window_rect["height"]
                        }
                        screenshot = sct.grab(monitor)
                        img = Image.frombytes("RGB", screenshot.size, screenshot.rgb)
                except Exception as e:
                    logger.error(f"Screenshot error: {e}")
                    await asyncio.sleep(self.frame_delay)
                    continue
                
                # Split into tiles and compute CRCs
                width, height = img.size
                tiles_to_send = []
                current_crcs = {}
                
                for y in range(0, height, TILE_SIZE):
                    for x in range(0, width, TILE_SIZE):
                        tile_width = min(TILE_SIZE, width - x)
                        tile_height = min(TILE_SIZE, height - y)
                        
                        # Extract tile
                        tile = img.crop((x, y, x + tile_width, y + tile_height))
                        
                        # Encode as JPEG
                        buffer = io.BytesIO()
                        tile.save(buffer, format="JPEG", quality=JPEG_QUALITY)
                        tile_bytes = buffer.getvalue()
                        
                        # Compute CRC32
                        crc = zlib.crc32(tile_bytes)
                        tile_pos = (x, y)
                        current_crcs[tile_pos] = crc
                        
                        # Check if tile changed
                        if tile_pos not in self.previous_crcs or self.previous_crcs[tile_pos] != crc:
                            tiles_to_send.append({
                                "x": x,
                                "y": y,
                                "w": tile_width,
                                "h": tile_height,
                                "data": base64.b64encode(tile_bytes).decode()
                            })
                
                # Send tiles
                if tiles_to_send:
                    if len(self.previous_crcs) == 0:
                        # First frame or after resize
                        await websocket.send_json({
                            "type": "full",
                            "width": width,
                            "height": height,
                            "tileSize": TILE_SIZE,
                            "tiles": tiles_to_send
                        })
                        logger.info(f"Sent full frame: {len(tiles_to_send)} tiles")
                    else:
                        # Diff frame
                        await websocket.send_json({
                            "type": "diff",
                            "tiles": tiles_to_send
                        })
                        logger.debug(f"Sent diff: {len(tiles_to_send)} tiles")
                
                self.previous_crcs = current_crcs
                
                # FPS throttle
                elapsed = time.time() - frame_start
                if elapsed < self.frame_delay:
                    await asyncio.sleep(self.frame_delay - elapsed)
                    
        except WebSocketDisconnect:
            logger.info("Client disconnected")
        except Exception as e:
            logger.error(f"Stream error: {e}")
            await websocket.send_json({"type": "error", "message": str(e)})


@app.get("/")
async def root():
    return {"status": "ok", "service": "Selective Remote Control"}


@app.get("/windows")
async def list_windows(authorization: Optional[str] = Header(None)):
    """List all visible windows"""
    # Verify JWT
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid authorization header")
    
    token = authorization.split(" ")[1]
    if not verify_jwt(token):
        raise HTTPException(status_code=401, detail="Invalid token")
    
    # Get primary monitor dimensions
    with mss.mss() as sct:
        primary_monitor = sct.monitors[1]  # Primary monitor
        desktop_width = primary_monitor["width"]
        desktop_height = primary_monitor["height"]
    
    # Add "Full Desktop" as first option
    visible_windows = [
        {"title": "🖥️ Full Desktop", "width": desktop_width, "height": desktop_height}
    ]
    
    # Add individual windows
    windows = gw.getAllWindows()
    visible_windows.extend([
        {"title": w.title, "width": w.width, "height": w.height}
        for w in windows
        if w.visible and w.title.strip()
    ])
    
    return {"windows": visible_windows}


@app.websocket("/ws")
async def websocket_endpoint(
    websocket: WebSocket,
    title: str = Query(...),
    token: str = Query(...)
):
    """WebSocket endpoint for streaming a specific window"""
    # Verify JWT
    if not verify_jwt(token):
        await websocket.close(code=1008, reason="Invalid token")
        return
    
    await websocket.accept()
    logger.info(f"WebSocket connection accepted for window: {title}")
    
    # Send hello message
    await websocket.send_json({
        "type": "hello",
        "message": f"Connected to {title}",
        "tileSize": TILE_SIZE,
        "fps": FPS
    })
    
    # Check if streaming full desktop
    if "Full Desktop" in title:
        logger.info(f"Streaming full desktop")
        # Create a mock window object for desktop streaming
        class DesktopWindow:
            def __init__(self):
                with mss.mss() as sct:
                    monitor = sct.monitors[1]  # Primary monitor
                    self.left = monitor["left"]
                    self.top = monitor["top"]
                    self.width = monitor["width"]
                    self.height = monitor["height"]
                    self.title = "Full Desktop"
                    self._is_desktop = True
        
        window = DesktopWindow()
        logger.info(f"Streaming desktop: {window.width}x{window.height}")
    else:
        # Find specific window
        window = get_window_by_title(title)
        if not window:
            await websocket.send_json({
                "type": "error",
                "message": f"Window with title containing '{title}' not found"
            })
            await websocket.close()
            return
        
        window._is_desktop = False
        logger.info(f"Streaming window: {window.title} (position: {window.left}, {window.top}, size: {window.width}x{window.height})")
    
    # Try to bring window to front (skip for desktop streaming)
    if not getattr(window, '_is_desktop', False):
        try:
            import win32gui
            import win32con
            import win32api
            import win32process
            
            hwnd = window._hWnd
            
            # Restore if minimized
            if hasattr(window, 'isMinimized') and window.isMinimized:
                logger.info(f"Window is minimized, restoring...")
                win32gui.ShowWindow(hwnd, win32con.SW_RESTORE)
                await asyncio.sleep(0.15)
            
            # Show window and bring to top
            win32gui.ShowWindow(hwnd, win32con.SW_SHOW)
            win32gui.ShowWindow(hwnd, win32con.SW_SHOWNORMAL)
            win32gui.BringWindowToTop(hwnd)
            win32gui.SetWindowPos(hwnd, win32con.HWND_TOP, 0, 0, 0, 0,
                                  win32con.SWP_NOMOVE | win32con.SWP_NOSIZE | win32con.SWP_SHOWWINDOW)
            
            # Workaround for Windows focus restrictions: simulate Alt key
            # This allows SetForegroundWindow to work
            try:
                # Press Alt key (this tricks Windows into allowing focus change)
                win32api.keybd_event(0x12, 0, 0, 0)  # Alt down
                await asyncio.sleep(0.01)
                
                # Try thread attachment method
                try:
                    foreground_hwnd = win32gui.GetForegroundWindow()
                    if foreground_hwnd != hwnd:
                        foreground_thread = win32process.GetWindowThreadProcessId(foreground_hwnd)[0]
                        our_thread = win32process.GetWindowThreadProcessId(hwnd)[0]
                        
                        if foreground_thread != our_thread:
                            win32process.AttachThreadInput(foreground_thread, our_thread, True)
                            win32gui.SetForegroundWindow(hwnd)
                            win32gui.SetFocus(hwnd)
                            win32process.AttachThreadInput(foreground_thread, our_thread, False)
                        else:
                            win32gui.SetForegroundWindow(hwnd)
                            win32gui.SetFocus(hwnd)
                except:
                    win32gui.SetForegroundWindow(hwnd)
                
                # Release Alt key
                win32api.keybd_event(0x12, 0, 2, 0)  # Alt up
                
                await asyncio.sleep(0.1)
                logger.info(f"Window '{window.title}' activated and brought to front")
            except Exception as e:
                logger.warning(f"Focus activation failed: {e}. Window will stream but may be behind others.")
        except Exception as e:
            logger.warning(f"Window activation error: {e}. Streaming will still work, but window may be behind others.")
    
    # Create stream manager
    stream_manager = StreamManager(window, FPS)
    
    # Start streaming in background task
    stream_task = asyncio.create_task(stream_manager.stream_loop(websocket))
    
    # Listen for client messages (for future input handling)
    try:
        while True:
            message = await websocket.receive_json()
            msg_type = message.get("type")
            
            if msg_type == "refresh":
                # Force full frame refresh
                stream_manager.previous_crcs.clear()
                logger.info("Full refresh requested by client")
            
            elif msg_type == "mouse":
                # Handle mouse events
                try:
                    import pyautogui
                    x = message.get("x", 0)
                    y = message.get("y", 0)
                    button = message.get("button", "left")
                    action = message.get("action", "click")
                    
                    # Use the stream manager's window reference (it tracks position per frame)
                    current_window = stream_manager.window
                    
                    # Log window properties and received coordinates
                    logger.info(f"Mouse event received: x={x}, y={y}, action={action}")
                    logger.info(f"Window: '{current_window.title}', left={current_window.left}, top={current_window.top}, width={current_window.width}, height={current_window.height}")
                    
                    # Check if window position is valid
                    if current_window.left is None or current_window.top is None:
                        logger.warning(f"Window '{current_window.title}' position is None - cannot perform mouse action")
                        # Send error back to client
                        await websocket.send_json({
                            "type": "error",
                            "message": f"Cannot get window position for '{current_window.title}'. Some system windows don't support remote input."
                        })
                        continue
                    
                    # Validate coordinates are numbers
                    if x is None or y is None:
                        logger.error(f"Received None coordinates: x={x}, y={y}")
                        continue
                    
                    # Convert relative coordinates to absolute
                    abs_x = current_window.left + int(x)
                    abs_y = current_window.top + int(y)
                    
                    if action == "click":
                        pyautogui.click(abs_x, abs_y, button=button)
                        logger.info(f"Mouse click at ({x}, {y}) -> ({abs_x}, {abs_y})")
                    elif action == "down":
                        pyautogui.mouseDown(abs_x, abs_y, button=button)
                    elif action == "up":
                        pyautogui.mouseUp(abs_x, abs_y, button=button)
                    elif action == "move":
                        pyautogui.moveTo(abs_x, abs_y)
                    
                except Exception as e:
                    logger.error(f"Mouse event error: {e}")
                    import traceback
                    logger.error(traceback.format_exc())
            
            elif msg_type == "key":
                # Handle keyboard events
                try:
                    import pyautogui
                    key = message.get("key", "")
                    action = message.get("action", "press")
                    
                    if action == "press":
                        pyautogui.press(key)
                    elif action == "down":
                        pyautogui.keyDown(key)
                    elif action == "up":
                        pyautogui.keyUp(key)
                    
                    logger.debug(f"Key {action}: {key}")
                except Exception as e:
                    logger.error(f"Keyboard event error: {e}")
            
            else:
                logger.warning(f"Unknown message type: {msg_type}")
                
    except WebSocketDisconnect:
        logger.info("Client disconnected")
        stream_task.cancel()
    except Exception as e:
        logger.error(f"WebSocket error: {e}")
        stream_task.cancel()


if __name__ == "__main__":
    import uvicorn
    logger.info("Starting Selective Remote Control Service")
    logger.info(f"Tile Size: {TILE_SIZE}, FPS: {FPS}, JPEG Quality: {JPEG_QUALITY}")
    uvicorn.run(app, host=HOST, port=PORT)

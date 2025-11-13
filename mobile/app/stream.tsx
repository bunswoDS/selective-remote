import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  ActivityIndicator,
  ScrollView,
  Alert,
  TextInput,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import TileCanvas from '../components/TileCanvas';

interface TileData {
  x: number;
  y: number;
  w: number;
  h: number;
  data: string; // base64 JPEG
}

export default function StreamScreen() {
  const params = useLocalSearchParams();
  const router = useRouter();

  const serverUrl = params.serverUrl as string;
  const jwtToken = params.jwtToken as string;
  const windowTitle = params.windowTitle as string;

  const [connected, setConnected] = useState(false);
  const [streamDimensions, setStreamDimensions] = useState({ width: 0, height: 0 });
  const [tileSize, setTileSize] = useState(128);
  const [stats, setStats] = useState({ fps: 0, tiles: 0, fullFrames: 0, diffFrames: 0 });
  const [error, setError] = useState<string | null>(null);
  const [showKeyboard, setShowKeyboard] = useState(false);
  const [textInput, setTextInput] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const canvasRef = useRef<any>(null);
  const statsRef = useRef({ lastFrameTime: 0, frameCount: 0, ...stats });
  const pendingFullFrameRef = useRef<any>(null);

  useEffect(() => {
    connectWebSocket();
    return () => {
      if (wsRef.current) {
        console.log('Cleaning up WebSocket connection');
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, []);

  // Draw pending full frame when canvas is ready
  useEffect(() => {
    if (streamDimensions.width > 0 && pendingFullFrameRef.current && canvasRef.current) {
      console.log('Drawing pending full frame...');
      canvasRef.current.drawFullFrame(pendingFullFrameRef.current);
      pendingFullFrameRef.current = null;
    }
  }, [streamDimensions]);

  const connectWebSocket = () => {
    try {
      const wsUrl = serverUrl.replace('http://', 'ws://').replace('https://', 'wss://');
      const url = `${wsUrl}/ws?title=${encodeURIComponent(windowTitle)}&token=${jwtToken}`;
      
      console.log(`Connecting to: ${url}`);
      
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        console.log('WebSocket connected');
        setError(null);
      };

      ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          handleMessage(message);
        } catch (e) {
          console.error('Failed to parse message:', e);
        }
      };

      ws.onerror = (event: any) => {
        console.error('WebSocket error:', event);
        setError('Connection error occurred');
      };

      ws.onclose = () => {
        console.log('WebSocket closed');
        setConnected(false);
      };
    } catch (e: any) {
      console.error('Failed to connect:', e);
      setError(e.message || 'Failed to connect to server');
    }
  };

  const handleMessage = (message: any) => {
    const { type } = message;

    if (type === 'hello') {
      console.log('Received hello:', message.message);
      setConnected(true);
      setTileSize(message.tileSize || 128);
    } else if (type === 'full') {
      console.log(`Received full frame: ${message.tiles.length} tiles`);
      // Store tiles and set dimensions - useEffect will draw them once canvas is ready
      pendingFullFrameRef.current = message.tiles;
      setStreamDimensions({ width: message.width, height: message.height });
      
      // Update stats
      statsRef.current.fullFrames++;
      statsRef.current.tiles = message.tiles.length;
      updateFPS();
    } else if (type === 'diff') {
      console.log(`Received diff: ${message.tiles.length} tiles`);
      canvasRef.current?.drawDiffTiles(message.tiles);
      
      // Update stats
      statsRef.current.diffFrames++;
      statsRef.current.tiles = message.tiles.length;
      updateFPS();
    } else if (type === 'resize') {
      console.log(`Window resized to ${message.width}x${message.height}`);
      setStreamDimensions({ width: message.width, height: message.height });
      canvasRef.current?.clear();
    } else if (type === 'error') {
      console.error('Server error:', message.message);
      setError(message.message);
      Alert.alert('Stream Error', message.message);
    }
  };

  const updateFPS = () => {
    const now = Date.now();
    const elapsed = now - statsRef.current.lastFrameTime;
    
    if (elapsed >= 1000) {
      const fps = Math.round((statsRef.current.frameCount * 1000) / elapsed);
      setStats({
        fps,
        tiles: statsRef.current.tiles,
        fullFrames: statsRef.current.fullFrames,
        diffFrames: statsRef.current.diffFrames,
      });
      statsRef.current.lastFrameTime = now;
      statsRef.current.frameCount = 0;
    }
    
    statsRef.current.frameCount++;
  };

  const requestRefresh = () => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'refresh' }));
      console.log('Requested full refresh');
    }
  };

  const handleTouch = (x: number, y: number) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      // The x,y from TileCanvas are already correct - they're relative to the canvas element
      // and already account for scale. No need to adjust for scroll since locationX/locationY
      // are relative to the touched element itself, not the viewport.
      
      console.log(`Touch at coords (${x}, ${y}) - sending to server`);
      
      wsRef.current.send(JSON.stringify({
        type: 'mouse',
        x: Math.round(x),
        y: Math.round(y),
        button: 'left',
        action: 'click'
      }));
    }
  };

  const sendKey = (key: string) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        type: 'key',
        key: key,
        action: 'press'
      }));
      console.log(`Sent key: ${key}`);
    }
  };

  const handleTextChange = (newText: string) => {
    const oldText = textInput;
    
    if (newText.length > oldText.length) {
      // Character(s) added - send the new character(s)
      const addedText = newText.slice(oldText.length);
      for (const char of addedText) {
        sendKey(char);
      }
    } else if (newText.length < oldText.length) {
      // Character(s) removed - send backspace for each removed character
      const removedCount = oldText.length - newText.length;
      for (let i = 0; i < removedCount; i++) {
        sendKey('backspace');
      }
    }
    
    setTextInput(newText);
  };

  const handleDisconnect = () => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    // Use replace to prevent back navigation issues
    router.replace('/');
  };

  if (error) {
    return (
      <View style={styles.container}>
        <View style={styles.errorContainer}>
          <Text style={styles.errorTitle}>Connection Error</Text>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity
            style={[styles.button, styles.primaryButton]}
            onPress={() => {
              setError(null);
              connectWebSocket();
            }}
          >
            <Text style={styles.buttonText}>Retry</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.button, styles.secondaryButton]}
            onPress={handleDisconnect}
          >
            <Text style={styles.buttonText}>Go Back</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  if (!connected || streamDimensions.width === 0) {
    return (
      <View style={styles.container}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#0066ff" />
          <Text style={styles.loadingText}>Connecting to {windowTitle}...</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Fullscreen Canvas with scrolling - leaves space for bottom bar */}
      <ScrollView
        style={styles.canvasContainer}
        contentContainerStyle={styles.scrollContent}
        bounces={true}
      >
        <TileCanvas
          ref={canvasRef}
          width={streamDimensions.width}
          height={streamDimensions.height}
          tileSize={tileSize}
          onTouch={handleTouch}
        />
      </ScrollView>

      {/* Keyboard Input - Fixed overlay */}
      {showKeyboard && (
        <View style={styles.keyboardContainer}>
          <TextInput
            style={styles.textInput}
            value={textInput}
            onChangeText={handleTextChange}
            placeholder="Type directly - keys sent as you type..."
            placeholderTextColor="#666"
            autoFocus
            multiline
            blurOnSubmit={false}
            onSubmitEditing={() => {
              sendKey('enter');
              setTextInput('');
            }}
          />
          <View style={styles.specialKeys}>
            <TouchableOpacity
              style={styles.specialKeyButton}
              onPress={() => {
                sendKey('enter');
                setTextInput('');
              }}
            >
              <Text style={styles.specialKeyText}>↵</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.specialKeyButton}
              onPress={() => sendKey('tab')}
            >
              <Text style={styles.specialKeyText}>⇥</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.specialKeyButton}
              onPress={() => sendKey('escape')}
            >
              <Text style={styles.specialKeyText}>Esc</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Bottom Controls - Fixed to viewport bottom */}
      <View style={styles.bottomBar}>
        {/* Stats on left */}
        <View style={styles.stats}>
          <Text style={styles.statsText}>
            {streamDimensions.width}×{streamDimensions.height} • {stats.fps} FPS
          </Text>
        </View>
        
        {/* Buttons on right */}
        <View style={styles.controls}>
          <TouchableOpacity
            style={[styles.iconButton, styles.keyboardButton]}
            onPress={() => setShowKeyboard(!showKeyboard)}
          >
            <Text style={styles.iconButtonText}>⌨️</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.iconButton, styles.refreshButton]}
            onPress={requestRefresh}
          >
            <Text style={styles.iconButtonText}>🔄</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.iconButton, styles.backButton]}
            onPress={handleDisconnect}
          >
            <Text style={styles.iconButtonText}>🏠</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0a0a0a',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    color: '#fff',
    fontSize: 16,
    marginTop: 16,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  errorTitle: {
    color: '#ff3333',
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 12,
  },
  errorText: {
    color: '#fff',
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 24,
  },
  statsBar: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    backgroundColor: '#1a1a1a',
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#333',
  },
  statsText: {
    color: '#888',
    fontSize: 11,
    fontWeight: '500',
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: 60, // Space for fixed bottom bar
  },
  keyboardContainer: {
    backgroundColor: 'rgba(0, 0, 0, 0.95)',
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: '#333',
    gap: 8,
    position: 'absolute',
    bottom: 60,
    left: 0,
    right: 0,
    zIndex: 1000,
  },
  textInput: {
    backgroundColor: '#0a0a0a',
    color: '#fff',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    borderWidth: 1,
    borderColor: '#333',
    minHeight: 80,
  },
  specialKeys: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  specialKeyButton: {
    flex: 1,
    backgroundColor: '#1a1a1a',
    borderRadius: 8,
    padding: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#444',
  },
  specialKeyText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  controls: {
    flexDirection: 'row',
    gap: 8,
  },
  controlButton: {
    backgroundColor: '#00cc66',
    borderRadius: 8,
    padding: 12,
    paddingHorizontal: 20,
    alignItems: 'center',
  },
  controlButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  sendButton: {
    backgroundColor: '#00cc66',
  },
  refreshButton: {
    backgroundColor: '#0066ff',
  },
  keyboardButton: {
    backgroundColor: '#00cc66',
  },
  disconnectButton: {
    backgroundColor: '#ff3333',
  },
  button: {
    borderRadius: 8,
    padding: 16,
    alignItems: 'center',
    marginTop: 12,
    minWidth: 200,
  },
  primaryButton: {
    backgroundColor: '#0066ff',
  },
  secondaryButton: {
    backgroundColor: '#666',
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  canvasContainer: {
    flex: 1,
    backgroundColor: '#000',
  },
  bottomBar: {
    flexDirection: 'row',
    backgroundColor: 'rgba(0, 0, 0, 0.9)',
    padding: 8,
    paddingHorizontal: 12,
    borderTopWidth: 1,
    borderTopColor: '#333',
    alignItems: 'center',
    justifyContent: 'space-between',
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 999,
  },
  stats: {
    flex: 1,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconButtonText: {
    fontSize: 20,
  },
  backButton: {
    backgroundColor: '#666',
  },
  debugBar: {
    backgroundColor: '#1a1a1a',
    padding: 8,
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#333',
  },
  debugText: {
    color: '#666',
    fontSize: 10,
  },
});

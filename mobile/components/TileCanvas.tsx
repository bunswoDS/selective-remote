import React, { forwardRef, useImperativeHandle, useState, useRef } from 'react';
import { View, Image, StyleSheet, Dimensions, TouchableOpacity, GestureResponderEvent } from 'react-native';

interface TileData {
  x: number;
  y: number;
  w: number;
  h: number;
  data: string; // base64 JPEG
}

interface TileCanvasProps {
  width: number;
  height: number;
  tileSize: number;
  onTouch?: (x: number, y: number) => void;
}

export interface TileCanvasRef {
  drawFullFrame: (tiles: TileData[]) => void;
  drawDiffTiles: (tiles: TileData[]) => void;
  clear: () => void;
  getScale: () => number;
}

interface TileImage {
  key: string;
  uri: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

const TileCanvas = forwardRef<TileCanvasRef, TileCanvasProps>(
  ({ width, height, tileSize, onTouch }, ref) => {
    const [tiles, setTiles] = useState<Map<string, TileImage>>(new Map());
    const tilesRef = useRef<Map<string, TileImage>>(new Map());

    // Calculate scale to fit canvas to screen width with some padding
    const screenWidth = Dimensions.get('window').width;
    const maxWidth = screenWidth - 20; // 10px padding on each side
    const scale = Math.min(1, maxWidth / width);
    const scaledWidth = width * scale;
    const scaledHeight = height * scale;

    const handleTouch = (event: GestureResponderEvent) => {
      if (!onTouch) return;
      
      // Get touch coordinates relative to the canvas
      const { locationX, locationY, pageX, pageY } = event.nativeEvent;
      
      // Use locationX/Y if available, otherwise fallback to pageX/Y
      let touchX = locationX;
      let touchY = locationY;
      
      // If locationX/Y are undefined, we need to calculate from pageX/Y
      // This shouldn't happen with TouchableOpacity but let's be safe
      if (touchX === undefined || touchY === undefined) {
        console.warn('locationX/Y undefined, touch may not work correctly');
        touchX = pageX || 0;
        touchY = pageY || 0;
      }
      
      console.log(`Touch received: locationX=${locationX}, locationY=${locationY}, scale=${scale}`);
      
      // Convert from scaled coordinates to original coordinates
      const originalX = touchX / scale;
      const originalY = touchY / scale;
      
      console.log(`Sending coordinates: (${Math.round(originalX)}, ${Math.round(originalY)})`);
      
      onTouch(Math.round(originalX), Math.round(originalY));
    };

    useImperativeHandle(ref, () => ({
      drawFullFrame: (tilesToDraw: TileData[]) => {
        const newTiles = new Map<string, TileImage>();
        
        tilesToDraw.forEach((tile) => {
          const key = `${tile.x}-${tile.y}`;
          newTiles.set(key, {
            key,
            uri: `data:image/jpeg;base64,${tile.data}`,
            x: tile.x,
            y: tile.y,
            w: tile.w,
            h: tile.h,
          });
        });
        
        tilesRef.current = newTiles;
        setTiles(new Map(newTiles));
      },

      drawDiffTiles: (tilesToDraw: TileData[]) => {
        const updatedTiles = new Map(tilesRef.current);
        
        tilesToDraw.forEach((tile) => {
          const key = `${tile.x}-${tile.y}`;
          updatedTiles.set(key, {
            key,
            uri: `data:image/jpeg;base64,${tile.data}`,
            x: tile.x,
            y: tile.y,
            w: tile.w,
            h: tile.h,
          });
        });
        
        tilesRef.current = updatedTiles;
        setTiles(new Map(updatedTiles));
      },

      clear: () => {
        tilesRef.current.clear();
        setTiles(new Map());
      },

      getScale: () => scale,
    }));

    return (
      <TouchableOpacity
        activeOpacity={1}
        onPress={handleTouch}
        style={[
          styles.canvas,
          {
            width: scaledWidth,
            height: scaledHeight,
          },
        ]}
      >
        {Array.from(tiles.values()).map((tile) => (
          <Image
            key={tile.key}
            source={{ uri: tile.uri }}
            style={[
              styles.tile,
              {
                position: 'absolute',
                left: tile.x * scale,
                top: tile.y * scale,
                width: tile.w * scale,
                height: tile.h * scale,
              },
            ]}
            resizeMode="stretch"
          />
        ))}
      </TouchableOpacity>
    );
  }
);

const styles = StyleSheet.create({
  canvas: {
    backgroundColor: '#000',
    position: 'relative',
  },
  tile: {
    position: 'absolute',
  },
});

export default TileCanvas;

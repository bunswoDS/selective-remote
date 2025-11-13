import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  FlatList,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEYS = {
  SERVER_URL: '@selective_remote_server_url',
  JWT_TOKEN: '@selective_remote_jwt_token',
};

interface Window {
  title: string;
  width: number;
  height: number;
}

export default function Home() {
  const router = useRouter();
  const [serverUrl, setServerUrl] = useState('');
  const [jwtToken, setJwtToken] = useState('');
  const [windows, setWindows] = useState<Window[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadSavedSettings();
  }, []);

  const loadSavedSettings = async () => {
    try {
      const savedUrl = await AsyncStorage.getItem(STORAGE_KEYS.SERVER_URL);
      const savedToken = await AsyncStorage.getItem(STORAGE_KEYS.JWT_TOKEN);
      if (savedUrl) setServerUrl(savedUrl);
      if (savedToken) setJwtToken(savedToken);
    } catch (e) {
      console.error('Failed to load saved settings:', e);
    }
  };

  const saveSettings = async () => {
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.SERVER_URL, serverUrl);
      await AsyncStorage.setItem(STORAGE_KEYS.JWT_TOKEN, jwtToken);
    } catch (e) {
      console.error('Failed to save settings:', e);
    }
  };

  const fetchWindows = async () => {
    if (!serverUrl || !jwtToken) {
      Alert.alert('Error', 'Please enter both Server URL and JWT Token');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      await saveSettings();

      const url = `${serverUrl}/windows`;
      const response = await fetch(url, {
        headers: {
          'Authorization': `Bearer ${jwtToken}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Server returned ${response.status}: ${response.statusText}`);
      }

      const data = await response.json();
      setWindows(data.windows || []);
    } catch (e: any) {
      setError(e.message || 'Failed to fetch windows');
      Alert.alert('Connection Error', e.message || 'Failed to connect to server');
    } finally {
      setLoading(false);
    }
  };

  const selectWindow = (window: Window) => {
    router.push({
      pathname: '/stream',
      params: {
        serverUrl,
        jwtToken,
        windowTitle: window.title,
      },
    });
  };

  return (
    <View style={styles.container}>
      <View style={styles.formContainer}>
        <Text style={styles.label}>Server URL</Text>
        <TextInput
          style={styles.input}
          value={serverUrl}
          onChangeText={setServerUrl}
          placeholder="http://192.168.1.100:8000"
          placeholderTextColor="#666"
          autoCapitalize="none"
          autoCorrect={false}
        />

        <Text style={styles.label}>JWT Token</Text>
        <TextInput
          style={styles.input}
          value={jwtToken}
          onChangeText={setJwtToken}
          placeholder="eyJhbGciOiJIUzI1NiIs..."
          placeholderTextColor="#666"
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
        />

        <TouchableOpacity
          style={[styles.button, styles.primaryButton]}
          onPress={fetchWindows}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.buttonText}>List Windows</Text>
          )}
        </TouchableOpacity>

        {error && (
          <Text style={styles.errorText}>{error}</Text>
        )}
      </View>

      {windows.length > 0 && (
        <View style={styles.windowsContainer}>
          <Text style={styles.windowsTitle}>Available Windows ({windows.length})</Text>
          <FlatList
            data={windows}
            keyExtractor={(item, index) => `${item.title}-${index}`}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.windowItem}
                onPress={() => selectWindow(item)}
              >
                <Text style={styles.windowTitle} numberOfLines={1}>
                  {item.title}
                </Text>
                <Text style={styles.windowSize}>
                  {item.width} × {item.height}
                </Text>
              </TouchableOpacity>
            )}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0a0a0a',
    padding: 20,
  },
  formContainer: {
    marginBottom: 24,
  },
  label: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 8,
    marginTop: 16,
  },
  input: {
    backgroundColor: '#1a1a1a',
    color: '#fff',
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    borderWidth: 1,
    borderColor: '#333',
  },
  button: {
    borderRadius: 8,
    padding: 16,
    alignItems: 'center',
    marginTop: 16,
  },
  primaryButton: {
    backgroundColor: '#0066ff',
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  errorText: {
    color: '#ff3333',
    fontSize: 14,
    marginTop: 12,
    textAlign: 'center',
  },
  windowsContainer: {
    flex: 1,
  },
  windowsTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 12,
  },
  windowItem: {
    backgroundColor: '#1a1a1a',
    borderRadius: 8,
    padding: 16,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#333',
  },
  windowTitle: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  windowSize: {
    color: '#888',
    fontSize: 12,
  },
});

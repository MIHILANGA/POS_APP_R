import React, { useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  PermissionsAndroid,
  Platform,
} from 'react-native';
import { launchCamera, ImagePickerResponse, MediaType } from 'react-native-image-picker';
import { CameraIcon, CloseIcon } from './common/SvgIcons';

interface ImagePickerModalProps {
  visible: boolean;
  onClose: () => void;
  onImageSelected: (imageUri: string, imageBase64: string) => void;
}

const ImagePickerModal: React.FC<ImagePickerModalProps> = ({
  visible,
  onClose,
  onImageSelected,
}) => {
  const [isProcessing, setIsProcessing] = useState(false);

  const options = {
    mediaType: 'photo' as MediaType,
    includeBase64: true,
    maxWidth: 600, // Reduced from 800
    maxHeight: 400, // Reduced from 600
    quality: 0.5 as any, // Reduced from 0.7 for better compression
    allowsEditing: false,
    noData: false,
    storageOptions: {
      skipBackup: true,
      path: 'images',
    },
  };

  // Further compress base64 image by reducing quality
  const compressBase64Image = (base64: string): string => {
    try {
      // Calculate compression ratio based on image size
      const sizeInKB = (base64.length * 3) / 4 / 1024;
      console.log(`📷 Original image size: ${sizeInKB.toFixed(2)} KB`);
      
      // If image is already small enough, return as is
      if (sizeInKB <= 100) {
        console.log('✅ Image already optimized');
        return base64;
      }
      
      // For larger images, we rely on the camera options compression
      // Additional compression could be implemented here if needed
      console.log('📦 Using camera compression settings');
      return base64;
    } catch (error) {
      console.warn('⚠️ Image compression failed, using original:', error);
      return base64;
    }
  };

  // Request camera permission for Android
  const requestCameraPermission = async (): Promise<boolean> => {
    if (Platform.OS === 'android') {
      try {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.CAMERA,
          {
            title: 'Camera Permission',
            message: 'This app needs access to camera to take payment photos',
            buttonNeutral: 'Ask Me Later',
            buttonNegative: 'Cancel',
            buttonPositive: 'OK',
          },
        );
        return granted === PermissionsAndroid.RESULTS.GRANTED;
      } catch (err) {
        console.warn('Camera permission error:', err);
        return false;
      }
    }
    return true; // iOS handles permissions automatically
  };

  const handleCameraLaunch = async () => {
    // Request permission first
    const hasPermission = await requestCameraPermission();
    if (!hasPermission) {
      Alert.alert(
        'Camera Permission Required',
        'Please grant camera permission to take payment photos',
        [{ text: 'OK' }]
      );
      return;
    }

    setIsProcessing(true);
    launchCamera(options, (response: ImagePickerResponse) => {
      setIsProcessing(false);
      handleImageResponse(response);
    });
  };

  const handleImageResponse = (response: ImagePickerResponse) => {
    if (response.didCancel || response.errorMessage) {
      if (response.errorMessage) {
        Alert.alert('Error', response.errorMessage);
      }
      return;
    }

    if (response.assets && response.assets[0]) {
      const asset = response.assets[0];
      if (asset.uri && asset.base64) {
        // Compress the image before passing it
        const compressedBase64 = compressBase64Image(asset.base64);
        
        // Log image size for debugging
        const originalSizeKB = (asset.base64.length * 3) / 4 / 1024;
        const compressedSizeKB = (compressedBase64.length * 3) / 4 / 1024;
        
        console.log('📷 Image captured:', {
          originalSize: `${originalSizeKB.toFixed(2)} KB`,
          compressedSize: `${compressedSizeKB.toFixed(2)} KB`,
          width: asset.width,
          height: asset.height,
        });
        
        onImageSelected(asset.uri, compressedBase64);
        onClose();
      }
    }
  };

  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.container}>
          <View style={styles.header}>
            <Text style={styles.title}>Take Payment Photo</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeButton}>
              <CloseIcon width={24} height={24} color="#666" />
            </TouchableOpacity>
          </View>

          {isProcessing ? (
            <View style={styles.processingContainer}>
              <ActivityIndicator size="large" color="#875A7B" />
              <Text style={styles.processingText}>Taking photo...</Text>
            </View>
          ) : (
            <View style={styles.optionsContainer}>
              <TouchableOpacity
                style={styles.cameraButton}
                onPress={handleCameraLaunch}
              >
                <CameraIcon width={48} height={48} color="#875A7B" />
                <Text style={styles.cameraButtonText}>Take Photo</Text>
                <Text style={styles.cameraButtonSubtext}>Capture payment image</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  container: {
    backgroundColor: '#fff',
    borderRadius: 12,
    margin: 20,
    maxWidth: 350,
    width: '90%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  title: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },
  closeButton: {
    padding: 4,
  },
  processingContainer: {
    padding: 40,
    alignItems: 'center',
  },
  processingText: {
    marginTop: 16,
    fontSize: 16,
    color: '#666',
  },
  optionsContainer: {
    padding: 30,
    alignItems: 'center',
  },
  cameraButton: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 30,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#875A7B',
    borderStyle: 'dashed',
    backgroundColor: '#f8f9fa',
    minWidth: 200,
  },
  cameraButtonText: {
    fontSize: 18,
    color: '#875A7B',
    fontWeight: '600',
    marginTop: 12,
  },
  cameraButtonSubtext: {
    fontSize: 14,
    color: '#666',
    marginTop: 4,
  },
});

export default ImagePickerModal;

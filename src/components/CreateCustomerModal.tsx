import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  PermissionsAndroid,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { launchCamera, ImagePickerResponse, MediaType } from 'react-native-image-picker';
import Geolocation from 'react-native-geolocation-service';
import { request, PERMISSIONS, RESULTS } from 'react-native-permissions';
import { Customer } from '../services/CustomerService';
import { ArrowLeftIcon } from './common/SvgIcons';

interface CreateCustomerModalProps {
  visible: boolean;
  onClose: () => void;
  onCustomerCreated: (customer: Omit<Customer, 'id'>) => void;
}

const CreateCustomerModal = ({ visible, onClose, onCustomerCreated }: CreateCustomerModalProps) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [mobile, setMobile] = useState(''); // Second phone number
  const [email, setEmail] = useState('');
  
  // Address fields (4 required fields as specified)
  const [addressCode, setAddressCode] = useState('');
  const [street, setStreet] = useState('');
  const [villageName, setVillageName] = useState('');
  const [city, setCity] = useState('');
  
  // Additional fields
  const [googleLocation, setGoogleLocation] = useState('');
  const [shopPhoto, setShopPhoto] = useState<string | null>(null);
  const [shopPhotoFilename, setShopPhotoFilename] = useState('');
  const [customerType, setCustomerType] = useState<'individual' | 'company'>('individual');
  
  const [loading, setLoading] = useState(false);
  const [sessionRouteId, setSessionRouteId] = useState<number | null>(null);
  const [gettingLocation, setGettingLocation] = useState(false);

  // Request camera permission
  const requestCameraPermission = async () => {
    try {
      if (Platform.OS === 'android') {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.CAMERA,
          {
            title: 'Camera Permission',
            message: 'This app needs access to camera to take shop photos',
            buttonNeutral: 'Ask Me Later',
            buttonNegative: 'Cancel',
            buttonPositive: 'OK',
          },
        );
        return granted === PermissionsAndroid.RESULTS.GRANTED;
      } else {
        const result = await request(PERMISSIONS.IOS.CAMERA);
        return result === RESULTS.GRANTED;
      }
    } catch (err) {
      console.warn('Camera permission error:', err);
      return false;
    }
  };

  // Request location permission
  const requestLocationPermission = async () => {
    try {
      if (Platform.OS === 'android') {
        // Request fine location permission first
        const fineLocationGranted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
          {
            title: 'Location Permission',
            message: 'This app needs access to your precise location to capture shop location',
            buttonNeutral: 'Ask Me Later',
            buttonNegative: 'Cancel',
            buttonPositive: 'OK',
          },
        );
        
        if (fineLocationGranted !== PermissionsAndroid.RESULTS.GRANTED) {
          // If fine location denied, try coarse location as fallback
          const coarseLocationGranted = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
            {
              title: 'Location Permission',
              message: 'This app needs access to your approximate location to capture shop location',
              buttonNeutral: 'Ask Me Later',
              buttonNegative: 'Cancel',
              buttonPositive: 'OK',
            },
          );
          return coarseLocationGranted === PermissionsAndroid.RESULTS.GRANTED;
        }
        
        return true;
      } else {
        const result = await request(PERMISSIONS.IOS.LOCATION_WHEN_IN_USE);
        return result === RESULTS.GRANTED;
      }
    } catch (err) {
      console.warn('Location permission error:', err);
      return false;
    }
  };

  // Handle camera capture
  const handleTakePhoto = async () => {
    const hasPermission = await requestCameraPermission();
    if (!hasPermission) {
      Alert.alert(
        'Camera Permission Required',
        'Please grant camera permission to take shop photos',
        [{ text: 'OK' }]
      );
      return;
    }

    const options = {
      mediaType: 'photo' as MediaType,
      includeBase64: true,
      maxHeight: 800, // Reduced from 2000 to prevent large images
      maxWidth: 800,  // Reduced from 2000 to prevent large images
      quality: 0.5 as any, // Compressed quality to prevent large files
    };

    launchCamera(options, (response: ImagePickerResponse) => {
      if (response.didCancel || response.errorMessage) {
        return;
      }

      if (response.assets && response.assets[0]) {
        const asset = response.assets[0];
        if (asset.base64) {
          // Check if the base64 image is too large (max 500KB)
          const imageSizeKB = (asset.base64.length * 3) / 4 / 1024;
          console.log(`📷 Image captured - Size: ${imageSizeKB.toFixed(1)}KB`);
          
          if (imageSizeKB > 500) {
            Alert.alert(
              'Image Too Large',
              `The captured image is ${imageSizeKB.toFixed(1)}KB. Please try taking the photo again with better lighting or a simpler background.`,
              [{ text: 'OK' }]
            );
            return;
          }
          
          setShopPhoto(asset.base64);
          setShopPhotoFilename(asset.fileName || `shop_photo_${Date.now()}.jpg`);
          
          Alert.alert(
            'Photo Captured',
            `Shop photo captured successfully! (${imageSizeKB.toFixed(1)}KB)`,
            [{ text: 'OK' }]
          );
        }
      }
    });
  };

  // Handle get current location
  const handleGetLocation = async () => {
    const hasPermission = await requestLocationPermission();
    if (!hasPermission) {
      Alert.alert(
        'Location Permission Required',
        'Please grant location permission to get current location',
        [{ text: 'OK' }]
      );
      return;
    }

    setGettingLocation(true);
    console.log('🗺️ Starting GPS location capture (offline mode supported)...');
    
    // First try with high accuracy settings
    Geolocation.getCurrentPosition(
      (position) => {
        console.log('🗺️ GPS location captured successfully:', position.coords);
        const { latitude, longitude } = position.coords;
        const googleMapsUrl = `https://www.google.com/maps?q=${latitude},${longitude}`;
        setGoogleLocation(googleMapsUrl);
        setGettingLocation(false);
        
        Alert.alert(
          'Location Captured',
          `Location set successfully!\nLat: ${latitude.toFixed(6)}\nLng: ${longitude.toFixed(6)}`,
          [{ text: 'OK' }]
        );
      },
      (error) => {
        console.error('🗺️ High accuracy GPS failed:', error);
        
        // If high accuracy fails, try with lower accuracy (more suitable for offline)
        Geolocation.getCurrentPosition(
          (position) => {
            console.log('🗺️ Low accuracy GPS location captured:', position.coords);
            const { latitude, longitude } = position.coords;
            const googleMapsUrl = `https://www.google.com/maps?q=${latitude},${longitude}`;
            setGoogleLocation(googleMapsUrl);
            setGettingLocation(false);
            
            Alert.alert(
              'Location Captured',
              `Location set successfully (approximate)!\nLat: ${latitude.toFixed(6)}\nLng: ${longitude.toFixed(6)}`,
              [{ text: 'OK' }]
            );
          },
          (lowAccuracyError) => {
            console.error('🗺️ Low accuracy GPS also failed:', lowAccuracyError);
            setGettingLocation(false);
            
            let errorMessage = 'Unable to get current location.';
            if (lowAccuracyError.code === 1) {
              errorMessage = 'Location access denied. Please enable GPS and grant location permission.';
            } else if (lowAccuracyError.code === 2) {
              errorMessage = 'Location unavailable. Please ensure GPS is enabled and try again.';
            } else if (lowAccuracyError.code === 3) {
              errorMessage = 'Location request timed out. Please try again.';
            }
            
            Alert.alert(
              'Location Error',
              `${errorMessage}\n\nYou can continue without location or enter it manually.`,
              [{ text: 'OK' }]
            );
          },
          {
            enableHighAccuracy: false, // Use network/passive location for offline scenarios
            timeout: 30000, // Longer timeout for offline GPS
            maximumAge: 60000, // Accept older location data
          }
        );
      },
      {
        enableHighAccuracy: true,
        timeout: 20000, // Increased timeout for initial attempt
        maximumAge: 10000,
      }
    );
  };

  // Load session route from AsyncStorage
  useEffect(() => {
    const loadSessionRoute = async () => {
      try {
        const routeId = await AsyncStorage.getItem('session_route_id');
        console.log('🏗️ CreateCustomerModal - Raw session_route_id from AsyncStorage:', routeId);

        if (routeId) {
          const parsedRouteId = parseInt(routeId, 10);
          console.log('🏗️ CreateCustomerModal - Parsed session route ID:', parsedRouteId);
          setSessionRouteId(parsedRouteId);
        } else {
          console.log('🏗️ CreateCustomerModal - No session route ID found');
          setSessionRouteId(null);
        }
      } catch (error) {
        console.error('❌ CreateCustomerModal - Error loading session route:', error);
        setSessionRouteId(null);
      }
    };

    if (visible) {
      loadSessionRoute();
    }
  }, [visible]);

  const handleSubmit = async () => {
    // Validate all required fields including location and photo
    const requiredFields = [
      { value: name.trim(), name: 'Customer name' },
      { value: addressCode.trim(), name: 'Address Code' },
      { value: street.trim(), name: 'Street' },
      { value: villageName.trim(), name: 'Village Name' },
      { value: city.trim(), name: 'City' },
      { value: phone.trim(), name: 'Phone Number' },
      { value: googleLocation.trim(), name: 'Location (GPS)' },
      { value: shopPhoto, name: 'Shop Front Photo' },
    ];

    const missingFields = requiredFields.filter(field => !field.value).map(field => field.name);

    if (missingFields.length > 0) {
      Alert.alert(
        'Required Fields Missing',
        `Please fill in the following required fields:\n\n• ${missingFields.join('\n• ')}\n\nNote: Location and Shop Photo are mandatory for customer registration.`,
        [{ text: 'OK' }]
      );
      return;
    }

    // Prevent double submission
    if (loading) {
      console.log('🚫 CreateCustomerModal - Already submitting, ignoring duplicate request');
      return;
    }

    setLoading(true);
    console.log('🏗️ CreateCustomerModal - Starting customer creation process...');
    
    try {
      const newCustomer: Omit<Customer, 'id'> = {
        name: name.trim(),
        phone: phone.trim(),
        mobile: mobile.trim() || undefined,
        email: email.trim() || undefined,
        customer_rank: 1,
        is_company: customerType === 'company',
        route_id: sessionRouteId || undefined,
        // Address fields (4 required fields)
        address_code: addressCode.trim(),
        street_custom: street.trim(),
        village_name: villageName.trim(),
        city_custom: city.trim(),
        // Additional fields
        google_location: googleLocation.trim() || undefined,
        shop_front_photo: shopPhoto || undefined,
        shop_front_photo_filename: shopPhotoFilename || undefined,
        // Note: customer_code will be auto-generated by Odoo with Rep Name
        // Note: is_offline_created and sync_status will be set by CustomerService.createCustomer
        // based on network connectivity
      };

      console.log('🏗️ CreateCustomerModal - Creating customer with data:', {
        name: newCustomer.name,
        route_id: sessionRouteId || 'no route assigned',
        hasPhone: !!newCustomer.phone,
        hasEmail: !!newCustomer.email,
        hasStreet: !!newCustomer.street,
      });

      // Call the parent callback and wait for it to complete
      await onCustomerCreated(newCustomer);
      
      console.log('✅ CreateCustomerModal - Customer creation completed successfully');
      
      // Only close modal if creation was successful
      handleClose(); // Reset form and close modal
      
    } catch (error) {
      console.error('❌ CreateCustomerModal - Error creating customer:', error);
      
      // Show specific error message based on error type
      let errorMessage = 'Failed to create customer';
      if (error instanceof Error) {
        errorMessage = error.message;
      }
      
      Alert.alert(
        'Customer Creation Failed', 
        errorMessage + '\n\nPlease check your internet connection and try again.',
        [
          {
            text: 'OK',
            onPress: () => {
              // Don't close modal on error so user can retry
              console.log('🔄 CreateCustomerModal - User can retry customer creation');
            }
          }
        ]
      );
    } finally {
      setLoading(false);
      console.log('🔓 CreateCustomerModal - Loading state cleared');
    }
  };

  const resetForm = () => {
    setName('');
    setPhone('');
    setMobile('');
    setEmail('');
    // Reset address fields
    setAddressCode('');
    setStreet('');
    setVillageName('');
    setCity('');
    // Reset additional fields
    setGoogleLocation('');
    setShopPhoto(null);
    setShopPhotoFilename('');
    // Reset customer type
    setCustomerType('individual');
  };

  const handleClose = () => {
    resetForm();
    setSessionRouteId(null); // Reset route when modal closes
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="slide"
      onRequestClose={handleClose}
    >
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <View style={styles.header}>
            <TouchableOpacity onPress={handleClose} style={styles.closeButton}>
              <ArrowLeftIcon />
            </TouchableOpacity>
            <Text style={styles.title}>Create Customer</Text>
            <TouchableOpacity
              style={[
                styles.saveButton,
                loading && styles.saveButtonDisabled,
              ]}
              onPress={handleSubmit}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Icon name="check" size={16} color="#fff" />
                  <Text style={styles.saveButtonText}>Save</Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.form} showsVerticalScrollIndicator={false}>
            {/* Required Fields Notice */}
            <View style={styles.noticeContainer}>
              <Icon name="info" size={16} color="#e74c3c" />
              <Text style={styles.noticeText}>
                Fields marked with * are required. Location and Shop Photo are mandatory for customer registration.
              </Text>
            </View>

            {/* Customer Name */}
            <View style={styles.inputGroup}>
              <View style={styles.labelContainer}>
                <Icon name="person" size={16} color="#666" />
                <Text style={styles.label}>Customer Name *</Text>
              </View>
              <TextInput
                style={styles.input}
                value={name}
                onChangeText={setName}
                placeholder={customerType === 'company' ? 'Company name' : 'Customer name'}
                autoFocus
              />
            </View>

            {/* Customer Type Selection */}
            <View style={styles.inputGroup}>
              <View style={styles.labelContainer}>
                <Icon name="business" size={16} color="#666" />
                <Text style={styles.label}>Customer Type *</Text>
              </View>
              <View style={styles.typeSelectionContainer}>
                <TouchableOpacity
                  style={[
                    styles.typeButton,
                    customerType === 'individual' && styles.typeButtonActive,
                  ]}
                  onPress={() => setCustomerType('individual')}
                >
                  <Icon 
                    name="person" 
                    size={20} 
                    color={customerType === 'individual' ? '#fff' : '#875A7B'} 
                  />
                  <Text style={[
                    styles.typeButtonText,
                    customerType === 'individual' && styles.typeButtonTextActive,
                  ]}>
                    Individual
                  </Text>
                </TouchableOpacity>
                
                <TouchableOpacity
                  style={[
                    styles.typeButton,
                    customerType === 'company' && styles.typeButtonActive,
                  ]}
                  onPress={() => setCustomerType('company')}
                >
                  <Icon 
                    name="business" 
                    size={20} 
                    color={customerType === 'company' ? '#fff' : '#875A7B'} 
                  />
                  <Text style={[
                    styles.typeButtonText,
                    customerType === 'company' && styles.typeButtonTextActive,
                  ]}>
                    Company
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Address Fields - 4 Required Fields */}
            <View style={styles.sectionHeader}>
              <Icon name="location-on" size={18} color="#875A7B" />
              <Text style={styles.sectionTitle}>Address Information</Text>
            </View>

            <View style={styles.inputGroup}>
              <View style={styles.labelContainer}>
                <Icon name="place" size={16} color="#666" />
                <Text style={styles.label}>Address Code *</Text>
              </View>
              <TextInput
                style={styles.input}
                value={addressCode}
                onChangeText={setAddressCode}
                placeholder="Address code"
              />
            </View>

            <View style={styles.inputGroup}>
              <View style={styles.labelContainer}>
                <Icon name="location-on" size={16} color="#666" />
                <Text style={styles.label}>Street *</Text>
              </View>
              <TextInput
                style={styles.input}
                value={street}
                onChangeText={setStreet}
                placeholder="Street address"
              />
            </View>

            <View style={styles.inputGroup}>
              <View style={styles.labelContainer}>
                <Icon name="location-city" size={16} color="#666" />
                <Text style={styles.label}>Village Name *</Text>
              </View>
              <TextInput
                style={styles.input}
                value={villageName}
                onChangeText={setVillageName}
                placeholder="Village name"
              />
            </View>

            <View style={styles.inputGroup}>
              <View style={styles.labelContainer}>
                <Icon name="location-city" size={16} color="#666" />
                <Text style={styles.label}>City *</Text>
              </View>
              <TextInput
                style={styles.input}
                value={city}
                onChangeText={setCity}
                placeholder="City name"
              />
            </View>

            {/* Phone Numbers */}
            <View style={styles.sectionHeader}>
              <Icon name="phone" size={18} color="#875A7B" />
              <Text style={styles.sectionTitle}>Contact Information</Text>
            </View>

            <View style={styles.inputGroup}>
              <View style={styles.labelContainer}>
                <Icon name="phone" size={16} color="#666" />
                <Text style={styles.label}>Phone Number 1 *</Text>
              </View>
              <TextInput
                style={styles.input}
                value={phone}
                onChangeText={setPhone}
                placeholder="Primary phone number"
                keyboardType="phone-pad"
              />
            </View>

            <View style={styles.inputGroup}>
              <View style={styles.labelContainer}>
                <Icon name="smartphone" size={16} color="#666" />
                <Text style={styles.label}>Phone Number 2</Text>
              </View>
              <TextInput
                style={styles.input}
                value={mobile}
                onChangeText={setMobile}
                placeholder="Secondary phone number"
                keyboardType="phone-pad"
              />
            </View>

            <View style={styles.inputGroup}>
              <View style={styles.labelContainer}>
                <Icon name="email" size={16} color="#666" />
                <Text style={styles.label}>Email</Text>
              </View>
              <TextInput
                style={styles.input}
                value={email}
                onChangeText={setEmail}
                placeholder="Email address"
                keyboardType="email-address"
                autoCapitalize="none"
              />
            </View>

            {/* Additional Information */}
            <View style={styles.sectionHeader}>
              <Icon name="info" size={18} color="#875A7B" />
              <Text style={styles.sectionTitle}>Additional Information</Text>
            </View>

            <View style={styles.inputGroup}>
              <View style={styles.labelContainer}>
                <Icon name="location-on" size={16} color="#666" />
                <Text style={styles.label}>Google Location *</Text>
                <Text style={styles.requiredIndicator}>(Required)</Text>
              </View>
              <View style={styles.locationContainer}>
                <TextInput
                  style={[
                    styles.input,
                    styles.locationInput,
                    !googleLocation.trim() && styles.requiredField,
                  ]}
                  value={googleLocation}
                  onChangeText={setGoogleLocation}
                  placeholder="Tap GPS icon to get current location or enter manually"
                  placeholderTextColor={!googleLocation.trim() ? '#e74c3c' : '#999'}
                  autoCapitalize="none"
                />
                <TouchableOpacity
                  style={[styles.locationButton, gettingLocation && styles.locationButtonDisabled]}
                  onPress={handleGetLocation}
                  disabled={gettingLocation}
                >
                  {gettingLocation ? (
                    <ActivityIndicator size="small" color="#875A7B" />
                  ) : (
                    <Icon name="my-location" size={20} color="#875A7B" />
                  )}
                </TouchableOpacity>
              </View>
              {googleLocation && (
                <Text style={styles.locationHint}>
                  📍 Location captured successfully
                </Text>
              )}
            </View>

            <View style={styles.inputGroup}>
              <View style={styles.labelContainer}>
                <Icon name="photo-camera" size={16} color="#666" />
                <Text style={styles.label}>Shop Front Photo *</Text>
                <Text style={styles.requiredIndicator}>(Required)</Text>
              </View>
              <TouchableOpacity
                style={[
                  styles.photoButton,
                  !shopPhoto && styles.requiredPhotoButton,
                ]}
                onPress={handleTakePhoto}
              >
                <Icon name="add-a-photo" size={20} color="#875A7B" />
                <Text style={styles.photoButtonText}>
                  {shopPhoto ? 'Change Photo' : 'Take Shop Photo'}
                </Text>
              </TouchableOpacity>
              {shopPhoto && (
                <View style={styles.photoPreview}>
                  <Image 
                    source={{ uri: `data:image/jpeg;base64,${shopPhoto}` }} 
                    style={styles.previewImage}
                  />
                  <TouchableOpacity
                    style={styles.removePhotoButton}
                    onPress={() => {
                      setShopPhoto(null);
                      setShopPhotoFilename('');
                    }}
                  >
                    <Icon name="delete" size={16} color="#ff4444" />
                  </TouchableOpacity>
                </View>
              )}
            </View>

            {sessionRouteId && (
              <View style={styles.infoGroup}>
                <View style={styles.labelContainer}>
                  <Icon name="route" size={16} color="#875A7B" />
                  <Text style={styles.infoLabel}>Route Assignment</Text>
                </View>
                <Text style={styles.infoText}>
                  This customer will be assigned to Route {sessionRouteId}
                </Text>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderRadius: 8,
    width: '90%',
    maxWidth: 500,
    maxHeight: '90%',
    elevation: 5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  closeButton: {
    padding: 8,
    borderRadius: 4,
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
    color: '#333',
  },
  saveButton: {
    backgroundColor: '#875A7B',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 4,
    minWidth: 80,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
  },
  saveButtonText: {
    color: '#fff',
    fontWeight: '600',
    marginLeft: 4,
  },
  saveButtonDisabled: {
    opacity: 0.6,
  },
  form: {
    padding: 16,
  },
  inputGroup: {
    marginBottom: 16,
  },
  labelContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  label: {
    fontSize: 14,
    color: '#666',
    marginLeft: 4,
  },
  requiredIndicator: {
    fontSize: 12,
    color: '#e74c3c',
    fontWeight: '500',
    marginLeft: 4,
  },
  requiredField: {
    borderColor: '#e74c3c',
    borderWidth: 1.5,
  },
  requiredPhotoButton: {
    borderColor: '#e74c3c',
    borderWidth: 2,
    backgroundColor: '#ffeaea',
  },
  noticeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff3cd',
    borderColor: '#ffeaa7',
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  noticeText: {
    fontSize: 13,
    color: '#856404',
    marginLeft: 8,
    flex: 1,
    lineHeight: 18,
  },
  input: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 4,
    padding: 12,
    fontSize: 16,
    backgroundColor: '#fff',
  },
  infoGroup: {
    marginBottom: 16,
    backgroundColor: '#f8f9fa',
    padding: 12,
    borderRadius: 4,
    borderLeftWidth: 3,
    borderLeftColor: '#875A7B',
  },
  infoLabel: {
    fontSize: 14,
    color: '#875A7B',
    marginLeft: 4,
    fontWeight: '600',
  },
  infoText: {
    fontSize: 14,
    color: '#666',
    marginTop: 4,
    fontStyle: 'italic',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 20,
    marginBottom: 12,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#875A7B',
    marginLeft: 8,
  },
  photoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#875A7B',
    borderRadius: 4,
    padding: 12,
    borderStyle: 'dashed',
    backgroundColor: '#f8f9fa',
  },
  photoButtonText: {
    fontSize: 14,
    color: '#875A7B',
    marginLeft: 8,
    fontWeight: '500',
  },
  locationContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  locationInput: {
    flex: 1,
    marginRight: 8,
  },
  locationButton: {
    backgroundColor: '#f8f9fa',
    borderWidth: 1,
    borderColor: '#875A7B',
    borderRadius: 4,
    padding: 12,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 48,
  },
  photoPreview: {
    marginTop: 12,
    position: 'relative',
    alignItems: 'center',
  },
  previewImage: {
    width: 150,
    height: 150,
    borderRadius: 8,
    resizeMode: 'cover',
  },
  removePhotoButton: {
    position: 'absolute',
    top: 5,
    right: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    borderRadius: 12,
    padding: 4,
  },
  locationButtonDisabled: {
    opacity: 0.6,
  },
  locationHint: {
    fontSize: 12,
    color: '#28a745',
    fontStyle: 'italic',
    marginTop: 4,
  },
  typeSelectionContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  typeButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: '#875A7B',
    borderRadius: 8,
    backgroundColor: '#f8f9fa',
  },
  typeButtonActive: {
    backgroundColor: '#875A7B',
    borderColor: '#875A7B',
  },
  typeButtonText: {
    fontSize: 14,
    color: '#875A7B',
    fontWeight: '500',
    marginLeft: 8,
  },
  typeButtonTextActive: {
    color: '#fff',
  },
});

export default CreateCustomerModal;

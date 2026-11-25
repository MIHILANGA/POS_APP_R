import React, { useState, useEffect, useRef } from 'react';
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
  Animated,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { launchCamera, ImagePickerResponse, MediaType } from 'react-native-image-picker';
import { request, PERMISSIONS, RESULTS } from 'react-native-permissions';
import { Customer } from '../services/CustomerService';

import { LocationButton } from './LocationButton';
import NetworkGuard from './NetworkGuard';
import MobileFeatureConfigService from '../services/MobileFeatureConfigService';

interface CreateCustomerModalProps {
  visible: boolean;
  onClose: () => void;
  onCustomerCreated: (customer: Omit<Customer, 'id'>) => void;
  existingCustomers: Customer[];
}

const CreateCustomerModal = ({ visible, onClose, onCustomerCreated, existingCustomers }: CreateCustomerModalProps) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [addressCode, setAddressCode] = useState('');
  const [street, setStreet] = useState('');
  const [villageName, setVillageName] = useState('');
  const [city, setCity] = useState('');
  const [googleLocation, setGoogleLocation] = useState('');
  const [shopPhoto, setShopPhoto] = useState<string | null>(null);
  const [shopPhotoFilename, setShopPhotoFilename] = useState('');
  const shopPhotoRef = useRef<string | null>(null);
  const [customerType, setCustomerType] = useState<'individual' | 'company'>('individual');
  const [loading, setLoading] = useState(false);
  const [sessionRouteId, setSessionRouteId] = useState<number | null>(null);
  const [_gettingLocation, _setGettingLocation] = useState(false);
  const [showGPSLoading, setShowGPSLoading] = useState(false);
  const [gpsLoadingMessage, setGpsLoadingMessage] = useState('');

  const pulseAnim = useRef(new Animated.Value(1)).current;
  const rotateAnim = useRef(new Animated.Value(0)).current;
  const gpsLoadingTimeoutsRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const gpsLocationRequestIdRef = useRef(0);

  const clearGpsLoadingTimeouts = () => {
    gpsLoadingTimeoutsRef.current.forEach(timeoutId => clearTimeout(timeoutId));
    gpsLoadingTimeoutsRef.current = [];
  };

  const stopGpsLoading = () => {
    gpsLocationRequestIdRef.current = 0;
    clearGpsLoadingTimeouts();
    setShowGPSLoading(false);
    setGpsLoadingMessage('');
    console.log('🛰️ GPS Loading stopped and Request ID cleared');
  };

  const stopGpsUIOnly = () => {
    clearGpsLoadingTimeouts();
    setShowGPSLoading(false);
    setGpsLoadingMessage('');
    console.log('🛰️ GPS UI closed (Request ID preserved)');
  };


  useEffect(() => {
    if (showGPSLoading) {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1.2,
            duration: 800,
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 800,
            useNativeDriver: true,
          }),
        ])
      ).start();

      Animated.loop(
        Animated.timing(rotateAnim, {
          toValue: 1,
          duration: 2000,
          useNativeDriver: true,
        })
      ).start();
    } else {
      pulseAnim.setValue(1);
      rotateAnim.setValue(0);
    }
  }, [showGPSLoading, pulseAnim, rotateAnim]);

  useEffect(() => {
    if (!visible) {
      stopGpsLoading();
    }
  }, [visible]);

  useEffect(() => {
    return () => {
      stopGpsLoading();
    };
  }, []);

  const spin = rotateAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  const normalizeName = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');
  const normalizePhone = (value: string) => {
    const digitsOnly = value.replace(/\D/g, '');
    return digitsOnly || value.trim().toLowerCase();
  };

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
      maxHeight: 800,
      maxWidth: 800,
      quality: 0.5 as any,
    };

    launchCamera(options, (response: ImagePickerResponse) => {
      if (response.didCancel || response.errorMessage) {
        return;
      }

      if (response.assets && response.assets[0]) {
        const asset = response.assets[0];
        if (asset.base64) {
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
          shopPhotoRef.current = asset.base64 || null;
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
    const featConfig = MobileFeatureConfigService.getCachedConfig();
    const isLocationMandatory = featConfig.app_enable_customer_creation_geolocation && featConfig.app_require_customer_creation_geolocation;

    const requiredFields = [
      { value: name.trim(), name: 'Customer name' },
      { value: addressCode.trim(), name: 'Address Code' },
      { value: street.trim(), name: 'Street' },
      { value: villageName.trim(), name: 'Village Name' },
      { value: city.trim(), name: 'City' },
      { value: phone.trim(), name: 'Phone Number' },
      ...(isLocationMandatory ? [{ value: googleLocation.trim(), name: 'Location (GPS)' }] : []),
      { value: shopPhoto, name: 'Shop Front Photo' },
    ];

    const missingFields = requiredFields.filter(field => !field.value).map(field => field.name);

    if (missingFields.length > 0) {
      Alert.alert(
        'Required Fields Missing',
        `Please fill in the following required fields:\n\n• ${missingFields.join('\n• ')}\n\nNote: ${isLocationMandatory ? 'Location and ' : ''}Shop Photo ${isLocationMandatory ? 'are' : 'is'} mandatory for customer registration.`,
        [{ text: 'OK' }]
      );
      return;
    }

    const enteredName = normalizeName(name);
    const enteredPhones = [phone, mobile]
      .map(value => normalizePhone(value || ''))
      .filter(value => !!value);

    const duplicateByName = existingCustomers.find(customer =>
      normalizeName(customer.name || '') === enteredName
    );

    const duplicateByPhone = existingCustomers.find(customer => {
      const customerPhones = [customer.phone, customer.mobile]
        .map(value => normalizePhone(value || ''))
        .filter(value => !!value);

      return enteredPhones.some(inputPhone => customerPhones.includes(inputPhone));
    });

    if (duplicateByName || duplicateByPhone) {
      const duplicateReason = duplicateByName
        ? `A customer with name "${name.trim()}" already exists.`
        : `A customer with phone number "${phone.trim()}" already exists.`;

      Alert.alert(
        'Customer Already Exists',
        `${duplicateReason}\n\nPlease use the existing customer instead of creating a duplicate.`,
        [{ text: 'OK' }]
      );
      return;
    }

    if (loading) {
      console.log('🚫 CreateCustomerModal - Already submitting, ignoring duplicate request');
      return;
    }

    setLoading(true);
    console.log('🏗️ CreateCustomerModal - Starting customer creation process...');

    try {
      // ONLINE DUPLICATE CHECK (Aggressive layer)
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const sessionId = await AsyncStorage.getItem('session_id');

      if (serverAddress && sessionId) {
        console.log('📡 Performing online duplicate check before creation...');
        try {
          // Import OdooSyncService dynamically or ensure it's imported at top
          const { OdooSyncService } = require('../services/SyncService');
          const onlineDuplicate = await OdooSyncService.searchCustomerInOdoo(
            serverAddress,
            sessionId,
            name.trim(),
            phone.trim(),
            email.trim()
          );

          if (onlineDuplicate) {
            setLoading(false);
            Alert.alert(
              'Customer Already Exists in Odoo',
              `A customer named "${onlineDuplicate.name}" (ID: ${onlineDuplicate.id}) already exists in the backend database.\n\nPlease close this modal and search for the existing customer instead.`,
              [{ text: 'OK' }]
            );
            return;
          }
        } catch (onlineError) {
          console.warn('⚠️ Online duplicate check failed (probably offline), proceeding with local checks:', onlineError);
        }
      }

      const clientId = `c-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
      const createdAt = new Date().toISOString();

      // If we captured photo in the UI, persist it separately to avoid AsyncStorage size issues
      let photoRef: string | undefined = undefined;
      if (shopPhotoRef.current) {
        try {
          photoRef = `customer_photo:${clientId}`;
          await AsyncStorage.setItem(photoRef, shopPhotoRef.current);
          console.log(`📦 CreateCustomerModal - Persisted shop photo to key ${photoRef}`);
        } catch (err) {
          console.warn('⚠️ CreateCustomerModal - Failed to persist shop photo separately:', err);
          photoRef = undefined;
        }
      }

      const newCustomer: Omit<Customer, 'id'> & { client_id?: string; shop_front_photo_ref?: string; created_offline_at?: string } = {
        name: name.trim(),
        phone: phone.trim(),
        mobile: mobile.trim() || undefined,
        email: email.trim() || undefined,
        customer_rank: 1,
        is_company: customerType === 'company',
        route_id: sessionRouteId || undefined,
        address_code: addressCode.trim(),
        street_custom: street.trim(),
        village_name: villageName.trim(),
        city_custom: city.trim(),
        google_location: (shopPhotoRef.current ? googleLocation.trim() : googleLocation.trim()) || undefined,
        // store a reference to the photo (actual base64 kept under customer_photo:<clientId>)
        shop_front_photo: photoRef ? undefined : shopPhoto || undefined,
        shop_front_photo_ref: photoRef,
        shop_front_photo_filename: shopPhotoFilename || undefined,
        client_id: clientId,
        created_offline_at: createdAt,
      };

      console.log('🏗️ CreateCustomerModal - Creating customer with data:', {
        name: newCustomer.name,
        route_id: sessionRouteId || 'no route assigned',
        hasPhone: !!newCustomer.phone,
        hasEmail: !!newCustomer.email,
        hasStreet: !!newCustomer.street,
      });
      await onCustomerCreated(newCustomer);

      console.log('✅ CreateCustomerModal - Customer creation completed successfully');

      handleClose();

    } catch (error) {
      console.error('❌ CreateCustomerModal - Error creating customer:', error);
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
              console.log('🔄 CreateCustomerModal - User can retry customer creation');
            },
          },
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
    setAddressCode('');
    setStreet('');
    setVillageName('');
    setCity('');
    setGoogleLocation('');
    setShopPhoto(null);
    setShopPhotoFilename('');
    shopPhotoRef.current = null;
    setCustomerType('individual');
  };

  const handleClose = () => {
    stopGpsLoading();
    resetForm();
    setSessionRouteId(null);
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="slide"
      onRequestClose={handleClose}
    >
      <NetworkGuard enabled={visible}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.header}>
              <TouchableOpacity onPress={handleClose} style={styles.closeButton}>
                <Text style={styles.closeButtonText}>←</Text>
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
                    <Text style={styles.saveButtonText}>Save</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.form} showsVerticalScrollIndicator={false}>
              <View style={styles.noticeContainer}>
                <Text style={styles.noticeText}>
                  Fields marked with * are required. Location and Shop Photo are mandatory for customer registration.
                </Text>
              </View>

              <View style={styles.inputGroup}>
                <View style={styles.labelContainer}>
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

              <View style={styles.inputGroup}>
                <View style={styles.labelContainer}>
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
                    <Text style={[
                      styles.typeButtonText,
                      customerType === 'company' && styles.typeButtonTextActive,
                    ]}>
                      Company
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Address Information</Text>
              </View>

              <View style={styles.inputGroup}>
                <View style={styles.labelContainer}>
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
                  <Text style={styles.label}>City *</Text>
                </View>
                <TextInput
                  style={styles.input}
                  value={city}
                  onChangeText={setCity}
                  placeholder="City name"
                />
              </View>

              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Contact Information</Text>
              </View>

              <View style={styles.inputGroup}>
                <View style={styles.labelContainer}>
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
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Additional Information</Text>
              </View>

              <View style={styles.inputGroup}>
                <View style={styles.labelContainer}>
                  <Text style={styles.label}>
                    Google Location {MobileFeatureConfigService.getCachedConfig().app_require_customer_creation_geolocation ? '*' : ''}
                  </Text>
                  <Text style={styles.requiredIndicator}>
                    {MobileFeatureConfigService.getCachedConfig().app_require_customer_creation_geolocation ? '(Required - Must be accurate)' : '(Optional)'}
                  </Text>
                </View>
                <Text style={styles.locationWarning}>
                  ⚠️ Important: This location will be used to verify customer visits. Ensure you are at the customer's actual location before capturing coordinates.\n\n📡 Using A-GPS (GPS + WiFi + Cell towers) for high accuracy positioning.
                </Text>
                <View style={styles.locationContainer}>
                  <TextInput
                    style={[
                      styles.input,
                      styles.locationInput,
                      MobileFeatureConfigService.getCachedConfig().app_require_customer_creation_geolocation && !googleLocation.trim() && styles.requiredField,
                    ]}
                    value={googleLocation}
                    onChangeText={setGoogleLocation}
                    placeholder="Tap GPS button to get accurate location"
                    placeholderTextColor={MobileFeatureConfigService.getCachedConfig().app_require_customer_creation_geolocation && !googleLocation.trim() ? '#e74c3c' : '#9CA3AF'}
                    autoCapitalize="none"
                    editable={false}
                  />
                  <LocationButton
                    onLocationCaptured={(googleMapsUrl) => {
                      setGoogleLocation(googleMapsUrl);
                      stopGpsLoading();
                      console.log('✅ Location applied to form');
                    }}

                    onLocationStart={() => {
                      const requestId = Date.now();
                      gpsLocationRequestIdRef.current = requestId;
                      setShowGPSLoading(true);
                      setGpsLoadingMessage('🛰️ Acquiring A-GPS Signal...');
                      console.log(`📍 GPS Request started: ${requestId}`);


                      const t1 = setTimeout(() => {
                        if (gpsLocationRequestIdRef.current === requestId) {
                          setGpsLoadingMessage('📡 Connecting GPS + WiFi + Cell Towers...');
                        }
                      }, 1000);

                      const t2 = setTimeout(() => {
                        if (gpsLocationRequestIdRef.current === requestId) {
                          setGpsLoadingMessage('📍 Getting High Accuracy Position...');
                        }
                      }, 3000);

                      gpsLoadingTimeoutsRef.current = [t1, t2];
                    }}
                    onLocationEnd={() => {
                      stopGpsUIOnly();
                    }}

                    onProgress={(accuracy) => {
                      setGpsLoadingMessage(`🛰️ Accuracy: ±${accuracy.toFixed(0)}m\n(Target: ±50m or better)`);
                    }}
                    disabled={loading}
                    style={styles.locationButton}
                  />
                </View>
                {googleLocation && (
                  <View style={styles.locationSuccessContainer}>
                    <Text style={styles.locationHint}>
                      ✅ Location captured successfully
                    </Text>
                    <Text style={styles.locationCoords}>
                      {googleLocation}
                    </Text>
                    <TouchableOpacity
                      style={styles.recaptureButton}
                      onPress={() => {
                        setGoogleLocation('');
                        console.log('📍 Location cleared - ready for recapture');
                      }}
                    >
                      <Text style={styles.recaptureButtonText}>📍 Recapture Location</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>

              <View style={styles.inputGroup}>
                <View style={styles.labelContainer}>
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
                      <Text style={styles.deleteButtonText}>×</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>

              {sessionRouteId && (
                <View style={styles.infoGroup}>
                  <View style={styles.labelContainer}>
                    <Text style={styles.infoLabel}>Route Assignment</Text>
                  </View>
                  <Text style={styles.infoText}>
                    This customer will be assigned to Route {sessionRouteId}
                  </Text>
                </View>
              )}
            </ScrollView>

            {showGPSLoading && (
              <View style={styles.gpsLoadingOverlay}>
                <View style={styles.gpsLoadingModal}>
                  <Animated.View
                    style={[
                      styles.gpsIconContainer,
                      {
                        transform: [
                          { scale: pulseAnim },
                          { rotate: spin },
                        ],
                      },
                    ]}
                  >
                    <Text style={styles.gpsIcon}>📡</Text>
                  </Animated.View>

                  <Text style={styles.gpsLoadingText}>
                    Capturing Customer Location
                  </Text>

                  <Text style={styles.gpsLoadingSubtext}>
                    {gpsLoadingMessage}
                    {'\n'}📡 A-GPS: GPS + WiFi + Cell Towers
                    {'\n'}Please wait 8-15 seconds...
                  </Text>

                  <ActivityIndicator
                    size="large"
                    color="#875A7B"
                    style={styles.gpsSpinner}
                  />
                </View>
              </View>
            )}
          </View>
        </View>
      </NetworkGuard>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(32, 18, 28, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderRadius: 14,
    width: '90%',
    maxWidth: 500,
    maxHeight: '90%',
    elevation: 10,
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
    borderBottomColor: '#E3DCE1',
  },
  closeButton: {
    padding: 8,
    borderRadius: 16,
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
    color: '#2F2F2F',
  },
  saveButton: {
    backgroundColor: '#875A7B',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 16,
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
    color: '#6B7280',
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
    borderRadius: 14,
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
    borderColor: '#E3DCE1',
    borderRadius: 16,
    padding: 12,
    fontSize: 16,
    backgroundColor: '#fff',
  },
  infoGroup: {
    marginBottom: 16,
    backgroundColor: '#FAF9FB',
    padding: 12,
    borderRadius: 16,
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
    color: '#6B7280',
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
    borderBottomColor: '#E3DCE1',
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
    borderRadius: 16,
    padding: 12,
    borderStyle: 'dashed',
    backgroundColor: '#FAF9FB',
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
    backgroundColor: '#FAF9FB',
    borderWidth: 1,
    borderColor: '#875A7B',
    borderRadius: 16,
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
    borderRadius: 14,
    resizeMode: 'cover',
  },
  removePhotoButton: {
    position: 'absolute',
    top: 5,
    right: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    borderRadius: 18,
    padding: 4,
  },
  locationButtonDisabled: {
    opacity: 0.6,
  },
  locationHint: {
    fontSize: 12,
    color: '#4F9D69',
    fontStyle: 'italic',
    marginTop: 4,
  },
  locationWarning: {
    fontSize: 12,
    color: '#856404',
    backgroundColor: '#fff3cd',
    padding: 8,
    borderRadius: 16,
    marginBottom: 8,
    lineHeight: 16,
  },
  locationSuccessContainer: {
    marginTop: 8,
    padding: 12,
    backgroundColor: '#F3EEF2',
    borderRadius: 16,
    borderLeftWidth: 4,
    borderLeftColor: '#4F9D69',
  },
  locationCoords: {
    fontSize: 11,
    color: '#155724',
    marginTop: 4,
    fontFamily: 'monospace',
  },
  recaptureButton: {
    marginTop: 8,
    padding: 8,
    backgroundColor: '#875A7B',
    borderRadius: 16,
    alignItems: 'center',
  },
  recaptureButtonText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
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
    borderRadius: 14,
    backgroundColor: '#FAF9FB',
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
  deleteButtonText: {
    color: '#ff4444',
    fontSize: 14,
    fontWeight: 'bold',
  },
  closeButtonText: {
    fontSize: 18,
    color: '#875A7B',
    fontWeight: 'bold',
  },
  gpsLoadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(32, 18, 28, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 9999,
  },
  gpsLoadingModal: {
    backgroundColor: 'white',
    borderRadius: 20,
    padding: 30,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 8,
    minWidth: 280,
  },
  gpsIconContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#875A7B',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  gpsIcon: {
    fontSize: 40,
  },
  gpsLoadingText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#2F2F2F',
    textAlign: 'center',
    marginBottom: 10,
  },
  gpsLoadingSubtext: {
    fontSize: 14,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 20,
  },
  gpsSpinner: {
    marginTop: 15,
  },
});

export default CreateCustomerModal;



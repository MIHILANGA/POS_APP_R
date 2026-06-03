import React, { useState, useEffect, useCallback } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    FlatList,
    ActivityIndicator,
    Modal,
    TextInput,
    Alert,
    SafeAreaView,
    KeyboardAvoidingView,
    Platform,
} from 'react-native';
import { useDispatch } from 'react-redux';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { setVerified } from '../store/authSlice';
import { appColors, appRadii, appSpacing, appTypography } from '../theme/appTheme';
import { useAppTheme } from '../theme/ThemeProvider';
import {
    LockIcon,
    ArrowRightIcon,
    CloseIcon,
    SearchIcon,
    RefreshIcon,
    GridIcon,
} from '../components/common/SvgIcons';

const SessionSelectionScreen = () => {
    const { themeColors } = useAppTheme();
    const dispatch = useDispatch();

    const [configs, setConfigs] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');

    const [selectedConfig, setSelectedConfig] = useState<any>(null);
    const [showPasswordModal, setShowPasswordModal] = useState(false);
    const [password, setPassword] = useState('');
    const [verifying, setVerifying] = useState(false);

    const fetchConfigs = useCallback(async () => {
        setLoading(true);
        try {
            const serverAddress = await AsyncStorage.getItem('lastServerAddress');
            const session_id = await AsyncStorage.getItem('session_id');

            if (!serverAddress || !session_id) {
                Alert.alert('Error', 'Missing session information. Please log in again.');
                return;
            }

            const payload = {
                jsonrpc: '2.0',
                method: 'call',
                params: {
                    model: 'pos.config',
                    method: 'search_read',
                    args: [],
                    kwargs: {
                        fields: ['id', 'name', 'pos_app_user_password'],
                    },
                },
                id: new Date().getTime(),
            };

            const response = await fetch(`${serverAddress}/web/dataset/call_kw/pos.config/search_read`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Cookie': `session_id=${session_id}`,
                },
                body: JSON.stringify(payload),
                credentials: 'include',
            });

            const data = await response.json();
            if (data.result) {
                setConfigs(data.result);
            } else if (data.error) {
                console.error('Odoo error:', data.error);
                Alert.alert('Error', 'Failed to fetch POS configurations.');
            }
        } catch (error) {
            console.error('Fetch error:', error);
            Alert.alert('Error', 'Could not connect to server.');
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useEffect(() => {
        fetchConfigs();
    }, [fetchConfigs]);

    const handleSelectConfig = (config: any) => {
        setSelectedConfig(config);
        setShowPasswordModal(true);
        setPassword('');
    };

    const handleVerifyPassword = () => {
        if (!selectedConfig) return;

        setVerifying(true);
        // The password from Odoo is in selectedConfig.pos_app_user_password
        // We check if it matches the entered password.

        setTimeout(() => {
            if (password === selectedConfig.pos_app_user_password) {
                dispatch(setVerified({ configId: selectedConfig.id }));
                setShowPasswordModal(false);
            } else {
                Alert.alert('Verification Failed', 'Incorrect password for this session.');
            }
            setVerifying(false);
        }, 500); // Small delay for UX
    };

    const filteredConfigs = configs.filter(config =>
        config.name.toLowerCase().includes(searchQuery.toLowerCase())
    );

    const renderConfigItem = ({ item }: { item: any }) => (
        <TouchableOpacity
            style={styles.configItem}
            onPress={() => handleSelectConfig(item)}
        >
            <View style={styles.configIconContainer}>
                <GridIcon width={24} height={24} color={appColors.primary} />
            </View>
            <View style={styles.configInfo}>
                <Text style={styles.configName}>{item.name}</Text>
                <Text style={styles.configId}>ID: {item.id}</Text>
            </View>
            <ArrowRightIcon width={20} height={20} color={appColors.textSoft} />
        </TouchableOpacity>
    );

    return (
        <SafeAreaView style={styles.container}>
            <View style={styles.header}>
                <Text style={styles.title}>Select Session</Text>
                <Text style={styles.subtitle}>Choose a POS configuration to continue</Text>
            </View>

            <View style={styles.searchContainer}>
                <View style={styles.searchInputWrapper}>
                    <SearchIcon width={20} height={20} color={appColors.textMuted} />
                    <TextInput
                        style={styles.searchInput}
                        placeholder="Search configurations..."
                        value={searchQuery}
                        onChangeText={setSearchQuery}
                        placeholderTextColor={appColors.textSoft}
                    />
                    {searchQuery !== '' && (
                        <TouchableOpacity onPress={() => setSearchQuery('')}>
                            <CloseIcon width={18} height={18} color={appColors.textSoft} />
                        </TouchableOpacity>
                    )}
                </View>
                <TouchableOpacity style={styles.refreshButton} onPress={fetchConfigs} disabled={loading}>
                    {loading ? (
                        <ActivityIndicator size="small" color={appColors.primary} />
                    ) : (
                        <RefreshIcon width={22} height={22} color={appColors.primary} />
                    )}
                </TouchableOpacity>
            </View>

            {loading && configs.length === 0 ? (
                <View style={styles.centerContainer}>
                    <ActivityIndicator size="large" color={appColors.primary} />
                    <Text style={styles.loadingText}>Fetching configurations...</Text>
                </View>
            ) : (
                <FlatList
                    data={filteredConfigs}
                    keyExtractor={(item) => item.id.toString()}
                    renderItem={renderConfigItem}
                    contentContainerStyle={styles.listContent}
                    onRefresh={fetchConfigs}
                    refreshing={refreshing}
                    ListEmptyComponent={
                        <View style={styles.centerContainer}>
                            <Text style={styles.emptyText}>No configurations found.</Text>
                        </View>
                    }
                />
            )}

            <Modal
                visible={showPasswordModal}
                transparent={true}
                animationType="fade"
                onRequestClose={() => setShowPasswordModal(false)}
            >
                <KeyboardAvoidingView
                    behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                    style={styles.modalOverlay}
                >
                    <View style={styles.modalContent}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Enter Password</Text>
                            <TouchableOpacity onPress={() => setShowPasswordModal(false)}>
                                <CloseIcon width={24} height={24} color={appColors.textMuted} />
                            </TouchableOpacity>
                        </View>

                        <View style={styles.modalBody}>
                            <Text style={styles.modalSubtitle}>
                                Verification required for {selectedConfig?.name}
                            </Text>

                            <View style={styles.passwordInputContainer}>
                                <LockIcon width={20} height={20} color={appColors.textSoft} />
                                <TextInput
                                    style={styles.passwordInput}
                                    placeholder="Enter session password"
                                    secureTextEntry
                                    value={password}
                                    onChangeText={setPassword}
                                    autoFocus
                                />
                            </View>

                            <TouchableOpacity
                                style={[styles.verifyButton, verifying && styles.verifyButtonDisabled]}
                                onPress={handleVerifyPassword}
                                disabled={verifying || !password}
                            >
                                {verifying ? (
                                    <ActivityIndicator size="small" color="#fff" />
                                ) : (
                                    <Text style={styles.verifyButtonText}>Verify & Continue</Text>
                                )}
                            </TouchableOpacity>
                        </View>
                    </View>
                </KeyboardAvoidingView>
            </Modal>
        </SafeAreaView>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: appColors.background,
    },
    header: {
        padding: appSpacing.xl,
        paddingBottom: appSpacing.md,
    },
    title: {
        fontSize: 28,
        fontWeight: '800',
        color: appColors.text,
    },
    subtitle: {
        fontSize: 16,
        color: appColors.textMuted,
        marginTop: 4,
    },
    searchContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: appSpacing.xl,
        marginBottom: appSpacing.md,
    },
    searchInputWrapper: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: appColors.surface,
        borderRadius: appRadii.lg,
        paddingHorizontal: appSpacing.md,
        height: 50,
        borderWidth: 1,
        borderColor: appColors.border,
    },
    searchInput: {
        flex: 1,
        marginLeft: 8,
        fontSize: 16,
        color: appColors.text,
    },
    refreshButton: {
        marginLeft: 12,
        width: 50,
        height: 50,
        borderRadius: appRadii.lg,
        backgroundColor: appColors.surface,
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: appColors.border,
    },
    listContent: {
        padding: appSpacing.lg,
        paddingBottom: 40,
    },
    configItem: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: appColors.surface,
        borderRadius: appRadii.xl,
        padding: appSpacing.lg,
        marginBottom: appSpacing.md,
        shadowColor: appColors.shadow,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 10,
        elevation: 3,
        borderWidth: 1,
        borderColor: appColors.border,
    },
    configIconContainer: {
        width: 48,
        height: 48,
        borderRadius: appRadii.lg,
        backgroundColor: appColors.primary + '10',
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 16,
    },
    configInfo: {
        flex: 1,
    },
    configName: {
        fontSize: 18,
        fontWeight: '700',
        color: appColors.text,
    },
    configId: {
        fontSize: 14,
        color: appColors.textSoft,
        marginTop: 2,
    },
    centerContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        marginTop: 100,
    },
    loadingText: {
        marginTop: 16,
        color: appColors.textMuted,
        fontSize: 16,
    },
    emptyText: {
        color: appColors.textSoft,
        fontSize: 16,
    },
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.5)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
    },
    modalContent: {
        width: '100%',
        backgroundColor: appColors.surface,
        borderRadius: appRadii.xl,
        overflow: 'hidden',
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: appSpacing.xl,
        borderBottomWidth: 1,
        borderBottomColor: appColors.border,
    },
    modalTitle: {
        fontSize: 20,
        fontWeight: '800',
        color: appColors.text,
    },
    modalBody: {
        padding: appSpacing.xl,
    },
    modalSubtitle: {
        fontSize: 16,
        color: appColors.textMuted,
        marginBottom: 20,
    },
    passwordInputContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: appColors.surfaceMuted,
        borderRadius: appRadii.lg,
        paddingHorizontal: appSpacing.md,
        height: 56,
        borderWidth: 1,
        borderColor: appColors.border,
        marginBottom: 24,
    },
    passwordInput: {
        flex: 1,
        marginLeft: 12,
        fontSize: 18,
        color: appColors.text,
    },
    verifyButton: {
        backgroundColor: appColors.primary,
        height: 56,
        borderRadius: appRadii.lg,
        justifyContent: 'center',
        alignItems: 'center',
        shadowColor: appColors.primary,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 8,
        elevation: 8,
    },
    verifyButtonDisabled: {
        opacity: 0.7,
        backgroundColor: appColors.textSoft,
    },
    verifyButtonText: {
        color: '#fff',
        fontSize: 18,
        fontWeight: '700',
    },
});

export default SessionSelectionScreen;

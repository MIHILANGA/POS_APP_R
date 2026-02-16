import React, { useState, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    Alert,
    ScrollView,
    SafeAreaView,
    TextInput,
    Modal,
    FlatList,
    ActivityIndicator,
    StatusBar,
    Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
    ArrowLeftIcon,
    UserIcon,
    DollarSignIcon,
    BankIcon,
    CreditCardIcon,
    PlusIcon,
    CheckIcon,
    ChevronDownIcon,
    SearchIcon,
} from '../components/common/SvgIcons';
import DirectPaymentService, { DirectPaymentData } from '../services/DirectPaymentService';
import CustomerService, { Customer as CustomerType } from '../services/CustomerService';
import Journal from '../database/models/Journal';
import PaymentMethod from '../database/models/PaymentMethod';
import Customer from '../database/models/Customer';

interface CreateDirectPaymentScreenProps {
    navigation: any;
}

export const CreateDirectPaymentScreen: React.FC<CreateDirectPaymentScreenProps> = ({
    navigation,
}) => {
    // Get safe area insets
    const insets = useSafeAreaInsets();
    
    // Form state
    const [amount, setAmount] = useState('');
    const [memo, setMemo] = useState('');
    const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
    const [selectedJournal, setSelectedJournal] = useState<Journal | null>(null);
    const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<PaymentMethod | null>(null);

    // Loading states
    const [isLoading, setIsLoading] = useState(false);
    const [isCreating, setIsCreating] = useState(false);

    // Modal states
    const [showCustomerModal, setShowCustomerModal] = useState(false);
    const [showJournalModal, setShowJournalModal] = useState(false);
    const [showPaymentMethodModal, setShowPaymentMethodModal] = useState(false);

    // Data lists
    const [customers, setCustomers] = useState<any[]>([]);
    const [journals, setJournals] = useState<Journal[]>([]);
    const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
    const [filteredCustomers, setFilteredCustomers] = useState<any[]>([]);

    // Search state
    const [customerSearch, setCustomerSearch] = useState('');

    useEffect(() => {
        loadInitialData();
    }, []);

    useEffect(() => {
        // Filter customers based on search
        if (customerSearch.trim() === '') {
            setFilteredCustomers(customers);
        } else {
            const filtered = customers.filter(customer =>
                customer.name && customer.name.toLowerCase().includes(customerSearch.toLowerCase())
            );
            setFilteredCustomers(filtered);
        }
    }, [customerSearch, customers]);

    useEffect(() => {
        // Load payment methods when journal changes
        if (selectedJournal) {
            loadPaymentMethodsForJournal(selectedJournal.odooId);
        } else {
            setPaymentMethods([]);
            setSelectedPaymentMethod(null);
        }
    }, [selectedJournal]);

    const loadInitialData = async () => {
        setIsLoading(true);
        try {
            // Load customers and journals
            const [customersData, journalsData] = await Promise.all([
                CustomerService.fetchCustomers(),
                DirectPaymentService.getPaymentJournals(),
            ]);

            setCustomers(customersData);
            setJournals(journalsData);
            setFilteredCustomers(customersData);
        } catch (error) {
            console.error('Error loading initial data:', error);
            Alert.alert('Error', 'Failed to load data');
        } finally {
            setIsLoading(false);
        }
    };

    const loadPaymentMethodsForJournal = async (journalId: number) => {
        try {
            const methods = await DirectPaymentService.getPaymentMethodsForJournal(journalId);
            setPaymentMethods(methods);
        } catch (error) {
            console.error('Error loading payment methods:', error);
            setPaymentMethods([]);
        }
    };

    const handleCreatePayment = async () => {
        // Validation
        if (!selectedCustomer) {
            Alert.alert('Error', 'Please select a customer');
            return;
        }

        if (!amount || parseFloat(amount) <= 0) {
            Alert.alert('Error', 'Please enter a valid amount');
            return;
        }

        if (!selectedJournal) {
            Alert.alert('Error', 'Please select a journal');
            return;
        }

        if (!selectedPaymentMethod) {
            Alert.alert('Error', 'Please select a payment method');
            return;
        }

        setIsCreating(true);

        try {
            // 🔧 Check manual offline mode and log payment creation intent
            try {
                const { NetworkService } = await import('../services/NetworkService');
                const networkService = NetworkService.getInstance();
                await networkService.ensureInitialized();
                
                if (networkService.getManualOfflineMode()) {
                    console.log('🔧 Manual offline mode: Payment will be created locally and synced later');
                }
            } catch (error) {
                console.error('❌ Error checking manual offline mode:', error);
            }
            
            const paymentData: DirectPaymentData = {
                customerId: selectedCustomer.odoo_id || (typeof selectedCustomer.id === 'string' ? parseInt(selectedCustomer.id, 10) : selectedCustomer.id),
                customerName: selectedCustomer.name || 'Unknown Customer',
                amount: parseFloat(amount),
                journalId: selectedJournal.odooId,
                paymentMethodId: selectedPaymentMethod.odooId,
                memo: memo.trim(),
                paymentType: 'inbound',
                partnerType: 'customer',
            };

            const result = await DirectPaymentService.createDirectPayment(paymentData);

            if (result.success) {
                // ✅ Payment created successfully - customer outstanding already reduced in DirectPaymentService
                console.log('✅ Payment created, customer outstanding reduced in real-time');
                
                const message = result.isOffline
                    ? 'Payment created successfully (will sync when online)'
                    : 'Payment created and synced successfully';

                Alert.alert('Success', message, [
                    {
                        text: 'OK',
                        onPress: () => {
                            if (result.paymentId) {
                                navigation.replace('PaymentValidation', { paymentId: result.paymentId });
                            } else {
                                navigation.goBack();
                            }
                        },
                    },
                ]);
            } else {
                Alert.alert('Error', result.error || 'Failed to create payment');
            }
        } catch (error) {
            console.error('Error creating payment:', error);
            Alert.alert('Error', 'Failed to create payment');
        } finally {
            setIsCreating(false);
        }
    };

    const renderCustomerItem = ({ item }: { item: any }) => (
        <TouchableOpacity
            style={styles.modalItem}
            onPress={() => {
                setSelectedCustomer(item);
                setShowCustomerModal(false);
                setCustomerSearch('');
            }}
        >
            <Text style={styles.modalItemText}>{item.name}</Text>
            <Text style={styles.modalItemSubtext}>{item.phone || item.email || 'No contact info'}</Text>
        </TouchableOpacity>
    );

    const renderJournalItem = ({ item }: { item: Journal }) => (
        <TouchableOpacity
            style={styles.modalItem}
            onPress={() => {
                setSelectedJournal(item);
                setShowJournalModal(false);
            }}
        >
            <Text style={styles.modalItemText}>{item.name}</Text>
            <Text style={styles.modalItemSubtext}>{item.code} - {item.type}</Text>
        </TouchableOpacity>
    );

    const renderPaymentMethodItem = ({ item }: { item: PaymentMethod }) => (
        <TouchableOpacity
            style={styles.modalItem}
            onPress={() => {
                setSelectedPaymentMethod(item);
                setShowPaymentMethodModal(false);
            }}
        >
            <Text style={styles.modalItemText}>{item.name}</Text>
            <Text style={styles.modalItemSubtext}>{item.type}</Text>
        </TouchableOpacity>
    );

    if (isLoading) {
        return (
            <SafeAreaView style={styles.container}>
                <StatusBar 
                    barStyle="light-content" 
                    backgroundColor="#875A7B" 
                    translucent={false}
                />
                <View style={styles.loadingContainer}>
                    <ActivityIndicator size="large" color="#875A7B" />
                    <Text style={styles.loadingText}>Loading...</Text>
                </View>
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView style={styles.container}>
            <StatusBar 
                barStyle="light-content" 
                backgroundColor="#875A7B" 
                translucent={false}
            />
            <ScrollView 
                style={styles.scrollView}
                contentContainerStyle={{
                    paddingBottom: Math.max(insets.bottom, 20),
                }}
            >
                {/* Header */}
                <View style={[styles.header, {
                    paddingTop: Math.max(insets.top, 15),
                }]}>
                    <TouchableOpacity
                        style={styles.backButton}
                        onPress={() => navigation.goBack()}
                    >
                        <ArrowLeftIcon width={24} height={24} color="#fff" />
                    </TouchableOpacity>
                    <Text style={styles.title}>Create Payment</Text>
                </View>

                {/* Form */}
                <View style={styles.formContainer}>
                    {/* Customer Selection */}
                    <View style={styles.inputGroup}>
                        <Text style={styles.label}>Customer *</Text>
                        <TouchableOpacity
                            style={styles.selector}
                            onPress={() => setShowCustomerModal(true)}
                        >
                            <UserIcon width={20} height={20} color="#666" />
                            <Text style={[styles.selectorText, !selectedCustomer && styles.placeholder]}>
                                {selectedCustomer ? selectedCustomer.name : 'Select customer'}
                            </Text>
                            <ChevronDownIcon width={16} height={16} color="#666" />
                        </TouchableOpacity>
                    </View>

                    {/* Amount Input */}
                    <View style={styles.inputGroup}>
                        <Text style={styles.label}>Amount *</Text>
                        <View style={styles.inputContainer}>
                            <DollarSignIcon width={20} height={20} color="#666" />
                            <TextInput
                                style={styles.textInput}
                                placeholder="0.00"
                                value={amount}
                                onChangeText={setAmount}
                                keyboardType="numeric"
                                placeholderTextColor="#999"
                            />
                        </View>
                    </View>

                    {/* Journal Selection */}
                    <View style={styles.inputGroup}>
                        <Text style={styles.label}>Journal *</Text>
                        <TouchableOpacity
                            style={styles.selector}
                            onPress={() => setShowJournalModal(true)}
                        >
                            <BankIcon width={20} height={20} color="#666" />
                            <Text style={[styles.selectorText, !selectedJournal && styles.placeholder]}>
                                {selectedJournal ? selectedJournal.name : 'Select journal'}
                            </Text>
                            <ChevronDownIcon width={16} height={16} color="#666" />
                        </TouchableOpacity>
                    </View>

                    {/* Payment Method Selection */}
                    <View style={styles.inputGroup}>
                        <Text style={styles.label}>Payment Method *</Text>
                        <TouchableOpacity
                            style={[styles.selector, !selectedJournal && styles.disabledSelector]}
                            onPress={() => selectedJournal && setShowPaymentMethodModal(true)}
                            disabled={!selectedJournal}
                        >
                            <CreditCardIcon width={20} height={20} color={selectedJournal ? '#666' : '#ccc'} />
                            <Text style={[
                                styles.selectorText,
                                !selectedPaymentMethod && styles.placeholder,
                                !selectedJournal && styles.disabledText,
                            ]}>
                                {selectedPaymentMethod ? selectedPaymentMethod.name :
                                    selectedJournal ? 'Select payment method' : 'Select journal first'}
                            </Text>
                            <ChevronDownIcon width={16} height={16} color={selectedJournal ? '#666' : '#ccc'} />
                        </TouchableOpacity>
                    </View>

                    {/* Memo Input */}
                    <View style={styles.inputGroup}>
                        <Text style={styles.label}>Memo</Text>
                        <View style={styles.inputContainer}>
                            <PlusIcon width={20} height={20} color="#666" />
                            <TextInput
                                style={styles.textInput}
                                placeholder="Payment description"
                                value={memo}
                                onChangeText={setMemo}
                                multiline
                                numberOfLines={3}
                                placeholderTextColor="#999"
                            />
                        </View>
                    </View>

                    {/* Create Button */}
                    <TouchableOpacity
                        style={[styles.createButton, isCreating && styles.disabledButton]}
                        onPress={handleCreatePayment}
                        disabled={isCreating}
                    >
                        {isCreating ? (
                            <ActivityIndicator size="small" color="#fff" />
                        ) : (
                            <CheckIcon width={20} height={20} color="#fff" />
                        )}
                        <Text style={styles.createButtonText}>
                            {isCreating ? 'Creating...' : 'Create Payment'}
                        </Text>
                    </TouchableOpacity>
                </View>
            </ScrollView>

            {/* Customer Selection Modal */}
            <Modal
                visible={showCustomerModal}
                transparent={true}
                animationType="slide"
                onRequestClose={() => setShowCustomerModal(false)}
            >
                <View style={styles.modalOverlay}>
                    <View style={styles.modalContainer}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Select Customer</Text>
                            <TouchableOpacity onPress={() => setShowCustomerModal(false)}>
                                <Text style={styles.modalClose}>✕</Text>
                            </TouchableOpacity>
                        </View>

                        <View style={styles.searchContainer}>
                            <SearchIcon width={20} height={20} color="#666" />
                            <TextInput
                                style={styles.searchInput}
                                placeholder="Search customers..."
                                value={customerSearch}
                                onChangeText={setCustomerSearch}
                                placeholderTextColor="#999"
                            />
                        </View>

                        <FlatList
                            data={filteredCustomers}
                            keyExtractor={(item) => item.id}
                            renderItem={renderCustomerItem}
                            style={styles.modalList}
                        />
                    </View>
                </View>
            </Modal>

            {/* Journal Selection Modal */}
            <Modal
                visible={showJournalModal}
                transparent={true}
                animationType="slide"
                onRequestClose={() => setShowJournalModal(false)}
            >
                <View style={styles.modalOverlay}>
                    <View style={styles.modalContainer}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Select Journal</Text>
                            <TouchableOpacity onPress={() => setShowJournalModal(false)}>
                                <Text style={styles.modalClose}>✕</Text>
                            </TouchableOpacity>
                        </View>

                        <FlatList
                            data={journals}
                            keyExtractor={(item) => item.id}
                            renderItem={renderJournalItem}
                            style={styles.modalList}
                        />
                    </View>
                </View>
            </Modal>

            {/* Payment Method Selection Modal */}
            <Modal
                visible={showPaymentMethodModal}
                transparent={true}
                animationType="slide"
                onRequestClose={() => setShowPaymentMethodModal(false)}
            >
                <View style={styles.modalOverlay}>
                    <View style={styles.modalContainer}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Select Payment Method</Text>
                            <TouchableOpacity onPress={() => setShowPaymentMethodModal(false)}>
                                <Text style={styles.modalClose}>✕</Text>
                            </TouchableOpacity>
                        </View>

                        <FlatList
                            data={paymentMethods}
                            keyExtractor={(item) => item.id}
                            renderItem={renderPaymentMethodItem}
                            style={styles.modalList}
                        />
                    </View>
                </View>
            </Modal>
            
        </SafeAreaView>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#f5f5f5',
    },
    scrollView: {
        flex: 1,
    },
    header: {
        backgroundColor: '#875A7B',
        paddingHorizontal: 15,
        paddingBottom: 15,
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: 60,
    },
    backButton: {
        marginRight: 15,
        padding: 5,
    },
    title: {
        fontSize: 20,
        fontWeight: 'bold',
        color: '#fff',
        flex: 1,
    },
    formContainer: {
        padding: 20,
    },
    inputGroup: {
        marginBottom: 20,
    },
    label: {
        fontSize: 16,
        fontWeight: '600',
        color: '#333',
        marginBottom: 8,
    },
    selector: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#fff',
        borderWidth: 1,
        borderColor: '#ddd',
        borderRadius: 8,
        padding: 15,
        gap: 12,
    },
    disabledSelector: {
        backgroundColor: '#f5f5f5',
        borderColor: '#e0e0e0',
    },
    selectorText: {
        flex: 1,
        fontSize: 16,
        color: '#333',
    },
    placeholder: {
        color: '#999',
    },
    disabledText: {
        color: '#ccc',
    },
    inputContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#fff',
        borderWidth: 1,
        borderColor: '#ddd',
        borderRadius: 8,
        padding: 15,
        gap: 12,
    },
    textInput: {
        flex: 1,
        fontSize: 16,
        color: '#333',
    },
    createButton: {
        backgroundColor: '#875A7B',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 15,
        borderRadius: 8,
        marginTop: 20,
        gap: 10,
    },
    disabledButton: {
        backgroundColor: '#ccc',
    },
    createButtonText: {
        color: '#fff',
        fontSize: 16,
        fontWeight: '600',
    },
    loadingContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    loadingText: {
        marginTop: 10,
        fontSize: 16,
        color: '#666',
    },
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    modalContainer: {
        width: '90%',
        maxHeight: '80%',
        backgroundColor: '#fff',
        borderRadius: 10,
        overflow: 'hidden',
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: 20,
        borderBottomWidth: 1,
        borderBottomColor: '#eee',
    },
    modalTitle: {
        fontSize: 18,
        fontWeight: 'bold',
        color: '#333',
    },
    modalClose: {
        fontSize: 20,
        color: '#666',
        padding: 5,
    },
    searchContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        margin: 20,
        marginBottom: 10,
        backgroundColor: '#f5f5f5',
        borderRadius: 8,
        padding: 12,
        gap: 10,
    },
    searchInput: {
        flex: 1,
        fontSize: 16,
        color: '#333',
    },
    modalList: {
        maxHeight: 400,
    },
    modalItem: {
        padding: 15,
        borderBottomWidth: 1,
        borderBottomColor: '#eee',
    },
    modalItemText: {
        fontSize: 16,
        fontWeight: '600',
        color: '#333',
    },
    modalItemSubtext: {
        fontSize: 14,
        color: '#666',
        marginTop: 4,
    },
});

export default CreateDirectPaymentScreen;

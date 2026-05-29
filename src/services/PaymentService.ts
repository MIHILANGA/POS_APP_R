import AsyncStorage from '@react-native-async-storage/async-storage';

export interface OdooPosPayment {
    id: number;
    amount: number;
    payment_method_id: [number, string];
    payment_date: string;
    payment_status: string;
    pos_order_id: [number, string];
    partner_id: [number, string] | false;
    user_id: [number, string];
}

export class PaymentService {
    private static async getSessionInfo(): Promise<{ serverAddress: string; session_id: string }> {
        const serverAddress = await AsyncStorage.getItem('lastServerAddress');
        const session_id = await AsyncStorage.getItem('session_id');

        if (!serverAddress || !session_id) {
            throw new Error('Missing server address or session ID');
        }

        return { serverAddress, session_id };
    }

    static async fetchSessionPayments(sessionId: number): Promise<OdooPosPayment[]> {
        try {
            console.log('💳 Fetching POS payments for session ID:', sessionId);
            const { serverAddress, session_id } = await this.getSessionInfo();

            const payload = {
                jsonrpc: '2.0',
                method: 'call',
                params: {
                    model: 'pos.payment',
                    method: 'search_read',
                    args: [
                        [['session_id', '=', sessionId]],
                        ['id', 'amount', 'payment_method_id', 'payment_date', 'payment_status', 'pos_order_id', 'partner_id', 'user_id']
                    ],
                    kwargs: {
                        order: 'payment_date desc',
                    },
                },
                id: new Date().getTime(),
            };

            const response = await fetch(`${serverAddress}/web/dataset/call_kw/pos.payment/search_read`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Cookie': `session_id=${session_id}`,
                },
                body: JSON.stringify(payload),
                credentials: 'include',
            });

            const data = await response.json();

            if (data.error) {
                console.error('❌ Error fetching POS payments from Odoo:', data.error);
                throw new Error(data.error.data?.message || 'Failed to fetch payments from Odoo');
            }

            console.log(`✅ Successfully fetched ${data.result?.length || 0} POS payments from Odoo`);
            return data.result || [];
        } catch (error) {
            console.error('❌ PaymentService - Error fetching session payments:', error);
            throw error;
        }
    }
}

export default PaymentService;

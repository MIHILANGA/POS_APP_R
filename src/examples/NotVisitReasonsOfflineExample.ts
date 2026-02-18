import NetInfo from '@react-native-community/netinfo';
import NotVisitReasonsService from '../services/NotVisitReasonsService';

export class NotVisitReasonsOfflineExample {
  static async exampleSubmission() {
    console.log('📝 Example: Submitting customer not visit reason...');
    
    try {
      const result = await NotVisitReasonsService.submitCustomerNotVisitReason({
        customer_id: 123,
        reason_id: 1,
        additional_details: 'Customer was not available during visit hours'
      });

      console.log('📊 Submission result:', {
        success: result.success,
        isOffline: result.isOffline,
        message: result.message
      });

      if (result.success && result.isOffline) {
        console.log('💾 Data saved offline and will sync when connection is restored');
      } else if (result.success) {
        console.log('✅ Data successfully submitted to server');
      } else {
        console.log('❌ Submission failed:', result.message);
      }

    } catch (error) {
      console.error('❌ Unexpected error during submission:', error);
    }
  }

  static async examplePendingStatus() {
    console.log('📋 Example: Checking pending submissions status...');
    
    try {
      const pendingCount = await NotVisitReasonsService.getPendingCount();
      console.log(`📊 Pending submissions: ${pendingCount}`);
      const status = await NotVisitReasonsService.getPendingStatus();
      console.log('📊 Detailed status:', {
        totalPending: status.count,
        failedSubmissions: status.failedCount,
        oldestSubmission: status.oldestSubmission,
        newestSubmission: status.newestSubmission
      });

      if (status.count > 0) {
        console.log(`⏳ ${status.count} submissions waiting to sync`);
        if (status.failedCount > 0) {
          console.log(`⚠️ ${status.failedCount} submissions have failed and need retry`);
        }
      } else {
        console.log('✅ No pending submissions');
      }

    } catch (error) {
      console.error('❌ Error checking pending status:', error);
    }
  }

  static async exampleManualSync() {
    console.log('🔄 Example: Manual sync of pending submissions...');
    
    try {
      const netInfo = await NetInfo.fetch();
      if (!netInfo.isConnected) {
        console.log('📴 No internet connection, cannot sync');
        return;
      }

      console.log('🌐 Internet connection available, starting sync...');
      
      const syncResult = await NotVisitReasonsService.syncPendingNotVisitReasons();
      
      console.log('📊 Sync completed:', {
        synced: syncResult.syncedCount,
        failed: syncResult.failedCount,
        total: syncResult.totalCount,
        message: syncResult.message
      });

      if (syncResult.syncedCount > 0) {
        console.log(`✅ Successfully synced ${syncResult.syncedCount} submissions`);
      }
      
      if (syncResult.failedCount > 0) {
        console.log(`⚠️ ${syncResult.failedCount} submissions still failed (will retry later)`);
      }

    } catch (error) {
      console.error('❌ Error during manual sync:', error);
    }
  }

  static async exampleCompleteWorkflow() {
    console.log('🚀 Example: Complete offline workflow...');
    
    try {
      await this.examplePendingStatus();

      await this.exampleSubmission();
      
      await this.examplePendingStatus();
      
      await this.exampleManualSync();
      
      await this.examplePendingStatus();
      
      console.log('✅ Complete workflow example finished');

    } catch (error) {
      console.error('❌ Error in complete workflow:', error);
    }
  }

  static setupNetworkMonitoring() {
    console.log('📡 Example: Setting up network monitoring...');
    const unsubscribe = NetInfo.addEventListener(state => {
      console.log('📡 Network state changed:', {
        isConnected: state.isConnected,
        type: state.type,
        isInternetReachable: state.isInternetReachable
      });

      if (state.isConnected && state.isInternetReachable) {
        console.log('🌐 Internet connection restored - triggering auto-sync...');
        NotVisitReasonsService.syncPendingNotVisitReasons()
          .then(result => {
            if (result.syncedCount > 0) {
              console.log(`✅ Auto-sync completed: ${result.syncedCount} submissions synced`);
            }
          })
          .catch(error => {
            console.error('❌ Auto-sync failed:', error);
          });
      } else {
        console.log('📴 Internet connection lost - submissions will be stored offline');
      }
    });

    return unsubscribe;
  }

  static async exampleOfflineResilience() {
    console.log('🧪 Example: Testing offline resilience...');
    
    try {
      const submissions = [
        { customer_id: 101, reason_id: 1, additional_details: 'Customer not home' },
        { customer_id: 102, reason_id: 2, additional_details: 'Store closed early' },
        { customer_id: 103, reason_id: 1, additional_details: 'Customer busy with other meeting' },
      ];

      console.log(`📝 Submitting ${submissions.length} not visit reasons...`);
      
      for (let i = 0; i < submissions.length; i++) {
        const submission = submissions[i];
        console.log(`📝 Submitting ${i + 1}/${submissions.length}...`);
        
        const result = await NotVisitReasonsService.submitCustomerNotVisitReason(submission);
        
        console.log(`📊 Submission ${i + 1} result:`, {
          success: result.success,
          isOffline: result.isOffline,
          message: result.message
        });
        
        await new Promise(resolve => setTimeout(resolve, 1000));
      }

      const finalStatus = await NotVisitReasonsService.getPendingStatus();
      console.log('📊 Final status after resilience test:', finalStatus);

    } catch (error) {
      console.error('❌ Error in offline resilience test:', error);
    }
  }
}
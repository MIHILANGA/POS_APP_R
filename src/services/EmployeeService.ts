import AsyncStorage from '@react-native-async-storage/async-storage';

export interface EmployeeProfile {
  id: number;
  name: string;
  user_id: [number, string];
  work_email?: string;
  work_phone?: string;
  mobile_phone?: string;
  department_id?: [number, string];
  job_id?: [number, string];
  company_id: [number, string];
  employee_type?: string;
  identification_id?: string;
  address_home_id?: [number, string];
  work_location_id?: [number, string];
  resource_id?: [number, string];
  image_1920?: string; // Base64 encoded image
  image_1024?: string;
  image_512?: string;
  image_256?: string;
  image_128?: string;
  birthday?: string;
  marital?: string;
  gender?: string;
  country_id?: [number, string];
  passport_id?: string;
  bank_account_id?: [number, string];
  emergency_contact?: string;
  emergency_phone?: string;
  km_home_work?: number;
  spouse_complete_name?: string;
  spouse_birthdate?: string;
  children?: number;
  place_of_birth?: string;
  country_of_birth?: [number, string];
  certificate?: string;
  study_field?: string;
  study_school?: string;
  visa_no?: string;
  permit_no?: string;
  visa_expire?: string;
  additional_note?: string;
}

export class EmployeeService {
  private static baseUrl: string = '';
  private static database: string = '';
  private static sessionId: string = '';

  /**
   * Initialize the service with connection details
   */
  static async initialize() {
    try {
      this.baseUrl = (await AsyncStorage.getItem('lastServerAddress')) || '';
      this.database = (await AsyncStorage.getItem('lastDatabase')) || '';
      this.sessionId = (await AsyncStorage.getItem('session_id')) || '';
      
      if (!this.baseUrl || !this.database || !this.sessionId) {
        throw new Error('Missing connection details for EmployeeService');
      }
    } catch (error) {
      console.error('❌ Failed to initialize EmployeeService:', error);
      throw error;
    }
  }

  /**
   * Fetch employee profile by user ID
   */
  static async fetchEmployeeByUserId(userId: number): Promise<EmployeeProfile | null> {
    try {
      await this.initialize();

      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'hr.employee',
          method: 'search_read',
          args: [
            [['user_id', '=', userId]]
          ],
          kwargs: {
            fields: [
              'id', 'name', 'user_id', 'work_email', 'work_phone', 'mobile_phone',
              'department_id', 'job_id', 'company_id', 'employee_type',
              'identification_id', 'address_home_id', 'work_location_id',
              'resource_id', 'image_1920', 'image_1024', 'image_512', 
              'image_256', 'image_128', 'birthday', 'marital', 'gender',
              'country_id', 'passport_id', 'bank_account_id', 'emergency_contact',
              'emergency_phone', 'km_home_work', 'spouse_complete_name',
              'spouse_birthdate', 'children', 'place_of_birth', 'country_of_birth',
              'certificate', 'study_field', 'study_school', 'visa_no',
              'permit_no', 'visa_expire', 'additional_note'
            ]
          }
        },
        id: new Date().getTime(),
      };

      const response = await fetch(`${this.baseUrl}/web/dataset/call_kw/hr.employee/search_read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${this.sessionId}`,
        },
        body: JSON.stringify(payload),
        credentials: 'include',
      });

      const data = await response.json();
      console.log('📋 Employee fetch response:', data);

      if (data.result && data.result.length > 0) {
        return data.result[0] as EmployeeProfile;
      } else {
        console.warn('⚠️ No employee found for user ID:', userId);
        return null;
      }
    } catch (error) {
      console.error('❌ Error fetching employee profile:', error);
      throw error;
    }
  }

  /**
   * Fetch and store employee profile for the current user
   */
  static async fetchAndStoreEmployeeProfile(userId: number): Promise<EmployeeProfile | null> {
    try {
      console.log('👤 Fetching employee profile for user ID:', userId);
      
      const employee = await this.fetchEmployeeByUserId(userId);
      
      if (employee) {
        // Store employee profile in AsyncStorage
        await AsyncStorage.setItem('employee_profile', JSON.stringify(employee));
        console.log('✅ Employee profile stored successfully:', {
          id: employee.id,
          name: employee.name,
          email: employee.work_email,
          department: employee.department_id?.[1],
          job: employee.job_id?.[1],
        });
        return employee;
      } else {
        console.warn('⚠️ No employee profile found for user');
        return null;
      }
    } catch (error) {
      console.error('❌ Failed to fetch and store employee profile:', error);
      throw error;
    }
  }

  /**
   * Get stored employee profile from AsyncStorage
   */
  static async getStoredEmployeeProfile(): Promise<EmployeeProfile | null> {
    try {
      const profileData = await AsyncStorage.getItem('employee_profile');
      if (profileData) {
        return JSON.parse(profileData) as EmployeeProfile;
      }
      return null;
    } catch (error) {
      console.error('❌ Error retrieving stored employee profile:', error);
      return null;
    }
  }

  /**
   * Clear stored employee profile
   */
  static async clearEmployeeProfile(): Promise<void> {
    try {
      await AsyncStorage.removeItem('employee_profile');
      console.log('🗑️ Employee profile cleared from storage');
    } catch (error) {
      console.error('❌ Error clearing employee profile:', error);
    }
  }

  /**
   * Get employee avatar/photo as base64 string
   */
  static async getEmployeeAvatar(size: '128' | '256' | '512' | '1024' | '1920' = '256'): Promise<string | null> {
    try {
      const profile = await this.getStoredEmployeeProfile();
      if (profile) {
        const imageField = `image_${size}` as keyof EmployeeProfile;
        const imageData = profile[imageField] as string;
        
        if (imageData) {
          // Return the base64 image data (already includes data:image/jpeg;base64, prefix from Odoo)
          return imageData.startsWith('data:') ? imageData : `data:image/jpeg;base64,${imageData}`;
        }
      }
      return null;
    } catch (error) {
      console.error('❌ Error getting employee avatar:', error);
      return null;
    }
  }

  /**
   * Update employee profile in local storage (for offline changes)
   */
  static async updateStoredEmployeeProfile(updates: Partial<EmployeeProfile>): Promise<void> {
    try {
      const currentProfile = await this.getStoredEmployeeProfile();
      if (currentProfile) {
        const updatedProfile = { ...currentProfile, ...updates };
        await AsyncStorage.setItem('employee_profile', JSON.stringify(updatedProfile));
        console.log('✅ Employee profile updated in storage');
      }
    } catch (error) {
      console.error('❌ Error updating employee profile:', error);
    }
  }
}

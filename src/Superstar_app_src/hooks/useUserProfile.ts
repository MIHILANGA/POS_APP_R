import { useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { EmployeeService, EmployeeProfile } from '../services/EmployeeService';
import { CompanyService, CompanyDetails } from '../services/CompanyService';

export interface UserProfileData {
  employee: EmployeeProfile | null;
  company: CompanyDetails | null;
  employeeAvatar: string | null;
  companyLogo: string | null;
  loading: boolean;
  error: string | null;
}

export const useUserProfile = () => {
  const [profileData, setProfileData] = useState<UserProfileData>({
    employee: null,
    company: null,
    employeeAvatar: null,
    companyLogo: null,
    loading: true,
    error: null,
  });

  const loadProfileData = async () => {
    try {
      setProfileData(prev => ({ ...prev, loading: true, error: null }));

      const [employee, company] = await Promise.all([
        EmployeeService.getStoredEmployeeProfile(),
        CompanyService.getStoredCompanyDetails(),
      ]);

      const [employeeAvatar, companyLogo] = await Promise.all([
        employee ? EmployeeService.getEmployeeAvatar('256') : null,
        CompanyService.getCompanyLogo(),
      ]);

      setProfileData({
        employee,
        company,
        employeeAvatar,
        companyLogo,
        loading: false,
        error: null,
      });
    } catch (error) {
      console.error('❌ Error loading profile data:', error);
      setProfileData(prev => ({
        ...prev,
        loading: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      }));
    }
  };

  const refreshProfileData = async () => {
    try {
      setProfileData(prev => ({ ...prev, loading: true, error: null }));

      const userIdStr = await AsyncStorage.getItem('user_id');
      const companyIdStr = await AsyncStorage.getItem('company_id');

      if (userIdStr && companyIdStr) {
        const userId = parseInt(userIdStr);
        const companyId = parseInt(companyIdStr);

        await Promise.all([
          EmployeeService.fetchAndStoreEmployeeProfile(userId),
          CompanyService.fetchAndStoreCompanyDetails(companyId),
        ]);

        await loadProfileData();
      } else {
        throw new Error('Missing user or company ID');
      }
    } catch (error) {
      console.error('❌ Error refreshing profile data:', error);
      setProfileData(prev => ({
        ...prev,
        loading: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      }));
    }
  };

  const clearProfileData = async () => {
    try {
      await Promise.all([
        EmployeeService.clearEmployeeProfile(),
        CompanyService.clearCompanyData(),
      ]);

      setProfileData({
        employee: null,
        company: null,
        employeeAvatar: null,
        companyLogo: null,
        loading: false,
        error: null,
      });
    } catch (error) {
      console.error('❌ Error clearing profile data:', error);
    }
  };

  useEffect(() => {
    loadProfileData();
  }, []);

  return {
    ...profileData,
    refresh: refreshProfileData,
    clear: clearProfileData,
    reload: loadProfileData,
  };
};

// Utility functions for easy access to specific data
export const getUserDisplayName = (employee: EmployeeProfile | null): string => {
  if (!employee) return 'Unknown User';
  return employee.name || 'Unknown User';
};

export const getUserJobTitle = (employee: EmployeeProfile | null): string => {
  if (!employee || !employee.job_id) return '';
  return Array.isArray(employee.job_id) ? employee.job_id[1] : '';
};

export const getUserDepartment = (employee: EmployeeProfile | null): string => {
  if (!employee || !employee.department_id) return '';
  return Array.isArray(employee.department_id) ? employee.department_id[1] : '';
};

export const getCompanyDisplayName = (company: CompanyDetails | null): string => {
  if (!company) return 'Unknown Company';
  return company.name || 'Unknown Company';
};

export const getCompanyCurrency = (company: CompanyDetails | null): {
  name: string;
  symbol: string;
} => {
  return {
    name: company?.currency_name || 'Sri Lankan Rupee',
    symbol: company?.currency_symbol || 'LKR',
  };
};
